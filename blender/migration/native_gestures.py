"""Point and Apose on the Siroino PC rig, in actions._pose rotation space.

Axes are Blender world axes in the rest pose. The baker handles conversion
to bone axes, the clavicle shifts, root translation and sole contact.
"""
from functools import lru_cache
from math import atan2, radians

from mathutils import Matrix, Quaternion, Vector

if __package__:
    from . import actions
else:
    import actions

X, Y, Z = actions.X, actions.Y, actions.Z


@lru_cache(maxsize=1)
def _idle():
    _, sample = actions._read(actions._folder() / 'Male_Idle.vrma')
    return sample(0.)


def _fingers(out, bones, suffix, sign, point):
    for i, digit in enumerate(actions.DIGITS):
        for j, segment in enumerate(actions.PHALANGES):
            key = digit + segment + suffix
            if digit == 'Thumb':
                turn = (-.19, .02, .01)[j] if point else (0., .1, .05)[j]
                bend = (-.11, .10, .06)[j] if point else (.09, .08, .12)[j]
            else:
                # Neutralize the native knuckle splay before setting the
                # fan. Keep the pointing index straight and curl digits 3-5.
                direction = bones[key].tail_local - bones[key].head_local
                splay = (-.10, -.019, .024, .194)[i]
                turn = splay - atan2(direction.y, sign * direction.x) if j == 0 else 0.
                if point:
                    bend = (-.04, .01, .01)[j] if i == 0 else (.88, 1.015, .74)[j]
                else:
                    bend = (.08, .08, .04)[j]
            out[key] = Quaternion(Z, sign * turn) @ Quaternion(Y, sign * bend)


def _frame(x, y_hint):
    z = x.cross(y_hint).normalized()
    return Matrix((x, z.cross(x), z)).transposed().to_quaternion()


def _arm(out, bones, suffix, sign, chest, upper, fore, hand, palm_edge):
    # The elbow folds toward -Y in the PC bind pose. Fit that hinge to the
    # plane of the two arm segments and share the palm roll with the forearm.
    axis = sign * Vector(upper).normalized()
    u = _frame(axis, -Vector(fore))
    f = (sign * axis).rotation_difference(Vector(fore)) @ u
    h = _frame(sign * Vector(hand).normalized(), Vector(palm_edge))
    f = f @ Quaternion(X, .38 * actions._angle(f.inverted() @ h, 1))
    shoulder = Quaternion(Z, -.1 * sign) @ Quaternion(Y, .13 * sign)
    out['Shoulder' + suffix] = shoulder
    out['UpperArm' + suffix] = (chest @ shoulder).inverted() @ u
    out['LowerArm' + suffix] = u.inverted() @ f
    out['Hand' + suffix] = f.inverted() @ h
    out['UpperArm_Twist' + suffix] = Quaternion(X, .34 * actions._angle(out['LowerArm' + suffix], 1))
    out['LowerArm_Twist' + suffix] = Quaternion(X, .62 * actions._angle(out['Hand' + suffix], 1))
    _fingers(out, bones, suffix, sign, True)


def _point(out, bones):
    # Preserve the world headings of the original Point at frame 515.
    # Share its torso and head tilt across the extra PC spine and neck joints.
    pelvis = Quaternion((.9608, -.1085, .0019, -.2553)).normalized()
    chest = Quaternion((.9480, -.1727, .0527, -.2623)).normalized()
    head = Quaternion((.9832, -.0579, -.1650, -.0524)).normalized()
    spine = pelvis.slerp(chest, .46)
    neck = chest.slerp(head, .43)
    out.update(Hips=pelvis, Spine=pelvis.inverted() @ spine, Chest=spine.inverted() @ chest,
               Neck=chest.inverted() @ neck, Head=neck.inverted() @ head)

    # World directions fitted to the PC limb lengths. The left index reaches
    # across the image, the right index stops just in front of the cheek.
    _arm(out, bones, '_L', 1, chest, (.21, -.39, -.89), (.52, -.65, .55),
         (.99, -.12, .04), (0, .05, -1))
    # The mannequin fit shortens both arm segments. Reach a little farther
    # forward to leave an air gap between the index finger and the cheek.
    reach = -.315 if bones['Hand_L'].head_local.x < .55 else -.211
    _arm(out, bones, '_R', -1, chest, (-.60, -.578, -.578), (.403, reach, .873),
         (.845, .30, .421), (.35, -.63, -.51))

    for _, suffix, sign in actions.SIDES:
        if sign == 1:
            # The lifted knee hinges in a single plane in front of the
            # supporting thigh. The shin continues into a pointed foot.
            plane = Quaternion(Z, -.69) @ Quaternion(Y, -.13)
            thigh = plane @ Quaternion(X, -.675)
            shin = plane @ Quaternion(X, .735)
            foot = Quaternion(Z, -.54) @ Quaternion(Y, -.17) @ Quaternion(X, .874)
        else:
            thigh = Quaternion(Z, -.48) @ Quaternion(Y, -.05) @ Quaternion(X, -.07)
            shin = Quaternion(Z, -.4) @ Quaternion(Y, -.01) @ Quaternion(X, .09)
            foot = Quaternion(Z, -.19)
        out['UpperLeg' + suffix] = pelvis.inverted() @ thigh
        out['LowerLeg' + suffix] = thigh.inverted() @ shin
        out['Foot' + suffix] = shin.inverted() @ foot


