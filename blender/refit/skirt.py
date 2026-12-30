"""Extract the skirt and detached sleeves after blender/refit/reference.py.

Run python3 blender/refit/skirt.py at the project root with numpy and the
project's node_modules. All output coordinates use the PC's Y-up model frame.
"""
import base64
import json
from pathlib import Path
import subprocess
import zlib

import numpy as np


source = np.load('workspace/refit/body.npz')


def smooth(x, lo, hi):
    t = np.clip((x-lo)/(hi-lo), 0, 1)
    return t*t*(3-2*t)


def mesh(ids):
    points, faces, color, label = [], [], [], []
    offset = 0
    for i in ids:
        p = source[f'p{i}']
        points.append(p)
        faces.append(source[f't{i}']+offset)
        color.append(source[f'c{i}'])
        label.append(np.full(len(p), i))
        offset += len(p)
    p = (np.vstack(points)*1.799391493-[.007197, 1.5344, .08817])/.14
    return p, np.vstack(faces), np.vstack(color).astype(float), np.concatenate(label)


def compact(p, t, c):
    # Rejoin vertices split by the FBX's material boundaries before decimation.
    xyz = np.rint(p*10000).astype('int64')
    key = xyz[:, 0]*2**36+xyz[:, 1]*2**18+xyz[:, 2]
    _, take, idx = np.unique(key, return_index=True, return_inverse=True)
    t = idx.reshape(-1)[t]
    t = t[((t != np.roll(t, 1, 1)).all(axis=1))]
    used, t = np.unique(t.ravel(), return_inverse=True)
    return p[take[used]], t.reshape(-1, 3), c[take[used]]


def simplify(p, t, c, target):
    # Meshoptimizer is installed with Three. Keep unquantized geometry until
    # after simplification, especially near the creased edge of each flounce.
    # On the near-planar satin, a purely geometric simplifier discards
    # the painted edging. Weight these narrow boundaries during selection.
    lo, hi = c.copy(), c.copy()
    for i in (1, 2):
        adj = np.roll(t, i, 1)
        np.minimum.at(lo, t.ravel(), c[adj.ravel()])
        np.maximum.at(hi, t.ravel(), c[adj.ravel()])
    variation = smooth(np.max(hi-lo, axis=1), 25, 85)
    proxy = p+np.sin(np.arange(len(p))[:, None]*[7.94, 17.61, 3.29])*.005*variation[:, None]
    data = subprocess.run(['node', '-e', """
const fs=require('node:fs'), {MeshoptSimplifier:m}=require('meshoptimizer')
m.ready.then(()=>{
  const b=fs.readFileSync(0)
  const size=Number(process.argv[1])*3
  const p=new Float32Array(b.buffer,b.byteOffset,size)
  const t=new Uint32Array(b.buffer,b.byteOffset+size*4,b.byteLength/4-size)
  const [r]=m.simplify(t,p,3,Number(process.argv[2])*3,.008)
  process.stdout.write(Buffer.from(r.buffer,r.byteOffset,r.byteLength))
})
""", str(len(p)), str(target)], input=proxy.astype('<f4').tobytes()+t.astype('<u4').tobytes(),
                          check=True, stdout=subprocess.PIPE).stdout
    idx, f = np.unique(np.frombuffer(data, '<u4'), return_inverse=True)
    return p[idx], f.reshape(-1, 3), c[idx]


def fabric(c):
    # Preserve reference weave and two-tone paint. Neutralize the red cast of
    # baked light and the skin-coloured contact shadows inside fused surfaces.
    red, green, blue = c.T
    navy = smooth(blue-red, 8, 42)
    gold = smooth(red-blue, 8, 33)*smooth(green-red, -54, -25)
    cloth = c*np.array([.99, .99, 1.02])+[8, 5, 12]
    cloth += navy[:, None]*[-8, -10, -12]
    cloth += gold[:, None]*[35, 26, -6]
    return cloth


def grid(a, b):
    # U is periodic. No duplicate vertices on the back seam.
    u = np.arange(a)
    i = u+np.arange(b-1)[:, None]*a
    j = (u+1) % a+np.arange(b-1)[:, None]*a
    return np.stack([i, j, i+a, i+a, j, j+a], axis=-1).reshape(-1, 3)


