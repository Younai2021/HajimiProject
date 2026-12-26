"""Presentation cameras, an editable outline pass and packed drawing guides."""
from pathlib import Path
from math import pi, radians, sin, cos
import bpy
from mathutils import Vector, Quaternion
from model_data import C, SCALE, collection
from paint import packed_image


def backdrop(scene):
    world = bpy.data.worlds.new('Hajimi · Dawn')
    scene.world = world
    world.color = (.74,.75,1.)
    world.use_nodes = True
    tree = world.node_tree
    tree.nodes.clear()
    def node(name,x):
        n = tree.nodes.new('ShaderNode'+name)
        n.location = x,0
        return n
    coords = node('TexCoord',-840)
    split = node('SeparateXYZ',-610)
    colors = node('ValToRGB',-390)
    ramp = colors.color_ramp
    ramp.interpolation = 'EASE'
    ramp.elements[0].color = (1,.757,.879,1)
    ramp.elements[1].color = (.606,.733,1.,1)
    ramp.elements.new(.53).color = (.909,.876,1.,1)
    background = node('Background',-65)
    output = node('OutputWorld',200)
    tree.links.new(coords.outputs['Window'],split.inputs[0])
    tree.links.new(split.outputs['Y'],colors.inputs[0])
    tree.links.new(colors.outputs[0],background.inputs[0])
    tree.links.new(background.outputs[0],output.inputs[0])


class Nodes:
    """Lay out small, editable compositor groups by signal flow."""
    def __init__(self, label, inputs=(), outputs=('Image',), shader=False):
        self.tree = bpy.data.node_groups.new('Hajimi · '+label, 'ShaderNodeTree' if shader else 'CompositorNodeTree')
        for names, mode in ((inputs,'INPUT'),(outputs,'OUTPUT')):
            for name in names:
                kind = 'Color' if name in ('Image','Film','Light','Packed','Color','Glaze','Base') else 'Float'
                self.tree.interface.new_socket(name=name,in_out=mode,socket_type='NodeSocket'+kind)
        if inputs:
            self.src = self.node('NodeGroupInput').outputs

    def node(self, name, *values, label=''):
        n = self.tree.nodes.new(name if isinstance(name,str) else 'CompositorNodeGroup')
        if not isinstance(name,str):
            n.node_tree = name.tree
        if label:
            n.label = label
        for i,v in enumerate(values):
            if v is None:
                continue
            if isinstance(v,bpy.types.NodeSocket):
                self.tree.links.new(v,n.inputs[i])
            else:
                n.inputs[i].default_value = v
        n.select = False
        return n

    def op(self, operation, a, b=None, c=None, clamp=False):
        n = self.node('ShaderNodeMath',a,b,c)
        n.operation = operation
        n.use_clamp = clamp
        return n.outputs[0]

    def smooth(self, a, low, high):
        n = self.node('ShaderNodeMapRange',a,low,high)
        n.interpolation_type='SMOOTHSTEP'
        return n.outputs[0]

    def mix(self, factor, a, b):
        n = self.node('ShaderNodeMix',factor,None,None,None,None,None,a,b)
        n.data_type='RGBA'
        return n.outputs[2]

    def done(self, *outputs):
        self.node('NodeGroupOutput',*outputs)
        columns = {}
        for n in self.tree.nodes:
            x = max((link.from_node.location.x+210 for socket in n.inputs for link in socket.links), default=0)
            n.location = x,columns.get(x,0)
            n.hide = n.type in ('MATH','VECT_MATH','MAP_RANGE')
            columns[x] = n.location.y-(80 if n.hide else 275)
        return self


def color_signal():
    """Isolate warm pigment, not the background or the white of the eye."""
    g = Nodes('Pigment',('Light','Depth','Mist','Visible','Optical'),('Packed','Warm'))
    op = g.op
    light,z,mist,primary,mask = g.src[:5]
    r,green,b = g.node('CompositorNodeSeparateColor',light).outputs[:3]
    tone = op('MULTIPLY',g.smooth(r,.49,.83),g.smooth(op('SUBTRACT',r,green),.04,.179))
    warm = op('MULTIPLY',tone,g.smooth(op('SUBTRACT',green,b),-.056,.039))
    coverage = op('SUBTRACT',1,mist)
    # Reconstruct the mean surface distance in camera space. World
    # samples contribute 1 to both the linear mist pass and the sky AOV.
    geom = op('DIVIDE',op('SUBTRACT',z,mist),coverage)
    distance = op('MULTIPLY_ADD',op('LESS_THAN',coverage,.005),30.,op('MULTIPLY',geom,12.))
    corrected = op('SUBTRACT',op('MINIMUM',primary,30.),distance)
    distance = op('MULTIPLY_ADD',op('GREATER_THAN',mask,.001),corrected,distance)
    continuity = op('MULTIPLY',warm,op('MULTIPLY_ADD',green,1.18,.04,clamp=True))
    packed = g.node('CompositorNodeCombineColor',distance,coverage,continuity)
    return g.done(packed.outputs[0],warm)


