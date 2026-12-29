"""Continuous quad lip loops, oral cavity, upper tooth arch and tongue.

The front drawing uses a 1280-square head, with the centre at (640,568).
Keep horizontal mouth measurements relative to the facial midline.
"""
from math import pi
import numpy as np
import bpy

from model_data import C, bind, collection, set_points, transform
from paint import base_material
from facial_mesh import curve

# Half width, corner, upper lip, lower lip, upper and lower curvature,
# then depths at the corner, upper midpoint and lower midpoint.
PROFILES = {
    'Basis': (41.,748.9,757.07,757.33,2.,2., .653,.720,.7196),
    '露齿': (50.,741.,735.5,781.,1.62,1.06, .699,.758,.706),
    '圆唇': (23.,764.5,746.,780.,1.,1., .740,.777,.728),
    '招呼': (41.6,746.,741.,777.,1.46,1.18, .711,.751,.709),
    '惊讶': (15.4,758.6,739.,775.,1.,1., .739,.770,.726),
    '含羞': (27.,753.4,756.35,756.94,2.,2., .685,.722,.7216),
}
# The first three established face keys remain the animator's primary
# channels. These two correctives distinguish a greeting from a full grin,
# and a startled breath from a rounded vowel.
EXTRA = {'招呼':('露齿',.76),'惊讶':('圆唇',.64)}


def ramp(t):
    v = np.clip(t,0,1)
    return v*v*(3.-2*v)


def mix(a,b,f):
    return (1-f)*a+f*b


def line(a,profile):
    w,c,t,b,pt,pb,zc,zt,zb = PROFILES[profile]
    co,si = np.cos(a),np.sin(a)
    s = np.abs(si)
    x = w*co
    y = c+np.where(si>=0,(t-c)*s**pt,(b-c)*s**pb)
    if profile in ('Basis','含羞'):
        y += -1.09*si*np.exp(-((abs(co)-.89)/.212)**2)
    z = zc+(np.where(si>=0,zt,zb)-zc)*s**1.87
    return np.column_stack((x/320,(568-y)/320,z))


def layer(x,y,z):
    return np.column_stack((x/320,(568-y)/320,z))


def arch(r):
    """Cubic from the mouth centre to its corner with a tangent extension."""
    t = np.minimum(r,1.)
    return t*t*(1.70-.70*t)+1.30*(r-t)


def corner_roll(a):
    # Stop the pitch corrective smoothly as it enters the cheek.
    r = a*320/PROFILES['Basis'][0]
    t = np.clip((r-.88)/.24,0.,1.)
    return arch(np.minimum(r,1.12)-.12*t*t)


def under_chin(shape):
    """Keep the mouth above the jaw during the character's nod."""
    x,y,z = shape.T
    a = abs(x)
    # Resolve depth and height along the neck's 30 degree flexion.
    # A local Y falloff alone pinches both sides of the chin.
    depth = .5*(y+.65)+.8660254*z
    contour = curve(a,[(0,.047),(.026,.037),(.072,.03),(.122,.023),
                       (.172,.012),(.218,-.001),(.267,-.014),(.32,-.023),
                       (.382,-.029),(.454,-.022),(.536,-.015),(.65,0.)])
    lip = (1.-ramp((a-.158)/.182))*ramp((-y-.318)/.173)
    volume = ramp((z-.456)/.08)*ramp((y+.758)/.073)*(1.-ramp((a-.16)/.09))
    front = mix(ramp((depth-.428)/.119),1.,volume)
    turn = mix(contour,.053*lip,front)*ramp((depth-.059)/.182)*ramp((-y-.375)/.118)
    # Ease the corners when the character flexes the neck. This is a
    # single anatomical corrective, shared by lips, teeth and tongue.
    roll = corner_roll(a)
    edge = (1.-ramp((a-.13)/.074))*(1.-ramp((-y-.646)/.08))
    turn += (.012-.029*roll)*edge*ramp((-y-.47)/.064)*ramp((z-.472)/.053)
    reach = -.8660254*y+.5*z+.038*roll
    ease = (.065-.029*roll)*ramp((reach-.739)/.123)
    base = ramp((z-.676)/.063)*ramp((-y-.38)/.055)*(1.-ramp((-y-.519)/.048))
    turn = mix(turn,ease,base*edge)
    return np.column_stack((-.046*x*lip*front,.8660254*turn,-.5*turn))


