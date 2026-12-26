"""Verify the imported ear surfaces and studs from a saved Hajimi.blend.

Run Blender from the project root, adding -- --full to sample all 600 frames.
"""
from pathlib import Path
import sys

import bpy
import numpy as np
from mathutils.bvhtree import BVHTree

sys.dont_write_bytecode = True
sys.path.insert(0,str(Path.cwd()/'blender'))
from figure import _rings
from model_data import linked_parts, attr_values, transform, CI
from topology import _ints
from vroid import Base


def area(uv):
    a,b,c = np.asarray(uv,dtype=float).transpose(1,0,2)
    return abs((b[:,0]-a[:,0])*(c[:,1]-a[:,1])-(b[:,1]-a[:,1])*(c[:,0]-a[:,0]))


def mesh(obj):
    g = obj.data
    g.calc_loop_triangles()
    return attr_values(g.vertices,3,'co'),_ints(g.loop_triangles,'vertices',3)


def tree(xyz,f):
    return BVHTree.FromPolygons(xyz.tolist(),f.tolist(),all_triangles=True)


def signed_distance(t,points):
    for point in points:
        nearest,normal,_,_ = t.find_nearest(point)
        yield float(np.dot(normal,point-np.array(nearest)))


def check(side,donor,crown):
    name = 'Auricle.'+side
    sign = 1 if side=='L' else -1
    ear = bpy.data.objects[name]
    assert ear['portrait_id']==name
    geom = ear.data
    p,f = mesh(ear)
    ring, = _rings(f)
    assert len(ring)==96 and len(p)-len(geom.edges)+len(f)==1
    a,b,c = p[f].transpose(1,0,2)
    normal = np.cross(b-a,c-a)
    assert np.linalg.norm(normal,axis=1).min()>1.e-9
    # Smooth normals must agree with their incident triangle windings.
    accumulated = np.zeros_like(p)
    np.add.at(accumulated,f.ravel(),np.repeat(normal,3,axis=0))
    accumulated /= np.linalg.norm(accumulated,axis=1)[:,None]
    assert np.all((accumulated[f].mean(axis=1)*normal).sum(axis=1)>0)
    t = tree(p,f)
    assert not t.overlap(t)
    oriented = np.stack((f,np.roll(f,-1,axis=1)),axis=2).reshape(-1,2)
    assert len(np.unique(oriented,axis=0))==len(oriented)

    # Each UV chart has its own source numbers on the common helix edge.
    control = _ints(geom.attributes['VRoid Point'].data,'value')
    seam = _ints(geom.attributes['VRoid Seam'].data,'value')
    ids = donor['indices']
    region = np.flatnonzero((donor['POSITION'][ids,0]*sign>0).all(axis=1))
    parent = _ints(geom.attributes['VRoid Triangle'].data,'value')-1
    assert np.array_equal(np.unique(parent),region)
    assert np.count_nonzero(control)==249 and np.count_nonzero(seam)==21
    all_ids = np.r_[control[control>0],seam[seam>0]]-1
    assert np.array_equal(np.sort(all_ids),np.unique(ids[region]))
    a,b = control[seam>0]-1,seam[seam>0]-1
    assert np.array_equal(donor['POSITION'][a],donor['POSITION'][b])
    uv = attr_values(geom.uv_layers['VRoid'].data,2,'uv').reshape(-1,3,2)
    front = uv[:,:,1].ravel()<.5
    loops = _ints(geom.loops,'edge_index')
    marked = np.array([e.index for e in geom.edges if e.use_seam])
    assert len(marked) and np.array_equal(marked,np.intersect1d(loops[front],loops[~front]))
    # Check both charts separately against every original triangle.
    expected = area(donor['TEXCOORD_0'][ids[region]])
    actual = np.bincount(parent,area(uv))[region]
    error = np.abs(actual-expected).max()
    assert np.allclose(actual,expected,atol=1.e-8,rtol=1.e-4)
    print(name,len(p),'vertices',len(f),'triangles',len(ring),'root edges, no self intersections')
    print(' ',len(all_ids),'donor IDs',len(region),'source triangles',len(marked),'UV seam edges')
    print('  maximum projected area error',error)

    # Verify that all six points of the original wire's first bevel are
    # embedded into the lobe. The cap is optional and may be absent.
    points,tri = mesh(crown)
    target = [.964*sign,-.334,-.237]
    distance = np.linalg.norm(transform(points,CI)-target,axis=1)
    pin = np.flatnonzero(abs(distance-.009)<1.e-5)
    assert len(pin)==6
    stud = tri[(distance[tri]<.042).all(axis=1)]
    assert len(t.overlap(tree(points,stud)))>0
    depths = np.array(list(signed_distance(t,points[pin])))
    assert depths.max()<0
    print('  wire penetration in millimetres',(-depths*1000).round(4))
    samples = np.array([f[t.find_nearest(q)[2],0] for q in points[pin]])
    return ear,ring,pin,samples,np.linalg.norm(points[pin]-p[samples],axis=1)


def main():
    scene = bpy.context.scene
    parts = linked_parts()
    donor = Base().primitive(0,8)
    data = [check(s,donor,parts['Crown']) for s in ('L','R')]
    worst,drift = -np.inf,0.
    frames = (range(1,601) if '--full' in sys.argv else
              [1,41,76,132,145,185,216,298,365,418,487,515])
    for frame in frames:
        scene.frame_set(frame)
        dg = bpy.context.evaluated_depsgraph_get()
        face = parts['Face'].evaluated_get(dg)
        crown = parts['Crown'].evaluated_get(dg)
        t = BVHTree.FromObject(face,dg)
        wire = attr_values(crown.data.vertices,3,'co')
        for ear,ring,pin,samples,rest in data:
            evaluated = ear.evaluated_get(dg)
            assert evaluated.matrix_world==face.matrix_world==crown.matrix_world
            p = attr_values(evaluated.data.vertices,3,'co')
            depth = max(signed_distance(t,p[ring]))
            if depth>worst:
                worst,where = depth,(ear.name,frame)
            separation = np.linalg.norm(wire[pin]-p[samples],axis=1)
            drift = max(drift,np.abs(separation-rest).max())
    print(len(frames),'frames, minimum root inset (mm)',round(-worst*1000,4),where)
    print('Maximum stud-to-ear drift (micrometres)',round(float(drift)*1.e6,4))
    assert worst<0 and drift<5.e-6


main()
