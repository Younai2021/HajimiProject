"""Export the editable Blender rest surfaces, skin weights and shape keys."""
import base64
import json
import zlib
import bpy
import numpy as np
from model_data import CI, attr_values, matrix, transform, linked_parts


def pack(array):
    return base64.b64encode(zlib.compress(np.ascontiguousarray(array).tobytes(),9)).decode('ascii')


def colors(rgb):
    c = rgb[:,:3].clip(0,1)
    srgb = np.where(c<=.0031308,c*12.92,1.055*c**(1/2.4)-.055)
    return pack(np.round(srgb*255).astype('u1'))


def displacement(values,scale):
    quant = np.rint(values * scale)
    if not np.isfinite(quant).all() or np.amax(np.abs(quant))>32767:
        raise ValueError('A sculpted point moved outside the supported correction range.')
    return pack(quant.astype('<i2')) if np.any(quant) else None


def skin_weights(geo, ob, bones, ids):
    """Read actual painted groups. Ignore non-deforming selection sets."""
    groups = {group.index:bones.index(group.name) for group in ob.vertex_groups if group.name in bones}
    index = np.zeros((len(geo.vertices),4),dtype=np.uint8)
    weight = np.zeros(index.shape,dtype=np.float32)
    for i,v in enumerate(geo.vertices):
        items = [(w.weight,groups[w.group]) for w in v.groups if w.group in groups and w.weight>0]
        if not items:
            raise RuntimeError(f'No deform weights on {ob.name} vertex {i}')
        for j,(value,joint) in enumerate(sorted(items,reverse=True)[:4]):
            weight[i,j] = value
            index[i,j] = joint
    weight /= weight.sum(axis=1,keepdims=True)
    return {'bones':bones,'skinIndex':pack(index[ids]),'skinWeight':pack(weight[ids])}


def ornaments(source):
    dg = bpy.context.evaluated_depsgraph_get()
    binding = {b['name']: matrix(b['rest']).inverted() @ CI for b in source.info['bones']}
    combined = {}
    for ob in bpy.context.scene.objects:
        if 'hajimi_attachment' not in ob or ob.hide_render:
            continue
        name = ob['hajimi_attachment']
        if not name.startswith('drop.'):
            raise ValueError('Invalid attachment '+name)
        obj = ob.evaluated_get(dg)
        geo = obj.to_mesh()
        try:
            geo.calc_loop_triangles()
            mat = binding[name] @ obj.matrix_world
            points = transform(attr_values(geo.vertices,3,'co'),mat)
            positions, col, faces = combined.setdefault(name, ([],[],[]))
            # Keep facet edges crisp. Only split a point if the material changes.
            ids = {}
            for t in geo.loop_triangles:
                shade = geo.materials[t.material_index].diffuse_color
                for vertex in t.vertices:
                    key = (vertex,t.material_index)
                    if key not in ids:
                        ids[key] = len(positions)
                        positions.append(points[vertex])
                        col.append(tuple(shade))
                    faces.append(ids[key])
        finally:
            obj.to_mesh_clear()
    return [dict(joint=name,position=pack(np.array(v,dtype='<f4')),color=colors(np.array(c)),
                 index=pack(np.array(f,dtype='<u4'))) for name,(v,c,f) in combined.items()]


def _samples(geo,pid,vertices,triangles):
    """Split a shared Blender point only where UV, paint or brush data differ.
    Each split still inherits the source position, deformation and shape keys.
    Read both the original POINT paint and the welded CORNER layout.
    """
    data = {}
    def attribute(label,width,field):
        layer = geo.attributes[label]
        values = attr_values(layer.data,width,field)
        if layer.domain=='POINT':
            return values[vertices]
        if layer.domain=='CORNER':
            return values
        raise ValueError('Unexpected attribute domain for '+label)

    data['color'] = attribute('Hajimi',4,'color')
    if geo.uv_layers.active:
        data['uv'] = attr_values(geo.uv_layers.active.data,2,'uv')
    if pid=='Fringe':
        data['pen'] = np.hstack([attribute('Pen '+name,1,'value')
                                 for name in ('Edge','Break','Width','Weight')])

    # np.unique sorts primarily by point, then by the attributes of its corners.
    _,samples,remap = np.unique(np.column_stack([vertices,*data.values()]),axis=0,
                                return_index=True,return_inverse=True)
    return vertices[samples],remap.ravel()[triangles],{k:v[samples] for k,v in data.items()}


