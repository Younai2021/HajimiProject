"""Build the orbital assembly directly on the Blender portrait.

Measurements are in pixels of head-front.jpg. A pair of curved lids actually
covers the globe as the lashes descend. The iris is a UV-mapped domed inset,
with separate, moving corneal reflections. Neither is part of the skin atlas.
"""
from functools import lru_cache
from math import pi, cos, sin, sqrt
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree

from model_data import C, CI, attr_values, bind, collection, set_points, transform
from facial_mesh import optical_depth, orbital_field, orbital_ring
from portrait import complexion
from paint import base_material, packed_image, material_for


def sat(t):
    return max(0.,min(1.,t))


def smooth(t):
    v = sat(t)
    return v*v*(3-2*v)


def lerp(a,b,t):
    return a+(b-a)*t


@lru_cache(maxsize=None)
def rgb(s):
    v = np.array(list(bytes.fromhex(s)),float)/255
    return np.where(v<.04045,v/12.92,((v+.055)/1.055)**2.4)


def shade(a,b,amount):
    return lerp(rgb(a),rgb(b),sat(amount))


def bezier(a,b,c,d,u):
    s = 1.-u
    return s*s*s*a+3*s*u*(s*b+u*c)+u*u*u*d


def control(points,x):
    """Cubic interpolation through hand-placed canthi and lid landmarks."""
    if x <= points[0][0]:
        return points[0][1]
    for j in range(len(points)-1):
        if x <= points[j+1][0]:
            x0,y0 = points[max(0,j-1)]
            x1,y1 = points[j]
            x2,y2 = points[j+1]
            x3,y3 = points[min(len(points)-1,j+2)]
            w = (x2-x1)/3
            return bezier(y1, y1+w*(y2-y0)/(x2-x0), y2-w*(y3-y1)/(x3-x1), y2, (x-x1)/(x2-x1))
    return points[-1][1]


class Socket:
    """Measure the Blender face once for the crease and brow attachments.

    Everything under the lids stays in head space. No visual element is
    ever moved in response to the direction of the observing camera.
    """
    def __init__(self,head):
        mesh = head.data
        mesh.calc_loop_triangles()
        points = transform(attr_values(mesh.vertices,3,'co'),CI @ head.matrix_world)
        tri = np.empty((len(mesh.loop_triangles),3),np.int32)
        mesh.loop_triangles.foreach_get('vertices',tri.ravel())
        tree = BVHTree.FromPolygons(points.tolist(),tri.tolist(),all_triangles=True)
        self.field = np.empty((136,111),float)
        x,y = np.meshgrid(20+2*np.arange(111),450+2*np.arange(136))
        orbital = orbital_field(x,y)/320.
        for j in range(len(self.field)):
            for i in range(self.field.shape[1]):
                x,y = (20+2*i)/320,(118-2*j)/320
                p = tree.ray_cast(Vector((x,y,1.6)),Vector((0,0,-1)))[0]
                self.field[j,i] = p.z if p is not None else orbital[j,i]

    def skin(self,x,y):
        u,v = np.clip((x-660)/2,0,109.999),np.clip((y-450)/2,0,134.999)
        i,j = u.astype(int),v.astype(int)
        a,b = u-i,v-j
        return lerp(lerp(self.field[j,i],self.field[j,i+1],a),
                    lerp(self.field[j+1,i],self.field[j+1,i+1],a),b)


UPPER = [(696,614),(706,603.7),(721,594.4),(738,587.5),(752,585.5),
         (764,585.45),(780,589.5),(794,596.2),(805.5,604.1),(811,611)]
LOWER = [(696,614),(703,630),(716,649.5),(727,656.9),(742,659.1),
         (757,659.1),(770,657.9),(782,654.5),(795,646.1),(805,631),(811,611)]
THICKNESS = [(696,0),(701,5.3),(711,8.7),(730,12.1),(748,15.6),
             (760,16.1),(773,16.8),(787,18.6),(802,21.85),(811,24.15)]