def adjacent():
    """Trace only the nearer lip of a depth discontinuity."""
    g = Nodes('Neighbour',('Packed','Warm','Cutoff','X','Y'),('Edge','Occlusion','Coverage'))
    op = g.op
    packed,warm,limit,x,y = g.src[:5]
    def difference(distance):
        tap = g.node('CompositorNodeTranslate',packed,op('MULTIPLY',distance,x),
                     op('MULTIPLY',distance,y),'Nearest','Extend','Extend')
        delta = g.node('ShaderNodeVectorMath',packed,tap.outputs[0])
        delta.operation = 'SUBTRACT'
        return g.node('ShaderNodeSeparateXYZ',delta.outputs[0]).outputs[:3]
    z,cov,tint = difference(1)
    ahead = difference(2)[0]
    behind = difference(-1)[0]
    # Share a fractional contour between its two samples. The native
    # depth pass alone has only one visibility sample per pixel.
    change = op('SUBTRACT',z,ahead)
    adjacent = op('MAXIMUM',0.,op('MAXIMUM',change,behind))
    fraction = op('DIVIDE',z,op('SUBTRACT',z,op('MULTIPLY',adjacent,g.smooth(adjacent,8.,4.))),clamp=True)
    # A crease on the same patch of skin should stay warm and faint.
    similar = op('MULTIPLY',warm,g.smooth(op('ABSOLUTE',tint),.288,.052))
    far = op('ABSOLUTE',z)
    blend = op('MULTIPLY',similar,g.smooth(far,.41*SCALE,.14*SCALE))
    weight = op('MULTIPLY',g.smooth(far,8.,4.),op('MULTIPLY_ADD',blend,-.793,1.))
    edge = op('MULTIPLY',fraction,g.smooth(op('DIVIDE',z,limit),-.48,-1.24))
    shade = g.smooth(z,.09*SCALE,.38*SCALE)
    return g.done(op('MULTIPLY',weight,edge),op('MULTIPLY',weight,shade),cov)


def stroke():
    g = Nodes('Line weight',('Packed','Warm','Cutoff','Mist'),('Opacity',))
    op = g.op
    tap = adjacent()
    packed,warm,limit,mist = g.src[:4]
    sides = [g.node(tap,packed,warm,limit,x,y,label=label).outputs
             for label,x,y in (('East',1,0),('West',-1,0),('North',0,1),('South',0,-1))]
    def reduce(channel,mode,pair=None):
        a,b,c,d = [p[channel] for p in sides]
        return op(mode,op(pair or mode,a,b),op(pair or mode,c,d))
    # Leave a core of paint on a fine chain, clasp or strand of hair.
    narrow = reduce(0,'MAXIMUM','MULTIPLY')
    rim = op('MINIMUM',.961,op('MULTIPLY',reduce(0,'ADD'),.867))
    rim = op('MULTIPLY',rim,op('MULTIPLY_ADD',narrow,-.52,1.))
    line = op('MULTIPLY_ADD',reduce(1,'ADD'),.113,rim,clamp=True)
    aa = g.node('CompositorNodeAntiAliasing',line,.09,1.63,.18).outputs[0]
    feather = g.node('CompositorNodeBlur',aa,(1.33,1.33),'Gaussian').outputs[0]
    brushed = op('MULTIPLY_ADD',aa,.582,op('MULTIPLY',.476,feather),clamp=True)
    # The sky has no Z sample. Build a continuous silhouette from the
    # multisampled footprint, regardless of the film's transparency.
    cov = op('SUBTRACT',1.,mist)
    outer = op('SUBTRACT',cov,reduce(2,'MINIMUM'))
    inner = op('ADD',mist,reduce(2,'MAXIMUM'))
    body = op('MULTIPLY',cov,op('MAXIMUM',brushed,inner))
    air = op('MULTIPLY',mist,outer)
    return g.done(op('MULTIPLY_ADD',body,.975,op('MULTIPLY',.822,air),clamp=True))


