"""Hajimi scene builder and web exporter. Use scripts/blender.mjs."""
import sys
import time
from pathlib import Path
import bpy

HERE = Path(__file__).resolve().parent
sys.path.insert(0,str(HERE))
sys.dont_write_bytecode = True
from model_data import Source, collection, make_mesh, bind
from paint import material_for, packed_image, short_range_shading
from studio import cameras, render
from atelier import earrings, face_controls
from publish import publish
from rig import build_rig, animate, validate_animation
from verify import verify
from topology import refine
from portrait import make_head
from vroid import Base
from hands import fit_hands
from figure import fit as fit_figure
from forearms import fit_arms
from eyes import build_eyes
from auricle import build_ears
from mouth import mouth_parts
from starlight import mount_stars
from body import assemble
from hair_profile import fit as fit_hair_profile
from temple_fit import fit as fit_temple_ribbons
from front_locks import fit as fit_front_locks


def create(source):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.name = 'Hajimi'
    owner = collection('Hajimi · 角色',scene.collection)
    head = collection('01 · 头部与发型',owner)
    clothes = collection('02 · 衣装',owner)
    limbs = collection('03 · 四肢',owner)
    rig = build_rig(source.info,owner)
    atlas = packed_image(source.folder/'expressions.png')
    base = Base()
    face = make_head(head,base)
    fit_hands(source,base)
    face_nodes = material_for(source,{'id':'Face'},face,atlas)
    bind(face,source,{'anchor':'head'},rig)
    eyes,lid_nodes = build_eyes(source,face,rig,head,atlas)
    build_ears(source,base,rig,head)
    mouth = mouth_parts(source,rig,head)
    surfaces = {'Face':face}
    for name,part in source.parts.items():
        group = head if name in ('Face','Fringe','Swept','Hair','Pins','Clip','Crown','Ear.L','Ear.R') else limbs if 'Arm.' in name or 'Leg.' in name else clothes
        obj = make_mesh(source,part,group)
        material_for(source,part,obj,atlas)
        bind(obj,source,part,rig)
        surfaces[name]=obj
    print('Bound geometry and packed expression atlas',flush=True)
    animate(source.info,rig,surfaces)
    cameras()
    surfaces['Stars'] = mount_stars(source,collection('04 · 星光',owner),rig)
    hair_switch = face_controls(rig,surfaces,[face_nodes,*lid_nodes],source.info['tiles'],eyes,mouth)
    validate_animation(source.info,surfaces)
    hair_switch()
    short_range_shading(source, surfaces)
    fit_figure(source,surfaces,base)
    fit_arms(source,surfaces,base)
    refine(surfaces)
    earrings(rig,owner)
    assemble(source,surfaces,base)
    fit_hair_profile(source,surfaces,rig)
    fit_temple_ribbons(source,surfaces,rig)
    fit_front_locks(source,surfaces,rig)
    return rig, surfaces


if __name__=='__main__':
    args = sys.argv[sys.argv.index('--')+1:]
    source = Source(args[0],create='create' in args)
    start = time.perf_counter()
    if 'create' in args:
        rig, surfaces = create(source)
        source.embed()
        bpy.ops.wm.save_as_mainfile(filepath=str(source.folder/'Hajimi.blend'),compress=True)
    if 'verify' in args:
        verify(source)
    if 'publish' in args:
        publish(source)
    if 'lips' in args:
        from portrait_qa import check
        check(source.folder/'hajimi.json')
    if 'eyes' in args:
        from eye_qa import check
        check(source.folder/'hajimi.json')
    for a in args[1:]:
        if a.startswith('render:'):
            _,camera,frame,size = a.split(':')
            render(source.folder,camera,int(frame),int(size))
    if 'glb' in args:
        from portable import export_glb
        export_glb(source)
    print('Done in %.2fs' % (time.perf_counter()-start),flush=True)
