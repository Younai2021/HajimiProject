"""Localized dual-quaternion skinning and pose-space elbow/knee relief.

The web exporter samples this stack relative to the ordinary linear skin.
No change to the bind mesh, rig, source weights, or the 99 PC shape keys.
"""
from math import exp
from pathlib import Path
import sys
import bpy
import numpy as np

GROUP = 'PC · 肘膝保形'
POLISH = .285
ANGLES = (0, 23, 30, 60, 90, 120, 140, 180)
# Influence of the volume-preserving solution and of the rest-space relief.
PROFILES = {
    'Arm': ((0, 0, .42, .94, .99, .97, .93, .93),
            (0, 0, .06, .34, .68, .93, 1., 1.)),
    'Leg': ((0, 0, .27, .90, .99, .97, .93, .93),
            (0, 0, .05, .30, .62, .87, 1., 1.)),
}


def smooth(x, a, b):
    t = max(0., min(1., (x-a)/(b-a)))
    return t*t*(3.-2.*t)


def fields(rig, body, limb, side):
    """A broad blend on the fold and a more focused one on the bony side."""
    arm = limb == 'Arm'
    lower = 'Lower' + limb + '_' + side
    pivot = rig.data.bones[lower].head_local
    sign = 1 if side == 'L' else -1
    mask = np.zeros(len(body.data.vertices), np.float32)
    relief = np.zeros((len(mask), 3), np.float32)
    for vertex in body.data.vertices:
        if vertex.co.x*sign <= 0:
            continue
        x, y, z = (vertex.co - pivot)*1000
        along, depth, lateral = (sign*x, y, z) if arm else (-z, -y, x)
        if abs(lateral) > (50 if arm else 74) or abs(depth) > (52 if arm else 77):
            continue
        length = 70 if arm else 93
        falloff = 1 - smooth(abs(along), length*.45, length)
        if not falloff:
            continue
        radius = 23 if arm else 42
        inner = smooth(-depth/radius, -.5, .87)
        mask[vertex.index] = falloff*(1 - (.13 if arm else .10)*inner)
        # Add a small ridge just distal to the elbow, a wider patellar cap
        # and a shallow crease at the back. The field travels with the skin.
        outside = smooth(depth/radius, .18, .90)
        cap = exp(-((along-(5 if arm else 3))/(15 if arm else 28))**2
                  -(lateral/(15 if arm else 27))**2)
        fold = exp(-(along/(22 if arm else 38))**2-(lateral/(21 if arm else 39))**2)
        delta = (2.2 if arm else 4.0)*outside*cap + (1.15 if arm else 2.)*inner*fold
        relief[vertex.index, 1] = (.001 if arm else -.001)*delta*falloff
        # The final smoothing pass rounds off the sides of a bent joint.
        # Restore a little width across the epicondyles, tapering along
        # the limb. Keep the inside of the crease free to compress.
        width = exp(-(along/(31 if arm else 48))**2) * falloff
        if arm:
            relief[vertex.index, 2] = .000061*lateral*width
        else:
            relief[vertex.index, 0] = .000038*lateral*width
            relief[vertex.index, 2] = -.002*cap*outside*falloff
    return lower, mask, relief


def forearm_roll(rig, body, tree):
    """Restore the narrow axis when the forearm rolls during flexion."""
    move = next(n for n in tree.nodes if n.type == 'SET_POSITION')
    offset = move.inputs['Offset']
    link = tree.links.new
    for i, side in enumerate(('L', 'R')):
        bone = 'LowerArm_' + side
        pivot = rig.data.bones[bone].head_local
        roll = np.zeros((len(body.data.vertices), 3), np.float32)
        for v in body.data.vertices:
            x, y, z = (v.co - pivot)*1000
            if abs(x) >= 70 or abs(y) >= 52 or abs(z) >= 50:
                continue
            # Avoid widening the already broad axis of the rotated ellipse.
            roll[v.index, 1] = .0016 * np.tanh(y/18) * exp(-(x/34)**2) * (1-smooth(abs(x), 42, 70))
        name = 'pc_roll_' + bone
        body.data.attributes.new(name, 'FLOAT_VECTOR', 'POINT').data.foreach_set('vector', roll.ravel())
        attr = tree.nodes.new('GeometryNodeInputNamedAttribute')
        attr.data_type = 'FLOAT_VECTOR'
        attr.inputs['Name'].default_value = name
        attr.location = (230, -1300-410*i)
        scale = tree.nodes.new('ShaderNodeVectorMath')
        scale.operation = 'SCALE'
        scale.label = '前臂旋转 · ' + side
        scale.location = (460, -1300-410*i)
        link(attr.outputs['Attribute'], scale.inputs[0])
        driver = scale.inputs['Scale'].driver_add('default_value').driver
        for axis in 'WXYZ':
            var = driver.variables.new()
            var.type, var.name = 'TRANSFORMS', axis.lower()
            target = var.targets[0]
            target.id, target.bone_target = rig, bone
            target.transform_space, target.rotation_mode = 'LOCAL_SPACE', 'QUATERNION'
            target.transform_type = 'ROT_'+axis
        # sin²(roll/2) from the axial quaternion, gated by swing.
        # The standing pose is below 23° and must remain exactly unchanged.
        driver.expression = ('min(1,max(0,(y*y/max(1e-6,w*w+y*y)-.067)*3.85))'
                             '*min(1,max(0,(x*x+z*z-.03975)*43))')
        add = tree.nodes.new('ShaderNodeVectorMath')
        add.operation = 'ADD'
        add.location = (570 + i*190, -680-200*i)
        link(offset.links[0].from_socket, add.inputs[0])
        link(scale.outputs[0], add.inputs[1])
        link(add.outputs[0], offset)


