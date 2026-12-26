"""Weld the donor's calves, ankles, soles and toes to the fitted leg openings.

Coordinates here are in Hajimi character space (+Y up, +Z forward). The
shoe is a separate garment. The sole follows the *inside* of its raised heel.
"""
import numpy as np
from figure import _components, _rings
from hands import smooth, subdivide


def _donor(base, sign):
    # The foot is split from the shin at a UV seam. Matching the two exports
    # to 10 micrometres also welds the sidewall to the underside of each toe.
    islands, charts = [], []
    for primitive in (0, 1):
        src = base.primitive(1, primitive)
        tri = src['indices']
        pos = src['POSITION'][tri]
        keep = ((sign*pos[:, :, 0] > 0) & (pos[:, :, 1] < .245)).all(axis=1)
        islands.append(pos[keep])
        charts.append(src['TEXCOORD_0'][tri[keep]])
    pos = np.vstack(islands).reshape(-1, 3).astype(float)
    _, ids, inv = np.unique(pos.round(5), axis=0, return_index=True, return_inverse=True)
    raw, faces = pos[ids], inv.reshape(-1, 3)
    skin, *nails = sorted(_components(faces), key=len, reverse=True)
    if len(nails) != 5 or len(skin) != 904:
        raise ValueError('Unexpected VRoid foot layout')
    # Retain the closed skin beneath all five nail shells. Paint their
    # outlines onto the skin to avoid adding detached pieces to the body.
    nail_bounds = []
    for piece in nails:
        p = raw[np.unique(faces[piece])]
        nail_bounds.append((p.mean(0), np.ptp(p, axis=0)))
    ids, inv = np.unique(faces[skin], return_inverse=True)
    xyz, faces, uv = raw[ids], inv.reshape(-1, 3), np.vstack(charts)[skin]
    for _ in range(2):
        xyz, faces = subdivide(xyz, faces)
        a, b, c = uv.transpose(1, 0, 2)
        ab, bc, ca = (a+b)/2, (b+c)/2, (c+a)/2
        uv = np.concatenate([np.stack(t, 1) for t in
                             [(a, ab, ca), (b, bc, ab), (c, ca, bc), (ab, bc, ca)]])
    ring, = _rings(faces)
    if len(ring) != 48:
        raise ValueError('Unwelded seam at the VRoid ankle')
    return xyz, faces, uv, ring, nail_bounds


def _fit(xyz, sign):
    x, h, z = xyz.T
    # Fit the forefoot to the toe box, keeping the native arch and distinct
    # toes. The heel sits higher than the toe pad on the platform insole.
    lateral = (sign*x-.079)*5.65
    front = (z+.033)*5.66-.044
    sole = -10.312+.236*(1-smooth(front, -.101, .495))
    y = sole+.047+6.05*h
    angle = -.016
    sx = .007+np.cos(angle)*lateral+np.sin(angle)*front
    sz = -.045+np.cos(angle)*front-np.sin(angle)*lateral
    # Recenter the native cross sections gradually along the leg warmer.
    t = smooth(h, .060, .114)
    v = smooth(h, .106, .233)
    sx += t*(.057*v+(sign*x-.0777-.003*v)*5.8-sx)
    sz += t*(-.062-.026*v+(z+.0338+.008*v)*5.04-sz)
    y += t*(-9.37+(h-.105)*8.15-y)
    # Keep the Achilles tendon inside the inward turn of the lower rib.
    tendon = smooth(-y, 9.32, 9.63)*(1-smooth(-y, 9.70, 9.98))
    sz -= .22*np.minimum(sz, 0)*tendon
    return np.column_stack((sign*(sx+.47), y, sz))


def _color(xyz, bounds):
    x, h, z = xyz.T
    tint = np.tile([1., .778, .693, 1.], (len(x), 1))
    sole = 1-smooth(h, .008, .031)
    toes = smooth(z, .060, .096)
    tint[:, 1] -= .132*sole+.049*toes
    tint[:, 2] -= .096*sole+.018*toes
    for center, diameter in bounds:
        d = ((xyz-center)/diameter)**2
        nail = 1-smooth(d[:, 0]+.12*d[:, 1]+d[:, 2], .085, .24)
        tint += nail[:, None]*([1., .864, .829, 1.]-tint)
    return tint


def _seam(body, start, end, key, side):
    # The existing cuff has 64 vertices and the donor shin 48. Match them by
    # polar angle, then zipper the final strip without splitting either rim.
    def order(ids):
        ids = np.asarray(ids)
        p = np.array([body.xyz[i] for i in ids])
        x, _, z = (p-(p.min(0)+p.max(0))/2).T
        angles = np.arctan2(z, x)
        sort = np.argsort(angles)
        return ids[sort], angles[sort]

    start, a = order(start)
    end, b = order(end)
    def gather(ids):
        return np.array([np.r_[body.xyz[i], body.colors[i], body.deltas[i].get(key, np.zeros(3))]
                         for i in ids])

    first, last = gather(start), gather(end)
    target = np.column_stack([np.interp(a, b, col, period=2*np.pi) for col in last.T])
    prev = start
    for step in range(1, 12):
        t = step/12
        row = first+t*(target-first)
        # Draw in the small volume covered by the upper turn of the sock.
        # Its inner lip is tighter than the section directly above it.
        r = smooth(t, 0, .23) if side == 'L' else t
        row[:, [0, 2]] = first[:, [0, 2]]+r*(target-first)[:, [0, 2]]
        ids = [body.vertex(p[:3], {'shin.'+side: 1.}, p[3:7], {key: p[7:]}) for p in row]
        for i in range(len(ids)):
            body.triangle(prev[i-1], prev[i], ids[i])
            body.triangle(prev[i-1], ids[i], ids[i-1])
        prev = ids
    i = j = 0
    while i < len(prev) or j < len(end):
        if j == len(end) or (i < len(prev) and a[i] < b[j]):
            body.triangle(prev[i-1], prev[i], end[j-1])
            i += 1
        else:
            body.triangle(prev[i-1], end[j], end[j-1])
            j += 1


