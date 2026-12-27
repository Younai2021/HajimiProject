"""Fit the fresh PC bind mesh to the three standing mannequin plates.
The source is the uniformly scaled PC in native_rig.py. No legacy fit is used.
Distances in the landmark tables are millimetres in Z-up Blender space.
"""
import sys
from pathlib import Path
import bpy
import numpy as np
from mathutils import Vector
sys.dont_write_bytecode=True
sys.path.insert(0,str(Path(__file__).resolve().parent))
from fit import curve,smooth

# Front (crown 218, floor 2515) and rear (210, 2474) are normalised to
# Hajimi's 1633 mm bare height. Ignore cat ears, the tail and the extended
# arms in width samples. Blended vertical landmarks keep the neck fixed.
Z0=[-30,0,42,92,155,230,302,380,435,491.94,564,652,730,790,835,900,977,1030,1075,1130,1190,1240,1275,1308,1340,1380,1450,1600]
Z1=[-30,0,43,101,169,253,333,416,479,543,610,695,767,826,868,926,989,1035,1082,1133,1194,1244,1279,1312,1342,1380,1450,1600]

def _outline_pass(u,v,h,arm):
    """Residuals from the full-height A pose, all lengths in mm.

    The front and rear have different shoulder and ankle heights. Use
    bilateral means for width and the visible leg for depth in the oblique
    view. In this coordinate system negative Y points towards the viewer.
    """
    side=np.sign(u)
    r=abs(u)
    # The lower neck is wider than the PC cylinder. Keep the attachment
    # ring and the head pivot unmodified. Ease into the trapezius laterally.
    collar=smooth(h,1306,1338)*(1-smooth(h,1363,1385))
    u+=u*.205*collar*(1-smooth(r,34,77))
    v+=7.2*collar*smooth(v,-25,7)
    v+=10.8*np.exp(-((h-1320)/17.)**2)*smooth(v,-2,31)*(1-smooth(r,48,98))
    # Upper sternum, lower chest, belly. Never drag the upper arms in
    # depth when correcting the rib cage. The back is too far behind the
    # reference at the waist; the shoulder blades remain independent.
    chest=(1-arm)*(1-smooth(r,85,122))
    front=curve(h,[800,856,899,944,973,1015,1050,1086,1128,1149,1170,1204,1220,1252,1288,1301,1318],
                 [2,-1,-1,1,2,-2.4,-2.5,1,3.1,8.2,-1.5,1,2,10,12,11,0])
    v-=front*smooth(h,765,812)*smooth(-v,33,85)*(1-arm)
    v-=chest*7.7*smooth(-v,8,38)*np.exp(-((h-1291)/25.)**2)
    posterior=curve(h,[770,816,848,894,924,958,991,1034,1078,1127,1188,1230],
                     [0,0,4.4,5,2.5,-2.5,-1.8,3.6,8.6,8.9,6,0])
    v-=posterior*smooth(v,-61,-11)*(1-arm)*(1-smooth(r,77,133))
    # Fill the anterior contour approaching the underarm while leaving
    # the moving inside fold clear behind it.
    u+=side*5.8*np.exp(-((h-1204)/32.)**2)*smooth(-v,37,84)*smooth(r,48,99)*(1-arm)
    # Track the lateral hip line and the inner and outer edges of the legs
    # separately. Taper corrections across the centre of each limb.
    u+=side*smooth(r,69,129)*curve(h,[770,801,841,885,933,969,1005,1043,1070],
                                  [0,1.0,1.4,2.2,3.7,2.3,.5,0,0])
    outside=smooth(r,44,101)
    edge=curve(h,[60,97,137,199,262,315,365,407,452,481,524,558,585,628,683,716,758,787,806],
               [0,1.2,2,1.2,.8,.2,1,-.6,-1,-1.4,.2,2.4,2.2,.3,-.9,1,2.4,1.2,0])
    inner=curve(h,[64,116,167,209,260,315,378,420,462,492,522,545,583,624,663,709,759,786,811],
                [0,.2,.5,2.4,2.7,1.7,-.3,.2,-2,-3.7,-4.4,-1.3,.2,-1.6,-1.4,.6,2.0,1.2,0])
    u+=side*(outside*edge+(1-outside)*inner)
    # Rear and front outlines of shin, knee and thigh, constrained at the
    # kneecap so the knee pivot moves together with the mesh.
    back=curve(h,[68,102,150,215,295,337,382,426,458,492,516,545,584,650,705,759,789,819],
               [-4,0,3,3.5,3.6,3,1,.6,2.4,5.5,6.7,4,1.3,0,-.7,-3.6,-3.2,0])
    face=curve(h,[68,100,134,167,215,303,370,423,452,489,517,542,572,609,648,687,724,770,815],
               [4,1,0,-.6,-1.9,-1.8,-.6,-1,0,2.6,5.6,2.6,-1.6,-3.6,-4.5,-3.5,-.3,1,0])
    center=curve(h,[70,210,380,490,575,723,830],[20,18,22,2,-18,-25,-16])
    portion=smooth(v-center,-33,32)
    v-=((1-portion)*face+portion*back)*smooth(h,20,80)
    # Rotate the forefoot in toward the centre while leaving each heel in
    # place, and bring up the instep. Sole contacts remain exactly at z=0.
    foot=1-smooth(h,63,123)
    toe=smooth(-v,-34,107)
    u-=side*foot*(11.2*toe+1.6*smooth(-v,-35,35)+2.5*np.exp(-((v+29)/34.)**2))
    u+=side*foot*(r-70)*(.176*np.exp(-((h-41)/19.)**2))
    # Preserve the contact patch and the toe hinge underneath the instep.
    v+=5.0*smooth(v,30,54)*smooth(h,12,42)*(1-smooth(h,71,113))
    h+=foot*smooth(h,0,26)*(2.9*smooth(-v,-10,51)+.6)
    # Shorten the projecting forefoot by 12 mm. The heel pad and the
    # ankle remain planted. Keep toe joint and distal phalanges together.
    v+=foot*curve(-v,[-180,-10,28,88,136,190],[0,0,1.3,8.5,12.6,12.6])
    return u,v,h


