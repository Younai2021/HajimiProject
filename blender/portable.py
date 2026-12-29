"""Optional GLB exchange export. All changes here are in the disposable process."""
import json
import struct
from pathlib import Path
import bpy
import numpy as np
from model_data import attr_values, set_points, linked_parts
from verify import BODY_TRACKS


def freeze_sheen(mesh):
    colors = mesh.color_attributes['Hajimi']
    rgba = attr_values(colors.data,4,'color')
    for channel,tint in [('Sheen',(.71,.8,1.)),('Ink',(.038,.023,.105))]:
        if channel not in mesh.attributes:
            continue
        amount = attr_values(mesh.attributes[channel].data,1,'value')
        rgba[:,:3] += amount * (np.asarray(tint)-rgba[:,:3])
    set_points(colors.data,rgba,'color')


def packed_texture(obj):
    nodes = obj.data.materials[0].node_tree.nodes
    image = next((n.image for n in nodes if n.type=='TEX_IMAGE' and n.image and n.image.packed_file),None)
    if image is None:
        raise RuntimeError('Expected a packed texture on '+obj.name)
    return image


def smile_texture(sheet):
    # Blender starts at the bottom. Take the upper-left square of the sheet.
    w,h = sheet.size
    size = 1024
    if (w,h)!=(4*size,8*size):
        raise RuntimeError('Expected a packed 4 × 8 expression sheet')
    pixels = np.empty((h,w,4),dtype=np.float32)
    sheet.pixels.foreach_get(pixels.ravel())
    image = bpy.data.images.new('Smile',width=size,height=size,alpha=False)
    image.pixels.foreach_set(pixels[-size:,:size].ravel())
    image.update()
    return image


def unlit(mat,texture=None,coverage=False,jewel=False):
    # Keep the baked toon lighting. glTF multiplies base color by COLOR_0.
    mat.use_nodes = True
    tree = mat.node_tree
    tree.animation_data_clear()
    tree.nodes.clear()
    output = tree.nodes.new('ShaderNodeOutputMaterial')
    if texture is not None:
        color = tree.nodes.new('ShaderNodeTexImage')
        color.image = texture
        color.extension = 'EXTEND'
    elif coverage:
        color = tree.nodes.new('ShaderNodeVertexColor')
        color.layer_name = 'Hajimi'
    else:
        color = tree.nodes.new('ShaderNodeRGB')
        color.outputs[0].default_value = mat.diffuse_color[:] if jewel else (1,1,1,1)
    shader = color.outputs[0]
    if coverage:
        # Connecting both outputs of the same image tells Blender to export
        # BLEND. The PNG itself is opaque. COLOR_0 carries the coverage.
        clear = tree.nodes.new('ShaderNodeBsdfTransparent')
        blend = tree.nodes.new('ShaderNodeMixShader')
        tree.links.new(color.outputs['Alpha'],blend.inputs[0])
        tree.links.new(clear.outputs[0],blend.inputs[1])
        tree.links.new(shader,blend.inputs[2])
        shader = blend.outputs[0]
    tree.links.new(shader,output.inputs['Surface'])


def split_veil(mesh):
    # Separate just the feathered triangles for glTF. The rest of the
    # closed fringe stays opaque, including its self-overlapping tips.
    alpha = attr_values(mesh.color_attributes['Hajimi'].data, 4, 'color')[:, 3]
    if not np.any(alpha < .999):
        return
    ids = np.empty(len(mesh.loops), dtype=np.int32)
    mesh.loops.foreach_get('vertex_index', ids)
    starts = np.empty(len(mesh.polygons), dtype=np.int32)
    mesh.polygons.foreach_get('loop_start', starts)
    selected = np.minimum.reduceat(alpha[ids], starts) < .999
    veil = mesh.materials[0].copy()
    veil.name = 'Fringe · Lash veil'
    unlit(veil, coverage=True)
    mesh.materials.append(veil)
    mesh.polygons.foreach_set('material_index', selected.astype(np.int32)*(len(mesh.materials)-1))
    mesh.update()


