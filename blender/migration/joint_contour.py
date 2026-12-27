"""Pose-space elbow and knee profiles for Siroino PC.
All quantities in the construction frame are measured in joint radii.
The resulting fields act before the two armature passes. They are zero
in the original stance and the bone transforms are never changed.
"""
from math import atan, sin, cos, tan, radians, exp, hypot, tanh
import bpy
import numpy as np

KNOTS = (23, 30, 45, 60, 75, 90, 105, 120, 130, 145)
PRESERVE = {
    'Arm': (0., .42, .94, .99, .97, .93, .93),
    'Leg': (0., .27, .90, .99, .97, .93, .93),
}


def ease(x, a, b):
    t = min(1., max(0., (x-a) / (b-a)))
    return t*t*(3.-2.*t)


def profile(deg, arm, d, r, t):
    """Tangent, inner depth and width in the frame halfway through a bend."""
    half = radians(deg*.5)
    c, s = cos(half), sin(half)
    inner = ease(r, -.35, .60)
    fold = ease(deg, 40, 126)
    crest = exp(-((d-(.19 if arm else .065))/(.61 if arm else .77))**2-(t/.65)**2)
    support = exp(-(d/1.4)**2)
    # Pressure falls off at the edges of the opposed pads. Transfer part
    # of the compression to the exposed sides, away from the bony face.
    pressure = ease(deg, 88, 122 if arm else 118)*(1-ease(deg,120,136))
    pad = ease(r,.08,1.01 if arm else 1.09)*(1-ease(abs(t),.33,1.14))
    flank = ease(r,-.45,.42)*ease(abs(t),.23,.94)*(1-ease(abs(d),.85,2.62))
    z = t*(1+.04*support*fold+(.048 if arm else .046)*flank*pressure)
    cap = (.048 if arm else .047)*ease(-r,.24,.94)*crest
    depth = r+(((-.042 if arm else .020)-.04*t*t)*inner*support-cap)*fold
    # Limit the shortening of the inside. The crease runs out into the
    # muscle instead of turning back towards the joint at acute angles.
    span = max(1.12 if arm else 1.25, depth*s/(c*(.54+.195*fold)))
    e = .69+.65*inner
    d *= 1+.16*inner*fold*exp(-(d/.62)**2)
    x = c*d-s*depth*tanh(d/span)
    if arm:
        # Fade into the upper and lower muscle bellies gradually.
        x += (.155-.075*ease(abs(t),.55,1.2))*d*ease(r,.1,.95)*fold*(1-ease(abs(d),.07,.95))
        x += .14*d*ease(abs(t),.72,1.19)*fold*ease(r,-.4,.33)*(1-ease(abs(d),.52,2.3))
        x += .086*d*ease(r,.68,1.12)*fold*ease(abs(d),1.64,3.3)
    if not arm:
        deep = ease(deg, 92, 120)*ease(r, .25, 1.15)
        # Keep the hamstrings and calf close through the end of the fold.
        want = c*abs(d)-s*depth
        limit = (.082+.125*exp(-(d/.45)**2))*abs(d)
        contact = .5*(want+limit+hypot(want-limit,.11))
        x += deep*ease(abs(d),.11,1.15)*((contact if d>0 else -contact)-x)
        x -= .067*d*deep*exp(-(d/1.45)**2)*ease(abs(d),.04,.48)
    y = c*depth+s*(hypot(d,e)+(s/(1+c)*depth-e)*exp(-.75*d*d))
    if arm:
        x -= .097*d*pressure*pad*ease(abs(d),.07,.67)*(1-ease(abs(d),1.9,3.48))
    else:
        x -= .029*d*pressure*pad*ease(abs(d),.38,.91)*(1-ease(abs(d),2.43,3.57))
    if deg>130:
        # Bring the paired inner profiles almost parallel at full flexion.
        x -= (.058 if arm else .046)*d*ease(r,.42,1.2)*ease(abs(d),.28,1.5)
        y += .10*ease(-r,.1,.86)*exp(-(d/.54)**2)
    return x, y, z


