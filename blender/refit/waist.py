"""Re-cut the satin under the belt, then fit articulated hardware in PC space."""
import numpy as np
from ornament import piping, star
from skirt_finish import mix, pipe, smooth


def unit(v):
    return v/np.linalg.norm(v)


def height(x, d):
    wave = np.sin(9*x+.81*d)+.28*np.sin(15*x+2.8*d)
    return 1.079+.286*(d-3.6)-.104*x*x+.041*wave*smooth(d, 3.94, 4.78)


def seat(p, t, labels):
    # Remove both sides of welded edges. Keeping the bridging triangles
    # leaves fans of little spikes under the replacement mounts.
    x, y, z = p.T
    d = -y
    loose = np.isin(labels, [22, 24, 40, 43, 46, 47, 48, 50, 54, 59, 63, 64])
    loose |= (labels == 6) & (z > .58) & (d < 3.43) & (abs(x) < .9)
    back = np.isin(labels, [29, 55]) & (d > 5.546)
    z[back] = np.maximum(z[back], -1.626+.35*(abs(x[back])-1.414))
    cover = (z > .6) & (d < 5.06)
    edge = np.abs(x+.048)
    inset = 1-smooth(edge, .68, .79)
    z[cover] -= (inset*np.maximum(0, z-height(x, d)+.055))[cover]
    return t[~loose[t].any(axis=1)]


def surface(p, c, thickness):
    # Share the boundary vertices of the rolled edge with the front.
    idx = np.arange(p.shape[0]*p.shape[1]).reshape(p.shape[:2])
    i, j = idx[:-1, :-1], idx[1:, :-1]
    t = np.stack((i, j, i+1, i+1, j, j+1), axis=2).reshape(-1, 3)
    edge = np.r_[idx[0, :-1], idx[:-1, -1], idx[-1, :0:-1], idx[:0:-1, 0]]
    v, rgb = p.reshape(-1, 3), c.reshape(-1, 3)
    a, b = edge, len(v)+np.arange(len(edge))
    u, w = np.roll(a, -1), np.roll(b, -1)
    return (np.vstack([v, v[edge]-[0, 0, thickness]]),
            np.vstack([t, np.stack((a, u, b, u, w, b), axis=1).reshape(-1, 3)]),
            np.vstack([rgb, rgb[edge]*.67]))


