"""Direct, reversible retarget of SiroinoSotai_PC. Run on a fresh CC0 source.

No Hajimi geometry is imported. All dimensions below are in Blender metres.
The original topology, custom normals, atlas, weights, morphs, bone names
and hierarchy are retained. A smooth landmark warp is evaluated on every
stored shape, including the basis, before relocating the rest skeleton.
"""
from pathlib import Path
import sys
import bpy
import numpy as np
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree

HERE = Path(__file__).resolve().parent


def smooth(t,a,b):
    t=np.clip((t-a)/(b-a),0.,1.)
    return t*t*(3-2*t)


def curve(v,t,x):
    """Hermite interpolation with harmonic slopes, no local overshoot."""
    t,x = np.array(t),np.array(x)
    i = (np.searchsorted(t,v)-1).clip(0,len(t)-2)
    h = np.diff(t)
    m = np.diff(x)/h
    a,b = m[:-1],m[1:]
    slope = np.r_[m[0], np.divide(2*a*b,a+b,out=np.zeros_like(a),where=a*b>0), m[-1]]
    u = ((v-t[i])/h[i]).clip(0,1)
    return x[i]+(x[i+1]-x[i])*u*u*(3-2*u)+h[i]*u*(1-u)*((1-u)*slope[i]-u*slope[i+1])


def warp(pos, source):
    # Siroino has a 35 mm stock offset below its soles, and its trunk
    # bows forwards around the spine. Remove both before matching heights.
    x,y,z = pos.T
    mag = np.abs(x)
    height = curve(z,[-.04,source['sole'],.075,.11,.17,.245,.326,source['knee'],.50,.615,
                      source['hip'],.741,.7942,.859,.892,.950,source['shoulder'],1.0351,
                      1.064,source['head'],1.142595,1.25],
                     [-.084,0,.044,.098,.174,.277,.366,.4872,.608,.767,
                      .8848,.940,1.022,1.096,1.138,1.203,1.27316,1.300,
                      1.344,1.393,1.43682,1.560])
    # Independent width and depth scale. Waist half-width 84 mm, hip 128 mm,
    # shoulder joint half-width 125 mm. Keep cross-section relief intact.
    cuts=[.04,.106,.165,.267,.33,.41,.49,.56,.605,.651,.693,.742,.785,.858,.89,.956,
          1.019,1.056,1.095,1.14]
    width=curve(z,cuts,[1.01,1.05,1.13,1.152,1.116,1.07,1.11,1.083,1.056,1.026,
                       1.088,1.069,1.04,1.192,1.29,1.443,1.469,1.47,1.46,1.50])
    depth=curve(z,cuts,[1.123,1.078,1.070,1.101,1.096,.955,.975,1.051,1.060,1.039,
                      1.069,1.087,1.115,1.261,1.223,1.278,1.297,1.362,1.391,1.414])
    # Center the lower leg on the ankle/shin. Blend the bilateral offsets
    # out as the upper thighs flow into the single connected pelvic surface.
    thigh=1-smooth(z,.49,.68)
    shift=(.0658-.0559*width)*thigh
    u=x*width+shift*np.tanh(x/.011)
    # Follow the native sagittal curvature without retaining the 4 cm
    # shift of the waist relative to the line between the foot and neck.
    behind=curve(z,[.035,.09,.16,.29,.383,.42,.50,.595,.64,.704,.75,.814,
                    .866,.911,.951,.983,1.01,1.035,1.058,1.10,1.13,1.18],
                  [-.008,-.008,-.007,-.013,-.019,-.015,-.006,.009,.012,.012,.023,.038,
                   .050,.043,.025,.015,.007,.003,-.003,.009,.016,.016])
    v=y*depth+behind+.0032*np.exp(-((z-.864)/.068)**2)
    # Independent length axes on the native T-pose. The biceps and wrist
    # diameters do not inherit the horizontal scale used for the torso.
    shoulder,elbow,wrist = source['arm'],source['elbow'],source['wrist']
    arm_end=.1253+.14*np.linalg.norm([.482,1.384,.21])
    wrist_end=arm_end+.14*np.linalg.norm([.531,1.218,.08])
    aknots=[.03,shoulder,elbow,wrist,.72]
    ax=curve(mag,aknots,[.044,.1253,arm_end,wrist_end,wrist_end+(.72-wrist)*1.16])
    arm_rad=curve(mag,[.063,.112,.215,elbow,.342,.398,.445,.477,.552],
                      [1.35,1.285,1.167,1.184,1.182,1.192,1.186,1.145,1.14])
    av=(y-.006)*arm_rad
    ah=(z-source['shoulder'])*arm_rad+1.27316
    mix=smooth(mag,.057,.111)*smooth(z,.923,.983)
    return np.column_stack((u+(np.sign(x)*ax-u)*mix,v+(av-v)*mix,height+(ah-height)*mix))


