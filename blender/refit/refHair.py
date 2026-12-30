"""Isolate the original gemini-body hair surfaces and fit them to the PC rig.

After reference.py run Blender -b --factory-startup -P blender/refit/refHair.py
from the project root. install_hair() also applies this asset in dressed.py.
"""
import base64
import json
from pathlib import Path
import zlib

import bpy
import bmesh
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
ASSET = ROOT / 'src/generated/refHair.json'
# Existing vertex spans in the published Blender scene, including paint seams.
# Do not remove the triangular side sections between bun and scalp.
CUTS = {
    'Crown': (51662, [(8607, 22033), (28464, 41890), (48321, 50615)]),
    'Hair': (79288, [(3479, 7452), (38341, 42313)])
}


def encode(a, dtype):
    return base64.b64encode(zlib.compress(np.asarray(a, dtype=dtype).tobytes(), 9)).decode()


def decode(b, dtype, width):
    return np.frombuffer(zlib.decompress(base64.b64decode(b)), dtype).reshape(-1, width)


def ramp(x, low, high):
    t = np.clip((x - low) / (high - low), 0., 1.)
    return t*t*(3.-2.*t)


def isolate(meshes, n):
    p = meshes[f'p{n}'] * 1000.
    f = meshes[f't{n}']
    colour = meshes[f'c{n}'].astype(float)
    x, y, z = p.T
    if n == 45:
        # The same FBX object includes a strip of the scalp at its base.
        keep = y > 943.
    elif n == 19:
        keep = (x < -58.) & (y > 837.) & (z > -15.) & (z < 57.)
    elif n == 5:
        keep = (x > 65.) & (y > 843.) & (z < 55.)
    else:
        # The hair is fused to both the temple and a patch of fabric.
        # Trace the back of each curl past the collar, retaining flyaways.
        side = 1 if n == 1 else -1
        a = side*(x - 4.)
        floor = np.interp(y, [675, 690, 708, 720, 729, 740, 754, 767],
                          [68, 79, 88, 86, 82, 76, 65, 54])
        edge = np.interp(y, [698, 716, 726, 738, 750, 765],
                         [34, 31, 32, 32, 31, 33])
        keep = (y < 790.) & (a > edge) & (z > floor)
    ids, faces = np.unique(f[keep[f].all(1)].ravel(), return_inverse=True)
    mesh = bpy.data.meshes.new('Extract')
    mesh.from_pydata(p[ids].tolist(), [], faces.reshape(-1, 3).tolist())
    cl = mesh.color_attributes.new(name='pigment', type='FLOAT_COLOR', domain='POINT')
    rgba = np.column_stack((colour[ids]/255., np.ones(len(ids)))).astype('f')
    cl.data.foreach_set('color', rgba.ravel())
    bm = bmesh.new()
    bm.from_mesh(mesh)
    # The FBX repeats vertices on texture seams. Sew before finding islands
    # so a thin free end cannot be removed as a separate patch of cloth.
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=.005)
    unseen = set(bm.verts)
    groups = []
    while unseen:
        group = [unseen.pop()]
        for v in group:
            for e in v.link_edges:
                w = e.other_vert(v)
                if w in unseen:
                    group.append(w)
                    unseen.remove(w)
        groups.append(group)
    groups.sort(key=len, reverse=True)
    if len(groups) > 1:
        bmesh.ops.delete(bm, geom=[v for group in groups[1:] for v in group], context='VERTS')
    # Close cut backs, then smooth only those cuts, preserving sculpted creases.
    boundary = [e for e in bm.edges if e.is_boundary]
    if boundary:
        rim = list({v for e in boundary for v in e.verts})
        for _ in range(4):
            bmesh.ops.smooth_vert(bm, verts=rim, factor=.5,
                                  use_axis_x=True, use_axis_y=True, use_axis_z=True)
        caps = bmesh.ops.holes_fill(bm, edges=boundary, sides=0)['faces']
        if caps:
            bmesh.ops.triangulate(bm, faces=caps)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()
    # Retain the FBX silhouette and its vertex paint in a reduced draw mesh.
    obj = bpy.data.objects.new('RefHair', mesh)
    bpy.context.collection.objects.link(obj)
    modifier = obj.modifiers.new('Reduce', 'DECIMATE')
    budget = 2700 if n == 45 else 11800 if n in (5, 19) else 6900
    modifier.ratio = min(1., budget / len(mesh.vertices))
    obj = obj.evaluated_get(bpy.context.evaluated_depsgraph_get())
    result = obj.data
    pos = np.empty((len(result.vertices), 3), 'f')
    rgba = np.empty((len(pos), 4), 'f')
    tri = np.empty((len(result.loop_triangles), 3), 'i')
    result.vertices.foreach_get('co', pos.ravel())
    result.color_attributes['pigment'].data.foreach_get('color', rgba.ravel())
    result.loop_triangles.foreach_get('vertices', tri.ravel())
    bpy.data.objects.remove(obj.original, do_unlink=True)
    bpy.data.meshes.remove(mesh)
    # Decimation on a cut seam may leave a pair of coincident faces.
    _, unique = np.unique(np.sort(tri, axis=1), axis=0, return_index=True)
    tri = tri[np.sort(unique)]
    print('FBX', n, len(ids), '->', len(pos), len(tri), 'collar fragments', len(groups)-1)
    return pos.astype(float), tri, rgba[:, :3]*255.


