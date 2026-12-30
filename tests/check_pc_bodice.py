"""Blender-side triangle intersections for check-pc-bodice.mjs."""
from pathlib import Path
import sys
import numpy as np
from mathutils.bvhtree import BVHTree

folder, *poses = sys.argv[sys.argv.index('--')+1:]
folder = Path(folder)
indices = {part:np.fromfile(folder/(part+'.f'), '<u4').reshape(-1,3).tolist()
           for part in ('shirt','skin')}

def mesh(pose, part):
    points = np.fromfile(folder/(pose+'.'+part),'<f4').reshape(-1,3)
    return BVHTree.FromPolygons(points.tolist(),indices[part],all_triangles=True)

failures = {}
for pose in poses:
    hits = mesh(pose,'skin').overlap(mesh(pose,'shirt'))
    if hits:
        failures[pose]=len(hits)
    print(pose,len(hits),'intersecting triangle pairs')
if failures:
    raise RuntimeError(str(failures))
