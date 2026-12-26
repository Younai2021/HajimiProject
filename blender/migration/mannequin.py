"""Second stage fit to mannequin/{front,side,back} in Hajimi space.
The oblique view is a depth constraint, never an orthographic section.
Usage: Blender --background fitted.blend -P mannequin.py -- calibrated.blend
"""
from pathlib import Path
import sys
import bpy
import numpy as np
from mathutils import Vector
sys.dont_write_bytecode=True
sys.path.insert(0,str(Path(__file__).resolve().parent))
from fit import curve,smooth

def mannequin(p):
    x,y,z=p.T
    a=np.abs(x)
    # Distances are metres. Bare cranial top 1.633, chin 1.3635. Preserve
    # the existing neck seam and face, keep both soles on the floor.
    h=curve(z,[-.02,0,.045,.092,.17,.26,.353,.435,.4872,.56,.66,.752,.84,.92,1.02,1.16,1.24,1.30,1.36,1.45,1.60],
              [-.02,0,.047,.104,.189,.287,.387,.470,.522,.587,.671,.753,.840,.92,1.02,1.16,1.24,1.30,1.36,1.45,1.60])
    # Left/right outlines are averaged between front and back. Preserve
    # separation at knee and ankle by scaling about the individual leg.
    knots=[0,.055,.095,.14,.205,.26,.345,.412,.4872,.56,.63,.70,.754,.80,.847,.89,.928,.962,.998,1.036,1.08,1.114,1.147,1.184,1.215,1.256,1.31,1.351,1.374,1.404,1.46]
    width=curve(z,knots,[1.081,1.095,1.119,1.135,1.135,1.11,1.074,1.075,1.089,1.11,1.135,1.158,1.181,1.196,1.192,1.182,1.197,1.199,1.166,1.088,1.018,1.004,.987,.985,.993,.982,.974,1.066,1.122,1.012,1])
    # The side reference shows both wrists and both heels, so avoid using
    # its full projected breadth as sagittal depth.
    depth=curve(z,knots,[1,1,1.035,1.070,1.098,1.088,1.052,1.025,1.042,1.065,1.106,1.129,1.16,1.181,1.189,1.184,1.166,1.140,1.106,1.072,1.049,1.05,1.089,1.121,1.119,1.048,1,1.02,1.049,1,1])
    mid=curve(z,[0,.092,.22,.35,.414,.4872,.55,.63,.702,.8,.88],
                  [.067,.067,.0695,.076,.072,.0655,.066,.069,.075,.079,.078])
    old=curve(z,[0,.092,.22,.35,.414,.4872,.55,.63,.702,.8,.88],
                  [.0658,.0658,.070,.073,.071,.0658,.064,.067,.069,.0658,.0658])
    offset=(mid-old*width)*(1-smooth(z,.70,.807))
    u=x*width+np.tanh(x/.011)*offset
    v=y*depth+.0034*np.exp(-((z-.875)/.103)**2)-.0016*np.exp(-((z-1.09)/.06)**2)
    # Smooth arm transition leaves fingertips / hands and arm length intact.
    mask=smooth(a,.091,.148)*smooth(z,1.184,1.24)
    radius=curve(a,[.06,.121,.21,.29,.333,.391,.465,.515,.61],[1,1.011,1.06,1.051,1.05,1.078,1.054,1.002,1])
    axial=curve(a,[0,.057,.115,.19,.33,.50,.70],[0,.056,.1095,.1845,.3245,.4945,.6945])
    u+=mask*(np.sign(x)*axial-u)
    v+=mask*(y*radius-v)
    h+=mask*(1.27316+(z-1.27316)*radius-h)
    return np.column_stack((u,v,h))

def run(dest):
    if dest.exists() or dest==Path(bpy.data.filepath).resolve():
        raise FileExistsError(dest)
    o=bpy.data.objects['SiroinoSotai_PC']
    rig=o.find_armature()
    g=o.data
    base=np.array([v.co for v in g.vertices])
    points=mannequin(base)
    assert len(base)==8421 and len(g.polygons)==16704 and len(g.shape_keys.key_blocks)==99
    def put(s,q):s.foreach_set('co',np.ascontiguousarray(q,dtype=np.float32).ravel())
    for key in g.shape_keys.key_blocks:
        p=np.empty_like(base,dtype=np.float32)
        key.data.foreach_get('co',p.ravel())
        d=p-base
        a=np.minimum(1,.0005/np.maximum(np.linalg.norm(d,axis=1),1e-9))
        put(key.data,points+(mannequin(base+d*a[:,None])-points)/a[:,None])
    put(g.vertices,points)
    g.update()
    bpy.ops.object.select_all(action='DESELECT')
    rig.select_set(True)
    bpy.context.view_layer.objects.active=rig
    bpy.ops.object.mode_set(mode='EDIT')
    bones=rig.data.edit_bones
    old={b.name:(b.head.copy(),b.tail.copy(),b.z_axis.copy(),b.use_connect) for b in bones}
    for b in bones:b.use_connect=False
    for b in bones:
        h,t,axis,_=old[b.name]
        p,q=mannequin(np.array([h,t]))
        b.head=Vector(p);b.tail=Vector(q);b.align_roll(axis)
    for b in bones:b.use_connect=old[b.name][3]
    bpy.ops.object.mode_set(mode='OBJECT')
    bpy.context.view_layer.update()
    for n in ['Hips','UpperLeg_L','LowerLeg_L','Foot_L','UpperArm_L','LowerArm_L','Head']:
        print(n, np.round(rig.data.bones[n].head_local,6))
    o['Hajimi fit']='mannequin-front / back / oblique side'
    bpy.ops.wm.save_as_mainfile(filepath=str(dest),compress=True)
if __name__=='__main__':run(Path(sys.argv[-1]).resolve())
