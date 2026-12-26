"""Read-only VRoid body checks on a saved .blend, after bind and seam welding.

blender -b --factory-startup --disable-autoexec -t 3 --python-exit-code 1 \
    blender/Hajimi.blend -P tests/check_figure.py -- [--source] [--full]

The ordinary timeline check reads only the saved project. The extra --source
check compares the original control IDs and every subdivided UV area to the
authoring VRM. --full evaluates every frame of the performance.
"""
import argparse
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'blender'))
from figure import _components, _patches, _rings
from forearms import _islands
from body_hips import _island as hip_chart
from model_data import attr_values, linked_parts
from quality import frame_list
from topology import _ints
from verify import BODY_REGIONS, body_regions
from vroid import Base


def require(test, message):
    if not test:
        raise RuntimeError(message)


def uv_area(tri):
    a,b,c = np.asarray(tri, dtype=float).transpose(1,0,2)
    return (b[:,0]-a[:,0])*(c[:,1]-a[:,1]) - (b[:,1]-a[:,1])*(c[:,0]-a[:,0])


def check_chart(name,parents,uv,src,tex):
    require(np.array_equal(np.unique(parents),np.sort(src)), 'Unexpected source face on '+name)
    base = np.abs(uv_area(tex))
    covered = np.bincount(parents,np.abs(uv_area(uv)))[src]
    require(np.allclose(covered,base,atol=2e-9,rtol=1e-4),
            f'{name} UV coverage error {np.max(np.abs(covered-base)):.4g}')


def donor_patches(mesh, faces, labels, polygons, original):
    """Check each imported UV chart separately, even across welded seams."""
    loops = _ints(mesh.loop_triangles, 'loops', 3)
    raw = _ints(mesh.attributes['VRoid Point'].data, 'value')
    donor = _ints(mesh.attributes['VRoid Triangle'].data, 'value')[polygons]
    uv = attr_values(mesh.uv_layers['VRoid'].data, 2, 'uv')
    require(np.isfinite(uv).all(), 'Non-finite body UVs')
    pelvis = labels==6
    require(np.all(donor[pelvis]>0), 'Missing source triangles in pelvis')
    if original is not None:
        check_chart('Pelvis',donor[pelvis]-1,uv[loops[pelvis]],*original['Pelvis'])
    for region,name in enumerate(BODY_REGIONS[:5],1):
        active = (labels==region)&(donor>0)
        skin = faces[active]
        parents = donor[active]-1
        arm = name.startswith('Arm.')
        boundaries = list(_rings(skin))
        require(len(boundaries)==(4 if name=='Bodice' else 2), 'Bad skin openings on '+name)
        vertices = np.unique(skin)
        # A single vertex now serves both sides of the shoulder. The torso
        # retains its original control IDs at the seam; check arm IDs inside it.
        if arm:
            shared = np.intersect1d(vertices, faces[labels==1])
            require(len(shared)==32 and any(np.array_equal(np.sort(ring),shared) for ring in boundaries),
                    'Shoulder is not welded along 32 points on '+name)
            vertices = np.setdiff1d(vertices,shared)
        controls = raw[vertices]
        controls = controls[controls>0]-1
        expected = (1037,1990) if name=='Bodice' else (418-20,803) if arm else (375,722)
        require((len(controls),len(np.unique(parents)))==expected, 'Lost donor topology on '+name)
        require(len(np.unique(controls))==len(controls), 'Duplicate VRoid control on '+name)
        if original is not None:
            _,xyz,tri,index,src,tex = original[name][:6]
            if arm:
                shoulder = min(_rings(tri), key=lambda ring:xyz[ring,0].mean())
                index = np.delete(index,shoulder)
            require(np.array_equal(np.sort(controls),np.sort(index)), 'Changed controls on '+name)
            check_chart(name,parents,uv[loops[active]],src,tex)
        if name.startswith('Leg.'):
            keys = mesh.shape_keys.key_blocks
            xyz = attr_values(keys[0].data,3,'co')
            delta = attr_values(keys[name+':指星'].data,3,'co')-xyz
            require(np.abs(delta[skin]).max()>.01, 'No leg corrective on '+name)
        print(f'{name} · {len(controls)} control IDs, {len(np.unique(parents))} '
              f'source triangles, {len(skin)} fitted triangles.',flush=True)


