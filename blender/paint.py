"""Toon palette, packed expression sheet and short-range occlusion."""
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from model_data import attr_values, set_points, SCALE


def base_material(name):
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    tree = material.node_tree
    tree.nodes.clear()
    out = tree.nodes.new('ShaderNodeOutputMaterial')
    out.location = (700, 80)
    emission = tree.nodes.new('ShaderNodeEmission')
    emission.location = (450, 80)
    tree.links.new(emission.outputs[0], out.inputs['Surface'])
    return material,tree,emission.inputs[0]


def ink_colors(source, part, mesh):
    # Retain the editable RGB layer for the web. Add a separate highlight
    # layer for Blender's preview of the lock-coordinate shader.
    u,t = source.data(part['uv'],2).T
    x,y,z = source.data(part['position'],3).T
    w = np.abs(u)
    edge = np.clip(1.-w,0,1)
    s = np.clip(.38+.55*edge+.12*u,0,1)
    brush = u+.08*np.sin(7*t+2.5*x)
    streak = np.clip(1-abs(brush-.58)*11,0,1)*.10+np.clip(1-abs(brush+.44)*8,0,1)*.078
    if part['id']=='Hair':
        tooth = abs((2.7*u+1.7*x)%1-.5)
        crest = .53+.12*abs(x)+.054*np.cos(8*x)+.052*tooth+.05*u
        def band(d,width):
            return np.clip((width*edge-abs(d))*24+.45,0,1)
        spec = s*(.92*streak+.53*band(y-crest,.114)
                  +.35*band(y+1.06-.29*np.sin(x*4.7)+.16*u+.05*tooth,.145)
                  +.31*band(y+2.92-.38*np.cos(x*4.)-.29*u+.09*tooth,.144))
        # Keep the scalp crest. The lower locks use short broken strokes
        # beside each parting. Interpolation between neighbouring points
        # feathers the two edges in the rendered and material previews.
        amount = (t<1.5)*np.clip((-y-.035)/.42,0,1)
        phase = .55*abs(x)-.88*z+1.37*np.clip((x+.28)/.56,0,1)
        wave = np.sin(7.3*t+.75*phase)
        flow = u+.177*wave+.122*np.cos(10.7*t-.67*phase)
        parting = flow+.264+.208*np.sin(5.27*t+1.6*phase)
        turn = np.clip((np.sin(12.6*t+.975*phase)+.49)/1.28,0,1)
        catch = np.clip((np.cos(13.31*t+1.7*phase)+.71)/1.66,0,1)
        def fibre(d,width):
            return np.clip(1-abs(d)/width,0,1)*np.clip(edge*5,0,1)
        glints = (.293*catch*band(y+1.35-.68*wave+.093*u+.109*tooth,.129)
                  +.287*turn*band(y+2.84+.49*np.cos(3.2*t+phase)+.18*u+.11*tooth,.135))
        strands = (.282*catch*fibre(parting+.181,.192)
                   +.155*turn*fibre(flow+.627-.266*turn,.16))
        spec += amount*((strands+glints)*s-spec)
        cuts = ((.129+.241*turn)*fibre(parting,.117+.066*turn)
                +(.091+.181*catch)*fibre(flow-.581+.241*wave,.158)
                +.157*catch*fibre(parting+.394+.097*wave,.105))
        rim = (.75-.294*amount)*np.clip(1-edge*25,0,1)*np.clip(t*5,0,1)
        return spec,rim+amount*cuts
    else:
        # Broad highlights are painted per strand. Keep the secondary
        # filament and the tapered ink widths from the lock in the viewport.
        inset,shade,width,style = source.data(part['pen'],4).T
        fine = (style<.75).astype(float)
        ink = np.clip(1.0-inset/np.maximum(.02,np.abs(width)),0,1)
        ink *= (.79-.18*fine)*np.clip((t-.013)*13,0,1)
        ink += .073*np.clip(.4-shade,0,1)*(width>0)*(1-.66*fine)
        glint = .6*streak*s*(width>0)
        return glint,np.where(style>.1,ink,.73*np.clip(1-edge*24,0,1)*np.clip(t*5,0,1))


