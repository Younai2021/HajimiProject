"""Project the FBX tail root onto the existing 64-sided simulation rings.
The receiver keeps the same vertex IDs, originating point and free tail.
"""
from pathlib import Path
import base64,json,zlib
import numpy as np

ROOT=Path(__file__).resolve().parents[2]
ASSET=ROOT/'src/generated/tailRoot.json'
def smooth(x,l,h):
    t=np.clip((x-l)/(h-l),0,1)
    return t*t*(3-2*t)
def unit(v):
    return v/np.maximum(1e-7,np.linalg.norm(v,axis=-1,keepdims=True))
def pack(p):
    return base64.b64encode(zlib.compress(p.astype('<f4').tobytes(),9)).decode()
def unpack(s):
    return np.frombuffer(zlib.decompress(base64.b64decode(s)),'<f4').reshape(-1,3)

def fur_colour(base, donor, confidence, phi, i):
    """Follow the fitted bands using periodic strokes with staggered tips."""
    # Keep the indigo contact shade of the FBX but reject black shadows
    # under the skirt. Feather the fibres into the original moving coat.
    gain=smooth(i,4,11)*(1-smooth(i,24,32))
    tone=smooth(donor.mean(1),68,178)
    phase=phi+.13*np.sin(.18*i+2*phi)+.023*i
    def layer(count,offset,peak,length):
        u=phase*count+offset
        drift=peak+2.7*np.sin(3*phase+offset)+1.4*np.cos(7*phase)
        t=(i-drift)/length
        taper=smooth(t,-1.,-.4)*(1-smooth(t,.28,1.))
        # A narrow sheen on one edge and a wider, offset shadow beneath.
        stripe=np.cos(u+.38*t)
        bright=smooth(stripe,.36+.29*taper,.98)
        shadow=smooth(np.cos(u+1.97+.31*t),.13,.96)
        return taper*(bright-.69*shadow)
    fibres=layer(8,.85,13.,7.)+.9*layer(11,2.1,20.,8.)+.62*layer(15,-.8,25.,6.)
    tint=np.array([81,70,150])+tone[:,None]*[76,83,83]
    mix=.32*smooth(confidence,.1,1.6)
    rgb=base+(tint-base)*mix[:,None]
    # Cool over the exposed ridges, warmer reflections in the lower tufts.
    light=smooth(np.cos(phi-.5),-.6,1)
    rgb+=light[:,None]*[3.,13.,16.]
    rgb+=(1-light[:,None])*smooth(i,12,23)*[11.,1.,5.]
    rgb+=fibres[:,None]*[22.,25.,19.]
    return base+gain*(rgb-base)