CLOSE = [(696,638),(715,634),(744,636.7),(775,640),(800,637),(811,635)]
JOY = [(696,628),(721,618.7),(744,614.6),(769,615.1),(795,622.2),(811,631)]
EXPRESSIONS = ['Blink','Joy','Wide','Shy','Down','Up']
APERTURE = EXPRESSIONS + ['FollowUp','FollowDown']
LOOK = ['Out','In','Rise','Fall','Wide','Down','Up']


def optics(x,y):
    """Low convex relief above the socket. Distances are in model space."""
    return .009+.015*max(0.,1.-((x-753)/72)**2-((y-620)/61)**2)


def pad(x,y):
    return optics(x,y)+.015


def rim(x,lower,pose):
    u = sat((x-696)/115)
    at = lerp(696,811,u)
    if pose=='Blink':
        line = control(CLOSE,at)
    elif pose=='Joy':
        line = control(JOY,at)
    else:
        line = control(LOWER if lower else UPPER,at)
        height = {'Wide':1.154,'Shy':.874,'Down':.978,'Up':.906}.get(pose,1)
        line = 622+(line-622)*height
        if pose=='Down':
            line += -13+(at-751)*.20
        elif pose=='Up':
            line += -5-(at-751)*.187
        elif pose in ('FollowUp','FollowDown'):
            # The upper lid follows about half of the eight-pixel vertical
            # gaze excursion. Leave the canthi and outer socket seam fixed.
            lift = -3.45 if pose=='FollowUp' else 4.35
            line += lift*(.28 if lower else 1.)*sin(pi*u)**1.4
    if pose in ('Blink','Joy'):
        line += (.038 if lower else -.038)*smooth(min(at-696.,811.-at)/.118)
    return line


def lid_surface(patch,pose):
    """A single quad annulus around a real hole. Its outer border shares
    all 96 stations with the subdivided 24-edge opening in the head.
    """
    count,depth = 96,18
    for k in range(count):
        angle = 2*pi*k/count
        co = cos(angle)
        x0,y0 = orbital_ring(angle)
        x0 += 640
        x1 = 753.5+57.5*co
        lower = k>count//2
        y1 = rim(x1,lower,pose)
        # Let the closing arcs spread towards the two corners, where the
        # inner tangent becomes parallel to the direction of lid motion.
        a,b = (811.,810.) if co>0 else (696.,697.)
        centre = rim(a,False,pose)
        slope = (centre-rim(b,False,pose))/(a-b) if pose in ('Blink','Joy') else 0.
        lift = (centre-618.+slope*16.5*co)*co**4
        for j in range(depth+1):
            t = j/depth
            v = 1.-(1.-t)**1.33
            x,y = lerp(x0,x1,v),lerp(y0,y1,v)
            y += v*(1.-v)*lift
            # A fine rounded lip where skin turns in to meet the sclera.
            z = pad(x,y)+.0021*max(0.,1.-abs(v-.93)/.095)-.0006*v**16
            h = v**8*smooth((x-695)/7)*smooth((813-x)/9)
            tint = 1-np.array([.028,.174,.142] if lower else [.029,.211,.165])*h
            patch.points.append((x,y,z,tint,1.))
            if patch.topology and j<depth:
                a = k*(depth+1)+j
                b = ((k+1)%count)*(depth+1)+j
                patch.add((a,b,b+1,a+1),reverse=True)


