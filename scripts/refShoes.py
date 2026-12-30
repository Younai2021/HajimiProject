"""Fit the gemini-body shoes and ribbed socks to the PC bind. Run after reference extraction."""
from base64 import b64encode
from pathlib import Path
import json
import subprocess
import sys
import zlib
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/'blender/refit'))
from footFinish import finish
SOURCE = ROOT / 'workspace/refit/body.npz'


def smooth(x, low, high):
    t = np.clip((x-low)/(high-low), 0., 1.)
    return t*t*(3-2*t)


def pack(a, dtype):
    return b64encode(zlib.compress(np.asarray(a, dtype).tobytes(), 9)).decode('ascii')


def compact(p, t, c):
    used, ids = np.unique(t.ravel(), return_inverse=True)
    return p[used], ids.reshape(-1, 3), c[used]


def section(data, index, sign, budget):
    p = (data[f'p{index}'] * 1799.391493 - [7.197, 0, 88.17]) * [sign, 1, 1]
    t, c = data[f't{index}'], data[f'c{index}']
    # Collapse only edges already in the FBX. The surviving vertices keep the
    # sampled base colour. Lock the open seams to preserve the folded edges.
    program = """
        const {MeshoptSimplifier: m}=require('meshoptimizer'), bytes=require('fs').readFileSync(0)
        const n=Number(process.argv[1])*3
        m.ready.then(()=>{
          const points=new Float32Array(bytes.buffer,bytes.byteOffset,n)
          const triangles=new Uint32Array(bytes.buffer,bytes.byteOffset+n*4,(bytes.length-n*4)/4)
          const [out]=m.simplify(triangles,points,3,Number(process.argv[2])*3,.0025,['LockBorder'])
          process.stdout.write(Buffer.from(out.buffer,out.byteOffset,out.byteLength))
        })
    """
    raw = p.astype('<f4').tobytes()+t.astype('<u4').tobytes()
    out = subprocess.run(['node', '-e', program, str(len(p)), str(budget)],
                         input=raw, cwd=ROOT, stdout=subprocess.PIPE, check=True).stdout
    return compact(p, np.frombuffer(out, '<u4').reshape(-1, 3), c)


def split(p, t, c):
    # The knitted cuff, bow and leather are welded. Find the boundary in
    # the groove under the cuff, including the high vamp and heel counter.
    x, y, z = p.T
    r, a = np.hypot(x-69, z+24), np.degrees(np.arctan2(x-69, z+24))
    height = np.interp(a, np.arange(-180, 181, 15),
                       [128, 124, 114, 108, 100, 94, 90, 90, 99, 104, 112, 122,
                        124, 117, 108, 97, 93, 92, 92, 94, 101, 110, 123, 129, 128])
    score = y-height + np.clip((c[:, 0].astype(float)-153)*.08, -4, 4)
    bow = (a > 94) & (a < 147) & (r > 65)
    score[bow] = np.maximum(score[bow], 30)
    v, w = t.ravel(), np.roll(t, 1, axis=1).ravel()
    degree = np.bincount(v)
    for _ in range(4):
        score = .3*score + .7*np.bincount(v, weights=score[w])/degree
    return score[t].mean(1) > 0


def borders(t):
    edges = np.column_stack([t.ravel(), np.roll(t, 1, axis=1).ravel()])
    _, ids, counts = np.unique(np.sort(edges, axis=1), axis=0, return_index=True, return_counts=True)
    return edges[ids[counts == 1]]



def main_island(t, n):
    groups = np.arange(n)
    a, b = t.ravel(), np.roll(t, 1, axis=1).ravel()
    while True:
        before = groups.copy()
        np.minimum.at(groups, a, groups[b])
        np.minimum.at(groups, b, groups[a])
        groups = groups[groups]
        if np.array_equal(before, groups):
            break
    label = groups[t[:, 0]]
    return label == np.argmax(np.bincount(label))


