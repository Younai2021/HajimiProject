"""Graft VRoid Studio's continuous palm, webbing and nail beds onto the arm rig.

All fitting is in palm coordinates. +X points to the small finger, -Y to
the fingertips and +Z to the dorsum. The right arm is reflected by the rig.
"""
import numpy as np


DIGITS = ('Index','Middle','Ring','Little','Thumb')


def smooth(x, lo=0., hi=1.):
    t = np.clip((x-lo)/(hi-lo),0.,1.)
    return t*t*(3.-2.*t)


def unit(x):
    return x / np.linalg.norm(x)


def outline(faces):
    edges, counts = np.unique(np.sort(np.vstack([faces[:,[0,1]],faces[:,[1,2]],faces[:,[2,0]]]),axis=1),
                              axis=0,return_counts=True)
    return edges[counts==1]


def subdivide(data, faces):
    """One Loop pass. Share every new edge midpoint across its incident faces.
    Interpolate skin weights with the same stencil as the geometry."""
    pairs = np.vstack([faces[:,[0,1]],faces[:,[1,2]],faces[:,[2,0]]])
    edges,ids,counts = np.unique(np.sort(pairs,axis=1),axis=0,return_inverse=True,return_counts=True)
    rim = edges[counts==1]
    a,b = edges.T
    even = np.zeros_like(data)
    np.add.at(even,a,data[b])
    np.add.at(even,b,data[a])
    n = np.bincount(edges.ravel())[:,None]
    beta = np.where(n==3,3/16,3/(8*n))
    even = data+beta*(even-n*data)
    even[rim] = data[rim]*.75
    np.add.at(even,rim[:,0],data[rim[:,1]]/8)
    np.add.at(even,rim[:,1],data[rim[:,0]]/8)
    odd = (data[a]+data[b])*3/8
    np.add.at(odd,ids,data[faces[:,[2,0,1]].T.ravel()]/8)
    odd[counts==1] = data[rim].mean(axis=1)
    i,j,k = faces.T
    u,v,w = ids.reshape(3,-1)+len(data)
    tris = np.hstack([(i,u,w),(j,v,u),(k,w,v),(u,v,w)]).T
    return np.vstack([even,odd]),tris


def read_hand(base,side):
    skin = base.gltf['skins'][next(n['skin'] for n in base.gltf['nodes'] if n.get('mesh')==1)]
    bones = base.meta['humanoid']['humanBones']
    def index(name):
        return skin['joints'].index(bones[side+name]['node'])
    slots = [index('LowerArm'),index('Hand')]
    for name in DIGITS:
        segments = ('Metacarpal','Proximal','Distal') if name=='Thumb' else ('Proximal','Intermediate','Distal')
        slots.extend(index(name+s) for s in segments)
    inv = base.accessor(skin['inverseBindMatrices']).reshape(-1,4,4)
    rest = np.linalg.inv(inv[slots].transpose(0,2,1))[:,:3,3]
    sign = 1 if side=='left' else -1
    axes = np.array([[0,-sign,0],[0,0,1],[-1,0,0]])*(.448/abs(rest[5,0]-rest[1,0]))
    # Body's third skin material island contains both hands and nails.
    raw = base.primitive(1,2)
    tri = raw['indices']
    tri = tri[(raw['POSITION'][tri,0]*sign>0).all(axis=1)]
    if sign<0:
        tri = tri[:,::-1]
    # The duplicated VRoid texture seams are coincident. Weld before any
    # deformation. The only boundary after welding must be the wrist.
    ids,tri = np.unique(tri,return_inverse=True)
    pos = (raw['POSITION'][ids]-rest[1])@axes
    _,keep,merge = np.unique(pos.round(5),axis=0,return_index=True,return_inverse=True)
    tri = merge[tri]
    weights = ((raw['JOINTS_0'][ids,:,None]==slots)*raw['WEIGHTS_0'][ids,:,None]).sum(1)
    attr = np.column_stack((pos,weights))[keep]
    edges = outline(tri)
    if len(edges)!=13 or np.min(attr[:,3:].sum(1))<.999:
        raise ValueError('Unexpected VRoid hand topology or bone mapping')
    # Nail plates are five small, closed shells on the fingertips.
    palm = np.zeros(len(keep),bool)
    palm[edges]=True
    while True:
        near = tri[palm[tri].any(axis=1)]
        if palm[near].all():
            break
        palm[near] = True
    data,tri = subdivide(np.column_stack((attr,~palm)),tri)
    roots = ((rest[2:]-rest[1])@axes).reshape(5,3,3)
    return data[:,:3],data[:,3:-1],data[:,-1]>.5,tri,roots


