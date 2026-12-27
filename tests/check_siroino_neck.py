"""Check head attachment and neck opening on the joined Siroino PC animation.

blender -b --disable-autoexec --python-exit-code 1 native.blend -P tests/check_siroino_neck.py
Append -- --cage to check the unsubdivided body. Nothing is saved to disk.
"""
import json
import sys

import bpy
from mathutils.bvhtree import BVHTree
import numpy as np


def bone_motion(rig, name):
    """World-space motion relative to this rig's own rest pose."""
    world = rig.matrix_world
    return (world @ rig.pose.bones[name].matrix
            @ rig.data.bones[name].matrix_local.inverted() @ world.inverted())


def neck_edges(mesh, to_rest):
    # Identify the opening by topology so subdivision and reindexing are safe.
    edge_ids = np.empty(len(mesh.loops), dtype=np.int32)
    mesh.loops.foreach_get('edge_index', edge_ids)
    boundary = np.flatnonzero(np.bincount(edge_ids) == 1)
    edges = []
    for i in boundary:
        a, b = mesh.edges[int(i)].vertices
        center = to_rest @ mesh.vertices[a].co.lerp(mesh.vertices[b].co, .5)
        if center.z > 1.36 and abs(center.x) < .08:
            edges.append((a, b))
    ids, degree = np.unique(edges, return_counts=True)
    if len(ids) < 12 or not np.all(degree == 2):
        raise ValueError(f'Expected a closed neck rim, found {len(edges)} edges')
    return ids.tolist(), edges


def face_points(face, to_rest):
    coords = np.empty((len(face.data.vertices), 3), dtype=np.float32)
    face.data.vertices.foreach_get('co', coords.ravel())
    transform = np.array(to_rest @ face.matrix_world, dtype=np.float32)
    return coords @ transform[:3, :3].T + transform[:3, 3]


def neck_inset(body, to_rest, rim, surface):
    indices, edges = rim
    transform = to_rest @ body.matrix_world
    points = {i: transform @ body.data.vertices[i].co for i in indices}
    samples = list(points.values())
    for a, b in edges:
        samples.extend(points[a].lerp(points[b], t) for t in (.25, .5, .75))
    depth = []
    for p in samples:
        q, normal, _, distance = surface.find_nearest(p)
        # The outer jaw normals face away from a correctly enclosed rim.
        depth.append(distance if (q - p).dot(normal) > 0 else -distance)
    return min(depth) * 1000


def check():
    scene = bpy.context.scene
    body = scene.objects['SiroinoSotai_PC']
    face = next(o for o in scene.objects if o.get('hajimi_id') == 'Face')
    native, follower = body.find_armature(), face.find_armature()
    shots = json.loads(native['preview_shots'])
    if '--' in sys.argv and '--cage' in sys.argv[sys.argv.index('--') + 1:]:
        for modifier in body.modifiers:
            if modifier.type == 'SUBSURF':
                modifier.show_viewport = False
    graph = bpy.context.evaluated_depsgraph_get()
    rim = None
    reference = None
    if not shots or not native.animation_data or not native.animation_data.action:
        raise ValueError('Missing animated Siroino preview shots')
    for shot in shots:
        results = []
        for f in range(shot['start'], shot['end'] + 1):
            scene.frame_set(f)
            head = bone_motion(native.evaluated_get(graph), 'Head')
            attached = bone_motion(follower.evaluated_get(graph), 'head')
            drift = np.max(np.abs(np.asarray(head) - np.asarray(attached)))
            evaluated = body.evaluated_get(graph)
            to_rest = attached.inverted()
            if rim is None:
                rim = neck_edges(evaluated.data, to_rest @ evaluated.matrix_world)
                print(f'{len(rim[0])} neck vertices, {4 * len(rim[1])} samples/frame', flush=True)
            # Compare all evaluated vertices in head space. Rigid motion alone
            # can reuse the surface, but an expression change needs a new BVH.
            skull = face.evaluated_get(graph)
            coords = face_points(skull, to_rest)
            if reference is None or np.max(np.abs(coords - reference)) > 2e-6:
                reference = coords
                triangles = np.empty((len(skull.data.loop_triangles), 3), dtype=np.int32)
                skull.data.loop_triangles.foreach_get('vertices', triangles.ravel())
                surface = BVHTree.FromPolygons(coords.tolist(), triangles.tolist(), all_triangles=True)
            inset = neck_inset(evaluated, to_rest, rim, surface)
            if not drift < 1e-5 or not inset > 0:
                raise ValueError(f'Frame {f}: head drift {drift}, rim inset {inset:.3f} mm')
            results.append((inset, f))
        worst, frame = min(results)
        print(f"{shot['id']}: {len(results)} frames, minimum inset {worst:.3f} mm "
              f"at frame {frame}", flush=True)


if __name__ == '__main__':
    check()