def recess(x,y):
    arc = (1.-np.exp(-(x/.064)**2))*np.exp(-(x/.315)**4)
    band = ramp((-y-.465)/.108)*(1.-ramp((-y-.633)/.16))
    return .042*arc*band


def lip_depth(points,key):
    """Soft sagittal roll joining the vermilion and its surrounding skin."""
    w,c,t,b,_,_,zc,zt,_ = PROFILES[key]
    x,y,_ = points.T
    r = abs(x)*320/w
    centre = (t+b)*.5
    line_y = (568-centre+(centre-c)*r*r)/320
    z = mix(zt,zc,arch(r))
    slope = .23+.386*ramp((y-line_y+.005)/.018)*(1.-.795*ramp((r-.035)/.504))
    # The whole oral volume receives this recess in oral_arc below.
    # Compensate here so the closed seam lands on its measured profile.
    return z+slope*(y-line_y)+recess(x,y)


def oral_arc(points):
    """Round both commissures back toward the cheeks in head space.

    Sculpt the complete oral volume before extracting expression deltas.
    The same arch seats the lips, enamel and tongue. Keep the drawing's
    frontal coordinates and let the nasal ridge and chin meet it smoothly.
    """
    x,y,z = points.T
    z -= recess(x,y)*ramp((z-.196)/.25)
    return points


def lip_paint(colors, count, start):
    """Shade the visible rim and the recessed wall in lip-loop space.

    Each vertex keeps its pigment as the seam opens, including on vowels
    and tilted poses. The final quad disk belongs to the back wall.
    """
    angle = (np.arange(count)-start)*(2*pi/count)
    side, height = np.abs(np.cos(angle)), np.sin(angle)
    loops = colors[:33*count,:3].reshape(33,count,3)
    rose = np.array([1.,.55,.54])
    for j, strength in [(15,.035),(16,.079),(17,.12),(18,.10),(19,.05)]:
        loops[j] = mix(loops[j], rose, strength*(1.-.74*side[:,None]))
    # Concentrate the strongest ink at the tips of the smile. Fade the
    # centre of the lower lip into the skin rather than outlining a seam.
    for j in (20,21,22):
        outer = ramp((side-.63)/.34)
        loops[j] = mix(loops[j], [.094,.022,.03], (.42*outer)[:,None])
        loops[j] = mix(loops[j], [1.,.68,.61], (.13*ramp(-height))[:,None])
    for j in range(23,33):
        shade = .14+.29*ramp(height+.22)+.13*side
        loops[j] *= 1.-shade[:,None]*[.68,.97,.53]
    colors[33*count:,:3] *= [.78,.67,.86]


