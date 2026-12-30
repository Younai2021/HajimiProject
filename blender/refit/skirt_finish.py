"""Panel-aware sculpt and piping on the FBX cut in skirt.py."""
import numpy as np


def smooth(x, lo, hi):
    t = np.clip((x-lo)/(hi-lo), 0, 1)
    return t*t*(3-2*t)


def mix(a, b, t):
    return np.asarray(a)+(np.asarray(b)-np.asarray(a))*np.asarray(t)[..., None]


def decorate(p, c, label):
    """Keep paint attached to the original FBX pieces, even at the side seam."""
    x, y, z = p.T
    d = -y
    angle = np.arctan2(x, z-.25)
    a = np.abs(np.degrees(angle))
    # Part 62 is the ivory overskirt, including the fold beneath the blue
    # waist stone. Its light vertex paint must survive right up to the seam.
    # Part 0 contains both the underflounce and the back of the long trains.
    white = (label == 62) | ((label == 0) & (d < 5.33) & (
        ((z > .27) & (a < 75) & (d > 3.74) & (abs(x) < 1.86)) |
        ((abs(x) < .78) & (d > 4.62) & (z > -1.30)) |
        ((c[:, 1] > 137) & (d > 4.24) & (abs(x) < .81) & (z > -.21))))
    # Shape the actual flutes continuing out from the asymmetric waistband.
    # Use a positional field to keep all welded boundaries coincident.
    phase = angle*25+.91*d-.42*np.sin(7*angle)
    pleat = .72*np.cos(phase)-.24*np.cos(2*phase)
    spread = smooth(d, 3.63, 4.68)*(1-smooth(d, 5.04, 5.43))
    sector = smooth(angle, .49, .71)*(1-smooth(angle, 1.43, 1.66))
    free = spread*sector
    amount = .047*free*pleat
    p[:, 0] += amount*np.sin(angle)
    p[:, 2] += amount*np.cos(angle)
    p[:, 1] += free*(.025*np.sin(phase+.73)+.016*np.sin(phase*.5))
    # Set the ragged sleeve cut in from the fitted yoke. Preserve the
    # white skirt and the stars that emerge below this panel.
    r = np.maximum(.1, np.hypot(x, z-.25))
    upper, hem, profile = yoke(a, d)
    seated = smooth(a, 60, 71)*(1-smooth(a, 117, 128))*smooth(
        d-upper, .045, .196)*(1-smooth(d-hem, -.015, .14))
    ratio = 1+np.minimum(0, (profile-.055)/r-1)*seated
    x *= ratio
    z[:] = .25+(z-.25)*ratio
    # Preserve the woven and engraved detail of the source but remove
    # stray skin, hair and sleeve colours baked into the original texture.
    light = np.clip((c[:, 0]+c[:, 1]+c[:, 2])/3, 30, 230)
    cool = smooth(c[:, 2]-c[:, 0], 14, 54)
    fall = smooth(d, 3.87, 6.08)
    dye = np.maximum(smooth(light, 84, 173)*cool*.59, .38*fall)
    rgb = mix([52, 40, 91], [114, 77, 161], dye)
    rgb += np.clip((light-96)*.098, -8, 10)[:, None]
    back = smooth(a, 101, 143)*(1-smooth(d, 3.31, 3.83))
    rgb = mix(rgb, [123, 82, 162], back*.8)
    # Long trains and side tabs carry the same purple ombré, with a
    # lighter central face and a darker return instead of flat highlights.
    ribbon = np.isin(label, [3, 9])
    wing = np.isin(label, [29, 31, 35, 55, 60, 65, 66])
    wing |= (label == 0) & (abs(x) > .985) & (d > 4.41) & (z < .88)
    wing |= (label == 37) | ((label == 6) & (x < -.76) & (d > 3.75))
    # Running satin light along the curved train rather than along world Y.
    w = .47*fall+.24*np.cos(6.7*x-1.82*d*np.sign(x)+z)+.22
    rgb[wing] = mix([64, 46, 110], [144, 93, 190], w[wing])
    rgb[ribbon] = mix([55, 42, 104], [96, 78, 153],
                      smooth(d[ribbon], 4.67, 7.25))
    white_lit = smooth(light, 88, 220)*.45+.37-.189*free*(1-pleat)
    rgb[white] = mix([172, 161, 208], [255, 247, 255], white_lit[white])
    # Shade the folded-back underside softly through the tail opening.
    under = (label == 0) & (abs(x) < .66) & (z < -.51) & (d > 4.27)
    rgb[under] = mix([60, 46, 102], [224, 211, 241], smooth(d[under], 4.42, 4.86))
    return rgb, white.astype(int)


