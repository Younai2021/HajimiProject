"""VRoid ear cartilage retargeted to the temples and existing stud sockets.

The donor uses a different UV chart on the rear surface. Share the corresponding
points along the outer rim while keeping both sets of UVs on the face corners.
"""
import numpy as np
from figure import _bell, _mix, _ramp, _refine, _rings


def _subdivide(points,tri,source,tex):
    """Loop subdivision on welded positions, linear refinement on each chart."""
    links = np.stack((tri,np.roll(tri,-1,axis=1)),axis=2).reshape(-1,2)
    pairs,inv,count = np.unique(np.sort(links,axis=1),axis=0,
                                return_inverse=True,return_counts=True)
    a,b = pairs.T
    inv = inv.ravel()
    opposite = np.roll(tri,1,axis=1).ravel()
    ends = points[a]+points[b]
    across = np.zeros_like(ends)
    np.add.at(across,inv,points[opposite])
    mid = np.where((count==1)[:,None],.5*ends,.375*ends+.125*across)
    # The 24 attachment points form the sole open boundary.
    adjacent = np.zeros_like(points)
    np.add.at(adjacent,a,points[b])
    np.add.at(adjacent,b,points[a])
    valence = np.bincount(pairs.ravel())
    beta = (.625-(.375+.25*np.cos(2*np.pi/valence))**2)/valence
    result = points+beta[:,None]*(adjacent-valence[:,None]*points)
    ring, = _rings(tri)
    result[ring] = .75*points[ring]+.125*(points[np.roll(ring,1)]+points[np.roll(ring,-1)])
    tri,source,tex = _refine(tri,source,tex,inv,np.ones(len(pairs),bool),len(points))
    return np.vstack((result,mid)),tri,source,tex


def _island(base,sign):
    ear = base.primitive(0,8)
    p = ear['POSITION'].astype(float)*1000
    t = ear['indices'].astype(int)
    source = np.flatnonzero((sign*p[t,0]>0).all(axis=1))
    donor = t[source]
    unique,at,remap = np.unique(p[donor.ravel()],axis=0,return_index=True,return_inverse=True)
    unique[:,0] *= sign
    indices = donor.ravel()[at]
    faces = remap.reshape(-1,3)
    tex = ear['TEXCOORD_0'][donor]
    ring, = _rings(faces)
    if (len(indices),len(source),len(ring))!=(249,472,24):
        raise ValueError('Unexpected VRoid ear islands')
    return unique,faces,indices,source,tex


def _fit(points):
    # Work in an oblique section of the native ear. The longitudinal
    # coordinate follows the helix, depth separates the front and back.
    x,y,z = points.T
    h = (y-1363.17)/73.713
    u = x-(84.+23.*h)
    w,n = -z+.47*u,u+.48*z
    rear = .106+.00574*(w-14)+.066*h**4+.041*h**7
    level = .450*h-.429
    tip = _ramp(h,.772,.957)*_ramp(w,31.,41.)
    exposed = _ramp(w,15.5+4*h,33)*_ramp(n,-18.-2.2*tip,-5.3-5.3*tip)
    root = .463+.172*h+.0023*n+.0007*(w-36)
    lobe = _bell(h-.206,.151)*_bell(w-36,16)
    plane = .907+.00111*(w-46)+.00435*n+.084*lobe+.029*h**2
    edge = .949+.021*lobe
    lateral = np.minimum(edge,plane)-.012*np.log1p(np.exp(-abs(plane-edge)/.012))
    lateral = root+(lateral-root)*exposed
    return np.column_stack((lateral,level,-rear))


def _ink(u,v,curve,width):
    """Variable-width line along a cubic fold of the donor's UV chart."""
    t = np.linspace(0,1,33)[:,None]
    p = np.array(curve)
    path = (1-t)**3*p[0]+3*t*(1-t)**2*p[1]+3*t*t*(1-t)*p[2]+t**3*p[3]
    best = np.full(len(u),1.e6)
    for j,((x,y),(dx,dy)) in enumerate(zip(path[:-1],np.diff(path,axis=0))):
        a,b = u-x,v-y
        f = np.clip((a*dx+b*dy)/(dx*dx+dy*dy),0,1)
        r = (j+f)/32
        scale = width*(.39+.61*np.sin(np.pi*r)**.58)
        d = ((a-f*dx)**2+(b-f*dy)**2)/scale**2
        best = np.minimum(best,d)
    return np.exp(-best)