def ink(scene):
    view = bpy.context.view_layer
    view.use_pass_z = True
    view.use_pass_emit = view.use_pass_mist = True
    coverage = view.aovs.add()
    coverage.name = 'Sky'
    coverage.type = 'VALUE'
    marker = scene.world.node_tree.nodes.new('ShaderNodeOutputAOV')
    marker.aov_name = coverage.name
    marker.location = 200,-200
    marker.inputs[1].default_value = 1.
    optical = view.aovs.add()
    optical.name = 'Glimmer'
    optical.type = 'VALUE'
    for mat in bpy.data.materials:
        if mat.node_tree and any(n.type=='BSDF_TRANSPARENT' for n in mat.node_tree.nodes):
            marker = mat.node_tree.nodes.new('ShaderNodeOutputAOV')
            marker.aov_name = optical.name
            marker.location = 880,-160
            marker.inputs[1].default_value = 1.
    view.update_render_passes()
    mist = scene.world.mist_settings
    mist.start = 0.
    mist.depth = 12.
    mist.falloff = 'LINEAR'
    g = Nodes('Plum ink')
    def control(label, value, description):
        kind = 'Color' if isinstance(value,tuple) else 'Float'
        socket = g.tree.interface.new_socket(name=label,in_out='INPUT',socket_type='NodeSocket'+kind)
        if kind=='Float':
            socket.min_value, socket.max_value = 0.,1.35
        socket.default_value = value
        socket.description = description
    control('Image',(0.,0.,0.,0.),'Input from the render or preceding compositor effect')
    control('Pressure · 线条浓度',1.,'0 removes the contour without changing the paint')
    control('Plum · 轮廓',(.021,.012,.051,1.),'Colour of the hair and clothing outline')
    control('Rose · 肤色',(.146,.028,.042,1.),'Warmer contour at the hands and jaw')
    incoming,pressure,plum,rose = g.node('NodeGroupInput').outputs[:4]
    op = g.op
    layer = g.node('CompositorNodeRLayers').outputs
    rect = g.node('CompositorNodeImageInfo',layer['Image']).outputs['Resolution']
    w,h = g.node('ShaderNodeSeparateXYZ',rect).outputs[:2]
    span = g.node('ShaderNodeValue',label='Camera gate').outputs[0]
    span.default_value = 13.94*SCALE
    driver = span.driver_add('default_value').driver
    var = driver.variables.new()
    var.name = 'gate'
    var.targets[0].id_type = 'SCENE'
    var.targets[0].id = scene
    var.targets[0].data_path = 'camera.data.ortho_scale'
    driver.expression = 'gate'
    size = op('MAXIMUM',w,h)
    pixel = op('DIVIDE',span,size)
    cutoff = op('MAXIMUM',.058*SCALE,op('MULTIPLY',5.4,pixel))
    cutoff = op('MULTIPLY_ADD',op('GREATER_THAN',layer['Glimmer'],.001),.106*SCALE,cutoff)
    sky = op('MAXIMUM',layer['Sky'],op('SUBTRACT',1.,layer['Alpha']))
    packed,warm = g.node(color_signal(),layer['Emission'],layer['Mist'],sky,layer['Depth'],layer['Glimmer']).outputs[:2]
    alpha = g.node(stroke(),packed,warm,cutoff,sky).outputs[0]
    # Keep a delicate width in a small preview. Grow only the ink
    # footprint for a large plate, preserving the underlying paint.
    spread = op('MULTIPLY',g.smooth(size,1040,3100),.91)
    fuller = g.node('CompositorNodeDilateErode',alpha,1,'Distance').outputs[0]
    weight = op('MULTIPLY_ADD',spread,op('SUBTRACT',fuller,alpha),alpha)
    alpha = op('MULTIPLY',weight,op('MULTIPLY_ADD',g.smooth(size,420.,1030.),.116,.884))
    alpha = op('MULTIPLY',alpha,pressure,clamp=True)
    pigment = g.mix(warm,plum,rose)
    film = g.node('CompositorNodeSetAlpha',pigment,alpha,'Apply Mask').outputs[0]
    image = incoming if hasattr(scene,'compositor_effects') else layer['Image']
    combined = g.node('CompositorNodeAlphaOver',image,film).outputs[0]
    g.done(combined)
    if hasattr(scene,'compositor_effects'):
        entry = scene.compositor_effects.active or scene.compositor_effects.new('Hajimi · Ink')
        entry.name = 'Hajimi · Ink'
        entry.node_group = g.tree
        entry.enable_for_render = True
        entry.enable_for_preview = False
    else:
        scene.compositing_node_group = g.tree


