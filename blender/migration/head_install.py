"""Apply the remeshed hair and the donor rest fit to an existing Hajimi rig.

blender -b original.blend -P head_install.py -- fit.npz fitted.blend"""
from pathlib import Path
import sys
import bpy
import numpy as np
from mathutils.kdtree import KDTree

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from model_data import attr_values, transform, C, CI, set_points, linked_parts  # noqa: E402


def lash_veil(mat):
    tree = mat.node_tree
    color = next(n for n in tree.nodes if n.type == 'VERTEX_COLOR' and n.layer_name == 'Hajimi')
    surface = next(n for n in tree.nodes if n.type == 'OUTPUT_MATERIAL').inputs['Surface']
    shader = surface.links[0].from_socket
    clear = tree.nodes.new('ShaderNodeBsdfTransparent')
    mix = tree.nodes.new('ShaderNodeMixShader')
    clear.location = (440, -110)
    mix.location = (690, 80)
    surface.node.location = (915, 80)
    tree.links.new(color.outputs['Alpha'], mix.inputs[0])
    tree.links.new(clear.outputs[0], mix.inputs[1])
    tree.links.new(shader, mix.inputs[2])
    tree.links.new(mix.outputs[0], surface)
    mat.use_backface_culling = True


def fringe(obj, fit):
    p, q, c = fit['p'], fit['q'], fit['c']/255.
    old = obj.data
    original_name = old.name
    mesh = bpy.data.meshes.new('Hajimi Head · remesh')
    mesh.from_pydata(transform(p, C).tolist(), [], q.tolist())
    mesh.update()
    if mesh.validate(verbose=True):
        raise ValueError('Invalid front hair mesh')
    mesh.polygons.foreach_set('use_smooth', np.ones(len(q), bool))
    mesh.materials.append(old.materials[0])
    obj.data = mesh
    obj.vertex_groups.clear()
    obj.vertex_groups.new(name='head').add(list(range(len(p))), 1., 'REPLACE')
    x, y, z = p.T
    angle = np.arctan2(x, z)
    side = np.abs(angle) > .315
    temple = (np.abs(angle) > .78) | (y < -.24)
    crown = y > 1.037
    for name, mask in [('分缝', crown), ('中央刘海', ~side & ~crown)]:
        obj.vertex_groups.new(name='前发 · '+name).add(np.flatnonzero(mask).tolist(), 1., 'REPLACE')
    for sign, suffix in [(1, '.L'), (-1, '.R')]:
        for name, mask in [('侧刘海', side & ~temple), ('鬓发', temple)]:
            use = (sign*x > 0) & mask & ~crown
            obj.vertex_groups.new(name='前发 · '+name+suffix).add(np.flatnonzero(use).tolist(), 1., 'REPLACE')
    mesh.attributes.new('Hajimi_ID', 'INT', 'POINT').data.foreach_set('value', np.arange(len(p), dtype='i'))
    rgb = np.where(c <= .04045, c/12.92, ((c+.055)/1.055)**2.4)
    # A feathered patch over each outer lash. The closed shell still
    # writes depth everywhere and no triangles are cut out of the locks.
    t = ((abs(x)-.595)/.095)**2+((y+.113)/.073)**2+((z-.427)/.137)**2
    veil = np.maximum(1.-t, 0.)
    rgba = np.column_stack((rgb, 1.-.32*veil**2*(3.-2.*veil)))
    lash_veil(mesh.materials[0])
    layer = mesh.color_attributes.new(name='Hajimi', type='FLOAT_COLOR', domain='POINT')
    set_points(layer.data, rgba, 'color')
    # The highlight and part lines are sampled in 3D. Keep a continuous
    # cylindrical brush map on the outer surface and on its underside.
    uv = np.column_stack((angle/1.96, (1.245-y)/1.85))
    set_points(mesh.uv_layers.new(name='UVMap').data, uv[q.ravel()], 'uv')
    for key, v in zip(('Pen Edge', 'Pen Break', 'Pen Width', 'Pen Weight', 'Ink', 'Sheen'),
                      (*fit['pen'].T, 0., 0.)):
        layer = mesh.attributes.new(key, 'FLOAT', 'POINT')
        set_points(layer.data, np.broadcast_to(v, (len(p),)), 'value')
    mesh.update()
    obj['Hajimi Head FBX'] = 1
    obj['Hajimi temple flow'] = 4
    if old.users == 0:
        bpy.data.meshes.remove(old)
    mesh.name = original_name


def rest(obj, delta):
    mesh = obj.data
    inc = transform(delta, C, delta=True)
    for group in [mesh.vertices]+[key.data for key in mesh.shape_keys.key_blocks]:
        set_points(group, attr_values(group, 3, 'co')+inc)
    if mesh.uv_layers.active:
        ids = np.empty(len(mesh.loops), 'i')
        mesh.loops.foreach_get('vertex_index', ids)
        uv = mesh.uv_layers.active.data
        set_points(uv, attr_values(uv, 2, 'uv')+.5*delta[ids, :2], 'uv')
    mesh.update()


