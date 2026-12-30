"""Retarget the segmented FBX shirt to the PC torso. Run after reference.py.
The scans have open borders through skin, trim and hair. Re-sample those panels
on a radial chart of the torso. Keep the separate chest jewel at native resolution.
Units throughout are PC bind coordinates, with d measured down from the crown.
"""
import base64, json, zlib
from pathlib import Path
import numpy as np
from ornament import star

work = Path('workspace/refit')
source = Path('src/generated')
pc = json.loads((source/'siroino.json').read_text())
ref = np.load(work/'body.npz')
def decode(key,t):
    return np.frombuffer(zlib.decompress(base64.b64decode(pc[key])),t)
def encode(v,t):
    return base64.b64encode(zlib.compress(np.asarray(v,t).tobytes(),9)).decode()
def donor(i):
    p=(ref[f'p{i}']-[.004,0,.049])*1.7993914933250543
    return (p-[0,1.5344,0])/.14,ref[f't{i}'],ref[f'c{i}']
def center(d):
    return np.interp(d,[.85,1.15,1.4,1.65,1.92,2.22,2.6,2.84,3.25,3.6],
                     [.05,-.03,0,.12,.24,.32,.39,.405,.35,.31])
def polar(p):
    x,y,z=p.T
    z=z-center(-y)
    return np.degrees(np.arctan2(x,z)),-y,np.hypot(x,z)
def bell(x):
    return np.exp(-x*x)
def smooth(x,lo,hi):
    u=np.clip((x-lo)/(hi-lo),0,1)
    return u*u*(3-2*u)
def blend(a,b,t):
    return a+(b-a)*t

# Sample both sides on a half turn. Isolate the spine from arm and armpit
# triangles before casting, so raised arms cannot pull out the side seams.
def atlas(layers,body=False):
    w,h=361,321
    out=np.zeros((h,w))
    for p,f in layers:
        a,d,r=polar(p)
        good=(d>.59)&(d<3.97)&(np.abs(p[:,0])<.976)&(r<1.12)
        f=f[good[f].all(1)]
        x,y=np.abs(a)*2,(d-.6)*100
        for i,j,k in f:
            x0,x1,x2=x[i],x[j],x[k]
            y0,y1,y2=y[i],y[j],y[k]
            l=max(0,int(np.ceil(min(x0,x1,x2))))
            u=min(w-1,int(max(x0,x1,x2)))
            t=max(0,int(np.ceil(min(y0,y1,y2))))
            b=min(h-1,int(max(y0,y1,y2)))
            if u<l or b<t or u-l>120:continue
            det=(x1-x0)*(y2-y0)-(x2-x0)*(y1-y0)
            if abs(det)<1e-9:continue
            X=np.arange(l,u+1)-x0
            Y=np.arange(t,b+1)[:,None]-y0
            m=(X*(y2-y0)-Y*(x2-x0))/det
            n=(Y*(x1-x0)-X*(y1-y0))/det
            q=out[t:b+1,l:u+1]
            np.maximum(q,np.where((m>=0)&(n>=0)&(m+n<=1),r[i]+m*(r[j]-r[i])+n*(r[k]-r[i]),0),out=q)
    if body:
        for row in out:
            use=np.flatnonzero(row)
            if len(use):row[:]=np.interp(np.arange(w),use,row[use])
    return out
def blur(q,n):
    for _ in range(n):
        p=np.pad(q,1,mode='edge')
        q=(4*q+p[1:-1,2:]+p[1:-1,:-2]+p[2:,1:-1]+p[:-2,1:-1])/8
    return q
def sample(grid,a,d):
    x,y=np.clip(np.abs(a)*2,0,359.999),np.clip((d-.6)*100,0,319.999)
    i,j=x.astype(int),y.astype(int)
    return blend(blend(grid[j,i],grid[j,i+1],x-i),blend(grid[j+1,i],grid[j+1,i+1],x-i),y-j)

