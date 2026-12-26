"""Turn the fitted body panels into a single independently skinned body.

The input may be an existing saved project or the last step of scene.create.
The face (with its expression controls), hair, ears and tail stay separate.
All assembly is done in common Y-up model coordinates, before posing.
"""
from pathlib import Path
import sys
import bpy
import bmesh
import numpy as np

sys.dont_write_bytecode = True
sys.path.insert(0,str(Path(__file__).resolve().parent))
from model_data import (Source, C, CI, MANIFEST, attr_values, set_points, transform,
                        linked_parts, collection)
from topology import _ints
from figure import _rings, _components
from vroid import Base
from rig import channels
from paint import material_for
from body_hips import add_hips, released_waist
from body_feet import add_feet, barefoot
from lining import make_lining

PANELS = ('Bodice','Arm.R','Arm.L','Leg.R','Leg.L')
REGIONS = ('颈肩与躯干','右臂与手','左臂与手','右腿','左腿','腰胯','小腿与双足')


class Body:
    def __init__(self):
        self.xyz,self.colors,self.weights,self.deltas = [],[],[],[]
        self.tris,self.uv,self.paint,self.region_ids = [],[],[],[]
        self.source,self.parents = [],[]
        self.indices,self.rings,self.selection = {},{},{}
        self.keys = {}
        self.region = 0

    def vertex(self,xyz,weights,color,deltas=None,origin=0):
        self.xyz.append(np.asarray(xyz))
        self.weights.append(weights)
        self.colors.append(np.asarray(color))
        self.deltas.append(deltas or {})
        self.source.append(origin)
        return len(self.xyz)-1

    def triangle(self,a,b,c,uv=None,parent=0):
        self.tris.append((a,b,c))
        self.uv.append(np.zeros((3,2)) if uv is None else uv)
        self.paint.append([self.colors[j] for j in (a,b,c)])
        self.region_ids.append(self.region)
        self.parents.append(parent)

    def extract(self,name,ob,bones):
        g = ob.data
        g.calc_loop_triangles()
        tri = _ints(g.loop_triangles,'vertices',3)
        loops = _ints(g.loop_triangles,'loops',3)
        parent = _ints(g.attributes['VRoid Triangle'].data,'value')[_ints(g.loop_triangles,'polygon_index')]
        raw = _ints(g.attributes['VRoid Point'].data,'value')
        mask = parent>0
        # The hand bridge shares its wrist with the fitted forearm. The nail
        # shells are small closed islands in the hand authoring groups.
        if name.startswith('Arm'):
            nails = {vg.index:vg.name for vg in ob.vertex_groups if vg.name.startswith('手部 · ')}
            hand = np.array([any(w.group in nails for w in v.groups) for v in g.vertices])
            mask |= hand[tri].any(axis=1)
            for faces in _components(tri):
                if mask[faces].any():
                    mask[faces] = True
        verts = np.unique(tri[mask])
        if np.intersect1d(verts,tri[~mask]).size:
            raise ValueError('Fabric and skin share points on '+name)
        co = attr_values(g.vertices,3,'co')
        mat = CI @ ob.matrix_world
        xyz = transform(co,mat)
        tint = attr_values(g.color_attributes['Hajimi'].data,4,'color')
        if g.color_attributes['Hajimi'].domain=='POINT':
            tint = tint[_ints(g.loops,'vertex_index')]
        point_colors = np.zeros((len(co),4))
        point_colors[_ints(g.loops,'vertex_index')] = tint
        uv = attr_values(g.uv_layers['VRoid'].data,2,'uv')
        delta = {}
        if g.shape_keys:
            for key in list(g.shape_keys.key_blocks)[1:]:
                label = name+':'+key.name
                self.keys[label] = key
                delta[label] = transform(attr_values(key.data,3,'co')-co,mat,True)

        # One shared ring at each shoulder. Keep both UV charts and paints
        # per corner. The seam itself follows the torso in every pose.
        mapping = np.full(len(co),-1,dtype=int)
        if name.startswith('Arm'):
            shoulder, = _rings(tri[mask])
            center = xyz[shoulder,0].mean()
            dst, = [r for r in self.rings['Bodice'] if len(r)==32 and self.xyz[r[0]][0]*center>0]
            d = np.linalg.norm(xyz[shoulder,None]-np.asarray(self.xyz)[dst],axis=2)
            if len(set(d.argmin(1)))!=32 or d.min(1).max()>1.e-5:
                raise ValueError('Cannot weld shoulder '+name)
            mapping[shoulder] = dst[d.argmin(1)]
        groups = {v.index:v.name for v in ob.vertex_groups}
        for i in verts:
            if mapping[i]>=0:
                continue
            v = g.vertices[int(i)]
            weights = {groups[w.group]:w.weight for w in v.groups if groups[w.group] in bones}
            mapping[i] = self.vertex(xyz[i],weights,point_colors[i],
                                     {key:value[i] for key,value in delta.items()},raw[i])
            for w in v.groups:
                if groups[w.group].startswith('手部 · '):
                    self.selection.setdefault(name+' · '+groups[w.group].split()[-1],[]).append(int(mapping[i]))
        faces = mapping[tri[mask]]
        self.indices[name] = mapping[verts]
        self.rings[name] = list(_rings(faces))
        self.tris.extend(faces)
        self.uv.extend(uv[loops[mask]])
        self.paint.extend(tint[loops[mask]])
        self.region_ids.extend([self.region]*len(faces))
        self.parents.extend(parent[mask])
        print(name,'extracted',len(faces),'skin triangles, retained',len(tri)-len(faces),'fabric triangles.',flush=True)
        return verts

    def build(self,rig,group,bones):
        # Keep the original editable corner data at seams. Blender mesh
        # normals are oriented once across all newly stitched sections.
        mesh = bpy.data.meshes.new('Body')
        coords = transform(np.asarray(self.xyz),C)
        mesh.from_pydata(coords.tolist(),[],np.asarray(self.tris).tolist())
        mesh.update()
        for key,domain,data in [('Body Region','FACE',self.region_ids),('VRoid Triangle','FACE',self.parents),
                                ('VRoid Point','POINT',self.source)]:
            layer = mesh.attributes.new(key,'INT',domain)
            layer.data.foreach_set('value',np.asarray(data,dtype=np.int32))
        color = mesh.color_attributes.new(name='Hajimi',type='FLOAT_COLOR',domain='CORNER')
        set_points(color.data,np.asarray(self.paint),'color')
        uv = mesh.uv_layers.new(name='VRoid',do_init=False)
        set_points(uv.data,np.asarray(self.uv),'uv')
        bm = bmesh.new()
        try:
            bm.from_mesh(mesh)
            bmesh.ops.recalc_face_normals(bm,faces=bm.faces[:])
            if sum(e.is_boundary for e in bm.edges)!=66 or any(not e.is_boundary and not e.is_contiguous for e in bm.edges):
                raise ValueError('The finished skin should have only the 66-edge neck opening')
            bm.to_mesh(mesh)
        finally:
            bm.free()
        mesh.update()
        mesh.polygons.foreach_set('use_smooth',np.ones(len(mesh.polygons),dtype=np.bool_))
        if not np.allclose(attr_values(mesh.vertices,3,'co'),coords,atol=1e-6):
            raise ValueError('Body vertex order changed')
        obj = bpy.data.objects.new('Body · 素体',mesh)
        group.objects.link(obj)
        obj['hajimi_id'] = 'Body'
        obj.parent = rig
        mod = obj.modifiers.new('Hajimi · Rig','ARMATURE')
        mod.object = rig
        mod.use_deform_preserve_volume = False
        vg = {bone:obj.vertex_groups.new(name=bone) for bone in bones}
        solid = {bone:[] for bone in bones}
        for i,row in enumerate(self.weights):
            w = sorted([(weight,key) for key,weight in row.items() if weight>1.e-7],reverse=True)[:4]
            if not w:
                raise ValueError('Missing weight at '+str(i))
            if len(w)==1:
                solid[w[0][1]].append(i)
            else:
                total = sum(x for x,_ in w)
                for x,key in w:
                    vg[key].add([i],float(x/total),'REPLACE')
        for bone,ids in solid.items():
            if ids:
                vg[bone].add(ids,1.,'REPLACE')
        region = np.asarray(self.region_ids)
        for i,label in enumerate(REGIONS,1):
            self.selection['素体 · '+label] = np.unique(np.asarray(self.tris)[region==i]).tolist()
        self.selection['VRoid · 原生控制点'] = np.flatnonzero(np.asarray(self.source)>0).tolist()
        for key,ids in self.selection.items():
            obj.vertex_groups.new(name=key).add(ids,1.,'REPLACE')
        self.animate(obj,coords)
        return obj

    def animate(self,obj,coords):
        # Copy the motion curves, not drivers referencing garments. Removing
        # a sleeve or a boot in Blender must not disconnect the body animation.
        obj.shape_key_add(name='Basis',from_mix=False)
        tracks = channels(obj.data.shape_keys,'Hajimi · Body')
        for name,old in self.keys.items():
            layer = obj.shape_key_add(name=name,from_mix=False)
            layer.slider_min,layer.slider_max = old.slider_min,old.slider_max
            layer.value = old.value
            d = np.array([row.get(name,(0.,0.,0.)) for row in self.deltas])
            set_points(layer.data,coords+transform(d,C,True))
            animation = old.id_data.animation_data
            if not animation or not animation.action:
                continue
            curves = animation.action.layers[0].strips[0].channelbag(animation.action_slot).fcurves
            for fc in curves:
                if fc.data_path!=old.path_from_id('value'):
                    continue
                curve = tracks.new(layer.path_from_id('value'),index=0,group_name=name.split(':')[0])
                curve.keyframe_points.add(len(fc.keyframe_points))
                for a,b in zip(curve.keyframe_points,fc.keyframe_points):
                    a.co = b.co
                    a.interpolation = b.interpolation
                curve.update()


