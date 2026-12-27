"""Publish the PC Basis, skin, and Blender-evaluated motion corrections.

Open the joined native .blend. Pass a new .json filename after --.
Matrices are 3x4, row-major, operating on character-space column vectors.
"""
import base64
import json
import sys
import zlib
from pathlib import Path

import bpy
import numpy as np
from mathutils import Matrix

def pack(array, dtype):
    raw=np.ascontiguousarray(array,dtype).tobytes()
    return base64.b64encode(zlib.compress(raw,5)).decode()

def export(dest):
    if dest.exists():raise FileExistsError(dest)
    scene=bpy.context.scene
    body=scene.objects['SiroinoSotai_PC']
    rig=body.find_armature()
    assert body.get('Siroino native motion')
    assert not any(o.get('hajimi_id') in {'Body','Skirt','Bodice','Leg.L','Arm.R'} for o in scene.objects)
    assert rig.matrix_world==body.matrix_world==Matrix.Identity(4)
    assert len(body.data.shape_keys.key_blocks)==99
    assert not any(k.value for k in body.data.shape_keys.key_blocks)
    # Convert Blender metres to the Y-up coordinate system used by the portrait.
    C=Matrix(((.14,0,0,0),(0,0,-.14,0),(0,.14,0,1.484),(0,0,0,1)))
    CI=C.inverted()
    p=np.array([CI@v.co for v in body.data.vertices],dtype=np.float32)
    triangles=np.array([f.vertices[:] for f in body.data.polygons])
    names=[b.name for b in rig.data.bones]
    assert p.shape==(8421,3) and triangles.shape==(16704,3) and len(names)==60
    groups={g.index:names.index(g.name) for g in body.vertex_groups if g.name in names}
    links=[[(groups[g.group],g.weight) for g in v.groups if g.group in groups and g.weight>0] for v in body.data.vertices]
    count=max(map(len,links))
    skin=np.zeros((len(p),count),np.uint8)
    weights=np.zeros(skin.shape,np.float32)
    for i,pairs in enumerate(links):
        assert pairs
        for j,(index,weight) in enumerate(pairs):
            skin[i,j],weights[i,j]=index,weight
    weights/=weights.sum(axis=1,keepdims=True)
    unit=16384.
    result=dict(source=body['Siroino source'],factor=body['Siroino uniform scale'],fps=scene.render.fps,
                position=pack(p,'<f4'),faces=pack(triangles,'<u2'),bones=names,count=count,
                skin=pack(skin,'u1'),weight=pack(weights,'<f4'),scale=unit,clips={})
    if body.get('Hajimi mannequin fit')!='v0.12':
        raise ValueError('Expected the PC mannequin assembly. Keep v0.11 as the unmodified reference.')
    original=body.data.attributes['pc_original_basis']
    reference=np.array([CI@v.vector for v in original.data],dtype=np.float32)
    assert reference.shape==p.shape and np.max(abs(reference-p))>.1
    result.update(original=pack(reference,'<f4'),fit=body['Hajimi mannequin fit'],
                  references=body['Hajimi reference'])
    print('PC influences',count,flush=True)
    origin=np.array(C.translation,np.float32)
    transform=np.array(CI,np.float32)[:3,:3].T
    points=np.c_[p,np.ones(len(p),np.float32)]
    inverse=[b.matrix_local.inverted()@C for b in rig.data.bones]
    joints=[rig.pose.bones[name] for name in names]
    dg=bpy.context.evaluated_depsgraph_get()
    pos=np.empty_like(p)
    # Use only the PC mesh in the temporary export session, never resave the file.
    for obj in list(scene.objects):
        if obj not in (rig,body):bpy.data.objects.remove(obj,do_unlink=True)
    bpy.context.view_layer.update()
    for shot in json.loads(rig['preview_shots']):
        motion=shot['id']
        palette=[];rows=[];offsets=[0];floor=[]
        for frame in range(shot['start'],shot['end']+1):
            scene.frame_set(frame)
            mesh=body.evaluated_get(dg).data
            assert len(mesh.vertices)==len(pos)
            mesh.vertices.foreach_get('co',pos.ravel())
            floor.append(float(pos[:,2].min()))
            mm=np.array([CI@b.matrix@inv for b,inv in zip(joints,inverse)],np.float32)[:,:3,:]
            palette.append(mm)
            blended=np.einsum('ij,ijkl->ikl',weights,mm[skin])
            pred=np.einsum('ijk,ik->ij',blended,points)
            delta=(pos-origin)@transform-pred
            quant=np.rint(unit*delta)
            assert np.abs(quant).max()<32768, (motion,frame)
            moved=np.flatnonzero(quant.any(axis=1))
            rows.append(np.column_stack((moved,quant[moved])).astype('<i2'))
            offsets.append(offsets[-1]+len(moved))
        print(motion,len(palette),'corrections',offsets[-1],'floor',min(floor),max(floor),flush=True)
        assert min(floor)>-.0001, motion
        result['clips'][motion]=dict(label=shot['name'],ticks=len(palette),matrices=pack(palette,'<f4'),
                                     offsets=offsets,rows=pack(np.vstack(rows),'<i2'))
    dest.write_text(json.dumps(result,ensure_ascii=False,separators=(',',':')))
    print('Published',len(result['clips']),dest,dest.stat().st_size,flush=True)

if __name__=='__main__':export(Path(sys.argv[-1]))