def _folds(points):
    # Coordinates of the auricle in the side drawing. They live in model
    # space, and are evaluated once on the actual three-dimensional surface.
    u = 640.-points[:,2]*320
    v = 568.-points[:,1]*320
    lines = [
        ([(721,606),(732,580),(754,569),(765,584)],1.41),
        ([(765,584),(774,593),(780,611),(779,632)],1.56),
        ([(779,632),(768,656),(747,664),(723,672)],1.50),
        ([(743,592),(744,602),(752,610),(761,608)],1.32),
        ([(730,615),(751,608),(766,622),(758,650)],1.58),
        ([(727,624),(740,633),(740,639),(734,646)],1.61),
        ([(734,646),(720,662),(719,670),(723,672)],1.63)]
    return u,v,[_ink(u,v,c,w) for c,w in lines]


def _fine(raw,faces,source,tex):
    links = np.stack((faces,np.roll(faces,-1,axis=1)),axis=2).reshape(-1,2)
    pairs,inv = np.unique(np.sort(links,axis=1),axis=0,return_inverse=True)
    a,b = pairs.T
    pos = _fit(raw)
    dist = np.linalg.norm(pos[a]-pos[b],axis=1)
    center = .5*(pos[a]+pos[b])
    u,v,ink = _folds(center)
    primary = np.maximum.reduce(ink)
    # Refine the foreground only where the small folds bend sharply.
    active = (center[:,0]>.757)&(v>569)&(v<682)&(u>706)
    threshold = np.where(primary>.002,.0029,.0087)
    add = active&(dist>threshold)
    f,src,uv = _refine(faces,source,tex,inv,add,len(raw))
    return np.vstack((raw,.5*(raw[a[add]]+raw[b[add]]))),f,src,uv


def _outline(u,v,lip):
    # Distance from the outer turn of the helix, in profile drawing units.
    # Limit this to the rolled edge, away from the open temple attachment.
    gap = np.full(len(u),1.e6)
    for a in np.linspace(-np.pi,np.pi,105,endpoint=False):
        radial = np.cos(a)*u+np.sin(a)*v
        gap = np.minimum(gap,radial[lip].max()-radial)
    return gap


def _paint(faces,tex,points):
    front = np.zeros(len(points))
    np.maximum.at(front,faces.ravel(),tex[:,:,1].ravel()<.5)
    x,y,z = points.T
    u,v,lines = _folds(points)
    visible = front*_ramp(x,.742,.842)
    def oval(a,b,r,s):
        return _bell(u-a,r)*_bell(v-b,s)*visible
    upper = oval(750,598,24,17)
    concha = oval(741,636,21,24)
    tragus = oval(727,641,7.2,11)
    pillar = oval(762,622,10,23)
    canal = oval(737,640,8,12)
    lobe = oval(722,684,16,14)
    fork = oval(745,610,17,7)
    line = np.maximum.reduce([weight*mark for weight,mark in zip(
             [1.,.75,.87,.63,.77,.82,.94], lines)])*visible
    lip = np.maximum.reduce(lines[:3])**.12*visible
    return_fold = np.maximum.reduce(lines[3:])**.15*visible
    # The helix rolls above a recessed bowl. Split the antihelix around
    # the upper fossa and seat the shell of the tragus over the canal.
    shift = (.009*lip+.014*tragus+.011*pillar+.010*fork-.016*upper
             -.024*concha-.015*canal-.006*return_fold)
    # The wire begins at (+/- .964, -.334, -.237), with a .009 radius.
    # Leave a small seat under the first bevel, including the hidden side.
    socket = _bell(u-715.84,10.7)*_bell(v-675.4,13.6)*_ramp(x,.929,.953)
    x += shift+.0115*socket
    rgb = np.zeros_like(points)
    _mix(rgb,'ffe8d8',np.ones(len(points)))
    _mix(rgb,'f7b4a4',.43*visible)
    _mix(rgb,'fff8e5',.49*(1-_ramp(np.maximum(concha,upper),.04,.79))*visible)
    # Peach light turns into warm reflected shadow beneath the cartilage.
    cavity = ((u-748-.159*(626-v))/29)**2+((v-625)/44)**2
    fold = (1-_ramp(cavity,.714,1.13))*visible
    _mix(rgb,'eaa49f',.66*fold)
    _mix(rgb,'bc6772',.638*np.maximum(upper,concha))
    _mix(rgb,'b35a68',.49*canal)
    _mix(rgb,'ffddc9',.37*tragus+.72*pillar+.62*fork)
    _mix(rgb,'fff5e6',.52*lobe)
    _mix(rgb,'ed9695',.67*(1-front))
    _mix(rgb,'e78383',.32*line**.22)
    _mix(rgb,'fff7e4',.63*oval(768,647,9,14)+.52*oval(756,574,12,5))
    _mix(rgb,'e47777',.26*oval(726,666,14,9))
    _mix(rgb,'fff3dc',.24*oval(756,630,6,18))
    _mix(rgb,'783845',.94*line)
    _mix(rgb,'b76869',.42*oval(716,675,4.,4.3))
    _mix(rgb,'cd817a',.56*front*(1-_ramp(x,.721,.887)))
    return rgb