def generate():
    h=json.loads((ROOT/'src/generated/hajimi.json').read_text())
    tail=next(m for m in h['meshes'] if m['id']=='Tail')
    p=unpack(tail['position']).copy()
    colour=np.frombuffer(zlib.decompress(base64.b64decode(tail['color'])),'u1').reshape(-1,3)
    rgb=colour[:1+64*33].astype(float)
    p[:,2]+=.408*(1-smooth(-p[:,1],3.74,4.61))
    rings=p[1:-1].reshape(-1,64,3)
    ctr=np.median(.5*(rings[:,:32]+rings[:,32:]),axis=1)
    ref=np.load(ROOT/'workspace/refit/body.npz')
    q=((ref['p6']-[.004,0,.049])*1.7993914933250543-[0,1.5344,0])/.14
    mask=(q[:,1]<-3.604)&(q[:,1]>-4.86)&(q[:,2]<-.398)&(abs(q[:,0])<.64)
    q=q[mask]
    donor=ref['c6'][mask].astype(float)
    # Measure the donor fur over a smooth centreline, ignoring the hidden,
    # open underside of the slice. Keep the overhanging whisker tips.
    mid=np.array([[0,-3.76,-.38],[.015,-3.82,-.53],[.041,-3.912,-.675],
        [.072,-4.02,-.838],[.101,-4.15,-.975],[.147,-4.29,-1.101],
        [.205,-4.48,-1.195],[.27,-4.65,-1.26],[.343,-4.84,-1.31]])
    path=np.stack([np.interp(np.linspace(0,8,121),np.arange(9),v) for v in mid.T],axis=1)
    tangent=unit(np.gradient(path,axis=0))
    index=np.argmin(((q[:,None]-path)**2).sum(-1),1)
    side=unit(np.cross([0,0,1],tangent))
    up=unit(np.cross(tangent,side))
    rel=q-path[index]
    x=(rel*side[index]).sum(1)
    y=(rel*up[index]).sum(1)
    radius=np.hypot(x,y)
    angle=np.arctan2(x,y)
    axis=unit(np.gradient(ctr,axis=0))
    # Rings beyond the root belong to the moving curve. End the transition
    # two full rings before its reference tangent.
    for i in range(5,33):
        u=(i-5)/28
        a=axis[i]
        b=unit(np.cross([0,0,1],a))
        n=unit(np.cross(a,b))
        offset=rings[i]-ctr[i]
        phi=np.arctan2(offset@b,offset@n)
        k=np.abs(index-(4+100*u))<8
        weights=np.exp(-.036*(index[k,None]-4-100*u)**2+112*(np.cos(angle[k,None]-phi)-1))
        confidence=weights.sum(0)
        radii=weights.T@radius[k]/np.maximum(.001,confidence)
        deviations=np.clip(radii-.257,-.043,.105)*smooth(confidence,.04,1.4)
        target=np.interp(i,[5,8,12,15,19,23,28,32],[.058,.119,.17,.184,.21,.237,.238,.21])
        goal=ctr[i]+((target+.76*deviations*smooth(i,11,20))[:,None])*(np.sin(phi)[:,None]*b+np.cos(phi)[:,None]*n)
        edge=smooth(i,5,11)*(1-smooth(i,25,33))
        rings[i]+=(goal-rings[i])*edge
        pigment=(weights.T@donor[k])/np.maximum(.001,confidence[:,None])
        band=slice(1+i*64,1+(i+1)*64)
        rgb[band]=fur_colour(rgb[band],pigment,confidence,phi,i)
    # Store scene-linear values shared by Blender and the Three.js attribute.
    c=np.clip(rgb/255.,0.,1.)
    linear=np.where(c<=.04045,c/12.92,((c+.055)/1.055)**2.4)
    ASSET.write_text(json.dumps({'position':pack(p[:1+64*33]),'color':pack(linear)},separators=(',',':')))
    print('Tail root:',len(q),'FBX samples, 33 fixed rings')

def install_tail():
    import bpy
    obj=next(m for m in bpy.context.scene.objects if m.get('hajimi_id')=='Tail')
    data=obj.data
    p=np.array([v.co[:] for v in data.vertices])
    assert len(p)==15298
    fitted=p.copy()
    fitted[:,1]-=.14*.408*(1-smooth((1.484-p[:,2])/.14,3.74,4.61))
    root=json.loads(ASSET.read_text())
    part=unpack(root['position'])
    pigment=unpack(root['color'])
    assert pigment.shape==part.shape
    layer=data.color_attributes['Hajimi']
    assert layer.domain=='POINT'
    rgba=np.empty((len(data.vertices),4),'f')
    layer.data.foreach_get('color',rgba.ravel())
    rgba[:len(part),:3]=pigment
    layer.data.foreach_set('color',rgba.ravel())
    fitted[:len(part)]=part[:,[0,2,1]]*[.14,-.14,.14]+[0,0,1.484]
    if data.shape_keys:
        for key in data.shape_keys.key_blocks:
            v=np.array([x.co[:] for x in key.data])
            key.data.foreach_set('co',(v+fitted-p).astype('f').ravel())
    data.vertices.foreach_set('co',fitted.astype('f').ravel())
    data.update()
if __name__=='__main__':generate()
