"""Blender CLI smoke tests for the editable seam and web data.
Run with --background --factory-startup --python-exit-code 1 -P tests/blender_topology.py.
"""
import base64
from pathlib import Path
import sys
import zlib
import bpy
import numpy as np

sys.dont_write_bytecode = True
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'blender'))
from model_data import attr_values, set_points
from portable import freeze_sheen
from publish import native_layer
from topology import refine


def strip(case=''):
    ring = [(0,0),(1,0),(1,1),(0,1),(0,0)]
    points = [(x,y,z) for z in (0,1) for x,y in ring]
    if case=='twist':
        points[4],points[9] = points[9],points[4]
    if case=='touch':
        points[9] = (.1,0,1)
    faces = [(i,i+1,i+6,i+5) for i in range(4)]
    if case=='winding':
        faces[3] = faces[3][::-1]
    mesh = bpy.data.meshes.new('Strip')
    mesh.from_pydata(points,[],faces)
    mesh.update()
    ob = bpy.data.objects.new('Strip',mesh)
    bpy.context.scene.collection.objects.link(ob)
    weights = ob.vertex_groups.new(name='head')
    weights.add(list(range(10)),1,'REPLACE')
    if case=='weight':
        weights.add([4],.75,'REPLACE')
    if case=='selection':
        ob.vertex_groups.new(name='Locks').add([4],1,'REPLACE')
    ob.shape_key_add(name='Basis',from_mix=False)
    pose = ob.shape_key_add(name='Pose',from_mix=False)
    for v in pose.data:
        v.co.z += .01
    if case=='morph':
        pose.data[4].co.z += .001

    uv = mesh.uv_layers.new(name='Paint')
    set_points(uv.data,[(l.vertex_index%5/4,l.vertex_index//5) for l in mesh.loops],'uv')
    tint = mesh.color_attributes.new('Hajimi','FLOAT_COLOR','POINT')
    set_points(tint.data,[(i/10,.1,.4,.65+i/32) for i in range(10)],'color')
    for label in ('Sheen','Ink','Pen Edge','Pen Break','Pen Width','Pen Weight'):
        channel = mesh.attributes.new(label,'FLOAT','POINT')
        set_points(channel.data,np.arange(10)/16,'value')
    mesh.update()
    return ob


def samples(ob):
    part = {'bones':['head'],'rest':np.eye(4).ravel().tolist()}
    data = native_layer('Fringe',ob,part)
    def decode(blob,kind):
        return np.frombuffer(zlib.decompress(base64.b64decode(blob)),kind)
    index = decode(data['triangles'],'<i4').cumsum()
    fields = [('position','<f4',3),('uv','<f4',2),('color','u1',3),('coverage','u1',1),
              ('pen','<f4',4),('skinIndex','u1',4),('skinWeight','<f4',4),('Pose','<i2',3)]
    data.update(data['shapes'])
    return {key:decode(data[key],kind).reshape(-1,width)[index] for key,kind,width in fields}


ob = strip()
mesh = ob.data
before = samples(ob)
refine({'Fringe':ob})
assert len(mesh.vertices)==8 and len(mesh.polygons)==4
seams = [e for e in mesh.edges if e.use_seam]
assert len(seams)==1 and seams[0].use_edge_sharp
assert mesh.color_attributes.active_color.name=='Hajimi'
assert not refine({'Fringe':ob})
after = samples(ob)
for key in before:
    np.testing.assert_array_equal(after[key],before[key],err_msg=key)
paint = mesh.color_attributes['Hajimi']
assert paint.domain=='CORNER'
paint.data[0].color = (1.,0.,0.,1.)
edited = samples(ob)
changed = np.any(after['color']!=edited['color'],axis=1)
assert np.any(changed)
assert np.all(edited['uv'][changed,0]==0) and np.any(edited['uv'][:,0]==1)
assert np.all(edited['coverage'][changed]==255)
freeze_sheen(mesh)
assert np.isfinite(attr_values(paint.data,4,'color')).all()
for case in ('morph','weight','selection','twist','touch'):
    ob = strip(case)
    assert not refine({'Fringe':ob}),case
    assert len(ob.data.vertices)==10,case
ob = strip('winding')
refine({'Fringe':ob})
assert len(ob.data.vertices)==8
print('Checked seam winding, UV, colour, pen, coverage, shape keys, groups and local repainting.')
