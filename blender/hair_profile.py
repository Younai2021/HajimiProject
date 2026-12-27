"""Fit the saved hair to the side reference without changing the face or rig.

For a previously authored scene, run Blender on the source .blend with
-P blender/hair_profile.py -- <new.blend>. A fresh build runs this fit once.
"""
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils.bvhtree import BVHTree

sys.path.insert(0, str(Path(__file__).resolve().parent))
from model_data import CI, Source, attr_values, linked_parts, matrix, set_points, transform


def smooth(x, low, high):
    t = np.clip((x - low) / (high - low), 0, 1)
    return t*t*(3-2*t)


def rear(points):
    """Use a common radial fit for the crown, its lining and the outer ribbons."""
    x, y, z = points.T
    w = (1-smooth(abs(x), .69, 1.06)) * (1-smooth(z, -.11, .38)) * smooth(y, -.46, .10)
    h = y-.17
    r = np.sqrt(x*x + h*h + z*z)
    corner = w*smooth(y, .25, .72)*np.maximum(0, r-1.054)*.80/np.maximum(r, .01)
    lift = .062*w*smooth(y, .72, 1.12)*(1-smooth(-z, .33, .85))
    nape = .071*w*smooth(-z, .50, .89)*(1-smooth(y, .31, .87))
    # Preserve the hollow behind the inner point of the rear star.
    nape *= 1-smooth(abs(x), .22, .415)
    return np.column_stack((-x*corner, lift-h*corner, -nape-z*corner))


def fringe(points, forehead):
    """Roll the parting forwards. Narrow the tips before they reach the eyes."""
    x, y, z = points.T
    side = abs(x)
    w = smooth(y, -.29, -.13)*smooth(z, .34, .69)*(1-smooth(side, .27, .60))
    tip = (1-smooth(side, .14, .33))*(1-smooth(y, .16, .53))
    # Blend the lift down the whole arc. An abrupt change halfway down
    # turns the specular ribbon into a horizontal bar when the head dips.
    lift = .061 + .047*smooth(y, -.055, .19)*(1-smooth(y, .21, .61)) - .01*smooth(y, .68, 1.12)
    sweep = (.043 + .033*smooth(y, .02, .61))*(1-smooth(y, .58, 1.21))
    # Leave air at the narrow end without carrying the broad brow locks
    # across the far pupil in a three-quarter view.
    sweep += .034*(1-smooth(y, -.11, .105))*(1-smooth(side, .09, .24))
    result = points + np.column_stack((-.235*x*w*tip, w*lift, w*sweep))
    # Reduce the depth of the fold just above the point. At 39–40 degrees
    # of yaw this is the part that crosses the far pupil in a downward view.
    u, v, depth = result.T
    fold = np.exp(-((v-.051)/.094)**2) * (1-smooth(abs(u), .085, .21))
    depth -= .032*fold*smooth(depth, .56, .70)*(1-smooth(v, .26, .36))
    # Include the inner violet fold, which used to end inside the forehead.
    # Retain a little depth between its layers even at the closest point.
    for i in np.flatnonzero((side < .57) & (z > .34) & (y > -.19)):
        u, v, depth = result[i]
        hit = forehead.ray_cast((u, v, 2), (0, 0, -1), 2)[0]
        if hit:
            pad = .013 + .022*smooth(v, .43, .62)
            result[i, 2] += .98*max(0, hit.z+pad-depth)
    return result-points


def fit(source, objects, rig):
    names = ('Hair', 'Crown', 'Fringe')
    if any(objects[k].get('Hajimi hair profile') for k in names):
        raise ValueError('This scene already has the side profile correction')
    pose = rig.data.pose_position
    rig.data.pose_position = 'REST'
    bpy.context.view_layer.update()
    try:
        face = objects['Face']
        base = attr_values(face.data.shape_keys.reference_key.data, 3, 'co')
        skin = transform(base, CI @ face.matrix_world)
        face.data.calc_loop_triangles()
        forehead = BVHTree.FromPolygons(skin.tolist(), [t.vertices[:] for t in face.data.loop_triangles],
                                        all_triangles=True)
        for name in names:
            obj = objects[name]
            mesh = obj.data
            local = matrix(source.parts[name]['rest']).inverted() @ CI @ obj.matrix_world
            keys = mesh.shape_keys
            base = attr_values(keys.reference_key.data if keys else mesh.vertices, 3, 'co')
            points = transform(base, local)
            delta = fringe(points, forehead) if name == 'Fringe' else rear(points)
            # Apply the same displacement to every corrective key. Preserve
            # relative offsets, skin weights, corner colours, UVs and topology.
            change = transform(delta, local.inverted(), True)
            if keys:
                for key in keys.key_blocks:
                    set_points(key.data, attr_values(key.data, 3, 'co') + change)
            set_points(mesh.vertices, base + change)
            mesh.update()
            obj['Hajimi hair profile'] = 'page 4'
    finally:
        rig.data.pose_position = pose
        bpy.context.view_layer.update()


if __name__ == '__main__':
    dest = Path(sys.argv[sys.argv.index('--')+1]).resolve()
    if dest.exists():
        raise FileExistsError(dest)
    armature = next(o for o in bpy.context.scene.objects if o.type == 'ARMATURE' and 'head' in o.data.bones)
    fit(Source(dest.parent), linked_parts(), armature)
    bpy.ops.wm.save_as_mainfile(filepath=str(dest), compress=True)