def complexion(mesh):
    # Local tones in linear colour. Keep eyelid seams and the inner mouth
    # unchanged, and blend the contact shade into the turning cheek.
    p = transform(attr_values(mesh.shape_keys.reference_key.data, 3, 'co'), CI)
    x, y, z = p.T
    a = abs(x)

    def smooth(v, lo, hi):
        t = np.clip((v-lo)/(hi-lo), 0, 1)
        return t*t*(3.-2*t)

    def oval(cx, cy, rx, ry):
        return np.exp(-((a-cx)/rx)**2-((y-cy)/ry)**2)
    cheek = oval(.39, -.397, .183, .095)*smooth(-y, .327, .41)
    shade = .28*oval(.517, -.46, .145, .18)*smooth(-y, .31, .43)
    shade += .46*oval(.59, -.044, .114, .34)*smooth(a, .58, .67)
    shade += .74*smooth(y, .058, .295)
    shade += .12*oval(.31, -.69, .32, .16)
    brow = oval(.04, -.012, .175, .141)*(1.-smooth(a, .05, .133))
    nose = oval(.042, -.413, .063, .055)
    lip = oval(.095, -.568, .064, .046)+.55*oval(.015, -.636, .081, .022)
    dark = shade[:, None]*[.138, .179, .17]+cheek[:, None]*[.002, .032, .021]
    dark += brow[:, None]*[.07, .106, .105]+nose[:, None]*[.012, .016, .018]
    dark += lip[:, None]*[.009, .017, .013]
    # The skin map carries the flush and mouth line. Keep only a pale
    # contact tone under the returning locks and beside the bridge.
    under = oval(.493, -.467, .126, .124)*smooth(-y,.329,.402)
    jaw = smooth(-y,.617,.835)*smooth(a,.075,.322)
    ridge = oval(.065,-.391,.044,.067)+.32*oval(.052,-.285,.057,.114)
    dark += (under+.68*jaw)[:,None]*[.039,.054,.039]
    dark += ridge[:,None]*[.007,.013,.011]
    pigment = mesh.color_attributes['Hajimi'].data
    rgba = attr_values(pigment, 4, 'color')
    rgba[:, :3] *= 1.-dark*smooth(z, .054, .39)[:, None]
    set_points(pigment, rgba, 'color')


def install(fit, parts):
    def smooth(t,lo,hi):
        k = np.clip((t-lo)/(hi-lo),0,1)
        return k*k*(3-2*k)

    obj = parts['Fringe']
    if obj.get('Hajimi Head FBX') or obj.data.shape_keys:
        raise ValueError('Expected the original rig before the FBX fit')
    face = parts['Face']
    tree = KDTree(len(fit['skin']))
    for i, v in enumerate(fit['skin']):
        tree.insert(v, i)
    tree.balance()
    basis = transform(attr_values(face.data.shape_keys.reference_key.data, 3, 'co'), CI)
    hits = [tree.find(v) for v in basis]
    if max(h[2] for h in hits) > 1.e-5:
        raise ValueError('The facial rest pose does not match the displacement source')
    rest(face, fit['delta'][[h[1] for h in hits]])
    for ob in bpy.context.scene.objects:
        if ob.get('portrait_id') in ('Auricle.L','Auricle.R'):
            # Diffuse bounce behind the hanging locks and the hairline.
            ear = ob.data
            co = transform(attr_values(ear.vertices,3,'co'), CI)
            a, y, z = co.T
            # Helix landmarks on the FBX are at z=-.36 and y=-.05.
            # Scale from the stud, keeping the original pendant seat fixed.
            w = smooth(abs(a),.54,.799)
            co[:,1] -= .21*(y+.334)*w
            co[:,2] -= .39*(z+.237)*w*(1-smooth(z,-.304,-.214))
            co[:,0] -= np.sign(a)*.066*w*smooth(y,-.342,-.18)*smooth(z,-.334,-.156)
            co[:,2] += .093*smooth(abs(a),.755,.825)*smooth(y,-.333,-.221)*(1-smooth(y,-.12,-.025))*smooth(z,-.353,-.204)
            set_points(ear.vertices, transform(co,C), 'co')
            ear.update()
            layer = ear.color_attributes['Hajimi'].data
            color = attr_values(layer,4,'color')
            k = np.clip((co[:,2]+.51)/.26,0,1)
            color[:,:3] *= 1.-(.25+.75*k[:,None])*[.28,.38,.34]
            set_points(layer,color,'color')
        if ob.get('portrait_id') in ('Teeth', 'Tongue'):
            d = np.zeros((len(ob.data.vertices), 3))
            d[:, 2] = float(fit['shift'])
            rest(ob, d)
    complexion(face.data)
    fringe(obj, fit)


if __name__ == '__main__':
    source, dest = sys.argv[sys.argv.index('--')+1:]
    install(np.load(source), linked_parts())
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(Path(dest).resolve()), compress=True, relative_remap=False)