def patch(positions,faces,rgba,poses,border):
    """Sew the lip loops to the smoothed oral opening of the VRoid head."""
    from facial_mesh import cheek_depth as cheek
    count = len(border)
    if count%4:
        raise ValueError('Mouth surround must divide into four arcs')
    zips = border
    quads = faces.tolist()

    outer = positions[border]
    # Pair the samples on opposing lips exactly, including the two tips.
    # The surround is slightly denser on one side of the mouth centre line.
    start = np.argmin(abs(outer[:,1]+188/320)+(outer[:,0]<0))
    angles = (np.arange(count)-start)*(2*pi/count)
    co,si = np.cos(angles),np.sin(angles)
    theta = angles
    coat = rgba[border]
    palette = {
        'skin':np.array([.993,.96,.96,1.]),
        'rose':np.array([1.,.85,.83,1.]),
        'line':np.array([.081,.019,.019,1.]),
        'rim':np.array([.111,.018,.032,1.]),
        'inside':np.array([.495,.157,.166,1.]),
        'deep':np.array([.237,.046,.054,1.]),
    }
    color = [rgba]
    def construct(name,points):
        nonlocal zips
        first = name=='Basis'
        points_list = [points]
        n = len(points_list[0])
        def loop(p,c):
            nonlocal n,zips
            points_list.append(p)
            if first:
                ids = np.arange(n,n+count)
                quads.extend(np.column_stack((zips,np.roll(zips,-1),np.roll(ids,-1),ids)).tolist())
                zips = ids
                color.append(np.broadcast_to(c,(count,4)))
            n+=count
        edge = points[border]
        cx,cy = 63*co/320,(-188+36*si)/320
        mid = np.column_stack((cx,cy,cheek(cx,cy)))
        z0 = cheek(edge[:,0],edge[:,1])
        for f in (.138,.273,.419,.568,.701,.81,.90,1.):
            p = mix(edge,mid,f)
            p[:,2] = cheek(p[:,0],p[:,1])+(1.-ramp(f))*(edge[:,2]-z0)
            loop(p,mix(coat,palette['skin'],f))

        key = name if name in PROFILES else 'Basis'
        lip = line(angles,key)
        rest = key in ('Basis','含羞')
        if rest:
            lip[:,2] = lip_depth(lip,key)
        dz = lip[:,2]-cheek(lip[:,0],lip[:,1])
        # At a raised mouth corner the tangent of the upper lip flattens.
        # Approach the commissure from the side to keep cheek quads from
        # turning under it when the full grin reaches its apex.
        corner = (756-PROFILES[key][1])/320 * co**6
        mark = ramp((abs(co)-.12)/.838)[:,None]
        blush = mix(palette['skin'],palette['rose'],.18+.4*mark)
        line_tint = mix(np.array([.623,.307,.284,1.]),palette['line'],mark)
        inner_tint = mix(np.array([.448,.185,.187,1.]),palette['line'],mark**.8)
        for f in (.11,.228,.347,.461,.562,.653,.743,.819,.877,.924,.954,.975,.992,1.):
            p = mix(mid,lip,f)
            if rest:
                # Evaluate the smile at the evolving horizontal coordinate.
                # Blending to its final height too early folds the lower
                # lip through its upper neighbour at the commissures.
                w,c,t,b,*_ = PROFILES[key]
                h = ((t+b)*.5-c)/320
                dx = (p[:,0]*320/w)**2-co**2
                p[:,1] += f*h*(dx*(.76+.24*f))
            else:
                p[:,1] += corner*(1-f)*ramp(f)
            p[:,2] = cheek(p[:,0],p[:,1])+ramp(f)*dz
            if rest:
                p[:,2] = mix(p[:,2],lip_depth(p,key),ramp((f-.24)/.68))
            p[:,2] += .0024*np.exp(-((f-.88)/.091)**2)*abs(si)
            light = mix(palette['skin'],blush,ramp((f-.62)/.32))
            rim = mix(light,line_tint,ramp((f-.953+.044*mark)/(.044+.043*mark)))
            loop(p,rim)

        # The return edge turns under the lip, then opens out into a
        # recessed chamber. Its back is filled by one transfinite quad disk.
        inner = lip.copy()
        inner[:,0] *= .982
        inner[:,1] = mix(inner[:,1],(568-PROFILES[key][1])/320,.049)
        if rest:
            # Lips nearly meet behind the vermilion. Keep the narrow return
            # separate so even the closed smile remains a manifold surface.
            _,c,t,b,pt,pb,*_ = PROFILES[key]
            midline = c+.5*((t-c)*abs(si)**pt+(b-c)*abs(si)**pb)
            return_line = 568-midline-.453*abs(si)+.167*si*co**4
            inner[:,1] = mix(lip[:,1],return_line/320,.685)
        inner[:,2] -= .0044
        loop(inner,inner_tint)
        deep = layer(57*co,756-37.5*si,.584-.005*co*co)
        # Give the upper tooth roots room behind the vermilion while
        # keeping the lower wall clear of the chin on rounded vowels.
        opening = .52-.24*np.maximum(si,0.)
        for f in (.045,.134,.312,.54,.75,1.):
            p = mix(inner,deep,f**.81)
            p[:,1] = mix(inner[:,1],deep[:,1],f**opening)
            p[:,2] = mix(inner[:,2],deep[:,2],f**.68)
            shade = mix(palette['rim'],palette['inside'],ramp(f*4.5))
            loop(p,mix(shade,palette['deep'],ramp((f-.27)/.68)))
        cap = layer(44*np.cos(theta),756-26*np.sin(theta),np.full(count,.554))
        for f in (.26,.5,.761,1.):
            loop(mix(deep,cap,f),palette['deep'])

        width = count//4
        inside = np.empty((width+1,width+1),dtype=int)
        around = zips.reshape(4,width)
        inside[0,:width],inside[:width,width],inside[width,:0:-1],inside[:0:-1,0] = around
        inside[1:width,1:width] = n+np.arange((width-1)**2).reshape(width-1,width-1)
        if first:
            a,b = inside[:-1,:-1],inside[:-1,1:]
            d,c = inside[1:,:-1],inside[1:,1:]
            quads.extend(np.stack((a,b,c,d),axis=2).reshape(-1,4).tolist())
            color.append(np.broadcast_to(palette['deep'],((width-1)**2,4)))
        u,v = np.meshgrid(*(2*np.arange(1,width)/width-1,)*2)
        u,v = u.ravel(),v.ravel()
        x = np.sin(u*pi/4)+u*(np.cos(v*pi/4)-np.cos(pi/4))
        y = np.sin(v*pi/4)+v*(np.cos(u*pi/4)-np.cos(pi/4))
        rot = theta[0]+3*pi/4
        dx,dy = x*np.cos(rot)-y*np.sin(rot),x*np.sin(rot)+y*np.cos(rot)
        points_list.append(layer(44*dx,756-26*dy,.538+.016*(x*x+y*y)))
        return np.vstack(points_list)

    vertices = construct('Basis',positions)
    downward = under_chin(vertices)
    oral_arc(vertices)
    keys = {name:oral_arc(construct(name,positions+delta))-vertices for name,delta in poses}
    for name,(reference,factor) in EXTRA.items():
        keys[name] = oral_arc(construct(name,positions))-vertices-factor*keys[reference]
        keys[name][:len(positions)] = 0.
    keys['含羞'] = oral_arc(construct('含羞',positions))-vertices
    keys['俯唇'] = downward
    # The raised-chin pose softens only the upper lip surround.
    # Keep the maxillary arch fixed to the upper jaw.
    x,y,z = vertices.T
    roll = corner_roll(abs(x))
    edge = (1.-ramp((abs(x)-.137)/.089))*ramp((-y-.45)/.078)
    upper = ramp((y+.636-.025*roll)/.046)
    keys['抬颌'][:,1] += .0285*roll*edge*upper*ramp((z-.538)/.084)
    paint = np.vstack(color)
    lip_paint(paint[len(positions):], count, start)
    return vertices,np.asarray(quads,np.int32),paint,keys


