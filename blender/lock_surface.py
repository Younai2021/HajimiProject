"""Fit the welded front locks to the native GLB surface in portrait space.

The reference is a single mesh. UV colour separates the hair from the skin,
not the displacement. All correspondence and smoothing are in 3D. The saved
Blender projects and the viewer do not load the reference at runtime.
"""
from pathlib import Path
import json
import struct
import tempfile

import bpy
import numpy as np
from mathutils.bvhtree import BVHTree

from hair_profile import smooth


REFERENCE = Path(__file__).resolve().parents[1]/'hajimi card/3d_models/hajimi head 3d model.glb'


def surface():
    with REFERENCE.open('rb') as stream:
        magic,version,size,count,kind = struct.unpack('<4sIII4s',stream.read(20))
        if (magic,version,kind) != (b'glTF',2,b'JSON'):
            raise ValueError('Expected the Hajimi head GLB')
        doc = json.loads(stream.read(count))
        length,kind = struct.unpack('<I4s',stream.read(8))
        blob = memoryview(stream.read(length))

    def view(index):
        section = doc['bufferViews'][index]
        start = section.get('byteOffset',0)
        return blob[start:start+section['byteLength']]

    def array(index,width):
        entry = doc['accessors'][index]
        dtype = {5126:'<f4',5125:'<u4',5123:'<u2'}[entry['componentType']]
        return np.frombuffer(view(entry['bufferView']),dtype,offset=entry.get('byteOffset',0)).reshape(-1,width)

    part = doc['meshes'][0]['primitives'][0]
    attrs = part['attributes']
    pos = array(attrs['POSITION'],3)
    tex = array(attrs['TEXCOORD_0'],2)
    faces = array(part['indices'],3)
    # Register the two iris centres and their joining axis, in Y-up units.
    # Reference centres (±.0898,.5472,.2135), rig (±.3444,-.1628,.4777).
    p = (pos-np.array([0,.5472,.2135],'f'))*(.344375/.0898)
    p += [0,-.1628125,.47772]
    x,y,z = p.T
    region = (abs(x)<1.02)&(y>-.64)&(y<.91)&(z>.065)
    # The star at the gold temple is fused to the reference mesh.
    region &= ~((x>.39)&(y>-.07)&(y<.74))
    select = np.flatnonzero(region)
    texture = doc['materials'][part['material']]['pbrMetallicRoughness']['baseColorTexture']['index']
    source = doc['images'][doc['textures'][texture]['source']]
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder)/'albedo.jpg'
        path.write_bytes(view(source['bufferView']))
        image = bpy.data.images.load(str(path),check_existing=False)
        try:
            w,h = image.size
            pixels = np.empty(w*h*4,'f')
            image.pixels.foreach_get(pixels)
            u,v = (tex[select]*[w,h]).astype(int).T
            r,g,b,_ = pixels.reshape(h,w,4)[h-1-np.clip(v,0,h-1),np.clip(u,0,w-1)].T
            region[select] = (b>r*1.12)&(b>g*1.08)&(b>.045)
        finally:
            bpy.data.images.remove(image)
    faces = faces[region[faces].all(1)]
    used,indices = np.unique(faces.ravel(),return_inverse=True)
    print('Head GLB reference:',len(used),'hair samples,',len(faces),'triangles')
    return BVHTree.FromPolygons(p[used].tolist(),indices.reshape(-1,3).tolist(),all_triangles=True)


def correspond(tree,points):
    # Use the opposite temple where the star obscures the surface.
    q = points.copy()
    mirror = (q[:,0]>.39)&(q[:,1]>-.07)&(q[:,1]<.74)
    q[mirror,0] *= -1
    hits = np.array([tree.find_nearest(v)[0][:] for v in q])
    hits[mirror,0] *= -1
    return hits-points


