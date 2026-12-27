"""Correct the flexed v0.10 profile without changing the armature or the action.

Load the copy saved by mannequin_fit.py in Blender, then run this file with
-- <new.blend>. Work in character space (Y up, +Z forward, 14 cm per unit).
"""
import sys
from pathlib import Path
import bpy
import numpy as np

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
from mannequin_fit import profile, smooth
from model_data import C, CI, attr_values, linked_parts, set_points, transform


def bell(x, width):
    return np.exp(-(x / width)**2)


def waist(body, p, natural):
    # The fitted waistband had a rapid weight change just below the navel.
    # Follow the continuous abdomen surface across the V-shaped belt seam.
    groups = [body.vertex_groups[name] for name in ('hips', 'spine')]
    indices = {g.index for g in groups}
    share = np.array([sum(g.weight for g in v.groups if g.group in indices)
                      for v in body.data.vertices])
    d = -p[:, 1]
    ids = np.flatnonzero((d > 2.25) & (d < 3.48) & (share > .99999))
    level = -.92 * natural[ids, 1] + .08 * d[ids]
    w = smooth(level, 2.31, 3.26)
    # Retain the upper waist attachment during a deep bow. Only the two
    # front belt tabs need it. The obliques and navel must flex freely.
    old = np.array([sum(g.weight for g in body.data.vertices[int(i)].groups
                        if g.group == groups[0].index) for i in ids])
    tabs = smooth(p[ids, 2], .03, .155) * smooth(abs(p[ids, 0]), .175, .36)
    w += (old-w)*smooth(1.484 - .14*d[ids], 1.070, 1.120)*tabs
    for group, amount in zip(groups, (w, 1-w)):
        group.remove(ids.tolist())
        for i, a in zip(ids, amount):
            if a > 0:
                group.add([int(i)], float(a), 'REPLACE')


def knee(p, sign, weight, original):
    x = sign * p[:, 0]
    d, z = -p[:, 1] - 7.12, p[:, 2] - .161
    # Resting front/back radii relative to the pivot, sampled along the
    # fitted thigh and shin. Let the patella roll over a rounded surface,
    # preserving a tighter crease behind it and a rigid lower sock rim.
    back, front = profile(d, [
        (-.9, .425, .28), (-.6, .37, .28), (-.38, .326, .328),
        (-.19, .278, .37), (-.07, .244, .343), (.01, .245, .316),
        (.125, .302, .252), (.25, .361, .216), (.45, .433, .17), (.74, .49, .15)])
    t = smooth(z, -.16, .16)
    blend = smooth(d, -.96, -.40) * (1-smooth(d, .065, .51))
    radius = .314 + .036 * (d + .06)**2
    curved = z + blend * z * ((radius/back - 1)*(1-t) + (radius/front - 1)*t)

    # In the frame halfway through an 84 degree bend, the two weighted
    # rotations have the 2x2 matrix [[c, h], [-h, c]]. Solve the inverse
    # for each vertex so linear skinning reaches the desired (u, v) arc.
    c, s = np.cos(np.radians(42)), np.sin(np.radians(42))
    h = s * (2*weight - 1)
    u = c*d + s*curved*np.tanh(d / (.49 - .18*t))
    width = .077 + .189*t
    bevel = np.where(abs(u) < width, (u*u + width*width)/(2*width), abs(u))
    v = (curved - s*bevel)/c
    dy = d - (c*u - h*v)/(c*c + h*h)
    dz = (h*u + c*v)/(c*c + h*h) - z
    dx = sign * .019 * np.tanh((x - .47)/.12) * bell(d, .34)
    mask = smooth(d, -.87, -.483) * (1-smooth(d, .14, .525))
    mask *= smooth(x, .015, .18) * (1-smooth(x, .96, 1.20))
    bend = mask[:, None] * np.column_stack((dx, dy, dz))

    # At acrobatic flexion the calf approaches the hamstrings. Return to
    # the compressed fold behind the knee and ease the two muscle bellies
    # away from each other. This offset is added to the ordinary bend.
    deep = (original - bend) * (1-smooth(p[:, 2], .08, .32))[:, None]
    push = smooth(x, .015, .18) * (1-smooth(p[:, 2], -.21, .37))
    push *= smooth(abs(d), .09, .53) * (1-smooth(abs(d), .72, 1.43))
    deep[:, 1] -= .087 * push * np.tanh(d/.28)
    deep[:, 2] += .203 * push
    return bend, deep