def section(u,v):
    """Horizontal poles, with closed caps and a shared meridian."""
    j,i = np.mgrid[1:u,0:v]
    p = pi*j.ravel()/u
    q = 2*pi*i.ravel()/v
    x = np.r_[-1.,-np.cos(p),1.]
    y = np.r_[0.,np.sin(p)*np.cos(q),0.]
    z = np.r_[0.,np.sin(p)*np.sin(q),0.]
    f = []
    for k in range(v):
        l = (k+1)%v
        f.append((0,k+1,l+1))
        for h in range(u-2):
            a = 1+h*v
            f.append((a+k,a+k+v,a+l+v,a+l))
        f.append((len(x)-1,len(x)-1-v+l,len(x)-1-v+k))
    return x,y,z,f


def elements(part):
    """A bowed enamel ridge and a wider, gently cupped tongue. Their
    silhouettes change with the opening, independent of the skin UVs."""
    x,y,z,f = section(48,32)
    enamel = part=='Teeth'
    if enamel:
        sheen = (ramp(.99-x*x)*(.68+.32*ramp(z)))[:,None]
        tint = mix(np.array([.645,.371,.362]),np.array([1.,.961,.939]),sheen)
        tint *= 1-.42*ramp((y[:,None]-.77)/.23)
        # Shade the tooth roots and outer corners under the upper lip.
        tint *= 1.-ramp((.33-y[:,None])/.87)*[.17,.24,.19]
        tint *= 1.-ramp((abs(x[:,None])-.47)/.53)*[.12,.16,.13]
    else:
        light = (.29+.48*ramp(z)+.23*ramp(y+.25))[:,None]
        tint = mix(np.array([.393,.066,.095]),np.array([1.,.39,.369]),light)
        dimple = np.exp(-((x/.135)**2+((y+.65)/.46)**2))
        tint *= 1.-dimple[:,None]*np.array([.032,.127,.059])
        rim = (ramp((y-.47)/.17)*(1.-ramp((y-.83)/.18)))[:,None]
        tint = mix(tint,np.array([1.,.499,.419]),.28*rim)
        tint *= 1.-ramp((.11-y[:,None])/.94)*[.27,.39,.24]
        groove = np.exp(-((x/.075)**2+((y+.18)/.40)**2))
        tint *= 1.-groove[:,None]*[.06,.15,.09]
        glint = np.exp(-(((x+.33)/.14)**2+((y-.30+.26*x*x)/.081)**2))
        tint = mix(tint, [1.,.79,.68], (.49*glint*ramp(z))[:,None])
    def shape(name):
        w,c,t,b,pt,pb,zc,zt,zb = PROFILES[name]
        h = b-t
        rest = name in ('Basis','含羞')
        if enamel:
            if rest:
                return layer(13*x,737+2.24*y,.627-.006*x*x+.004*z)
            if name=='惊讶':
                return layer(8*x,730.25+1.39*y,.711-.004*x*x+.0035*z)
            # Round the incisal edge and seat the root under the gum.
            r = .73 if name!='圆唇' else .58
            return layer(w*r*x,t+h*(.024+.172*y+.032*x*x),
                         zt-.049-.012*x*x+.009*z)
        if rest:
            return layer(18*x,765+6*y,.631-.011*x*x+.011*z)
        if name in ('圆唇','惊讶'):
            return layer(.838*w*x,t+h*(.653-.04*x*x+.312*y),
                         .695-.009*y+.004*x*x+.012*z)
        return layer(.86*w*x,t+h*(.659-.061*x*x+.319*y),
                     zb-.056-.010*x*x+.011*z-.006*y*y)
    neutral = shape('Basis')
    downward = under_chin(neutral)
    downward[:,1] -= (.005+.012*x*x if enamel else .011)
    oral_arc(neutral)
    keys = {name:oral_arc(shape(name))-neutral for name in PROFILES if name!='Basis'}
    for name,(ref,amount) in EXTRA.items():
        keys[name] -= amount*keys[ref]
    keys['俯唇'] = downward
    return neutral,f,np.column_stack((tint,np.ones(len(tint)))),keys


