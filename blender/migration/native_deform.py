"""Pose corrections for the native PC mesh and its v0.12 mannequin fit.

Call prepare once before the bake and adjust after solving each source pose.
The rest cage, skeleton, morph coordinates and morph values remain untouched.
"""
import math

import bpy
import numpy as np
from mathutils import Quaternion, Vector

import actions


def prepare(rig, body):
    if body.get('Siroino native motion'):
        return
    mesh = body.data
    fitted = body.get('Hajimi mannequin fit') == 'v0.12'
    bones = rig.data.bones
    if (len(mesh.vertices) != 8421 or len(mesh.polygons) != 16704
            or not mesh.shape_keys or len(mesh.shape_keys.key_blocks) != 99
            or len(bones) != 60 or 'Hand_L' not in bones or 'LowerLeg_L' not in bones):
        raise ValueError('Expected the Siroino PC topology and skeleton')
    if not fitted and (abs(bones['Hand_L'].head_local.x - .602132) > .00002
                       or abs(bones['LowerLeg_L'].head_local.z - .491942) > .00002):
        raise ValueError('Expected the uniformly scaled PC rig or the v0.12 mannequin fit')
    # Skin profiles are centred on the current shoulder, elbow, wrist and
    # individual finger joints. No reference body or exported weights used.
    actions._arm_weights(rig, body)
    _knee_weights(rig, body)
    _finger_web(body, .9 if fitted else 1.)
    _hip_flexion(body, fitted)
    if fitted:
        _underarm(body)
    body['Siroino native motion'] = True
    bpy.context.view_layer.update()


def _knee_weights(rig, body):
    """Spread the bend across the back of each knee, keeping the patella."""
    for _, suffix, sign in actions.SIDES:
        pivot = rig.data.bones['LowerLeg' + suffix].head_local
        thigh = body.vertex_groups['UpperLeg' + suffix]
        shin = body.vertex_groups['LowerLeg' + suffix]
        for v in body.data.vertices:
            x, y, z = v.co
            depth = y - pivot.y
            height = z - pivot.z
            if sign*x < 0 or abs(height) > .18 or depth < -.018:
                continue
            found = {c.group: c.weight for c in v.groups}
            a, b = found.get(thigh.index, 0.), found.get(shin.index, 0.)
            if a + b < .99:
                continue
            fade = min((depth + .018)/.050, 1.)
            width = .115 + 1.8*max(depth, 0.)
            target = (a + b)*min(max(.5 + height/width, 0.), 1.)
            change = (target - a)*fade
            if abs(change) < 1.e-7:
                continue
            for group, weight in ((thigh, a + change), (shin, b - change)):
                if weight > 1.e-7:
                    group.add([v.index], weight, 'REPLACE')
                elif group.index in found:
                    group.remove([v.index])
    body.data.update()


# A mirrored edit around the bases of the ring and little fingers. Offsets
# in millimetres are local to the native PC topology. The independent node
# modifier sits before skinning so bending a finger carries its offset along.
WEB_MM = {
    139: ( .50,-.04,-.02), 585: (-.23,-.54, .31), 126: (-.18,-.32, .10),
    649: (-.41, .43, .22), 646: (-.25, .47,-.09), 582: (-.24,-.01, .02),
    652: ( .57, .46,-.37), 655: (-.21,-.46, .14), 651: (-.12,-.30, .13),
    138: (-.01,-.23,-.04), 653: ( .01,-.33, .24), 640: ( .11, .26, .07),
    654: ( .02, .08,-.12), 580: ( .00, .29, .02), 594: ( .02,-.33, .10),
}


