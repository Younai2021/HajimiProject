"""Install the persistent hand shape, hinges and skin on the dressing copy."""
from base64 import b64decode
from pathlib import Path
import json
import zlib
import bpy
import numpy as np
from mathutils import Vector


def install(body):
    root = Path(__file__).resolve().parents[2]
    data = json.loads((root/'src/generated/refHands.json').read_text())

    def unpack(name, dtype):
        raw = zlib.decompress(b64decode(data[name]))
        return np.frombuffer(raw, dtype).reshape(-1, 4)

    rows = unpack('rows', '<i2')
    joints = unpack('joints', 'u1')
    weights = unpack('weights', '<u2').astype(float)
    weights /= weights.sum(1, keepdims=True)
    assert len(body.data.vertices) == 8421 and np.all((rows[:, 0] >= 0) & (rows[:, 0] < 8421))
    key = body.shape_key_add(name='手型 · gemini-body', from_mix=False)
    # Basis-space delta, 1/256 mm per integer. Undo the Y-up conversion.
    offsets = rows[:, [1, 3, 2]] * [1., -1., 1.] / 256000
    points = np.empty((len(key.data), 3), dtype=np.float32)
    key.data.foreach_get('co', points.ravel())
    points[rows[:, 0]] += offsets
    key.data.foreach_set('co', points.ravel())
    key.value = 1.

    rig = body.find_armature()
    names = [b.name for b in rig.data.bones]
    groups = [body.vertex_groups.get(name) for name in names]
    indices = rows[:, 0].tolist()
    for group in groups:
        if group:
            group.remove(indices)
    for point, ids, blend in zip(indices, joints, weights):
        for joint, weight in zip(ids, blend):
            if weight:
                groups[joint].add([point], float(weight), 'REPLACE')

    # Keep the authored action's axes and parent links. Disconnect only the
    # finger tips at edit time, so moving one hinge cannot rotate its parent.
    view = bpy.context.view_layer
    active, hidden = view.objects.active, rig.hide_get()
    rig.hide_set(False)
    view.objects.active = rig
    try:
        bpy.ops.object.mode_set(mode='EDIT')
        edit = rig.data.edit_bones
        for index, parent, *_ in data['pivots']:
            link = edit[names[index]]
            assert link.parent.name == names[parent]
            link.use_connect = False
        for index, _, x, y, z in data['pivots']:
            edit[names[index]].translate(Vector((x, -z, y))/256000)
    finally:
        if rig.mode == 'EDIT':
            bpy.ops.object.mode_set(mode='OBJECT')
        view.objects.active = active
        rig.hide_set(hidden)
    return key