def anatomy(mesh, original):
    mesh.calc_loop_triangles()
    faces = _ints(mesh.loop_triangles,'vertices',3)
    polygons = _ints(mesh.loop_triangles,'polygon_index')
    labels = body_regions(mesh)[polygons]
    require(len(np.unique(faces))==len(mesh.vertices),'Loose points on Body')
    donor_patches(mesh,faces,labels,polygons,original)
    islands = sorted(_components(faces),key=len,reverse=True)
    require(len(islands)==11,'Body should contain a connected figure and 10 nail plates')
    main = islands[0]
    require(set(labels[main])==set(range(1,8)), 'Missing limb, pelvis or feet on connected body')
    for side in (2,3):
        require(sum(np.all(labels[ix]==side) for ix in islands[1:])==5,
                'Expected five attached nail plates per hand')
    # The only boundary on the whole mesh is the hidden neck rim. In particular
    # each arm and both legs must share edges with the torso or pelvis.
    rings = list(_rings(faces))
    require(len(rings)==1 and len(rings[0])==66, 'Unexpected body openings: '+str(list(map(len,rings))))
    neck = rings[0]
    xyz = attr_values(mesh.vertices,3,'co')
    a,b,c = xyz[faces].transpose(1,0,2)
    require(np.linalg.norm(np.cross(b-a,c-a),axis=1).min()>1.e-10, 'Degenerate triangle on Body')
    edges = np.stack((faces,np.roll(faces,-1,axis=1)),axis=2).reshape(-1,2)
    require(len(np.unique(edges,axis=0))==len(edges), 'Inconsistent triangle winding on Body')
    require(xyz[neck,2].min()>xyz[faces[labels!=1],2].max(),'Could not isolate the neck rim')
    for zone,expected in ((6,3),(7,2)):
        require(len(list(_rings(faces[labels==zone])))==expected,
                'Invalid boundary on '+BODY_REGIONS[zone-1])
    return faces,labels,main,neck


class Surface:
    """Cache triangle indices and gather only their moving points per frame."""
    def __init__(self, faces):
        self.faces = faces
        self.points,indices = np.unique(faces.ravel(),return_inverse=True)
        self.triangles = indices.reshape(-1,3).tolist()

    def update(self, xyz):
        self.tree = BVHTree.FromPolygons(xyz[self.points].tolist(),self.triangles,all_triangles=True)


def check(full, source):
    scene = bpy.context.scene
    parts = linked_parts()
    original = None
    if source:
        base = Base()
        original = {p[0]:p for p in (*_patches(base),*_islands(base))}
        original['Pelvis'] = hip_chart(base)[2:4]
    faces,regions,main,neck = anatomy(parts['Body'].data,original)
    # Nail plates are seated in the nail beds intentionally. Check the whole
    # continuous skin for self-intersections and all regions against clothes.
    skin = Surface(faces[main])
    frames = sorted(set(frame_list(scene,full)) | {298,418,515})
    min_inset = float('inf')
    for frame in frames:
        scene.frame_set(frame)
        dg = bpy.context.evaluated_depsgraph_get()
        body = parts['Body'].evaluated_get(dg)
        coords = attr_values(body.data.vertices, 3, 'co')
        require(np.isfinite(coords).all(), f'Body non-finite point at {frame}')
        skin.update(coords)
        hits = skin.tree.overlap(skin.tree)
        if hits:
            a,b = main[np.array(hits).T]
            pairs = np.unique(np.column_stack((regions[a],regions[b])),axis=0)
            raise RuntimeError(f'Body self-intersection frame {frame}, {len(hits)} pairs in {pairs.tolist()}')
        for name in (*BODY_REGIONS[:5],'Skirt','Lining'):
            garment = parts[name].evaluated_get(dg)
            require(garment.matrix_world==body.matrix_world, 'Unexpected transform on '+name)
            cloth = BVHTree.FromObject(garment,dg)
            if name=='Skirt':
                skirt = cloth
            if name=='Lining':
                require(not cloth.overlap(cloth), f'Lining self-intersection at frame {frame}')
                require(not cloth.overlap(skirt), f'Lining intersects the skirt at frame {frame}')
            hits = skin.tree.overlap(cloth)
            if hits:
                zones,counts = np.unique(regions[main[np.array(hits)[:,0]]],return_counts=True)
                details = {BODY_REGIONS[z-1]:int(n) for z,n in zip(zones,counts)}
                raise RuntimeError(f'Body intersects {name} at frame {frame}: {details}')
        # The open end of the neck must stay inside the head even when
        # the spine and head rotate apart. Check signed distance against
        # the actual deformed surface, including the corrective shape keys.
        head = parts['Face'].evaluated_get(dg)
        skull = BVHTree.FromObject(head,dg)
        head_space = head.matrix_world.inverted() @ body.matrix_world
        for xyz in coords[neck]:
            point = head_space @ Vector(xyz)
            near,normal,_,_ = skull.find_nearest(point)
            inset = (near-point).dot(normal)
            min_inset = min(min_inset,inset)
            require(inset>1.e-4, f'Exposed neck rim at frame {frame}, inset {inset:.5g} m')
        if frame%100==0:
            print(f'Checked frame {frame}',flush=True)
    print(f'{len(frames)} frames, welded shoulders, pelvis and feet, '
          f'minimum neck inset {min_inset:.4g} m. No skin intersections.',flush=True)


if __name__=='__main__':
    require(bpy.app.background, 'Run in a fresh background Blender process')
    parser = argparse.ArgumentParser()
    parser.add_argument('--full',action='store_true')
    parser.add_argument('--source',action='store_true')
    options = parser.parse_args(sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else [])
    check(options.full,options.source)
