"""Armature, native action tracks, facial tiles and world-space rig checks."""
import bpy
import numpy as np
from mathutils import Vector
from model_data import C, CI, matrix, attr_values, transform


def build_rig(meta, owner):
    data = bpy.data.armatures.new('Hajimi')
    rig = bpy.data.objects.new('Hajimi · Rig', data)
    owner.objects.link(rig)
    rig.show_in_front = True
    data.display_type = 'OCTAHEDRAL'
    data.show_names = False
    bpy.context.view_layer.objects.active = rig
    rig.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    web = {d['name']: matrix(d['rest']).translation for d in meta['bones']}
    web['root'] = Vector((0, -10.60, 0))
    web['hips'] = Vector((0, -4.28, 0))
    ends = {'root': (0, -10.6, -1), 'head': (0, .82, 0), 'hair': (0, -.8, -1.18),
            'tail': (.05, -4.72, -1.42)}
    along = {'hips': 'spine', 'spine': 'head', 'clavicle':'upper_arm', 'upper_arm': 'elbow', 'forearm': 'hand',
             'hand': 'middle.01', 'thigh': 'shin', 'shin': 'foot'}
    for d in meta['bones']:
        name, parent = d['name'], d['parent']
        side = name[-2:] if name.endswith(('.L', '.R')) else ''
        key = name[:-2] if side else name
        start = web[name]
        sign = 1 if side == '.L' else -1
        if key in ends:
            end = Vector(ends[key])
        elif key in along:
            end = web[along[key]+side]
        elif key.endswith('.01'):
            end = web[key[:-2]+'02'+side]
        elif key.endswith('.02'):
            end = start + .8*(start - web[parent])
        elif key == 'ear':
            end = start + Vector((sign*.316, .6, -.065))
        elif key == 'foot':
            end = start + Vector((.093*sign, -.64, .714))
        elif key == 'drop':
            end = start + Vector((0, -.19, 0))
        elif key == 'cuff':
            start = start.lerp(web['hand'+side], .72)
            end = start + Vector((sign*.216, -.046, .11))
        elif key == 'elbow':
            end = start + Vector((0, 0, -.146))
        else:
            raise ValueError(name)
        bone = data.edit_bones.new(name)
        bone.head, bone.tail = C @ start, C @ end
        if parent:
            bone.parent = data.edit_bones[parent]
        bone.use_connect = False
    bpy.ops.object.mode_set(mode='OBJECT')
    groups = {s:data.collections.new(s) for s in ['Body · 躯干','Limbs · 四肢','Hands · 手指','Hair · 发饰与猫耳']}
    for b in data.bones:
        side = b.name.endswith(('.L', '.R'))
        group = 3 if b.name.startswith(('ear.', 'hair', 'drop.')) else 2 if '.0' in b.name else 1 if side else 0
        list(groups.values())[group].assign(b)
        b.color.palette = ['THEME04','THEME03','THEME09','THEME06'][group]
    rig.select_set(False)
    return rig


def channels(owner, label):
    action = bpy.data.actions.new(label)
    owner.animation_data_create()
    slot = action.slots.new(owner.id_type, owner.name)
    layer = action.layers.new(label)
    bag = layer.strips.new(type='KEYFRAME').channelbag(slot, ensure=True)
    owner.animation_data.action = action
    owner.animation_data.action_slot = slot
    return bag.fcurves


def curve(keys, path, index, group, values, hold=False):
    # Store only the necessary points for static and flat stretches.
    a = np.array(values, dtype=np.float64)
    if len(a) < 2 or np.ptp(a) < 1.e-7:
        return
    keep = np.ones(len(a), dtype=bool)
    if hold:
        keep[1:] = np.abs(np.diff(a)) > 1.e-7
    else:
        keep[1:-1] = np.abs(np.diff(a, 2)) > 1.e-7
    coords = np.column_stack((np.arange(1,len(a)+1),a))[keep]
    f = keys.new(path,index=index,group_name=group)
    f.keyframe_points.add(len(coords))
    f.keyframe_points.foreach_set('co', np.ascontiguousarray(coords, dtype=np.float32).reshape(-1))
    for p in f.keyframe_points:
        p.interpolation = 'CONSTANT' if hold else 'LINEAR'
    f.update()


