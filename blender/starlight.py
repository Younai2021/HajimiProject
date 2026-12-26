"""Three floating aurora cuts, in the same Y-up space as the drawing guides."""
from math import cos, sin
import bpy
import numpy as np
from mathutils import Vector
from atelier import tint
from model_data import C, set_points, bind
from paint import material_for
from rig import channels, curve

# Centre, half-width, half-height and yaw, for the standing and pointing poses.
# Place the facets behind the head. The nearer gem then stays outside the
# cheek silhouette when turning through the three-quarter and profile views.
_GEMS = (
    ((-2.103, -.910, -2.35, .331, .410, -.082),
     (-2.113, -.911, -2.53, .331, .415,  .061)),
    (( 2.155, -.054, -1.84, .403, .499,  .073),
     ( 2.168, -.056, -1.98, .404, .499, -.051)),
    (( 1.681,-7.002, -1.05, .203, .251, -.133),
     ( 1.762,-6.756, -1.18,    0,    0, -.133)),
)

# One quarter, from the upper point to the horizontal one. The lower
# return is slightly wider. Narrow loops soften the four sharp tips.
_ARC = ((0,1),(.028,.964),(.073,.839),(.144,.651),(.202,.495),
        (.251,.377),(.308,.304),(.408,.218),(.566,.151),(.771,.094),
        (.931,.05),(.984,.024),(1,0))
# A continuous girdle, a fine ink line and the bevel on each face.
_RINGS = ((1,0),(.983,.011),(.953,.033),(.92,.079),
          (.711,.196),(.423,.317),(.18,.393),(.046,.424))

def _rgb(code):
    return np.array(tint(code)[:3])


def _mix(a,b,t):
    return a+(b-a)*min(1,max(0,t))


# Table, lower and upper facets, sampled from the tip through the curved
# waist to the side point. Each band runs in a slightly different direction.
_CUTS = (
    ('ffa7eb','f79cdb','f0c496', 'e287de','fff0f7','e3c9bc'),
    ('a7e9ec','79dcd1','a3c8be', '80bbcb','82f8e9','5fbcae'),
    ('93a4ef','7185d9','ae6bd5', '4d8cd9','6fb1ff','717fda'),
    ('efa9f2','d1a0f8','a063d1', 'be6fc6','b2b8ff','8581ed'),
)
_PALETTE = tuple(tuple(_rgb(c) for c in q) for q in _CUTS)
_AXIS = tuple(_rgb(c) for c in ('80467e','3478b1','ae9089','6252b9'))
_INK = _rgb('19172d')
_SHARDS = tuple(_rgb(c) for c in ('fff6f1','c4fff1','83d1ff','ccd6ff'))
_UNDERTONE = tuple(_rgb(c) for c in ('e981c8','329780','5265d6','9d62cc'))
_WHITE = _rgb('fffaff')


def _facet(q,t,r):
    a,b,c,d,e,f = _PALETTE[q]
    outside = _mix(_mix(a,b,t*2),c,t*2-1)
    inside = _mix(_mix(d,e,t*2),f,t*2-1)
    col = _mix(inside,outside,(r-.28)*1.41)
    if t == 0:
        col = _mix(_AXIS[int(q in (1,2))],a,.014+.641*r*r)
    elif t == 1:
        col = _mix(_AXIS[2+int(q>=2)],c,.07+.64*r)
    else:
        # Irregular slivers of reflected light on the four facets.
        ridge = .16*max(0,1-abs(t-.17)/.106)
        cut = max(0,1-abs(t-(.51+.118*r))/.166)
        flash = max(0,1-abs(r-.18-.55*t)/.234)
        line = max(0,1-abs(t-(.265 if q%2 else .75))/.121)
        col = _mix(col,_UNDERTONE[q],.338*cut+.292*line+ridge)
        col = _mix(col,_SHARDS[q],flash*(.67 if q%2 else .812))
        if t < .097:
            col = _mix(col,_AXIS[int(q in (1,2))],.48*(1-r*r))
        elif t > .91:
            col = _mix(col,_AXIS[2+int(q>=2)],.25*(1-r))
        else:
            # Short bevel highlights change width as the edge turns.
            gleam = max(0,1-abs(t+.28*r-(.56 if q%2 else .77))/.121)
            col = _mix(col,_WHITE,gleam*(.17+.16*(q==0)))
    if r >= .983:
        return _INK
    if r >= .953:
        return _mix(col,_WHITE,.24 if q in (0,2) else .115)
    return col


