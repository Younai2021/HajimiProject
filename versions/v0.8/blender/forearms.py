"""Fit the two anatomical islands in VRoid Body to the sleeve patterns.

The temporary construction grid supplies the armhole, painted tones, cuff
clearance and the motion profiles. Only its wrist anchors survive. All skin
from each shoulder to the wrist uses the donor's triangles and shared edges.
"""
import numpy as np

from figure import TAU, _bell, _components, _lookup, _mix, _refine, _relax, _rings, _wrap
from hands import smooth


ROWS, COLS = 53, 33
WRIST = (ROWS-1)*COLS


def _islands(base):
    body = base.primitive(1,0)
    p,t = body['POSITION'],body['indices']
    skin = base.gltf['skins'][next(node['skin'] for node in base.gltf['nodes'] if node.get('mesh')==1)]
    human = base.meta['humanoid']['humanBones']
    for parents in _components(t):
        tri = t[parents]
        if p[tri,1].min()<1.:
            continue
        sign = 1 if p[tri[0,0],0]>0 else -1
        side,part = ('left','Arm.L') if sign>0 else ('right','Arm.R')
        if sign<0:
            tri = tri[:,::-1]
        xyz,first,remap = np.unique(p[tri.ravel()],axis=0,return_index=True,return_inverse=True)
        indices = tri.ravel()[first]
        xyz = xyz.astype(float)
        xyz[:,0] *= sign
        slots = [skin['joints'].index(human[side+bone]['node'])
                 for bone in ('UpperArm','LowerArm','Hand')]
        weights = ((body['JOINTS_0'][indices,:,None]==slots)*body['WEIGHTS_0'][indices,:,None]).sum(1)
        yield part,xyz,remap.reshape(-1,3),indices,parents,body['TEXCOORD_0'][tri],weights


def _coordinates(points,faces,weights,length):
    # Profile the donor's arm about the shoulder, elbow and wrist. Keep
    # local deviations from elliptical sections as a separate coordinate.
    x,y,z = points.T
    profile = [
        (.08,1.212,-.026,.037,.043),(.129,1.214,-.025,.042,.045),
        (.177,1.211,-.026,.037,.036),(.227,1.211,-.026,.031,.033),
        (.291,1.211,-.026,.027,.030),(.34,1.215,-.027,.024,.028),
        (.377,1.215,-.032,.026,.026),(.414,1.215,-.036,.030,.030),
        (.478,1.215,-.033,.025,.030),(.537,1.215,-.031,.018,.025),
        (.604,1.215,-.030,.015,.023)]
    stations,*section = np.array(profile).T
    cy,cz,ry,rz = [np.interp(x,stations,a) for a in section]
    u,v = (y-cy)/ry,(z-cz)/rz
    a = np.arctan2(u,v)
    shoulder,wrist = sorted(_rings(faces),key=lambda r:x[r].mean())
    if len(shoulder)!=20 or len(wrist)!=13:
        raise ValueError('Unexpected VRoid arm boundaries')
    start = np.interp(a,a[shoulder],x[shoulder],period=TAU)
    elbow = 1.748
    path = np.where(x<.378,elbow*(x-start)/(.378-start),
                    elbow+(length-elbow)*(x-.378)/(.604-.378))
    q = np.column_stack((a,path,np.hypot(u,v)-1,weights))
    pin = np.zeros(len(points),int)
    # Same 20 measured controls as the torso opening, clockwise from
    # the highest point over the front of the deltoid to the underarm.
    rim = np.roll(shoulder,-np.argmax(y[shoulder]))
    if z[rim[1]]<z[rim[-1]]:
        rim = np.roll(rim[::-1],1)
    turns = np.interp(np.arange(len(rim)),[0,np.argmin(y[rim]),len(rim)],[0,16,32])
    pin[rim] = 1+(np.rint(turns).astype(int)-8)%32
    pin[wrist] = -1-np.rint(32*(.25-a[wrist]/TAU)).astype(int)%32
    q[rim,1],q[wrist,1] = 0,length
    fixed = pin!=0
    q[fixed,0] = _wrap(_pin_angle(pin[fixed]))
    _relax(q,points,faces,fixed,.034)
    return q,pin