def separate(p, t, c, material):
    # Keep the navy dye out of the white pleats at welded scan boundaries.
    # Split only the vertices on material changes.
    # Their coordinates, anchors and motion remain identical.
    group = material[t]
    face = np.where(group[:, 1] == group[:, 2], group[:, 1], group[:, 0])
    need = group != face[:, None]
    rows, corners = np.where(need)
    xyz = p[t[rows, corners]]
    from_face = group[rows] == face[rows, None]
    rgb = np.sum(c[t[rows]]*from_face[:, :, None], axis=1)/from_face.sum(axis=1)[:, None]
    _, take, idx = np.unique(t[rows, corners]*8+face[rows],
                             return_index=True, return_inverse=True)
    t[rows, corners] = len(p)+idx
    used, remap = np.unique(t.ravel(), return_inverse=True)
    return (np.vstack((p, xyz[take]))[used], remap.reshape(-1, 3),
            np.vstack((c, rgb[take]))[used])


def yoke(a, d):
    # Half-sections of the two lifted side panels measured across the
    # original FBX. The upper seam turns back underneath the fitted belt.
    u = np.clip((a-55)/78, 0, 1)
    top = 2.993+.115*u
    hem = 3.485+.422*np.sin(np.pi*u)+.214*u
    radius = np.interp(d, [2.97, 3.13, 3.43, 3.65, 3.83, 4.02],
                       [.627, .869, 1.138, 1.273, 1.358, 1.45])
    radius += smooth(a, 93, 124)*np.interp(d, [3.1, 3.28, 3.56, 3.86, 4.27],
                                         [-.238, -.09, .082, .291, .43])
    v = np.clip((d-top)/(hem-top), 0, 1)
    radius += .036+.025*np.sin(4*np.pi*u+.68*v)*np.sin(v*np.pi)
    radius -= .15*(1-smooth(v, 0, .25))+.046*smooth(v, .935, 1)
    radius -= .146*(1-smooth(u, 0, .21))+.194*smooth(u, .77, 1)
    return top, hem, radius


def side_facings():
    u, v = np.meshgrid(np.linspace(0, 1, 41), np.linspace(0, 1, 24))
    a = 55+78*u
    top, hem, _ = yoke(a, v)
    d = top+(hem-top)*v
    _, _, radius = yoke(a, d)
    rgb = mix([66, 47, 111], [126, 87, 170], v)
    rgb *= .94+.075*np.sin(4*np.pi*u+v)[:, :, None]
    rgb[-1] = [73, 47, 105]
    ids = np.arange(u.size).reshape(u.shape)
    i, j = ids[:-1, :-1], ids[1:, :-1]
    t = np.stack((i, j, i+1, i+1, j, j+1), axis=2).reshape(-1, 3)
    for sign in [-1, 1]:
        p = np.stack((sign*radius*np.sin(np.radians(a)), -d,
                      .25+radius*np.cos(np.radians(a))), axis=2)
        yield p.reshape(-1, 3), t if sign > 0 else t[:, ::-1], rgb.reshape(-1, 3)
        yield pipe(p[-2], .010)



def pipe(line, width=.012, color=(246, 199, 139), sides=6):
    """Round raised stitching. Keep a consistent transverse frame at bends."""
    direction = np.gradient(line, axis=0)
    direction /= np.maximum(np.linalg.norm(direction, axis=1, keepdims=True), 1.e-8)
    n = np.cross(direction, [0., 0., 1.])
    n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1.e-8)
    b = np.cross(n, direction)
    a = (np.arange(sides)*2*np.pi/sides)[:, None]
    p = line[:, None, :]+width*(np.cos(a)*n[:, None, :]+np.sin(a)*b[:, None, :])
    rgb = np.broadcast_to(color*(.89+.11*np.sin(a)), p.shape)
    ids = np.arange(len(line)*sides).reshape(-1, sides)
    i, j = ids[:-1], np.roll(ids[:-1], -1, 1)
    t = np.stack([i, i+sides, j, j, i+sides, j+sides], -1)
    return p.reshape(-1, 3), t.reshape(-1, 3), rgb.reshape(-1, 3)


def on_face(p, t, x, d):
    """Sample the frontmost triangle along a stitch line in the apron chart."""
    q = p[t]
    l, h = q.min(axis=1), q.max(axis=1)
    z = np.full_like(x, np.nan)
    for i, (a, b) in enumerate(zip(x, -d)):
        near = (a >= l[:, 0]) & (a <= h[:, 0]) & (b >= l[:, 1]) & (b <= h[:, 1])
        r = q[near]
        if not len(r):
            continue
        x0, y0, z0 = r[:, 0].T
        u, v, w = (r[:, 1]-r[:, 0]).T
        s, f, g = (r[:, 2]-r[:, 0]).T
        det = u*f-v*s
        det[np.abs(det) < 1.e-10] = np.nan
        m = ((a-x0)*f-(b-y0)*s)/det
        n = ((b-y0)*u-(a-x0)*v)/det
        good = (m >= 0) & (n >= 0) & (m+n <= 1)
        if good.any():
            z[i] = (z0+m*w+n*g)[good].max()
    k = np.flatnonzero(np.isfinite(z))
    if len(k) < len(x)*.85:
        raise ValueError(f'Stitch near {x[0]}, {-d[0]} has only {len(k)} of {len(x)} samples')
    z = np.interp(np.arange(len(z)), k, z[k])
    return np.stack([x, -d, z+.005], axis=1)


