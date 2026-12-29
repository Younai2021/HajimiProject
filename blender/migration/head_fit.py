"""Recover the front hair volume of the supplied Hajimi Head FBX.

Run with system Python, numpy, Pillow, scipy, scikit-image and fast-simplification.
Usage: python head_fit.py head.zip original-hajimi.json fit.npz
Pass the web export from BEFORE the fit. Only the fitted surface
and its paint and facial displacements are needed by Blender.
"""
from pathlib import Path
import sys
import json
import base64
import struct
import zlib
import io
import zipfile
import numpy as np
from PIL import Image
from scipy.interpolate import RectBivariateSpline
from scipy import ndimage as nd, sparse
from scipy.spatial import cKDTree
from skimage.measure import marching_cubes
import fast_simplification as fs
from cheek_surface import smooth_cheeks
from temple_tones import layer_temples


STEP = .0035
X = np.arange(-326, 327, dtype='f')*STEP
Y = np.arange(-180, 322, dtype='f')*STEP
Z = np.arange(-92, 310, dtype='f')*STEP


def read_fbx(archive):
    with zipfile.ZipFile(archive) as bundle:
        data = bundle.read(next(f for f in bundle.namelist() if f.lower().endswith('.fbx')))
        albedo = bundle.read(next(f for f in bundle.namelist() if f.endswith('_basecolor.jpg')))
    if data[:18] != b'Kaydara FBX Binary' or struct.unpack_from('<I', data, 23)[0] != 7400:
        raise ValueError('Expected binary FBX 7.4 from the Hajimi Head archive')
    result = {}

    def read(offset):
        end, _, size, n = struct.unpack_from('<IIIB', data, offset)
        if not end:
            return 0
        key = data[offset+13:offset+13+n].decode()
        prop = offset+13+n
        if key in ('Vertices', 'PolygonVertexIndex', 'UV', 'UVIndex'):
            count, compressed, length = struct.unpack_from('<III', data, prop+1)
            blob = data[prop+13:prop+13+length]
            result[key] = np.frombuffer(zlib.decompress(blob) if compressed else blob,
                                        chr(data[prop]), count=count)
        child = prop+size
        while child < end:
            child = read(child)
            if not child:
                break
        return end
    offset = 27
    while offset:
        offset = read(offset)
    v = result['Vertices'].reshape(-1, 3)
    # Register both iris centres in the Y-up head guide.
    p = v[:, [0, 2, 1]]*[1, 1, -1]/v[:, 2].max()
    p = (p-[0, .5472, .2135])*(.344375/.0898)+[0, -.1628125, .47772]
    q = result['PolygonVertexIndex'].copy().reshape(-1, 3)
    assert np.all(q[:, 2] < 0) and np.all(q[:, :2] >= 0)
    q[:, 2] = ~q[:, 2]
    tex = np.asarray(Image.open(io.BytesIO(albedo)))
    h, w = tex.shape[:2]
    u, v = (result['UV'].reshape(-1, 2)*[w, h]).astype(int).T
    rgb = tex[h-1-v.clip(0, h-1), u.clip(0, w-1)]
    color = np.empty(p.shape, 'B')
    color[q.ravel()] = rgb[result['UVIndex']]
    return p.astype('f'), q, color