def fit(p,weights,bones,targets,nail):
    """Preserve the cross-sections of each digit. Fit the rays from the
    knuckle through the second joint, then spread the web by its weights."""
    x,y,z = p.T
    knuckles = weights[:,2:].reshape(-1,5,3)
    influence = knuckles.sum(axis=2)
    spread = smooth(-y,-.06,.38)
    rest = np.column_stack((x*.929-.035*spread,y*.691-.126,z*.965-.003))
    # Replace the short piece of the donor's forearm with the wrist taper.
    a = np.arctan2((x-.002)/.153,z/.095)
    cuff = np.column_stack((.143*np.sin(a),-.042+(y-.153)*.48,.114*np.cos(a)))
    rest += (cuff-rest)*smooth(y,-.062,.138)[:,None]
    q = rest*(1-influence.sum(axis=1))[:,None]
    for i,(root,pip,dip) in enumerate(bones):
        thumb = i==4
        axis = unit((dip-root)*[1,1,0])
        right = np.cross([0,0,1],axis)
        along = (p-root)@axis
        length = np.max(along[(knuckles[:,i,2]>.99)&~nail])
        t = np.clip(along/length,0,1)
        along += (.204 if thumb else .367)*(length-along)*smooth(t,.773,.951)
        base,joint = targets[[i,i+5]]
        tip = np.array([-.463,-.583,-.111]) if thumb else base+(joint-base)*[1.99,2.08,0]+[0,0,-.028]
        forward = unit((tip-base)*[1,1,0])
        lateral = np.cross([0,0,1],forward)
        s = ((p-root)@right)
        bend = np.sin(np.pi*t)
        center = base+(tip-base)*(along/length)[:,None]
        center[:,0] += (-.017 if thumb else .002)*bend
        center[:,2] += (.007 if thumb else .017)*bend
        thickness = z-(-.076 if thumb else .019+.01*t**4)
        if thumb:
            s -= .011*t
            thickness += .009*smooth(t,.694,.995)
        size = (1.085 if thumb else 1.117)+.13*smooth(t,.739,.918)
        center += (size*s)[:,None]*lateral
        center[:,2] += thickness*size
        if thumb:
            # Round off the freed tip under the newly shortened nail.
            cap = tip-.043*forward
            delta = center-cap
            radius = np.maximum(np.linalg.norm(delta,axis=1),.021)
            center += delta*((.043/radius-1)*.84*smooth(t,.874,.989))[:,None]
        q += center*influence[:,i,None]
    q[:,0] += .022*np.exp(-((q[:,1]+.157)/.082)**2)*smooth(-q[:,0],.095,.169)
    q[:,0] -= .023*np.exp(-((q[:,1]+.103)/.045)**2)*smooth(-q[:,0],.03,.132)
    q[:,0] -= .004*np.exp(-((q[:,1]+.069)/.06)**2)
    return q


def relax_webbing(p,weights,tri):
    """The donor fingers were nearly parallel. Relax only their shared
    valleys after opening the fan, keeping the fingertip controls fixed."""
    digits = weights[:,2:].reshape(-1,5,3).sum(2)
    second = np.partition(digits,-2,axis=1)[:,-2]
    blend = smooth(second,.008,.185)*smooth(-p[:,1],.332,.39)
    a,b = np.vstack((tri[:,[0,1]],tri[:,[1,2]],tri[:,[2,0]])).T
    count = np.bincount(a)[:,None]
    for _ in range(3):
        total = np.zeros_like(p)
        np.add.at(total,a,p[b])
        p += (total/count-p)*(.458*blend)[:,None]


def retarget(p, raw, targets):
    """Use all three donor phalanges. The two distal weights are combined
    for the player. Their final bend is painted into the pointing key."""
    weights = np.zeros((len(p),16))
    digits = raw[:,2:].reshape(-1,5,3)
    for i in range(5):
        root,hinge = targets[[i,i+5]]
        total = digits[:,i].sum(1)
        t = (p-hinge)@unit(hinge-root)
        distal = digits[:,i,1:].sum(1)
        # Recenter the joint roll on the new hinge. A broad transition on
        # the inside of the fold leaves room for the pad when curled.
        span = .155 if i==4 else .138
        bend = .185*distal+.815*total*smooth(t,-span,span)
        weights[:,5+i] = total-bend
        weights[:,10+i] = bend
    # Continue the forearm's oblique wrist blend across the new seam.
    axial = p@np.array([-.263,-.951,-.17])
    weights[:,2] = raw[:,0]*(1-smooth(axial,-.156,.136))
    weights[:,3] = 1-weights.sum(1)
    joints = np.argsort(-weights,axis=1)[:,:4]
    w = np.take_along_axis(weights,joints,axis=1)
    return joints,w/w.sum(1)[:,None]