def braid(p, t, labels):
    # Pick up the short tabs and lower lining from their own faces. This
    # keeps an ostensibly straight seam attached when seen edge-on.
    paths = [
        ([35, 0], 1, [(1.078, 4.976), (1.053, 5.55), (1.328, 5.784),
                      (1.612, 5.554), (1.572, 4.952)]),
        ([6, 37], 1, [(-1.16, 5.073), (-1.181, 5.137),
                      (-1.215, 5.734), (-1.466, 5.674), (-1.786, 5.448)]),
        ([23, 0], -1, [(.094, 4.51), (.31, 4.54), (.619, 4.472), (.73, 4.433)]),
        ([27], -1, [(-.61, 4.444), (-.324, 4.513), (-.082, 4.63)]),
        ([29, 0], -1, [(-.845, 4.16), (-1.08, 4.966), (-1.286, 5.768)]),
        ([55, 0], -1, [(.85, 4.16), (1.08, 4.966), (1.286, 5.768)])]
    for ids, sign, anchors in paths:
        q = np.array(anchors)
        dist = np.r_[0, np.cumsum(np.linalg.norm(np.diff(q, axis=0), axis=1))]
        u = np.linspace(0, dist[-1], int(54*dist[-1])+2)
        region = t[np.isin(labels[t], ids).any(axis=1)]
        line = on_face(p*[1, 1, sign], region, np.interp(u, dist, q[:, 0]),
                       np.interp(u, dist, q[:, 1]))
        line[:, 2] *= sign
        yield pipe(line, .012)
    # Follow the rolled edges of each independent ribbon by slicing its
    # mesh across the grain, keeping the inset seated as the band turns.
    for label in [3, 9]:
        ribbon = p[t[(labels[t] == label).all(axis=1)]]
        edges = ribbon[:, [[0, 1], [1, 2], [2, 0]]].reshape(-1, 2, 3)
        i, j = edges[:, 0], edges[:, 1]
        rails = [[], []]
        for h in np.linspace(4.35, 7.196, 98):
            cross = (i[:, 1] > -h) != (j[:, 1] > -h)
            a, b = i[cross], j[cross]
            q = a+(b-a)*((-h-a[:, 1])/(b[:, 1]-a[:, 1]))[:, None]
            for rail, idx in zip(rails, [q[:, 2].argmin(), q[:, 2].argmax()]):
                rail.append(q[idx])
        for rail in rails:
            line = np.array(rail)
            for _ in range(2):
                line[1:-1] = (line[:-2]+2*line[1:-1]+line[2:])/4
            yield pipe(line, .012)


# Inlay locations are the pin and clasp centres on the scanned panels. The
# local axes follow their actual slope instead of facing a common camera.
CLASPS = [
    ((0., -3.730, 1.184), (1, 0, 0), (0, 1, -.19), .178, .222, .068, 'ice'),
    ((-.673, -3.458, 1.084), (.866, -.21, .45), (.17, 1, -.24), .196, .237, .064, 'ice'),
    ((.638, -3.525, 1.112), (.908, .19, -.38), (-.122, 1, -.22), .151, .182, .052, 'gold'),
    ((.932, -3.985, 1.178), (.846, .325, -.41), (-.403, .88, -.216), .350, .362, .081, 'ice'),
    ((-1.596, -5.053, 1.033), (.868, -.14, .512), (.145, .963, -.28), .233, .257, .076, 'violet'),
    ((-1.157, -5.984, 1.239), (1, 0, 0), (0, 1, 0), .259, .326, .085, 'ice'),
    ((1.476, -5.835, .931), (.84, -.09, -.556), (.025, 1, -.193), .278, .318, .072, 'violet'),
]
for sign in (-1, 1):
    CLASPS.extend([
        ((sign*.441, -2.972, .898), (.912, 0, -sign*.41), (0, 1, -.12),
         .094, .132, .041, 'gold'),
        ((sign*1.568, -4.876, -1.351), (-.794, -.06*sign, -.591*sign),
         (-sign*.19, 1, .24), .235, .259, .068, 'gold'),
        ((sign*1.461, -5.852, -1.706), (-.904, .11*sign, -.407*sign),
         (-sign*.176, .958, .202), .223, .263, .052, 'ice'),
    ])


CLASPS.append(((-1.378, -4.329, 1.035), (.866, -.13, .47), (.13, .98, -.14),
                .14, .165, .046, 'gold'))
