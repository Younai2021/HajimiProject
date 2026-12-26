import bpy,sys,numpy as np
sys.path.insert(0,str(__import__('pathlib').Path(__file__).resolve().parent))
from actions import *
from mathutils.bvhtree import BVHTree
from collections import Counter
rig=bpy.data.objects['Armature']
body=bpy.data.objects['SiroinoSotai_PC']
shots=animate(rig,body)
scene=bpy.context.scene
dg=bpy.context.evaluated_depsgraph_get()
gaps=[]
data=body.data
data.calc_loop_triangles()
ids=[tuple(t.vertices) for t in data.loop_triangles]
names={g.index:g.name for g in body.vertex_groups if g.name in rig.data.bones}
strong=[max([(g.weight,names[g.group]) for g in v.groups if g.group in names],default=(0,'-'))[1] for v in data.vertices]
label=[Counter(strong[i] for i in t).most_common(1)[0][0] for t in ids]
totals=Counter();byframes=Counter()
def fkey(a,b):
 pair=tuple(sorted((label[a],label[b])))
 return pair
for shot in shots:
 count=Counter(); occ=Counter(); n=0
 for f in range(shot['start'],shot['end']+1,1 if shot['id']=='Sit_Down' else int(sys.argv[-1])):
  scene.frame_set(f)
  mesh=body.evaluated_get(dg).data
  xyz=np.empty(len(mesh.vertices)*3,dtype=np.float32)
  mesh.vertices.foreach_get('co',xyz)
  xyz=xyz.reshape(-1,3)
  gaps.append(xyz[:,2].min())
  tree=BVHTree.FromPolygons(xyz.tolist(),ids,all_triangles=True)
  hits=[(a,b) for a,b in tree.overlap(tree) if a<b and not set(ids[a]).intersection(ids[b])]
  if hits:
    n+=1
    pairs=Counter(fkey(a,b) for a,b in hits)
    count.update(pairs);occ.update(pairs.keys())
    if n<4 or len(hits)>60: print('sample',f,len(hits),pairs.most_common(5),flush=True)
 print('SHOT',shot['id'],'fails',n,'occ',occ.most_common(18),'total',count.most_common(10),flush=True)
 totals.update(count);byframes.update(occ)
print('TOTAL',totals.most_common(20),'n',byframes.most_common(20))
print('sole max gaps',max(np.abs(gaps)),min(gaps),max(gaps))