def point(p, raw, targets, touch):
    q = np.zeros_like(p)
    if touch:
        return q
    influence = raw[:,2:].reshape(-1,5,3).sum(2)
    for i in (0,4):
        x,y,z = (p-targets[i]).T
        if i==4:
            t = -.97*x-1.47*y
            arch = np.column_stack((.034*np.sin((t-.29)*5.7),-.019-.034*np.cos((t-.283)*6.3),t*0-.052))
        else:
            t = -y/.564
            arch = np.array([-.019,.002,-.024])
        q += arch*(np.sin(np.pi*smooth(t,.012,.94))*influence[:,i])[:,None]
    for i,(spread,length,angle,rise,reach,depth) in enumerate((
            (.134,.615,1.152,-.042,-.021,-.018),
            (.201,.57,1.213,-.017,-.027,-.018),
            (.421,.479,1.174,.022,-.022,-.012)),1):
        s,c = np.sin(spread),np.cos(spread)
        x,y,z = (p-targets[i]).T
        y,z = -x*s+y*c,z+.015
        bend = angle*smooth(-y/length,.586,.812)
        lever = y+length*.702
        dy = lever*(np.cos(bend)-1)-z*np.sin(bend)
        dz = lever*np.sin(bend)+z*(np.cos(bend)-1)
        arch = np.sin(np.pi*smooth(-y/length,.08,.921))
        q += np.column_stack((-s*dy+rise*arch,c*dy+reach*arch,dz+depth*arch))*influence[:,i,None]
    return q


def normals(p,tri):
    normal = np.zeros_like(p)
    a,b,c = p[tri].transpose(1,0,2)
    for k in tri.T:
        np.add.at(normal,k,np.cross(b-a,c-a))
    return normal/np.linalg.norm(normal,axis=1)[:,None]


def seat_nails(p,tri,nails,influence,targets):
    """Trim the original closed plates and recess their undersides into the
    distal pads. Reproject along the nail normal, including the rolled thumb."""
    uv = np.zeros((len(p),2))
    n = normals(p,tri)
    for i in range(5):
        root,hinge = targets[[i,i+5]]
        forward = unit((hinge-root)*[1,1,0])
        up = np.array([0,0,1]) if i!=4 else np.cross(forward,[0,0,1])
        frame = np.array([np.cross(up,forward),forward,up])
        q = (p-root)@frame.T
        plate = nails & (influence[:,i]>.99)
        pad = ~nails & (influence[:,i]>.99)
        length = q[pad,1].max()
        uv[plate] = (q[plate,:2]-q[plate,:2].min(0))/np.ptp(q[plate,:2],axis=0)
        u,v = uv[plate].T
        dist = (.761+.163*v)*length
        ring = pad & (q[:,1]>.674*length)
        center = np.polyval(np.polyfit(q[ring,1],q[ring,0],1),dist)
        x = center+(.041 if i!=3 else .037)*(u-.5)
        # Barycentric coordinates in the top view of the distal phalanx.
        surface = q[tri[ring[tri].all(1)]]
        xy = surface.copy()
        xy[:,:,2] = 1.
        uvw = np.column_stack((x,dist,np.ones_like(x)))@np.linalg.inv(xy)
        heights = np.sum(uvw*surface[:,None,:,2],axis=2)
        h = np.max(np.where(uvw.min(2)>-1e-6,heights,-np.inf),axis=0)
        if not np.all(np.isfinite(h)):
            raise ValueError('Nail outside distal pad')
        h += .0037*(n[plate]@up)
        p[plate] = np.column_stack((x,dist,h))@frame+root
    return uv


def creases(p):
    # Arcs of the thenar pad and the distal palmar fold.
    x,y,z = p[:,:3].T
    t = np.clip((-y-.119)/.207,0,1)
    s = np.clip((x+.161)/.281,0,1)
    a = (x+.022+.192*t*t)/np.hypot(1,1.856*t)
    b = (y+.298+.109*(1-s)**1.473)/np.hypot(1,.571*(1-s)**.473)
    return ((a,np.sin(t*np.pi)),(b,np.sin(s*np.pi)))