def crossings(p, q, c):
    # Intersect columns with ALL triangles, including the returns behind
    # the first visible surface. Use sign of the crossing as winding.
    ok = (p[:, 1] > Y[0]-.04) & (p[:, 1] < Y[-1]+.04) & (p[:, 2] > Z[0]-.04) & (abs(p[:, 0]) < X[-1]+.04)
    q = q[ok[q].any(1)]
    events = []
    g = (p.astype('d')-[X[0], Y[0], Z[0]])/STEP
    for start in range(0, len(q), 85000):
        tris = q[start:start+85000]
        t = g[tris]
        lo = np.maximum(0, np.ceil(t[:, :, :2].min(1)).astype(int))
        hi = np.minimum([len(X)-1, len(Y)-1], np.floor(t[:, :, :2].max(1)).astype(int))
        w, h = (hi-lo+1).clip(min=0).T
        size = w*h
        i = np.repeat(np.arange(len(t)), size)
        j = np.arange(len(i))-(size.cumsum()-size)[i]
        x = lo[i, 0]+j % w[i]
        y = lo[i, 1]+j//w[i]
        a, b, d = t[i].transpose(1, 0, 2)
        b -= a
        d -= a
        det = b[:, 0]*d[:, 1]-b[:, 1]*d[:, 0]
        use = np.where(det == 0, 1, det)
        u = ((x-a[:, 0])*d[:, 1]-(y-a[:, 1])*d[:, 0])/use
        v = (b[:, 0]*(y-a[:, 1])-b[:, 1]*(x-a[:, 0]))/use
        z = a[:, 2]+u*b[:, 2]+v*d[:, 2]
        sel = (u >= 0) & (v >= 0) & (u+v < 1) & (det != 0) & (z >= 0)
        rgb = c[tris[i[sel]]].astype('f')
        rgb = np.einsum('ij,ijk->ik', np.stack([1-u-v, u, v], axis=1)[sel], rgb)
        events.append(np.column_stack((x[sel], y[sel], z[sel], np.sign(det[sel]), rgb)))
    return np.concatenate(events).astype('f')


def smooth(x, a, b):
    u = np.clip((x-a)/(b-a), 0, 1)
    return u*u*(3-2*u)


def radius(y, a):
    # Inside of the fused scalp, measured on horizontal sections.
    # Away from the roots keep the return surface traced from the FBX.
    levels = [-.62, -.54, -.48, -.40, -.30, -.18, -.10, 0, .1, .20, .32, .46, .62, .76, .9, 1., 1.14]
    centre = [.62, .61, .59, .57, .56, .59, .619, .647, .65, .665, .68, .692, .649, .555, .418, .281, .12]
    side = [.52, .525, .545, .565, .586, .614, .626, .654, .675, .69, .695, .695, .642, .568, .45, .32, .16]
    return np.interp(y, levels, centre)*(1-a)+np.interp(y, levels, side)*a


def parting(y):
    return np.interp(y, [-.63, -.25, -.08, .0, .34, .65, .85, 1.1], [.30, .30, .297, .27, .213, .22, .208, .205])


