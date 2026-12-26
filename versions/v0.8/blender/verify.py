"""Check saved scene bindings before extracting anything from the master."""
import bpy
import numpy as np
from model_data import linked_parts

BODY_REGIONS = ('Bodice', 'Arm.R', 'Arm.L', 'Leg.R', 'Leg.L', 'Pelvis', 'Feet')
BODY_TRACKS = {f'{name}:{key}':(name,key) for name,keys in (
    ('Arm.R',('收袖','指星')), ('Arm.L',('收袖','指星','舒腕')),
    ('Leg.R',('指星',)), ('Leg.L',('指星',))) for key in keys}


def require(ok,message):
    if not ok:
        raise RuntimeError(message)


def body_regions(mesh):
    region = mesh.attributes.get('Body Region')
    require(region and region.domain=='FACE' and region.data_type=='INT', 'Missing body region labels')
    labels = np.empty(len(mesh.polygons), dtype=np.int32)
    region.data.foreach_get('value', labels)
    require(set(np.unique(labels))==set(range(1,len(BODY_REGIONS)+1)), 'Invalid or incomplete body regions')
    return labels


def verify_body(source, surfaces, rig):
    require('Body' in surfaces, 'Missing independent body mesh')
    body = surfaces['Body']
    body_regions(body.data)
    require(sum(n.get('part')=='Body' for n in source.info['nodes'])==1,
            'Expected one body in the saved web hierarchy')
    require(body.data.shape_keys and BODY_TRACKS.keys()<=set(body.data.shape_keys.key_blocks.keys()),
            'Missing body deformation keys')
    require(body.data.shape_keys.animation_data and body.data.shape_keys.animation_data.action,
            'Missing body action')
    for name in (*BODY_REGIONS[:5], 'Skirt', 'Lining'):
        mesh = surfaces[name].data
        require(mesh!=body.data and len(mesh.polygons)>0, 'Missing clothing on '+name)
        require('Body Region' not in mesh.attributes, 'Unexpected body regions on '+name)
        layer = mesh.attributes.get('VRoid Triangle')
        if layer:
            faces = np.empty(len(layer.data),dtype=np.int32)
            layer.data.foreach_get('value',faces)
            require(not np.any(faces), 'VRoid skin still present in '+name)
    # The web and GLB exporters both use the strongest four weights. A fifth
    # deform group would silently alter the animation relative to Blender.
    bones = set(source.parts['Body']['bones'])
    require(bones<=set(rig.data.bones.keys()), 'Unknown bone in body binding')
    bind = {g.index:g.name for g in body.vertex_groups if g.name in rig.data.bones}
    controls = body.vertex_groups.get('VRoid · 原生控制点')
    require(controls and 'VRoid Point' in body.data.attributes, 'Missing VRoid control group')
    raw = np.empty(len(body.data.vertices),dtype=np.int32)
    body.data.attributes['VRoid Point'].data.foreach_get('value',raw)
    used = set()
    for v in body.data.vertices:
        if (raw[v.index]>0)!=any(g.group==controls.index and g.weight>0 for g in v.groups):
            raise RuntimeError(f'Incorrect control selection on Body vertex {v.index}')
        weights = [(bind[g.group],g.weight) for g in v.groups if g.group in bind and g.weight>0]
        if not 1<=len(weights)<=4 or abs(sum(w for _,w in weights)-1)>1.e-5:
            raise RuntimeError(f'Invalid deform weights on Body vertex {v.index}')
        used.update(name for name,_ in weights)
    require(used<=bones, 'Deforming body bone omitted from web binding')
    required = {'spine','hips'} | {b+s for b in ('upper_arm','hand','thigh','shin','foot','index.02')
                                  for s in ('.L','.R')}
    require(required<=used, 'Missing body weights on '+', '.join(sorted(required-used)))


def check_orbit(scene,rig,surfaces,eyes):
    """Compare evaluated world vertices with the same pose under every lens."""
    require('Camera follow' not in rig and 'Profile' not in rig,'Unexpected camera controls on rig')
    for k in ('Fringe','Clip','Pins'):
        require(not surfaces[k].data.shape_keys,'Unexpected shape keys on '+k)
    cameras = [o for o in scene.objects if o.type=='CAMERA']
    require(len(cameras)>1,'No second camera for the orbit check')
    old = scene.camera, scene.frame_current, rig['Swept']
    samples = [surfaces[k] for k in ('Fringe','Hair','Crown','Clip','Pins','Face')]
    samples.extend(eyes[k] for k in ('Teeth','Tongue','Iris.R','Iris.L'))
    frames = (1,140,515)
    try:
        rig['Swept'] = False
        rig.update_tag()
        graph = bpy.context.evaluated_depsgraph_get()
        for frame in frames:
            scene.frame_set(frame)
            for i,cam in enumerate(cameras):
                scene.camera = cam
                bpy.context.view_layer.update()
                if i==0:
                    expected = {}
                for ob in samples:
                    current = ob.evaluated_get(graph)
                    coords = np.empty(len(current.data.vertices)*3,dtype=np.float32)
                    current.data.vertices.foreach_get('co',coords)
                    matrix = np.array(current.matrix_world)
                    if i==0:
                        expected[ob] = coords,matrix
                        continue
                    points,transform = expected[ob]
                    require(np.array_equal(coords,points) and np.array_equal(matrix,transform),
                            f'{ob.name} moved when switching camera to {cam.name} at {frame}')
    finally:
        scene.camera,frame,rig['Swept'] = old
        rig.update_tag()
        scene.frame_set(frame)
        bpy.context.view_layer.update()
    print(f'Fixed orbit checked on {len(samples)} surfaces at {len(frames)} poses across {len(cameras)} cameras.',flush=True)


