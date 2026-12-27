"""Check web poses on the exported mannequin with Blender's triangle BVH.

From the project root run HAJIMI_CHECK_JOINTS=1 node --test tests/hdRig.test.mjs.
The Node driver samples both seated VRM clips and the native pointing transition.
"""
import base64
import json
from pathlib import Path
import sys
import zlib

from mathutils.bvhtree import BVHTree
import numpy as np


def array(encoded, dtype, width):
    data = zlib.decompress(base64.b64decode(encoded))
    return np.frombuffer(data, dtype=dtype).reshape(-1, width)


def check(label, layer, poses, positions, region):
    f = array(layer['triangles'], '<i4', 3).cumsum().reshape(-1, 3)
    selected = f[region[f].all(axis=1)]
    if not len(selected):
        raise RuntimeError('No triangles in ' + label)
    # Rejoin the UV and colour seams when filtering adjacent triangle pairs.
    points, first, ids = np.unique(positions[selected.ravel()], axis=0,
                                   return_index=True, return_inverse=True)
    triangles = ids.reshape(-1, 3)
    mesh = triangles.tolist()
    owners = selected.ravel()[first]
    index = array(layer['skinIndex'], 'u1', 4).copy()
    weights = array(layer['skinWeight'], '<f4', 4).copy()
    if 'released' in layer:
        patch = layer['released']
        vertices = array(patch['vertices'], '<u4', 1).ravel()
        index[vertices] = patch['bones']
        weights[vertices] = array(patch['weights'], '<f4', 4)
    index, weights = index[owners], weights[owners]
    shapes = np.stack([array(data, '<i2', 3)[owners] for data in layer['shapes'].values()])
    shapes = shapes.astype(np.float32) / 8192.
    failed = 0
    for pose in poses:
        # Three.js serializes matrices column-first. Row-vector multiplication
        # below therefore uses their transposes, with translation in row 3.
        matrices = np.asarray(pose['matrices'], np.float32).reshape(-1, 4, 4)
        values = np.asarray(pose['values'], np.float32)
        deformed = points + np.einsum('ijk,i->jk', shapes, values)
        homogeneous = np.column_stack([deformed, np.ones(len(points), np.float32)])
        world = np.einsum('ni,nijk,nj->nk', weights, matrices[:, :, :3][index], homogeneous)
        if not np.isfinite(world).all():
            raise ValueError('Invalid skinned positions in ' + label)
        tree = BVHTree.FromPolygons(world.tolist(), mesh, all_triangles=True)
        hits = [(i, j) for i, j in tree.overlap(tree)
                if i < j and set(mesh[i]).isdisjoint(mesh[j])]
        if hits:
            failed += 1
            if failed <= 4:
                local = points[triangles[np.asarray(hits).ravel()]].mean(axis=1)
                print(label, pose['clip'], pose['step'], len(hits), 'face pairs near',
                      local.min(0).round(3), local.max(0).round(3), flush=True)
    print(label, len(poses), 'poses,', len(mesh), 'triangles,', failed, 'failures.', flush=True)
    return failed


def run(source, samples):
    layer = next(m for m in json.loads(Path(source).read_text())['meshes'] if m['id'] == 'Body')
    poses = json.loads(Path(samples).read_text())
    if not poses:
        raise ValueError('Missing web poses')
    p = array(layer['position'], '<f4', 3)
    hips = (abs(p[:, 0]) < 1.2) & (p[:, 1] < -2.50) & (p[:, 1] > -5.8)
    knees = (p[:, 1] < -5.7) & (p[:, 1] > -8.25)
    failures = check('Waist and hips', layer, poses, p, hips)
    failures += check('Knees', layer, poses, p, knees)
    if failures:
        raise RuntimeError('Mannequin joint self-intersections detected')


if __name__ == '__main__':
    run(*sys.argv[sys.argv.index('--')+1:])