base,faces=decode('position','f').reshape(-1,3),decode('faces','H').reshape(-1,3)
body=atlas([(base,faces)],True)
scan=atlas([donor(i)[:2] for i in (11,51)])
p,f,_=donor(6)
belt=atlas([(p,f[(p[f,1].min(1)>-3.5)&(p[f,2].min(1)>-.38)])])
belt[:161]=0
scan=np.maximum(scan,belt)
weight=blur((scan>0).astype(float),28)
relief=blur(scan,28)/np.maximum(weight,.001)
D,A=np.mgrid[.6:3.801:.01,0:180.1:.5]
# The deep central depression in the bare PC is behind a taut bridge of
# satin. Preserve the FBX section, including the shallow valley at its seam.
ease=.028+.015*bell((D-1.15)/.2)+.016*bell((D-2.08)/.3)*bell((A-84)/24)
r=body+ease
low=np.clip(relief-r,0,.065+.23*bell(A/17)*bell((D-1.95)/.49))
r+=low*smooth(weight,.08,.7)*.78*(1-.83*smooth(D,2.58,2.98))
r=np.maximum(r,(.485+.192*bell((D-1.89)/.39))*(1-.02*bell(A/7))*np.clip((D-1.25)*3.6,0,1)*np.clip((2.82-D)*3.3,0,1)*np.exp(-(A/33)**4))
r=np.maximum(blur(r,38),body+.016)
# Prevent the scan from extending onto the horizontal T-pose arms.
r=np.minimum(r,np.interp(D,[.7,1,1.13,1.25,1.47,1.75,1.95,2.4,3.4],[.34,.34,.49,.63,.81,.85,.92,.95,1]))
def project(a,d,add=0):
    R=sample(r,a,d)+add
    alpha=np.radians(a)
    return np.stack((np.sin(alpha)*R,-d,center(d)+np.cos(alpha)*R),axis=-1)

points=[];colors=[];triangles=[];uvs=[]
def mesh(p,t,c,uv):
    triangles.append(t+sum(len(v) for v in points))
    points.append(p.reshape(-1,3))
    colors.append(np.broadcast_to(c,p.shape).reshape(-1,3))
    uvs.append(uv.reshape(-1,2))
def surface(a,d,h,c,reverse=False):
    p=project(a,d,h)
    ids=np.arange(a.size).reshape(a.shape)
    i,j,k,l=ids[:-1,:-1],ids[1:,:-1],ids[:-1,1:],ids[1:,1:]
    t=np.stack([i,j,k,k,j,l],axis=-1).reshape(-1,3)
    mesh(p,t[:,::-1] if reverse else t,c,np.stack((a/360+.5,1-(d-.8)/2.75),axis=-1))
navy=np.array([55,40,86]); velvet=np.array([73,54,109]); silver=np.array([222,209,239])
gold=np.array([241,201,147]);wine=np.array([114,74,144])
def tint(rgb,c,t):
    return blend(rgb,c,np.asarray(t)[...,None])
