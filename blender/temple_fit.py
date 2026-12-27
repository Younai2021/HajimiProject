"""Fit the brow and temple ribbons after the page 4 head profile pass.

To migrate an existing page 4 master, run Blender on the source file with
-P blender/temple_fit.py -- <new.blend>. Fresh scenes call fit once at creation.
"""
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils.bvhtree import BVHTree

sys.path.insert(0, str(Path(__file__).resolve().parent))
from hair_profile import smooth
from model_data import CI, Source, attr_values, linked_parts, matrix, set_points, transform


def ribbons(mesh):
    # Work on each connected blade. UV seams, ink lines and both faces of
    # a blade must follow the same curve, including the narrow violet lining.
    adj = [[] for _ in mesh.vertices]
    for a, b in mesh.edge_keys:
        adj[a].append(b)
        adj[b].append(a)
    seen = set()
    for i in range(len(adj)):
        if i in seen:
            continue
        group = [i]
        seen.add(i)
        for v in group:
            for other in adj[v]:
                if other not in seen:
                    group.append(other)
                    seen.add(other)
        yield group


def bend(p):
    # Identify the authored families by the lowest point of each blade.
    # This survives renumbering and the separate painted corners on export.
    x, y, z = p.T
    a = abs(x)
    u, v, depth = p[y.argmin()]
    out = p.copy()
    side = np.sign(u)
    end = abs(u)
    if end < .17 and v < .31:
        # Central blades and the two crossing accents.
        curl = 1-smooth(y, .06, .39)
        roll = smooth(y, .21, .52)*(1-smooth(y, .52, 1.06))
        out[:, 0] *= 1-.229*curl-.30*(1-smooth(y, -.036, .081))
        out[:, 1] += .023*roll+.082*(1-smooth(y, -.05, .38))
        out[:, 2] -= .019*roll+.012*np.exp(-((y-.198)/.146)**2)+.029*(1-smooth(y, -.04, .145))
        inner = end > .095 and v > -.04
        if inner:
            out[:, 1] += .112*curl
            out[:, 0] *= 1-.16*curl
        # Round the return under the leading edge.
        low = 1-smooth(y, .18, .48)
        limit = .801-.23*abs(out[:, 0])+.064*smooth(out[:, 1], .14, .426)
        out[:, 2] += low*np.maximum(0, limit-out[:, 2])*.97
        # Taper the fold under the crossing filaments. Keep the inner
        # lining in place so the gap remains open in a straight profile.
        lateral, h, d = out.T
        fold = np.exp(-((h-.24)/.125)**2)*(1-smooth(abs(lateral), .08, .168))
        lateral *= 1-.16*fold
        d -= .019*fold*smooth(d, .791, .853)
        # Roll both edges of the little split tip inward. Keep a narrow
        # centre ridge while letting the eyes clear it in three-quarter view.
        edge = 1-smooth(h, .105, .189)
        lateral *= 1-.325*edge
        d -= edge*(.011 + .009*(1-smooth(h, .036, .079)))
    elif 0 < v < .06 and .38 < end < .50:
        # Loose outer thread across each side of the part.
        drop = 1-smooth(y, -.035, .692)
        out[:, 0] -= side*.304*drop
        out[:, 1] += .203*(1-smooth(y, .0, .637))
        arch = .932-1.055*(out[:, 1]-.524)**2
        out[:, 2] += (1-smooth(y, .481, .77))*(arch-z)*.942
    elif -.1 < v < .06 and end > .50:
        # Turn the sweep above the outer brow rather than beside the eye.
        # Preserve the seat of the star barrette on the positive-X side.
        free = (1-smooth(a, .34, .60)) if side > 0 else 1
        bow = np.exp(-((y-.32)/.34)**2)*free
        out[:, 0] += side*.047*bow
        out[:, 1] += .052*bow
        out[:, 2] -= .092*bow
    elif v < -.30 and depth > .02:
        # Draw the temple back smoothly, then separate the small cheek
        # return, the pointed outer blade and the underlayer at the jaw.
        free = (1-smooth(y, -.2, .01)) if side > 0 else 1
        wing = np.exp(-((y-.29)/.45)**2)*smooth(z, .08, .57)*free
        tail = 1-smooth(y, -.52, -.11)
        inner = end < .51
        out[:, 0] += side*(.051*wing + (.003 if inner else .024)*tail)
        out[:, 2] -= .111*wing
        if inner:
            short = v > -.50
            if not short:
                out[:, 2] += .034*np.exp(-((y+.14)/.29)**2)
            if short and y.max() < .20:
                out[:, 1] += .043*tail
                out[:, 2] += .018*tail
            if not short and y.max() < .20:
                out[:, 1] += .026*tail
            out[:, 1] += (.018 if short else .013)*tail
            out[:, 2] -= (.085 if short else .093)*tail
            if y.max() > .2:
                # Fan apart the cheek tips underneath the broad side ribbon.
                start, end, distance = (.315, .435, .014) if short else (.417, .574, .027)
                out[:, 2] += distance*smooth(-y, start, end)
        else:
            out[:, 2] -= .100*tail
            out[:, 1] -= .03*tail
        if side < 0:
            lower = (1-smooth(y, -.45, .55)) * (1-smooth(z, .18, .45))
            out[:, 2] -= .061*lower
            out[:, 1] -= .017*lower

    return out


