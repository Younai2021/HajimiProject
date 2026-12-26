"""Restore the donor pelvis between the three fitted, nonuniform section loops."""
import numpy as np
from figure import _components, _rings, _refine, _ramp


def _island(base):
    body = base.primitive(1,0)
    p,t = body['POSITION'].astype(float),body['indices'].astype(int)
    # Same source cut as figure._patches, this time keeping the other side.
    torso, = [i for i in _components(t) if p[t[i],1].min()<1.<p[t[i],1].max()]
    source = torso[(p[t[torso],1]<.884).any(axis=1)]
    tri = t[source]
    pts,ids = np.unique(p[tri.ravel()],axis=0,return_inverse=True)
    return pts,ids.reshape(-1,3),source,body['TEXCOORD_0'][tri].astype(float),p


def _match(body,p,f,raw):
    """Recover the dyadic subdivision history between original VRoid controls.
    Match by source coordinate because the leg charts have their own UV IDs.
    """
    pins,segments = {},{}
    for r in _rings(f):
        center = p[r].mean(0)
        part = 'Bodice' if center[1]>.85 else ('Leg.L' if center[0]>0 else 'Leg.R')
        rim, = [a for a in body.rings[part] if len(a)==(206 if part=='Bodice' else 39)]
        loc = np.flatnonzero(np.asarray(body.source)[rim]>0)
        src = raw[np.asarray(body.source)[rim[loc]]-1]
        dist = np.linalg.norm(src[:,None]-p[r][None],axis=2)
        control = r[dist.argmin(axis=1)]
        if len(set(control))!=len(r) or dist.min(axis=1).max()>1e-5:
            raise ValueError('VRoid waist/leg charts no longer match '+part)
        for j,a in enumerate(control):
            u,v = loc[j],loc[(j+1)%len(loc)]
            span = (v-u)%len(rim)
            assert span in (1,2,4,8,16)
            seq = rim[np.arange(u,u+span+1)%len(rim)]
            pins[a] = seq[0]
            segments[a,control[(j+1)%len(control)]] = seq
    return pins,segments


def _refit(p,f,src,uv,pins,segments):
    # Split both sides of every interior edge in the same pass, interpolating
    # the original corner UVs even across the central atlas seam.
    for k in range(5):
        edge,inv = np.unique(np.sort(np.stack([f,np.roll(f,-1,axis=1)],axis=2)
                                      .reshape(-1,2),axis=1),axis=0,return_inverse=True)
        a,b = edge.T
        add = np.linalg.norm((p[a]-p[b])*[6.1,14,6.0],axis=1)>.065
        lookup = {(u,v):i for i,(u,v) in enumerate(edge)}
        def index(u,v):
            return lookup[min(u,v),max(u,v)]
        for (u,v),seq in segments.items():
            add[index(u,v)] = len(seq)>2
        if not add.any():
            break
        nxt = {}
        mid = len(p)+np.cumsum(add)-1
        for (u,v),seq in segments.items():
            if len(seq)==2:
                nxt[u,v] = seq
                continue
            m = mid[index(u,v)]
            h = len(seq)//2
            pins[m] = seq[h]
            nxt[u,m],nxt[m,v] = seq[:h+1],seq[h:]
        segments = nxt
        f,src,uv = _refine(f,src,uv,inv,add,len(p))
        p = np.vstack([p,(p[a[add]]+p[b[add]])*.5])
    if any(len(s)!=2 for s in segments.values()):
        raise ValueError('Incomplete hip refinement')
    return p,f,src,uv


