"""Add the distal phalanges and forefoot to the matching v0.8 project.

Blender --background Hajimi-v08.blend -P hd_bind.py -- <empty output dir>
Nothing is fetched at build time. See assets/BodyHD for source attribution.
"""
from pathlib import Path
import json
import sys
import bpy
import numpy as np
from mathutils import Vector

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
from model_data import C, CI, Source, MANIFEST, matrix, linked_parts, attr_values, set_points, transform
from hands import smooth
from hd_figure import refine

# Measured on the actual SiroinoSotai PC bind mesh and armature.
# Transfer dimensionless profiles rather than the source's size or T-pose.
PC = json.loads(Path(__file__).with_name('hd_siroino.json').read_text())
LABELS = dict(index='食指',middle='中指',ring='无名指',little='小指',thumb='拇指')

def unit(v):
    return v/np.linalg.norm(v)

def plan(body, src):
    bones = {d['name']:matrix(d['rest']) for d in src.info['bones']}
    keys = body.data.shape_keys.key_blocks
    points = transform(attr_values(keys[0].data,3,'co'),CI)
    free = transform(attr_values(keys['自然体'].data,3,'co'),CI)
    old = {v.index:v.name for v in body.vertex_groups if v.name in bones}
    weights = [{old[w.group]:w.weight for w in v.groups if w.group in old and w.weight>0}
               for v in body.data.vertices]
    delta = np.zeros_like(points)
    jobs = []
    for side,sign in (('.L',1),('.R',-1)):
        for digit,profile in PC['hand'].items():
            parent=digit+'.02'+side
            indices=np.array([i for i,row in enumerate(weights) if row.get(parent,0)>.00001])
            cloud=points[indices]
            start=np.array(bones[parent].translation)
            axis=unit(start-np.array(bones[digit+'.01'+side].translation))
            # Fit a centreline through the actual distal pad, following its
            # splay and relaxed curvature even on the rotated thumb.
            for _ in range(2):
                q=(cloud-start)@axis
                tip=cloud[q>=np.percentile(q,97)].mean(axis=0)
                axis=unit(tip-start)
            length=np.linalg.norm(tip-start)
            fraction=profile['pivot']
            u=(cloud-start)@axis/length
            near=np.abs(u-fraction)<.107
            centroid=cloud[near].mean(axis=0)
            pivot=start+axis*(fraction*length)
            radial=centroid-pivot
            pivot+=.8*(radial-axis*np.dot(radial,axis))
            # Soft DIP, narrowing before the pads. The nail and fingertip
            # share the same rigid weight above the transition.
            d=cloud-pivot
            n=d-np.outer(d@axis,axis)
            grid=np.linspace(0,1,len(profile['weight']))
            radius=np.interp(u,grid,profile['radius'])
            relief=.26*np.clip(radius-1.,-.18,.16)*smooth(u,.23,.4)*(1-smooth(u,.71,.90))
            relief+=.022*np.exp(-((u-fraction)/.094)**2)
            delta[indices]+=n*relief[:,None] * smooth(u,.02,.23)[:,None]
            w=.64*np.interp(u,grid,profile['weight'])+.36*smooth(u,fraction-.20,fraction+.20)
            w*=smooth(u,.125,.298)
            w+=(1-w)*smooth(u,.68,.78)
            jobs.append((parent,digit+'.03'+side,LABELS[digit]+'末节',pivot,tip,indices,w))
        # Map the PC plantar weights by ankle-to-tip length and allow
        # the shorter lateral rays to flex a little sooner. Keep heel and
        # Achilles rigid. Only the unshod pose unlocks the metatarsals.
        parent='foot'+side
        indices=np.array([i for i,row in enumerate(weights) if row.get(parent,0)>.99])
        x,y,z=free[indices].T
        front=z.max()
        lateral=np.clip((sign*x-.245)/.488,0,1)
        ankle=bones[parent].translation.z
        pc=PC['foot']
        xref=(z-ankle)/(front-ankle)
        u=xref+.048*smooth(lateral,.43,1.)
        grid=np.linspace(.2,1,len(pc['weight']))
        target=np.interp(u,grid,pc['weight'])
        pivot_at=pc['pivot']
        w=(.73*target+.27*smooth(u,pivot_at-.14,pivot_at+.18))*smooth(u,.395,.545)
        w+=(1-w)*smooth(u,.88,.98)
        w*=smooth(-y,10.14,10.34)
        pivot=np.array([sign*.476,-10.497,ankle+(front-ankle)*pivot_at])
        tip=np.array([sign*.458,-10.503,front])
        jobs.append((parent,'toes'+side,'前掌',pivot,tip,indices,w))
    # Keep the adjustment shared across every morph, including the
    # independent unshod shape. No duplicated seams or extra nail plates.
    offset=transform(delta,C,True)
    for key in keys:
        set_points(key.data,attr_values(key.data,3,'co')+offset)
    set_points(body.data.vertices,attr_values(keys[0].data,3,'co'))
    return jobs,weights,bones

