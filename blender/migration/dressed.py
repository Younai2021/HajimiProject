"""Build the editable PC outfit from a Rest snapshot. Run scripts/pc-dressed.mjs.

The original PC cage, its corrective keys, the secondary Hajimi rig and all
action samples stay intact. The web renderer remains the fitted motion rig.
"""
from pathlib import Path
import json
import sys

import bpy
import numpy as np
from mathutils import Vector
from mathutils.kdtree import KDTree

LAYERS = {1: '上衣', 2: '半裙', 4: '鞋子', 8: '袜子', 16: '衣袖', 32: '腿环'}
LABELS = {'Bodice': '上衣与领饰', 'Skirt': '裙装与飘带', 'Lining': '裙装内衬',
          'Arm.L': '衣袖.L', 'Arm.R': '衣袖.R'}


def layer(name):
    if name == 'Bodice':
        return 1
    if name in ('Skirt', 'Lining'):
        return 2
    if name.startswith('Arm.'):
        return 16
    if '鞋' in name:
        return 4
    if '袜' in name:
        return 8
    if '腿环' in name:
        return 32
    raise ValueError('Unknown garment ' + name)


def metres(p):
    # Inverse of the model-space transform in native_export.py.
    return p[:, [0, 2, 1]] * [.14, -.14, .14] + [0, 0, 1.484]


def drive(owner, prop, control, key, expression, axis=-1):
    driver = owner.driver_add(prop, axis).driver
    for var, label in [('on', key), ('shoes', '鞋子')]:
        if var not in expression:
            continue
        arg = driver.variables.new()
        arg.name = var
        arg.type = 'SINGLE_PROP'
        arg.targets[0].id = control
        arg.targets[0].data_path = f'["{label}"]'
    driver.expression = expression


def paint(mesh, rgb, label):
    attr = mesh.color_attributes.new(name='Hajimi', type='FLOAT_COLOR', domain='POINT')
    rgba = np.ones((len(mesh.vertices), 4), dtype=np.float32)
    rgba[:, :3] = rgb
    attr.data.foreach_set('color', rgba.ravel())
    mesh.color_attributes.active_color = attr
    mesh.color_attributes.render_color_index = mesh.color_attributes.find(attr.name)
    mat = bpy.data.materials.new('PC · ' + label)
    mat.diffuse_color = rgba.mean(axis=0)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    nodes.clear()
    pigment = nodes.new('ShaderNodeVertexColor')
    pigment.layer_name = attr.name
    pigment.location.x = -440
    emit = nodes.new('ShaderNodeEmission')
    emit.location.x = -210
    output = nodes.new('ShaderNodeOutputMaterial')
    mat.node_tree.links.new(pigment.outputs['Color'], emit.inputs['Color'])
    mat.node_tree.links.new(emit.outputs[0], output.inputs['Surface'])
    mesh.materials.clear()
    mesh.materials.append(mat)


def cover(body, encoded, code, label, control):
    # Face attributes reproduce the web cut even at a partly covered ring.
    # The mask is last in the stack and never deletes editable cage data.
    attr = body.data.attributes.new('PC_' + label, 'BOOLEAN', 'FACE')
    attr.data.foreach_set('value', (encoded & code != 0))
    tree = bpy.data.node_groups.new('PC · 遮挡 · ' + label, 'GeometryNodeTree')
    tree.interface.new_socket(name='Geometry', in_out='INPUT', socket_type='NodeSocketGeometry')
    tree.interface.new_socket(name='Geometry', in_out='OUTPUT', socket_type='NodeSocketGeometry')
    source = tree.nodes.new('NodeGroupInput')
    source.location = (-450, 120)
    selection = tree.nodes.new('GeometryNodeInputNamedAttribute')
    selection.location = (-450, -80)
    selection.data_type = 'BOOLEAN'
    selection.inputs['Name'].default_value = attr.name
    remove = tree.nodes.new('GeometryNodeDeleteGeometry')
    remove.domain = 'FACE'
    remove.location = (-130, 120)
    output = tree.nodes.new('NodeGroupOutput')
    output.location = (130, 120)
    tree.links.new(source.outputs[0], remove.inputs['Geometry'])
    tree.links.new(selection.outputs['Attribute'], remove.inputs['Selection'])
    tree.links.new(remove.outputs['Geometry'], output.inputs[0])
    mod = body.modifiers.new(tree.name, 'NODES')
    mod.node_group = tree
    mod.show_in_editmode = False
    for prop in ('show_viewport', 'show_render'):
        drive(mod, prop, control, label, 'on')