def globe_surface(patch,pose):
    # Close the globe at the two canthi. Two longitudinal loops follow
    # the cast shadow of the upper lid, so its shape stays crisp even in
    # an enlarged profile. The shadow descends with each blink.
    def point(u,v):
        x = 754-66.5*cos(pi*v)
        radius = sin(pi*v)
        top,bottom = 620-63*radius,620+54*radius
        if u<=.5:
            crease = rim(x,False,pose)+17.25+1.2*smooth((x-760)/33)
            lo = min(top+24*radius,579.)
            hi = max(bottom-14*radius,667.)
            lo,hi = max(lo,top+4*radius),min(hi,bottom-4*radius)
            middle = max(lo+5*radius,min(hi-5*radius,crease))
            t = u*48
            # The existing loops follow the lid even at half blink. Feather
            # its cast shadow over the two neighbouring rows on each side.
            shadow = smooth((t-9.)/5.)
            if t<=4:
                y = lerp(top,lo,t/4)
            elif t<=11:
                y = lerp(lo,middle-1.19*radius,(t-4)/7)
            elif t<=22:
                y = lerp(middle+1.19*radius,hi,(t-12)/10)
            else:
                y = lerp(hi,bottom,(t-22)/2)
            z = optics(x,y)
        else:
            # Ease the hidden hemisphere into the cap. The steep depth
            # gradient at a sphere's rim would leak white MSAA samples.
            y = lerp(top,bottom,.5-.5*cos(2*pi*u))
            z = optics(x,y)-.198*(radius*sin(2*pi*u))**2
            shadow = .5
        edge = smooth((abs(x-754)-34)/29)
        tint = shade('cec1d0','fffcf9',shadow)*(1-np.array([.015,.078,.063])*edge)
        return x,y,z,tint
    patch.sphere(48,64,point)


def iris_surface(patch,pose):
    # eyes-iris.jpg is kept intact. Each eye samples only its own 1140 px circle.
    cx,cy,scale = gaze(pose)
    centre = 1989 if patch.sign==1 else 731
    def iris(u,v):
        a = 2*pi*u
        r = v
        vx,vy = cos(a)*r,sin(a)*r
        x = cx+36.5*vx*scale
        y = cy+39.25*vy*scale
        uv = ((centre+patch.sign*vx*566)/2720,.5-vy*565/1530)
        # Soften the limbal ring into the painted atlas. Keep a jewel-like
        # lower crescent and a softly shaded pupil under the top lashes.
        tint = (1.-.57*smooth((r-.862)/.138))*np.ones(3)
        tint *= 1.-np.array([.24,.35,.18])*smooth((613-y)/28)
        tint *= 1.+np.array([.11,.19,.16])*smooth((r-.35)/.47)*smooth((y-618)/26)
        band = smooth((r-.54)/.23)*(1.-smooth((r-.83)/.15))*smooth((vy-.22)/.55)
        tint += band*np.array([.11,.20,.14])
        return x,y,optics(x,y)+.0048+.0016*(1-r*r)+.00145*(pose=='Wide'),tint,uv
    patch.disc(96,20,iris)


def gaze(pose):
    return (750.2+{'Out':13,'In':-13,'Down':-.3}.get(pose,0),
            620.1+{'Rise':-8,'Fall':8,'Down':-5.2,'Up':-8.1}.get(pose,0),
            .841 if pose=='Wide' else 1.)


def light_surface(patch,pose):
    cx,cy,scale = gaze(pose)
    for i,(dx,dy,w,h,tilt,tone) in enumerate([
        (-1.,-22.75,26.8,9.9,-.13,'ad92d2'),(-10.4,-19.1,16.1,6.8,-.36,'ffb8d2'),
        (-.45,-19.5,5.1,5.46,.1,'fffffe'),(-8.5,-16.9,1.18,1.13,0,'ffede9'),
        (29.25,19.6,4.55,2.04,.29,'fffefa'),(-25.,18.5,1.28,2.1,.68,'fff8e0'),
        (21.2,-10.,1.08,3.83,.17,'fffff1'),(21.2,-10.,1.18,3.76,1.74,'fffde6'),
        (-15.,24.2,.64,2.08,-.46,'ffffff'),(-15.,24.2,.55,1.95,1.11,'fffde6')]):
        # The reflection moves a little less than the pupil when following the pointer.
        def glint(u,v):
            angle = 2*pi*u
            a,b = w*v*cos(angle)*scale,h*v*sin(angle)*scale
            x = 750.2+.89*(cx-750.2)+patch.sign*(dx*scale+a*cos(tilt)-b*sin(tilt))
            y = 620.1+.89*(cy-620.1)+dy*scale+a*sin(tilt)+b*cos(tilt)
            if i<2:
                alpha = [.176,.095][i]*smooth((1.-v)/.35)
                y += 2.6*(1.-(a/w)**2) if i==1 else 6.3*(a/w)**2
            else:
                alpha = (1. if i<4 else .84) if i<6 else .81*smooth((1.-v)/.95)
            return x,y,optics(x,y)+(.007+.0008*min(2,i))+.00145*(pose=='Wide'),rgb(tone),alpha
        patch.disc(48 if i<2 else 20,5 if i<2 else 3,glint)


