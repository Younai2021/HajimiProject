"""Fit the standing reference hands in PC bind space. Run after reference.py."""
from base64 import b64encode, b64decode
from pathlib import Path
import json
import zlib
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
RIG = json.loads((ROOT/'src/pcJoints.json').read_text())
DIGITS = ('Index', 'Middle', 'Ring', 'Little', 'Thumb')
LINKS = ('Proximal', 'Intermediate', 'Distal')


def smooth(x, low, high):
    t = np.clip((x-low)/(high-low), 0., 1.)
    return t*t*(3-2*t)


def pack(array, dtype):
    return b64encode(zlib.compress(np.asarray(array, dtype).tobytes(), 9)).decode('ascii')


def read(source, name, dtype, cols):
    return np.frombuffer(zlib.decompress(b64decode(source[name])), dtype).reshape(-1, cols)


def section(p, faces, level):
    # Exact edge/plane cuts, independent of local tessellation density.
    a = p[faces.ravel()]
    b = p[np.roll(faces, 1, axis=1).ravel()]
    keep = (a[:, 0] <= level) & (level < b[:, 0])
    a, b = a[keep], b[keep]
    t = (level-a[:, 0])/(b[:, 0]-a[:, 0])
    cut = a+t[:, None]*(b-a)
    return np.ptp(cut[:, 1:], axis=0)


def proportions(source):
    # Palm oblique axis in the gemini-body standing front plate. Fit two
    # sections clear of the thumb web and a third across the knuckle fan.
    a = .635
    b = np.sqrt(1-a*a)
    chart = np.array([[a, b, 0], [-b, a, 0], [0, 0, 1]])
    cuts = []
    for sign, index in [(1, 10), (-1, 20)]:
        ref = ((source[f'p{index}']*1799.391493-[7.197,0,88.17])*[sign,1,1]-[273,946,9])@chart
        cuts.append([section(ref, source[f't{index}'], y) for y in (23, 37, 91)])
    palm, web, knuckles = np.mean(cuts, axis=0)
    # The reference thumb extends along the depth axis. Share this extra
    # span between palm breadth and thumb abduction, retaining the PC web.
    return np.array([1.04, .5+.5*palm[0]/37, .5+.5*web[1]/51, knuckles[1]/56])


def reshape(xyz, origin, sign, scales):
    """Continuous bind chart for both the cage and its phalangeal pivots."""
    x, y, z = ((xyz-origin)*[sign, 1, 1]).T
    reach, thick, wide, spread = scales
    wrist = smooth(x, -45, 8)
    palm = smooth(x, -12, 55)
    thumb = smooth(-y, 13, 32)*smooth(z, 0, 28)
    depth = (wide-1)*palm+.06*wrist*(1-palm)
    depth += .2*(spread-wide)*palm*(1-thumb)
    depth = .11*wrist+(depth-.11*wrist)*np.minimum(1., 23./np.maximum(np.abs(z),1.))
    dy = .065*wrist+(thick-1-.065)*palm
    return np.column_stack([sign*(reach-1)*x*smooth(x, 0, 65),
                            dy*y, depth*z])


def weights(points, weight, names, side):
    # Spread the rotation over the complete joint (including the adjacent
    # rings), preserving the original relative web weights between digits.
    hand = names.index('Hand_'+side)
    twist = names.index('LowerArm_Twist_'+side)
    s = 1 if side == 'L' else -1
    origin = np.array(RIG['Hand_'+side][1:])*140
    x = (points[:, 0]-origin[0])*s
    w = weight.copy()
    wrist = smooth(x, -29, -11)*(1-smooth(x, 13, 23))
    coupled = w[:, hand]+w[:, twist]
    turn = coupled*smooth(x, -24, 23)
    w[:, hand] += wrist*(turn-w[:, hand])
    w[:, twist] = coupled-w[:, hand]
    for finger in DIGITS:
        joints = [names.index(finger+link+'_'+side) for link in LINKS]
        bases = np.array([RIG[names[i]][1:] for i in joints])*140
        directions = np.diff(bases, axis=0)
        directions /= np.linalg.norm(directions, axis=1)[:, None]
        distance = np.stack([(points-bases[j+1])@directions[j] for j in range(2)], axis=1)
        width = 9 if finger == 'Little' else 11
        at, end = smooth(distance, -width, width).T
        desired = np.column_stack((1-at, at-end, end)).clip(0., 1.)
        share = w[:, joints].sum(1)
        amount = smooth(distance[:, 0], -21, -9)*.62
        w[:, joints] += amount[:, None]*(desired*share[:, None]-w[:, joints])
    # Four influences per point just as on the PC. Normalize after pruning.
    order = np.argsort(-w, axis=1, kind='stable')[:, :4]
    blend = np.take_along_axis(w, order, axis=1)
    return order, blend/blend.sum(1, keepdims=True)