def verify(source):
    scene = bpy.context.scene
    layer = bpy.context.view_layer
    rig = next(o for o in scene.objects if o.type=='ARMATURE' and 'head' in o.data.bones)
    surfaces = linked_parts()
    require(set(surfaces)==set(source.parts)|{'Face'},'Web surfaces missing from Blender scene')
    verify_body(source, surfaces, rig)
    eyes = {ob['portrait_id']:ob for ob in scene.objects if 'portrait_id' in ob}
    for side in ['.L','.R']:
        for p in ['Eyeball','Iris','Lids','Spark','Lashes','Brows']:
            require(p+side in eyes,'Missing '+p+side)
        iris = eyes['Iris'+side].data.materials[0].node_tree
        art = next(n.image for n in iris.nodes if n.type=='TEX_IMAGE')
        require(art.packed_file and tuple(art.size)==(2720,1530),'Missing full-resolution iris texture')
    for name,obj in [('Face',surfaces['Face']),('Teeth',eyes['Teeth']),('Tongue',eyes['Tongue'])]:
        keys = obj.data.shape_keys
        required = {'露齿','圆唇','招呼','惊讶','含羞','俯唇'}
        if name=='Face':
            required.add('抬颌')
        require(keys and required<=set(keys.key_blocks.keys()),'Missing oral shape keys on '+name)
        require(not any(k.name.startswith('Side.') for k in keys.key_blocks),
                'View-dependent oral shapes on '+name)
        if keys.animation_data:
            require(all(target.id==rig for c in keys.animation_data.drivers
                        for var in c.driver.variables for target in var.targets),
                    'Oral driver must use the character rig on '+name)
    for obj in [*eyes.values(),*surfaces.values()]:
        shapes = obj.data.shape_keys
        if shapes and shapes.animation_data:
            require(all(c.driver.is_valid for c in shapes.animation_data.drivers),'Invalid drivers on '+obj.name)
    require({b['name'] for b in source.info['bones']} <= set(rig.data.bones.keys()), 'Missing rig bones')
    require(rig.animation_data and rig.animation_data.action,'Missing character action')
    require(all(any(m.type=='ARMATURE' and m.object==rig for m in ob.modifiers)
                for ob in surfaces.values()),'A primary surface is detached from the rig')
    require({'Up','Down'} <= set(surfaces['Hair'].data.shape_keys.key_blocks.keys()),'Missing corrective key')
    face = surfaces['Face'].data.materials[0].node_tree
    sheet = next(n.image for n in face.nodes if n.type=='TEX_IMAGE')
    require(sheet.packed_file and tuple(sheet.size)==(4096,8192),'Face texture is not packed at 4096 × 8192')
    require(face.animation_data and face.animation_data.drivers,'Missing expression controls')
    offset = face.nodes['Expression'].inputs[2]
    lips = surfaces['Face'].data.shape_keys.key_blocks
    old_hair,old_mood = rig['Swept'],rig['Expression']
    options = rig.id_properties_ui('Expression').as_dict()['items']
    require(len(options)==8,'Expected seven expressions and an automatic setting')
    try:
        # No auto-running scripts are needed. Each driver is a simple expression.
        for swept in (True,False):
            rig['Swept'] = swept
            rig.update_tag()
            layer.update()
            for name,hidden in [('Fringe',swept),('Swept',not swept)]:
                obj = surfaces[name]
                require(obj.hide_render==hidden and obj.hide_viewport==hidden,'Inactive fringe switch on '+name)
            for name,label,_,_,choice in options:
                rig['Expression'] = choice
                rig.update_tag()
                layer.update()
                tile = choice-1 if choice else rig.pose.bones['head']['tile']
                x,y,_ = offset.default_value
                require(abs(x-tile%4*.25)+abs(y-(7-tile//4)/8+.5*swept)<1e-6,
                        'Invalid expression on '+label)
                if choice:
                    require(abs(lips['露齿'].value-(name=='Happy'))<1e-5,'Smile key mismatch on '+label)
                    require(abs(lips['圆唇'].value-(name=='Oh')-.64*(name=='Surprise'))<1e-5,
                            'Round lips key mismatch on '+label)
                    for side in ['.L','.R']:
                        keys = eyes['Lids'+side].data.shape_keys.key_blocks
                        shut = name=='Happy' or name=='Wink' and side=='.R'
                        require(keys['Joy'].value==int(shut) and keys['Blink'].value==int(name=='Closed'),
                                'Eyelid mismatch on '+label)
        for obj in scene.objects:
            if obj.type=='EMPTY' and obj.name.startswith('Guide ·'):
                require(obj.data and obj.data.packed_file,'Unpacked reference '+obj.name)
        require(all(c.driver.is_valid for ob in surfaces.values() if ob.animation_data
                    for c in ob.animation_data.drivers),'Driver failed on reload')
    finally:
        rig['Swept'] = old_hair
        rig['Expression'] = old_mood
        rig.update_tag()
        layer.update()
    check_orbit(scene,rig,surfaces,eyes)
    print('Verified saved rig, 7 expressions × 2 hairstyles and packed images.', flush=True)