def fit_xyz(coords):
    x,y,z=coords.T*1000.
    a=np.abs(x)
    h=curve(z,Z0,Z1)
    # Width ratios below the inseam operate about each leg, not the body
    # axis. The bilateral displacement vanishes before the legs meet.
    cuts=[0,60,125,175,225,280,333,375,407,438,472,492,518,555,600,655,700,746,783,810,842,880,922,970,1010,1042,1072,1098,1130,1160,1190,1212,1237,1265,1307,1338,1358,1376,1400,1550]
    wide=curve(z,cuts,[.969,.995,1.01,.986,.975,.958,.934,.920,.909,.880,.887,.894,.914,.947,.992,1.008,.981,.954,.946,.950,.972,.986,.969,.979,.996,.962,.925,.941,.977,.995,1.014,1.008,.999,.99,.99,1.092,1.128,1.048,1,1])
    # Individual leg axes follow patella, calf, ankle and forefoot centres.
    leg_z=[0,64,130,210,285,347,392,436,475,493,530,570,630,685,735,775,807]
    axis0=curve(z,leg_z,[72.51,72.51,72.2,76.1,80.6,81.7,81.9,78.8,72.8,70.3,68.3,70.8,76.8,80.4,83.9,85.1,86.3])
    axis1=curve(z,leg_z,[69.3,69.3,69.8,73.1,79,80.5,80.1,76.1,68.8,64.7,64.2,69.8,73.8,75.3,78.0,80.2,82])
    offset=(axis1-axis0*wide)*(1-smooth(z,733,805))
    u=x*wide+np.tanh(x/6.)*offset
    # Oblique plate (212..2502, about 14 degrees from lateral).
    # Map sagittal cross sections about their local centre. The near and
    # far thighs overlap in projection, so don't fit the whole silhouette.
    depth=curve(z,cuts,[.822,.834,.770,.755,.794,.846,.864,.854,.850,.844,.823,.811,.864,.930,.984,1.000,.998,.995,1.012,1.058,1.108,1.166,1.133,1.115,1.148,1.138,1.061,1.065,1.077,1.024,.986,.992,1.022,1.028,1.036,1.049,1.057,1.025,1,1])
    dc=[0,65,140,230,330,380,437,490,565,675,754,805,850,898,962,1025,1070,1125,1180,1240,1280,1330,1395]
    mid=curve(z,dc,[11,11,25,24,21,17,8,-10,-22,-25,-25,-17,-8,-13,-39,-54,-56,-51,-40,-19,-5,0,0])
    shift=curve(z,dc,[0,0,3,4,7,7,5,3,1,-1,-2,-3,-2,-2,1,1,-1,-1,4,2,0,0,0])
    v=mid+(y-mid)*depth+shift
    # A small correction at the posterior hip keeps the lower back
    # continuous while leaving the anterior thigh and knee contours intact.
    v-=6.7*np.exp(-((h-900)/62.)**2)*smooth(y,2,56)
    # Keep the outer iliac line flowing into the top of the thigh.
    u+=np.sign(x)*2.2*np.exp(-((h-945)/37.)**2)*smooth(a,85,132)
    # Side-view alignment: restore the small inward curvature of the shin
    # and draw the upper rib cage back without disturbing the head pivot.
    v-=4.0*np.exp(-((z-456)/78.)**2)
    v+=7.2*np.exp(-((z-1208)/56.)**2)*smooth(z,1120,1180)
    # Ease the lower rib contour into the waist. Use the chest's central
    # contour as a depth constraint rather than extending the whole torso.
    v+=3.4*np.exp(-((h-1080)/42.)**2)*smooth(y,-32,4)
    v+=3.7*np.exp(-((h-1123)/30.)**2)*smooth(-y,70,116)
    # The arm is horizontal in the bind mesh. Match elbow and wrist reach
    # along the arm, tapering to a rigid, uniformly scaled hand.
    arm=smooth(a,89,149)*smooth(z,1198,1231)
    along=curve(a,[0,70,110.53,145,210,283,360.16,421,500,567,602.13,690,820],
                  [0,70,108.5,142,195,255,317.5,368,434,489,520.6,599.683,716.683])
    radius=curve(a,[55,106,137,170,227,290,340,378,418,462,512,545,570,602,635,800],
                   [1,1.006,1.004,.985,.956,.943,.918,.957,1.047,1.116,1.130,1.102,1.026,.90,.90,.90])
    u+=arm*(np.sign(x)*along-u)
    h+=arm*(1279.5+(z-1275.49)*radius-h)
    v+=arm*(7.82+(y-7.82)*radius-v)
    # Move the upper-arm pivots, hands and all their shape keys together.
    # Preserve arm lengths. Drop the outer clavicle ridge gradually from
    # the neck base, blending into the deltoid without flattening the chest.
    shoulder=smooth(a,39,110)*smooth(z,1197,1263)
    u-=np.sign(x)*4.5*shoulder
    h-=6.8*smooth(z,1277,1310)*smooth(a,49,114)*(1-smooth(a,131,202))
    h-=1.8*arm*smooth(a,155,238)*(1-smooth(a,242,329))*(z-1275.49)/39
    # Rebuild the deltoid arc below the shoulder tip. The reference
    # reaches 296 mm across at 1260 mm height in the lowered-arm pose.
    h+=2.5*np.exp(-((a-167)/27.)**2)*smooth(z,1277,1300)
    # Reserve space in the axillary fold as the upper arm rotates down.
    # The recess is deepest on the medial upper arm, away from the front
    # and back contour. The inset fades out before the breast and elbow.
    fold=smooth(a,62,103)*(1-smooth(a,112,158))*smooth(z,1152,1202)*(1-smooth(z,1216,1252))
    u-=np.sign(x)*2.8*fold
    h+=1.9*smooth(a,104,140)*(1-smooth(a,159,230))*(1-smooth(z,1235,1273))*smooth(z,1202,1230)
    # The side view places the deltoid a little further forward. Carry
    # the entire joint with it, tapering off along the upper arm.
    root=smooth(a,40,105)*(1-smooth(a,156,306))*smooth(z,1198,1254)
    v-=7.5*root
    u-=np.sign(x)*1.92*root
    # Restore the inside elbow contour and a rounder thenar eminence.
    elbow=curve(a,[251,302,357,408,448,478,529],[0,2,3.5,4.8,2,-1,0])
    h+=elbow*smooth(1276-z,2,28)
    v+=.55*elbow*smooth(-y,-9,12)
    palm=curve(a,[575,608,628,652,679],[0,5.4,6.2,3.9,0])
    v+=palm*smooth(-y,-3,19)
    h+=.4*palm*smooth(-y,-3,19)
    # Refine the palm width without changing finger length or the grip.
    hand=smooth(a,575,613)*(1-smooth(a,622,655))
    v+=hand*((7.82-v)*.128+1.1)
    h+=hand*((1279.5-h)*.050)
    u+=np.sign(x)*7.3*smooth(a,639,773)
    u,v,h=_outline_pass(u,v,h,arm)
    rim=smooth(z,1360,1385)
    return np.column_stack([u+rim*(x-u),v+rim*(y-v),h+rim*(z-h)])*.001

