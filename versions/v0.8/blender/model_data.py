"""Import the web rest pose with stable point IDs and Blender-native weights."""
from pathlib import Path
import json
import bpy
import numpy as np
from mathutils import Matrix, Vector

SCALE = .14
# Three.js is Y-up with the character looking along +Z. Blender is Z-up.
C = Matrix(((SCALE, 0, 0, 0), (0, 0, -SCALE, 0),
            (0, SCALE, 0, 10.60 * SCALE), (0, 0, 0, 1)))
CI = C.inverted()


def matrix(numbers):
    return Matrix(np.array(numbers).reshape(4, 4).T)


def transform(points, mat, delta=False):
    m = np.array(mat)
    return points @ m[:3, :3].T + (0 if delta else m[:3, 3])


def attr_values(attr, width, field):
    out = np.empty((len(attr), width), dtype=np.float32)
    attr.foreach_get(field, out.reshape(-1))
    return out


def set_points(seq, points, field='co'):
    seq.foreach_set(field, np.ascontiguousarray(points, dtype=np.float32).reshape(-1))


def collection(name, owner):
    group = bpy.data.collections.new(name)
    owner.children.link(group)
    return group


MANIFEST = 'Hajimi · Bindings.json'


class Source:
    """On first creation read the construction buffers. Reopen from the
    embedded rig manifest thereafter, without any external mesh cache."""
    def __init__(self, folder, create=False):
        self.folder = Path(folder)
        if create:
            self.info = json.loads((self.folder / 'scene.json').read_text())
            self.blob = (self.folder / 'geometry.bin').read_bytes()
        else:
            text = bpy.data.texts.get(MANIFEST)
            if text is None:
                raise RuntimeError('Missing embedded Hajimi rig bindings in the open Blender project')
            self.info = json.loads(text.as_string())
        self.parts = {p['id']: p for p in self.info['parts']}

    def embed(self):
        info = {k:self.info[k] for k in ('nodes','bones','tiles','fps','markers','frames')}
        keep = ('id','name','rest','anchor','bones','grip')
        info['parts'] = [{k:p[k] for k in keep if k in p} for p in self.parts.values()]
        text = bpy.data.texts.new(MANIFEST)
        text.use_fake_user = True
        text.write(json.dumps(info,ensure_ascii=False,separators=(',',':')))

    def data(self, desc, cols):
        return np.frombuffer(self.blob, '<' + desc['type'],
                             desc['count'], desc['offset']).reshape(-1, cols)

    def coords(self, part):
        return transform(self.data(part['position'], 3), C @ matrix(part['rest']))


def editable_faces(tris, flip):
    # Rejoin the regular parametric surface cells for proper edit-mode edge
    # loops. Keep authored triangular facets, tips and polygon fans intact.
    cells = []
    i = 0
    rows = tris.tolist()
    while i < len(rows):
        a, b, c = rows[i]
        if b == a + 1 and c > b + 1 and i + 1 < len(rows) and rows[i + 1] == [c, b, c + 1]:
            cells.append((a, c, c + 1, b) if flip else (a, b, c + 1, c))
            i += 2
        else:
            cells.append((a, c, b) if flip else (a, b, c))
            i += 1
    return cells


