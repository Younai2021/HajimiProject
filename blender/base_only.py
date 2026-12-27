"""Produce a standalone fitting project with no garments or shoe meshes.

Run in a separate Blender process on the published master. The output is a
modeling copy with an independent body action, not a second web master.
"""
from pathlib import Path
import sys
import bpy
import numpy as np
sys.dont_write_bytecode = True
sys.path.insert(0,str(Path(__file__).resolve().parent))
from model_data import linked_parts, MANIFEST, attr_values, set_points, CI, transform

def save(dest):
    if dest==Path(bpy.data.filepath).resolve() or dest.exists():
        raise FileExistsError(dest)
    parts = linked_parts()
    body = parts['Body']
    if body.get('Hajimi mannequin fit'):
        from released_weights import bake
        bake(body)
    keys = body.data.shape_keys
    # Bake the released shape as Basis. Keep arm/finger corrections relative
    # to it, removing the shoe compressions and their animation channels.
    points = attr_values(keys.key_blocks['自然体'].data,3,'co')
    delta = points-attr_values(keys.reference_key.data,3,'co')
    anim = keys.animation_data
    curves = anim.action.layers[0].strips[0].channelbag(anim.action_slot).fcurves
    for fc in list(curves):
        if 'Leg.' in fc.data_path:
            curves.remove(fc)
    for k in list(keys.key_blocks)[1:]:
        if k.name=='自然体' or k.name.startswith('Leg.'):
            body.shape_key_remove(k)
        else:
            set_points(k.data,attr_values(k.data,3,'co')+delta)
    set_points(keys.reference_key.data,points)
    set_points(body.data.vertices,points)
    # Retain hand and face detailing, removing outfit contact shadows from
    # the thighs, the sock line, collar and waistband of this modelling copy.
    x,y,z = transform(points,CI).T
    d = -y
    free = (np.abs(x)<.98)&(d>2.78) | (d>5.1) | (d<1.27)
    tint = body.data.color_attributes['Hajimi']
    rgb = attr_values(tint.data,4,'color')
    loop = np.empty(len(rgb),np.int32)
    body.data.loops.foreach_get('vertex_index',loop)
    smooth = np.clip((d-2.65)/.38,0,1)
    shade = np.clip(1-(d-1.21)/.22,0,1)
    amount = np.maximum(smooth,shade)*free
    k = np.exp(-((d-6.88)/.38)**2)
    target = np.c_[np.ones_like(y),.784-.071*k,.697-.062*k]
    rgb[:,:3] += (target[loop]-rgb[:,:3])*amount[loop,None]
    set_points(tint.data,rgb,'color')
    body.data.update()
    for name in ('Bodice','Arm.L','Arm.R','Leg.L','Leg.R','Skirt','Lining'):
        obj=parts[name]
        mesh=obj.data
        bpy.data.objects.remove(obj,do_unlink=True)
        if mesh.users==0:
            bpy.data.meshes.remove(mesh)
    bpy.data.texts.remove(bpy.data.texts[MANIFEST])
    bpy.context.scene.name='Hajimi · 素体'
    bpy.context.scene.frame_set(1)
    for ob in bpy.context.selected_objects:
        ob.select_set(False)
    body.select_set(True)
    bpy.context.view_layer.objects.active = body
    bpy.ops.wm.save_as_mainfile(filepath=str(dest),compress=True)

if __name__=='__main__':
    save(Path(sys.argv[sys.argv.index('--')+1]).resolve())