def fit(dest):
    mesh = bpy.data.objects['SiroinoSotai_PC']
    rig = bpy.data.objects['Armature']
    for ob in list(bpy.data.objects):
        if ob not in (mesh,rig):
            bpy.data.objects.remove(ob,do_unlink=True)
    geo = mesh.data
    rig.hide_set(False)
    mesh.hide_set(False)
    rig.hide_render = mesh.hide_render = False
    mesh.hide_viewport = rig.hide_viewport = False
    rig.data.pose_position='POSE'
    orig = rig.data.bones
    heads = {k:np.array(b.head_local) for k,b in orig.items()}
    tips = {k:np.array(b.tail_local) for k,b in orig.items()}
    axes = {k:b.matrix_local.to_3x3().copy() for k,b in orig.items()}
    parents={b.name:b.parent.name if b.parent else None for b in orig}
    zero=np.array([v.co[:] for v in geo.vertices])
    src=dict(sole=np.min(zero[:,2]),knee=heads['LowerLeg_L'][2],hip=heads['UpperLeg_L'][2],
             shoulder=heads['UpperArm_L'][2],head=heads['Head'][2],
             arm=heads['UpperArm_L'][0],elbow=heads['LowerArm_L'][0],wrist=heads['Hand_L'][0])
    pts=warp(zero,src)
    # Linearize the body field for each morph, without overwriting the
    # source blend. Re-select hidden groups after unlocking the active layer.
    def put(seq,p):
        seq.foreach_set('co',np.ascontiguousarray(p,dtype=np.float32).ravel())
    for key in geo.shape_keys.key_blocks:
        co=np.empty_like(zero,dtype=np.float32)
        key.data.foreach_get('co',co.ravel())
        # Region classification is evaluated at rest. Linearized displacements
        # for OFF/Slim shapes prevent a sleeve crossing into the torso field.
        delta = co-zero
        t=np.minimum(1,.001/np.maximum(np.linalg.norm(delta,axis=1),1e-10))
        warped=pts+(warp(zero+t[:,None]*delta,src)-pts)/t[:,None]
        put(key.data,warped)
        key.value=0
    put(geo.vertices,pts)
    geo.update()
    bpy.ops.object.select_all(action='DESELECT')
    rig.select_set(True)
    bpy.context.view_layer.objects.active=rig
    bpy.ops.object.mode_set(mode='EDIT')
    edit=rig.data.edit_bones
    joined={b.name:b.use_connect for b in edit}
    for b in edit:
        b.use_connect=False
    pos=lambda p: warp(np.asarray([p]),src)[0]
    h={k:pos(v) for k,v in heads.items()}
    t={k:pos(v) for k,v in tips.items()}
    h['Hips']=np.array([0,0,.938])
    h['Spine']=np.array([0,0,1.022])
    h['Chest']=np.array([0,0,1.134])
    h['Neck']=np.array([0,0,1.300])
    h['Head']=np.array([0,0,1.393])
    t['Head']=np.array([0,0,1.492])
    for k,v in zip(['Hips','Spine','Chest','Neck'],['Spine','Chest','Neck','Head']):
        t[k]=h[v]
    for s,side in [(1,'_L'),(-1,'_R')]:
        h['UpperLeg'+side]=np.array([s*.0658,0,.8848])
        h['LowerLeg'+side]=np.array([s*.0658,-.02254,.4872])
        h['Foot'+side]=np.array([s*.0658,.011,.092])
        h['Toe'+side]=np.array([s*.0658,-.0943,.0082])
        t['Toe'+side]=np.array([s*.0658,-.146,.0082])
        for k,v in [('UpperLeg','LowerLeg'),('LowerLeg','Foot'),('Foot','Toe'),
                    ('Shoulder','UpperArm'),('UpperArm','LowerArm'),('LowerArm','Hand')]:
            t[k+side]=h[v+side]
        for k in ['UpperArm','LowerArm']:
            h[k+'_Twist'+side]=h[k+side]
            t[k+'_Twist'+side]=(h[k+side]+t[k+side])*.5
    for b in edit:
        b.head=Vector(h[b.name])
        b.tail=Vector(t[b.name])
        b.align_roll(axes[b.name].col[2])
    for b in edit:
        if joined[b.name]:
            b.use_connect=True
    bpy.ops.object.mode_set(mode='OBJECT')
    for b in rig.pose.bones:
        b.matrix_basis=Matrix.Identity(4)
    bpy.context.view_layer.update()
    assert parents=={b.name:b.parent.name if b.parent else None for b in rig.data.bones}
    print('FITTED rig',len(orig),'bones. mesh',len(pts),'points',len(geo.polygons),'polygons.',
          len(geo.shape_keys.key_blocks),'morphs',flush=True)
    geo.calc_loop_triangles()
    f=np.array([q.vertices for q in geo.loop_triangles])
    print('Triangles',len(f),'xyz bounds',pts.min(0),pts.max(0))
    tree=BVHTree.FromPolygons(pts,f,all_triangles=True)
    hits=tree.overlap(tree)
    if hits:
        print('self-disjoint',len(hits),np.round(pts[f[np.unique(hits)]].min((0,1)),4),
              np.round(pts[f[np.unique(hits)]].max((0,1)),4))
    for name in ['Hips','UpperLeg_L','LowerLeg_L','Foot_L','Toe_L','Spine','Chest','Neck','Head',
                 'Shoulder_L','UpperArm_L','LowerArm_L','Hand_L','MiddleDistal_L']:
        b=rig.data.bones[name]
        print(name,np.round(b.head_local,5),np.round(b.tail_local,5),round(b.length,5))
    scene=bpy.context.scene
    scene.frame_set(1)
    dg=bpy.context.evaluated_depsgraph_get()
    evaluated=mesh.evaluated_get(dg)
    coords=np.array([v.co[:] for v in evaluated.data.vertices])
    print('Rest mismatch',np.max(np.abs(coords-pts)))
    print('neck',pts[pts[:,2]>1.39].min(0),pts[pts[:,2]>1.39].max(0))
    assert len(coords)==len(pts) and np.allclose(coords,pts,atol=1e-5)

    rig.data.display_type='STICK'
    rig.show_in_front=False
    rig.select_set(False)
    mesh.select_set(True)
    bpy.context.view_layer.objects.active=mesh
    mesh['fit_source']='SiroinoSotai_PC · Siroino Works · CC0'
    mesh['fit_target']='Hajimi · upright T, native skeleton and morphs'
    bpy.context.preferences.filepaths.save_version=0
    if Path(bpy.data.filepath).resolve()==dest.resolve():
        raise ValueError('Never overwrite the original')
    bpy.ops.wm.save_as_mainfile(filepath=str(dest),compress=True)


if __name__=='__main__':
    target=Path(sys.argv[sys.argv.index('--')+1]).resolve()
    if target.exists(): raise FileExistsError(target)
    fit(target)