def place_tuft(p):
    # Centre line follows the overhanging hook, including its downward tip.
    # Assign each vertex a continuous arc parameter for the expression rig.
    guide = np.array([[-2.5,943.,87.], [-4.7,948.,87.6], [-5.6,953.,86.9],
                      [-4.9,958.,85.5], [-2.5,963.,83.2], [1.3,967.,80.6],
                      [6.,970.,77.], [11.,972.,74.5], [16.,972.9,72.],
                      [21.,972.5,69.5], [25.,971.,66.5], [28.,968.5,63.5],
                      [30.,965.,61.5], [29.6,962.5,59.8]])
    v = np.diff(guide, axis=0)
    a = p[:,None,:]-guide[:-1]
    s = np.clip((a*v).sum(2)/(v*v).sum(1), 0., 1.)
    k = ((a-s[:,:,None]*v)**2).sum(2).argmin(1)
    u = k+s[np.arange(len(p)),k]
    def place(q):
        return (q-guide[0])*.0143+[0.,1.167,.318]
    return place(p), {'spine': place(guide).round(6).tolist(), 'along': encode(u, '<f4')}


def place_curl(p, side, rest):
    q = (p*.001799391493-[.007197,1.5344,.08817])/.14
    # Keep the original joins under the unchanged short temple strands.
    join = ramp(p[:,1], 730., 790.)
    q[:,0] += side*join*.116
    q[:,1] += join*.43
    q[:,2] -= join*.134
    # Reference and PC cross sections in head space. Register the centre
    # of the thick strand separately on each side. The source flyaways keep
    # their depth relative to that strand and pass around the waist ornament.
    h = -q[:,1]
    levels = np.arange(8,31,2)/10
    ref = ([.15,.25,.44,.70,.93,1.10,1.10,1.02,1.08,1.01,.83,.78] if side<0 else
           [.15,.25,.46,.73,.97,1.23,1.31,1.12,.96,.81,.80,.92])
    # Both the donor and the depth deltas are in the same local frame.
    def depth_offset(h):
        return .46*ramp(h,.86,1.79)-.235*ramp(h,2.08,2.84)
    def chart(values):
        # Smooth between fitted sections to keep the silhouette tangent
        # continuous at the turn over the chest.
        return sum(w*np.interp(h+j*.05,levels,values)
                   for j,w in zip(range(-4,5),[1,8,28,56,70,56,28,8,1]))/256.
    source = chart(ref) - depth_offset(h)
    fitted = chart([.15,.19,.278,.465,.723,.942,1.046,1.009,.925,.855,.82,.80])
    weight = ramp(h,.82,1.76)
    q[:,2] += (1-weight)*depth_offset(h) + weight*(fitted+.60*(q[:,2]-source)-q[:,2])
    a = abs(q[:,0])-.042*ramp(h,.77,1.23)-.25*ramp(h,1.74,2.38)+.067*ramp(h,2.56,2.85)
    if side>0:
        a -= .07*ramp(h,2.25,2.58)*(1-ramp(h,2.64,2.88))
        q[:,2] += .069*ramp(h,1.40,1.91)*(1-ramp(h,2.15,2.46))
    q[:,0] = side*a
    q[:,2] += (.242 if side<0 else .199)*ramp(h,2.32,2.77)*(1-ramp(a,.45,.76))
    # The hair shader's brush coordinates run down the strand. Compute a
    # smooth centre and width at each level, without relying on FBX UV seams.
    levels = np.linspace(q[:,1].min(), q[:,1].max(), 70)
    profile = []
    for h in levels:
        xs = q[abs(q[:,1]-h)<.096,0]
        profile.append(np.quantile(xs,[.02,.98]))
    left, right = (np.interp(q[:,1], levels, a) for a in np.array(profile).T)
    width = np.clip((2*q[:,0]-left-right)/np.maximum(.075,right-left),-1.,1.)
    along = np.clip((.36-q[:,1])/3.42,0.,1.)
    out = {'uv': encode(np.column_stack((width, along)), '<f4')}
    # Transfer the existing PC pitch and pointing keys, averaging the
    # painted front layers at each level to avoid a crease across a flyaway.
    a, b = CUTS['Hair'][1][int(side>0)]
    current = decode(rest['position'], '<f4', 3)[a:b]
    levels = np.linspace(-2.71, -.35, 64)
    weights = np.exp(-((levels[:,None]-current[:,1])/.10)**2)
    weights /= weights.sum(1)[:,None]
    shapes = {}
    for name in ['Down', 'Up', '指星']:
        delta = decode(rest['shapes'][name], '<i2', 3)[a:b]
        shift = np.column_stack([np.interp(q[:,1],levels,row) for row in (weights@delta).T])
        shift *= ramp(-q[:,1],.48,.84)[:,None]
        shapes[name] = encode(np.rint(shift), '<i2')
    return q, {**out, 'shapes': shapes}