def detail_palm(p,raw,nail,tri):
    """Refine the fold lines on the palm itself. Only split edges near a
    crease. All new points share the adjacent faces and skinning stencil."""
    relax_webbing(p,raw,tri)
    data = np.column_stack((p,raw,nail))
    for _ in range(4):
        edges,inverse = np.unique(np.sort(tri[:,[[0,1],[1,2],[2,0]]].reshape(-1,2),axis=1),
                                  axis=0,return_inverse=True)
        a,b = data[edges].transpose(1,0,2)
        mid = (a+b)/2
        step = np.linalg.norm(a[:,:3]-b[:,:3],axis=1)
        near = np.minimum.reduce([abs(d)+.032*(w<.002) for d,w in creases(mid)])
        split = (mid[:,2]<-.048)&(step>.00665)&(near<.0054+.481*step)
        finger = mid[:,5:-1].reshape(-1,5,3).sum(2)
        mixed = np.partition(finger,-2,axis=1)[:,-2]
        split |= (mixed>.053)&(mid[:,1]<-.358)&(step>.019)
        if not split.any():
            break
        ids = np.where(split,np.cumsum(split)+len(data)-1,-1)[inverse.reshape(-1,3)]
        data = np.vstack((data,mid[split]))
        count = (ids>=0).sum(1)
        keep = [tri[count==0]]
        for n in (1,2,3):
            cells = tri[count==n]
            e = ids[count==n]
            if n!=3:
                start = np.argmax(e>=0,axis=1) if n==1 else np.argmin(e,axis=1)+1
                order = (start[:,None]+np.arange(3))%3
                e = np.take_along_axis(e,order,axis=1)
                cells = np.take_along_axis(cells,order,axis=1)
            i,j,k = cells.T
            u,v,w = e.T
            if n==1:
                keep.append(np.hstack([(i,u,k),(u,j,k)]).T)
            elif n==2:
                keep.append(np.hstack([(i,u,v),(u,j,v),(i,v,k)]).T)
            else:
                keep.append(np.hstack([(i,u,w),(j,v,u),(k,w,v),(u,v,w)]).T)
        tri = np.vstack(keep)
    relax_webbing(data[:,:3],data[:,3:-1],tri)
    return data[:,:3],data[:,3:-1],data[:,-1]>.5,tri


def paint(p,tri,nails,uv,raw,targets):
    n = normals(p,tri)
    x,y,z = p.T
    rim = (1-abs(n[:,2]))**1.36
    front = np.clip(-n[:,2],0,1)
    back = np.clip(n[:,2],0,1)
    color = np.zeros_like(p)
    def mix(rgb,weight):
        pigment = ((np.array(rgb)/255+.055)/1.055)**2.4
        color[:] += (pigment-color)*np.expand_dims(np.clip(weight,0,1),-1)
    def soft(x,r):
        return np.exp(-(x/r)**2)
    rose,blush = [205,111,124],[237,156,146]
    milk,pearl = [255,247,226],[255,250,242]
    mix([255,228,213],1.)
    mix(blush,.065+.472*rim)
    mix(milk,.316*(1-rim))
    # A warm heel and thumb pad wrap around the cooler hollow of the palm.
    mix(rose,.226*soft(y+.062,.033)*(.42+front))
    mix(blush,.292*soft(x+.162,.081)*soft(y+.246,.125)*front)
    mix(blush,.215*soft(x-.113,.053)*soft(y+.248,.145)*front)
    mix(pearl,.412*soft(x+.094,.062)*soft(y+.202,.063)*front)
    for delta,pressure in creases(p):
        mix(blush,.18*soft(delta,.037)*front*pressure)
        mix(pearl,.338*soft(delta-.009,.008)*front*pressure)
        mix(rose,.552*soft(delta,.0041)*front*pressure)
    mix(pearl,.219*soft(x+.021,.131)*soft(y+.253,.127)*back)
    for root in targets[:4]:
        # The tendons run slightly obliquely on the back of the hand.
        d = y/root[1]
        path = x-root[0]*(.37+.63*d)
        mix(blush,.273*soft(path,.036)*soft(d-.928,.119)*back)
        mix(pearl,.394*soft(path+.012,.039)*soft(d-.767,.144)*back)
    for i,amount in enumerate(raw[:,2:].reshape(-1,5,3).sum(2).T):
        root,hinge = targets[[i,i+5]]
        d = (p-root)@unit(hinge-root)/np.linalg.norm(hinge-root)
        crease = soft(d-1,.093)+.63*soft(d-1.51,.074)
        mix(blush,amount*(.36*smooth(d,1.41,2.05)+.164*soft(d,.254)))
        mix(rose,amount*(.195*crease*front+.117*soft(d-.2,.126)*front+.185*rim))
        mix(pearl,amount*(.407*soft(d-.912,.174)*back+.147*soft(d-1.196,.152)*front))
    u,v = uv.T
    mix([251,197,183],nails)
    mix([187,100,111],nails*(.413*soft(v,.162)+.274*(2*u-1)**4))
    mix(milk,nails*.848*smooth(v,.696,.951))
    mix(pearl,nails*.978*soft(u-.343,.218)*soft(v-.586,.172))
    return color