def brow_surface(patch,pose):
    def line(u,v):
        x = 698+140*u
        y = bezier(521,502,503,533,u)
        if pose=='Shy':
            y = bezier(503,522,520,515,u)
        else:
            y += {'Wide':-17,'Joy':-3,'Blink':2,'Down':-15.5+(x-751)*.045,
                  'Up':-.108*(x-751)}.get(pose,0.)
        width = 9.7*sin(pi*u)**.64*(1.34-.94*u)
        y += (v-.55)*width
        # The inner brow travels across a convex section of the forehead.
        # Its straight morph chord needs clearance at intermediate blinks.
        relief = .00155*(1.-smooth((x-704)/24.))
        return x,y,.005+.001*sin(v*pi)+relief,shade('4d2e50','957ab5',sin(pi*v)**.55)
    patch.grid(54,6,line,tips=(0,1))


def lashes_surface(patch,pose):
    still = pose in ('Joy','Blink')
    def band(x):
        w = control(THICKNESS,x)
        return w*({'Blink':.69,'Joy':.86,'Shy':.97}.get(pose,1.))
    def edge(x):
        return rim(x,False,pose)-band(x)
    def pigment(t):
        a = smooth((abs(t-.54)-.205)*3.44)
        return shade('211317','7e3b39',a)
    # A section through the dark raised rim, with a fine, uneven reflected band.
    def lash_bottom(x):
        # Cover the hairline gap between the closed edges even at an oblique view.
        return rim(x,False,pose)+(.99 if still else .58)*smooth((x-696.)/9.)
    def ribbon(u,v):
        x = lerp(696,811,u)
        y = lerp(lash_bottom(x),edge(x),v)
        z = pad(x,y)+.0062+.0027*sin(pi*v)
        tint = pigment(u)
        sheen = max(0.,1.-abs(v-.66+.102*sin(u*11))*6.6)*max(0.,1.-abs(u-.48)*4.6)
        sheen += max(0.,1.-abs(v-.42+.072*sin(u*14))*11)*max(0.,1.-abs(u-.51)*7.6)*.38
        tint = lerp(tint,rgb('3d1323'),.32*(1-v))
        # Narrow warm glint and a violet lower edge continue into the wing.
        tint = lerp(tint,rgb('642845'),.19*(1-v)*sin(pi*u))
        return x,y,z,lerp(tint,rgb('ffb69b'),.42*sheen)
    patch.grid(82,14,ribbon,reverse=True,tips=(0,))

    def sweep(u,v):
        # A second, tapered stroke forks from the root of the dark arch.
        x = lerp(697.,775.,u)
        end = bezier(598.4,573,559.9,575.6,u)
        y = end+sin(pi*u)**.83*(3.8+1.8*u)*(v-.23)+(edge(x)-control(UPPER,x)+control(THICKNESS,x))
        return x,y,pad(x,y)+.0051,pigment(.06+.52*u)
    patch.grid(46,4,sweep,tips=(0,1))

    # Continue the arch outwards with the same cross-section and colour.
    # The wing curves up with a blink and casts a short return underneath.
    xt = 840.5 if still else 849.
    yt = (625 if pose=='Blink' else 623) if still else 604+(rim(811,False,pose)-611)*.76
    def wing_edge(u):
        a = edge(811)
        b = lash_bottom(811)
        top = bezier(a,a+(1.4 if still else 8.1),yt+(1.1 if still else -.72),yt,u)
        bottom = bezier(b,b+(-.72 if still else 4.15),yt+6.7,yt,u)
        return bottom,top
    def wing(u,v):
        x = lerp(811.,xt,u)
        y = lerp(*wing_edge(u),v)
        tint = lerp(pigment(1.),rgb('3d1323'),.32*(1-v))
        return x,y,pad(x,y)+.0062+.0027*sin(pi*v)*(1-u),lerp(tint,rgb('a54b54'),.8*u)
    patch.grid(28,14,wing,reverse=True,tips=(1,))

    def corner(u,v):
        reach = .549 if not still else .44
        if not still:
            xi = 811-15.9*u**1.39
            x = xi+reach*(xt-811)*(1-u)**1.19*v
            y = rim(xi,True,pose)-1.26*(1-u)
            y += (wing_edge(v*reach)[0]-lash_bottom(811))*(1-u)
        else:
            x = 811-.6*u+reach*(xt-811)*(1-u)*v
            y = wing_edge((x-811)/(xt-811))[0]-2.25+1.82*u
        return x,y,pad(x,y)+.0031,shade('532029','8a3941',v*.85)
    patch.grid(20,10,corner,reverse=True,tips=(1,))

    # Each fan starts below the rim. Two fine forks open up towards the tips.
    spikes = [(746,765,2.5,1.35),(756,776,-12.8,10.2),(767,777.7,-6.1,1.59),
              (790,812,-6.95,12.1),(796,813.3,-5.2,1.49),
              (801,827.1,3.25,10.2),(810.2,827.7,3.1,1.95)]
    for base,tip,lift,width in spikes:
        if still:
            lift = min(-1.35,lift*.51)
            tip = base+.69*(tip-base)
            width *= .8
        def spike(u,v):
            root = edge(base)
            x = bezier(base,base+(tip-base)*.56,tip-(tip-base)*.15,tip,u)
            y = bezier(root+4.3,root+2.56,root+lift+5.5,root+lift,u)
            span = width*(v-.5)*(1-u)**1.12
            x += .65*span
            y += .84*span
            tint = lerp(pigment((base-696)/115),rgb('6f3137'),.25*u)
            return x,y,pad(x,y)+.0039+.002*u,tint
        patch.grid(17,3,spike,tips=(1,))
    # Natural crease above the lid and the warm lower waterline.
    for upper in [True,False]:
        def line(u,v):
            x = lerp(703,793,u) if upper else lerp(718,798,u)
            if upper:
                y = bezier(583.5,556,555,571.3,u)
                y += edge(x)-control(UPPER,x)+control(THICKNESS,x)
                y -= (6 if pose=='Blink' else 0)
            else:
                y = rim(x,True,pose)+.87
            width = (1.93 if upper else 1.88)*sin(pi*u)**.73
            if still and not upper:
                y -= 3.4
                width *= .24
            y += width*(v-.5)
            tint = (shade('a45e5a','edc6af',v) if upper else
                    lerp(shade('633231','c57c73',v),rgb('ffe7d3'),.8*(1.-smooth((x-725)/20.))))
            return x,y,pad(x,y)+.0025,tint
        patch.grid(43,3,line,tips=(0,1))
    for base,length,angle in [(764,4.7,3.4),(778,5.64,5.3),(790.5,5.67,6.1)]:
        def tip(u,v):
            x = base+angle*(1.-(1.-u)**1.6)+(v-.5)*(1-u)**1.39*3.64*(.19 if still else 1.)
            y = rim(base,True,pose)+(-4.3+.21*length*u if still else .32+length*u)
            return x,y,pad(x,y)+.003,shade('53222b','b75d52',u)
        patch.grid(6,2,tip,reverse=True,tips=(1,))


