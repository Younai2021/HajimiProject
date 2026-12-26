"""Read the actual web export, rejoin UV seams and test lip transitions in model space."""
from base64 import b64decode
from collections import Counter
from itertools import combinations
import json
import zlib
import numpy as np
from mathutils.bvhtree import BVHTree

def read(stream,dtype):
    return np.frombuffer(zlib.decompress(b64decode(stream)),dtype).reshape(-1,3)

def surface(web):
    if any(name.startswith('Side.') for name in web['shapes']):
        raise RuntimeError('View-dependent oral shapes in '+web['id'])
    index = read(web['index'],'<u4')
    original = read(web['position'],'<f4')
    # The exporter may split points at a UV seam. Rejoin before checking
    # adjacent triangle pairs for intersections with the opposite lip.
    unique,at,ids = np.unique(original,axis=0,return_index=True,return_inverse=True)
    index = ids.ravel()[index]
    if web['id']=='Face':
        x,y,z = unique.T
        area = (np.abs(x)<.22)&(y<-.42)&(y>-.745)&(z>.46)
        index = index[area[index].any(axis=1)]
    used,indices = np.unique(index.ravel(),return_inverse=True)
    keys = {name:read(buf,'<i2')[at[used]].astype(np.float32)/web.get('scales',{}).get(name,8192)
            for name,buf in web['shapes'].items()}
    return unique[used],indices.reshape(-1,3).tolist(),keys

POSES = {
    '微笑':{},'开心':{'露齿':1.},'招呼':{'露齿':.76,'招呼':1.},
    '圆唇':{'圆唇':1.},'惊讶':{'圆唇':.64,'惊讶':1.},'害羞':{'含羞':1.}
}
def posed(base,keys,pose):
    return base+sum(weight*keys.get(key,0.) for key,weight in POSES[pose].items())

def check(file):
    layers = json.loads(file.read_text(encoding='utf8'))['portrait']
    required = {'Face','Teeth','Tongue'}
    objects = {p['id']:surface(p) for p in layers if p['id'] in required}
    if set(objects)!=required:
        raise RuntimeError('Missing mouth layers in web export')
    bad=Counter()
    def test(label,points):
        tree = {}
        for name,(_,faces,keys) in objects.items():
            tree[name] = BVHTree.FromPolygons(points[name].tolist(),faces,all_triangles=True)
        face = tree['Face']
        F = objects['Face'][1]
        hits = [(a,b) for a,b in face.overlap(face) if a<b and not set(F[a]).intersection(F[b])]
        if hits:
            bad[label+('lip',)] += len(hits)
        for a,b in combinations(tree,2):
            hits = tree[a].overlap(tree[b])
            if hits:bad[label+(a,b)]+=len(hits)
    cases = 0
    # Check actual expression transitions and head-pitch correctives.
    # The camera can orbit the same geometry without changing the pose.
    samples = [(a,a,0.) for a in POSES]+[(a,b,t) for a,b in combinations(POSES,2)
                                        for t in (.126,.356,.52,.773,.912)]
    poses = {(n,pose):posed(base,keys,pose)
             for n,(base,_,keys) in objects.items() for pose in POSES}
    for a,b,t in samples:
        blend = {n:(1.-t)*poses[n,a]+t*poses[n,b] for n in objects}
        for up,down in ((0.,0.),(.5,0.),(1.,0.),(0.,.5),(0.,1.),(.5,.5)):
            points = {n:blend[n]+up*k.get('抬颌',0.)+down*k['俯唇']
                      for n,(_,_,k) in objects.items()}
            test((a,b,t,up,down),points)
            cases+=1
    if bad:
        raise RuntimeError(f'Lip overlaps in {len(bad)} groups: {bad.most_common(5)}')
    print(f'Checked {cases} lip poses including cheek folds, teeth and tongue on the web triangulation.',flush=True)
