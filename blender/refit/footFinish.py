"""Costume paint in the unrolled, millimetre shoe frame.
The sole and the vamp are separate donor shells. Do not project the sock's
shadows onto the leather or transfer the scan's lit background into the trim.
"""
import numpy as np
from ornament import divide,star,piping

gold=np.array([248,199,115])
def smooth(x,l,h):
    t=np.clip((x-l)/(h-l),0,1)
    return t*t*(3-2*t)

def dye(p,t,field,steps,colors):
    result=[]
    for (v,f),shade in zip(divide(p,t,field,steps),colors):
        rgb=shade(*v.T) if callable(shade) else np.broadcast_to(shade,v.shape)
        result.append((v,f,np.clip(rgb,0,255)))
    return result

def side_star(x,y,z,angle,rx,ry,depth,style):
    a=np.radians(angle)
    return star([x,y,z],[np.cos(a),0,-np.sin(a)],[0,1,0],rx,ry,depth,style)

def outsole(piece):
    p,t,_=piece
    x,y,z=p.T
    # Follow the rising waist below the heel counter all the way to the toe.
    top=np.interp(z,[-94,-70,-25,5,35,65,95,135],[76.7,75,71.2,67,61.7,56.8,52.9,49.3])
    def pearl(x,y,z):
        a=np.arctan2((x-65)/49,(z-24)/107)
        # Continuous opal colours, with vertical reflections across curved ends.
        cyan=.52+.43*np.cos(5*a+.007*y-.3)
        blush=smooth(y,15,60)
        return (np.array([129,107,216])+cyan[:,None]*[-17,65,33]
                +blush[:,None]*[53,8,2]+np.cos(a*11)[:,None]*[4,5,6])
    def bevel(x,y,z):
        return pearl(x,y,z)*[1.2,1.13,1.01]
    out=dye(p,t,top-y,[3.8,5.,6.4],
            [[57,40,92],gold,bevel,pearl])
    p,t,_=out.pop()
    floor=np.interp(p[:,2],[-94,-60,-25,20,68,100,135],[7,6.6,6.6,7,3.7,.3,.2])
    out+=dye(p,t,p[:,1]-floor,[3.1,4.5],[[88,62,141],[182,151,240],pearl])
    return out

def uppers(piece):
    p,t,_=piece
    x,y,z=p.T
    # A silk insert and two contrasting rows of piping over the instep.
    field=z-60+.0023*(x-65)**2
    field+=np.maximum(0,92-y)*.55
    field=np.where(y<88,field+2.65*(88-y),field)
    # Keep the instep paint off the heel, including coarsely
    # triangulated regions under the foot and inside the ankle facing.
    field=np.where(z<22,-32,field)
    def leather(x,y,z):
        v=(.58*smooth(y,49,89)+.31*np.sin((z+14)/48)
           +.11*np.cos(.1*x))
        return [51,37,88]+v[:,None]*[23,19,48]
    def satin(x,y,z):
        return [153,111,211]+(np.cos((x-69)*.065)*.5+.5)[:,None]*[25,22,26]
    # Route the ribbon round the sole through the outside only.
    top=(y>72)&(z>15)
    mask=top[t].all(1)
    ix,ids=np.unique(t[~mask].ravel(),return_inverse=True)
    out=[(p[ix],ids.reshape(-1,3),leather(*p[ix].T))]
    out+=dye(p,t[mask],field,[-17,-15,-12,-10,10,12,15,17],
             [leather,gold,[87,56,138],[214,161,252],satin,[214,161,252],[87,56,138],gold,leather])
    # The shank enters the leather on the slanted outer face.
    out.append(star([110.4,90,51],[.35,0,-.94],[-.44,.89,-.17],17.4,19.5,6.3,'violet'))
    return out

def knit(x,y,z):
    a=np.arctan2(x-73,z+39)
    w=np.hypot(x-73,z+39)
    relief=.64*smooth(w,35,59)+.25*smooth(y,90,160)+.11*np.cos(7*a+.012*y)
    return [210,191,225]+relief[:,None]*[41,50,32]