class Patch:
    """Collect connected grids and radial caps before committing the Blender mesh."""
    def __init__(self,sign,topology=True):
        self.sign = sign
        self.topology = topology
        self.points,self.faces = [],[]

    def add(self,face,reverse=False):
        self.faces.append(face if reverse==(self.sign>0) else tuple(reversed(face)))

    def grid(self,m,n,fn,reverse=False,tips=()):
        """Weld the tips of a tapered stroke in every shape key.

        A fan of real triangles closes the last section. Keeping separate
        coincident vertices here would introduce degenerate, flickering faces.
        """
        poles = [k*m for k in tips]
        index = []
        for j in range(n+1):
            row = []
            for i in range(m+1):
                if i in poles and j:
                    row.append(index[0][i])
                else:
                    row.append(len(self.points))
                    self.points.append(fn(i/m,.5 if i in poles else j/n))
            index.append(row)
            if self.topology and j:
                prev = index[j-1]
                for i in range(m):
                    face = (prev[i],prev[i+1],row[i+1],row[i])
                    self.add(tuple(dict.fromkeys(face)),reverse)

    def disc(self,m,n,fn):
        self.radial(m,n,fn,False)

    def sphere(self,m,n,fn):
        self.radial(m,n,fn,True)

    def radial(self,m,n,fn,sphere):
        pole = len(self.points)
        self.points.append(fn(0.,0.))
        for j in range(1,n+1-int(sphere)):
            start = len(self.points)
            for i in range(m):
                self.points.append(fn(i/m,j/n))
                if self.topology:
                    a,b = start+i,start+(i+1)%m
                    self.add((pole,a,b) if j==1 else (a-m,a,b,b-m))
        if sphere:
            end = len(self.points)
            self.points.append(fn(0.,1.))
            for i in range(m):
                self.add((end,end-m+(i+1)%m,end-m+i))

    def sample(self,socket,name):
        x,y,z = np.array([p[:3] for p in self.points],dtype=float).T
        if name in ('Lids','Lashes'):
            field = orbital_field(x-640,y)/320
            height = z-np.array([pad(a,b) for a,b in zip(x,y)])
            if name=='Lids':
                depth = field+height
            else:
                # The wing crosses the seam between the socket and the cheek.
                # Seat it on the higher surface instead of extending the globe.
                depth = np.maximum(field,socket.skin(x,y))+np.maximum(.004,height+.002)
        elif name=='Brows':
            depth = socket.skin(x,y)+z
        else:
            depth = optical_depth(x-640,y)/320+z
        coords = np.column_stack(((x-640)/320*self.sign,(568-y)/320,depth))
        return transform(coords,C),complexion(coords)[:,:3] if name=='Lids' else None


