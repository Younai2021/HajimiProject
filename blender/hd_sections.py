"""Leg profile transfer from Blender Studio's Human Base Meshes v1.4.1 (CC0).

To regenerate the compact section atlas, open the unmodified bundle in Blender
and run this script. Only proportions and normalized sectional profiles are
used. The fitted mesh, topology, joints and fit of the boots remain Hajimi's.
"""
from pathlib import Path
import numpy as np
import json

ATLAS = Path(__file__).with_name('hd_sections.json')
N = 24
HEIGHTS = np.linspace(.06,.70,65)
ANGLES = np.arange(N) * (2*np.pi/N)
# Corresponding Studio standing heights and Hajimi distances from the head
# origin. Match ankle, calf, patella and mid-thigh rather than uniform scaling.
LANDMARKS = [.06,.09,.115,.205,.335,.40,.465,.50,.575,.70]
DEPTHS = [10.11,9.92,9.63,8.95,8.03,7.55,7.05,6.73,6.10,4.90]


def section(a,b,h):
    # Both use (outward, standing height, forward) axes at this point.
    take = (a[:,1]<h) != (b[:,1]<h)
    x,y = a[take],b[take]
    ring = x + (y-x)*((h-x[:,1])/(y[:,1]-x[:,1]))[:,None]
    chart = ring[:,(0,2)]
    center = (chart.min(0)+chart.max(0))*.5
    u,v = (chart-center).T
    rho = np.interp(ANGLES,np.arctan2(u,v),np.hypot(u,v),period=2*np.pi)
    return center,rho


def record(ob):
    xyz = np.array([ob.matrix_world@v.co for v in ob.data.vertices])[:,[0,2,1]]
    xyz[:,0] -= (xyz[:,0].max()+xyz[:,0].min())/2
    xyz[:,2] *= -1
    e = np.array([e.vertices for e in ob.data.edges])
    a,b = xyz[e[(xyz[e,0]>0).all(1)]].transpose(1,0,2)
    rings = np.array([section(a,b,h)[1] for h in HEIGHTS])
    meta = dict(credit='Blender Studio · Human Base Meshes 1.4.1 · CC0',
                source='GEO-body_female_stylized',
                url='https://mirror.blender.org/demo/asset-bundles/human-base-meshes/human-base-meshes-bundle-v1.4.1.zip',
                radii=np.round(rings/rings.max(),6).tolist())
    ATLAS.write_text(json.dumps(meta,ensure_ascii=False,separators=(',',':'))+'\n')


def _smooth(rows):
    pad = np.pad(rows,((1,1),(0,0)),mode='edge')
    return (pad[:-2]+2*rows+pad[2:])/4


def transfer(p,faces):
    """Fit the Studio contour field to each leg without scaling its length."""
    src = np.array(json.loads(ATLAS.read_text())['radii'])
    heights = np.interp(HEIGHTS,LANDMARKS,DEPTHS)
    e = np.stack((faces.ravel(),np.roll(faces,1,axis=1).ravel()),axis=1)
    delta = np.zeros_like(p)
    for side in [-1,1]:
        co = p*[side,-1,1]
        a,b = co[e[(co[e,0]>0).all(1)]].transpose(1,0,2)
        centers,base = map(np.array,zip(*[section(a,b,d) for d in heights]))
        # Scale to this ankle, widest calf section, knee and thigh.
        # Preserve each landmark circumference; transfer the intervening
        # narrowing/widening and the non-circular shape of the cross-section.
        stations = [.102,.34,.459,.685]
        factor = np.interp(stations,HEIGHTS,base.mean(1)/src.mean(1))
        rings = src*np.interp(HEIGHTS,stations,factor)[:,None]
        diff = _smooth(_smooth(rings-base))
        ids = np.flatnonzero((co[:,0]>0)&(co[:,1]>4.90)&(co[:,1]<10.11))
        x,d,z = co[ids].T
        h = np.interp(d,heights[::-1],np.arange(len(heights))[::-1])
        i = h.astype(int).clip(0,len(heights)-2)
        r = h-i
        c = (1-r[:,None])*centers[i]+r[:,None]*centers[i+1]
        t = np.arctan2(x-c[:,0],z-c[:,1])
        phase = t*N/(2*np.pi)
        j = np.floor(phase).astype(int)
        f = phase-j
        def sample(row):
            return (1-f)*diff[row,j%N]+f*diff[row,(j+1)%N]
        dist = (1-r)*sample(i)+r*sample(i+1)
        # An eased falloff at either end keeps the imported section tangent
        # continuous with the original hip and the top of the foot.
        u = np.clip(np.minimum((d-4.90)/.62,(10.11-d)/.32),0,1)
        move = .72*u*u*(3-2*u)*.075*np.tanh(dist/.075)
        delta[ids,0] = side*move*np.sin(t)
        delta[ids,2] = move*np.cos(t)
    return delta


if __name__=='__main__':
    import bpy
    record(bpy.data.objects['GEO-body_female_stylized'])