def fabric_pressure(body, values, control):
    # Apply the same shallow inward displacement as the PC skin shader,
    # after armature deformation and before masking covered faces.
    attr = body.data.attributes.new('PC_pressure', 'FLOAT', 'POINT')
    attr.data.foreach_set('value', np.asarray(-.14*values, dtype='f'))
    tree = bpy.data.node_groups.new('PC · 衣缘贴合', 'GeometryNodeTree')
    for direction in ('INPUT','OUTPUT'):
        tree.interface.new_socket(name='Geometry', in_out=direction, socket_type='NodeSocketGeometry')
    source = tree.nodes.new('NodeGroupInput')
    source.location = (-530,150)
    scalar = tree.nodes.new('GeometryNodeInputNamedAttribute')
    scalar.data_type = 'FLOAT'
    scalar.inputs['Name'].default_value = attr.name
    scalar.location = (-530,-160)
    normal = tree.nodes.new('GeometryNodeInputNormal')
    normal.location = (-530,-20)
    scale = tree.nodes.new('ShaderNodeVectorMath')
    scale.operation = 'SCALE'
    scale.location = (-290,-20)
    shift = tree.nodes.new('GeometryNodeSetPosition')
    shift.location = (-70,150)
    target = tree.nodes.new('NodeGroupOutput')
    target.location = (140,150)
    tree.links.new(normal.outputs['Normal'], scale.inputs['Vector'])
    tree.links.new(scalar.outputs['Attribute'], scale.inputs['Scale'])
    tree.links.new(scale.outputs['Vector'], shift.inputs['Offset'])
    tree.links.new(source.outputs[0], shift.inputs['Geometry'])
    tree.links.new(shift.outputs['Geometry'], target.inputs[0])
    mod = body.modifiers.new(tree.name, 'NODES')
    mod.node_group = tree
    mod.show_in_editmode = False
    for prop in ('show_viewport','show_render'):
        drive(mod, prop, control, '上衣', 'on')


def smooth(v, lo, hi):
    t = np.clip((v - lo) / (hi - lo), 0., 1.)
    return t * t * (3 - 2 * t)


def bindings(body, base, names):
    # Transfer close-fitting pieces from actual native skin weights. Keep
    # sleeve and footwear weights away from fingers and neighbouring legs.
    groups = {g.index: names.index(g.name) for g in body.vertex_groups if g.name in names}
    skin = np.zeros((len(base), len(names)), dtype=np.float32)
    for v in body.data.vertices:
        for w in v.groups:
            if w.group in groups:
                skin[v.index, groups[w.group]] = w.weight
    skin /= skin.sum(axis=1, keepdims=True)
    dominant = [names[i] for i in np.argmax(skin, axis=1)]
    body_ids = np.arange(len(base))
    torso_ids = [i for i, (x, y, z) in enumerate(base)
                 if abs(x) < .83 and -3.7 <= y <= -.7 and 'Arm' not in dominant[i]]

    def tree(ids):
        index = KDTree(len(ids))
        for i in ids:
            index.insert(base[i], int(i))
        index.balance()
        return index

    full, chest = tree(body_ids), tree(torso_ids)

    def fit(name, p):
        x, y, z = p.T
        side = '_' + name[-1]
        if name in ('Bodice', 'Lining', '袜足', '袜底'):
            index = chest if name == 'Bodice' else full
            n = 6 if name == 'Bodice' else 1
            nearest = np.array([[(i, d) for _, i, d in index.find_n(q, n)] for q in p])
            distances = nearest[:, :, 1] ** 2
            w = (1 - distances / (distances.max(axis=1, keepdims=True) + .006)) ** 2
            transfer = np.einsum('ij,ijk->ik', w, skin[nearest[:, :, 0].astype(int)])
            return {key: transfer[:, i] for i, key in enumerate(names) if np.any(transfer[:, i])}
        if name == 'Skirt':
            # A soft influence from each thigh at the hem, never on the belt.
            spine = .36 * smooth(y, -3.61, -2.8)
            leg = (.12 + .34 * smooth(z, -.2, .65)) * smooth(-y, 3.97, 5.18)
            left = smooth(x, -.52, .52)
            return {'Hips': 1-spine-leg, 'Spine': spine,
                    'UpperLeg_L': leg*left, 'UpperLeg_R': leg*(1-left)}
        if name.startswith('Arm.'):
            fore = smooth(abs(x), 1.94, 2.52)
            return {'UpperArm'+side: 1-fore, 'LowerArm'+side: fore}
        if '鞋' in name or name.startswith('针织袜套'):
            toe = smooth(z, .36, .808)
            shin = smooth(y, -10.38, -9.87) * (1-smooth(z, .09, .36))
            return {'Foot'+side: 1-shin-toe, 'LowerLeg'+side: shin, 'Toe'+side: toe}
        return {('UpperLeg' if '腿环' in name else 'LowerLeg') + side: np.ones(len(p))}

    return fit


