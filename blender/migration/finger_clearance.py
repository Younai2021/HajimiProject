"""Unfold the ring and little finger web in the calibrated Siroino rest mesh.

blender -b --disable-autoexec <assembly.blend> --python-exit-code 1 \
    -P finger_clearance.py -- <new.blend>

Use check_contacts.py on the new file to check rest and all six clips.
"""
from pathlib import Path
import sys

import bpy
import numpy as np


# Left-hand control points and local offsets in mm. Spread only the two
# facing surfaces and ease the rolled edges of the connecting triangles.
# Mirror across X so the fingertip positions and the arm span stay fixed.
WEB_MM = {
    139: ( .37, -.04, -.01),
    585: (-.31, -.47,  .31),
    126: (-.22, -.26,  .12),
    649: (-.35,  .39,  .17),
    646: (-.20,  .42,  .01),
    582: (-.23, -.03,  .02),
    652: ( .68,  .40, -.24),
    655: (-.12, -.41,  .20),
    651: (-.07, -.26,  .21),
    138: (-.02, -.28,  .00),
    653: ( .01, -.31,  .37),
    640: ( .09,  .25,  .15),
    654: ( .02,  .04, -.18),
    580: ( .02,  .32,  .02),
    594: ( .01, -.30,  .09),
}


def unfold(body):
    mesh = body.data
    if (body.get('Hajimi finger clearance') or len(mesh.vertices) != 8421
            or len(mesh.polygons) != 16704 or not mesh.shape_keys):
        raise ValueError('Expected an uncorrected Siroino PC mesh')
    left = np.array(list(WEB_MM))
    right = left + 4252
    mirror = np.array([-1., 1., 1.], np.float32)
    coords = np.empty((len(mesh.vertices), 3), np.float32)
    mesh.vertices.foreach_get('co', coords.ravel())
    if (not np.array_equal(coords[left] * mirror, coords[right])
            or not np.allclose(coords[652], [.57699, .01806, 1.26632], atol=.00002, rtol=0)):
        raise ValueError('Incompatible Siroino finger layout')
    delta = np.array(list(WEB_MM.values()), np.float32) * .001
    # Apply identical displacements to the cage, Basis and every key.
    # This preserves relative morphs as well as the rig and baked actions.
    for seq in [mesh.vertices] + [key.data for key in mesh.shape_keys.key_blocks]:
        seq.foreach_get('co', coords.ravel())
        coords[left] += delta
        coords[right] += delta * mirror
        seq.foreach_set('co', coords.ravel())
    mesh.update()
    body['Hajimi finger clearance'] = '0.10'


def run(dest):
    if dest.exists() or dest == Path(bpy.data.filepath).resolve():
        raise FileExistsError(dest)
    if dest.suffix.lower() != '.blend':
        raise ValueError('Expected a new .blend path')
    unfold(bpy.data.objects['SiroinoSotai_PC'])
    bpy.ops.wm.save_as_mainfile(filepath=str(dest), compress=True)


if __name__ == '__main__':
    run(Path(sys.argv[sys.argv.index('--') + 1]).resolve())