def make_mesh(source, part, group):
    name = part['id']
    mat = C @ matrix(part['rest'])
    co = source.coords(part)
    tris = source.data(part['faces'], 3)
    geo = bpy.data.meshes.new(name)
    geo.from_pydata(co.tolist(), [], editable_faces(tris, mat.to_3x3().determinant() < 0))
    geo.update()
    if len(geo.vertices) != len(co):
        raise RuntimeError('Invalid mesh in ' + name)
    geo.polygons.foreach_set('use_smooth', np.ones(len(geo.polygons), dtype=np.bool_))
    obj = bpy.data.objects.new(name + ' · ' + part['name'], geo)
    group.objects.link(obj)
    obj['hajimi_id'] = name
    obj['source_digest'] = part['source']
    point_id = geo.attributes.new('Hajimi_ID', 'INT', 'POINT')
    point_id.data.foreach_set('value', np.arange(len(co), dtype=np.int32))
    rgba = np.column_stack((source.data(part['color'], 3), np.ones(len(co))))
    color = geo.color_attributes.new(name='Hajimi', type='FLOAT_COLOR', domain='POINT')
    set_points(color.data, rgba, 'color')
    if 'uv' in part:
        uv = source.data(part['uv'], 2)
        loops = np.empty(len(geo.loops), dtype=np.int32)
        geo.loops.foreach_get('vertex_index', loops)
        uv_map = geo.uv_layers.new(name='UVMap', do_init=False)
        set_points(uv_map.data, uv[loops], 'uv')
    if 'pen' in part:
        for field,column in zip(('Edge','Break','Width','Weight'),source.data(part['pen'],4).T):
            ink = geo.attributes.new('Pen '+field,'FLOAT','POINT')
            set_points(ink.data,column,'value')
    if 'morphs' in part:
        obj.shape_key_add(name='Basis', from_mix=False)
        for desc in part['morphs']:
            key = obj.shape_key_add(name=desc['name'], from_mix=False)
            key.slider_min = -1 if name != 'Face' else 0
            set_points(key.data, co + transform(source.data(desc['vertices'], 3), mat, True))
    if name == 'Hair':
        # A two-key approximation of the free ends for playback in Blender.
        # The web shader adds the finer phase differences per lock.
        obj.shape_key_add(name='Basis', from_mix=False)
        x, y, z = source.data(part['position'], 3).T
        def ramp(x):
            a = np.clip(x, 0, 1)
            return a*a*(3-2*a)
        w = np.maximum(ramp((-y-.48)/4.46), .67*ramp((abs(x)-1.65)/2.07))*(1-ramp((z+.34)/.58))
        for label, delta in [('发梢横摆', np.stack([.19*w, -.018*x*w, -.026*x*w], axis=1)),
                             ('发梢扬起', np.stack([w*0, .104*w, -.185*w], axis=1))]:
            key = obj.shape_key_add(name=label, from_mix=False)
            key.slider_min = -1
            set_points(key.data, co + transform(delta, mat, True))
        # Two editable corrective shapes. The upper locks stay close to
        # the temples. The lower sections bend under gravity and keep the
        # cheek-side tips in front of the shoulder even when looking down.
        rear = 1-ramp((z+.48)/.62)
        for label, angle in [('Down', -.227), ('Up', .192)]:
            # At full upward pitch the nape needs to curl behind the collar
            # above shoulder level. Keep the roots fixed under the rear pins.
            span = .96 if label == 'Up' else 1.23
            loose = rear*ramp((-y-.48)/span) + (1-rear)*ramp((-y-.77)/1.14)
            turn = loose*angle
            dy = y*(np.cos(turn)-1)-z*np.sin(turn)
            dz = y*np.sin(turn)+z*(np.cos(turn)-1)
            dx = np.sign(x)*.045*loose*(1-rear)
            key = obj.shape_key_add(name=label, from_mix=False)
            set_points(key.data, co + transform(np.stack([dx,dy,dz],axis=1),mat,True))
        key = obj.shape_key_add(name='指星', from_mix=False)
        set_points(key.data, co + transform(source.data(part['illustration'],3),mat,True))
    return obj


def bind(obj, source, part, rig):
    if 'anchor' in part:
        obj.vertex_groups.new(name=part['anchor']).add(list(range(len(obj.data.vertices))), 1., 'REPLACE')
    else:
        joints, weights = source.data(part['joints'], 4), source.data(part['weights'], 4)
        for i, bone in enumerate(part['bones']):
            vg = obj.vertex_groups.new(name=bone)
            w = np.where(joints == i, weights, 0).sum(axis=1)
            solid = np.flatnonzero(w >= .999999)
            if len(solid):
                vg.add(solid.tolist(), 1., 'REPLACE')
            for j in np.flatnonzero((w > .000001) & (w < .999999)):
                vg.add([int(j)], float(w[j]), 'REPLACE')
    if 'sections' in part:
        labels = {'lace':'双层褶边','panels':'前后裙片','sash':'腰带','train':'镶边长飘带',
                  'lining':'双色衬缎','tab':'垂链裙片','belt':'腰链与吊坠'}
        name = part.get('id','')
        prefix = '发束 · ' if name=='Hair' else '手部 · ' if name.startswith('Arm.') else '布片 · '
        groups = {}
        for lo,hi,key in part['sections']:
            if key not in groups:
                groups[key] = obj.vertex_groups.new(name=prefix+labels.get(key,key))
            groups[key].add(list(range(lo,hi)),1.,'REPLACE')
    obj.parent = rig
    mod = obj.modifiers.new('Hajimi · Rig', 'ARMATURE')
    mod.object = rig
    mod.use_deform_preserve_volume = False
    mod.use_vertex_groups = True


def linked_parts():
    return {o['hajimi_id']: o for o in bpy.context.scene.objects if 'hajimi_id' in o}
