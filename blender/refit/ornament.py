"""Shared costume hardware in the local frame of a sewn panel.
Each facet owns its colour corners. There is no filtering between metal and stone.
"""
import numpy as np


def star(origin, right, up, rx, ry, depth, tone='ice'):
    x=np.array(right,dtype=float)
    x/=np.linalg.norm(x)
    n=np.cross(x,up)
    n/=np.linalg.norm(n)
    y=np.cross(n,x)
    # Four long points, with a very slight bevel at each of the re-entrant corners.
    corners=np.array([[1,0],[.43,.17],[.28,.28],[.17,.43],[0,1],
                      [-.17,.43],[-.28,.28],[-.43,.17],[-1,0],[-.43,-.17],
                      [-.28,-.28],[-.17,-.43],[0,-1],[.17,-.43],[.28,-.28],[.43,-.17]])
    base=corners[:,0:1]*rx*x+corners[:,1:2]*ry*y
    o=np.array(origin)
    palettes={'ice':[[169,134,251],[114,205,251],[238,251,255],[255,200,253],
                     [190,151,244],[110,102,207],[119,182,246],[179,229,255]],
              'violet':[[192,143,250],[234,207,255],[255,222,253],[167,156,247],
                        [151,117,235],[106,74,179],[169,116,222],[253,168,232]],
              'gold':[[255,188,82],[255,225,145],[255,250,198],[255,212,131],
                      [231,151,72],[217,134,83],[255,202,109],[255,220,129]]}
    layers=[(1,-.58),(1,0),(.946,.28),(.83,.33),(.79,.24)]
    rings=[o+base*r+depth*h*n for r,h in layers]
    p=[];c=[];f=[]
    def face(v,rgb):
        j=len(p)
        p.extend(v); c.extend(rgb)
        f.append([j,j+1,j+2])
        if len(v)==4:f.append([j,j+2,j+3])
    for i in range(len(base)):
        j=(i+1)%len(base)
        shade=.5+.5*np.cos(.392699*i-.94)
        for k,col in enumerate([[153,94,70],[233,159,70],[255,217,135],[169,102,73]]):
            a=np.array(col)*(.87+.24*shade)
            b=np.minimum(255,a+[43,49,49])
            face([rings[k][i],rings[k][j],rings[k+1][j],rings[k+1][i]],[a,a,b,b])
        col=np.array(palettes[tone][i//2])
        facet=col*(.78+.22*shade)
        face([rings[-1][i],rings[-1][j],o+depth*n],[facet,facet,np.minimum(255,col*1.08+[12,12,17])])
        face([rings[0][j],rings[0][i],o-depth*.58*n],[[143,86,77]]*3)
    return np.vstack(p),np.array(f),np.clip(c,0,255)


def piping(path, radius, color, sides=8):
    # Closed round braid. Orient the cross section from the loop's own plane.
    axis=np.roll(path,-1,axis=0)-np.roll(path,1,axis=0)
    axis/=np.maximum(1.e-7,np.linalg.norm(axis,axis=1)[:,None])
    n=np.linalg.svd(path-path.mean(0),full_matrices=False)[2][-1]
    x=np.cross(axis,n)
    x/=np.maximum(1.e-7,np.linalg.norm(x,axis=1)[:,None])
    y=np.cross(x,axis)
    a=np.arange(sides)[None,:,None]*2*np.pi/sides
    tube=path[:,None]+radius*(x[:,None]*np.cos(a)+y[:,None]*np.sin(a))
    ids=np.arange(len(path)*sides).reshape(len(path),sides)
    v=np.roll(ids,-1,axis=0)
    u=np.roll(ids,-1,axis=1)
    w=np.roll(v,-1,axis=1)
    index=np.stack([ids,u,v,v,u,w],axis=2).reshape(-1,3)
    tint=color*(.9+.14*np.cos(a-.8))
    return tube.reshape(-1,3),index,np.broadcast_to(tint,tube.shape).reshape(-1,3)


def divide(p, t, field, levels):
    """Cut triangles on isolines, sharing intersection points within each
    material but never interpolating paint across a seam. The same tessellation
    exists on both sides so motion cannot open a T-junction."""
    p=np.asarray(p,float)
    field=np.asarray(field,float)
    result=[]
    for threshold in [*levels,np.inf]:
        d=field-threshold
        lo=(d[t]<=0).all(1)
        hi=(d[t]>0).all(1)
        mixed=t[~(hi|lo)]
        newpoints=[]
        ids={}
        def cut(a,b):
            if a>b:a,b=b,a
            pair=(a,b)
            if pair not in ids:
                ids[pair]=len(p)+len(newpoints)
                newpoints.append(p[a]+(p[b]-p[a])*d[a]/(d[a]-d[b]))
            return ids[pair]
        below=[]; above=[]
        for tri in mixed:
            a=[]; b=[]
            for i,j in zip(tri,[tri[1],tri[2],tri[0]]):
                (a if d[i]<=0 else b).append(i)
                if (d[i]<=0)!=(d[j]<=0):
                    k=cut(i,j)
                    a.append(k);b.append(k)
            for v,out in ((a,below),(b,above)):
                for i in range(2,len(v)):
                    out.append([v[0],v[i-1],v[i]])
        if newpoints:
            p=np.vstack([p,newpoints])
            field=np.concatenate([field,np.full(len(newpoints),threshold)])
        chunk=np.vstack([t[lo],np.asarray(below,int).reshape(-1,3)])
        ix,f=np.unique(chunk.ravel(),return_inverse=True)
        result.append((p[ix],f.reshape(-1,3)))
        t=np.vstack([t[hi],np.asarray(above,int).reshape(-1,3)])
    return result