def sleeves():
    # The right sleeve has a continuous double flounce. The opposite cuff
    # includes a long strip of the rear waist chain. Reflect the intact cut.
    p, t, c, labels = mesh([16, 34, 67])
    p[:, 0] *= -1
    t = t[:, ::-1]
    x, y, z = p.T
    # Change to an unbent arm frame, then isolate the portion fused to the
    # waist. This same frame drives the web rig at the moving elbow.
    s = .389*(x-1.32)-.92124*(y+2.98)
    u = .92124*(x-1.32)+.389*(y+2.98)
    keep = u > np.interp(s, [-1.5, -.32, .12, .44, .81, 1.75],
                         [-.56, -.43, -.41, -.434, -.454, -.54])
    # Recenter on the visible wrist, leaving a round passage for the hand.
    u += .04-.125*smooth(s, .58, 1.55)
    v = z+.083+.07*smooth(s, -.93, .52)-.079*smooth(s, .62, 1.5)
    r = np.hypot(u, v)
    keep &= (s < .46) | (r > .201)
    # Flare the rolled opening over the shoulder cap. Keep all rows of
    # the reference star clasp and the upper pair of folded satin rims.
    lo = .261+.023*(1-smooth(s, -.88, -.41))-.035*smooth(s, .31, .89)
    scale = np.maximum(1, lo/np.maximum(r, 1e-5))
    p = np.column_stack((u*scale, s, v*scale))
    c = fabric(c)
    inner = (s > .65) & (r < .39) & (c[:, 0] > c[:, 2]-5)
    c[inner] = [149, 134, 191]
    p, t, c = compact(p, t[keep[t].all(axis=1)], c)
    p, t, c = simplify(p, t, c, 34200)
    # The original has no fabric where the sleeve touched the torso.
    # Line that gap and fold the inner edge towards the wrist.
    n = 48
    stations = [-1.137, -1.09, -.85, -.64, -.35, -.06, .3, .6, .86, 1.08]
    rad = [.221, .256, .252, .25, .246, .26, .28, .292, .28, .23]
    a, h = np.meshgrid(np.arange(n)*2*np.pi/n, stations)
    rr = np.broadcast_to(np.array(rad)[:, None], a.shape)
    inner = np.stack((rr*np.sin(a), h, rr*np.cos(a)), axis=2).reshape(-1, 3)
    return [(p, t, c), (inner, grid(n, len(stations)), np.broadcast_to([74, 64, 123], inner.shape))]


def skirt_fit(p):
    x, y, z = p.T
    d = -y
    # Preserve the PC's seated belt, train width and pendant height.
    # Keep the front flap above the lining through the navel and hips.
    X = x*(1.046-.117*smooth(d, 3.55, 6.64))
    Y = -.9475*d
    Z = z+.156*smooth(z, .04, .74)*(1-.57*smooth(d, 3.58, 5.74))
    # Lower the V and the topmost point of the star together, preserving
    # the navel recess of the original PC body at d=3.371.
    Y -= .188*(1-smooth(abs(X), .05, .702))*smooth(Z, .74, .89)*(1-smooth(d, 3.91, 5.19))
    # The upper edge continues the two-tone belt. Sink the cut edges
    # beneath its piping, then release into the original scan over the hip.
    a = abs(np.degrees(np.arctan2(X, Z-.397)))
    depth = np.interp(a, [0, 16, 52, 100, 134, 160, 180],
                      [2.729, 2.789, 2.929, 3.019, 3.109, 3.179, 3.239])
    inset = np.interp(a, [0, 30, 50, 68, 90, 122, 138, 157, 180],
                      [.49, .52, .55, .593, .636, .627, .606, .56, .517])
    r = np.maximum(.01, np.hypot(X, Z-.397))
    lead = .09+.372*smooth(a, 64, 151)
    release = smooth(-Y-depth, .006, lead)
    ratio = 1+np.minimum(0, inset/r-1)*(1-release)
    X *= ratio
    Z = .397+(Z-.397)*ratio
    return np.column_stack((X, Y, Z))


def opening(p):
    # Clearance around the emerging tail in the local hip frame.
    axis = np.array([.23, -.67, -.70])
    axis /= np.linalg.norm(axis)
    delta = p-[.033, -3.703, -.516]
    d = delta @ axis
    radial = np.linalg.norm(delta-d[:, None]*axis, axis=1)
    return (d > -.18) & (d < 1.42) & (radial < .184)


def facing():
    # Support the open side panels where Tripo welded both hands and arms
    # into the skirt. Keep a V front and leave the tail socket unobstructed.
    n, m = 112, 32
    a, v = np.meshgrid(np.arange(n)*2*np.pi/n, np.linspace(0, 1, m))
    sn, cs = np.sin(a), np.cos(a)
    top = 3.616-.42*np.minimum(1, np.abs(sn)*1.33)
    top += (3.157-top)*smooth(-cs, 0, .92)
    top += .19*smooth(cs, .34, .7)
    d = top+(4.678-top)*v
    radius = .672+.455*(d-3.115)
    front = .665+.184*(d-3.46)
    back = .378+.364*(d-3.15)+.161*smooth(d, 3.18, 3.6)
    x = radius*sn
    z = .25+cs*np.where(cs > 0, front, back)
    p = np.stack([x, -d, z], axis=-1).reshape(-1, 3)
    t = grid(n, m)[:, ::-1]
    c = np.broadcast_to([68, 62, 118], p.shape).copy()
    c[(p[:, 2] < 0) & (p[:, 1] > -3.54)] = [107, 76, 146]
    visible = t[~opening(p[t].mean(axis=1))]
    used, remap = np.unique(visible.ravel(), return_inverse=True)
    return p[used], remap.reshape(-1, 3), c[used]