def wrist_bridge(inner,hand,rim,offset):
    """Triangulate a strip between the 32 arm edges and 26 hand edges."""
    x,_,z = hand[rim].T
    angle = np.arctan2(x/.143,z/.114)
    order = np.argsort((angle+.095)%(2*np.pi))
    h = rim[order]+offset
    phase = (angle[order]+.095)%(2*np.pi)-.095
    a = np.linspace(0,2*np.pi,len(inner))
    b = np.r_[phase,phase[0]+2*np.pi]
    i=j=0
    triangles = []
    while i<len(a)-1 or j<len(h):
        u,v = inner[i],h[j%len(h)]
        if j==len(h) or (i<len(a)-1 and a[i]+a[i+1]<b[j]+b[j+1]):
            i+=1
            triangles.append((u,inner[i],v))
        else:
            j+=1
            triangles.append((u,h[j%len(h)],v))
    return np.array(triangles)


def fit_hands(source, base):
    from mathutils import Quaternion
    bones = {b['name']:np.array(b['rest']).reshape(4,4).T for b in source.info['bones']}
    chunks = []
    length = len(source.blob)
    def append(part,key,added):
        nonlocal length
        old = source.data(part[key],added.shape[1])
        combined = np.vstack([old,added]).astype(old.dtype)
        part[key] = dict(offset=length,count=combined.size,type=part[key]['type'])
        chunks.append(combined.tobytes())
        length += combined.nbytes
    for side,id in [('left','Arm.L'),('right','Arm.R')]:
        part = source.parts[id]
        inv = np.linalg.inv(np.array(part['rest']).reshape(4,4).T)
        pivots = np.array([(inv@bones[key])[:3,3] for key in part['bones']])
        wrist = pivots[3]
        x,y,z,w = part['grip']['palm']
        palm = np.array(Quaternion((w,x,y,z)).to_matrix())
        local = (source.data(part['position'],3)-wrist)@palm
        ring = np.flatnonzero((abs(local[:,1])<1e-5)&(np.linalg.norm(local,axis=1)<.2))
        if len(ring)!=33:
            raise ValueError('Arm wrist ring missing')
        targets = (pivots[5:15]-wrist)@palm
        raw,W,nail,tri,bones_vrm = read_hand(base,side)
        p = fit(raw,W,bones_vrm,targets,nail)
        p,W,nail,tri = detail_palm(p,W,nail,tri)
        digit = W[:,2:].reshape(-1,5,3).sum(2).argmax(1)
        group = np.where(nail,digit+1,0)
        order = group.argsort(kind='stable')
        p,W,nail,tri = p[order],W[order],nail[order],order.argsort()[tri]
        start = len(local)
        for label,count in zip(('掌指','食指甲','中指甲','无名指甲','小指甲','拇指甲'),np.bincount(group)):
            part.setdefault('sections',[]).append((start,start+int(count),label))
            start += int(count)
        uv = seat_nails(p,tri,nail,W[:,2:].reshape(-1,5,3).sum(2),targets)
        joints,weights = retarget(p,W,targets)
        delta = point(p,W,targets,side=='right')
        colors = paint(p,tri,nail,uv,W,targets)
        bridge = wrist_bridge(ring[::-1],p,np.unique(outline(tri)),len(local))
        append(part,'position',p@palm.T+wrist)
        append(part,'faces',np.vstack([tri+len(local),bridge[:,::-1]]))
        append(part,'joints',joints)
        append(part,'weights',weights)
        append(part,'color',colors)
        # Continue the volume correction designed on the forearm across
        # the seam. The pressure key on the cuff has no influence here.
        direction = unit(wrist-pivots[2])
        radial = p@palm.T
        radial -= (radial@direction)[:,None]*direction
        arm = (weights*(joints==2)).sum(1)
        roll = radial*(1.6*arm*(1-arm)*(1-smooth(-p[:,1],0,.109)))[:,None]
        offsets = {'指星':delta@palm.T,'舒腕':roll}
        for key in part['morphs']:
            append(key,'vertices',offsets.get(key['name'],np.zeros_like(p)))
    source.blob += b''.join(chunks)