def add_feet(body, base, parts):
    """Extend both leg loops in-place. Preserve the authored sock correction."""
    for side, sign in (('L', 1), ('R', -1)):
        name = 'Leg.'+side
        top = min(body.rings[name], key=lambda r: np.mean([body.xyz[i][1] for i in r]))
        key = name+':指星'
        xyz, faces, uv, rim, nails = _donor(base, sign)
        fitted = _fit(xyz, sign)
        colors = _color(xyz, nails)
        # Same bend interval as the knitted cuff in src/legRig.ts. In the
        # heel and under the ball of the foot, all weight belongs to the foot.
        blend = smooth(-fitted[:, 1], 9.11, 9.61)
        shift = np.array([-.017, -.419, -.052] if side == 'L' else [.004, .218, .036])
        amount = 1-smooth(-fitted[:, 1], 8.206, 9.389)
        delta = amount[:, None]*shift
        if side == 'L':
            # The illustrated pose pulls its inner cuff down and forwards.
            x, d, z = fitted[:, 0]-.47, -fitted[:, 1], fitted[:, 2]
            lower = smooth(d, 9.30, 9.59)*(1-smooth(d, 9.83, 10.00))
            delta[:, 0] -= .25*x*lower
            delta[:, 2] += (.046-.44*z)*lower
        ids = []
        for co, color, w, offset in zip(fitted, colors, blend, delta):
            weights = {}
            if w < 1:
                weights['shin.'+side] = 1-w
            if w > 0:
                weights['foot.'+side] = w
            ids.append(body.vertex(co, weights, color, {key: offset} if offset.any() else None))
        ids = np.asarray(ids)
        for (i, j, k), tex in zip(ids[faces], uv):
            body.triangle(i, j, k, uv=tex)
        _seam(body, top, ids[rim], key, side)


def _calf(d):
    # Smooth cross sections down the shin. Depth is measured before the heel
    # is lowered. Each row stores center and radii in the lateral/front plane.
    shape = np.array([
        [7.20, .018,  .155, .255, .254],
        [7.45, .056,  .070, .280, .278],
        [7.70, .078,  .012, .296, .309],
        [7.92, .078, -.028, .298, .316],
        [8.20, .060, -.059, .277, .304],
        [8.50, .037, -.074, .238, .275],
        [8.80, .017, -.075, .196, .241],
        [9.08, .005, -.072, .168, .217],
        [9.35, .000, -.061, .158, .211],
    ])
    h, v = shape[:, 0], shape[:, 1:]
    slope = np.gradient(v, h, axis=0)
    i = np.clip(np.searchsorted(h, d)-1, 0, len(h)-2)
    step = (h[i+1]-h[i])[:, None]
    t = np.clip((d-h[i])[:, None]/step, 0, 1)
    return (v[i]+smooth(t)*(v[i+1]-v[i])
            +step*t*(1-t)*((1-t)*slope[i]-t*slope[i+1])).T


def barefoot(body):
    """Return absolute coordinates for the unshod shape, leaving Basis intact."""
    from vroid import Base
    base = Base()
    points = np.asarray(body.xyz)
    faces, regions = np.asarray(body.tris), np.asarray(body.region_ids)
    lower = faces[regions == 7]
    result = {}
    for sign, region in ((1, 5), (-1, 4)):
        calf = lower[sign*points[lower[:, 0], 0] > 0]
        leg = np.unique(faces[regions == region])
        # add_feet appends the complete donor first, then the bridge. Omit
        # the common boundary, which was already present in the leg panel.
        native = _donor(base, sign)[0]
        ids = np.setdiff1d(np.unique(calf), leg)
        foot = ids[:len(native)]
        if not np.allclose(points[foot], _fit(native, sign), atol=2.e-6):
            raise ValueError('Unexpected vertex order for the unshod foot')
        ids = np.r_[ids, leg[points[leg, 1] < -7.29]]
        original = points[ids]
        d = -original[:, 1]
        cx, cz, rx, rz = _calf(d)
        # Project through the tight sock opening onto the relaxed calf.
        a = np.arctan2(sign*original[:, 0]-.47-cx, original[:, 2]-cz)
        target = np.column_stack((sign*(.47+cx+rx*np.sin(a)),
                                  -d-.54*smooth(d, 7.29, 9.35), cz+rz*np.cos(a)))
        target += (1-smooth(d, 7.29, 7.73))[:, None]*(original-target)

        # Recover the original arch and individual toes before the insole
        # fit. Level the heel and the ball of the foot on the same plane.
        x, h, z = native.T
        contact = .003+.002*(1-smooth(z, -.018, .035))
        flat = np.column_stack((sign*(.47+(sign*x-.0777)*6.65),
                                -10.60+6.5*np.maximum(h-contact, 0),
                                -.05+(z+.0338)*6.65))
        ankle = target[:len(foot)]
        ankle += (1-smooth(h, .108, .16))[:, None]*(flat-ankle)
        result.update(zip(ids, target))
    return result