def transfer(p,panels,skin):
    """Move neighbouring layers together, preserving thickness and closures."""
    tree = surface()
    ids = np.concatenate([panels[i] for i in (2,4,5,6,7,8,9,11,12,13,18,20,22,23,24,25,26,28,29,30,31,32,33,34,35)])
    from model_data import attr_values, transform, CI
    verts = transform(attr_values(skin.shape_keys.reference_key.data,3,'co'),CI)
    skin.calc_loop_triangles()
    face = BVHTree.FromPolygons(verts.tolist(),[t.vertices[:] for t in skin.loop_triangles],all_triangles=True)
    q = p[ids].copy()
    gap = np.array([face.find_nearest(v)[3] for v in q])
    x,y,z = q.T
    # Protect the original clip seat and keep roots on the fitted crown.
    mask = smooth(z,.09,.28)*(1-smooth(y,.55,.86))
    mask *= 1-smooth(x,.35,.56)*smooth(y,-.06,.09)*(1-smooth(y,.51,.76))
    mask *= smooth(gap,.019,.115)
    mask *= 1-smooth(y,.12,.47)*(1-smooth(z,.78,.89))
    mask *= 1-smooth(-y,.37,.56)*(1-smooth(abs(x),.435,.64))
    # The return under the fringe is thinner than the spacing of the
    # samples. Anchor it above the brow where it lies against the skull.
    lining = np.isin(ids,np.concatenate([panels[i] for i in (13,30,31,32)]))
    mask[lining] *= 1-smooth(y[lining],.04,.235)
    fine = np.isin(ids,np.concatenate([panels[34],panels[35]]))
    mask[fine] = .45*(1-smooth(y[fine],.16,.72))
    centre = np.isin(ids,np.concatenate([panels[i] for i in (13,30,31,32,33,34,35)]))
    mask[centre] *= smooth(y[centre],-.155,.055)
    # The lower curls end in sharp points. Taper the displacement there
    # rather than letting a rounded neighbouring surface swallow a point.
    mask *= smooth(y,-.595,-.445)
    # Fit a smooth vector field on a 3D lattice, shared by adjacent sheets.
    # Accumulate closest points on triangles, rejecting distant matches.
    step = .067
    origin = np.array([-1.34,-.92,-.92])
    shape = (42,37,38)
    ijk = (q-origin)/step
    grid = np.rint(ijk).astype(int)
    flat = np.ravel_multi_index(grid.T,shape)
    cell = np.floor(ijk).astype(int)
    frac = ijk-cell
    # Fit the depth of the interlocking centre with a shared low-frequency
    # spline. Independent nearest matches can fold the very thin underlock.
    main = np.isin(ids,panels[33])
    band = np.arange(-.16,.93,.09)
    across = np.exp(-((y[centre,None]-band)/.145)**2)
    along = np.exp(-((y[main,None]-band)/.125)**2)
    anchor = smooth(y[centre],-.225,.06)*(1-smooth(y[centre],.35,.87))
    anchor *= smooth(gap[centre],.024,.13)
    anchor *= np.where(lining[centre],1-smooth(y[centre],.1,.39),1.)
    moving = mask>.01
    # Cubic B-spline interpolation avoids slope breaks across the very
    # thin pointed ends of the crossed forelocks.
    weights = np.array([(1-frac)**3,4-6*frac**2+3*frac**3,
                        1+3*frac+3*frac**2-3*frac**3,frac**3])/6.
    for iteration in range(3):
        delta = np.zeros_like(q)
        delta[moving] = correspond(tree,q[moving])
        distance = np.linalg.norm(delta,axis=1)
        print('Front locks GLB surface residual',iteration,round(np.median(distance[moving]),6))
        if iteration==2:
            break
        w = mask*(1-smooth(distance,.055,.14))
        volume = np.zeros((np.prod(shape),4))
        np.add.at(volume,flat,np.column_stack((w[:,None]*delta,w)))
        volume = volume.reshape((*shape,4))
        for axis in (0,1,2)*3:
            volume = (np.roll(volume,1,axis)+2*volume+np.roll(volume,-1,axis))*.25
        field = volume[:,:,:,:3]/(volume[:,:,:,3:]+1.)
        shift = np.zeros_like(q)
        for i,j,k in np.ndindex(4,4,4):
            weight = weights[i,:,0]*weights[j,:,1]*weights[k,:,2]
            shift += field[tuple((cell+[i-1,j-1,k-1]).T)]*weight[:,None]
        samples = along*w[main,None]
        profile = (samples.T@delta[main,2])/(samples.sum(0)+1.)
        shift[centre] = 0.
        q[:,0:3] += .63*mask[:,None]*shift
        q[centre,2] += .55*anchor*(across@profile)/across.sum(1)
    p[ids] = q