def _finger_web(body, scale):
    mesh=body.data
    label='PC · 指根舒展'
    field='pc_web_offset'
    delta=np.zeros((len(mesh.vertices),3),dtype=np.float32)
    left=np.array(list(WEB_MM))
    delta[left]=np.array(list(WEB_MM.values()))*(.001*scale)
    delta[left+4252]=delta[left]*[-1,1,1]
    attr=mesh.attributes.new(field,'FLOAT_VECTOR','POINT')
    attr.data.foreach_set('vector',delta.ravel())
    mod=body.modifiers.new(label,'NODES')
    tree=mod.node_group=bpy.data.node_groups.new(label,'GeometryNodeTree')
    tree.interface.new_socket(name='Geometry',in_out='INPUT',socket_type='NodeSocketGeometry')
    tree.interface.new_socket(name='Geometry',in_out='OUTPUT',socket_type='NodeSocketGeometry')
    inputs=tree.nodes.new('NodeGroupInput')
    connect=tree.links.new
    offsets=tree.nodes.new('GeometryNodeInputNamedAttribute')
    offsets.data_type='FLOAT_VECTOR'
    offsets.inputs['Name'].default_value=attr.name
    add=tree.nodes.new('GeometryNodeSetPosition')
    outputs=tree.nodes.new('NodeGroupOutput')
    inputs.location=(-520,200)
    offsets.location=(-520,0)
    add.location=(-220,200)
    outputs.location=(40,200)
    connect(inputs.outputs['Geometry'],add.inputs['Geometry'])
    connect(offsets.outputs['Attribute'],add.inputs['Offset'])
    connect(add.outputs['Geometry'],outputs.inputs['Geometry'])
    body.modifiers.move(len(body.modifiers)-1,0)


def _underarm(body):
    """Round the compressed surface at the inside of each shoulder."""
    label='PC · 腋下过渡'
    region=body.vertex_groups.new(name=label)
    for v in body.data.vertices:
        x,y,z=v.co
        w=min((abs(x)-.058)/.033,(.220-abs(x))/.046,
              (z-1.157)/.035,(1.284-z)/.033,1.)
        if w>0:region.add([v.index],w,'REPLACE')
    mod=body.modifiers.new(label,'CORRECTIVE_SMOOTH')
    mod.vertex_group=region.name
    mod.use_only_smooth=True
    mod.iterations=6
    mod.factor=.64


def _hip_flexion(body, fitted):
    # Local post-skin restoration, only on the compressed side of the fold.
    # The back of the seat, inner knees, soles and spine stay unfiltered.
    label='PC · 髋部 · 屈曲过渡'
    rig=body.find_armature()
    region=body.vertex_groups.new(name=label)
    for v in body.data.vertices:
        x,y,z=v.co
        w=min((z-.75)/.08,(1.087-z)/.075,(-y+.04)/.08,1.)
        if w>0:region.add([v.index],w,'REPLACE')
    mod=body.modifiers.new(label,'CORRECTIVE_SMOOTH')
    mod.vertex_group=region.name
    mod.use_only_smooth=True
    mod.iterations=20 if fitted else 14
    mod.factor=0.
    for i,other in enumerate(body.modifiers):
        if other.type=='SUBSURF':
            body.modifiers.move(len(body.modifiers)-1,i)
            break
    driver=mod.driver_add('factor').driver
    for key,name in [('l','UpperLeg_L'),('r','UpperLeg_R'),('s','Spine')]:
        source=driver.variables.new()
        source.type='TRANSFORMS'
        source.name=key
        t=source.targets[0]
        t.id=rig
        t.bone_target=name
        t.transform_type='ROT_X'
        t.rotation_mode='SWING_TWIST_X'
        t.transform_space='LOCAL_SPACE'
    # A small amount on a seated rest, full correction on the deep dip.
    peak = .82 if fitted else .68
    driver.expression = f'{peak} * min(1, max(0, (s - min(l, r) - 0.35) / 1.65))'


def _acrobatics(data, bones, forward):
    """Keep the tucked legs clear of the pelvis and of each other."""
    data['Chest'] = actions._limit(data['Chest'], .90)
    # Radians in local joint space. The run-up has an additional toe roll.
    limits = {'UpperLeg': 1.18 if forward else 1.27, 'LowerLeg': 1.80,
              'Foot': .83, 'Toe': .076 if forward else 1.14}
    for _, suffix, sign in actions.SIDES:
        for joint, limit in limits.items():
            key = joint + suffix
            data[key] = actions._limit(data[key], limit)
        if forward:
            hip, knee, ankle = (joint + suffix for joint in ('UpperLeg', 'LowerLeg', 'Foot'))
            v = data[hip] @ actions.DOWN
            target = actions._spread(v, sign, .105)
            data[hip] = v.rotation_difference(target) @ data[hip]
            thigh = bones[knee].head_local - bones[hip].head_local
            shin = bones[ankle].head_local - bones[knee].head_local
            span = data[hip] @ (thigh + data[knee] @ shin)
            v = span.normalized()
            target = actions._spread(v, sign, .003)
            data[hip] = v.rotation_difference(target) @ data[hip]

        # The rearward swing on takeoff must clear the shoulder blade.
        arm = 'UpperArm' + suffix
        clavicle = data['Shoulder' + suffix]
        v = clavicle @ data[arm] @ Vector((sign, 0, 0))
        limit = -1. + 1.19*actions._smooth(.42, .72, v.y)
        target = actions._spread(v, sign, limit)
        data[arm] = clavicle.inverted() @ v.rotation_difference(target) @ clavicle @ data[arm]


