"""Import a fresh SiroinoSotai PC. Only translate the floor and scale uniformly."""
from pathlib import Path
import sys
import bpy
from mathutils import Matrix
import numpy as np

def build(dest):
    if dest.exists() or dest==Path(bpy.data.filepath).resolve():
        raise FileExistsError(dest)
    body = bpy.data.objects['SiroinoSotai_PC']
    rig = body.find_armature()
    mesh = body.data
    keys = mesh.shape_keys.key_blocks
    bones = rig.data.bones
    assert (len(mesh.vertices),len(mesh.polygons),len(keys),len(bones)) == (8421,16704,99,60)
    assert not any(abs(k.value)>1e-6 for k in keys)
    assert 'fit_target' not in body and 'Hajimi variant' not in body
    for o in list(bpy.data.objects):
        if o not in (rig,body):
            bpy.data.objects.remove(o,do_unlink=True)
    for obj in [body,rig]:
        obj.hide_viewport=obj.hide_render=False
        obj.hide_set(False)
    rig.data.pose_position='POSE'
    orig=np.array([v.co for v in mesh.vertices])
    floor=orig[:,2].min()
    factor=1.43682/(orig[:,2].max()-floor)
    assert abs(factor-1.29756)<.001
    mat=Matrix.Scale(factor,4) @ Matrix.Translation((0,0,-floor))
    refs={b.name:(mat@b.head_local,mat@b.tail_local) for b in bones}
    def positions(key):
        coords=np.empty((len(mesh.vertices),3),np.float32)
        key.data.foreach_get('co',coords.ravel())
        return coords
    morphs=[positions(k) for k in keys]
    rig.data.transform(mat)
    mesh.transform(mat,shape_keys=True)
    mesh.update()
    bpy.context.view_layer.update()
    for b in bones:
        a,z=refs[b.name]
        assert (b.head_local-a).length < 1.e-5 and (b.tail_local-z).length < 1.e-5,b.name
    error=np.max(abs(np.array([v.co for v in mesh.vertices])-(orig-[0,0,floor])*factor))
    assert error<1.e-6
    key_error=max(np.max(abs(positions(k)-(coords-[0,0,floor])*factor))
                  for k,coords in zip(keys,morphs))
    assert key_error<1.e-6,key_error
    print('Morphs verified',len(keys),'max error',key_error)
    body['Siroino source']='SiroinoSotai PC 1.0 / Basis'
    body['Siroino uniform scale']=float(factor)
    body['Siroino source floor']=float(floor)
    rig.data.display_type='STICK'
    print('Uniform transform',floor,factor,'max vertex error',error)
    print('Landmarks:',[(k,tuple(round(v,6) for v in bones[k].head_local)) for k in ['Head','Neck','UpperArm_L','Foot_L','UpperLeg_L','LowerLeg_L']])
    bpy.ops.wm.save_as_mainfile(filepath=str(dest),compress=True)
if __name__=='__main__':
    build(Path(sys.argv[-1]).resolve())