def recover(events):
    x, y, z, sign, r, g, b = events.T
    # At each outward crossing classify the material using its original UV.
    # A darker underside can share a ray with skin, or with another lock.
    xi = abs(X[x.astype(int)])
    yi = Y[y.astype(int)]
    zi = Z[0]+z*STEP
    color = (b > r*.986) & (b > g*1.05) & (b > 43)
    tip = ((xi < .26) & (yi < .04) & (zi > .59)) | ((yi < -.31) & (xi > .31) & (zi > .27))
    color |= tip & (r+b > 2*g+34) & (b > .725*r)
    color |= (yi < .15) & (yi > -.17) & (xi < .23) & (zi > .647) & (b > g*.98)
    color &= ~((yi < .115) & (yi > -.066) & (xi > .392) & (xi < .54) & (zi < .577) & (zi > .492) & (b < r*1.25))
    # On the silhouette the Tripo mesh and the pigment edge do not
    # always coincide. Include low-saturation edges within each 3D lock.
    color |= (yi < .245) & (yi > -.205) & (xi > .28) & (xi < .51) & (zi > .64)
    color |= (yi < .285) & (yi > .05) & (xi > .28) & (xi < .64) & (zi > .616) & (b > r*1.015)
    top = (Y[y.astype(int)] > .39)
    valid = (sign == 1) & (color | top)
    order = np.lexsort((-z, y, x))
    leading = valid[order]
    trailing = (sign[order] == -1) & np.roll(leading, 1)
    evt = leading.astype('i1')-trailing.astype('i1')
    s = np.zeros((len(X), len(Y), len(Z)), dtype='i1')
    np.add.at(s, (x[order].astype(int), y[order].astype(int), z[order].astype(int).clip(0, len(Z)-1)), evt)
    np.cumsum(s[:, :, ::-1], axis=2, dtype='i1', out=s[:, :, ::-1])
    # The star is baked into the positive temple. Join across the part above
    # that eye, keeping the complete asymmetric, crossing centre intact.
    for i, h in enumerate(Y):
        xx = abs(X[:, None])
        zz = Z[None, :]
        a = smooth(np.arctan2(xx, zz), .35, 1.18)
        inner = radius(h, a)
        rear = np.interp(h, [-.62, -.55, -.44, -.32, -.18, .05, .32, .52, .7, .85, 1.1],
                         [-.158, -.181, -.196, -.202, -.206, -.217, -.22, -.143, .035, .11, .158])
        # Remove back hair, jewellery, eye rims and the cat ears.
        keep = (xx*xx+zz*zz > inner**2) & (zz > rear)
        keep &= (zz > .15) | (xx > .685) | (h > .22)
        # Keep face paint out of the cheek returns, and remove the
        # fused eyebrow line without touching the outward temple.
        keep &= (h > -.28) | (xx > .564) | (zz > .322)
        # A continuous arc travels around the upper lash and back
        # towards the lower cheek without an abrupt notch at the brow.
        inner_x = np.interp(h, [-.56, -.435, -.32, -.24, -.15, -.075, .03, .146, .28],
                            [.33, .362, .47, .542, .562, .553, .514, .423, .36])
        keep &= (h > .275) | (xx > inner_x) | (xx < .39) | (zz > .61-.72*(xx-.40))
        keep &= (h > -.172) | (xx > .304)
        keep &= (zz > .11) | (h > -.24) | (xx > .709)
        # Isolate the back of the short lock from the descending tail.
        keep &= (zz > .09) | (xx > .823) | (h > -.32) | (zz > .19-.85*(h+.63))
        keep &= (h < .71) | (xx < .825-(h-.71)*.74)
        keep &= (h < 1.094)
        keep &= (zz > .144) | (h > -.06) | (xx < 1.02)
        keep &= (zz > .23) | (h > -.4) | (xx < .985)
        # The thin eyebrow on the donor meets a temple above the lashes.
        keep &= (h > .11) | (h < -.07) | (xx > .532) | (xx < .389) | (zz > .58)
        cut = parting(h)
        s[X > cut, i, :] = s[::-1, i, :][X > cut]
        s[:, i, :] = (s[:, i, :] > 0) & keep
    s[:, [0, -1], :] = 0
    s[[0, -1], :, :] = 0
    s[:, :, [0, -1]] = 0
    return s


def component(p, q):
    graph = sparse.coo_matrix((np.ones(q.size), (q.ravel(), q[:, [1, 2, 0]].ravel())), shape=(len(p), len(p)))
    _, label = sparse.csgraph.connected_components(graph, directed=False)
    counts = np.bincount(label)
    keep = label == counts.argmax()
    return p[keep], (np.cumsum(keep)-1)[q[keep[q[:, 0]]]].astype('i')


def extract(s):
    # Smooth only at sub-strand scale. Remove isolated samples of scalp
    # and pigment, close the lining and adapt triangle density to curvature.
    # Close sub-millimetre pinholes in the tips and paint boundaries.
    s = nd.minimum_filter(nd.maximum_filter(s, 4), 4, origin=-1)
    s[:, :6] = 0
    vol = nd.gaussian_filter(s.astype('f'), 1.55, truncate=3.)
    p, q, _, _ = marching_cubes(vol, .493, allow_degenerate=False, gradient_direction='ascent')
    p = p*STEP+[X[0], Y[0], Z[0]]
    p, q = component(p, q)
    p, q = fs.simplify(p, q, target_count=172000, agg=5)
    p, q = component(p, q)
    return p, q


def conform(p):
    x, y, z = p.T
    r = np.hypot(x, z)
    a = np.arctan2(abs(x), z)
    wing = smooth(a, .36, 1.23)
    # Greater forehead depth on the target head. Fit the roots, while
    # keeping volume between the tips and the face, including in profile.
    top = smooth(y, .13, .81)
    crown = smooth(y, .55, 1.)
    offset = .020 + .070*smooth(y, .03, .36) + .014*top
    offset += .012*wing-.044*smooth(a, 1.04, 1.52)
    offset *= 1-.48*smooth(r, .84, .995)
    offset -= .057*crown
    f = (r+offset)/r
    # Retain the registered FBX surface all the way up to the temples.
    # The fit blends back in only where the roots join the existing cap.
    root = smooth(y, -.035, .426)
    f = 1+(f-1)*root
    # Keep the broad front of the central locks clear of the lining.
    f += .015*smooth(r,.699,.785)*(1-smooth(abs(x),.124,.24))*smooth(y,-.016,.105)*(1-smooth(y,.19,.37))
    return np.column_stack((x*f, y+.124*top+.011*crown, z*f))