def trim(a,d,offset,width=.009,shade=gold):
    # A separate rounded piping, including an inward return instead of a
    # single double-sided plane. Offset is local to the supporting panel.
    p=project(a,d,offset)
    tangent=np.gradient(p,axis=0)
    tangent/=np.maximum(np.linalg.norm(tangent,axis=1)[:,None],1.e-8)
    n=np.stack([np.sin(np.radians(a)),np.zeros_like(a),np.cos(np.radians(a))],1)
    b=np.cross(tangent,n)
    b/=np.maximum(np.linalg.norm(b,axis=1)[:,None],1.e-8)
    n=np.cross(b,tangent)
    ang=np.linspace(0,2*np.pi,7)[:,None,None]
    v=p+width*(np.cos(ang)*n+np.sin(ang)*b)
    ix=np.arange(v.size//3).reshape(v.shape[:2])
    t=np.stack([ix[:-1,:-1],ix[:-1,1:],ix[1:,:-1],ix[1:,:-1],ix[:-1,1:],ix[1:,1:]],-1).reshape(-1,3)
    mesh(v,t,shade*(.88+.12*np.cos(ang)),np.broadcast_to(np.stack((.5+a/360,1-(d-.8)/2.75),1),(*v.shape[:2],2)))
def edge(a,d,offset,shade=navy,depth=.034):
    k=np.array([0,.23,1])[:,None]
    # Turn inwards only as far as the current skin allows, including
    # where the collar sweeps onto the clavicle.
    room=sample(r,a,d)+offset-sample(body,a,d)
    wall=np.clip(room-.014,.004,depth)
    surface(a+k*0,d+k*0,offset-wall*k,shade*(1-.36*k[:,:,None]))
def profile(a,n):
    return np.interp(np.abs(a),*np.array(n).T)
def upper(a):
    return profile(a,[(0,2.13),(12,2.023),(26,1.902),(40,1.839),(53,1.793),(60,1.816),
                      (74,1.965),(88,2.029),(105,2.016),(119,1.983),(137,2.018),(157,2.078),(180,2.188)])
def hem(a):
    return profile(a,[(0,2.68),(16,2.74),(52,2.88),(100,2.97),(134,3.06),(160,3.13),(180,3.19)])
# The lower edge of the back panel rises to a shallow arch. Its opening
# remains UV-separated at the centre back, with uninterrupted skin below.
def panel_end(a):
    return np.minimum(hem(a), profile(a,[(0,3.8),(130,3.36),(140,3.16),(146,3.04),
                                      (155,2.887),(165,2.792),(180,2.745)]))
a=np.linspace(-180,180,225)
u=np.linspace(0,1,48)[:,None]
d=blend(upper(a),panel_end(a),u)
A=a+u*0
q=abs(A)
dart=bell((q-(42+6*(d-2)))/1.22)*bell((d-2.13)/.44)
shade=tint(navy,velvet,.58*bell((d-2.03)/.23)+.14*dart)
shade=tint(shade,[138,105,168],dart*.75)
rear=smooth(q,132,158)
shade=tint(shade,[98,70,152],rear*(.19+.45*bell((d-2.265)/.28)))
surface(A,d,.004*dart,shade)
for line in [upper(a),panel_end(a)]:
    edge(a,line,0)
    trim(a,line,.003,.009)
trim(a,upper(a)+.031,.003,.005,np.array([153,128,187]))
# Deep collar with a curved V notch and contoured shoulder openings.
def roll(a):
    return .86+.121*bell(a/25)+.01*bell(a/130)
def collar(a):
    return profile(a,[(0,1.338),(25,1.33),(49,1.28),(80,1.124),(100,1.103),(121,1.15),(152,1.245),(180,1.302)])
u=np.linspace(0,1,19)[:,None]
A=a+0*u;d=blend(roll(a),collar(a),u)
surface(A,d,.007+.008*bell((u-.78)/.108),tint(navy,velvet,.2+.7*bell((u-.65)/.21)))
for line in [roll(a),collar(a)]:
    edge(a,line,.007,depth=.048)
    trim(a,line,.012,.008)
trim(a,roll(a)+.037,.014,.005,silver)
for sign in [-1,1]:
    # The narrow suspenders follow the shoulder blades, with their ends
    # tucked below the collar and the V at the edge of the satin panel.
    u=np.linspace(0,1,54)[:,None];v=np.linspace(-1,1,8)
    A=sign*(158-20*smooth(u,0,.92)+v*(5.5-2.05*u))
    d=blend(collar(A)-.016,upper(A)+.022,u)
    lift=.003+.005*np.sin(np.pi*u)
    surface(A,d,lift,tint(velvet,[169,129,220],.42*bell(v*1.5)),sign<0)
    for k in [0,-1]:
        trim(A[1:-1,k],d[1:-1,k],lift[1:-1,0],.0065)
    # Two bands frame the bare diamond beside the jewel.
    u=np.linspace(0,1,42)[:,None];v=np.linspace(0,1,23)
    A=sign*blend(4+43*v,50+14*v,u)
    d=blend(collar(sign*(4+43*v))-.04,upper(sign*(50+14*v))+.052,u)
    surface(A,d,.002,tint(velvet,navy,.63*u),sign<0)
    for k in [0,-1]:
        edge(A[3:-3,k],d[3:-3,k],.001)
        trim(A[2:-4,k],d[2:-4,k],.007,.009)
    trim(A[3:-4,3],d[3:-4,3],.006,.005,silver)
    # Fine princess seam, end below the sash.
    t=np.linspace(0,1,50)
    x=sign*(41.1+5.6*t-3*bell(t/.42))
    trim(x,blend(upper(x)+.025,2.56,t),.006,.0055,np.array([185,150,203]))
    # Back tapes cross at the small central brooch. Distinct, rounded
    # hems keep the cutout readable in silhouette and under side lighting.
    u=np.linspace(0,1,90)[:,None];v=np.linspace(-1,1,7)
    d=2.633+.302*(2*u-1)+.042*v
    A=sign*(180-77*(1-2*u)+1.3*v)
    A=(A+180)%360-180
    layer=.022+sign*.006-.022*smooth(u,.665,.764)
    surface(A,d,layer,tint(wine,[192,146,227],.44*bell(v)),sign<0)
    for k in [0,-1]:
        trim(A[:,k],d[:,k],layer[:,0]+.002,.006,gold)
# The double V belt covers the join to the hanging front panel.
a=np.linspace(-180,180,201)
u=np.linspace(0,1,19)[:,None];A=a+u*0
start=profile(a,[(0,2.262),(22,2.335),(60,2.48),(90,2.585),(117,2.61),(130,2.7),(145,2.91),(161,3.012),(180,3.082)])
end=hem(a)+.049+.037*smooth(abs(a),136,180)
d=blend(start,end,u)
surface(A,d,.022+.014*np.sin(np.pi*u),tint(wine,[158,103,194],.58*np.sin(np.pi*u)+.13*bell(A/35)))
for line in [start,end]:
    edge(a,line,.022);trim(a,line,.025,.011)
trim(a,end-.039,.03,.005,silver)
# Measure the scan of the four-point star. Use the same cut for the matching
# stones at the throat, waist, spine and corners of the sash.
stone,f,c=donor(61)

def backing(p):
    # Recess the socket into the satin. The rear of an FBX jewel can
    # otherwise extend through the neck or chest on a different figure.
    a,d,rad=polar(p.reshape(-1,3))
    minimum=sample(body,a,d)+.014
    depth=minimum-rad
    add=.5*(depth+np.hypot(depth,.003))
    normal=np.stack((np.sin(np.radians(a)),np.zeros_like(a),np.cos(np.radians(a))),axis=1)
    return p+(normal*add[:,None]).reshape(p.shape)
def gem(angle,d,scale,offset,tone=False):
    # Use the donor's measured extent, with separate corners for each
    # facet and a continuous gold bezel instead of blurred sampled colours.
    axis=np.radians(angle)
    X=np.array([np.cos(axis),0,-np.sin(axis)])
    rx,ry,rz=np.ptp(stone,axis=0)*.5*scale
    p,t,col=star(project(np.array(angle),np.array(d),offset+.025*scale),
                   X,[0,1,0],rx,ry,.66*rz,'gold' if tone else 'ice')
    p=backing(p)
    uv=np.stack(((p@X)/rx*.49+.5,(p[:,1]+d)/ry*.49+.5),1)
    mesh(p,t,col,uv)
# A metal spine and two articulated links carry the pendants across
# the open front. Fit the back plates into the cloth, including the
# extreme tips that would float away from the curved belly and back.
def setting(angle,d,scale,offset,depth):
    a=np.linspace(0,2*np.pi,33)[None,:]
    h=np.linspace(0,1,8)[:,None]
    normal=np.array([np.sin(np.radians(angle)),0,np.cos(np.radians(angle))])
    side=np.array([normal[2],0,-normal[0]])
    pin=project(np.array(angle),np.array(d),offset)
    q=pin+(.087*scale*np.cos(a))[:,:,None]*side+(.127*scale*np.sin(a))[:,:,None]*[0,1,0]
    # Interpolate from the contoured inner rim to the setting, keeping
    # intermediate rows distinct even when the original shank was deep.
    start=backing(q-.86*depth*normal)
    stop=backing(q+.14*depth*normal)+.003*normal
    v=blend(start,stop,h[:,:,None])
    ix=np.arange(h.size*a.size).reshape(v.shape[:2])
    t=np.stack([ix[:-1,:-1],ix[:-1,1:],ix[1:,:-1],ix[1:,:-1],ix[:-1,1:],ix[1:,1:]],-1).reshape(-1,3)
    mesh(v,t,[162,119,96],np.stack(np.broadcast_arrays(a/(2*np.pi),h),-1))
for ang,level,scale,offset,depth in [(0,1.427,.73,.035,.11),(0,1.855,.97,.004,.29),
    (0,2.285,.51,.034,.098),(0,2.72,.91,.051,.127),(180,2.633,.48,.048,.065)]:
    setting(ang,level,scale,offset,depth)
idx=np.linspace(1.28,2.28,96)
for angle in [-1.65,1.65]:
    trim(idx*0+angle,idx,.009,.009,gold)
surface(np.broadcast_to([-1.8,1.8],(len(idx),2)),np.repeat(idx[:,None],2,axis=1),.008,velvet)
gem(0,1.855,.95,.003)
gem(0,1.427,.736,.022,False)
gem(0,2.285,.52,.029,True)
gem(0,2.72,.966,.05,False)
gem(180,2.633,.646,.058,False)

# Vertex IDs are stored in the native PC topology instead of the UV-split
# display buffer. Retain a band of intact skin around every exposed opening.
a,d,_=polar(base)
interior=((d>upper(a)+.076)&(d<panel_end(a)-.052))|((d>roll(a)+.04)&(d<collar(a)-.032))
interior&=abs(base[:,0])<.855
# A shallow millimetre-scale pressure field on the remaining skin edges.
# It is evaluated only for the outfit, never on the unmodified body.
collar_band=smooth(d-roll(a),-.035,.072)*(1-smooth(d-collar(a),-.03,.035))
cup_band=smooth(d-upper(a),-.051,.038)*(1-smooth(d-panel_end(a),-.072,.01))
pressure=np.maximum(.013*collar_band,.016*cup_band)*(1-smooth(abs(base[:,0]),.73,.85))
p=np.vstack(points);f=np.vstack(triangles);c=np.vstack(colors);uv=np.vstack(uvs)
# Weld only coincident seam pairs of the same finish. Keep UV splits
# on hardware and use the continuous chart for cloth movement.
p[np.abs(p)<1.e-8]=0
assert len(p)<65536 and len(c)==len(p)==len(uv) and np.isfinite(p).all()
# Bake attachment IDs once. The runtime only reconstructs the continuous
# interpolation weights on the fitted PC mesh, never searches a whole torso.
skin=decode('skin','B').reshape(len(base),-1)
weight=decode('weight','f').reshape(len(base),-1)
dominant=skin[np.arange(len(base)),np.argmax(weight,axis=1)]
use=np.asarray(['Arm' not in pc['bones'][i] for i in dominant])
pool=np.flatnonzero(use & (np.abs(base[:,0])<=.83) & (base[:,1]>=-3.7) & (base[:,1]<=-.7))
anchors=[]
for chunk in np.array_split(p.astype('f'),128):
    d2=sum((chunk[:,k,None]-base[pool,k])**2 for k in range(3))
    near=np.argpartition(d2,5,axis=1)[:,:6]
    order=np.argsort(np.take_along_axis(d2,near,axis=1),axis=1)
    anchors.append(3*pool[np.take_along_axis(near,order,axis=1)])
out=dict(anchors=encode(np.vstack(anchors),'<u2'),position=encode(p,'<f4'),index=encode(f,'<u2'),color=encode(np.rint(np.clip(c,0,255)),'B'),
         uv=encode(np.rint(np.clip(uv,0,1)*65535),'<u2'),inside=encode(interior,'B'),pressure=encode(pressure,'<f4'))
(source/'pcBodice.json').write_text(json.dumps(out,separators=(',',':')))
print('Bodice',len(p),len(f),'masked',interior[faces].all(1).sum())
