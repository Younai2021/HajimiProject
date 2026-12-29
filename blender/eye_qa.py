"""Exercise the exported eyelids and measure iris occlusion in head space."""
from itertools import combinations, product
import json
from math import radians, cos, sin

from mathutils import Vector
from mathutils.bvhtree import BVHTree
import numpy as np
from portrait_qa import read


class Surface:
    def __init__(self, layer):
        self.name = layer['id']
        self.p = 320.*read(layer['position'],'<f4').astype(float)
        self.f = read(layer['index'],'<u4')
        self.deltas = {k:read(s,'<i2')*(320./layer.get('scales',{}).get(k,8192))
                       for k,s in layer.get('shapes',{}).items()}
        self.triangles = self.f.tolist()
        self.pose({})

    def pose(self,weights):
        self.points = self.p.copy()
        for key,value in weights.items():
            if value and key in self.deltas:
                self.points += value*self.deltas[key]
        self.tree = BVHTree.FromPolygons(self.points.tolist(),self.triangles,all_triangles=True)

    def boundary(self):
        edges = np.concatenate((self.f[:,(0,1)],self.f[:,(1,2)],self.f[:,(2,0)]))
        e,n = np.unique(np.sort(edges,axis=1),axis=0,return_counts=True)
        return np.unique(e[n==1])

    def vectors(self):
        a,b,c = self.points[self.f].transpose(1,0,2)
        return np.cross(b-a,c-a)*.5,(a+b+c)/3


def poses():
    yield 'open',{},{}
    for base in ('Wide','Shy','Down','Up'):
        yield base,{base:1.},{base:1.}
        for key,f in product(('Blink','Joy'),(.17,.31,.39,.47,.52,.59,.68,.82,.97)):
            yield f'{base}/{key}/{f}',{base:1.-f,key:f},{base:1.-f if base=='Wide' else 1.}
    for key in ('Blink','Joy'):
        yield key,{key:1.},{}
    for x,y in product(('In','Out'),('Rise','Fall')):
        for w in (0.,1.):
            yield f'{x}/{y}/{w}',{'Wide':w},{'Wide':w,x:1.,y:1.}
        follow = 'FollowUp' if y=='Rise' else 'FollowDown'
        for f in (0.,.25,.5,.75,.97):
            yield f'{x}/{follow}/{f}',{follow:1.-f,'Blink':f},{x:1.,y:1.}


def fringe_tree(model,face):
    # Both meshes are rigid in the same head frame in the saved asset. The
    # web format delta-codes indices across the entire triangle stream.
    layer = next(m for m in model['meshes'] if m['id']=='Fringe')
    p = read(layer['position'],'<f4')*320.
    f = np.cumsum(read(layer['triangles'],'<i4')).reshape(-1,3)
    tree = BVHTree.FromPolygons(p.tolist(),f.tolist(),all_triangles=True)
    # The parting grows out of the scalp. No fringe tip should cross the
    # forehead, temples or cheeks below the hairline in the head guide.
    hits = [i for i,_ in tree.overlap(face.tree) if np.min(p[f[i],1])<568.-378.]
    if hits:
        raise RuntimeError(f'Fringe passes through exposed skin in {len(hits)} triangles')
    return tree