def _fit(p,tri,pins,body):
    # First scale the source by anatomical region. Relax the displacement
    # field with fixed borders to follow the V-shaped belt and thigh angles.
    x,y,z = p.T
    u = np.clip((y-.809)/.081,0.,1.)
    waist = _ramp(u,.15,1.)
    co = np.column_stack((x*(6.03-1.04*waist),
                          -4.38+1.23*u,
                          z*(6.36-.91*waist)-.021))
    idx,targets = np.array(list(pins.items())).T
    fixed = np.zeros(len(p),bool)
    fixed[idx] = True
    co[idx] = np.asarray(body.xyz)[targets]
    i,j = tri.ravel(),np.roll(tri,1,axis=1).ravel()
    n = np.bincount(i)[:,None]
    # A weak attraction preserves the original gluteal profile while giving
    # short edges next to the waist room to follow the higher density ring.
    reference = co.copy()
    free = ~fixed
    for k in range(128):
        mean = np.column_stack([np.bincount(i,col[j]) for col in co.T])/n
        co[free] += .57*(mean[free]-co[free])+.005*(reference[free]-co[free])
    rgb = np.asarray(body.colors)[targets]
    tint = np.empty((len(co),4))
    for col in range(4):
        tint[:,col] = np.interp(u,[0,1],[rgb[co[idx,1]<-4,col].mean(),rgb[co[idx,1]>-4,col].mean()])
    tint[idx] = rgb
    for _ in range(24):
        avg = np.column_stack([np.bincount(i,col[j]) for col in tint.T])/n
        tint[free] += .65*(avg[free]-tint[free])
    return co,tint


def _bind(xyz):
    x,y,z = xyz.T
    # Let the front fold at the hip crease. Keep more of the back attached
    # to the pelvis so the buttock does not rotate rigidly with the femur.
    d = -y+.27*z
    w = _ramp(d,3.72,4.66)
    left = _ramp(x,-.18,.18)
    return [dict(zip(('hips','thigh.L','thigh.R'),map(float,row)))
            for row in np.column_stack([1-w,w*left,w*(1-left)])]


def add_hips(body,base):
    p,f,src,uv,raw = _island(base)
    pins,seg = _match(body,p,f,raw)
    p,f,src,uv = _refit(p,f,src,uv,pins,seg)
    co,tint = _fit(p,f,pins,body)
    local = []
    for i,w in enumerate(_bind(co)):
        local.append(pins[i] if i in pins else body.vertex(co[i],w,tint[i]))
    # Continue the same weight field into the existing upper legs.
    upper = [i for key in ('Leg.L','Leg.R') for i in body.indices[key] if body.xyz[i][1]>-4.83]
    for i,w in zip(upper,_bind(np.asarray(body.xyz)[upper])):
        body.weights[i] = w
    for tri,tex,parent in zip(np.asarray(local)[f],uv,src):
        body.triangle(*tri,uv=tex,parent=parent+1)
    print('Pelvis:',len(f),'triangles, welded',len(pins),'border points',flush=True)


def released_waist(body):
    """Remove the fitted V-shaped crease while retaining the navel."""
    p = np.asarray(body.xyz).astype(float)
    f = np.asarray(body.tris)[np.isin(body.region_ids,[1,4,5,6])]
    ids = np.unique(f)
    roi = ids[(p[ids,1]<-2.55)&(p[ids,1]>-5.20)]
    x,y,z = p[roi].T
    d = -y
    def bell(a,width):
        return np.exp(-np.square(a/width))
    w = _ramp(d,2.77,3.12)*(1-_ramp(d,3.48,3.97))
    w *= 1-.8*bell(x,.05)*bell(d-3.02,.046)*(z>0)
    rx = .594+.27*_ramp(d,2.78,4.29)
    rz = .406+.056*_ramp(d,2.86,3.54)
    a = np.arctan2(x/rx,(z-.009)/rz)
    local = p[roi]
    local[:,0] += w*(rx*np.sin(a)-x)
    local[:,2] += w*(.009+rz*np.cos(a)-z)
    local[:,0] += x*.146*bell(d-3.99,.538)*_ramp(d,3.38,3.99)
    local[:,2] -= .097*bell(d-4.036,.463)*_ramp(-z,.06,.41)
    local[:,2] += .029*bell(d-3.88,.292)*_ramp(z,.1,.38)
    p[roi] = local
    # Weight by inverse edge length at the transition to lower density hips.
    i,j = f.ravel(),np.roll(f,1,axis=1).ravel()
    rows = np.isin(i,roi)
    i,j = i[rows],j[rows]
    edge = 1/np.maximum(.001,np.linalg.norm(p[i]-p[j],axis=1))
    edge /= np.bincount(i,edge)[i]
    strength = .48*np.maximum(w,_ramp(d,3.44,4.16)*(1-_ramp(d,4.45,4.98)))
    for _ in range(14):
        average = np.stack([np.bincount(i,q[j]*edge)[roi] for q in p.T],axis=1)
        p[roi] += strength[:,None]*(average-p[roi])
    return dict(zip(roi,p[roi]))
