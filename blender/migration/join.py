"""Combine a fitted Siroino PC rig with the Hajimi head and appendages.
Open a copy of Hajimi-Base.blend with --disable-autoexec, then run with
-- <fitted.blend> <output.blend>. Inputs must not be overwritten.
"""
from pathlib import Path
import sys
import bpy
from mathutils import Matrix, Vector
sys.dont_write_bytecode=True
sys.path.insert(0,str(Path(__file__).resolve().parent))
from actions import animate
src,out=[Path(x).resolve() for x in sys.argv[sys.argv.index('--')+1:]]
assert src.is_file() and out not in (src,Path(bpy.data.filepath).resolve()) and not out.exists()
scene=bpy.context.scene
scene.frame_set(1)
scene.name='Hajimi · Siroino PC'
scene.timeline_markers.clear()
body0=next(o for o in scene.objects if o.get("hajimi_id")=="Body")
orig=body0.find_armature()
col=body0.users_collection[0]
keep={'root','head','ear.L','ear.R','drop.L','drop.R','hair','tail'}
for o in scene.objects:
    if o.type=='MESH' and o!=body0:
        assert not {g.name for g in o.vertex_groups if g.name in orig.data.bones and g.name not in keep}, o.name
        if o.data.shape_keys and o.data.shape_keys.animation_data:
            o.data.shape_keys.animation_data.action=None
    if o.animation_data:
        o.animation_data.action=None
for b in orig.pose.bones:
    b.matrix_basis=Matrix.Identity(4)
orig['Expression']=1
mesh0=body0.data
bpy.data.objects.remove(body0,do_unlink=True)
if not mesh0.users: bpy.data.meshes.remove(mesh0)
view=bpy.context.view_layer
bpy.ops.object.select_all(action='DESELECT')
orig.hide_set(False)
orig.select_set(True)
view.objects.active=orig
bpy.ops.object.mode_set(mode='EDIT')
eb=orig.data.edit_bones
for name in ['head','tail']:
    eb[name].use_connect=False
    eb[name].parent=eb['root']
for b in list(eb):
    if b.name not in keep: eb.remove(b)
bpy.ops.object.mode_set(mode='OBJECT')
with bpy.data.libraries.load(str(src),link=False) as (assets,add):
    add.objects=['Armature','SiroinoSotai_PC']
arm,body=add.objects
for o in (arm,body):
    col.objects.link(o)
    o.hide_viewport=False
    o.hide_render=False
    o.hide_set(False)
view.update()
for name,target in [('head','Head'),('tail','Hips')]:
    b=orig.pose.bones[name]
    con=b.constraints.new('CHILD_OF')
    con.name='Siroino · '+target
    con.target=arm
    con.subtarget=target
    con.inverse_matrix=(arm.matrix_world@arm.data.bones[target].matrix_local).inverted()
    if hasattr(con,'set_inverse_pending'): con.set_inverse_pending=False
print('Native', len(arm.data.bones),len(body.data.vertices),len(body.data.shape_keys.key_blocks),[(m.name,m.type) for m in body.modifiers],len(body.data.polygons),flush=True)
assert body.find_armature()==arm
mat=bpy.data.materials.new('Siroino · 石膏')
mat.use_nodes=True
mat.diffuse_color=(.64,.645,.685,1)
p=mat.node_tree.nodes.get('Principled BSDF')
p.inputs['Base Color'].default_value=mat.diffuse_color
p.inputs['Roughness'].default_value=.7
body.data.materials.clear()
body.data.materials.append(mat)
for f in body.data.polygons:
    f.use_smooth=True
    f.material_index=0
native=bool(body.get('Siroino uniform scale'))
if not native and not any(m.type=='SUBSURF' for m in body.modifiers):
    mod=body.modifiers.new('表面预览 · 1 级','SUBSURF')
    mod.levels=mod.render_levels=1
    mod.show_only_control_edges=True
body['Hajimi variant']='SiroinoSotai PC · 1.0'
scene['Hajimi variant']='Siroino head attachment test · Shapeweld x6'
if native:
    assert (len(body.data.vertices),len(body.data.shape_keys.key_blocks),len(arm.data.bones))==(8421,99,60)
    if body.get('Hajimi mannequin fit'):
        body['Hajimi variant']='SiroinoSotai PC · mannequin v0.12'
        scene['Hajimi variant']=body['Hajimi variant']
        scene.name='Hajimi · PC 人台拟合'
    else:
        scene['Hajimi variant']='SiroinoSotai PC 1.0 · original proportions'
    for obj in scene.objects:
        if obj.get('hajimi_id') in {'Crown','Hair','Fringe','Swept','Clip','Pins','Stars','Tail','Ear.L','Ear.R','Auricle.L','Auricle.R'} or obj.get('hajimi_attachment'):
            obj.hide_set(True)
            obj.hide_render=True
animate(arm,body,native=native)
if native and body.get("Hajimi mannequin fit") == "v0.12":
    import joint_volume
    joint_volume.install(arm, body)
for f in [1,96,181,299,416,508,584]:
    scene.frame_set(f)
    view.update()
    for n,t in [('head','Head'),('tail','Hips')]:
        actual=orig.matrix_world@orig.pose.bones[n].matrix
        expected=arm.matrix_world@arm.pose.bones[t].matrix@arm.data.bones[t].matrix_local.inverted()@arm.matrix_world.inverted()@orig.matrix_world@orig.data.bones[n].matrix_local
        diff=max(abs(a-b) for col_a,col_b in zip(actual,expected) for a,b in zip(col_a,col_b))
        print('follow',n,f,diff,flush=True)
        assert diff<.00001
scene.frame_set(1)
bpy.ops.object.select_all(action='DESELECT')
view.objects.active=body
body.select_set(True)
arm.hide_set(True)
orig.hide_set(True)
for screen in bpy.data.screens:
    for area in screen.areas:
        if area.type=='VIEW_3D':
            v=area.spaces.active
            v.overlay.show_overlays=False
            v.clip_start=.008
            v.region_3d.view_location=Vector((0,0,.89))
            v.region_3d.view_distance=3.25
            v.region_3d.view_perspective='ORTHO'
            v.region_3d.view_rotation=Vector((-.22,1,-.04)).to_track_quat('-Z','Y')
            v.shading.type='SOLID'
            v.shading.color_type='MATERIAL'
            v.shading.light='STUDIO'
            v.shading.show_cavity=True
            v.shading.cavity_type='WORLD'
            v.shading.curvature_ridge_factor=.7
            v.shading.curvature_valley_factor=.7
            v.shading.show_object_outline=False
for a in list(bpy.data.actions):
    if a.users==0 or (a.use_fake_user and a.users==1):
        bpy.data.actions.remove(a)
bpy.ops.outliner.orphans_purge(do_recursive=True)
bpy.ops.wm.save_as_mainfile(filepath=str(out),compress=True)