def hair_paint(p, tri, colour, n, info):
    """Keep the FBX strand lines. Bake a soft secondary light for both viewers."""
    x,y,z = p.T
    tri = tri.astype(int)
    normal = np.zeros_like(p)
    area = np.cross(p[tri[:,1]]-p[tri[:,0]], p[tri[:,2]]-p[tri[:,0]])
    for i in range(3):
        np.add.at(normal,tri[:,i],area)
    if np.sum(normal*p)<0:
        normal *= -1.
    normal /= np.maximum(1e-8,np.linalg.norm(normal,axis=1,keepdims=True))
    key = np.clip(normal@[-.31,.75,.58],0,1)
    def bell(value):
        return np.exp(-value*value)
    def mix(c, target, w):
        return c+(np.asarray(target)-c)*w[:,None]
    # Reduce colour speckling left where texture islands were joined.
    avg = np.zeros_like(colour)
    for i in range(3):
        np.add.at(avg,tri[:,i],colour[tri[:,(i+1)%3]])
    avg /= np.maximum(1,np.bincount(tri.ravel(),minlength=len(p)))[:,None]
    c = .70*colour + .30*avg
    if n in (1,41):
        t = ramp(-y,.63,2.94)
        width = decode(info['uv'],'<f4',2)[:,0]
        # Cool at the shoulder and warm at the curl, matching the back waves.
        hue = mix(np.broadcast_to([115,125,210],c.shape),[216,145,235],ramp(t,.38,.96))
        c = mix(c,hue,.23+.12*t)
        stripe = width+.12*np.sin(3.7*y+.51*x)
        gloss = (.15*bell((stripe-.22)/.20)+.12*bell((stripe+.51)/.07))
        gloss += .21*bell((y+1.40+.15*stripe+.05*np.sin(11*x))/.115)
        gloss *= .57+.43*key
    elif n == 45:
        t = decode(info['along'],'<f4',1)[:,0]/(len(info['spine'])-1)
        hue = mix(np.broadcast_to([109,97,188],c.shape),[209,161,246],t)
        c = mix(c,hue,.19+.15*t)
        gloss = .37*bell((t-.305-.035*normal[:,0])/.073)+.15*bell((t-.69)/.055)
        gloss += .32*bell((t-.33-.045*normal[:,0])/.021)
        gloss *= .66+.34*key
    else:
        c = mix(c,[188,134,222],.27*ramp(-y,-.44,.04))
        # A twisted highlight follows the winding bands around each bun.
        band = y-.52+.115*np.sin(8.*abs(x)+5.*z)+.045*normal[:,1]
        gloss = (.37*bell(band/.073)+.27*bell((band-.077)/.019))*(.52+.48*key)
    c *= (.90+.22*key)[:,None]
    c = mix(c,[196,231,255],gloss)
    return np.clip(np.rint(c+[4,4,1]),0,255)


def generate():
    meshes = np.load(ROOT/'workspace/refit/body.npz')
    rest = next(m for m in json.loads((ROOT/'src/generated/hajimi.json').read_text())['meshes']
                if m['id'] == 'Hair')
    result = {name: dict(count=count, cuts=cuts, pieces=[]) for name,(count,cuts) in CUTS.items()}
    for n in (19,5,45,41,1):
        p, f, colour = isolate(meshes,n)
        info = {}
        layer = 'Crown'
        if n == 45:
            p, info = place_tuft(p)
        elif n in (19,5):
            side = -1 if n == 19 else 1
            p = (p-[-80 if side<0 else 88,878,23])*[.0112,.01135,.0103]+[1.075*side,.422,-.658]
        else:
            layer = 'Hair'
            p, info = place_curl(p, -1 if n==41 else 1, rest)
        # Match the slightly lighter PC palette, keeping highlights painted
        # on the FBX. Never stretch donor UVs across removed fabric.
        c = hair_paint(p, f, colour, n, info)
        assert len(p)<65536 and f.max()<len(p) and np.isfinite(p).all()
        result[layer]['pieces'].append(dict(source=n, position=encode(p, '<f4'),
             color=encode(c, 'B'), faces=encode(f, '<u2'), **info))
    ASSET.write_text(json.dumps(result, separators=(',',':')))
    print('Wrote', ASSET)