def cuff(piece,sign):
    p,t,_=piece
    x,y,z=p.T
    # Preserve the original silhouette of the two upper stars and the
    # long drop on the right sock. Recut their faces with individual facets.
    # Retire the low-poly duplicate pendant on the outside of the right
    # leg before building individual open chain links. Keep the knit behind it.
    outer=p.copy()
    of=t
    if sign<0:
        of=t[~((x[t].max(1)>117)&(y[t].min(1)<297))]
    dx=x-75; dz=z+38
    r=np.hypot(dx,dz)
    turn=smooth(x,92,118)*smooth(y,268,304)*(1-smooth(y,337,349))
    cap=turn*np.maximum(0,r-53)/np.maximum(1,r)
    outer[:,0]-=cap*dx
    outer[:,2]-=cap*dz
    out=[]
    x,y,z=outer.T
    h=y+.31*z-.09*(x-75)
    def rib(x,y,z):
        a=np.arctan2(x-75,z+37)
        v=.5+.5*np.cos(a*32+.021*y)
        return [212,198,230]+v[:,None]*[35,39,23]
    out+=dye(outer,of,h,[314,316.8,337,338.9],[knit,[178,142,214],rib,[249,215,155],rib])
    if sign>0:
        out.extend([side_star(128,324,-58,111,23,32,7,'violet'),
                    side_star(129,315,-21,67,22,30,7,'ice')])
    else:
        out.extend([side_star(129,326,-53,105,24,32,7,'ice'),
                    side_star(120,326,-4,53,28,34,7,'violet')])
        a=np.linspace(0,2*np.pi,24,endpoint=False)
        # Fixed suspension bail between the two upper bezels. The link
        # nearest the cuff passes through it even at the ankle bend.
        bail=np.stack([126+6*np.cos(a),320+6*np.cos(a),-36+12*np.sin(a)],1)
        out.append(piping(bail,2.1,gold))
        for i in range(5):
            h=310-i*10.5
            angle=.50 if i%2 else -.48
            loop=np.stack([131+4.6*np.cos(a)*np.sin(angle),
                           h+7.25*np.sin(a),-37+4.6*np.cos(a)*np.cos(angle)],1)
            out.append(piping(loop,1.55,gold))
        out.append(side_star(131,246,-37,90,19,24,4.8,'violet'))
    return out

def stocking(piece):
    p,t,_=piece
    x,y,z=p.T
    # The bow, sock and cuff were fused. Route the boundary into the crease.
    field=x-121 +.36*(-z-55) -np.maximum(0,abs(y-144)-52)
    (sock,sf),(bow,bf)=divide(p,t,field,[0])
    # Depress the old welded star under the new bezel. This is clipped
    # along the mounting plane, so the bow and cuff share the same edge.
    for v in (sock,bow):
        x,y,z=v.T
        limit=112.-.4*(z+25)+np.maximum(0,abs(y-157)-21)*.26
        fade=(1-smooth(abs(y-157),30,59))*smooth(z,-58,-43)*(1-smooth(z,4,18))
        v[:,0]-=np.maximum(0,x-limit)*fade

    def velvet(x,y,z):
        return [57,34,95]+(.48+.22*np.cos((y-150)*.09)+.30*np.sin((z+23)*.13))[:,None]*[39,40,73]
    out=[(bow,bf,velvet(*bow.T))]
    x,y,z=sock.T
    a=np.arctan2(x-70,z+35)
    seam=np.interp(a,np.linspace(-np.pi,np.pi,13),[128,112,97,91,98,113,124,111,95,93,101,122,128])
    field=y-seam+2.7*np.cos(14*a)
    out+=dye(sock,sf,field,[3.6,5.3,8.7,20,22.3],
              [[183,151,219],gold,[253,239,255],[236,220,247],[185,153,215],knit])
    out.append(side_star(117,156,-27,70,27,36,9,'violet'))
    return out

def finish(sole,leather,sock,top,sign,combine):
    def merge(layers):
        result=[]
        for p,t,c in layers:
            result.append((p,t,np.rint(np.clip(c,0,255))))
        return combine(*result)
    return merge(outsole(sole)+uppers(leather)),merge(stocking(sock)+cuff(top,sign))