def fit(source, objects, rig):
    obj = objects['Fringe']
    mesh = obj.data
    if obj.get('Hajimi temple fit') or not obj.get('Hajimi hair profile') or mesh.shape_keys:
        raise ValueError('Expected the unmodified page 4 fringe with no shape keys')
    pose = rig.data.pose_position
    rig.data.pose_position = 'REST'
    bpy.context.view_layer.update()
    try:
        face = objects['Face']
        skin = transform(attr_values(face.data.shape_keys.reference_key.data, 3, 'co'), CI @ face.matrix_world)
        x, y, z = skin.T
        # Between the brows, soften the crest above the bridge. Keep all
        # lid seam points (z <= .570) and both brows (abs(x) >= .18125)
        # fixed. The painted UV projection and expression offsets do not move.
        relief = .088*(1-smooth(abs(x), 0, .181))*smooth(z, .58, .726)
        relief *= smooth(y, -.259, .015)*(1-smooth(y, .08, .405))
        delta = np.zeros_like(skin)
        delta[:, 2] = -relief
        change = transform(delta, (CI @ face.matrix_world).inverted(), True)
        for key in face.data.shape_keys.key_blocks:
            set_points(key.data, attr_values(key.data, 3, 'co') + change)
        set_points(face.data.vertices, attr_values(face.data.shape_keys.reference_key.data, 3, 'co'))
        face.data.update()
        skin += delta
        face.data.calc_loop_triangles()
        tree = BVHTree.FromPolygons(skin.tolist(), [t.vertices[:] for t in face.data.loop_triangles],
                                     all_triangles=True)
        local = matrix(source.parts['Fringe']['rest']).inverted() @ CI @ obj.matrix_world
        base = attr_values(mesh.vertices, 3, 'co')
        pos = transform(base, local)
        result = pos.copy()
        for group in ribbons(mesh):
            result[group] = bend(pos[group])
        changed = np.any(pos != result, axis=1)
        for i in np.flatnonzero(changed & (pos[:, 2] > .18) & (np.abs(pos[:, 0]) > .31)):
            x, y, z = result[i]
            hit = tree.ray_cast((x, y, 2), (0, 0, -1), 2)[0]
            if hit:
                result[i, 2] = max(z, hit.z+.035)
        set_points(mesh.vertices, base + transform(result-pos, local.inverted(), True))
        mesh.update()
        obj['Hajimi temple fit'] = 'pages 4 and 5'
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
