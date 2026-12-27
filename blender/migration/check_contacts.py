"""Measure self-intersections on the saved, animated Siroino control cage.

blender -b Hajimi-Siroino.blend --python-exit-code 1 -P check_contacts.py \
    -- /tmp/contacts.json [--strict]

This reads existing actions and modifiers, does not rebake, and never saves
the project. Counts are pairs of non-adjacent triangles per sampled frame.
Hair, head, tail and optional display subdivision are outside this test.
"""
from collections import Counter
from pathlib import Path
import argparse
import json
import sys

import bpy
import numpy as np
from mathutils.bvhtree import BVHTree


def region(name):
    if name.startswith(('Index','Middle','Ring','Little','Thumb')):return 'fingers'
    if name.startswith(('Hand','LowerArm_Twist')):return 'wrist'
    if name.startswith(('LowerArm','UpperArm_Twist')):return 'elbow'
    if name.startswith(('Shoulder','UpperArm','Chest','Breast')):return 'shoulder'
    if name.startswith(('LowerLeg','Foot','Toe')):return 'ankle'
    if name.startswith(('UpperLeg','Hips','Spine')):return 'hip'
    return 'other'


def measure(body):
    scene=bpy.context.scene
    rig=body.find_armature()
    shots=json.loads(rig['preview_shots'])
    frames=[f for shot in shots for f in range(shot['start'],shot['end']+1)]
    native=bool(body.get('Siroino native motion'))
    if native:
        if frames!=list(range(1,scene.frame_end+1)) or len(shots)!=32:
            raise ValueError('Missing or overlapping native PC clips')
    elif frames!=list(range(1,585)) or len(shots)!=6:
        raise ValueError('Expected the six legacy clips on frames 1 to 584')
    for m in body.modifiers:
        if m.type=='SUBSURF':m.show_viewport=False
    graph=bpy.context.evaluated_depsgraph_get()
    mesh=body.data
    mesh.calc_loop_triangles()
    faces=[tuple(t.vertices) for t in mesh.loop_triangles]
    if len(mesh.vertices)!=8421 or len(faces)!=16704:
        raise ValueError('Unexpected Siroino PC topology')
    groups={g.index:g.name for g in body.vertex_groups if g.name in rig.data.bones}
    main=[]
    # The fingernails have duplicated mesh vertices on the shared edges.
    # Match exact rest coordinates *and* equal weights, then verify in each
    # evaluated pose. Close but distinct fingertips must not count as seams.
    canonical={}
    remap=[]
    for v in mesh.vertices:
        weights=tuple(sorted((g.weight,groups[g.group]) for g in v.groups
                             if g.group in groups and g.weight>0))
        main.append(max(weights)[1])
        remap.append(canonical.setdefault((tuple(v.co),weights),v.index))
    aliases=np.flatnonzero(np.array(remap)!=np.arange(len(remap)))
    original=np.array(remap)[aliases]
    connected=[{remap[v] for v in f} for f in faces]
    labels=[Counter(main[v] for v in f).most_common(1)[0][0] for f in faces]
    priority=('fingers','wrist','elbow','shoulder','ankle','hip','other')
    zones=[region(label) for label in labels]
    xyz=np.empty((len(mesh.vertices),3),np.float32)

    def contacts():
        if not np.isfinite(xyz).all() or not np.allclose(xyz[aliases],xyz[original],atol=1.e-7,rtol=0):
            raise ValueError('Non-finite pose or a nail seam opened')
        tree=BVHTree.FromPolygons(xyz.tolist(),faces,all_triangles=True)
        pairs=Counter()
        seams=0
        for i,j in tree.overlap(tree):
            if i>=j or not set(faces[i]).isdisjoint(faces[j]):continue
            if not connected[i].isdisjoint(connected[j]):
                seams+=1
                continue
            if 'fingers' in (zones[i],zones[j]) and 'hip' in (zones[i],zones[j]):
                zone='hand_leg'
            elif {labels[i].split('_')[0],labels[j].split('_')[0]}=={'UpperLeg','LowerLeg'}:
                zone='knee'
            else:
                zone=min(zones[i],zones[j],key=priority.index)
            pairs[zone]+=1
        return pairs,seams

    mesh.vertices.foreach_get('co',xyz.ravel())
    rest,_=contacts()
    saved=rig.data.pose_position
    try:
        rig.data.pose_position='REST'
        scene.frame_set(1)
        body.evaluated_get(graph).data.vertices.foreach_get('co',xyz.ravel())
        evaluated_rest,_=contacts()
    finally:
        rig.data.pose_position=saved
        scene.frame_set(1)
    totals=Counter()
    counts=Counter()
    per_frame=[]
    peak_gap=0.
    airborne_peak=0.
    for shot in shots:
        regional=Counter()
        affected=Counter()
        failed=0
        for f in range(shot['start'],shot['end']+1):
            scene.frame_set(f)
            evaluated=body.evaluated_get(graph).data
            if len(evaluated.vertices)!=len(xyz):raise ValueError('Control cage changed')
            evaluated.vertices.foreach_get('co',xyz.ravel())
            pairs,seams=contacts()
            regional.update(pairs)
            affected.update(pairs.keys())
            failed+=bool(pairs)
            gap=float(xyz[:,2].min())*1000.
            if shot['id'] in ('Backflip','Male_Run2Flip') and f not in (shot['start'],shot['end']):
                airborne_peak=max(airborne_peak,gap)
                peak_gap=max(peak_gap,-gap)
            else:
                peak_gap=max(peak_gap,abs(gap))
            per_frame.append(dict(frame=f,pairs=sum(pairs.values()),by_region=pairs,
                                  excluded_seam_pairs=seams))
        totals.update(regional)
        counts.update(affected)
        shot.update(frames=shot['end']-shot['start']+1,
                    affected_frames=failed,pairs=sum(regional.values()),
                    pairs_by_region=regional,frames_by_region=affected)
        print('CLIP',shot['id'],failed,'frames,',shot['pairs'],'pairs',dict(regional),flush=True)
    return dict(frames=len(frames),affected_frames=sum(s['affected_frames'] for s in shots),
                pairs=sum(totals.values()),pairs_by_region=totals,frames_by_region=counts,
                rest_pairs_by_region=rest,evaluated_rest_pairs_by_region=evaluated_rest,
                shared_seam_vertices=len(aliases),
                excluded_seam_pairs=sum(f['excluded_seam_pairs'] for f in per_frame),
                max_sole_gap_mm=peak_gap,airborne_peak_mm=airborne_peak,shots=shots,per_frame=per_frame)


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('report',type=Path,nargs='?')
    parser.add_argument('--strict',action='store_true',help='fail on any animated intersection or sole gap above 0.05 mm')
    args=parser.parse_args(sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else [])
    result=measure(bpy.data.objects['SiroinoSotai_PC'])
    print('SUMMARY',json.dumps({k:v for k,v in result.items() if k not in {'shots','per_frame'}}))
    if args.report:
        with args.report.open('x',encoding='utf-8') as out:
            json.dump(result,out,ensure_ascii=False,indent=2)
    if args.strict and (result['pairs'] or result['max_sole_gap_mm']>.05):
        raise RuntimeError('Siroino pose QA failed')