def apron():
    # The panel and all three rows of piping use the same analytic folds.
    u, v = np.meshgrid(np.linspace(-1, 1, 85), np.linspace(0, 1, 55))
    x = .705*u-.048+.045*(1-v)**4
    def hem(x):
        return 5.047-np.where(x < 0, -.312*x, .426*x)
    top = 3.614-.49*abs(x)+.085*smooth(abs(x), .632, .7)
    d = top+(hem(x)-top)*v
    p = np.stack((x, -d, height(x, d)), axis=-1)
    wave = np.sin(9*x+.81*d)+.28*np.sin(15*x+2.8*d)
    c = mix([55, 40, 92], [90, 64, 151], .15+.5*smooth(d, 3.67, 4.91)+.13*wave)
    yield surface(p, c, .044)
    yield pipe(p[0, 6:-4]+[0, 0, .003], .012, (247, 196, 125), 8)
    for inset, width, tone in [(.065, .013, (250, 208, 150)),
                                (.108, .006, (216, 185, 218))]:
        a, b = x[0, 0]+inset, x[0, -1]-inset
        s = np.r_[np.full(59, a), np.linspace(a, b, 85), np.full(59, b)]
        y = hem(s)-inset
        y[:59] = np.linspace(3.428, y[59], 60)[:-1]
        y[-59:] = np.linspace(y[-60], 3.512, 60)[1:]
        yield pipe(np.stack((s, -y, height(s, y)+.005), axis=1), width, tone, 8)
    # Side tabs run under the hem of the bodice and into the apron.
    u, v = np.meshgrid(np.linspace(0, 1, 17), np.linspace(0, 1, 29))
    x = .348+.306*v+.198*v*(1-v)+u*(.247+.133*v)
    d = 2.854+.62*v+.07*u
    z = .851+.209*v-.151*u-.093*u*v+.025*np.sin(u*np.pi)
    z -= (.094+.29*u**1.5)*(1-smooth(d, 2.966, 3.136))
    z += .032*smooth(v, .44, .84)-.047*smooth(v, .74, 1)
    c = mix([60, 43, 104], [105, 73, 151], .21+.36*np.sin(np.pi*u)+.17*v)
    for sign in [-1, 1]:
        p = np.stack((sign*x, -d, z), axis=-1)
        yield surface(p[:, ::sign], c[:, ::sign], .058)
        seam = p[3:, 0]+[0, 0, .003]
        # End the welt inside the setting on either slope of the V.
        if sign == 1:
            seam[-5:] += np.linspace(0, 1, 5)[:, None]*[-.017, -.015, -.012]
        yield pipe(seam, .010, (249, 204, 142), 8)

    # The pale foundation runs under the apron edges and meets the
    # original flounce. Turn the free end back beneath the first pleat.
    u, v = np.meshgrid(np.linspace(0, 1, 27), np.linspace(0, 1, 34))
    for sign in (-1, 1):
        if sign == 1:
            x = .577+u*(.475+.306*v)
            d = 3.42+.09*u+1.291*v
            z = .999+.292*(d-3.48)-.42*(x-.73)
            z += .025*np.sin(u*9.42+.54)*smooth(v, 0, .84)-.215*smooth(u, .53, 1)
            z = np.minimum(z, height(x, d)-.06+.17*smooth(x, .696, .868))
            z -= .058*(1-smooth(d, 3.45, 3.62))
        else:
            x = .658+u*(.152+.325*v)
            d = 3.458+1.303*v
            z = .961+.259*(d-3.458)-.244*(x-.75)
            z = np.minimum(z, height(x, d)-.044)-.072*smooth(u, .64, .94)
        z -= .19*smooth(v, .76, 1)
        pale = mix([181, 166, 213], [249, 239, 252], .56+.19*np.sin(9.42*u+.47)-.15*v)
        yield surface(np.stack((sign*x, -d, z), axis=-1)[:, ::sign], pale[:, ::sign], .042)

    # Bind a narrow turned seam over the old diagonal weld. The same
    # guide carries its welt, including the dip at the end of the pleat.
    u, v = np.meshgrid(np.linspace(0, 1, 14), np.linspace(0, 1, 76))
    d = 3.482+1.74*v
    x = -.748-.244*(d-3.482)-.019*smooth(d, 4.42, 5.14)-.207*u
    z = np.interp(d, [3.482, 3.85, 4.08, 4.34, 4.71, 5.2], [.982, 1.065, 1.115, 1.151, 1.185, 1.203])
    z -= .068*(1-smooth(v, 0, .091))+.02*u+.14*u**2+.058*smooth(d, 5.04, 5.22)
    p = np.stack((x, -d, z), axis=-1)
    c = mix([70, 48, 112], [119, 78, 167], .142+.44*v+.11*np.sin(np.pi*u))
    yield surface(p[:, ::-1], c[:, ::-1], .068)
    yield pipe(p[1:-5, 1]+[0, 0, .011], .012, (246, 199, 139), 8)


    # Back the two cutouts left by the diagonal star mounts. Follow the
    # undamaged area of the train across each side of the missing satin.
    u, v = np.meshgrid(np.linspace(-1, 1, 29), np.linspace(0, 1, 65))
    d = 4.025+1.355*v+.075*u*u*(1-2*v)
    x = 1.26+.33*(d-4)+.261*u-.141*np.maximum(0, u)
    x += .071*np.minimum(0, u)*smooth(v, .58, .8)
    row = [3.887, 4., 4.15, 4.3, 4.5, 4.7, 4.88, 5.05, 5.22, 5.38, 5.587]
    centre = np.interp(d, row, [.695, .778, .807, .837, .846, .897, .911, .919, .939, .941, .973])
    z = centre-(.293-.129*v)*u-.086*u*u+.068*np.maximum(-u, 0)
    z -= (.19-.044*v)*np.maximum(0, u)**1.5
    z -= .086*smooth(abs(u), .73, 1)+.043*(1-smooth(v, 0, .085))
    z += .046*np.maximum(-u, 0)*smooth(v, .58, .8)
    z -= .073*smooth(v, .925, 1)
    c = mix([64, 46, 110], [144, 93, 190], .27+.44*v+.18*np.cos(6.7*x-1.82*d-z))
    p = np.stack((-x, -d, z), axis=-1)
    yield surface(p[:, ::-1], c[:, ::-1], .046)


