"""Apply the second mannequin fit to a v0.9 HD master, in millimetres.
Run Blender in background on a copy, with -- <new.blend>. The calibrated
Siroino PC rest sections are the guide, not its weights or animation rig.
"""
import sys
from pathlib import Path
import numpy as np

def smooth(t,lo,hi):
    u=np.clip((t-lo)/(hi-lo),0.,1.)
    return u*u*(3.-2.*u)

def bell(x,centre,radius):
    return np.exp(-((x-centre)/radius)**2)

def profile(t,rows):
    """C1 longitudinal interpolation. Flat tangents at extrema avoid overshoot."""
    a=np.asarray(rows,dtype=float)
    r=a[:,0]
    v=a[:,1:]
    sec=np.diff(v,axis=0)/np.diff(r)[:,None]
    m=np.zeros_like(v)
    m[1:-1]=np.where(sec[1:]*sec[:-1]>0,2.*sec[1:]*sec[:-1]/np.where(
        np.abs(sec[1:]+sec[:-1])>1e-12,sec[1:]+sec[:-1],1),0)
    i=np.clip(np.searchsorted(r,t)-1,0,len(r)-2)
    h=r[i+1]-r[i]
    u=np.clip((t-r[i])/h,0,1)[:,None]
    return (v[i]+(v[i+1]-v[i])*u*u*(3.-2.*u)+
            h[:,None]*u*(1-u)*((1-u)*m[i]-u*m[i+1])).T

def refit(points,torso):
    # X lateral, D anterior, H above floor. The hip breadth at 850 mm
    # and waist at 1083 mm are 306 and 170 mm on the fitted PC donor.
    # Keep the toe/heel support plane, neck insertion and hand rig fixed.
    x,y,h=points.T
    d=-y
    a=np.abs(x)
    side=np.sign(x)
    core=torso.astype(float)
    front=smooth(d,-8,54)
    back=1-smooth(d,-57,4)
    # section: height, lateral change at the outside, depth front/back,
    # change at medial leg, old lateral and medial landmarks
    lateral,anterior,posterior,inside,outer,inner=profile(h,[
        (95,0,0,0,0,92,40),(175,0,0,2,0,92,41),
        (270,-2,0,2,1,108,35),(330,-2,0,1,1,117,32),
        (392,1,2,1,-2,120,34),(451,3,2,1,-3,109,34),
        (480,2.5,1,3,-2.4,102,32),(510,2,0,4,-2.6,102,26),
        (550,2,3,4,-3,103,23),(600,3,9,1,-3,111,20),
        (665,7,14,0,-5,122,19),(720,12,16,2,-7,129,17),
        (775,22,15,5,-7,128,13),(820,28.7,14,12,-6,126,11),
        (867,26.5,14,21,-3,127,11),(900,22,13,24,0,125,0),
        (940,18,12,14,0,118,0),(980,16,9,5,0,106,0),
        (1020,12,6,2,0,94,0),(1050,7,6,-2,0,86,0),
        (1083,2,6,-3,0,82,0),(1100,2,6,0,0,81,0),
        (1130,-2,5,6,0,93,0),(1170,-7,0,9,0,112,0),
        (1210,-9,0,10,0,120,0),(1250,-4,0,7,0,112,0),
        (1300,0,0,0,0,85,0),(1340,0,0,0,0,36,0)])
    # Cross the inseam continuously. Never use separate left/right
    # transforms on the shared pelvic ring.
    across=(a-inner)/(outer-inner)
    amount=inside+(lateral-inside)*across
    dx=amount*np.tanh(a/8)*core
    dd=(front*anterior-back*posterior)*core
    # Move the leg opening down without lowering the bony hip pivot.
    dh=(-26*bell(h,871,96)*(1-smooth(a,5,128))-5*bell(h,912,95))*core
    # The rear arc has its maximum behind the femoral head, not the waist.
    seat=(6.5*bell(a,58,43)*bell(h,864,71)-8*bell(a,0,18)*bell(h,900,66))
    dd-=back*seat*core
    # Soften the former sock-facing upper leg ring, narrow the inside
    # of the upper thigh less than the outside as it approaches the knee.
    dx+=core*bell(a,76,76)*bell(h,802,71)*1.7*np.tanh((a-70)/45)
    dd+=front*(8*bell(a,0,42)*bell(h,897,44)
               +3*bell(a,82,32)*bell(h,802,102))*core
    # Rib cage and paired pectoral arcs. The original front is a continuous
    # ridge following the costume. Roll each surface towards the sternum.
    trunk=core*(1-smooth(a,103,128))
    arch=np.exp(-(((a-54)/44)**2+((h-1198)/50)**2)**1.28)
    sternum=bell(a,0,31)*bell(h,1202,48)
    dd+=trunk*front*(27*arch-14*sternum
        -5.5*bell(h,1154+0.0025*(a-54)**2,14)*bell(a,54,49)
        +4*bell(a,28,31)*bell(h,1021,65)
        -2.7*bell(a,0,6.8)*bell(h,1029,11))
    dh-=trunk*front*(8*arch+2*bell(h,1175,40))
    # Spread the shift at the shoulder across the entire welded arm socket.
    # Arm and torso tags overlap at the 32-point join.
    socket=smooth(a,77,116)*smooth(h,1190,1250)
    dx*=1-socket
    dd*=1-socket
    dx-=smooth(a,60,152)*(17*bell(h,1280,108)+5*bell(h,1100,112))
    dd-=smooth(a,105,167)*bell(h,1265,57)*5
    dh+=smooth(a,51,115)*bell(h,1300,46)*5
    dh+=smooth(a,147,211)*bell(h,1060,113)*4
    # Preserve the original contact and pivot. The lower patellar edge
    # is a shallow transition, not a circumferential groove.
    dd+=core*front*(1.7*bell(h,520,19)*bell(a,64,19)-1.2*bell(h,483,13))
    # Ease the narrow neck ring formerly hidden by hair and the collar.
    neck=bell(h,1359,10.8)*core*(1-smooth(a,33,49))
    dx+=.105*a*neck
    dd+=.081*d*neck
    delta=np.column_stack((side*dx,-dd,dh))
    return delta