def socket():
    # An oblique, rolled facing seals the raw boundary left where the scan
    # joined the back panels to the tail. The two axes shear with the fall
    # of the train, so the tail exits downwards without hitting a flat rim.
    n = 72
    a = np.arange(n)*2*np.pi/n
    pts, rgb = [], []
    for r, h, color in [
            (.7, .142, [54, 40, 82]), (.848, .045, [54, 40, 82]),
            (1., -.012, [76, 58, 119]), (1.04, -.021, [141, 100, 164]),
            (1.1, -.023, [112, 81, 150]), (1.14, -.029, [226, 183, 140]),
            (1.175, -.022, [239, 199, 157]), (1.215, -.008, [102, 79, 153]),
            (1.36, .048, [74, 57, 112]), (1.51, .112, [63, 49, 105])]:
        y = .336*r*np.cos(a)
        x = .087-.209*y+.174*r*np.sin(a)
        z = -.772+.455*y-.28*x*x+h
        pts.append(np.stack([x, -3.892+y, z], axis=1))
        rgb.append(np.broadcast_to(color, (n, 3)))
    return np.vstack(pts), grid(n, len(pts)), np.vstack(rgb)


def skirt():
    from skirt_finish import braid, decorate, separate, side_facings, CLASPS
    from waist import seat, apron, setting, links
    # Full apron, flounces, enamelled stars, chain, lining folds, outer
    # trains, plus waist scraps that share sleeve islands in the source.
    ids = [0, 3, 6, 9, 22, 23, 24, 27, 28, 29, 31, 33, 35, 37, 40, 43,
           46, 47, 48, 49, 50, 54, 55, 59, 60, 62, 63, 64, 65, 66, 4, 16]
    p, t, c, labels = mesh(ids)
    x, y, z = p.T
    # Exclude the tail itself, the skin above the waistband and the arm.
    # Part 6 holds both tail and train. A spatial cut is possible because
    # the train sits well in front of the tail along their entire length.
    torso = labels == 6
    keep = ~torso | ((z > -.35) & (y > -6.3) & (y < -2.966))
    keep &= (labels != 47) | ((x > .48) & (y < -3.358))
    keep &= (labels != 4) | ((z < -.75) | ((z < -.48) & (x < 1.38)))
    keep &= (labels != 16) | ((.92124*(-x-1.32)+.389*(y+2.98)) < -.523)
    p = skirt_fit(p)
    a = np.abs(np.degrees(np.arctan2(p[:, 0], p[:, 2]-.397)))
    depth = np.interp(a, [0,16,52,100,134,160,180], [2.729,2.789,2.929,3.019,3.109,3.179,3.239])
    keep &= -p[:, 1] > depth-.056
    keep &= ~((abs(x) < .222) & (z > .5) & (y > -3.27))
    t = t[keep[t].all(axis=1)]
    t = t[~opening(p[t].mean(axis=1))]
    # Keep the source piece ID through material-boundary welding and
    # simplification. Geometric thresholds alone confuse the white panel
    # beneath the left cuff with the neighbouring purple overskirt.
    p, t, tagged = compact(p, t, np.column_stack((fabric(c), labels*.01)))
    p, t, tagged = simplify(p, t, tagged, 110000)
    label = np.rint(tagged[:, 3]*100).astype(int)
    c, material = decorate(p, tagged[:, :3], label)
    t = seat(p, t, label)
    trim = list(braid(p, t, label))
    layers = [separate(p, t, c, material), facing(), socket(),
              *side_facings(), *trim, *apron(),
              *(setting(*args) for args in CLASPS), *links()]
    # Hinge each star from its supporting strip independently of the cloth.
    for i in (56, 57):
        p, t, c, _ = mesh([i])
        layers.append(simplify(skirt_fit(p), t, fabric(c), 1260))
    return layers


def encode(data):
    return base64.b64encode(zlib.compress(data.tobytes(), 9)).decode('ascii')


def export(name, layers):
    points, faces, colors = [], [], []
    offset = 0
    for p, t, c in layers:
        points.append(p)
        faces.append(t+offset)
        colors.append(c)
        offset += len(p)
    p, t, c = np.vstack(points), np.vstack(faces), np.vstack(colors)
    assert np.isfinite(p).all() and abs(p).max() < 10 and t.max() < len(p)
    # Quantization precision for a 140 mm model unit is about 43 microns.
    data = dict(position=encode(np.rint(p*3200).astype('<i2')),
                index=encode(t.astype('<u2' if len(p) < 65536 else '<u4')),
                color=encode(np.clip(np.rint(c), 0, 255).astype('u1')),
                counts=[len(p) for p, _, _ in layers])
    if name == 'skirt':
        from skirt_finish import CLASPS
        from waist import RAILS, rail
        data['chains'] = [rail(path)[0] for path in RAILS]
        data['mounts'] = len(CLASPS)+sum(data['chains'])
    print(name, len(p), len(t), data['counts'])
    Path('src/generated/'+name+'.json').write_text(json.dumps(data, separators=(',', ':'))+'\n')


if __name__ == '__main__':
    from sleeveFinish import finish
    export('sleeve', finish(sleeves()))
    export('skirt', skirt())