def clean(p, q):
    # A collapsed handle can leave a pair of opposite triangles occupying
    # the same space. Cancel both, then require one edge-connected shell.
    _, indices, counts = np.unique(np.sort(q, axis=1), axis=0, return_inverse=True, return_counts=True)
    q = q[counts[indices.ravel()] == 1]
    edges = np.sort(np.column_stack([q.ravel(), q[:, [1, 2, 0]].ravel()]), axis=1)
    _, key, count = np.unique(edges, axis=0, return_counts=True, return_inverse=True)
    if not np.all(count == 2):
        raise ValueError('Unexpected hole or non-manifold edge')
    pairs = (key.ravel().argsort()//3).reshape(-1, 2)
    adj = sparse.coo_matrix((np.ones(len(pairs)), pairs.T), shape=(len(q), len(q)))
    _, ids = sparse.csgraph.connected_components(adj, directed=False)
    q = q[ids == np.argmax(np.bincount(ids))]
    used, index = np.unique(q.ravel(), return_inverse=True)
    return p[used], index.reshape(-1, 3).astype('i')


def surface(p, x, y):
    # Local upper envelope ignores the inner mouth wall.
    tree = cKDTree(np.column_stack([abs(p[:, 0]), p[:, 1]]))
    d, j = tree.query(np.column_stack([x.ravel(), y.ravel()]), k=12)
    z = p[j, 2]
    return np.quantile(z, .78, axis=1).reshape(x.shape), d[:, 4].reshape(x.shape)


def front_fit(skin, source):
    p = source['p']
    r, g, b = source['c'].astype(float).T
    x, y, z = p.T
    ok = (r > g*1.025) & (r > b*1.07) & (g > 98) & (abs(x) < .7) & (z > .13) & (y < .55) & (y > -.91)
    native = p[ok]
    face = skin[(skin[:, 2] > .13) & (abs(skin[:, 0]) < .7)]
    ax = np.arange(-.6, .604, .008)
    ay = np.arange(-.88, .45, .008)
    sx, sy = np.meshgrid(ax, ay, indexing='ij')
    z1, d1 = surface(native, abs(sx), sy)
    z0, d0 = surface(face, abs(sx), sy)
    delta = np.clip(z1-z0, -.117, .075)
    # Do not fit a lip or a nostril to stray coloured triangles.
    w = np.exp(-(d1/.027)**2-(d0/.031)**2)
    w *= 1-.95*smooth(abs(sx), .39, .52)*smooth(-sy, .25, .45)
    def blur(v): return nd.gaussian_filter(v, 6.9)
    field = blur(w*delta)/(blur(w)+.023)
    fit = RectBivariateSpline(ax, ay, field)
    shift = float(np.median(delta[(abs(sx) < .075) & (abs(sy+.586) < .047)]).clip(-.064, -.053))
    x, y, z = skin.astype('d').T
    a = abs(x)
    change = fit.ev(a, y)
    # The brow and orbital rim have paired vertices on the separate lids.
    # Blend away before reaching the 96-point seams, on both sides.
    nose = 1-smooth(a, .039, .121)
    mask = smooth(-y, .362, .475)+(1-smooth(-y, .362, .475))*nose*smooth(-y, .026, .219)
    mask += smooth(y, .108, .246)*(1-smooth(y, .32, .525))
    mask *= (1-smooth(a, .353, .595))*smooth(z, .16, .43)
    dz = change*mask*.94
    lip = (1-smooth(a, .135, .285))*(1-smooth(abs(y+.59), .063, .171))*smooth(z, .252, .435)
    dz += (shift-dz)*lip
    # Blend the central lower lip into the deeper donor chin. Preserve
    # the working oral seam and the tongue's original clearance.
    dz -= .012*np.exp(-((y+.683)/.049)**2-(a/.16)**2)*smooth(z, .43, .62)
    # Match the jaw arc in 3D. Use separate measurements across the width
    # so the shortest distance under the lip does not sharpen the chin.
    stations = np.arange(-.5, .51, .01)

    def jaw(v):
        v = v[(v[:, 2] > .17) & (v[:, 1] < -.45)]
        return np.array([np.quantile(v[abs(abs(v[:, 0])-abs(i)) < .009, 1], .015) for i in stations])
    offset = nd.gaussian_filter1d(np.clip(jaw(native)-jaw(face), -.033, .009), 2.8)
    # Retain the rounded centre while blending into the fuller cheeks.
    shoulder = np.interp(a, stations, offset)
    dy = (.64*shoulder+.005*np.exp(-(a/.095)**2))*smooth(-y, .668-.28*a, .81-.43*a)
    dy *= smooth(z, .068, .26)*(1-smooth(a, .39, .515))
    print('mouth offset', shift, 'skin Z correction range', dz.min(), dz.max())
    return np.column_stack((np.zeros_like(y), dy, dz)), shift


def shell(p, skin):
    # Fit the inside of the continuous fringe in cylindrical coordinates.
    # The blur extends over a few edge lengths and bridges eye socket gaps.
    def coords(v):
        x, y, z = v.T
        return np.array([(y+.95)*150, np.arctan2(abs(x), z)*150])

    def rad(v):
        return np.hypot(v[:, 0], v[:, 2])
    table = np.zeros((380, 480))
    np.maximum.at(table, tuple(coords(skin).round().astype(int)), rad(skin))
    table = nd.maximum_filter(table, size=7)
    table = nd.gaussian_filter(table, sigma=3.8)
    r = rad(p)
    floor = nd.map_coordinates(table, coords(p), order=3)+.014
    # A monotone warp keeps the inner and outer surfaces in their original
    # order even at the transition between the cheek and the forehead.
    v = floor-r
    # Preserve differential depth at the lining
    # Displace only the lining inside the target's clearance envelope.
    bump = .021*np.logaddexp(0., (v+.026)/.021)*.82
    f = (r+bump)/r
    p[:, 0] *= f
    p[:, 2] *= f
    return p


def neighbours(p, q):
    a = sparse.coo_matrix(
        (np.ones(q.size), (q.ravel(), q[:, [1, 2, 0]].ravel())), shape=(len(p), len(p))).tocsr()
    return sparse.diags(1./np.asarray(a.sum(1)).ravel())@a


def polish(p, q):
    # Smooth the voxel-scale staircase only. Two alternating passes preserve
    # the sharp section breaks and the tips of thin crossed strands.
    m = neighbours(p, q)
    p = .71*p+.29*(m@p)
    p = 1.18*p-.18*(m@p)
    return p


def paint(p, q, source):
    v, c = source['p'], source['c'].astype('f')
    x, y, z = v.T
    r, g, b = c.T
    use = (b > g*1.08) & (b > r*.97) & (b > 64) & (abs(x) < 1.14) & (z > -.24) & (y > -.62) & (y < 1.15)
    samples = p.copy()
    x, y, z = samples.T
    x[x > parting(y)] *= -1
    d, i = cKDTree(v[use]).query(samples, k=8)
    w = 1/(d*d+.000016)
    color = (c[use][i]*w[:, :, None]).sum(1)/w.sum(1, keepdims=True)
    color = np.clip(color, [86, 66, 130], [236, 235, 255])
    # Suppress the baked lighting from the reference at the join to the
    # existing crown, retain its blue glints and pink undertones.
    k = smooth(y, .64, 1.0)[:, None]
    color = color*[.965, .97, .983]+[-3, -1, 1]
    color += k*.47*([150, 144, 209]-color)
    m = neighbours(p, q)
    for _ in range(2):
        color = .74*color+.26*(m@color)
    # Recover the contrast of narrow strand recesses and the high glints.
    recess = smooth(color[:, 2]-color[:, 1], 66, 98)
    color -= (recess*smooth(.66-y, .0, .35))[:, None]*[5, 5, 3]
    glint = smooth(color[:, 1], 155, 194)*smooth(y, .14, .36)*(1-smooth(y, .6, .9))
    color += glint[:, None]*[7, 16, 14]
    # Retain the cool colour of the back hair near the crown.
    color += (smooth(y, .58, 1.05)*.23)[:, None]*([146, 149, 217]-color)
    dist = d[:, 0]
    color += (smooth(dist, .014, .07)*.72)[:, None]*([123, 99, 175]-color)
    return color.clip(0, 255)


def detail_profile(skin, delta):
    # Corrections sampled along the sagittal FBX section, from the bridge
    # through the two distinct lobes of the lips to the underside of the jaw.
    from scipy.interpolate import PchipInterpolator
    x, y, z = (skin+delta).T
    a = abs(x)
    h = -y
    depth = PchipInterpolator(
        [.06, .15, .23, .27, .305, .322, .34, .35, .365, .39, .42, .45, .5, .514, .53,
         .55, .56, .57, .58, .59, .602, .613, .63, .65, .69, .71, .735, .78, .823, .856],
        [0, -.019, -.031, -.033, -.040, -.035, -.018, -.010, -.012, -.009, -.013, -.020,
         -.026, -.025, -.017, .0005, .004, .002, -.003, -.010, -.026, -.026, -.019,
         -.016, -.017, -.017, -.022, -.020, -.015, -.006])(h.clip(.06, .856))
    width = np.interp(h, [.2, .32, .38, .505, .56, .63, .698, .754], [.116,.105,.132,.11,.105,.105,.21,.3])
    dz = depth*(1-smooth(a, .018, width))
    # Narrow the nose wings, leaving the adjacent orbital seams in place.
    dz -= .044*np.exp(-((a-.106)/.047)**2-((h-.373)/.064)**2)*smooth(h,.287,.347)*(1-smooth(a,.13,.157))
    dz -= .019*smooth(a,.065,.147)*(1-smooth(a,.245,.399))*smooth(h,.65,.738)
    dz *= smooth(z,.23,.46)
    # Translate the inside as a unit, then shape the outside relative to
    # it. Keep each side of the speaking seam on the same deformation.
    inside = smooth(h,.4,.486)*(1-smooth(h,.69,.755))*(1-smooth(a,.125,.227))*smooth(z,.25,.39)
    wall = 1-smooth(z+.28*a, .528, .637)
    dz = dz*(1-inside*wall)-.019*inside*wall
    delta[:,2] += dz


def finish_flow(p, q, donor):
    m = neighbours(p,q)
    x,y,z = p.T
    a = abs(x)
    seam = smooth(a,.65,.77)*smooth(y,-.2,.06)*(1-smooth(y,.32,.48))*(1-smooth(z,.17,.28))
    for _ in range(2):
        p += .40*seam[:,None]*(m@p-p)
    # In the two deep parts above the temples the existing cap protrudes
    # through the FBX by up to .027 head units. Lift the valley floor,
    # easing back to the original surface on either side of the part.
    roots = smooth(a,.115,.21)*(1-smooth(a,.296,.379))
    roots *= smooth(y,.957,1.044)*(1-smooth(y,1.115,1.18))
    z += .041*roots*smooth(z,.236,.38)*(1-smooth(z,.46,.608))
    # Relieve just the inner lining where the fused ear was removed.
    z += .075*(1-smooth(z,-.19,-.072))*(1-smooth(a,.765,.854))*smooth(y,-.46,-.27)*(1-smooth(y,-.045,.205))
    # Suppress steps left by the pigmented boundary on the lower rim.
    border = smooth(-y,.262,.51)*smooth(a,.29,.43)*smooth(z,-.12,.12)
    border += (1-smooth(a,.39,.48))*(1-smooth(y,-.06,.084))*smooth(z,.44,.6)
    border = border.clip(0,1)
    for _ in range(3):
        p += .33*border[:,None]*(m@p-p)
    # Relax the small bump at the fused crossing, the residual under
    # the cheek and the stepped rear edge where the pupil-side lash met
    # the hair in the scan. Keep both faces of each thin return distinct.
    def spot(cx,cy,cz,rx,ry,rz):
        return np.exp(-((a-cx)/rx)**2-((y-cy)/ry)**2-((z-cz)/rz)**2)
    marks = (spot(.108,.148,.866,.049,.066,.089)*(x>0) +
             spot(.483,-.567,.362,.047,.027,.048) +
             spot(.69,-.553,.155,.071,.096,.099) +
             spot(.436,-.001,.594,.038,.059,.046))
    marks = np.clip(1.8*marks,0,1)
    for _ in range(9):
        p += .43*marks[:,None]*(m@p-p)
    # These are search regions on the recovered mesh, not new endpoints.
    # Derive a taper axis from each native terminal section, then contract
    # the tip radially, without moving the centreline of the parent lock.
    regions = [(.452,-.42,.503,.095),(.413,-.535,.497,.081),
               (.575,-.56,.243,.07),(.689,-.577,.121,.075),
               (.637,-.57,.296,.058),(.847,-.46,.28,.071),
               (.954,-.323,.245,.075),(.436,-.014,.594,.073),
               (.149,-.075,.690,.070),(.833,-.472,-.066,.069)]
    delta = np.zeros_like(p)
    for sign in [-1,1]:
        center = (.089,-.144,.663,.061) if sign<0 else (.129,-.144,.67,.061)
        for u,h,d,span in regions+[center]:
            near = np.array([sign*u,h,d])
            ring = np.linalg.norm(donor-near,axis=1)
            base = donor[(ring>span*.61)&(ring<span*.95)]
            if len(base)<4:
                continue
            direction = near-np.median(base,axis=0)
            direction /= np.linalg.norm(direction)
            if .14 < u < .16:
                # At the short secondary fringe the root lies above the tip.
                # Keep its two sides travelling down the forehead together.
                direction[1] = -1.
                direction[0] *= .52
                direction /= np.linalg.norm(direction)
            if u < .14:
                # Follow the bias of the X tips, which turn down on the
                # last section and back towards the bridge of the nose.
                direction[1] = min(direction[1], -.58)
                direction /= np.linalg.norm(direction)
            ids = np.flatnonzero(ring < .53*span)
            if not len(ids):
                continue
            index = ids[np.argmax(donor[ids]@direction)]
            relative = p-p[index]
            radius = np.linalg.norm(relative,axis=1)/span
            falloff = (1-smooth(radius,0,1))[:,None]
            lateral = relative-(relative@direction)[:,None]*direction
            extension = .276 if .14 < u < .16 else .178
            delta += falloff*(extension*span*direction-.61*lateral)
    # The wider cheek needs more clearance than the fused head. Recover
    # part of the native depth of the longer tip after fitting the lining.
    # Keep both tips ordered in profile as well as in the front view.
    inset = spot(.413,-.535,.492,.074,.062,.101)
    delta[:,2] -= .019*inset
    return p+delta


def lash_bridge(p, q):
    # The fused lash made a small V in the inner return. Use the intact
    # cross sections below and above it to carry the ridge past the eye.
    from scipy.interpolate import CubicHermiteSpline
    x, y, z = p.T
    m = neighbours(p, q)
    notch = np.exp(-((abs(x)-.651)/.064)**2-((y+.12)/.043)**2-((z-.38)/.064)**2)
    for _ in range(24):
        p += .51*notch[:, None]*(m@p-p)
    row = np.linspace(-.32, .085, 136)
    lo, hi = -.27, .056
    for sign in (-1, 1):
        tri = p[q]*[sign, 1., 1.]
        tri = tri[((tri[:, :, 0] > .476) & (tri[:, :, 2] > .225) & (tri[:, :, 2] < .57)).all(1)]
        u, v = tri.reshape(-1, 3), tri[:, [1, 2, 0]].reshape(-1, 3)
        rising = v[:, 1] > u[:, 1]
        u, v = u[rising], v[rising]
        limits = []
        for h in row:
            use = (u[:, 1] <= h) & (v[:, 1] > h)
            a, b = u[use], v[use]
            cut = a+(b-a)*((h-a[:, 1])/(b[:, 1]-a[:, 1]))[:, None]
            limits.append([cut[:, 0].min(), cut[:, 2].max()])
        limits = np.array(limits)
        # Estimate both 3D tangents over several sections to ignore scan
        # noise. The missing band gets a single tangent-continuous arc.
        anchors, tangents = [], []
        for h in [lo, hi]:
            band = abs(row-h) < .023
            slope, pos = np.polyfit(row[band]-h, limits[band], 1)
            anchors.append(pos)
            tangents.append(slope)
        arc = CubicHermiteSpline([lo, hi], anchors, tangents)
        offset = nd.gaussian_filter1d(arc(row)-limits, 1.4, axis=0)
        # Keep the strand slightly proud of the eyelash and the separate
        # lining. Displace both walls together, fading into the outer curl.
        offset[:, 1] += .026*np.sin(np.pi*np.clip((row-lo)/(hi-lo), 0, 1))**2
        band = smooth(y, lo-.012, lo+.056)*(1-smooth(y, hi-.052, hi+.018))
        band *= smooth(z, .244, .373)*(1-smooth(z, .531, .57))
        band *= smooth(sign*x, .48, .535)*(1-smooth(sign*x, .665, .811))
        x += sign*band*np.interp(y, row, offset[:, 0])
        z += band*np.interp(y, row, offset[:, 1])
    return p


def hair_tones(p, q, c):
    # Smooth normals over one brush width, then isolate the concave lines.
    m = neighbours(p,q)
    u,v,w = p[q].transpose(1,0,2)
    n = np.zeros_like(p)
    normal = np.cross(v-u,w-u)
    for side in q.T:
        np.add.at(n,side,normal)
    n = m@n+n
    n /= np.maximum(1.e-9,np.linalg.norm(n,axis=1))[:,None]
    s = p.copy()
    for _ in range(6):
        s = .12*s+.88*(m@s)
    crease = np.sum((s-p)*n,axis=1)
    channels = smooth(crease,.0002,.0055)
    x,y,z = p.T
    light = n@np.array([-.12,.72,.68])
    low = (1-smooth(light,-.61,.24))*(1-smooth(y,.64,.98))
    rim = smooth(-crease,.002,.014)
    depth = (1-smooth(z,-.09,.26))*smooth(abs(x),.57,.89)
    # Denoise the noisy dark bands from the donor UV seams without
    # blurring the larger pink and blue highlight groups.
    for _ in range(4):
        c = .46*c+.54*(m@c)
    c -= channels[:,None]*[26,24,24]+low[:,None]*[15,18,14]
    c -= depth[:,None]*[11,13,8]
    # Cool bounce light on the exposed blades and a warm low reflection.
    reflect = smooth(light,.23,.75)*(1-smooth(y,.58,.94))
    c += reflect[:,None]*[5,5,4]
    c += (reflect*smooth(-y,.15,.44))[:,None]*[7,2,3]
    c += (rim*smooth(light,.12,.75))[:,None]*[11,13,10]
    return c.clip(0,255)


def fit(archive, scene, destination):
    points, triangles, colors = read_fbx(archive)
    source = dict(p=points, c=colors)
    solid = recover(crossings(points, triangles, colors))
    p, q = clean(*extract(solid))
    avatar = json.loads(Path(scene).read_text())
    face = next(m for m in avatar['portrait'] if m['id'] == 'Face')
    skin = np.frombuffer(zlib.decompress(base64.b64decode(face['position'])), '<f4').reshape(-1, 3)
    p = polish(p, q)
    c = paint(p, q, source)
    delta, shift = front_fit(skin, source)
    detail_profile(skin, delta)
    shift -= .019
    # Keep the registered clearance envelope for the returned tips. Local
    # fairing of the cheek must not pull the locks inward with the skin.
    envelope = [skin+delta]
    delta = smooth_cheeks(skin, delta, source)
    for m in avatar['portrait']:
        if m['id'].startswith(('Brows.', 'Lashes.')):
            def decode(s, d): return np.frombuffer(zlib.decompress(base64.b64decode(s)), d).reshape(-1, 3)
            base = decode(m['position'], '<f4')
            envelope.append(base)
            for k, s in m['shapes'].items():
                envelope.append(base+decode(s, '<i2')/m.get('scales', {}).get(k, 8192))
    new = shell(conform(p), np.concatenate(envelope))
    new = finish_flow(new, q, p)
    new = lash_bridge(new, q)
    c = hair_tones(new, q, c)
    c, pen = layer_temples(new, c)
    print('median paint', np.median(c, axis=0), 'vertex bounds', new.min(0), new.max(0))
    np.savez(destination, p=new, q=q, c=c, pen=pen, skin=skin, delta=delta, shift=shift)


if __name__ == '__main__':
    fit(*sys.argv[1:])