def extend(body,src):
    rig=body.parent
    assert rig.type=='ARMATURE' and 'toes.L' not in rig.data.bones
    jobs,weights,bones=plan(body,src)
    bpy.context.view_layer.objects.active=rig
    rig.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    for parent,name,_,head,tail,_,_ in jobs:
        child=rig.data.edit_bones.new(name)
        child.head,child.tail=C@Vector(head),C@Vector(tail)
        child.parent=rig.data.edit_bones[parent]
        child.use_connect=False
        child.use_deform=True
    bpy.ops.object.mode_set(mode='OBJECT')
    rig.select_set(False)
    group=rig.data.collections.new('Detail · 指尖与前掌')
    nodes=src.info['nodes']
    positions={n['joint']:i for i,n in enumerate(nodes) if n.get('joint')}
    for parent,name,label,head,tail,indices,w in jobs:
        group.assign(rig.data.bones[name])
        rig.data.bones[name].color.palette='THEME09'
        rig.pose.bones[name].rotation_mode='QUATERNION'
        relative=(head-np.array(bones[parent].translation))
        if name.endswith('.R'):
            relative[0]*=-1
        rest=bones[parent].copy()
        rest.translation=Vector(head)
        src.info['bones'].append(dict(name=name,parent=parent,rest=np.array(rest).T.ravel().tolist()))
        nodes.append(dict(name=label+name[-2:],joint=name,bone=True,parent=positions[parent],
                          local=[*relative.tolist(),0,0,0,1,1,1,1]))
        src.parts['Body']['bones'].append(name)
        target=body.vertex_groups.new(name=name)
        previous=body.vertex_groups[parent]
        count=0
        for i,alpha in zip(indices,w):
            if alpha<1.e-6:continue
            i=int(i)
            row=weights[i]
            if len(row)>=4 and alpha<1.-1.e-6:continue
            original=row[parent]
            if alpha>=1.-1.e-6:
                previous.remove([i])
                alpha=1.
            else:
                previous.add([i],float(original*(1-alpha)),'REPLACE')
            target.add([i],float(original*alpha),'REPLACE')
            count+=1
        print(name, 'pivot',head.round(4),'weighted', count, flush=True)
        if count<20: raise RuntimeError(name+' has too few weights')
    body['HD references']='Blender Studio Human Base Meshes 1.4.1 / SiroinoSotai 1.0 PC skeleton and skin profiles'
    body['HD method']='Rest silhouette, calibrated distal landmarks, 4 joint correctives'
    body.data.update()
    text=bpy.data.texts[MANIFEST]
    text.clear()
    text.write(json.dumps(src.info,ensure_ascii=False,separators=(',',':')))
    bpy.context.scene.frame_set(1)
    bpy.context.view_layer.update()

def build(dest):
    dest.mkdir(parents=True,exist_ok=True)
    master=dest/'Hajimi.blend'
    if master.exists(): raise FileExistsError(master)
    src=Source(dest)
    body=linked_parts()['Body']
    refine(body)
    extend(body,src)
    bpy.ops.wm.save_as_mainfile(filepath=str(master),compress=True)
    from verify import verify
    from publish import publish
    verify(src)
    publish(src)

if __name__=='__main__':
    build(Path(sys.argv[sys.argv.index('--')+1]).resolve())