def warp(rig, body, limb, side):
    bone = 'Lower'+limb+'_'+side
    pivot = rig.data.bones[bone].head_local
    follow = {g.index for g in body.vertex_groups
              if g.name in (bone, 'Lower'+limb+'_Twist_'+side)}
    sign = 1 if side=='L' else -1
    arm = limb=='Arm'
    radius = 23. if arm else 42.
    mask = body.data.attributes['pc_mix_'+bone].data
    table = np.zeros((len(KNOTS),len(body.data.vertices),3),np.float32)
    for v in body.data.vertices:
        if sign*v.co.x <= 0:
            continue
        x,y,z = (v.co-pivot)*(1000./radius)
        d,r,t = (sign*x,-y,z) if arm else (-z,y,x)
        if abs(t)>2.1 or abs(r)>2.4 or abs(d)>6.65:
            continue
        influence = sum(g.weight for g in v.groups if g.group in follow)
        # Shift inner vertices toward linear compression as the volume
        # pass comes in. Leave DQS unchanged across the outer cap.
        release=ease(r,.12,.95)*(1-ease(abs(t),.32,1.15))
        mask[v.index].value *= 1.-(.22 if arm else .32)*release
        for i,deg in enumerate(KNOTS[1:],1):
            half = radians(.5*deg)
            keep = mask[v.index].value * np.interp(deg, (23,30,60,90,120,140,180), PRESERVE[limb])
            # Both transforms are complex scalars in the bend plane.
            # Invert their weighted sum to get the rest-space target.
            a = cos(half)
            b = (2*influence-1)*sin(half)
            angle = 2*atan((2*influence-1)*tan(half*.5))
            a += keep*(cos(angle)-a)
            b += keep*(sin(angle)-b)
            u,w,h = profile(deg,arm,d,r,t)
            dd = (a*u+b*w)/(a*a+b*b)-d
            dr = (a*w-b*u)/(a*a+b*b)-r
            dt = h-t
            far = ease(deg,85,120)*ease(r,.45,1.1)
            fade = 1-ease(abs(d),1.1+far*(.9 if arm else 2.35),3.9 if arm else 4.05+far*1.05)
            sidewall = ease(abs(t),.36,1.15 if arm else .97)*ease(r,-.52,.35)*(1-ease(abs(d),.56,1.6))
            fade *= 1-(.39 if arm else .46)*sidewall
            gain = fade*ease(deg,23,76)*(.56+.44*ease(deg,64,110))*radius*.001
            step = (sign*dd,-dr,dt) if arm else (dt,dr,-dd)
            table[i,v.index] = np.array(step)*gain
            # Beyond the motion library's 125 degree range, the forearm
            # and calf approach the upper limb well outside the crease.
            # Compress the opposing pads without shortening either bone.
            if deg > 130:
                start,peak,end = (2.75,4.05,5.92) if arm else (3.1,4.89,6.55)
                press = ease(abs(d),start,peak)*(1-ease(abs(d),peak,end))
                compression = (.49 if d<0 else .315) if arm else (.228 if d<0 else .52)
                press *= ease(r,.23,1.38)*compression
                table[i,v.index,1] += press*radius*(.001 if arm else -.001)
    # Diffuse only the corrective displacement to avoid sharp transitions.
    edges = np.array([tuple(e.vertices) for e in body.data.edges],np.int32)
    src,dst = np.concatenate((edges,edges[:,::-1])).T
    count = np.bincount(src,minlength=table.shape[1]).clip(1)
    for sheet in table[1:]:
        avg = np.zeros_like(sheet)
        np.add.at(avg,src,sheet[dst])
        sheet += .216*(avg/count[:,None]-sheet)
    return table


def attach(rig, body):
    if body.get('PC joint volume')==3:
        return
    if body.get('PC joint volume')!=2:
        raise ValueError('Requires the PC v2 armature stack')
    group=body.modifiers['PC · 肘膝弯曲修形'].node_group
    links=group.links
    def node(kind,x,y):
        n=group.nodes.new(kind)
        n.location=(x,y)
        return n

    for row,(limb,side) in enumerate([('Arm','L'),('Arm','R'),('Leg','L'),('Leg','R')]):
        lower='Lower'+limb+'_'+side
        label=('肘' if limb=='Arm' else '膝')+' · '+side
        angle=next(n for n in group.nodes if n.label==label+' · 屈曲 / 180°').outputs[0]
        old=next(n for n in group.nodes if n.bl_idname=='GeometryNodeInputNamedAttribute' and
                 n.inputs['Name'].default_value=='pc_relief_'+lower)
        scale=old.outputs['Attribute'].links[0].to_node
        consumers=[l.to_socket for l in scale.outputs[0].links]
        fields=warp(rig,body,limb,side)
        accumulated=None
        for i,(lo,hi) in enumerate(zip(KNOTS,KNOTS[1:])):
            name=f'pc_flex_{lower}_{hi:03d}'
            attr=body.data.attributes.new(name,'FLOAT_VECTOR','POINT')
            delta=np.ascontiguousarray(fields[i+1]-fields[i],np.float32)
            attr.data.foreach_set('vector',delta.ravel())
            y=-3400-row*850
            x=-4620+490*i
            field=node('GeometryNodeInputNamedAttribute',x,y)
            field.data_type='FLOAT_VECTOR'
            field.inputs['Name'].default_value=name
            factor=node('ShaderNodeMapRange',x,y-200)
            factor.clamp=True
            factor.inputs['From Min'].default_value=lo/180.
            factor.inputs['From Max'].default_value=hi/180.
            links.new(angle,factor.inputs['Value'])
            mul=node('ShaderNodeVectorMath',x+176,y)
            mul.label=f'{label} · {hi}°'
            mul.operation='SCALE'
            links.new(field.outputs['Attribute'],mul.inputs[0])
            links.new(factor.outputs[0],mul.inputs['Scale'])
            if accumulated is None:
                accumulated=mul.outputs[0]
            else:
                add=node('ShaderNodeVectorMath',x+340,y+200)
                add.operation='ADD'
                links.new(accumulated,add.inputs[0])
                links.new(mul.outputs[0],add.inputs[1])
                accumulated=add.outputs[0]
        for sk in consumers:
            links.new(accumulated,sk)
    body.modifiers['PC · 屈曲过渡'].factor=.148
    body['PC joint volume']=3
    body.data.update()
    bpy.context.view_layer.update()