def adjust(p, data, bones, id):
    """Apply the applicable pose limits before keyframing and floor fitting."""
    # Both bind layouts have the same joints. In the fitted layout the
    # wrist is 516 mm from centre, compared with 602 mm in the original.
    fitted = bones['Hand_L'].head_local.x < .56
    if fitted:
        if id in ('Bow','Dance_Disco'):
            # Keep the big toes separate when the feet turn inward.
            # Pivot about the hips, leaving ankle flexion intact.
            for _, suffix, sign in actions.SIDES:
                leg='UpperLeg'+suffix
                data[leg]=Quaternion(actions.Y, -sign*(.025 if id=='Bow' else .014)) @ data[leg]
        if id in ('samba_dancing','Standard_Walk','Dance_Disco'):
            for key in ('Toe_L','Toe_R'):
                data[key]=actions._limit(data[key], .71)
        if id=='Male_Breakdance':
            for key in ('Toe_L','Toe_R'):
                data[key]=actions._limit(data[key], .46)
        elif id=='Male_Run2Flip':
            data['Chest']=actions._limit(data['Chest'], .76)
    if id in ('samba_dancing', 'Male_WaveDance', 'Dance_Disco'):
        # Match the two sides of a crossover step to the native hip width.
        for _, suffix, sign in actions.SIDES:
            hip = 'UpperLeg' + suffix
            v = data[hip] @ actions.DOWN
            target = actions._spread(v, sign, .008)
            data[hip] = v.rotation_difference(target) @ data[hip]
    if id in ('Backflip', 'Male_Run2Flip', 'Male_Breakdance'):
        _acrobatics(data, bones, id == 'Male_Run2Flip')
    if id == 'Surprised':
        # Maintain a small gap beside the curled middle finger.
        n = 'RingProximal_L'
        data[n] = Quaternion(actions.Z, .07) @ data[n]
    if not (fitted and id in ('Thinking', 'Backflip', 'Male_Breakdance', 'Happy')) and id not in (
                  'Bow', 'Dance_Hip_Hop', 'Sitting_Idle', 'Arms_Crossed_Idle',
                  'Weight_Shift_Idle', 'Salute', 'Laugh', 'Bashful',
                  'Male_WaveDance', 'Dance_Disco', 'Bboy_Uprock'):
        return
    for _, suffix, sign in actions.SIDES:
        name='UpperArm'+suffix
        elbow='LowerArm'+suffix
        shoulder='Shoulder'+suffix
        lift=data[shoulder]@data[name]@Vector((sign,0,0))
        shift=actions._clavicle_shift(bones['Hips'].head_local.z, sign, lift, fitted)
        # Work in the pelvis frame. Include the clavicle translation from
        # the bake so the estimated hand positions follow the actual rig.
        world={'Hips':(bones['Hips'].head_local.copy(),Quaternion())}
        def solve(n):
            if n not in world:
                b=bones[n]
                parent=b.parent
                head,q=solve(parent.name)
                ofs=b.head_local-parent.head_local
                if n==shoulder:ofs.x+=shift
                world[n]=head+q@ofs,q@data.get(n,Quaternion())
            return world[n]

        def steer(turn):
            # Preserve the source wrist and fingers and update forearm twist.
            base = solve(name)[1]
            data[elbow] = base.inverted() @ turn @ base @ data[elbow]
            twist = .34*actions._angle(data[elbow], 1)
            data['UpperArm_Twist' + suffix] = Quaternion(actions.X, twist)

        hip = solve('UpperLeg' + suffix)[0]
        leg = solve('LowerLeg' + suffix)[0] - hip
        root = solve(elbow)[0]
        hand = solve('Hand' + suffix)[0]
        # Shorter forearms bring a cross-body gesture closer to the ribcage.
        if fitted and id in ('Dance_Hip_Hop','Thinking','Male_WaveDance'):
            cross=actions._smooth(.21,.045,hand.x*sign) * actions._smooth(.87,1.0,hand.z)
            cross*=actions._smooth(-.295,-.177,hand.y) * actions._smooth(-.05,-.17,sign*(hand-root).x)
            if cross:
                steer(Quaternion(actions.Z,.35*sign*cross))
        if fitted and id == 'Male_WaveDance' and hand.z < .985:
            # Carry a low wrist past the raised knee during the downswing.
            v = (hand-root).normalized()
            target = actions._spread(v, sign, (.27-sign*root.x)/(hand-root).length)
            steer(Quaternion().slerp(v.rotation_difference(target), actions._smooth(.985, .91, hand.z)))
        if fitted and id=='Weight_Shift_Idle':
            v=(hand-root).normalized()
            target=actions._spread(v,sign,(.17-sign*root.x)/(hand-root).length)
            steer(v.rotation_difference(target))
            world.pop(elbow)
            world.pop('Hand'+suffix)
        if id in ('Sitting_Idle', 'Laugh'):
            # Guide the lowered wrists along the outer contour of the thighs.
            fore = hand - root
            direction = fore.normalized()
            target = actions._spread(direction, sign, (.29-sign*root.x)/fore.length)
            influence = actions._smooth(1.14, .925, hand.z)
            steer(Quaternion().slerp(direction.rotation_difference(target), influence))
            continue
        if id == 'Arms_Crossed_Idle':
            # Stagger the forearms as the character folds them together.
            steer(Quaternion(actions.Y, .47*actions._smooth(.87, 1.025, hand.z)))
            continue
        if id == 'Dance_Disco':
            v = (hand-root).normalized()
            target = actions._spread(v, sign, (.145-sign*root.x)/(hand-root).length)
            cross = actions._smooth(.90, 1.025, hand.z)
            if cross:
                steer(Quaternion().slerp(v.rotation_difference(target), cross))
        if id == 'Dance_Hip_Hop':
            cross = actions._smooth(.171, .070, sign*hand.x)*actions._smooth(-.200, -.285, hand.y)
            cross *= actions._smooth(.86, 1.045, hand.z)*actions._smooth(1.145, 1.075, root.z)
            if cross:
                steer(Quaternion(actions.X, -sign*.29*cross))

        goal=0
        # Test both ends of each final phalanx. Approximate the thigh as
        # a rounded moving envelope extending into the side of the hip.
        for digit in actions.DIGITS:
            n=digit+'Distal'+suffix
            head,q=solve(n)
            tip=head+q@(bones[n].tail_local-bones[n].head_local)
            for probe in [head,tip]:
                u=(probe-hip).dot(leg)/leg.length_squared
                local=hip+leg*max(0.,min(1.,u))
                local.z=max(local.z,min(hip.z+.072,probe.z))
                d=probe-local
                depth=math.hypot(d.y,d.z)
                reserve=(.14 if fitted and id in ('Male_WaveDance','Backflip','Male_Breakdance','Weight_Shift_Idle','Bboy_Uprock') else .126) + .004*max(0.,min(1.,-d.y/.1))
                slide=reserve-sign*d.x-.53*(depth**2)/reserve
                dt=slide*(1.-actions._smooth(.090,.180,depth)) * actions._smooth(-.03,.09,probe.x*sign)
                if dt>goal:
                    goal,tracking=dt,probe-root
        # Rotate about the elbow, keeping the wrist and finger articulation.
        if goal>0:
            unit=tracking.normalized()
            across=Vector((sign,0.,0.))
            proj=(across-unit*unit.dot(across))
            angle = min(.35, 1.1*goal/(max(.40, proj.length)*tracking.length))
            steer(Quaternion(unit.cross(across), angle))
        if fitted and id=='Bboy_Uprock' and sign==1:
            # In the low crossover lead the little finger in front of the
            # lifting thigh. Fade out once the hand passes hip level.
            sweep=actions._smooth(-.03,-.095,hand.y)*actions._smooth(1.02,.90,hand.z)
            sweep*=actions._smooth(.30,.20,hand.x)*actions._smooth(.03,.14,hand.x)
            steer(Quaternion(actions.X,-.116*sweep))