def setting(origin, right, up, rx, ry, depth, tone):
    # A flared brass ferrule and the stone share a single rigid transform.
    p, t, c = star(origin, right, up, rx, ry, depth, tone)
    x = unit(np.array(right))
    n = unit(np.cross(x, up))
    a = np.arange(20)*2*np.pi/20
    spoke = np.cos(a)[:, None]*x+np.sin(a)[:, None]*np.cross(n, x)
    profile = [(.25, -2.65), (.25, -.94), (.36, -.86), (.36, -.63), (.32, -.49)]
    shoulders = [origin+n*h*depth+spoke*r*min(rx, ry) for r, h in profile]
    ids = np.arange(len(profile)*len(a)).reshape(-1, len(a))+len(p)
    i, j = ids[:-1], np.roll(ids[:-1], -1, axis=1)
    triangles = np.stack([i, j, i+len(a), i+len(a), j, j+len(a)], -1)
    colors = np.repeat([[125, 76, 69], [169, 87, 45], [250, 187, 82],
                        [255, 213, 133], [231, 152, 62]], len(a), axis=0)
    return np.vstack([p, *shoulders]), np.vstack([t, triangles.reshape(-1, 3)]), np.vstack([c, colors])


# Cubic rails in the order of the clasp seats. Keep consecutive sections
# tangent at the low point of the main swag.
RAILS = [
    [(-.636,-3.484,1.072), (-.45,-3.818,1.19), (-.235,-4.103,1.284),
     (.047,-4.103,1.284), (.316,-4.103,1.284), (.601,-3.801,1.184), (.643,-3.546,1.060)],
    [(-.632,-3.465,1.065), (-.446,-3.571,1.118), (-.206,-3.69,1.162), (0,-3.72,1.17)],
    [(-.695,-3.489,1.063), (-.895,-3.83,1.142), (-1.103,-4.136,1.089), (-1.378,-4.329,1.004)],
    [(-1.378,-4.329,1.004), (-1.517,-4.538,1.01), (-1.568,-4.824,1.04), (-1.594,-5.018,1.019)],
    *[[(s*1.36,-4.293,-1.13), (s*1.467,-4.44,-1.266), (s*1.55,-4.692,-1.358),
       (s*1.568,-4.872,-1.361)] for s in (-1, 1)]
]


def rail(points):
    u = np.linspace(0, 1, 129)
    basis = np.stack([(1-u)**3, 3*(1-u)**2*u, 3*(1-u)*u*u, u**3], axis=1)
    path = np.vstack([basis[:128] @ points[i:i+4] for i in range(0, len(points)-1, 3)]+[points[-1]])
    s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))]
    count = round(s[-1]/.082)
    def at(distance):
        return np.array([np.interp(distance, s, col) for col in path.T])
    return count, s[-1]/count, at


def links():
    # Alternate the oval planes by 90 degrees. The major and minor extrema
    # are also used by skirtInlays.ts as the link's local coordinate frame.
    a = np.arange(20)[:, None]*2*np.pi/20
    for points in RAILS:
        count, pitch, at = rail(points)
        for i in range(count):
            s = (i+.5)*pitch
            axis = unit(at(s+.5*pitch)-at(s-.5*pitch))
            side = unit(np.cross([0, 0, 1], axis))
            vertical = unit(side+(-1)**i*np.cross(axis, side))
            line = at(s)+pitch*(.715*np.cos(a)*axis+.38*np.sin(a)*vertical)
            yield piping(line, .120*pitch, (255, 205, 116), 8)
