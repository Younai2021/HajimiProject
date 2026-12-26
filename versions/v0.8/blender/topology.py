"""Clean authored periodic charts in place, after shading and rig validation.

The rest mesh is drawn with per-point colours. A UV seam, a ribbon hem and
two halves of a faceted gem can share geometry and still have different
paint on either side. Preserve that paint on face corners before welding.
"""
from collections import defaultdict
import bmesh
import numpy as np
from model_data import attr_values, set_points
from mathutils.kdtree import KDTree


def _winding(start):
    """Parity needed to orient a connected chart, independent of the first face."""
    faces = [start]
    reverse = {start:False}
    solid = True
    for f in faces:
        for e in f.edges:
            if e.is_boundary:
                solid = False
                continue
            if not e.is_manifold:
                raise ValueError("A newly joined edge would have more than two faces")
            a,b = e.link_faces
            other = b if f==a else a
            flip = reverse[f] ^ (not e.is_contiguous)
            if other in reverse:
                if reverse[other]!=flip:
                    raise ValueError("Seam would create a non-orientable surface")
            else:
                faces.append(other)
                reverse[other] = flip
    return reverse,solid


def _pairs(bm, separate=False, eps=1.e-8):
    """Only attach matched *edges*, never surfaces that touch at a point.
    Allow a row collapsed to a pole, but not one that opens in a shape key.
    Coordinates are in metres and all vertex groups (including selection
    sets on the panels) must agree.
    """
    bm.verts.index_update()
    boundary = [e for e in bm.edges if e.is_boundary or e.calc_length()<=eps]
    if not boundary:
        return {}
    order = sorted({v for e in boundary for v in e.verts}, key=lambda v:v.index)
    tree = KDTree(len(order))
    for i,v in enumerate(order):
        tree.insert(v.co, i)
    tree.balance()
    # Two mirrored locks meet on the centre line. It is not their periodic
    # seam. Keep them separate for independent editing and cheek silhouettes.
    charts = {}
    def chart(face):
        if face not in charts:
            reverse,_ = _winding(face)
            charts.update((f,(face,flip)) for f,flip in reverse.items())
        return charts[face]

    same = {}
    shapes = list(bm.verts.layers.shape.values())
    groups = bm.verts.layers.deform.active
    for v in order:
        if v in same:
            continue
        same[v] = v.index
        for _, j, _ in tree.find_range(v.co, eps):
            w = order[j]
            if w in same or any((v[key]-w[key]).length>eps for key in shapes):
                continue
            if separate and chart(v.link_faces[0])[0]!=chart(w.link_faces[0])[0]:
                continue
            if groups and dict(v[groups])!=dict(w[groups]):
                continue
            same[w] = v.index

    parent = {}
    def root(v):
        while v in parent:
            v = parent[v]
        return v

    def link(a,b):
        a,b = root(a),root(b)
        if a.index>b.index:
            a,b = b,a
        if a!=b:
            parent[b] = a

    seams = defaultdict(list)
    for e in boundary:
        a,b = sorted(e.verts, key=same.get)
        if same[a]==same[b]:
            link(a,b)
        elif e.is_boundary:
            seams[same[a],same[b]].append((a,b,e.link_loops[0].vert==a,e.link_faces[0]))
    for sides in seams.values():
        if len(sides)!=2:
            continue
        (a,b,ab,f),(c,d,cd,g) = sides
        # A strip cannot meet itself in the same winding without twisting.
        # Separate gem facets may instead need reorientation after joining.
        left,rev_f = chart(f)
        right,rev_g = chart(g)
        if left==right and (ab^rev_f)==(cd^rev_g):
            continue
        link(a,c)
        link(b,d)
    return {v:root(v) for v in parent}


def _orient(bm, changed, point_id):
    """Make joined faces winding-consistent. Choose the outside of each
    new shell by volume. An open sheet keeps the majority's authored side.
    Leave independent, already closed (e.g. sculpted) objects alone.
    """
    bm.normal_update()
    seen = set()
    closed = flipped = 0
    for start in bm.faces:
        if start in seen:
            continue
        reverse,solid = _winding(start)
        faces = reverse.keys()
        seen.update(faces)
        if not any(v[point_id] in changed for f in faces for v in f.verts):
            continue
        invert = sum(reverse.values())*2>len(faces)
        if solid:
            closed += 1
            origin = start.verts[0].co
            volume = sum((1-2*reverse[f])*f.calc_area()*f.normal.dot(f.calc_center_median()-origin)
                         for f in faces)
            invert = volume<0
        for f in faces:
            if reverse[f]!=invert:
                f.normal_flip()
                flipped += 1
    bm.normal_update()
    return closed,flipped