class Brush(Nodes):
    """Camera-independent brush strokes evaluated on the deformed locks."""
    def __init__(self, name, mesh):
        super().__init__(name, ('Base','Glaze','Strength'), ('Color',), shader=True)
        self.base,self.glaze,self.strength = self.src[:3]
        tex = self.node('ShaderNodeTexCoord').outputs
        # Generated coordinates follow the rest mesh through all shape keys.
        extent,center = mesh.texspace_size,mesh.texspace_location
        low = (center-extent)/SCALE - Vector((0,0,10.60))
        rest = self.node('ShaderNodeVectorMath',tex['Generated'],2.*extent/SCALE,low)
        rest.operation = 'MULTIPLY_ADD'
        self.x,self.back,self.y = self.node('ShaderNodeSeparateXYZ',rest.outputs[0]).outputs[:3]
        self.w,self.t = self.node('ShaderNodeSeparateXYZ',tex['UV']).outputs[:2]

    def add(self,a,*values):
        for v in values:
            a = self.op('ADD',a,v)
        return a

    def mul(self,a,*values):
        for v in values:
            a = self.op('MULTIPLY',a,v)
        return a

    def shift(self,x,a,b):
        return self.op('MULTIPLY_ADD',x,a,b)

    def band(self,d,width,feather=.018):
        delta = self.op('SUBTRACT',self.op('ABSOLUTE',d),width)
        return self.smooth(delta,feather,-feather)

    def sin(self,x):
        return self.op('SINE',x)

    def cos(self,x):
        return self.op('COSINE',x)

    def mark(self,name):
        n = self.node('ShaderNodeAttribute')
        n.attribute_name = 'Pen '+name
        return n.outputs['Factor']

    def finish(self, color):
        return self.done(self.mix(self.strength,self.glaze,color))