def remove_previous(obj, bm):
    if obj.get('hajimi_id') == 'Crown':
        # Only the old buns and tuft extend past these two scalp bounds.
        marked = {v for v in bm.verts if abs(v.co.x) > 1.06*.14 or v.co.z > 1.484+1.33*.14}
        stack = list(marked)
        for v in stack:
            for e in v.link_edges:
                w = e.other_vert(v)
                if w not in marked:
                    stack.append(w)
                    marked.add(w)
    else:
        indices = {g.index for g in obj.vertex_groups if g.name.startswith('发束 · 肩前')}
        if len(indices) != 8:
            raise ValueError('Unexpected PC shoulder lock groups')
        skin = bm.verts.layers.deform.active
        marked = {v for v in bm.verts if any(g in indices for g in v[skin].keys())}
    if not marked or len(marked) > .65*len(bm.verts):
        raise ValueError('Unexpected PC hair topology')
    print('RefHair:', obj.name, 'removed', len(marked))
    bmesh.ops.delete(bm, geom=list(marked), context='VERTS')


def install_hair():
    """Replace only the indicated islands, preserving keys and the armature."""
    asset = json.loads(ASSET.read_text())
    for name, layer in asset.items():
        obj = next(o for o in bpy.context.scene.objects if o.get('hajimi_id') == name)
        mesh = obj.data
        bm = bmesh.new()
        bm.from_mesh(mesh)
        remove_previous(obj, bm)
        head = obj.vertex_groups['head'].index
        if name == 'Hair':
            hair = obj.vertex_groups['hair'].index
        skin = bm.verts.layers.deform.active
        pigment = bm.loops.layers.float_color['Hajimi']
        uv = bm.loops.layers.uv.active
        attr = bm.verts.layers.int['Hajimi_ID']
        uid = max(v[attr] for v in bm.verts)+1
        for part in layer['pieces']:
            n = part['source']
            p = decode(part['position'], '<f4', 3)
            tri = decode(part['faces'], '<u2', 3)
            c = decode(part['color'], 'B', 3)/255.
            rgb = np.where(c <= .04045, c/12.92, ((c+.055)/1.055)**2.4)
            rgba = np.column_stack((rgb, np.ones(len(p)))).tolist()
            xyz = p[:,[0,2,1]]*[.14,-.14,.14]+[0,0,1.484]
            w = ramp(-p[:,1],.48,1.49) if name == 'Hair' else np.zeros(len(p))
            if 'uv' in part:
                coords = decode(part['uv'], '<f4', 2)
            targets = {}
            for key in bm.verts.layers.shape.keys():
                shape = part.get('shapes',{}).get(key)
                points = xyz
                if shape:
                    delta = decode(shape,'<i2',3)/8192.
                    points = xyz + delta[:,[0,2,1]]*[.14,-.14,.14]
                targets[bm.verts.layers.shape[key]] = points.tolist()
            label = {19:'发团.R', 5:'发团.L', 45:'呆毛', 41:'肩前卷.R', 1:'肩前卷.L'}[n]
            group = obj.vertex_groups.get('发束 · '+label) or obj.vertex_groups.new(name='发束 · '+label)
            vertices = []
            for i, point in enumerate(xyz.tolist()):
                v = bm.verts.new(point)
                v[attr] = uid
                uid += 1
                v[skin][group.index] = 1.
                if w[i] < 1:
                    v[skin][head] = 1. - w[i]
                if w[i] > 0:
                    v[skin][hair] = w[i]
                for key, values in targets.items():
                    v[key] = values[i]
                vertices.append(v)
            for ids in tri.tolist():
                face = bm.faces.new([vertices[i] for i in ids])
                face.smooth = True
                for loop,i in zip(face.loops,ids):
                    loop[pigment] = rgba[i]
                    if 'uv' in part:
                        loop[uv].uv = coords[i]
        bm.normal_update()
        bm.to_mesh(mesh)
        bm.free()
        mesh.update()
        if mesh.validate():
            raise ValueError('Invalid hair mesh: '+name)
        obj['gemini-body parts'] = ','.join(str(p['source']) for p in layer['pieces'])
        print('RefHair:', name, len(mesh.vertices), len(mesh.polygons))


if __name__ == '__main__':
    generate()