def build():
    data = json.loads((ROOT/'src/generated/siroino.json').read_text())
    names = data['bones']
    base = read(data, 'position', '<f4', 3).astype(float)*140
    ids = read(data, 'skin', 'u1', data['count'])
    native = read(data, 'weight', '<f4', data['count'])
    full = np.zeros((len(base), len(names)))
    np.add.at(full, (np.arange(len(base))[:, None], ids), native)
    with np.load(ROOT/'workspace/refit/body.npz') as source:
        scales = proportions(source)
    print('Hand scales', scales)
    rows, bones, transforms, blends = [], [], [], []
    for side, sign in [('L', 1), ('R', -1)]:
        origin = np.array(RIG['Hand_'+side][1:])*140
        index = np.flatnonzero(sign*base[:, 0] > 470)
        xyz = base[index]
        offsets = reshape(xyz, origin, sign, scales)
        # The native T-pose little finger crosses the ring web. Move its
        # metacarpal and pad together and distribute the change at the web.
        little = [names.index('Little'+link+'_'+side) for link in LINKS]
        offsets[:, 2] -= 2.6*full[index][:, little].sum(1)
        # The PC's protruding nail tips are sharper than the rounded scan.
        # Compress the last few millimetres monotonically along each distal
        # axis, carrying nail and skin together to retain their small gap.
        for digit in DIGITS:
            end = names.index(digit+'Distal_'+side)
            cap = full[index, end] > .5
            at = xyz[cap]
            direction = np.array([sign, -.08, 0.] if digit != 'Thumb' else [.84*sign, -.21, .47])
            direction /= np.linalg.norm(direction)
            length = at@direction
            tip = np.max(length)
            offsets[cap] -= 2.1*smooth(length, tip-8, tip)[:, None]*direction
        rows.append(np.column_stack([index, np.rint(offsets*256)]))
        for digit in DIGITS:
            for link in LINKS:
                name = digit+link+'_'+side
                head = np.array(RIG[name][1:])[None, :]*140
                delta = reshape(head, origin, sign, scales)[0]
                # The scan has thicker finger pads than the original PC.
                # Bring the hinge towards the inner crease to retain clearance
                # through full flexion without shortening the visible finger.
                if digit == 'Little':
                    delta[2] -= 2.6
                if digit != 'Thumb':
                    if link == 'Intermediate':
                        delta += [-2.4*sign, -1.4, 0]
                    elif link == 'Distal':
                        delta += [-1.7*sign, -.8, 0]
                    elif digit == 'Little':
                        delta[1] -= 1.6
                bones.append([names.index(name), names.index(RIG[name][0]), *np.rint(delta*256).astype(int).tolist()])
        j, w = weights(xyz, full[index], names, side)
        transforms.append(j)
        blends.append(np.rint(w*65535))
    result = dict(rows=pack(np.vstack(rows), '<i2'), pivots=bones,
                  joints=pack(np.vstack(transforms), 'u1'), weights=pack(np.vstack(blends), '<u2'))
    (ROOT/'src/generated/refHands.json').write_text(json.dumps(result, separators=(',', ':'))+'\n')


if __name__ == '__main__':
    build()