def lengths(g):
    """Broken cool and rose strokes, following the lock parameters in hairPaint.ts."""
    x,y,w,t = g.x,g.y,g.w,g.t
    add,mul,shift,smooth,band = g.add,g.mul,g.shift,g.smooth,g.band
    phase = add(mul(.55,g.op('ABSOLUTE',x)),mul(.88,g.back),mul(1.37,smooth(x,-.28,.28)))
    def cycle(speed,slope):
        return shift(speed,t,mul(slope,phase))
    wave = g.sin(cycle(7.3,.75))
    flow = add(w,mul(.177,wave),mul(.122,g.cos(cycle(10.7,-.67))))
    part = add(flow,.264,mul(.208,g.sin(cycle(5.27,1.6))))
    turn = smooth(g.sin(cycle(12.6,.975)),-.49,.79)
    catch = smooth(g.cos(cycle(13.31,1.7)),-.71,.95)
    edge = smooth(g.op('ABSOLUTE',w),.979,.805)
    tips = smooth(shift(w,.286,mul(-1.,y)),2.76,4.2)

    gap = add(mul(band(part,shift(.138,turn,.023)),shift(.31,turn,.11)),
              mul(band(add(flow,-.581,mul(.241,wave)),shift(.078,catch,.015)),shift(.22,catch,.11)),
              mul(band(add(part,.394,mul(.097,wave)),.016),.36,catch))
    color = g.mix(.23,g.base,g.glaze)
    shade = g.mix(smooth(y,-1.94,-4.45),(.039,.038,.179,1.),(.212,.041,.35,1.))
    color = g.mix(mul(gap,edge),color,shade)

    bend = add(w,mul(.55,g.cos(cycle(7.43,.863))),mul(.127,wave))
    point = g.op('SUBTRACT',1.,g.op('ABSOLUTE',g.sin(cycle(9.56,-1.5))))
    rose = mul(band(bend,shift(point,.354,.021)),smooth(point,.005,.235))
    split = mul(band(add(bend,.132,mul(.421,point),mul(.1,wave)),mul(.084,point)),smooth(point,.05,.42))
    flush = mul(smooth(x,-1.,1.),smooth(y,-.19,-.96),smooth(y,-2.58,-1.59))
    blush = add(mul(add(.28,mul(.104,flush),mul(.158,tips)),rose),mul(.31,split))
    color = g.mix(mul(blush,edge,smooth(y,-.54,-1.48)),color,(.921,.366,.991,1.))

    ray = mul(catch,band(add(part,.108,mul(.077,catch)),shift(.152,catch,.021)))
    ref = mul(turn,band(add(flow,.627,mul(-.266,turn)),shift(.075,turn,.009)))
    blue = g.mix(tips,(.327,.559,.982,1.),(.561,.372,.986,1.))
    color = g.mix(mul(add(mul(.483,ray),mul(.312,ref)),edge),color,blue)
    trace = add(mul(.38,turn,band(add(part,.062),shift(.012,turn,.006))),
                mul(.376,catch,band(add(flow,-.428,mul(.024,wave)),shift(.012,point,.013))))
    gleam = g.mix(smooth(g.sin(cycle(6.26,1.44)),-.64,.78),(.341,.68,1.,1.),(.956,.532,.985,1.))
    color = g.mix(mul(trace,edge),color,gleam)
    free = mul(smooth(t,1.65,1.42),smooth(y,-.035,-.455))
    rim = mul(.52,g.smooth(g.op('ABSOLUTE',w),.963,.992))
    color = g.mix(rim,color,(.038,.023,.105,1.))
    # A slanted, notched crest travels with the back of the crown.
    tooth = add(g.op('FRACT',add(mul(1.91,w),mul(2.6,g.op('ABSOLUTE',x)))),-.5)
    tooth = g.op('ABSOLUTE',tooth)
    spine = add(.437,mul(.383,x,x),mul(.061,g.op('ABSOLUTE',w)),mul(.085,tooth))
    crest = band(add(y,mul(-1.,spine),mul(.041,g.cos(mul(25.,x)))),shift(-.115,tooth,.098),.009)
    sheen = mul(crest,.53,smooth(g.op('ABSOLUTE',x),.025,.15),edge)
    crown = g.mix(sheen,g.mix(.625,g.base,g.glaze),(.632,.733,1.,1.))
    return g.finish(g.mix(free,crown,color))


def fringe(g):
    x,y,w,t = g.x,g.y,g.w,g.t
    add,mul,shift,smooth,band = g.add,g.mul,g.shift,g.smooth,g.band
    inset,shade,width,style = [g.mark(k) for k in ('Edge','Break','Width','Weight')]
    phase = shift(3.87,style,mul(1.26,smooth(x,-.21,.18)))
    front = smooth(width,-.13,.25)
    fine = smooth(style,.9,.61)
    temple = smooth(style,1.36,1.59)
    py = shift(y,-320.,568.)
    tint = smooth(py,418.,614.)
    bend = add(w,mul(.132,g.sin(shift(8.,t,phase))),mul(.048,g.sin(shift(11.,t,mul(3.2,w)))))
    facet = mul(band(add(bend,.428),shift(g.sin(shift(12.,t,phase)),.043,.053)),
                smooth(py,416.,536.),smooth(py,708.,605.))
    nick = mul(band(add(bend,.262),shift(g.sin(mul(14.,t)),.021,.013)),band(add(py,-584.),52.5,52.5))
    shadow = g.mix(tint,(.094,.076,.306,1.),(.283,.107,.342,1.))
    dark = add(mul(.209,smooth(shade,.4,-.7)),mul(.162,facet),mul(.183,nick))
    color = g.mix(mul(front,dark,shift(-.66,fine,1.)),g.base,shadow)
    lobe = shift(g.cos(shift(7.3,t,phase)),.5,.5)
    glint = band(add(bend,-.46,mul(.059,g.sin(mul(9.,t)))),shift(.051,lobe,.026))
    glaze = mul(.116,glint,smooth(t,.16,.38),smooth(t,.76,.57))
    cheeks = add(py,-669.)
    blade = add(w,-.097,mul(.0023,cheeks),mul(-.068,g.cos(shift(9.1,t,.46))))
    shine = band(cheeks,21.5,17.5)
    blush = mul(temple,shine,add(mul(.263,band(blade,mul(.067,shine))),
                                 mul(.339,band(add(blade,-.073),mul(.018,shine))),
                                 mul(.201,band(add(blade,.135),mul(.015,shine)))))
    light = g.mix(tint,(.682,.746,1.,1.),(.997,.731,.927,1.))
    color = g.mix(mul(add(glaze,blush),front,shift(-.54,fine,1.)),color,light)
    limit = mul(g.op('ABSOLUTE',width),add(.84,mul(.18,g.cos(shift(14.5,t,phase))),mul(.126,w)))
    ink = mul(band(inset,limit,.26),smooth(t,.013,.084),shift(-.113,fine,.914))
    line = g.mix(tint,(.039,.03,.118,1.),(.139,.045,.168,1.))
    return g.finish(g.mix(ink,color,line))