def material_for(source, part, obj, atlas):
    name = part['id']
    mat,tree,surface = base_material(name+' · Color')
    obj.data.materials.append(mat)
    rgba = attr_values(obj.data.color_attributes['Hajimi'].data, 4, 'color')
    mat.diffuse_color = np.median(rgba,axis=0)
    colors = tree.nodes.new('ShaderNodeVertexColor')
    colors.layer_name = 'Hajimi'
    colors.location = (-530, 240)
    link = tree.links.new
    result = colors.outputs['Color']
    if name=='Face':
        coords = tree.nodes.new('ShaderNodeTexCoord')
        coords.location = (-980, -150)
        scale = tree.nodes.new('ShaderNodeVectorMath')
        scale.operation = 'MULTIPLY_ADD'
        scale.name = 'Expression'
        scale.label = '4 × 8 · Expression sheet'
        scale.location = (-730,-150)
        scale.inputs[1].default_value = (.25,1/8,1)
        scale.inputs[2].default_value = (0,7/8,0)
        link(coords.outputs['UV'],scale.inputs[0])
        texture = tree.nodes.new('ShaderNodeTexImage')
        texture.location = (-485,-130)
        texture.image = atlas
        texture.extension = 'EXTEND'
        link(scale.outputs[0],texture.inputs[0])
        mul = tree.nodes.new('ShaderNodeMixRGB')
        mul.blend_type = 'MULTIPLY'
        mul.location = (120,80)
        mul.inputs[0].default_value = 1
        link(result, mul.inputs[1])
        link(texture.outputs[0],mul.inputs[2])
        result = mul.outputs[0]
    elif name in ('Fringe','Hair'):
        spec,rim = ink_colors(source,part,obj.data)
        for i,(label,value,color) in enumerate([('Sheen',spec,(.71,.8,1.,1.)),('Ink',rim,(.038,.023,.105,1.))]):
            attr = obj.data.attributes.new(label,'FLOAT','POINT')
            set_points(attr.data,value,'value')
            n = tree.nodes.new('ShaderNodeAttribute')
            n.attribute_name = label
            n.location = (-570+i*300,-130)
            mix = tree.nodes.new('ShaderNodeMixRGB')
            mix.location = (-200+i*310,140)
            link(n.outputs['Fac'],mix.inputs[0])
            link(result,mix.inputs[1])
            mix.inputs[2].default_value = color
            result = mix.outputs[0]
    link(result,surface)
    return tree


def packed_image(path):
    image = bpy.data.images.load(str(path), check_existing=True)
    image.pack()
    image.filepath_raw = '//' + path.name
    return image


def short_range_shading(source, surfaces, *, groups=None):
    """Bake local contact shading. Use the more exposed face of thin fabric.

    Each moving part has its own occluders so shadows from the hand are
    never baked onto the face and the legs do not leave shadows in the air.
    """
    axes = [Vector(v).normalized() for v in
            ((.18,-1,.35),(-.93,-.30,.26),(.44,.19,1),(-.74,.7,.67),
             (.92,.62,-.41),(.65,-.76,-.88))]
    if groups is None:
        groups = [('Fringe','Crown','Hair','Pins','Clip','Ear.L','Ear.R'),
                  ('Skirt',),('Bodice',),('Arm.L',),('Arm.R',),('Leg.L',),('Leg.R',),('Tail',)]
        if 'Swept' in surfaces:
            groups.append(('Swept',))
    for group in groups:
        triangles, points, n = [],[],0
        for pid in group:
            p = source.parts[pid]
            points.append(source.coords(p))
            triangles.append(source.data(p['faces'],3).astype(np.int32)+n)
            n += len(points[-1])
        tree = BVHTree.FromPolygons(np.vstack(points).tolist(),np.vstack(triangles).tolist(),all_triangles=True)
        for pid, coords in zip(group,points):
            mesh = surfaces[pid].data
            normals = attr_values(mesh.vertices,3,'normal')
            radius = (.165 if pid in ('Crown','Fringe','Hair') else .135)*SCALE
            eps = .0035*SCALE
            blocked = np.zeros((len(coords), 2),dtype=np.float32)
            for direction in axes:
                positive = (normals @ np.asarray(direction) > 0).astype(np.int32)
                weight = .28+.72*np.abs(normals @ np.array(direction))
                v = direction*eps
                a = np.fromiter((tree.ray_cast(Vector(pt)+v,direction,radius)[3] or radius for pt in coords), float)
                b = np.fromiter((tree.ray_cast(Vector(pt)-v,-direction,radius)[3] or radius for pt in coords), float)
                a = weight * (1-a/radius)**1.5
                b = weight * (1-b/radius)**1.5
                blocked[:,0] += np.where(positive,a,b)
                blocked[:,1] += np.where(positive,b,a)
            ao = np.minimum(1.,blocked.min(axis=1)/3.1)
            edges = np.empty(len(mesh.edges)*2,dtype=np.int32)
            mesh.edges.foreach_get('vertices',edges)
            neighbors = edges.reshape(-1,2)[:,::-1].reshape(-1)
            denom = np.bincount(edges,minlength=n if len(group)==1 else len(coords)).clip(1)
            for _ in range(2):
                ao = .37*ao + .63*np.bincount(edges,weights=ao[neighbors],minlength=len(coords))/denom
            colors = mesh.color_attributes['Hajimi']
            rgba = attr_values(colors.data,4,'color')
            intensity = .52 if pid in ('Skirt','Bodice') else .45
            # Retain a violet bounce in the creases; do not darken tiny gold glints.
            light = np.clip((rgba[:,:3].max(axis=1)-.77)*4,0,1)
            ao = (ao*(1-.32*light)).reshape(-1,1)
            rgba[:,:3] *= 1 - intensity*ao*np.array([.91,1.,.59])
            set_points(colors.data,rgba,'color')
    print("Baked contact shading into editable point colors.",flush=True)