def soften(tree):
    output = next(n for n in tree.nodes if n.type=='OUTPUT_MATERIAL')
    emission = output.inputs[0].links[0].from_socket
    alpha = next(n for n in tree.nodes if n.type=='VERTEX_COLOR').outputs['Alpha']
    output.location = (1110,80)
    transparent = tree.nodes.new('ShaderNodeBsdfTransparent')
    transparent.location = (460,-140)
    blend = tree.nodes.new('ShaderNodeMixShader')
    blend.location = (880,80)
    tree.links.new(alpha,blend.inputs[0])
    tree.links.new(transparent.outputs[0],blend.inputs[1])
    tree.links.new(emission,blend.inputs[2])
    tree.links.new(blend.outputs[0],output.inputs[0])


def appearance(source,ob,name,atlas,iris,frame):
    if name=='Lids':
        tree = material_for(source,{'id':'Face'},ob,atlas)
        # Sample the same cheek point during a blink or a profile change.
        coords = next(n for n in tree.nodes if n.type=='TEX_COORD')
        coords.object = frame
        coords.location = (-1240,-150)
        remap = tree.nodes.new('ShaderNodeVectorMath')
        remap.location = (-1000,-150)
        remap.operation = 'MULTIPLY_ADD'
        remap.inputs[1].default_value = (.5,.5,0)
        remap.inputs[2].default_value = (.5,.5,0)
        tree.links.new(coords.outputs['Object'],remap.inputs[0])
        tree.links.new(remap.outputs[0],tree.nodes['Expression'].inputs[0])
        return tree
    mat,tree,emission = base_material(ob.name+' · Color')
    ob.data.materials.append(mat)
    color = tree.nodes.new('ShaderNodeVertexColor')
    color.layer_name = 'Hajimi'
    color.location = (-310,140)
    output = color.outputs['Color']
    if name=='Iris':
        image = tree.nodes.new('ShaderNodeTexImage')
        image.image = iris
        image.location = (-350,-70)
        mul = tree.nodes.new('ShaderNodeMixRGB')
        mul.blend_type = 'MULTIPLY'
        mul.inputs[0].default_value = 1
        mul.location = (80,90)
        tree.links.new(output,mul.inputs[1])
        tree.links.new(image.outputs[0],mul.inputs[2])
        output = mul.outputs[0]
    tree.links.new(output,emission)
    if name=='Spark':
        soften(tree)
    return None