def occlusion(sign,face,lids,lash,globe,iris,fringe):
    # Area of the projected iris triangles whose centroids are visible. Include
    # the entire nose and the opposite cheek even after an eye has disappeared.
    normals,centres = iris.vectors()
    trees = [s.tree for s in (lids,face,lash,globe)]
    areas,framed = [],[]
    for angle in range(91):
        direction = Vector((-sign*sin(radians(angle)),0.,cos(radians(angle))))
        projected = normals@direction
        visible = [i for i in np.flatnonzero(projected>0)
                   if all(tree.ray_cast(centres[i],direction)[0] is None for tree in trees)]
        areas.append(projected[visible].sum())
        clear = [i for i in visible if fringe.ray_cast(centres[i],direction)[0] is None]
        framed.append(projected[clear].sum())
        if angle<=45 and any(t.ray_cast(iris.p[0],direction)[0] is not None for t in [*trees,fringe]):
            raise RuntimeError(f'{iris.name} centre is obscured at {angle}°')
    if areas[0]<1.:
        raise RuntimeError(f'{iris.name} is not visible from the front')
    ratio = np.asarray(areas)/areas[0]
    step = np.diff(ratio)
    if step.max()>.003 or step.min()<-.07 or ratio[45]<.33 or np.any(ratio[70:]>.001):
        raise RuntimeError(f'Unexpected iris visibility in {iris.name}: {np.round(ratio,3)}')
    painted = np.asarray(framed)/areas[0]
    jump = np.abs(np.diff(painted)).max()
    # Long crossed bangs naturally cover part of the far iris at 45°.
    # Check front visibility and continuity, and report coverage at 45°.
    if painted[0]<.99 or np.any(painted>ratio+1.e-6) or jump>.07:
        raise RuntimeError(f'Fringe masks {iris.name} or causes a jump: {np.round(painted,3)}')
    print(f'{iris.name}: 91 azimuths, visible at 45° {ratio[45]:.1%}, '
          f'including fringe {painted[45]:.1%}, peak step {jump:.1%}.')


def check(file):
    model = json.loads(file.read_text(encoding='utf8'))
    layers = {p['id']:Surface(p) for p in model['portrait']}
    face = layers['Face']
    fringe = fringe_tree(model,face)
    face_edges = face.points[face.boundary()]
    count = transitions = 0
    for side,sign in (('L',1),('R',-1)):
        lids,lash,brow,globe,iris,glints = [layers[name+'.'+side]
            for name in ('Lids','Lashes','Brows','Eyeball','Iris','Spark')]
        occlusion(sign,face,lids,lash,globe,iris,fringe)
        # Check the ring itself rather than relying on Blender vertex order.
        edges = lids.boundary()
        separation = np.linalg.norm(lids.p[edges,None,:]-face_edges[None,:,:],axis=-1)
        shared = edges[separation.min(axis=1)<.0001]
        if len(shared)!=96 or any(np.any(d[shared]) for d in lids.deltas.values()):
            raise RuntimeError(f'{lids.name}: detached from eye socket or deformed outer ring')
        for name,aperture,gaze in poses():
            for obj in (lids,lash,brow,globe):
                obj.pose(aperture)
            for obj in (iris,glints):
                obj.pose(gaze)
            for a,b in ((globe,lids),(globe,face),(globe,iris),(iris,lids),(iris,face),
                        (glints,lids),(glints,iris),(lash,lids),(lash,face),(brow,face)):
                hits = a.tree.overlap(b.tree)
                if hits:
                    raise RuntimeError(f'{name}: {a.name} intersects {b.name} in {len(hits)} pairs')
            for part in (lids,lash,brow,iris,glints):
                if fringe.overlap(part.tree):
                    raise RuntimeError(f'{name}: {part.name} intersects the fringe')
            if np.any(lids.vectors()[0][:,2]<=0):
                raise RuntimeError(f'{name}: inverted eyelid on {side}')
            if np.any(np.linalg.norm(lash.vectors()[0],axis=1)<1.e-7):
                raise RuntimeError(f'{name}: degenerate lash tips on {side}')
            count += 1
        # Interpolating between valid endpoints can sweep the inner brow
        # through the curved forehead, especially during a downward blink.
        for a,b in combinations([*brow.deltas,'Basis'],2):
            for i in range(1,20):
                u = i/20.
                brow.pose({a:1.-u,b:u})
                if brow.tree.overlap(face.tree) or fringe.overlap(brow.tree):
                    raise RuntimeError(f'{brow.name} clips skin or fringe at {a} to {b} ({u:.0%})')
                transitions += 1
    print(f'Checked {transitions} eyebrow transitions against skin and fringe.',flush=True)
    print(f'Checked {count} orbital poses on the exported triangles and both 96-point lid seams.',flush=True)