def cover_eye(obj,rig):
    # Depth testing of transparent highlights varies by glTF viewer. At full
    # closure tuck the optical layers into the socket for a clean lash line.
    key = obj.shape_key_add(name='Occluded',from_mix=False)
    coords = attr_values(key.data,3,'co')
    coords[:,1] += .006
    set_points(key.data,coords)
    driver = key.driver_add('value').driver
    var = driver.variables.new()
    var.name = 'blink'
    var.type = 'SINGLE_PROP'
    var.targets[0].id = rig
    var.targets[0].data_path = rig.pose.bones['head'].path_from_id()+'["blink"]'
    driver.expression = 'smoothstep(.88,1.,blink)'


def validate_glb(dest,parts,attachments,rig):
    with dest.open('rb') as stream:
        tag,version,size,n,typ = struct.unpack('<4sIII4s',stream.read(20))
        if (tag,version,size,typ)!=(b'glTF',2,dest.stat().st_size,b'JSON'):
            raise RuntimeError('Invalid GLB header')
        data = json.loads(stream.read(n))
        length,chunk = struct.unpack('<I4s',stream.read(8))
        if chunk!=b'BIN\0' or stream.tell()+length!=size:
            raise RuntimeError('Invalid GLB binary chunk')
    for section in ('animations','skins','images','meshes','buffers'):
        if not data.get(section):
            raise RuntimeError('Missing GLB '+section)
    if (any('uri' in item for key in ('buffers','images') for item in data[key])
            or any('bufferView' not in image for image in data['images'])):
        raise RuntimeError('External file dependency in GLB')

    nodes = data['nodes']
    joints = {nodes[i]['name'] for i in data['skins'][0]['joints']}
    index = {n['name']:i for i,n in enumerate(nodes) if 'mesh' in n}
    if not set(rig.data.bones.keys()) <= joints:
        raise RuntimeError('Missing GLB joints')
    missing = {o.name for o in [*parts.values(),*attachments]}-index.keys()
    if missing:
        raise RuntimeError('Missing GLB meshes: '+', '.join(sorted(missing)))
    parents = {i:n['name'] for n in nodes for i in n.get('children',[])}
    for obj in attachments:
        if parents.get(index[obj.name])!=obj['hajimi_attachment']:
            raise RuntimeError('Detached GLB ornament '+obj.name)
    tracks = [c['target'] for a in data['animations'] for c in a['channels']]
    if not any(t['path']=='rotation' and nodes[t['node']]['name'] in joints for t in tracks):
        raise RuntimeError('Missing skeletal animation')
    targets = {t['node'] for t in tracks if t['path']=='weights'}
    if 'Body' not in parts:
        raise RuntimeError('Missing separate Body in GLB export')
    textures = {}
    for name,obj in parts.items():
        kind = name.partition('.')[0]
        i = index[obj.name]
        mesh = data['meshes'][nodes[i]['mesh']]
        if 'skin' not in nodes[i]:
            raise RuntimeError('Unbound GLB mesh '+name)
        if name=='Body':
            names = mesh.get('extras',{}).get('targetNames',[])
            expected = list(obj.data.shape_keys.key_blocks.keys())[1:]
            if i not in targets or names!=expected or not BODY_TRACKS.keys()<=set(names):
                raise RuntimeError('Missing or renamed GLB body animation channels')
        if kind in ('Lids','Lashes') and (i not in targets or 'Blink' not in mesh['extras']['targetNames']):
            raise RuntimeError('Missing GLB blink track on '+name)
        blended = False
        for prim in mesh['primitives']:
            mat = data['materials'][prim['material']]
            attrs = prim['attributes']
            if name=='Body' and (not {'JOINTS_0','WEIGHTS_0'}<=attrs.keys() or
                                  len(prim.get('targets',[]))!=len(expected)):
                raise RuntimeError('Body geometry lost skin weights or morph targets in GLB')
            if 'COLOR_0' not in attrs or 'KHR_materials_unlit' not in mat.get('extensions',{}):
                raise RuntimeError('Missing baked colors on '+name)
            if mat.get('alphaMode')=='BLEND':
                blended = data['accessors'][attrs['COLOR_0']]['type']=='VEC4'
            if kind in ('Face','Lids','Iris'):
                image = mat['pbrMetallicRoughness'].get('baseColorTexture')
                if not image or 'TEXCOORD_0' not in attrs:
                    raise RuntimeError('Missing GLB texture on '+name)
                textures.setdefault(kind,set()).add(data['textures'][image['index']]['source'])
        if kind=='Lids' and blended:
            raise RuntimeError('The sewn eyelids must write depth on '+name)
        if kind=='Spark' and not blended:
            raise RuntimeError('Missing vertex alpha on '+name)
        if kind=='Fringe' and obj.get('Hajimi temple flow',0)>=4:
            if not blended or len(mesh['primitives'])<2:
                raise RuntimeError('Missing local lash transparency on the fringe')
    if textures['Face']!=textures['Lids'] or textures['Face'] & textures['Iris']:
        raise RuntimeError('Incorrect face or iris image binding')
    print('GLB contains',len(data['meshes']),'meshes,',len(joints),
          'joints and',len(data['animations']),'animation(s).',flush=True)