def _ints(seq, key, width=1):
    out = np.empty((len(seq), width), dtype=np.int32)
    seq.foreach_get(key,out.ravel())
    return out.ravel() if width==1 else out


def _corners(geo):
    return _ints(geo.loops,'vertex_index'), np.repeat(
        np.arange(len(geo.polygons),dtype=np.int64),_ints(geo.polygons,'loop_total'))


def _mark_seams(mesh, points, tex, colors):
    """Restore sharp splits and UV seam flags for the unwrap tool.
    A small difference in baked occlusion alone is not a geometric crease.
    """
    starts = _ints(mesh.polygons,'loop_start')
    nxt = np.arange(1,len(points)+1)
    nxt[np.roll(starts,-1)-1] = starts
    edges = _ints(mesh.loops,'edge_index')
    order = np.argsort(edges)
    pairs = np.flatnonzero(np.diff(edges[order])==0)
    a,b = order[pairs],order[pairs+1]
    joined = (points[a]!=points[nxt[b]]) | (points[nxt[a]]!=points[b])
    a,b = a[joined],b[joined]
    if not len(a):
        return
    def split(values,limit):
        return ((np.abs(values[a]-values[nxt[b]])>limit).any(axis=1) |
                (np.abs(values[nxt[a]]-values[b])>limit).any(axis=1))
    for layer in tex.values():
        for i in edges[a[split(layer,0.)]]:
            mesh.edges[int(i)].use_seam = True
    normals = attr_values(mesh.polygons,3,'normal')
    face = np.repeat(np.arange(len(starts)),_ints(mesh.polygons,'loop_total'))
    cosine = (normals[face[a]]*normals[face[b]]).sum(axis=1)
    for i in edges[a[split(colors,.035) | (cosine<.707)]]:
        mesh.edges[int(i)].use_edge_sharp = True


def _seal_tips(mesh):
    """Only the tiny planar end rings of the fingertips and ear tufts.
    Use the existing rim, retaining every animated point and its weights.
    Do not fill the open bottoms of cuffs, hems or dynamic hair cards.
    """
    bm = bmesh.new()
    try:
        bm.from_mesh(mesh)
        border = {edge for edge in bm.edges if edge.is_boundary}
        shapes = list(bm.verts.layers.shape.values())
        filled = closed_edges = 0
        while border:
            edge = min(border,key=lambda e:e.index)
            first = edge.link_loops[0]
            loops = [first]
            for loop in loops:
                border.remove(loop.edge)
                next_edge = next((e for e in loop.link_loop_next.vert.link_edges if e in border),None)
                if not next_edge:
                    break
                loops.append(next_edge.link_loops[0])
            if not 6<=len(loops)<=24 or loops[-1].link_loop_next.vert!=first.vert:
                continue
            rim = [l.vert for l in loops]
            if not all(len(v.link_edges)==3 for v in rim):
                continue
            if any((v.co-rim[0].co).length>4e-5 for v in rim):
                continue
            if any((v[k]-rim[0][k]).length>4e-5 for v in rim for k in shapes):
                continue
            if bm.faces.get(rim):
                continue
            cap = bm.faces.new(list(reversed(rim)))
            cap.smooth = True
            cap.material_index = first.face.material_index
            source = {l.vert:l for l in loops}
            for corner in cap.loops:
                corner.copy_from(source[corner.vert])
            filled += 1
            closed_edges += len(rim)
        if filled:
            bm.normal_update()
            bm.to_mesh(mesh)
            mesh.update()
        return filled,closed_edges
    finally:
        bm.free()