def _pin_angle(pin):
    return np.where(pin<0,TAU*.25,0)-(abs(pin)-1)*TAU/32


def _refine_arm(q,pin,tri,parents,uv):
    # Refine by physical arc length. Cut boundary edges only at missing
    # pins so the armhole and wrist have exactly 32 matching vertices.
    for _ in range(4):
        links = np.stack((tri,np.roll(tri,-1,axis=1)),axis=2).reshape(-1,2)
        edges,inv = np.unique(np.sort(links,axis=1),axis=0,return_inverse=True)
        i,j = edges.T
        delta = q[j]-q[i]
        delta[:,0] = _wrap(delta[:,0])
        p = q[i]+.5*delta
        p[:,0] = _wrap(p[:,0])
        d = p[:,1]
        radius = np.interp(d,[0,.8,1.8,2.6,3.1],[.304,.228,.18,.151,.134])
        size = np.interp(d,[0,.525,.76,1.55,1.86,2.34,2.89,3.1],
                         [.041,.045,.082,.077,.069,.085,.052,.036])
        add = np.hypot(delta[:,0]*radius,delta[:,1])>size
        a,b = pin[i],pin[j]
        rim = a*b>0
        diff = (abs(b)-abs(a)+16)%32-16
        add[rim] = abs(diff[rim])>1
        if not add.any():
            break
        edge = add&rim
        ids = np.zeros(len(i),int)
        ids[edge] = np.sign(a[edge])*(1+(abs(a[edge])-1+diff[edge]//2)%32)
        p[edge,0] = _wrap(_pin_angle(ids[edge]))
        tri,parents,uv = _refine(tri,parents,uv,inv,add,len(q))
        q,pin = np.vstack((q,p[add])),np.r_[pin,ids[add]]
    if not np.array_equal(np.sort(pin[pin!=0]),np.r_[-32:0,1:33]):
        raise ValueError('Incomplete shoulder or wrist correspondence')
    return q,pin,tri,parents,uv


def _sample(q,pin,grid,path,touch=False):
    d = q[:,1]
    row = np.interp(d,path,np.arange(ROWS))
    # The palm's rest frame has a quarter turn relative to the T-pose.
    # Counter the guide's roll, keeping the donor's anatomical longitudinal lines.
    a = q[:,0]-.25*TAU*np.clip((row-44)/8,0,1)
    col = -a*32/TAU
    values = _lookup(grid,row,col,True)
    center = grid[:,:32,:3].mean(1)
    axis = np.column_stack([np.interp(d,path,h) for h in center.T])
    p,rgb,weights = values[:,:3],values[:,3:6],values[:,7:12]
    # Open the underarm fold into a continuous concave arc. The guide's
    # two sides meet under the sleeveless bodice. Wrapping the new skin
    # around that contact preserves its thickness as the upper arm rises.
    edge = _lookup(grid,np.zeros(len(d)),col,True)[:,:3]
    sleeve = _lookup(grid,np.full(len(d),30.),col,True)[:,:3]
    t = np.clip(d/path[30],0,1)
    inside = smooth(-np.sin(a),.155,.806)*(1-smooth(d,.54,.716))
    arc = edge+(sleeve-edge)*t[:,None]
    r = np.sin(np.pi*t)
    arc[:,1] += .047*r*(1+.38*np.cos(np.pi*t))
    arc[:,2] += .037*r*np.cos(a)
    p += inside[:,None]*(arc-p)
    # At rest, the raised upper arm settles against the chest. The
    # regular sleeve release also opens this fold for the waving pose.
    fold = inside*r*(1+.38*np.cos(np.pi*t))
    front = _bell(np.cos(a)-.615,.218)*_bell(t-.206,.176)
    values[:,13] -= (.051+.018*front)*fold
    _mix(rgb,'aa505c',.482*inside*_bell(t-.33,.268)*smooth(t,0,.138))
    free = smooth(d,.023,.246)*(1-smooth(d,2.781,path[-1]))
    relief = np.clip(q[:,2],-.22,.22)*free
    p += (p-axis)*(.308*relief)[:,None]
    _mix(rgb,'ffeede',.208*np.clip(relief*5,0,1))
    _mix(rgb,'d88683',.132*np.clip(-relief*5,0,1))
    # Retarget collar and forearm influence without dropping the rig's
    # intermediate elbow bone, raised sleeve correction or wrist roll.
    clavicle = np.clip(1-q[:,3:].sum(1),0,1)
    blend = .307*smooth(d,.018,.148)*(1-smooth(d,.28,.61))
    shift = blend*(clavicle-weights[:,4])
    weights[:,4] += shift
    weights[:,0] -= shift
    fore = np.clip(q[:,4]+q[:,5],0,1)
    middle = .814*4*fore*(1-fore)
    bend = np.column_stack(((1-middle)*(1-fore),middle,(1-middle)*fore))
    blend = .279*smooth(d,1.213,1.521)*(1-smooth(d,1.954,2.222))
    weights[:,:3] += blend[:,None]*(bend-weights[:,:3])
    np.clip(weights,0,1,out=weights)
    weights /= weights.sum(1)[:,None]
    if touch:
        # The arm at the cheek folds by about 142 degrees. Tuck the soft
        # inner elbow into the crook and follow the moving sleeve return.
        delta = values[:,15:18]
        tuck = .078*(1-smooth(p[:,0],.906,1.23))*smooth(-p[:,1],1.676,1.802)
        bias = np.maximum(tuck-delta[:,0],0)*smooth(d,.071,.426)*(1-smooth(d,.678,.807))
        delta[:,0] += bias
        delta[:,1] += .164*bias
        inner = np.array([-.778,-.346,.497])
        pad = np.clip((p+delta-[1.377,-2.89,-.21])@inner,0,.16)
        delta -= inner*(.472*pad*_bell(d-1.816,.23))[:,None]
    values[pin>0] = grid[0,pin[pin>0]-1]
    values[pin<0] = grid[-1,-pin[pin<0]-1]
    return values


def _pattern(source,part,ob):
    from model_data import attr_values
    count = ROWS*COLS
    pos = source.data(part['position'],3)[:count]
    ids = source.data(part['joints'],4)[:count]
    ws = source.data(part['weights'],4)[:count]
    weights = ((ids[:,:,None]==[0,1,2,3,15])*ws[:,:,None]).sum(1)
    rgb = attr_values(ob.data.color_attributes['Hajimi'].data,4,'color')[:count]
    if [k['name'] for k in part['morphs'][:2]]!=['收袖','指星']:
        raise ValueError('Unexpected arm correction keys')
    shapes = [source.data(k['vertices'],3)[:count] for k in part['morphs']]
    grid = np.column_stack((pos,rgb,weights,*shapes)).astype(float).reshape(ROWS,COLS,-1)
    if not np.allclose(grid[:,0,:3],grid[:,-1,:3],atol=1.e-6):
        raise ValueError('Changed arm guide')
    center = grid[:,:32,:3].mean(1)
    return grid,np.r_[0,np.cumsum(np.linalg.norm(np.diff(center,axis=0),axis=1))]


def _replace(ob,part,origin,tri,parents,uv,pin,values):
    import bmesh
    from model_data import C,matrix,transform
    mat = C@matrix(part['rest'])
    if mat.to_3x3().determinant()<0:
        tri,uv = tri[:,::-1],uv[:,::-1]
    xyz = transform(values[:,:3],mat)
    moves = {k['name']:transform(values[:,12+3*i:15+3*i],mat,True)
             for i,k in enumerate(part['morphs'])}
    groups = [ob.vertex_groups[part['bones'][i]].index for i in (0,1,2,3,15)]
    skin = ob.vertex_groups.new(name='VRoid · 上臂与前臂').index
    controls = ob.vertex_groups.new(name='VRoid · 原生控制点').index
    mesh = ob.data
    bm = bmesh.new()
    try:
        bm.from_mesh(mesh)
        bm.verts.ensure_lookup_table()
        wrist = list(bm.verts[WRIST:WRIST+COLS])
        bmesh.ops.delete(bm,geom=bm.verts[:WRIST],context='VERTS')
        bmesh.ops.weld_verts(bm,targetmap={wrist.pop():wrist[0]},average_vert_data=False)
        source_id = bm.verts.layers.int.new('VRoid Point')
        face_id = bm.faces.layers.int.new('VRoid Triangle')
        tex = bm.loops.layers.uv.new('VRoid')
        old = bm.verts.layers.int['Hajimi_ID']
        wrist = sorted((v for v in bm.verts if WRIST<=v[old]<WRIST+32),key=lambda v:v[old])
        if len(wrist)!=32:
            raise ValueError('Lost an arm-wrist anchor')
        colors = bm.verts.layers.float_color['Hajimi']
        keys = list(bm.verts.layers.shape.items())
        deform = bm.verts.layers.deform.active
        vertices = []
        for i,coord in enumerate(xyz):
            if pin[i]<0:
                v = wrist[-pin[i]-1]
            else:
                v = bm.verts.new(coord)
                v[old] = -1-i
                v[colors] = values[i,3:7]
                for joint,weight in zip(groups,values[i,7:12]):
                    if weight>1e-6:
                        v[deform][joint] = float(weight)
                for label,k in keys:
                    v[k] = coord+moves[label][i] if label in moves else coord
            v[deform][skin] = 1.
            if i<len(origin):
                v[source_id] = int(origin[i])+1
                v[deform][controls] = 1.
            vertices.append(v)
        for n,(i,j,k) in enumerate(tri):
            f = bm.faces.new((vertices[i],vertices[j],vertices[k]))
            f.smooth = True
            f[face_id] = int(parents[n])+1
            for loop,coord in zip(f.loops,uv[n]):
                loop[tex].uv = coord
        # Propagate the UV rim onto the existing hand bridge. Preserve the
        # atlas seam without splitting the entire wrist on web publication.
        for v in wrist:
            value = next(l[tex].uv.copy() for l in v.link_loops if l.face[face_id])
            for l in v.link_loops:
                if not l.face[face_id]:
                    l[tex].uv = value
        for edge in bm.edges:
            if edge.is_manifold and any(face[face_id] for face in edge.link_faces):
                l,r = edge.link_loops
                edge.seam = ((l[tex].uv-r.link_loop_next[tex].uv).length>1.e-6 or
                             (r[tex].uv-l.link_loop_next[tex].uv).length>1.e-6)
        bm.normal_update()
        bm.to_mesh(mesh)
        mesh.update()
    finally:
        bm.free()


def fit_arms(source,surfaces,base):
    found = set()
    for name,p,tri,origin,parents,uv,weights in _islands(base):
        part,ob = source.parts[name],surfaces[name]
        grid,path = _pattern(source,part,ob)
        q,pin = _coordinates(p,tri,weights,path[-1])
        q,pin,tri,parents,uv = _refine_arm(q,pin,tri,parents,uv)
        values = _sample(q,pin,grid,path,touch=name=='Arm.R')
        _replace(ob,part,origin,tri,parents,uv,pin,values)
        found.add(name)
        print('VRoid',name,len(origin),'points,',len(np.unique(parents)),
              'source triangles to',len(values),'points,',len(tri),'triangles.',flush=True)
    if found!={'Arm.L','Arm.R'}:
        raise ValueError('Missing VRoid arm island')