def hip(p, sign, rise):
    x, y, z = p.T
    a, d = abs(x), -y
    # Share the correction across the midline using the same split as
    # the leg weights. Follow the oblique crease of body_hips._bind.
    amount = smooth(sign*x, -.18, .18)
    c = d + .27*z - 4.19
    fold = amount * (1-smooth(a, .722, .97)) * smooth(z, .04, .36)
    fold *= smooth(d, 2.21, 2.6) * (1-smooth(d, 5.89, 6.18))
    rise[:, 1] -= .115 * fold * np.tanh(c/.226) * bell(c, .66)
    rise[:, 2] -= fold * (.098*bell(c, .63) + .11*bell(c, .766)*bell(x, .14))
    # Give the outer crease about a millimetre of extra travel as the
    # seated character shifts weight between the two hips.
    outer = amount * bell(a - .766, .097) * bell(z - .161, .11) * bell(c, .27)
    rise[:, 1] -= .012 * outer * np.tanh(c/.12)
    seat = amount * (1-smooth(z, -.308, -.110)) * (1-smooth(a, .98, 1.16))
    seat *= smooth(d, 3.15, 3.54) * (1-smooth(d, 5.67, 6.04))
    rise[:, 1] += .16 * seat * bell(d - 4.26, .397) * bell(a - .485, .396)
    rise[:, 2] += .026 * seat * bell(d - 4.76, .444) * bell(a - .463, .294)

    deep = np.zeros_like(p)
    area = amount * (1-smooth(a, .90, 1.085)) * smooth(z, -.135, .395)
    area *= (.15 + .85*smooth(a, .02, .204)) * smooth(d, 3.05, 3.54) * (1-smooth(d, 5.08, 5.91))
    deep[:, 2] -= .184 * area * bell(c, .824)
    deep[:, 1] -= .061 * area * np.tanh(c/.294) * bell(c, .77)
    return rise, deep


def driven_key(body, name, bone, lo, hi, sign):
    key = body.shape_key_add(name=name, from_mix=False)
    drv = key.driver_add('value').driver
    var = drv.variables.new()
    var.name = 'bend'
    var.type = 'TRANSFORMS'
    target = var.targets[0]
    target.id = body.parent
    target.bone_target = bone
    target.transform_type = 'ROT_X'
    target.transform_space = 'LOCAL_SPACE'
    target.rotation_mode = 'SWING_TWIST_X'
    drv.expression = f'smoothstep({np.radians(lo):.8f},{np.radians(hi):.8f},{sign}*bend)'
    return key


def apply():
    body = linked_parts()['Body']
    keys = body.data.shape_keys.key_blocks
    if not body.get('Hajimi mannequin fit') or 'KneeFold.L' in keys:
        raise ValueError('Requires the v0.10 mannequin fit before joint correction')
    basis = attr_values(keys[0].data, 3, 'co')
    p = transform(basis, CI)
    natural = transform(attr_values(keys['自然体'].data, 3, 'co'), CI)
    waist(body, p, natural)

    def original(key):
        return transform(attr_values(key.data, 3, 'co') - basis, CI, True)

    for side, sign in (('L', 1), ('R', -1)):
        shin = 'shin.' + side
        idx = body.vertex_groups[shin].index
        weights = np.array([sum(g.weight for g in v.groups if g.group == idx)
                            for v in body.data.vertices])
        flex, lift = keys['KneeFlex.' + side], keys['HipFlex.' + side]
        bend, fold = knee(p, sign, weights, original(flex))
        raise_leg, tuck = hip(p, sign, original(lift))
        knee_key = driven_key(body, 'KneeFold.' + side, shin, 78, 113, 1)
        hip_key = driven_key(body, 'HipFold.' + side, 'thigh.' + side, 82, 115, -1)
        for key, delta in ((flex, bend), (lift, raise_leg), (knee_key, fold), (hip_key, tuck)):
            if not np.isfinite(delta).all():
                raise ValueError('Invalid joint offsets in ' + key.name)
            set_points(key.data, basis + transform(delta, C, True))
    body.data.update()
    bpy.context.view_layer.update()


if __name__ == '__main__':
    dest = Path(sys.argv[sys.argv.index('--') + 1]).resolve()
    if dest.exists() or dest == Path(bpy.data.filepath).resolve():
        raise FileExistsError(dest)
    apply()
    bpy.ops.wm.save_as_mainfile(filepath=str(dest), compress=True)
