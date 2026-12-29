"""Hajimi's editable VRoid-derived head, in the local space of the rig."""
from math import pi, sin, cos

import bpy
import numpy as np

from model_data import C, set_points, transform
from mouth import patch
from facial_mesh import chin_lift, retarget
from vroid import Base


def _ramp(t):
    t = np.clip(t, 0., 1.)
    return t*t*(3-2*t)


def _oval(x, y, width, height):
    return np.exp(-((x/width)**2+(y/height)**2))


def complexion(base):
    x,y,z = base.T
    a = abs(x)
    c = z/np.maximum(.001,np.hypot(x,z))
    mask = _ramp((z-.09)/.28)

    orbit = _oval(a-.341, y+.147, .207, .154)
    cheek = _oval(a-.396, y+.358, .216, .127)
    jaw = _oval(a-.301, y+.499, .199, .132)
    wings = _oval(a-.074, y+.419, .042, .044)
    lip = y+.588-.024*(x/.128)**2
    upper = _oval(x, lip-.046, .149, .037)
    dimple = _oval(a-.131, y+.564, .037, .036)

    # Linear colour in the same space as the skin material. Keep the centre
    # luminous and tint the turn under the cheek and the reflected neck shade.
    side = _ramp((.77-c)/.62)
    under = _ramp((-y-.375)/.28)*_ramp((.68-z-.56*a)/.48)
    warm = mask*(.048*orbit + .019*cheek + .021*jaw + .038*wings
                 + .021*upper + .033*dimple + .065*_ramp((y-.16)/.56)
                 + .040*_oval(x, y+.654, .125, .028))
    tint = np.stack((1-.08*warm-.045*side-.136*under,
                     1-warm-.132*side-.313*under,
                     1-.83*warm-.112*side-.282*under,
                     np.ones_like(x)), axis=1)
    return tint


def skin_uv(base,faces):
    """Continuous signed projection over the brow, nose and lips.

    The VRoid midline zigzags between the two halves of the nose. Reflecting
    whole triangles folds part of the pigment back onto the opposite cheek.
    The only discontinuity we need is along the back of the skull.
    """
    x,y,z = base[faces].transpose(2,0,1)
    back = np.where(x.sum(axis=1,keepdims=True)<0.,-.975,.975)
    u = x+(back-x)*_ramp((.116-z)/.64)
    return np.stack((.5+.5*u,np.clip(.5+.5*y,.001,.999)),axis=-1)


def _poses(base):
    x, y, z = base.T
    a = abs(x)
    front = _ramp((z-.20)/.35)*_ramp((-y-.32)/.09)
    lips = front*_oval(x, y+.579, .180, .082)
    corners = front*_oval(a-.130, y+.566, .088, .060)
    jaw = front*_oval(x, y+.814, .280, .132)
    lift = front*_oval(x, y+.542, .179, .053)
    yield '露齿', np.column_stack((.092*x*lips, .016*lift+.013*corners-.012*jaw,
                                  -.018*corners-.009*lips-.008*jaw))
    # The narrow central curl keeps a sliver of the opening visible in profile.
    pucker = front*_oval(x, y+.604, .074, .079)
    yield '圆唇', np.column_stack((-.119*x*lips, -.005*(lips+jaw),
                                  .044*pucker-.006*corners))

    # The underside seen from below follows the drawn 25-degree silhouette.
    # Limit the corrective shape below the orbital rim, leaving eye anchors fixed.
    pitch = 25*pi/180
    height = .65-(y+.65)*cos(pitch)-z*sin(pitch)
    turn = .43-z
    contour = .607-.431*(np.hypot(x,.064)-.064)-.157*x*x-.059*(turn+np.hypot(turn,.046))
    d = height-contour
    # Integrate a smoothstep across the outline instead of using a hard
    # cut. This also tucks the sides of the jaw under the swept hairstyle.
    margin = .104
    s = np.clip((d+margin)/(2*margin), 0., 1.)
    tuck = .954*(margin*s**3*(2-s) + np.maximum(d-margin, 0.))/cos(pitch)
    yield '抬颌', np.column_stack((x*0., tuck, x*0.))


def make_head(group,source=None):
    """The primary mesh is the .vrm, fitted once during authoring."""
    source = source or Base()
    base,faces,borders,native_ids = retarget(source)
    skin_count = len(base)
    base,faces,rgba,poses = patch(base,faces,complexion(base),_poses(base),borders[2])
    # Apply the same rest offset to every pose, outside the lip rig.
    base[:skin_count,1] += chin_lift(base[:skin_count])
    for values in poses.values():
        values[np.r_[borders[0],borders[1]]] = 0.
    geo = bpy.data.meshes.new('Face')
    geo.from_pydata(transform(base,C).tolist(), [], faces.tolist())
    geo.update()
    geo.polygons.foreach_set('use_smooth', np.ones(len(faces), dtype=np.bool_))
    obj = bpy.data.objects.new('Face · 面部', geo)
    group.objects.link(obj)
    obj['hajimi_id'] = 'Face'
    obj['VRoid source'] = source.path.name
    obj['VRoid control points'] = len(native_ids)
    # Retain the native vertex indices for local editing and motion transfer.
    labels = np.full(len(base),-1,dtype=np.int32)
    labels[:len(native_ids)] = native_ids
    geo.attributes.new('VRoid_ID','INT','POINT').data.foreach_set('value',labels)
    def region(name,index):
        group = obj.vertex_groups.new(name=name)
        group.add(np.asarray(index).tolist(),1.,'REPLACE')
    region('素体 · 原始控制点',np.arange(len(native_ids)))
    region('眼眶.L',borders[0])
    region('眼眶.R',borders[1])
    region('唇缘',borders[2])
    region('唇与口腔',np.arange(skin_count,len(base)))
    ids = geo.attributes.new('Hajimi_ID', 'INT', 'POINT')
    ids.data.foreach_set('value', np.arange(len(base), dtype=np.int32))
    colors = geo.color_attributes.new(name='Hajimi', type='FLOAT_COLOR', domain='POINT')
    set_points(colors.data, rgba, 'color')
    tex = geo.uv_layers.new(name='UVMap', do_init=False)
    set_points(tex.data,skin_uv(base,faces),'uv')
    obj.shape_key_add(name='Basis', from_mix=False)
    for name, delta in poses.items():
        key = obj.shape_key_add(name=name, from_mix=False)
        set_points(key.data, transform(base+delta,C))
    return obj
