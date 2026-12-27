"""Sweep both elbows and knees on an isolated copy of the PC assembly.

Run in a background Blender process with Hajimi-Base.blend loaded. The in-memory
test disables animation and constraints and never saves the scene. Angles are
measured from extension, including values beyond the authored motions.
"""
from math import radians

import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree


def run():
    if not bpy.app.background:
        raise RuntimeError("Run in a disposable background Blender session")
    scene = bpy.context.scene
    body = scene.objects['SiroinoSotai_PC']
    rig = body.find_armature()
    rig.animation_data_clear()
    for bone in rig.pose.bones:
        for constraint in bone.constraints:
            constraint.mute = True
        bone.matrix_basis = Matrix.Identity(4)
    for obj in list(scene.objects):
        if obj not in (rig, body):
            bpy.data.objects.remove(obj, do_unlink=True)
    bpy.context.view_layer.update()
    graph = bpy.context.evaluated_depsgraph_get()
    base = np.array([v.co for v in body.data.vertices])
    xyz = np.empty_like(base, dtype=np.float32)
    faces = np.array([tuple(face.vertices) for face in body.data.polygons])
    regions = []
    for side, sign in [('R', -1), ('L', 1)]:
        for limb, along, inward in [('Arm', (sign, 0, 0), (0, -1, 0)),
                                    ('Leg', (0, 0, -1), (0, 1, 0))]:
            bone = rig.pose.bones['Lower' + limb + '_' + side]
            axis = Vector(along).cross(Vector(inward))
            rest = bone.bone.matrix_local.to_3x3()
            # Include the opposing muscle bellies, up to the wrist or ankle.
            radius = .176 if limb == 'Arm' else .296
            dist = np.linalg.norm(base - np.array(bone.bone.head_local), axis=1)
            region = (dist < radius) & (base[:, 0] * sign > 0)
            if limb == 'Arm':
                region &= base[:, 2] > 1.17
            triangles = faces[region[faces].all(axis=1)].tolist()
            assert len(triangles) > 200
            regions.append((bone, rest.inverted() @ axis, triangles))

    for angle in range(146):
        for bone, axis, _ in regions:
            bone.matrix_basis = Matrix.Rotation(radians(angle), 4, axis)
        bpy.context.view_layer.update()
        mesh = body.evaluated_get(graph).data
        mesh.vertices.foreach_get('co', xyz.ravel())
        if not np.isfinite(xyz).all():
            raise ValueError('Invalid coordinates at %d degrees' % angle)
        positions = xyz.tolist()
        for bone, _, tris in regions:
            tree = BVHTree.FromPolygons(positions, tris, all_triangles=True)
            hits = [(i, j) for i, j in tree.overlap(tree)
                    if i < j and set(tris[i]).isdisjoint(tris[j])]
            if hits:
                raise AssertionError((bone.name, angle, len(hits), hits[:3]))
    print('146 angles x four joints, no non-adjacent triangle intersections.')


if __name__ == '__main__':
    run()
