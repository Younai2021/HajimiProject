"""Uncompressed waist and hip skinning shared by the two mannequin exports.

Work in character coordinates. The original Body and its animation remain
editable in the master. Only the independent mannequin uses these weights.
"""
import numpy as np
from mannequin_fit import smooth
from model_data import attr_values, transform, CI

JOINTS = ('spine', 'hips', 'thigh.R', 'thigh.L')


def released(body):
    keys = body.data.shape_keys
    p = transform(attr_values(keys.reference_key.data, 3, 'co'), CI)
    shape = transform(attr_values(keys.key_blocks['自然体'].data, 3, 'co'), CI)
    x, y, z = p.T
    a, d = abs(x), -y
    # Discard the steep waist seam. The hip rotates across the oblique
    # crease, with a longer transition where the legs meet at the midline.
    level = -.92 * shape[:, 1] + .08 * d
    pelvis = smooth(level, 2.11, 3.47)
    inside = 1 - smooth(a, .16, .53)
    c = d + .27*z - 4.19 + .205*inside
    radius = .705 + .15*inside
    thigh = smooth(c, -radius, radius)
    # Share the centre of the pelvis only. Below the crease the thighs
    # separate again, each following its own leg.
    width = .18 + .21*(1-smooth(d, 4.44, 4.95)) - .16*smooth(d, 4.95, 5.29)
    left = smooth(x, -width, width)
    weights = np.column_stack([1-pelvis, pelvis*(1-thigh),
                               pelvis*thigh*(1-left), pelvis*thigh*left])
    candidates = np.flatnonzero((d > 1.98) & (d < 5.41) & (a < 1.3))
    allowed = {body.vertex_groups[k].index for k in JOINTS}
    deform = {g.index for g in body.vertex_groups if g.name in body.parent.data.bones}
    other = deform - allowed
    vertices = body.data.vertices
    ids = np.array([i for i in candidates if not any(
        w.group in other and w.weight > 0 for w in vertices[int(i)].groups)])
    return ids, weights[ids].astype('<f4')


def bake(body):
    ids, weights = released(body)
    for name, values in zip(JOINTS, weights.T):
        group = body.vertex_groups[name]
        group.remove(ids.tolist())
        for i in np.flatnonzero(values > 0):
            group.add([int(ids[i])], float(values[i]), 'REPLACE')
    body.data.update()