def relax(pts,edges):
    """Fair the formerly garment-shaped rings in the released pose only.
    Edge-length weighting reduces drift at transitions in vertex density.
    Keep anatomy at the neck, hands, knee and ankle outside the mask.
    """
    x,y,h=pts.T
    radius=np.abs(x)
    mask=smooth(h,550,725)*(1-smooth(h,972,1040))*(1-smooth(radius,166,195))
    mask=np.maximum(mask,.35*smooth(h,1090,1155)*(1-smooth(h,1220,1270))*(1-smooth(radius,90,110))*smooth(-y,10,45))
    i,j=np.vstack((edges,edges[:,::-1])).T
    use=mask[i]>0
    i,j=i[use],j[use]
    weights=1/np.maximum(1,np.linalg.norm(pts[i]-pts[j],axis=1))
    norm=np.bincount(i,weights,minlength=len(pts))
    weights/=norm[i]
    q=pts.copy()
    for _ in range(24):
        mean=np.stack([np.bincount(i,weights*axis[j],minlength=len(q)) for axis in q.T],axis=1)
        q+=(mean-q)*(.45*mask[:,None])
    return q

def apply():
    from model_data import linked_parts,attr_values,set_points
    obj=linked_parts()['Body']
    g=obj.data
    if obj.get('Hajimi mannequin fit') or len(g.vertices)!=76383:
        raise ValueError('Requires the unmodified v0.9 HD body')
    keys=g.shape_keys.key_blocks
    natural=keys['自然体']
    q=attr_values(natural.data,3,'co').astype(float)*1000
    arms={v.index for v in obj.vertex_groups if v.name in ('素体 · 右臂与手','素体 · 左臂与手')}
    torso=np.array([not any(w.group in arms for w in v.groups) for v in g.vertices])
    if len(arms)!=2:raise ValueError('Missing HD arm selection')
    delta=refit(q,torso)
    edges=np.empty((len(g.edges),2),np.int32)
    g.edges.foreach_get('vertices',edges.ravel())
    delta=relax(q+delta,edges)-q
    if not np.isfinite(delta).all():raise ValueError('Invalid offsets')
    # Work on the independent mannequin. Preserve the legacy fitted rest
    # surface until the existing garments are re-cut for this silhouette.
    set_points(natural.data,(q+delta)*.001)
    g.update()
    obj['Hajimi mannequin fit']='v0.10 · mannequin front, back, oblique, seated'
    print('New rest profile, mm. Max changes:',np.abs(delta).max(axis=0))

if __name__=='__main__':
    import bpy
    sys.dont_write_bytecode=True
    sys.path.insert(0,str(Path(__file__).resolve().parent))
    dest=Path(sys.argv[sys.argv.index('--')+1]).resolve()
    if dest.exists() or dest==Path(bpy.data.filepath).resolve():raise FileExistsError(dest)
    apply()
    bpy.ops.wm.save_as_mainfile(filepath=str(dest),compress=True)
