"""Run from project root with Blender -b --factory-startup -P blender/refit/reference.py."""
from pathlib import Path
import bpy
import numpy as np

folder = Path("hajimi card/3d_models/gemini-body").resolve()
target = Path("workspace/refit")
target.mkdir(parents=True,exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=str(next(folder.glob("*.fbx"))), use_image_search=False)
out={}
for i,o in enumerate(bpy.context.scene.objects):
    if o.type != 'MESH': continue
    m=o.data
    p=np.empty((len(m.vertices),3),'f')
    m.vertices.foreach_get('co',p.ravel())
    M=np.array(o.matrix_world)
    p=(p@M[:3,:3].T+M[:3,3]).astype('f')
    t=np.empty((len(m.loop_triangles),3),'i')
    m.loop_triangles.foreach_get('vertices',t.ravel())
    uv=np.zeros((len(p),2),'f')
    if m.uv_layers.active:
        u=np.empty((len(m.loops),2),'f')
        m.uv_layers.active.data.foreach_get('uv',u.ravel())
        idx=np.empty(len(m.loops),'i')
        m.loops.foreach_get('vertex_index',idx)
        uv[idx]=u
    file=next(folder.glob('*.fbm/*_'+o.name+'_basecolor.jpg'),None)
    if file:
        im=bpy.data.images.load(str(file))
        im.colorspace_settings.name='Non-Color'
        w,h=im.size
        buf=np.empty((h,w,4),'f')
        im.pixels.foreach_get(buf.ravel())
        x,y=np.clip(uv*[w,h],0,[w-1,h-1]).astype(int).T
        c=np.rint(buf[y,x,:3]*255).astype('uint8')
        bpy.data.images.remove(im)
        del buf
    else:
        print('missing texture',o.name)
        c=np.full((len(p),3),200,'uint8')
    print(i,o.name,len(p),len(t),c.mean(0).round())
    out.update({f'p{i}':p[:,[0,2,1]]*[1,1,-1],f't{i}':t,f'uv{i}':uv,f'c{i}':c})
np.savez(target/'body.npz',**out)