def surface(base,sign):
    p,f,indices,src,uv = _island(base,sign)
    for _ in range(2):
        p,f,src,uv = _subdivide(p,f,src,uv)
    for _ in range(2):
        p,f,src,uv = _fine(p,f,src,uv)
    fit = _fit(p)
    rgb = _paint(f,uv,fit)
    x,y,z = fit.T
    # Return the rear lip toward the mastoid so that its silhouette
    # disappears behind the long locks when viewed from the back.
    turn = .007+.018*_bell(y+.140,.058)
    x -= turn*_ramp(-z,.346,.472)*_ramp(x,.67,.927)
    # The underside of the jaw lifts on its corrective. Curve only the
    # hidden attachment upward, keeping the entire rim inside at 25°.
    y += .227*(1-_ramp(x,.566,.841))*_ramp(-y,-.089,.439)
    # Curl the lower margin toward the skin and tuck the far lobe under
    # the longer red-eye side lock while preserving the piercing.
    inner = 1-_ramp(x,.834,.924)
    y += .083*inner*_ramp(-y,.151,.409)
    if sign<0:
        tuck = -y-.332
        y += .325*(tuck+np.hypot(tuck,.008))
    # Ink the final silhouette after the lobe has settled into place.
    u,v = 640.-z*320,568.-y*320
    gap = _outline(u,v,x>.814)
    rim = _ramp(u,705,728)*_ramp(x,.751,.843)
    _mix(rgb,'d38077',.34*rim*_bell(gap,4.8))
    _mix(rgb,'572d43',.992*rim*(1-_ramp(gap,.93,2.52)))
    fit[:,0] *= sign
    return fit,f,indices,src,uv,rgb


def build_ears(source,base,rig,owner):
    import bpy
    from model_data import C,bind,set_points,transform
    from paint import material_for
    ear = base.primitive(0,8)
    for sign,label in ((1,'L'),(-1,'R')):
        name = 'Auricle.'+label
        p,tri,ids,parents,tex,rgb = surface(base,sign)
        geo = bpy.data.meshes.new(name)
        geo.from_pydata(transform(p,C).tolist(),[],tri.tolist())
        geo.update()
        obj = bpy.data.objects.new(name,geo)
        obj['portrait_id'] = name
        owner.objects.link(obj)
        geo.polygons.foreach_set('use_smooth',np.ones(len(tri),dtype=np.bool_))
        raw = np.zeros(len(p),dtype=np.int32)
        raw[:len(ids)] = ids+1
        # Preserve both donor indices at the atlas seam. One shared
        # vertex carries two identifiers and can be sculpted as one point.
        duplicate = np.zeros_like(raw)
        vertex = {tuple(ear['POSITION'][j]):i for i,j in enumerate(ids)}
        for j in np.setdiff1d(ear['indices'][np.unique(parents)],ids):
            duplicate[vertex[tuple(ear['POSITION'][j])]] = int(j)+1
        geo.attributes.new('VRoid Point','INT','POINT').data.foreach_set('value',raw)
        geo.attributes.new('VRoid Seam','INT','POINT').data.foreach_set('value',duplicate)
        geo.attributes.new('VRoid Triangle','INT','FACE').data.foreach_set('value',(parents+1).astype(np.int32))
        uv = geo.uv_layers.new(name='VRoid',do_init=False)
        set_points(uv.data,tex.reshape(-1,2),'uv')
        edge_ids = np.empty(len(geo.loops),dtype=np.int32)
        geo.loops.foreach_get('edge_index',edge_ids)
        front = tex[:,:,1].ravel()<.5
        seam = np.zeros(len(geo.edges),dtype=np.bool_)
        seam[np.intersect1d(edge_ids[front],edge_ids[~front])] = True
        geo.edges.foreach_set('use_seam',seam)
        colors = geo.color_attributes.new(name='Hajimi',type='FLOAT_COLOR',domain='POINT')
        set_points(colors.data,np.column_stack((rgb,np.ones(len(p)))),'color')
        material_for(source,{'id':name},obj,None)
        bind(obj,source,{'anchor':'head'},rig)
        controls = obj.vertex_groups.new(name='VRoid · 原生控制点')
        controls.add(list(range(len(ids))),1.,'REPLACE')