def bind(obj, rig, influences):
    matrix = np.stack(list(influences.values()), axis=0)
    matrix[matrix < 1e-5] = 0
    totals = matrix.sum(axis=0)
    if not np.all(totals > 0):
        raise ValueError('Unweighted points on ' + obj.name)
    matrix /= totals
    for name, row in zip(influences, matrix):
        assert name in rig.data.bones
        group = obj.vertex_groups.new(name=name)
        # Batch equal weights. Round to 16-bit precision for the editable copy.
        value = np.rint(row * 65535).astype(int)
        order = value.argsort()
        nonzero = order[value[order] > 0]
        if not len(nonzero):
            continue
        for ids in np.split(nonzero, 1 + np.flatnonzero(np.diff(value[nonzero]))):
            group.add(ids.tolist(), float(value[ids[0]])/65535, 'REPLACE')
    obj.parent = rig
    obj.modifiers.new('PC · 骨架', 'ARMATURE').object = rig


def restore_head(scene):
    for obj in scene.objects:
        part = obj.get('hajimi_id')
        if part == 'Stars':
            continue
        if part or obj.get('hajimi_attachment') or obj.name.startswith(('Ear hook.', 'Jump ring.')):
            # Leave both original fringe drivers active, so Swept still works.
            obj.hide_set(False)
            if part not in ('Fringe', 'Swept'):
                obj.hide_viewport = False
                obj.hide_render = False


