"""Fair the cheek planes of a registered Hajimi portrait in head space."""

import numpy as np
from scipy.interpolate import CubicSpline
from scipy.ndimage import gaussian_filter, map_coordinates
from scipy.spatial import cKDTree


def _ramp(value, start, end):
    u = np.clip((value-start)/(end-start), 0., 1.)
    return u**3*(10.+u*(-15.+6.*u))


def _sample_plane(grid, depth, uv, shape, falloff=.031, radius=.004, spacing=.014):
    dist, ids = cKDTree(grid).query(uv, k=5)
    values = depth[ids]
    # Suppress returns inside the mouth and samples across the socket.
    front = values.max(axis=1, keepdims=True)
    weight = np.exp(-((values-front)/falloff)**2)/(dist**2+radius**2)
    plane = (weight*values).sum(1)/weight.sum(1)
    confidence = np.exp(-(dist[:, 0]/spacing)**2)
    return plane.reshape(shape), confidence.reshape(shape)


def _smooth_jaw(skin, out):
    """Follow the turn under the jaw in a second, downward-tilted plane."""
    p = skin + out
    x, h, z = abs(p[:, 0]), -p[:, 1], p[:, 2]
    f = np.sqrt(.5)
    # At the cheek-to-chin transition the first plane becomes edge-on.
    # Tilt 45 degrees so the support line stays inside the sampled patch.
    u, v, w = (x-z)*f, h*f-(x+z)*.5, h*f+(x+z)*.5
    step = .005
    grid = np.mgrid[-.62:.32:step, -.33:.44:step]
    uv = grid.reshape(2, -1).T
    for side in (-1, 1):
        sel = (side*p[:, 0] >= 0) & (w > .69) & (z > .1) & (h > .31)
        points = np.column_stack((u[sel], v[sel]))
        plane, cf = _sample_plane(points, w[sel], uv, grid.shape[1:], .025, .003, .015)
        guide = gaussian_filter(plane*cf, 9)/np.maximum(gaussian_filter(cf, 9), .001)
        valid = sel & (h > .54) & (h < .837) & (x > .01) & (x < .52) & (z > .23)
        height, reach, front = h[valid], x[valid], z[valid]
        mask = _ramp(height, .54, .656)*(1-_ramp(height, .785, .837))
        mask *= _ramp(front, .23, .365)*(1-_ramp(front, .535, .58))
        mask *= _ramp(reach, .01, .075)*(1-_ramp(reach, .38, .52))
        mask *= _ramp(w[valid], .793, .831)
        mask *= 1-(1-_ramp(reach, .15, .22))*(1-_ramp(height, .64, .72))

        coords = np.vstack((u[valid]+.62, v[valid]+.33))/step
        # Compensate for the greater shrinkage of the narrower lower jaw.
        restore = .0033+.0035*_ramp(height, .595, .767)
        relief = mask*(map_coordinates(guide, coords)-w[valid]+restore)
        out[valid, 0] += relief*side*.5
        out[valid, 1] -= relief*f
        out[valid, 2] += relief*.5
    return out


def _chin_depth(skin, out):
    """Fair the turn under the chin without moving its frontal projection."""
    p = skin+out
    x, h, z = abs(p[:, 0]), -p[:, 1], p[:, 2]
    # Depth offsets along the lower rim, calibrated on vertical sections
    # of the fitted face and the FBX. A modest central setback and fuller
    # shoulders keep the support curve continuous as the head pitches.
    stations = [0, .02, .04, .06, .08, .10, .12, .14, .16, .18, .20, .24, .28, .32, .36]
    depth = [-15, -11, -5, 4, 13, 23, 30, 32, 32, 30, 26, 16, 5, 0, 0]
    curve = CubicSpline(stations, np.array(depth)*.001, bc_type='clamped')
    # Taper to zero above the lower jaw, behind it and toward the lip.
    # Keep the small return on the underside separate from the side profile.
    def ease(v, lo, hi):
        t = np.clip((v-lo)/(hi-lo), 0., 1.)
        return t*t*(3.-2.*t)

    band = ease(h+.404*x, .725, .824)*ease(h, .648, .732)*ease(z, .209, .363)
    band *= 1.-.46*ease(z+.37*x, .486, .57)*ease(x, .02, .09)
    turn = .006*np.exp(-((x-.124)/.034)**2-((z-.39)/.041)**2)
    out[:, 2] += band*(curve(np.minimum(x, stations[-1]))+turn)
    return out


def smooth_cheeks(skin, delta, source):
    """Return rest offsets with local relief smoothed normal to each cheek.

    In a front projection the jaw turns away sharply at the edge of the face.
    Use a 45-degree plane on each side so the visible cheek is single-valued
    from the nose wing to the lower jaw. Retain the target's separate left
    and right surfaces, with the donor as a shared, soft shape constraint.
    """
    p = skin + delta
    x, h, z = abs(p[:, 0]), -p[:, 1], p[:, 2]
    f = np.sqrt(.5)
    lateral, depth = (x-z)*f, (x+z)*f
    step = .005
    u, v = np.mgrid[-.58:.42:step, .18:.86:step]
    uv = np.column_stack([u.ravel(), v.ravel()])

    def profile(a, b, c):
        valid = (c > .105) & (a < .73) & (b > .16) & (b < .9) & (a+c > .669)
        grid = np.column_stack([f*(a[valid]-c[valid]), b[valid]])
        return _sample_plane(grid, f*(a[valid]+c[valid]), uv, u.shape)

    native = source['p']
    r, g, b = source['c'].T
    use = (r > 1.025*g) & (r > 1.07*b) & (g > 98)
    use &= (native[:, 2] > .14) & (native[:, 1] < -.23)
    a, j, c = native[use].T
    donor, confidence = profile(abs(a), -j, c)
    guide_weight = .8*confidence*_ramp(v, .345, .46)*(1-_ramp(v, .59, .74))
    guide_weight *= 1-_ramp(u, -.125, .025)
    out = delta.copy()
    for side in (-1, 1):
        sel = p[:, 0]*side > 0
        plane, w = profile(x[sel], h[sel], z[sel])
        plane += guide_weight*np.clip(donor-plane, -.029, .029)
        # Normalized convolution bridges uneven vertex density, without
        # treating missing values at the jaw and lower lids as zero depth.
        guide = gaussian_filter(plane*w, 8)/np.maximum(gaussian_filter(w, 8), .001)
        valid = sel & (h > .282) & (h < .775) & (z > .165) & (x > .058) & (x < .61)
        coords = np.vstack([(lateral[valid]+.58)/step, (h[valid]-.18)/step])
        err = map_coordinates(guide, coords)-depth[valid]

        # Pin both 96-point socket rims, the lip seam and the chin. The
        # quintic tapers are flat through the second derivative at each end.
        height, reach, angle = h[valid], x[valid], lateral[valid]
        medial = 1-_ramp(reach, .085, .192)
        mask = _ramp(height, .363-.075*medial, .453-.06*medial)
        mask *= (1-_ramp(height, .657, .775))*(1-_ramp(angle, .055, .19))
        mask *= _ramp(reach, .058, .143)*_ramp(depth[valid], .458, .515)
        mouth = (1-_ramp(reach, .135, .208))*(1-_ramp(abs(height-.585), .041, .116))
        mask *= 1-mouth
        relief = .94*mask*.023*np.tanh(err/.023)
        out[valid, 0] += f*relief*side
        out[valid, 2] += f*relief
    return _chin_depth(skin, _smooth_jaw(skin, out))
