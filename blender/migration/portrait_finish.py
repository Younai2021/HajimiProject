"""Apply the portrait finish to a fitted v0.12.1 file, retaining its custom skews.

mkdir -p sculpt
node --input-type=module -e "import {prepare} from './scripts/scene-data.mjs'; await prepare('sculpt',false)"
blender -b fitted.blend -P blender/migration/portrait_finish.py -- new.blend sculpt
"""
from pathlib import Path
import sys
import bpy
import bmesh
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import eyes
import mouth
from model_data import C, Source, attr_values, editable_faces, matrix, set_points, transform
from paint import short_range_shading


def coat(objects, source):
    # Keep all existing ear points, their contact shading and ear pin weights.
    for side in ('L','R'):
        name = 'Ear.'+side
        obj, part = objects[name], source.parts[name]
        mesh = obj.data
        old = len(mesh.vertices)
        points = source.coords(part)
        np.testing.assert_allclose(points[:old],attr_values(mesh.vertices,3,'co'),atol=2e-6)
        faces = source.data(part['faces'],3)
        extra = faces[np.all(faces>=old,axis=1)]
        bm = bmesh.new()
        bm.from_mesh(mesh)
        ids = bm.verts.layers.int['Hajimi_ID']
        verts = []
        for i,point in enumerate(points[old:],old):
            v = bm.verts.new(point)
            v[ids] = i
            verts.append(v)
        for face in editable_faces(extra, matrix(part['rest']).to_3x3().determinant()<0):
            bm.faces.new([verts[j-old] for j in face]).smooth = True
        bm.to_mesh(mesh)
        bm.free()
        obj.vertex_groups['ear.'+side].add(list(range(old,len(points))),1.,'REPLACE')
        paint = mesh.color_attributes['Hajimi'].data
        rgba = attr_values(paint,4,'color')
        rgba[old:,:3] = source.data(part['color'],3)[old:]
        rgba[old:,3] = 1
        set_points(paint,rgba,'color')
        mesh.update()
    # Update both the resting coat and the raised pose on the same rings.
    if 'Tail' in objects:
        part = source.parts['Tail']
        mesh = objects['Tail'].data
        co = source.coords(part)
        set_points(mesh.vertices,co)
        set_points(mesh.shape_keys.reference_key.data,co)
        for desc in part['morphs']:
            delta = transform(source.data(desc['vertices'],3), C @ matrix(part['rest']), True)
            set_points(mesh.shape_keys.key_blocks[desc['name']].data,co+delta)
        rgba = np.column_stack((source.data(part['color'],3),np.ones(len(co))))
        set_points(mesh.color_attributes['Hajimi'].data,rgba,'color')
        mesh.update()
        short_range_shading(source, objects, groups=[('Tail',)])


def finish():
    objects = {o.get('portrait_id') or o.get('hajimi_id'): o for o in bpy.context.scene.objects}
    head = objects['Face']
    if head.get('portrait_finish'):
        raise ValueError('The portrait finish is already installed')
    socket = eyes.Socket(head)
    for side,sign in [('L',1),('R',-1)]:
        for name,fn in [('Eyeball',eyes.globe_surface),('Iris',eyes.iris_surface),
                        ('Lids',eyes.lid_surface),('Lashes',eyes.lashes_surface),
                        ('Spark',eyes.light_surface)]:
            obj = objects[name+'.'+side]
            mesh = obj.data
            patch = eyes.Patch(sign)
            fn(patch,'Basis')
            points, _ = patch.sample(socket,name)
            if name!='Spark':
                np.testing.assert_allclose(attr_values(mesh.vertices,3,'co'),points,atol=2e-6)
            if name!='Lids':
                rgb = np.array([v[3] for v in patch.points])
                alpha = [v[4] for v in patch.points] if name=='Spark' else np.ones(len(rgb))
                set_points(mesh.color_attributes['Hajimi'].data,np.column_stack((rgb,alpha)),'color')
            if name=='Spark':
                set_points(mesh.vertices,points)
                set_points(mesh.shape_keys.reference_key.data,points)
            poses = eyes.LOOK if name=='Spark' else [] if name=='Iris' else ['FollowUp','FollowDown']
            for key in poses:
                state = eyes.Patch(sign,False)
                fn(state,key)
                coords,_ = state.sample(socket,name)
                block = mesh.shape_keys.key_blocks.get(key) or obj.shape_key_add(name=key,from_mix=False)
                set_points(block.data,coords)
            mesh.update()
    # Do not replace the fitted oral coordinates or authored speech keys.
    for name in ('Tongue','Teeth'):
        mesh = objects[name].data
        set_points(mesh.color_attributes['Hajimi'].data,mouth.elements(name)[2],'color')
        mesh.update()
    mesh = head.data
    group = head.vertex_groups['唇与口腔'].index
    ids = [p.index for p in mesh.vertices if any(g.group==group for g in p.groups)]
    count = 144
    if len(ids)!=33*count+(count//4-1)**2 or ids!=list(range(ids[0],len(mesh.vertices))):
        raise ValueError('Unexpected oral topology')
    paint = mesh.color_attributes['Hajimi'].data
    colors = attr_values(paint,4,'color')
    start = np.argmax(attr_values(mesh.vertices,3,'co')[ids[7*count:8*count],0])
    mouth.lip_paint(colors[ids[0]:], count, start)
    set_points(paint,colors,'color')
    mesh.update()
    head['portrait_finish'] = 1


if __name__=='__main__':
    target,folder = sys.argv[sys.argv.index('--')+1:]
    path = Path(target).resolve()
    if path.exists():
        raise FileExistsError(path)
    finish()
    coat({o.get('hajimi_id'):o for o in bpy.context.scene.objects}, Source(folder,True))
    bpy.ops.wm.save_as_mainfile(filepath=str(path),compress=True,relative_remap=False)
