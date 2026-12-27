"""Bake fitted PC occlusion and per-corner UVs. Never edit the mesh or clips."""
from pathlib import Path
from zipfile import ZipFile
import base64
import json
import math
import sys
import zlib
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree
import numpy as np


def pack(values, dtype):
    raw = np.asarray(values, dtype=dtype).tobytes()
    return base64.b64encode(zlib.compress(raw, 9)).decode('ascii')


def occlusion(mesh):
    # Cosine-weighted hemisphere with a short horizon. The pose-independent
    # bake models small folds only. Clothes and hair cast live shadows.
    bvh = BVHTree.FromPolygons([v.co for v in mesh.vertices],
                               [p.vertices[:] for p in mesh.polygons], all_triangles=True)
    rays = []
    for i in range(96):
        u, angle = (i + .5) / 96, 2.39996323 * i
        rays.append(Vector((math.sqrt(u) * math.cos(angle),
                            math.sqrt(u) * math.sin(angle), math.sqrt(1 - u))))
    raw = []
    for v in mesh.vertices:
        n = v.normal
        rotate = n.to_track_quat('Z', 'Y')
        origin = v.co + n * .00028
        shade = 0
        for sample in rays:
            distance = bvh.ray_cast(origin, rotate @ sample, .046)[3]
            if distance is not None:
                shade += (1 - distance / .046) ** 2
        raw.append(shade / len(rays))
    # Filter noise on the original connected surface, before UV splitting.
    adj = [[] for _ in raw]
    for edge in mesh.edges:
        a, b = edge.vertices
        adj[a].append(b)
        adj[b].append(a)
    return [round(255 * min(1., 1.85 * (.76 * x + .24 * sum(raw[j] for j in adj[i]) /
                 max(len(adj[i]), 1)))) for i, x in enumerate(raw)]


def bake(path):
    mesh = bpy.context.scene.objects['SiroinoSotai_PC'].data
    uv = mesh.uv_layers['UV0'].data
    n = len(mesh.vertices)
    assert n == 8421 and len(mesh.loops) == 50112
    # First n slots retain the PC indices used by the rig and contact solver.
    coords, copies, faces, entries = [None] * n, [], [], {}
    for loop in mesh.loops:
        i = loop.vertex_index
        point = tuple(round(x * 65535) for x in uv[loop.index].uv)
        assert all(0 <= v <= 65535 for v in point), point
        key = i, point
        if key not in entries:
            if coords[i] is None:
                entries[key] = i
                coords[i] = point
            else:
                entries[key] = len(coords)
                coords.append(point)
                copies.append(i)
        faces.append(entries[key])
    assert all(coords)
    with ZipFile('assets/SiroinoSotai_1.0.zip') as archive:
        normal = archive.read('SiroinoSotai_1.0/TEX/PC/SiroinoSotaiNormal_PC_4k.png')
        assert normal[16:24] == (4096).to_bytes(4, 'big') * 2
    ao = occlusion(mesh)
    result = dict(uv=pack(coords, '<u2'), copies=pack(copies, '<u2'),
                  faces=pack(faces, '<u2'), ao=pack(ao, 'u1'),
                  normal=base64.b64encode(normal).decode('ascii'))
    path.write_text(json.dumps(result, separators=(',', ':')))
    print(f'{n} PC vertices, {len(copies)} UV seam copies, {sum(x>0 for x in ao)} AO samples')


if __name__ == '__main__':
    bake(Path(sys.argv[-1]))