def mouth_parts(source,rig,parent):
    group = collection('Mouth · 口部',parent)
    result = {}
    for key,label in [('Teeth','上齿弓'),('Tongue','舌面')]:
        p,f,rgba,shapes = elements(key)
        geo = bpy.data.meshes.new(key)
        geo.from_pydata(transform(p,C).tolist(),[],f)
        geo.update()
        geo.polygons.foreach_set('use_smooth',np.ones(len(f),dtype=bool))
        attr = geo.color_attributes.new(name='Hajimi',type='FLOAT_COLOR',domain='POINT')
        set_points(attr.data,rgba,'color')
        obj = bpy.data.objects.new(key+' · '+label,geo)
        obj['portrait_id'] = key
        group.objects.link(obj)
        mat,tree,emission = base_material(obj.name+' · Color')
        color = tree.nodes.new('ShaderNodeVertexColor')
        color.layer_name = 'Hajimi'
        tree.links.new(color.outputs['Color'],emission)
        geo.materials.append(mat)
        obj.shape_key_add(name='Basis',from_mix=False)
        for name,d in shapes.items():
            sk = obj.shape_key_add(name=name,from_mix=False)
            set_points(sk.data,transform(p+d,C))
        bind(obj,source,{'anchor':'head'},rig)
        result[key] = obj
    return result