def build_eyes(source,head,rig,owner,atlas):
    socket = Socket(head)
    iris = packed_image(Path(__file__).resolve().parents[1]/'hajimi card'/'eyes-iris.jpg')
    group = collection('Eyes · 眼部',owner)
    frame = bpy.data.objects.new('Skin · 面颊投影',None)
    group.objects.link(frame)
    frame.parent = rig
    frame.parent_type = 'BONE'
    frame.parent_bone = 'head'
    rest = rig.data.bones['head']
    frame.matrix_parent_inverse = (rest.matrix_local @ Matrix.Translation((0,rest.length,0))).inverted()
    frame.matrix_basis = C
    frame.empty_display_size = .08
    frame.hide_set(True)
    layers,materials = {},[]
    for side,sign in [('L',1),('R',-1)]:
        for name,label,fn,poses in [
                ('Eyeball','眼球',globe_surface,APERTURE),('Iris','虹膜',iris_surface,LOOK),
                ('Spark','角膜高光',light_surface,LOOK),('Lids','眼睑',lid_surface,APERTURE),
                ('Lashes','睫毛',lashes_surface,APERTURE),('Brows','眉毛',brow_surface,EXPRESSIONS)]:
            pid = name+'.'+side
            patch = Patch(sign)
            fn(patch,'Basis')
            coords,tint = patch.sample(socket,name)
            geo = bpy.data.meshes.new(pid)
            geo.from_pydata(coords.tolist(),[],patch.faces)
            geo.update()
            ob = bpy.data.objects.new(pid+' · '+label,geo)
            ob['portrait_id'] = pid
            group.objects.link(ob)
            layers[pid] = ob
            geo.polygons.foreach_set('use_smooth',np.ones(len(geo.polygons),dtype=np.bool_))
            c = np.array([p[3] for p in patch.points])
            if name=='Lids':
                c *= tint
            color = geo.color_attributes.new(name='Hajimi',type='FLOAT_COLOR',domain='POINT')
            alpha = [p[4] for p in patch.points] if name in ('Lids','Spark') else np.ones(len(c))
            set_points(color.data,np.column_stack((c,alpha)),'color')
            if name in ('Lids','Iris'):
                if name=='Iris':
                    uv = np.array([p[4] for p in patch.points])
                else:
                    uv = np.array([[.5+sign*(p[0]-640)/640,.5+(568-p[1])/640] for p in patch.points])
                ids = np.empty(len(geo.loops),dtype=np.int32)
                geo.loops.foreach_get('vertex_index',ids)
                tex = geo.uv_layers.new(name='UVMap',do_init=False)
                set_points(tex.data,uv[ids],'uv')
            nodes = appearance(source,ob,name,atlas,iris,frame)
            if nodes is not None:
                materials.append(nodes)
            ob.shape_key_add(name='Basis',from_mix=False)
            def shape(key,points):
                sk = ob.shape_key_add(name=key,from_mix=False)
                set_points(sk.data,points)
            for key in poses:
                state = Patch(sign,False)
                fn(state,key)
                points,_ = state.sample(socket,name)
                shape(key,points)
            bind(ob,source,{'anchor':'head'},rig)
    return layers,materials