def export_glb(source):
    scene = bpy.context.scene
    rig = next(o for o in scene.objects if o.type=='ARMATURE' and 'head' in o.data.bones)
    # Retain the timeline drivers while neutralizing viewport-only overrides.
    rig.data.pose_position = 'POSE'
    for key,value in [('Expression',0),('Swept',False),('Look X',0.),('Look Y',0.)]:
        rig[key] = value
    rig.update_tag()
    scene.frame_set(scene.frame_start)
    bpy.context.view_layer.update()
    bpy.ops.object.select_all(action='DESELECT')
    rig.hide_set(False)
    rig.select_set(True)
    parts = linked_parts()
    parts.pop('Swept',None)
    parts.update({o['portrait_id']:o for o in scene.objects if 'portrait_id' in o})
    for side in ('.L','.R'):
        for key in ('Eyeball','Iris','Spark','Lids','Lashes','Brows'):
            if key+side not in parts:
                raise RuntimeError('Missing portrait component '+key+side)
    face = smile_texture(packed_texture(parts['Face']))
    for name,obj in parts.items():
        obj.hide_set(False)
        obj.select_set(True)
        if name in ('Fringe','Hair'):
            freeze_sheen(obj.data)
        kind = name.partition('.')[0]
        if kind in ('Eyeball','Iris','Spark'):
            cover_eye(obj,rig)
        texture = face if kind in ('Face','Lids') else packed_texture(obj) if kind=='Iris' else None
        unlit(obj.data.materials[0],texture,kind=='Spark')
        if name == 'Fringe' and obj.get('Hajimi temple flow',0)>=4:
            split_veil(obj.data)
    attachments = [o for o in scene.objects if 'hajimi_attachment' in o and not o.hide_render]
    jewels = set()
    for obj in attachments:
        obj.hide_set(False)
        obj.select_set(True)
        jewels.update(obj.data.materials)
    for mat in jewels:
        unlit(mat,jewel=True)
    bpy.context.view_layer.objects.active = rig
    dest = Path(source.folder)/'Hajimi.glb'
    dest.parent.mkdir(parents=True,exist_ok=True)
    # Scene sampling keeps bone keys and driver-controlled morphs together.
    result = bpy.ops.export_scene.gltf(
        filepath=str(dest),export_format='GLB',check_existing=False,use_selection=True,
        export_image_format='AUTO',export_vertex_color='NAME',export_vertex_color_name='Hajimi',
        export_all_vertex_colors=False,export_animations=True,export_animation_mode='SCENE',
        export_anim_scene_split_object=False,export_morph_animation=True,
        export_frame_range=True,export_anim_slide_to_zero=True,export_morph_normal=False,
        export_skins=True,export_morph=True,export_extras=False,export_cameras=False,export_lights=False)
    if 'FINISHED' not in result:
        raise RuntimeError('GLB export failed')
    validate_glb(dest,parts,attachments,rig)