def _position(pose,u,v,z):
    x,y,depth,a,b,angle = pose
    return C @ Vector((x+a*(u*cos(angle)+z*sin(angle)),
                       y+b*v,depth+a*(z*cos(angle)-u*sin(angle))))


def make_stars(parent):
    """Build one editable mesh. Binding and material assignment belong to the scene."""
    points, target, colors, faces = [],[],[],[]
    steps = len(_ARC)-1
    for start,end in _GEMS:
        def vertex(x,y,z,col):
            points.append(_position(start,x,y,z))
            target.append(_position(end,x,y,z))
            colors.append((*col,1.))
            return len(points)-1

        def loop(r,h,side):
            ids = []
            for q,(sx,sy) in enumerate(((-1,1),(-1,-1),(1,-1),(1,1))):
                for j in range(steps):
                    k = steps-j if q%2 else j
                    u,v = _ARC[k]
                    t = k/steps
                    u *= 1+(-.077*sy+.007*sx)*(1-u)
                    v *= 1+.011*sx*(1-v)
                    x,y = sx*u*r+.004*(1-r),sy*v*r+.014*(1-r)
                    z = side*h*(1-.14*(1-u-v)*r)
                    ids.append(vertex(x,y,z,_facet(q,t,r)))
            return ids

        rim = loop(*_RINGS[0],1)
        for side in (1,-1):
            outer = rim
            for r,h in _RINGS[1:]:
                inner = loop(r,h,side)
                for j in range(len(inner)):
                    face = (outer[j-1],outer[j],inner[j],inner[j-1])
                    faces.append(face if side>0 else face[::-1])
                outer = inner
            top = vertex(.004,.014,side*.43,_rgb('d7ebff'))
            for j in range(len(outer)):
                face = (outer[j-1],outer[j],top)
                faces.append(face if side>0 else face[::-1])

    mesh = bpy.data.meshes.new('Stars')
    mesh.from_pydata(points,[],faces)
    mesh.update()
    ids = mesh.attributes.new('Hajimi_ID','INT','POINT')
    ids.data.foreach_set('value',np.arange(len(points),dtype=np.int32))
    rgb = mesh.color_attributes.new(name='Hajimi',type='FLOAT_COLOR',domain='POINT')
    set_points(rgb.data,colors,'color')
    obj = bpy.data.objects.new('Stars · 漂浮星',mesh)
    obj['hajimi_id'] = 'Stars'
    parent.objects.link(obj)
    obj.shape_key_add(name='Basis',from_mix=False)
    star = obj.shape_key_add(name='指星',from_mix=False)
    set_points(star.data,target)

    # Match the 31-frame rise and 35-frame release on the pointing pose.
    # The third stone converges to a single point, including its ink rim.
    def ease(t):
        u = min(1,max(0,t))
        return u*u*(3-2*u)
    values = [ease((f-461)/31)*ease((582-f)/35) for f in range(1,584)]
    tracks = channels(mesh.shape_keys,'Hajimi · Stars')
    curve(tracks,star.path_from_id('value'),0,'Stars',values)
    return obj


def mount_stars(source,parent,rig):
    obj = make_stars(parent)
    part = dict(id='Stars',name='漂浮星',anchor='root',rest=np.eye(4).flatten().tolist())
    material_for(source,part,obj,None)
    bind(obj,source,part,rig)
    source.parts['Stars'] = part
    source.info['nodes'].append(dict(name=part['name'],part=part['id'],parent=0,
                                     local=[0,0,0,0,0,0,1,1,1,1]))
    return obj