def complexion(g):
    """A softly tinted grazing angle on the cheek and lower jaw."""
    x,y = g.op('ABSOLUTE',g.x),g.y
    geo = g.node('ShaderNodeNewGeometry').outputs
    dot = g.node('ShaderNodeVectorMath',geo['Normal'],geo['Incoming'])
    dot.operation = 'DOT_PRODUCT'
    facing = g.op('ABSOLUTE',dot.outputs['Value'])
    # The crease next to the mouth also turns away at a grazing angle.
    # Reserve the ink for the jaw and chin, clear of the cheek's interior.
    jaw = g.mul(g.smooth(y,-.31,-.55),g.op('MAXIMUM',g.smooth(x,.318,.46),g.smooth(y,-.675,-.79)))
    edge = g.mul(jaw,g.smooth(facing,.242,.093),.972)
    # Follow the key and ambient lights from the web portrait.
    key = g.node('ShaderNodeVectorMath',geo['Normal'],Vector((-1.5,-4.5,3.2)).normalized())
    key.operation = 'DOT_PRODUCT'
    dim = g.smooth(key.outputs['Value'],.35,-.42)
    shade = g.node('ShaderNodeVectorMath',g.glaze,(.985,.873,.874))
    shade.operation = 'MULTIPLY'
    color = g.mix(dim,g.glaze,shade.outputs[0])
    # Keep the rose seam on the small mouth loops at full-length scale.
    green = g.node('ShaderNodeSeparateColor',g.base).outputs['Green']
    center = g.mul(g.smooth(x,.119,.033),g.band(g.add(y,.59),.051,.023),g.smooth(g.back,-.64,-.69))
    color = g.mix(g.mul(.606,center,g.smooth(green,.939,.743)),color,(.149,.034,.037,1.))
    color = g.mix(edge,color,(.155,.034,.039,1.))
    return g.finish(color)


def paint(scene):
    finishes = {'Hair': ('Aurora',lengths,.978), 'Fringe': ('Locks',fringe,.89),
                'Face': ('Blush',complexion,.941)}
    for obj in scene.objects:
        name = obj.get('hajimi_id')
        if name not in finishes:
            continue
        label,make,strength = finishes[name]
        tree = obj.data.materials[0].node_tree
        source = next(n for n in tree.nodes if n.type=='VERTEX_COLOR')
        glow = next(n for n in tree.nodes if n.type=='EMISSION')
        socket = glow.inputs['Color']
        brush = tree.nodes.new('ShaderNodeGroup')
        brush.node_tree = make(Brush(label,obj.data)).tree
        brush.location = glow.location
        brush.inputs['Strength'].default_value = strength
        tree.links.new(source.outputs['Color'],brush.inputs['Base'])
        tree.links.new(socket.links[0].from_socket,brush.inputs['Glaze'])
        tree.links.new(brush.outputs['Color'],socket)
        for n in tree.nodes:
            if n.type in ('OUTPUT_MATERIAL','EMISSION'):
                n.location.x += 255


def finish(scene):
    scene.cycles.device = 'CPU'
    scene.render.compositor_device = 'CPU'
    scene.render.compositor_precision = 'FULL'
    scene.render.image_settings.color_mode = 'RGBA'
    scene.cycles.samples = 16
    scene.cycles.max_bounces = 0
    scene.cycles.use_denoising = False
    scene.cycles.use_adaptive_sampling = False
    scene.cycles.filter_width = 1.51
    paint(scene)
    ink(scene)