def separate(p, t, c):
    knit = split(p, t, c)
    # Reassign small islands created by the undercut on the inner heel.
    for part in (False, True):
        knit[knit == part] = main_island(t[knit == part], len(p)) == part
    seam = borders(t[~knit])
    seam = seam[(p[seam, 1] > 80).all(1)]
    ring, ab = np.unique(seam.ravel(), return_inverse=True)
    a, b = ab.reshape(-1, 2).T
    assert len(a) == len(ring)
    # Welded on the dressed character, with a turned edge on the inside of the
    # shoe. Both panels keep matching vertices around this contour.
    path = p[ring].copy()
    for _ in range(8):
        avg = np.zeros_like(path)
        np.add.at(avg, a, path[b])
        np.add.at(avg, b, path[a])
        path = .3*path+.35*avg
    p[ring] = path
    stocking = compact(p, t[knit], c)
    chrome = c.copy()
    chrome[ring] = [61, 49, 94]
    top = compact(p, t[~knit], chrome)
    # An internal facing bridges the cropped ankle when the socks are hidden.
    x, y, z = path.T
    u, v = x-68, z+30
    radius = np.hypot(u, v)
    lip = np.column_stack([68+37*u/radius, np.maximum(152, y+9), -30+44*v/radius])
    inset = np.column_stack([68+21*u/radius, lip[:, 1]-3, -30+20*v/radius])
    edges, colours, spans = [path, lip, inset], [[61,49,94], [109,91,156], [42,33,77]], []
    for i in (0, 1):
        v0, v1 = a+i*len(a), b+i*len(a)
        spans.extend([np.column_stack([v0, v1, v0+len(a)]),
                      np.column_stack([v1, v1+len(a), v0+len(a)])])
    facing = np.vstack(edges), np.vstack(spans), np.repeat(colours, len(a), axis=0)
    return stocking, combine(top, facing)


def combine(*pieces):
    offset = np.cumsum([0]+[len(p) for p, _, _ in pieces])
    p = np.vstack([p for p, _, _ in pieces])
    c = np.vstack([c for _, _, c in pieces])
    t = np.vstack([t+start for start, (_, t, _) in zip(offset, pieces)])
    return p, t, c


def fit(piece, sign):
    p, t, c = piece
    x, y, z = p.T
    # Preserve the shoe last and heel shape. The scan rests on the front
    # platform only, so seat the heel and toe together on the PC floor.
    u = (z+94)/229
    lift = np.interp(z, [-90,-60,-25,31,67,101,120], [7,6.6,6.6,7,3.7,.3,.2])
    ground = np.maximum(0., y-lift-.7)
    zz = z-7*smooth(u, .12, .31)*(1-smooth(u, .36, .6))*(1-smooth(y, 21, 65))
    yy = ground+(y-ground)*smooth(y, 12, 57)
    calf = smooth(y, 130, 350)
    xx = x + 2 - 3*calf + (2 if sign < 0 else 0)
    p = np.column_stack([sign*xx, yy, zz+13-2*calf])
    # 1/64 mm, measured from the floor. Keep identical values at the split.
    assert len(p) < 65536 and np.abs(p).max() < 512
    return dict(p=pack(np.rint(p*64), '<i2'), t=pack(t, '<u2'), c=pack(c, 'u1'))


def build(d, ids, sign):
    sole, upper, cuff = [section(d, i, sign, n) for i, n in zip(ids, (5600, 27000, 9500))]
    stocking, leather = separate(*upper)
    print(ids, 'shoe', len(sole[0])+len(leather[0]), 'sock', len(cuff[0])+len(stocking[0]))
    boot, knit = finish(sole, leather, stocking, cuff, sign, combine)
    return dict(boot=fit(boot, sign), knit=fit(knit, sign))


if __name__ == '__main__':
    with np.load(SOURCE) as d:
        result = dict(L=build(d, (14, 52, 21), 1), R=build(d, (12, 15, 17), -1))
    (ROOT/'src/generated/refShoes.json').write_text(json.dumps(result, separators=(',', ':'))+'\n')