def _mannequin_arm(out, suffix, sign):
    # Fit the projected wrist centres to about (+/-263, 913) mm in the front
    # reference, including the baker's clavicle translation. Ease the
    # forearm roll into the hand to display the fingers in a shallow fan.
    shoulder = Quaternion(Z, sign * .26) @ Quaternion(Y, -sign * radians(3.4))
    upper = Quaternion(X, .065) @ Quaternion(Y, sign * radians(72.6)) @ Quaternion(X, -.16)
    lower = Quaternion(X, -.312) @ Quaternion(Y, sign * radians(63.5)) @ Quaternion(X, .88)
    hand = Quaternion(X, -.22) @ Quaternion(Y, sign * radians(53.5)) @ Quaternion(X, 1.23)
    out['Shoulder' + suffix] = shoulder
    out['UpperArm' + suffix] = shoulder.inverted() @ upper
    out['LowerArm' + suffix] = upper.inverted() @ lower
    out['Hand' + suffix] = lower.inverted() @ hand
    out['UpperArm_Twist' + suffix] = Quaternion(X, .269)
    out['LowerArm_Twist' + suffix] = Quaternion(X, .329)


def _apose(out, bones):
    fitted = bones['Hand_L'].head_local.x < .55
    for _, suffix, sign in actions.SIDES:
        if fitted:
            _mannequin_arm(out, suffix, sign)
        else:
            out['Shoulder' + suffix] = Quaternion(Y, sign * radians(7))
            out['UpperArm' + suffix] = Quaternion(Y, sign * radians(49))
            out['LowerArm' + suffix] = Quaternion(Z, -sign * radians(6))
            out['Hand' + suffix] = Quaternion(Y, -sign * radians(2))
        _fingers(out, bones, suffix, sign, False)
        if fitted:
            # Tuck the thumb toward the index without hiding its tip. Set
            # the finger fan independently of the forearm's axial roll.
            for digit, turn in zip(actions.DIGITS[:4], (.171, .118, .172, -.037)):
                key = digit + 'Proximal' + suffix
                out[key] = Quaternion(Z, sign * turn) @ out[key]
            out['ThumbIntermediate' + suffix] = Quaternion(Z, sign * .066) @ Quaternion(Y, sign * .02)
            out['ThumbProximal' + suffix] = Quaternion(Z, sign * .342) @ Quaternion(Y, -sign * .025)


def pose_at(name, t, bones):
    """Return the Male_Idle start at weight 0 and the full PC gesture at 1."""
    idle = actions._pose(_idle(), bones, 'Male_Idle')
    target = dict.fromkeys(idle, Quaternion())
    {'Point': _point, 'Apose': _apose}[name](target, bones)
    pose = {key: q.slerp(target[key], t) for key, q in idle.items()}
    if name == 'Point':
        # Lead the right elbow out before lifting the pointing hand. This
        # lets the thumb clear the thigh with the shorter clavicle travel.
        arc = .052 * actions._smooth(0., .09, t) * actions._smooth(.28, .13, t)
        shoulder = pose['Shoulder_R']
        pose['UpperArm_R'] = shoulder.inverted() @ Quaternion(Y, arc) @ shoulder @ pose['UpperArm_R']
        # Delay pointing the toes until the knee has lifted. This keeps
        # the right foot bearing weight throughout the transition.
        pose['Foot_L'] = pose['Foot_L'] @ Quaternion(X, -.32 * t * (1. - t))
    return pose