def guides(scene):
    group = collection('Guides · 原画定位',scene.collection)
    group.hide_render = True
    folder = Path(__file__).resolve().parents[1]/'hajimi card'
    # Reference boards are individually hidden. The file can be moved to a
    # new machine without the drawings folder or any absolute texture paths.
    boards = [
        ('正面','front',13.26,-4.52,0,0),
        ('侧面','body-side',13.24,-4.52,-90,0),
        ('背面','back',13.26,-4.52,180,0),
        ('展臂','body-apose',13.26,-4.52,0,0),
        ('指星','gemini娘',1200/90,-409/90,0,0),
        ('头肩','head/head-front',4.05,-.12,0,0),
        ('左侧脸','head/head-left90',4.05,-.12,90,0),
        ('后颈','head/head-back',4.55,-.41,180,0),
        ('露额','head/head-no-bangs',4.05,-.12,0,0),
        ('俯视','head/head-top',3.75,.10,0,60)]
    for label,name,height,center,yaw,pitch in boards:
        obj = bpy.data.objects.new('Guide · '+label,None)
        group.objects.link(obj)
        obj.empty_display_type = 'IMAGE'
        obj.data = packed_image(folder/(name+'.jpg'))
        obj.empty_display_size = height*SCALE
        obj.empty_image_depth = 'BACK'
        obj.empty_image_side = 'FRONT'
        obj.show_in_front = False
        obj.use_empty_image_alpha = True
        obj.color = (1.,1.,1.,.62)
        obj.location = C @ Vector((0,center,0))
        obj.rotation_euler = (pi/2-radians(pitch),0,radians(yaw))
        obj.hide_set(True)


def cameras():
    scene = bpy.context.scene
    group = collection('Camera · 镜头',scene.collection)
    def add(label, h, center, yaw=0, pitch=0, distance=30):
        data = bpy.data.cameras.new(label)
        data.type = 'ORTHO'
        data.ortho_scale = h*SCALE
        if pitch:
            data.type = 'PERSP'
            data.sensor_fit = 'VERTICAL'
            data.lens = data.sensor_height*distance/h
            data.clip_start = .01
        ob = bpy.data.objects.new(label, data)
        group.objects.link(ob)
        a,t = radians(yaw),radians(pitch)
        ob.location = C @ Vector((distance*sin(a)*cos(t),center+distance*sin(t),distance*cos(a)*cos(t)))
        ob.rotation_euler = (pi/2-t,0,a)
        ob.hide_set(True)
        return ob
    full = add('01 · Full',13.94,-4.45)
    add('02 · Head',4.32,-.37)
    add('03 · Back',4.88,-.65,180)
    add('04 · Wave',7.89,-1.48)
    add('05 · Crown',4.63,-.08,0,60,5.65)
    add('06 · Portrait',4.76,-.49,42)
    add('07 · Profile',13.94,-4.45,90)
    add('08 · Near profile',4.18,-.29,90)
    add('09 · Far profile',4.18,-.29,-90)
    add('10 · Illustration',1200/90,-409/90)
    add('11 · Hands',6.95,-1.62)
    add('12 · Back full',13.94,-4.45,180)
    scene.camera = full
    scene.render.engine = 'CYCLES'
    scene.render.resolution_x = 1120
    scene.render.resolution_y = 1440
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = 'PNG'
    scene.render.filepath = '//Hajimi.png'
    scene.view_settings.view_transform = 'Standard'
    backdrop(scene)
    finish(scene)
    guides(scene)
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type=='VIEW_3D':
                space = area.spaces.active
                space.region_3d.view_rotation = Quaternion((1,0,0),pi/2)
                space.region_3d.view_distance = 2.35
                space.region_3d.view_location = Vector((0,0,.86))
                space.region_3d.view_perspective = 'ORTHO'
                space.shading.type = 'MATERIAL'
                space.overlay.show_overlays = False
                space.shading.background_type = 'WORLD'
                space.shading.use_scene_world = True
                space.clip_start = .005


def render(folder,pid,frame,size=600):
    scene = bpy.context.scene
    scene.camera = next(o for o in bpy.data.objects if o.type=='CAMERA' and o.name.startswith(pid))
    scene.frame_set(frame)
    ratio = 670/1200 if pid=='10' else .778 if pid in ('01','07','12') else 1
    scene.render.resolution_x = round(size*ratio)
    scene.render.resolution_y = size
    scene.render.filepath = str(folder / ('blender_'+pid+'_'+str(frame)+'.png'))
    bpy.ops.render.render(write_still=True)