def remove_skin(ob,ids):
    g = ob.data
    bm = bmesh.new()
    try:
        bm.from_mesh(g)
        bm.verts.ensure_lookup_table()
        bmesh.ops.delete(bm,geom=[bm.verts[int(i)] for i in ids],context='VERTS')
        bm.to_mesh(g)
    finally:
        bm.free()
    for attr in ['VRoid Point','VRoid Triangle','VRoid']:
        if attr in g.attributes:
            g.attributes.remove(g.attributes[attr])
    for group in list(ob.vertex_groups):
        if group.name.startswith(('VRoid · ','手部 · ')):
            ob.vertex_groups.remove(group)
    g.update()


def move(ob,group):
    if group not in ob.users_collection:
        group.objects.link(ob)
    for other in ob.users_collection[:]:
        if other!=group:
            other.objects.unlink(ob)


def fit_waistband(skirt):
    """Shorten the concealed belt return and seat the lace outside the hips.
    Leave the visible outer belt, its embroidery and all animation deltas intact.
    """
    g = skirt.data
    ids = _ints(g.attributes['Hajimi_ID'].data,'value')
    p = transform(attr_values(g.vertices,3,'co'),CI).astype(float)
    shift = np.zeros_like(p)
    # The inner facing is the first 6 rows of the belt pattern in skirt.ts.
    group = skirt.vertex_groups['布片 · 腰链与吊坠'].index
    start = min(ids[v.index] for v in g.vertices if any(w.group==group for w in v.groups))
    start_row = (ids>=start)&(ids<start+6*113)
    a = (ids[start_row]-start)%113*(2*np.pi/112)
    v = ((ids[start_row]-start)//113)/5
    shift[start_row,0] = .327*v*np.sin(a)
    shift[start_row,2] = .327*v*np.cos(a)
    # The first two gathers were tucked through the previous open waist.
    # Recover longitude from the actual asymmetric cloth pattern.
    for row,pad in enumerate((.079,.048,.015)):
        band = (ids>=row*449)&(ids<(row+1)*449)
        x,_,z = p[band].T
        radius = [.444,.483,.534][row]
        angle = np.arctan2(x/.63,z/radius)
        for _ in range(4):
            angle = np.arctan2(x/(.655+.94*[0,.057,.132][row]-.068*np.sin(angle)**4),z/radius)
        shift[band,0] = pad*np.sin(angle)
        shift[band,2] = pad*np.cos(angle)
    delta = transform(shift,C,True)
    for points in [g.vertices]+[key.data for key in g.shape_keys.key_blocks]:
        set_points(points,attr_values(points,3,'co')+delta)
    g.update()


def assemble(source,parts,base):
    if 'Body' in parts:
        raise ValueError('The body has already been assembled')
    rig = parts['Bodice'].parent
    fabric = parts['Skirt'].users_collection[0]
    group = parts['Arm.L'].users_collection[0]
    group.name = '03 · 素体'
    body = Body()
    bones = list(dict.fromkeys(b for name in PANELS for b in source.parts[name]['bones']))
    remove = {}
    for body.region,name in enumerate(PANELS,1):
        remove[name] = body.extract(name,parts[name],bones)
    body.region = 6
    add_hips(body,base)
    body.region = 7
    add_feet(body,base,parts)
    fit_waistband(parts['Skirt'])
    obj = body.build(rig,group,bones)
    natural = np.asarray(body.xyz).copy()
    for i,point in {**released_waist(body),**barefoot(body)}.items():
        natural[i] = point
    key = obj.shape_key_add(name='自然体',from_mix=False)
    set_points(key.data,transform(natural,C))
    key.value = 0.
    material_for(source,{'id':'Body'},obj,None)
    parts['Lining'] = make_lining(source,body,obj,fabric)
    for name,label in zip(PANELS,('上衣','右袖','左袖','右鞋袜与腿饰','左鞋袜与腿饰')):
        ob = parts[name]
        remove_skin(ob,remove[name])
        move(ob,fabric)
        ob.name = name+' · '+label
    move(parts['Tail'],group)
    parts['Body'] = obj
    source.parts['Body'] = dict(id='Body',name='素体',rest=np.eye(4,dtype=int).ravel().tolist(),bones=bones)
    source.info['nodes'].append(dict(name='素体',parent=0,local=[0,0,0,0,0,0,1,1,1,1],part='Body'))
    bpy.context.view_layer.update()
    print('Independent body:',len(obj.data.vertices),'points,',len(obj.data.polygons),'triangles.',flush=True)


if __name__=='__main__':
    # One-off migration always writes a different file. Publish only after a
    # second Blender process has read and verified the result.
    dest = Path(sys.argv[sys.argv.index('--')+1]).resolve()
    if dest.exists() or dest==Path(bpy.data.filepath).resolve():
        raise FileExistsError(dest)
    src = Source(dest.parent)
    assemble(src,linked_parts(),Base())
    bpy.data.texts.remove(bpy.data.texts[MANIFEST])
    src.embed()
    bpy.ops.wm.save_as_mainfile(filepath=str(dest),compress=True)