def native_layer(pid,ob,part=None):
    """Preserve UV islands and export the actual saved topology. Parent node
    transforms are reapplied in the player, so store vertices in local space."""
    geo = ob.data
    geo.calc_loop_triangles()
    mat = CI @ ob.matrix_world
    if part:
        mat = matrix(part['rest']).inverted() @ mat
    ref = geo.shape_keys.reference_key.data if geo.shape_keys else geo.vertices
    base = attr_values(ref,3,'co')
    triangles = np.empty((len(geo.loop_triangles),3),dtype=np.int32)
    geo.loop_triangles.foreach_get('loops',triangles.ravel())
    vertices = np.empty(len(geo.loops),dtype=np.int32)
    geo.loops.foreach_get('vertex_index',vertices)
    layer = dict(id=pid)
    ids,index,data = _samples(geo,pid,vertices,triangles)
    for field in ('pen','uv'):
        if field in data:
            layer[field] = pack(data[field].astype('<f4'))
    if mat.to_3x3().determinant() < 0:
        index = index[:,::-1]
    if part:
        if 'bones' in part:
            layer.update(skin_weights(geo,ob,part['bones'],ids))
            if pid=='Body' and ob.get('Hajimi mannequin fit'):
                from released_weights import JOINTS, released
                points, weights = released(ob)
                # Expand the same four influences to both sides of UV seams.
                # A sparse patch keeps the original binding available on toggle.
                lookup = np.full(len(base), -1, dtype=np.int32)
                lookup[points] = np.arange(len(points))
                selected = np.flatnonzero(lookup[ids] >= 0)
                layer['released'] = dict(
                    bones=[part['bones'].index(k) for k in JOINTS],
                    vertices=pack(selected.astype('<u4')),
                    weights=pack(weights[lookup[ids[selected]]]))
        if 'grip' in part:
            layer['grip'] = part['grip']
    pos = transform(base,mat)
    layer['position'] = pack(pos[ids].astype('<f4'))
    if part:
        # Adjacent triangles tend to reuse vertices. Delta coding before
        # DEFLATE reduces the offline payload without loss of precision.
        layer['triangles'] = pack(np.diff(index.ravel(),prepend=0).astype('<i4'))
    else:
        layer['index'] = pack(index.astype('<u4'))
    tint = data['color']
    layer['color'] = colors(tint)
    if np.any(tint[:,3]<.999):
        layer['coverage'] = pack(np.rint(tint[:,3].clip(0,1)*255).astype('u1'))
    if geo.shape_keys:
        keys = {}
        scales = {}
        for key in list(geo.shape_keys.key_blocks)[1:]:
            d = attr_values(key.data,3,'co')-base
            values = transform(d,mat,True)[ids]
            # A rounded lip corner can be thinner than a body correction's
            # quantisation step. Use the full signed range per portrait key.
            scale = 8192
            if not part:
                peak = np.amax(np.abs(values))
                while scale < 131072 and peak*scale*2 <= 32767:
                    scale *= 2
            delta = displacement(values,scale)
            if delta and scale!=8192:
                scales[key.name] = scale
            if delta or part:
                keys[key.name] = delta or pack(np.zeros((len(ids),3),dtype='<i2'))
        layer['shapes'] = keys
        if scales:
            layer['scales'] = scales
    return layer


def publish(source):
    scene = bpy.context.scene
    rig = next(o for o in scene.objects if o.type=='ARMATURE' and 'head' in o.data.bones)
    primary = linked_parts()
    portrait = {'Face':primary.pop('Face')}
    portrait.update({o['portrait_id']:o for o in scene.objects if 'portrait_id' in o})
    if primary.keys()!=source.parts.keys():
        raise RuntimeError('Mesh set differs from the authored Blender source')
    pose = rig.data.pose_position
    rig.update_tag()
    rig.data.pose_position = 'REST'
    bpy.context.view_layer.update()
    try:
        parts = [native_layer(i,primary[i],p) for i,p in source.parts.items()]
        assets = ornaments(source)
        faces = [native_layer(k,ob) for k,ob in sorted(portrait.items())]
        result = {'schema':3,'blender':bpy.app.version_string,'meshes':parts,'nodes':source.info['nodes'],
                  'portrait':faces,'accessories':assets}
        file = source.folder/'hajimi.json'
        file.write_text(json.dumps(result,separators=(',',':')),encoding='utf8')
        print('Published',len(parts),'rest meshes,',len(faces),'portrait pieces and',
              len(assets),'attachments in',file.stat().st_size,'bytes',flush=True)
    finally:
        rig.data.pose_position = pose
        rig.update_tag()
        bpy.context.view_layer.update()