def _weld(mesh, bm, pid):
    vi = bm.verts.layers.int.new('_source_v')
    fi = bm.faces.layers.int.new('_source_f')
    target = _pairs(bm, pid=='Fringe')
    if not target:
        return
    # BMesh keeps key blocks, painted deform groups and materials. A collapsed
    # pole can keep either of two different paint samples. Recover precisely
    # the corner belonging to the non-zero triangle that Blender rendered.
    n = len(bm.verts)
    face_count = len(bm.faces)
    old_vert,old_face = _corners(mesh)
    mesh.calc_loop_triangles()
    old_tris = _ints(mesh.loop_triangles,'loops',3)
    uv = {l.name:attr_values(l.data,2,'uv') for l in mesh.uv_layers}
    paint = {'Hajimi':attr_values(mesh.color_attributes['Hajimi'].data,4,'color')}
    for name in ('Ink','Sheen','Pen Edge','Pen Break','Pen Width','Pen Weight'):
        if name in mesh.attributes:
            paint[name] = attr_values(mesh.attributes[name].data,1,'value')
    before = sum(e.is_boundary for e in bm.edges)
    for v in bm.verts:
        v[vi] = v.index
    for f in bm.faces:
        f[fi] = f.index
    remap = np.arange(n,dtype=np.int32)
    touched = set()
    welded = 0
    while target:
        welded += len(target)
        for a,b in target.items():
            remap[a[vi]] = b[vi]
            touched.add(b[vi])
        remap = remap[remap]
        bmesh.ops.weld_verts(bm,targetmap=target,average_vert_data=False)
        # Strips of width zero can leave wires and mask the true paired edge.
        wires = [e for e in bm.edges if e.is_wire]
        if not wires:
            break
        bmesh.ops.delete(bm,geom=wires,context='EDGES')
        target = _pairs(bm, pid=='Fringe')
    loose = [v for v in bm.verts if not v.link_faces]
    if loose:
        bmesh.ops.delete(bm,geom=loose,context='VERTS')
    if any(not v.is_manifold for v in bm.verts):
        raise ValueError('A seam would pinch a vertex on '+mesh.name)
    closed,flips = _orient(bm,touched,vi)
    boundary = sum(e.is_boundary for e in bm.edges)
    bm.faces.sort(key=lambda f:f[fi])
    bm.to_mesh(mesh)
    mesh.update()
    # A native corner address consists of the parent face and the surviving
    # source point. Do not rely on the order BMesh chose for edges or loops.
    vertices,faces = _corners(mesh)
    v0 = _ints(mesh.attributes['_source_v'].data,'value')
    f0 = _ints(mesh.attributes['_source_f'].data,'value')
    mesh.attributes.remove(mesh.attributes['_source_v'])
    mesh.attributes.remove(mesh.attributes['_source_f'])
    tri = remap[old_vert][old_tris]
    keep = (tri[:,0]!=tri[:,1]) & (tri[:,0]!=tri[:,2]) & (tri[:,1]!=tri[:,2])
    usable = np.unique(old_tris[keep].ravel())
    old = (old_face*n + remap[old_vert])[usable]
    new = f0[faces].astype(np.int64)*n + v0[vertices]
    order = np.argsort(old)
    current = np.argsort(new)
    if not np.array_equal(old[order],new[current]):
        raise ValueError('Lost a painted corner on '+mesh.name)
    src = np.empty_like(current)
    src[current] = usable[order]
    for label,tex in uv.items():
        set_points(mesh.uv_layers[label].data,tex[src],'uv')
    for label,values in paint.items():
        mesh.attributes.remove(mesh.attributes[label])
        layer = mesh.attributes.new(label,'FLOAT_COLOR' if label=='Hajimi' else 'FLOAT','CORNER')
        set_points(layer.data,values[old_vert[src]],'color' if label=='Hajimi' else 'value')
    mesh.color_attributes.active_color = mesh.color_attributes['Hajimi']
    mesh.update()
    _mark_seams(mesh,old_vert[src],{k:t[src] for k,t in uv.items()},paint['Hajimi'][old_vert[src]])
    caps,filled = _seal_tips(mesh) if pid.startswith(('Ear.','Arm.')) else (0,0)
    return dict(welded=welded,loose=n-len(mesh.vertices)-welded,removed_faces=face_count-len(f0),
                boundary_edges_joined=before-boundary+filled,closed_shells=closed,
                reoriented=flips,tip_caps=caps)


def refine(surfaces):
    """Run once after animation validation and point shading, before saving."""
    result = {}
    for name,obj in surfaces.items():
        if name not in {'Crown','Hair','Fringe','Swept','Ear.L','Ear.R','Pins','Clip',
                        'Skirt','Bodice','Arm.L','Arm.R','Leg.L','Leg.R'}:
            continue
        mesh = obj.data
        if mesh.color_attributes['Hajimi'].domain!='POINT':
            continue
        bm = bmesh.new()
        try:
            bm.from_mesh(mesh)
            stats = _weld(mesh,bm,name)
            if stats:
                result[name] = stats
        finally:
            bm.free()
    if result:
        totals = {k:sum(row[k] for row in result.values()) for k in next(iter(result.values()))}
        print('Hajimi topology:',totals,flush=True)
    return result