def polish(mesh,q):
    # Isotropic local fairing suppresses the hard lateral hip corner and
    # the native fold under the ribs. Avoid altering the feet, hands,
    # joint centres, neck rim, or the central gluteal crease.
    x,y,z=q.T*1000
    a=abs(x)
    def patch(cx,cz,rx,rz):
        return np.exp(-((a-cx)/rx)**2-((z-cz)/rz)**2)
    w=(.58*patch(132,935,32,52)+.34*patch(138,887,22,66)
       +.57*patch(58,1168,56,53)*smooth(-y,39,88)
       +.34*patch(32,1114,61,37)*smooth(-y,51,102)
       +.36*patch(3,1020,23,31)*smooth(-y,55,105)
       +.30*patch(75,548,62,40)+.28*patch(115,1285,47,43))
    w=np.clip(w,0,.68)
    w[w<.012]=0
    edges=np.array([edge.vertices[:] for edge in mesh.edges])
    i,j=np.vstack([edges,edges[:,::-1]]).T
    val=1/np.maximum(1e-6,np.linalg.norm(q[i]-q[j],axis=1))
    val/=np.bincount(i,weights=val,minlength=len(q))[i]
    out=q.copy()
    for _ in range(4):
        mean=np.column_stack([np.bincount(i,weights=val*out[j,d],minlength=len(q)) for d in range(3)])
        out+=(mean-out)*w[:,None]
    return out

