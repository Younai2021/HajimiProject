import bpy
import numpy as np
scene=bpy.context.scene
body=next(o for o in scene.objects if o.get('Hajimi variant') and o.name.startswith('SiroinoSotai_PC'))
rig=body.find_armature()
assert rig
dg=bpy.context.evaluated_depsgraph_get()
print('verify',rig.name,body.name,scene.frame_start,scene.frame_end,[m.frame for m in scene.timeline_markers])
gaps=[]
xyz=None
for f in range(scene.frame_start,scene.frame_end+1):
    scene.frame_set(f)
    mesh=body.evaluated_get(dg).data
    if xyz is None: xyz=np.empty(len(mesh.vertices)*3,dtype=np.float32)
    mesh.vertices.foreach_get('co',xyz)
    assert np.isfinite(xyz).all()
    gaps.append(xyz[2::3].min())
print('verts',xyz.size//3,'sole gaps mm',min(gaps)*1000,max(gaps)*1000,'count',len(gaps))