def animate(meta, rig, surfaces):
    scene = bpy.context.scene
    scene.frame_start, scene.frame_end = 1, meta['frames']
    scene.render.fps = meta['fps']
    for fr, title in meta['markers'].items():
        scene.timeline_markers.new(title, frame=int(fr))
    keys = meta['keys']
    tracks = channels(rig,'Hajimi · Performance')
    order = [b['name'] for b in meta['bones']]
    bases = {name: rig.data.bones[name].matrix_local.copy() for name in order}
    local = {n: [] for n in order}
    for key in keys:
        pose = {n:C @ matrix(m) @ CI @ bases[n] for n,m in zip(order,key['matrices'])}
        for b in meta['bones']:
            name, parent = b['name'], b['parent']
            rel = bases[name].inverted()
            if parent:
                rel = rel @ bases[parent] @ pose[parent].inverted()
            t,q,_ = (rel @ pose[name]).decompose()
            if local[name] and sum(q[i]*local[name][-1][3+i] for i in range(4)) < 0:
                q.negate()
            local[name].append((*t,*q))
    for name, seq in local.items():
        pb = rig.pose.bones[name]
        pb.rotation_mode = 'QUATERNION'
        pb.location = seq[0][:3]
        pb.rotation_quaternion = seq[0][3:]
        for i,values in enumerate(zip(*seq)):
            path = pb.path_from_id('location' if i<3 else 'rotation_quaternion')
            curve(tracks, path, i if i<3 else i-3, name, values)
    # Hold the expression texture on each beat, but interpolate the lip
    # shapes and eyelids. The channels remain editable on the head bone.
    head = rig.pose.bones['head']
    for key,values in [('tile',[k['tile'] for k in keys]),
                       ('blink',[k['blink'] for k in keys]),
                       ('down',[k['down'] for k in keys]),
                       ('up',[k['up'] for k in keys]),
                       ('smile',[k['morphs']['Face'][0] for k in keys]),
                       ('round_lips',[k['morphs']['Face'][1] for k in keys])]:
        head[key] = values[0] if key=='tile' else float(values[0])
        head.id_properties_ui(key).update(min=0,max=15 if key=='tile' else 1)
        curve(tracks,head.path_from_id()+'["'+key+'"]',0,'Expression',values,key=='tile')
    for pid in keys[0]['morphs']:
        shape = surfaces[pid].data.shape_keys
        tracks = channels(shape, 'Hajimi · '+pid)
        for i,k in enumerate(list(shape.key_blocks)[1:]):
            if pid=='Face' and k.name!='抬颌':
                continue
            seq = [f['morphs'][pid][i] for f in keys]
            k.value = seq[0]
            curve(tracks,k.path_from_id('value'),0,pid,seq)
    scene.frame_set(1)


def validate_animation(meta, surfaces):
    scene = bpy.context.scene
    largest, count = 0, 0
    for key in meta['keys']:
        if 'check' not in key:
            continue
        scene.frame_set(key['frame'])
        dg = bpy.context.evaluated_depsgraph_get()
        for name, test in key['check'].items():
            ob = surfaces[name].evaluated_get(dg)
            refs = np.array(test)
            ids = refs[:,0].astype(int)
            result = attr_values(ob.data.vertices,3,'co')[ids]
            coords = transform(result, CI @ ob.matrix_world)
            err = np.linalg.norm(coords - refs[:,1:],axis=1)
            largest = max(largest, err.max())
            count += len(err)
            if err.max() > .001:
                raise RuntimeError(f"Rig mismatch in {name}, frame {key['frame']}, max distance {err.max():.6g}")
    scene.frame_set(1)
    print(f'Blender rig verified on {count} points. Max deviation in model units {largest:.6g}',flush=True)