def run(dest):
    if dest.exists():raise FileExistsError(dest)
    body=bpy.data.objects['SiroinoSotai_PC']
    assert body.get('Siroino uniform scale') and not body.get('Hajimi mannequin fit')
    mesh=body.data
    rig=body.find_armature()
    keys=mesh.shape_keys.key_blocks
    assert (len(mesh.vertices),len(mesh.polygons),len(keys),len(rig.data.bones))==(8421,16704,99,60)
    p=np.array([v.co for v in mesh.vertices])
    assert not any(k.value for k in keys)
    # Use the manufacturer's own local shape on its original topology to
    # restore the reference thorax projection. Keep the foundation editable.
    rib=np.array([v.co for v in keys['Breasts_L'].data])-p
    body0=p+rib*.64
    q=polish(mesh,fit_xyz(body0))
    # Store the original positions for the viewer's direct T-pose comparison.
    def write(seq,points):
        seq.foreach_set('co',np.ascontiguousarray(points,dtype=np.float32).ravel())
    attr=mesh.attributes.new('pc_original_basis','FLOAT_VECTOR','POINT')
    attr.data.foreach_set('vector',np.ascontiguousarray(p,np.float32).ravel())
    # Transport small shape changes in the local differential. Disabling
    # keys still collapse to the same underlying point as in the original.
    direction=np.eye(3)*.00005
    jac=np.stack([(fit_xyz(body0+d)-fit_xyz(body0-d))/.0001 for d in direction],axis=1)
    for k in keys:
        points=np.array([v.co for v in k.data])
        d=points-p
        if '_OFF' in k.name and not k.name.startswith('Nail'):
            mask=np.any(d!=0,axis=1)
            out=q.copy()
            out[mask]=fit_xyz(points[mask])
        elif k.name in ('Breasts_L','Breasts_LL','Breasts_LLL','Breasts_flat'):
            out=fit_xyz(points)
        else:
            out=q+np.einsum('ij,ijk->ik',d,jac)
        write(k.data,out)
    write(mesh.vertices,q)
    mesh.update()
    bpy.ops.object.select_all(action='DESELECT')
    rig.hide_set(False)
    rig.select_set(True)
    bpy.context.view_layer.objects.active=rig
    bpy.ops.object.mode_set(mode='EDIT')
    bones=rig.data.edit_bones
    old={b.name:(b.head.copy(),b.tail.copy(),b.z_axis.copy(),b.use_connect) for b in bones}
    for b in bones:b.use_connect=False
    for b in bones:
        head,tail,axis,_=old[b.name]
        a,t=fit_xyz(np.array([head,tail]))
        b.head=Vector(a);b.tail=Vector(t);b.align_roll(axis)
    for b in bones:b.use_connect=old[b.name][3]
    bpy.ops.object.mode_set(mode='OBJECT')
    bpy.context.view_layer.update()
    assert np.max(abs(np.array([v.co for v in keys[0].data])-q))<1e-6
    assert np.isfinite(q).all() and abs(q[:,2].min())<1e-6
    body['Hajimi mannequin fit']='v0.12'
    body['Hajimi reference']='mannequin-front.jpeg / mannequin-back.jpeg / mannequin-side.jpeg'
    print('PC fit',[(n,tuple(round(c,5) for c in rig.data.bones[n].head_local)) for n in ['UpperLeg_L','LowerLeg_L','Foot_L','UpperArm_L','LowerArm_L','Hand_L','Head']])
    bpy.ops.wm.save_as_mainfile(filepath=str(dest),compress=True)
if __name__=='__main__':run(Path(sys.argv[-1]).resolve())
