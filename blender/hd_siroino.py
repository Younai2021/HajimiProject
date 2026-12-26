"""Measure the PC reference in its own process. Only dimensionless curves leave
the file. Load SiroinoSotai.blend with --disable-autoexec and run this script.
"""
import json
from pathlib import Path

import bpy
import numpy as np

def extract():
    mesh = bpy.data.objects['SiroinoSotai_PC']
    rig = bpy.data.objects['Armature']
    p = np.array([mesh.matrix_world @ v.co for v in mesh.data.vertices])
    def joint(name):
        return np.array(rig.matrix_world @ rig.data.bones[name].head_local)
    def weights(name):
        j = mesh.vertex_groups[name].index
        return np.array([next((g.weight for g in v.groups if g.group==j),0.) for v in mesh.data.vertices])
    def profile(t, y, grid, sigma):
        q = np.exp(-.5*((grid[:,None]-t[None,:])/sigma)**2)
        return np.sum(q*y,1)/q.sum(1)
    def write(a):
        return np.round(a,6).tolist()
    def hand(digit):
        mid=joint(digit+'Intermediate_L')
        end=joint(digit+'Distal_L')
        w=weights(digit+'Distal_L')
        u=weights(digit+'Intermediate_L')
        sel=(u+w)>.9
        axis=end-mid
        axis/=np.linalg.norm(axis)
        for _ in range(2):
            d=(p[sel]-mid)@axis
            tip=p[sel][d>=np.percentile(d,97.)].mean(0)
            axis=(tip-mid)/np.linalg.norm(tip-mid)
        L=np.linalg.norm(tip-mid)
        t=(p[sel]-mid)@axis/L
        r=np.linalg.norm(p[sel]-mid-np.outer(t*L,axis),axis=1)
        grid=np.linspace(0,1,25)
        width=profile(t,r,grid,.079)
        field=profile(t,w[sel],grid,.062)
        return dict(pivot=round(float(np.dot(end-mid,axis)/L),6),
                    weight=write(np.maximum.accumulate(field)),radius=write(width/width[8]))
    foot,toe=joint('Foot_L'),joint('Toe_L')
    w=weights('Toe_L')
    base=weights('Foot_L')
    f=(base+w)>.99
    run=foot[1]-p[f,1].min()
    d=(foot[1]-p[f,1])/run
    grid=np.linspace(.2,1,33)
    field=profile(d,w[f],grid,.035)
    # Character-relative dorsal crest above the support plane.
    heights=(p[f,2]-p[f,2].min())/run
    crest=[np.percentile(heights[np.argsort(np.abs(d-x))[:45]],92) for x in grid]
    data=dict(name=mesh.name,vertices=len(p),
              hand={k.lower():hand(k) for k in ('Index','Middle','Ring','Little','Thumb')},
              foot=dict(pivot=round(float((foot[1]-toe[1])/run),6),
                        weight=write(np.maximum.accumulate(field)),crest=write(crest)))
    assert len(p)==8421 and .5<data['foot']['pivot']<.75
    Path(__file__).with_suffix('.json').write_text(json.dumps(data,indent=2)+'\n')
    print('SiroinoSotai PC', {k:v['pivot'] for k,v in data['hand'].items()},data['foot'])
if __name__=='__main__': extract()