def _install_volume(rig, body):
    version = body.get('PC joint volume', 0)
    if version >= 2:
        return
    assert body.get('Hajimi mannequin fit') == 'v0.12'
    assert len(body.data.vertices) == 8421 and len(body.data.shape_keys.key_blocks) == 99
    if version == 1:
        # Upgrade saved PC rigs in place, keeping the existing modifier stack.
        for limb in ('Arm', 'Leg'):
            for side in ('L', 'R'):
                bone, _, values = fields(rig, body, limb, side)
                body.data.attributes['pc_relief_'+bone].data.foreach_set('vector', values.ravel())
        body.modifiers['PC · 屈曲过渡'].factor = POLISH
        forearm_roll(rig, body, body.modifiers['PC · 肘膝弯曲修形'].node_group)
        body['PC joint volume'] = 2
        bpy.context.view_layer.update()
        return
    skin, = [m for m in body.modifiers if m.type == 'ARMATURE']
    assert skin.object == rig and not skin.use_deform_preserve_volume
    vg = body.vertex_groups.new(name=GROUP)
    tree = bpy.data.node_groups.new('PC · 肘膝弯曲修形', 'GeometryNodeTree')
    mod = body.modifiers.new(tree.name, 'NODES')
    mod.node_group = tree
    body.modifiers.move(len(body.modifiers)-1, list(body.modifiers).index(skin))
    tree.interface.new_socket(name='Geometry', in_out='INPUT', socket_type='NodeSocketGeometry')
    tree.interface.new_socket(name='Geometry', in_out='OUTPUT', socket_type='NodeSocketGeometry')
    link = tree.links.new

    def node(kind, x, y, label=''):
        n = tree.nodes.new(kind)
        n.location = (x, y)
        n.label = label
        return n

    def field(name, values, x, y):
        vector = values.ndim == 2
        typ = 'FLOAT_VECTOR' if vector else 'FLOAT'
        attr = body.data.attributes.new(name, typ, 'POINT')
        attr.data.foreach_set('vector' if vector else 'value', values.ravel())
        n = node('GeometryNodeInputNamedAttribute', x, y, name)
        n.data_type = typ
        n.inputs['Name'].default_value = name
        return n.outputs['Attribute']

    def curve(source, values, x, y, name):
        n = node('ShaderNodeFloatCurve', x, y, name)
        n.width = 220
        c = n.mapping.curves[0]
        c.points[-1].location = (1, values[-1])
        for a, v in zip(ANGLES[1:-1], values[1:-1]):
            c.points.new(a/180, v)
        for point in c.points:
            point.handle_type = 'VECTOR'
        n.mapping.update()
        link(source, n.inputs['Value'])
        return n.outputs['Value']

    def math(a, b, op, vector, x, y):
        n = node('ShaderNodeVectorMath' if vector else 'ShaderNodeMath', x, y)
        n.operation = op
        link(a, n.inputs[0])
        link(b, n.inputs['Scale' if op == 'SCALE' else 1])
        return n.outputs[0]

    def total(parts, vector, y):
        a, b, c, d = parts
        return math(math(a, b, 'ADD', vector, 160, y),
                    math(c, d, 'ADD', vector, 160, y-200), 'ADD', vector, 350, y)

    inputs = node('NodeGroupInput', -1050, 500)
    weights, offsets = [], []
    for i, (limb, side) in enumerate([('Arm','L'),('Arm','R'),('Leg','L'),('Leg','R')]):
        bone, mask, relief = fields(rig, body, limb, side)
        label = ('肘' if limb == 'Arm' else '膝') + ' · ' + side
        y = 500-i*765
        source = node('ShaderNodeValue', -1000, y-80, label+' · 屈曲 / 180°').outputs[0]
        # Rotation about local Y is axial twist, not flexion. Use the swing
        # of the lower bone, independent of the parent or the world axes.
        driver = source.driver_add('default_value').driver
        for axis in ('X', 'Z'):
            var = driver.variables.new()
            var.type, var.name = 'TRANSFORMS', axis.lower()
            t = var.targets[0]
            t.id, t.bone_target = rig, bone
            t.transform_space, t.rotation_mode = 'LOCAL_SPACE', 'QUATERNION'
            t.transform_type = 'ROT_'+axis
        driver.expression = 'acos(max(-1,min(1,1-2*(x*x+z*z))))/pi'
        gain, shape = PROFILES[limb]
        blend = source
        if limb == 'Arm':
            # An axial roll superimposed on flexion can collapse the arm
            # even at modest bends. Fade the roll term in above the A pose.
            blend = node('ShaderNodeValue', -1210, y-170, label+' · 复合转角').outputs[0]
            compound = blend.driver_add('default_value').driver
            for axis in ('W', 'X', 'Z'):
                var = compound.variables.new()
                var.type, var.name = 'TRANSFORMS', axis.lower()
                t = var.targets[0]
                t.id, t.bone_target = rig, bone
                t.transform_space, t.rotation_mode = 'LOCAL_SPACE', 'QUATERNION'
                t.transform_type = 'ROT_'+axis
            compound.expression = ('max(acos(max(-1,min(1,1-2*(x*x+z*z)))),'
                                   'min(1.57,2*acos(min(1,abs(w))))*min(1,max(0,'
                                   '(x*x+z*z-.03975)*30)))/pi')
        weight = curve(blend, gain, -730, y, label+' 保形')
        offset = curve(source, shape, -730, y-355, label+' 骨点')
        m = field('pc_mix_'+bone, mask, -460, y)
        v = field('pc_relief_'+bone, relief, -460, y-355)
        weights.append(math(m, weight, 'MULTIPLY', False, -230, y))
        offsets.append(math(v, offset, 'SCALE', True, -230, y-355))
    store = node('GeometryNodeStoreNamedAttribute', 580, 650, GROUP)
    store.domain, store.data_type = 'POINT', 'FLOAT'
    store.inputs['Name'].default_value = vg.name
    link(inputs.outputs['Geometry'], store.inputs['Geometry'])
    link(total(weights, False, 310), store.inputs['Value'])
    move = node('GeometryNodeSetPosition', 815, 650, '肘尖与髌骨')
    link(store.outputs['Geometry'], move.inputs['Geometry'])
    link(total(offsets, True, -250), move.inputs['Offset'])
    link(move.outputs['Geometry'], node('NodeGroupOutput', 1060, 650).inputs['Geometry'])
    dq = body.modifiers.new(GROUP, 'ARMATURE')
    dq.object, dq.vertex_group = rig, vg.name
    dq.use_multi_modifier = True
    dq.use_deform_preserve_volume = True
    body.modifiers.move(len(body.modifiers)-1, list(body.modifiers).index(skin)+1)
    # Ease abrupt changes across neighboring weight loops after blending.
    polish = body.modifiers.new('PC · 屈曲过渡', 'CORRECTIVE_SMOOTH')
    polish.vertex_group = vg.name
    polish.use_only_smooth = True
    polish.iterations, polish.factor = 3, POLISH
    body.modifiers.move(len(body.modifiers)-1, list(body.modifiers).index(dq)+1)
    forearm_roll(rig, body, tree)
    body['PC joint volume'] = 2
    bpy.context.view_layer.update()


def install(rig, body):
    # Older scenes may already contain the two-pass armature stack.
    # Keep its flexion drivers and weights, then replace the simple bulge.
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    try:
        import joint_contour
    finally:
        sys.path.pop(0)
    _install_volume(rig, body)
    joint_contour.attach(rig, body)


if __name__ == '__main__':
    target = Path(sys.argv[-1]).resolve()
    if target.exists() or target.suffix != '.blend':
        raise ValueError('Provide a new .blend path')
    body = bpy.data.objects['SiroinoSotai_PC']
    install(body.find_armature(), body)
    bpy.ops.wm.save_as_mainfile(filepath=str(target), compress=True)
