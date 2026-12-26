"""Export frame palettes, verify skinning, foot contact and both attachments."""
import bpy, sys, numpy as np, json, base64
from mathutils import Matrix
from pathlib import Path
from mathutils.bvhtree import BVHTree
from mathutils import Vector
C = Matrix(((.14,0,0,0),(0,0,-.14,0),(0,.14,0,1.484),(0,0,0,1)))
CI=C.inverted()
scene=bpy.context.scene
body=bpy.data.objects['SiroinoSotai_PC']
arm=body.find_armature()
orig=next(o for o in scene.objects if o.type=='ARMATURE' and o!=arm)
assert not any(o.get('hajimi_id') in ('Body','Leg.L','Leg.R','Arm.L','Arm.R','Skirt','Lining','Bodice') for o in scene.objects)
assert len(body.data.vertices)==8421 and len(body.data.shape_keys.key_blocks)==99 and len(arm.data.bones)==60
print('MESHES',[(o.name,o.get('hajimi_id')) for o in scene.objects if o.type=='MESH'])
for m in body.modifiers:
    if m.type=='SUBSURF':m.show_viewport=False
names=[b.name for b in arm.data.bones]
idx={g.index:names.index(g.name) for g in body.vertex_groups if g.name in names}
p=np.array([CI@v.co for v in body.data.vertices])
faces=np.array([f.vertices[:] for f in body.data.polygons])
assign=[[(idx[g.group],g.weight) for g in v.groups if g.group in idx and g.weight>0] for v in body.data.vertices]
count=max(len(w) for w in assign)
skin=np.zeros((len(p),count),np.uint8)
weights=np.zeros(skin.shape,np.float32)
for i,ws in enumerate(assign):
    assert ws
    for j,(bone,w) in enumerate(ws): skin[i,j],weights[i,j]=bone,w
weights/=weights.sum(axis=1,keepdims=True)
palette=[]
dg=bpy.context.evaluated_depsgraph_get()
print('Max weights',count,flush=True)
gaps=[];err=0.;bind=0.
pos=np.empty(p.shape,np.float32)
world=np.c_[p,np.ones(len(p))]
for f in range(1,scene.frame_end+1):
    scene.frame_set(f)
    m=body.evaluated_get(dg).data
    m.vertices.foreach_get('co',pos.reshape(-1))
    assert np.isfinite(pos).all() and len(pos)==len(m.vertices)
    gaps.append(pos[:,2].min())
    mats=[arm.matrix_world@arm.pose.bones[n].matrix@arm.data.bones[n].matrix_local.inverted() for n in names]
    for n,t in [('head','Head'),('tail','Hips')]:
        actual=orig.matrix_world@orig.pose.bones[n].matrix
        expected=mats[names.index(t)]@orig.matrix_world@orig.data.bones[n].matrix_local
        bind=max(bind,float(np.max(np.abs(np.array(expected)-np.array(actual)))))
    mm=np.array([CI@a@C for a in mats],np.float32)
    palette.append(mm.transpose(0,2,1))
    if f%15==1 or f==scene.frame_end:
        pred=np.einsum('ni,nijk,nk->nj',weights,mm[skin],world)
        projected=pred@np.array(C).T
        err=max(err,float(np.max(np.linalg.norm(projected[:,:3]-pos,axis=1))))
print('FRAMES',len(palette),'contact',max(np.abs(gaps)),'skin',err,'attachment',bind,'body max',pos.max(axis=0),flush=True)
def b64(a,dtype):return base64.b64encode(np.ascontiguousarray(a,dtype).tobytes()).decode()
info=dict(position=b64(p,'<f4'),faces=b64(faces,'<u2'),weight=b64(weights,'<f4'),skin=b64(skin,'u1'),matrices=b64(palette,'<f4'),bones=names,count=count,shots=json.loads(arm['preview_shots']))
assert bind<1e-5 and len(palette)==584
Path(sys.argv[-1]).write_text(json.dumps(info,ensure_ascii=False))

