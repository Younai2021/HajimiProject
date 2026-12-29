"""Check the Blender hair and optionally render the eleven review angles.

blender -b blender/Hajimi.blend --python-exit-code 1 -P tests/check_front_locks.py
Append -- <output-folder> for PNGs. The file is never saved.
"""
import sys
from math import cos, pi, radians, sin
from pathlib import Path

import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'blender'))
from front_locks import lock_panels
from model_data import C, CI, SCALE, attr_values, linked_parts, transform


def surface(obj):
    mesh = obj.data
    base = mesh.shape_keys.reference_key.data if mesh.shape_keys else mesh.vertices
    points = transform(attr_values(base, 3, 'co'), CI @ obj.matrix_world)
    mesh.calc_loop_triangles()
    tris = [t.vertices[:] for t in mesh.loop_triangles]
    return BVHTree.FromPolygons(points.tolist(), tris, all_triangles=True), tris


def check(parts, rig):
    rig.data.pose_position = 'REST'
    bpy.context.view_layer.update()
    obj = parts['Fringe']
    native = obj.get('Hajimi Head FBX')
    if native:
        # The reconstructed volume has one shell with named selections
        # across continuous roots. Check every shared edge and vertex fan.
        import bmesh
        bm = bmesh.new()
        try:
            bm.from_mesh(obj.data)
            assert all(e.is_manifold and e.is_contiguous for e in bm.edges), 'Open or flipped lock edge'
            assert all(v.is_manifold for v in bm.verts), 'Non-manifold hair vertex'
            assert bm.calc_volume(signed=True) > 0, 'Inside-out fringe'
        finally:
            bm.free()
        from temple_fit import ribbons
        panels = list(ribbons(obj.data))
        assert len(panels) == 1, 'Detached fragment of the front hair'
    else:
        panels = lock_panels(obj.data)
    groups = {g.index:g.name for g in obj.vertex_groups if g.name.startswith('前发 · ')}
    assert set(groups.values()) == {'前发 · '+k for k in (
        '分缝', '中央刘海', '侧刘海.L', '侧刘海.R', '鬓发.L', '鬓发.R')}
    assignment = np.full(len(obj.data.vertices), -1, np.int32)
    for v in obj.data.vertices:
        labels = [g.group for g in v.groups if g.group in groups and g.weight == 1.]
        assert len(labels) == 1, f'Incorrect lock selection at {v.index}'
        assignment[v.index] = labels[0]
    assert set(assignment) == set(groups), 'Empty lock selection'
    island = np.empty(len(assignment), np.int32)
    for k, panel in enumerate(panels):
        if not native:
            assert np.all(assignment[panel] == assignment[panel[0]]), f'Split lock {k}'
        island[panel] = k

    hair, triangles = surface(obj)
    face, _ = surface(parts['Face'])
    assert not hair.overlap(face), 'Fringe intersects the rest face'
    # Nested adjacent locks share roots. Exclude neighbouring triangles
    # within a lock, but reject any fold through a separate part of itself.
    contacts = set()
    for i, j in hair.overlap(hair):
        if i >= j:
            continue
        a, b = triangles[i], triangles[j]
        one, two = island[a[0]], island[b[0]]
        if one == two:
            assert not set(a).isdisjoint(b), f'Self-intersection in lock {one}, triangles {i}, {j}'
        else:
            contacts.update((one, two))
    if native:
        crown, _ = surface(parts['Crown'])
        assert hair.overlap(crown), 'Fringe detached from the crown'
        ears = {o.get('portrait_id'): o for o in bpy.context.scene.objects
                if o.get('portrait_id') in ('Auricle.L', 'Auricle.R')}
        assert len(ears) == 2, 'Missing auricle'
        for name, obj in ears.items():
            ear, faces = surface(obj)
            assert not hair.overlap(ear), f'Fringe pierces {name}'
            for i, j in ear.overlap(ear):
                if i < j:
                    assert not set(faces[i]).isdisjoint(faces[j]), f'Fold through {name}'
        print('Closed FBX fringe checked against the crown, face, ears, selections and self-intersections.')
        return
    missing = set(range(len(panels))) - contacts
    assert not missing, f'Detached locks {missing}'
    print(f'{len(panels)} connected blades checked against the rest face, selections and self-intersections.')


def render(parts, rig, output):
    scene = bpy.context.scene
    rig.data.pose_position = 'POSE'
    scene.frame_set(1)
    rig['Expression'] = 1
    rig['Swept'] = False
    rig.animation_data.action = None
    for bone in rig.pose.bones:
        bone.matrix_basis = Matrix.Identity(4)
    rig.update_tag()
    bpy.context.view_layer.update()
    parts['Stars'].hide_render = True
    cam = next(o for o in scene.objects if o.type == 'CAMERA' and o.name.startswith('02'))
    scene.camera = cam
    cam.data.type = 'ORTHO'
    cam.data.ortho_scale = SCALE * 3.22
    scene.render.resolution_x = scene.render.resolution_y = 1024
    scene.render.resolution_percentage = 100
    scene.render.use_persistent_data = True
    scene.render.image_settings.file_format = 'PNG'
    scene.cycles.samples = 8
    output.mkdir(exist_ok=True, parents=True)
    for yaw in [0, 30, 45, 60, 75, 90, -30, -45, -60, -75, -90]:
        angle = radians(-yaw)
        cam.location = C @ Vector((30*sin(angle), .25, 30*cos(angle)))
        cam.rotation_euler = (pi/2, 0, angle)
        direction = 'R' if yaw > 0 else 'L' if yaw < 0 else 'F'
        scene.render.filepath = str(output/f'{direction}{abs(yaw)}.png')
        bpy.ops.render.render(write_still=True)


if __name__ == '__main__':
    parts = linked_parts()
    rig = parts['Fringe'].find_armature()
    check(parts, rig)
    if '--' in sys.argv:
        render(parts, rig, Path(sys.argv[sys.argv.index('--')+1]).resolve())