def build(folder, dest):
    if dest.exists() or dest == Path(bpy.data.filepath).resolve():
        raise FileExistsError(dest)
    scene = bpy.context.scene
    view = bpy.context.view_layer
    body = scene.objects['SiroinoSotai_PC']
    rig = body.find_armature()
    action = rig.animation_data.action
    keys = body.data.shape_keys.key_blocks
    manifest = json.loads((folder/'manifest.json').read_text())

    def xyz(file):
        return np.fromfile(folder/file, dtype='<f4').reshape(-1, 3)

    base = xyz(manifest['base'])
    names = [b.name for b in rig.data.bones]
    assert names == manifest['bones'] and len(names) == 60 and len(keys) == 99
    assert body.parent == rig and len(body.data.polygons) == 16704
    if np.max(np.abs(metres(base)-np.asarray([v.co for v in body.data.vertices]))) > 1e-6:
        raise ValueError('PC bind data changed. Publish the matching PC avatar first.')
    fit = bindings(body, base, names)
    scene.name = 'Hajimi · PC 着装'
    restore_head(scene)
    sys.path[:0] = [str(Path(__file__).resolve().parents[1]/'refit'), str(Path(__file__).resolve().parent)]
    from refHair import install_hair
    from refTail import install_tail
    install_hair()
    install_tail()
    clothes = bpy.data.collections.new('PC · 可编辑衣装')
    scene.collection.children.link(clothes)
    control = bpy.data.objects.new('PC · 着装开关', None)
    control.empty_display_size = .045
    clothes.objects.link(control)
    for code, label in LAYERS.items():
        control[label] = True
        control.id_properties_ui(label).update(description='同步切换' + label + '及衣下体表')
    # Child Of on the original head and tail follows this world-space lift.
    drive(rig, 'location', control, '鞋子', f'on * {manifest["lift"]:.9f}', 2)

    paint(body.data, xyz(manifest['rgb']), '肤色')
    fabric_pressure(body, np.fromfile(folder/manifest['pressure'], dtype='<f4'), control)
    mask = np.fromfile(folder/manifest['mask'], dtype=np.uint8)
    for code, label in LAYERS.items():
        if np.any(mask & code):
            cover(body, mask, code, label, control)

    objects = []
    for part in manifest['parts']:
        name = part['id']
        label = LABELS.get(name, name)
        p = xyz(part['p'])
        f = np.fromfile(folder/part['f'], dtype='<u4').reshape(-1, 3)
        # The toe hull shares a few original triangles with the foot.
        if name == '袜底':
            f = f[np.sort(np.unique(np.sort(f, axis=1), axis=0, return_index=True)[1])]
        mesh = bpy.data.meshes.new(label)
        mesh.from_pydata(metres(p).tolist(), [], f.tolist())
        mesh.update()
        mesh.polygons.foreach_set('use_smooth', np.ones(len(f), dtype=bool))
        if 'uv' in part:
            uv = np.fromfile(folder/part['uv'], dtype='<f4').reshape(-1, 2)
            assert len(uv) == len(p)
            loops = uv[f].copy()
            # Periodic garment charts meet at the centre back. Blender uses
            # face corners, so unwrap only triangles spanning this meridian.
            if name != 'Bodice':
                u = loops[:, :, 0]
                wraps = np.ptp(u, axis=1) > .5
                u[wraps[:, None] & (u < .5)] += 1.
            mesh.uv_layers.new(name='PC surface').data.foreach_set('uv', loops.ravel())
        paint(mesh, xyz(part['c']), label)
        obj = bpy.data.objects.new(label, mesh)
        obj['PC garment'] = name
        clothes.objects.link(obj)
        objects.append(obj)
        influences = fit(name, p)
        if 'hardware' in part:
            # A common blend per rigid item prevents shearing on the thigh
            # gradient. Keep IDs available in Edit Mode for later revisions.
            hardware = part['hardware']
            ids = np.fromfile(folder/hardware['ids'], dtype='<i4')
            sizes = np.bincount(ids)
            assert len(ids) == len(p) and len(sizes) == 1+hardware['mounts'] and sizes.min() > 0
            fixed = ids > 0
            for values in influences.values():
                means = np.bincount(ids, weights=values)/sizes
                values[fixed] = means[ids[fixed]]
            mesh.attributes.new('PC_mount', 'INT', 'POINT').data.foreach_set('value', ids)
            obj['链环数'] = hardware['chains']
            obj['星扣数'] = hardware['mounts']-sum(hardware['chains'])
        bind(obj, rig, influences)
        if 'hardware' in part:
            obj.modifiers['PC · 骨架'].use_deform_preserve_volume = True
        for prop in ('hide_viewport', 'hide_render'):
            drive(obj, prop, control, LAYERS[layer(name)], 'not on or shoes' if name == '袜底' else 'not on')

    # Check that the switches restore all source faces without touching the
    # active action, then open on the existing arms-out preview marker.
    shots = json.loads(rig['preview_shots'])
    opening = next(shot['end'] for shot in shots if shot['id'] == 'Apose')
    for label in LAYERS.values():
        control[label] = False
    control.update_tag()
    scene.frame_set(1)
    graph = bpy.context.evaluated_depsgraph_get()
    assert len(body.evaluated_get(graph).data.polygons) == len(mask)
    assert not any(o.visible_get() for o in objects)
    for label in LAYERS.values():
        control[label] = True
    control.update_tag()
    scene.frame_set(opening)
    view.update()
    assert len(objects) >= 12 and all(o.find_armature() == rig for o in objects)
    assert len(keys) == 99 and rig.animation_data.action == action
    assert all(o.visible_get() for o in objects if o['PC garment'] != '袜底')
    assert not next(o for o in objects if o['PC garment'] == '袜底').visible_get()
    assert len(body.evaluated_get(graph).data.polygons) == int((mask == 0).sum())
    import refHand
    hand_fit = refHand.install(body)
    scene.frame_set(opening)
    view.update()
    assert len(keys) == 100 and hand_fit.value > .99
    scene['PC template'] = 'Rest 绑定的可编辑服装。实时衣褶与碰撞修正在网页端。'
    note = bpy.data.texts.new('使用说明 · PC 着装')
    note.write('文件打开时为展臂姿势，返回第 1 帧可从头播放。\n'
               '选择“PC · 着装开关”，在物体属性的自定义属性中切换衣装和衣下体表。\n'
               '各件服饰都可独立编辑。鞋底在静置时落地，关闭鞋子会自动取消增高。\n'
               '显示 Armature，在骨架属性切换静置位置可检查 T 姿势。切回姿态位置播放原有动作。\n'
               '本文件保留完整素体、99 个原始形态键及原有动画，另有一个贯穿动作的参考手型修形键。网页端另有动态衣褶、避让和接地修正。\n')
    bpy.ops.object.select_all(action='DESELECT')
    control.select_set(True)
    view.objects.active = control
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type == 'VIEW_3D':
                space = area.spaces.active
                space.overlay.show_overlays = False
                space.shading.type = 'SOLID'
                space.shading.light = 'FLAT'
                space.shading.color_type = 'VERTEX'
                space.shading.show_cavity = False
                # Iris and face colours include packed texture maps.
                space.shading.type = 'MATERIAL'
                space.region_3d.view_location = Vector((0, 0, .9))
                space.region_3d.view_distance = 3.15
                space.region_3d.view_perspective = 'ORTHO'
                space.region_3d.view_rotation = Vector((-.12, 1, -.03)).to_track_quat('-Z', 'Y')
    print('Dressed:', len(objects), 'pieces,', len(names), 'bones,', len(keys), 'shape keys,', scene.frame_end, 'frames')
    bpy.ops.wm.save_as_mainfile(filepath=str(dest), compress=True, relative_remap=False)


if __name__ == '__main__':
    build(*(Path(a).resolve() for a in sys.argv[sys.argv.index('--')+1:]))
