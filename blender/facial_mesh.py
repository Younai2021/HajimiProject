"""Fit the unmerged VRoid face sheet in millimetres, with its own eye sockets.

Construction works on the native triangle graph. All feature borders are
ordered by the original winding, never by a nearest-point search on skin.
Coordinates of the fitted cage are in drawing pixels (right, up, forward)
until the final conversion to head space.
"""
import numpy as np
from math import pi


def boundaries(triangles):
    edges = triangles[:,[0,1,1,2,2,0]].reshape(-1,2)
    _,at,n = np.unique(np.sort(edges,axis=1),axis=0,return_index=True,return_counts=True)
    if n.max()>2:
        raise ValueError('Non-manifold VRoid surface')
    pair = dict(edges[at[n==1]])
    if len(pair)!=(n==1).sum():
        raise ValueError('Branching border on face')
    result = []
    while pair:
        i = next(iter(pair))
        ring = []
        while i in pair:
            ring.append(i)
            i = pair.pop(i)
        if i!=ring[0]:
            raise ValueError('Open face border')
        result.append(np.asarray(ring))
    return sorted(result,key=len)


def transition(t):
    t = np.clip(t,0.,1.)
    return t*t*(3.-2.*t)


def curve(u,rows):
    """Monotone cubic spline through anatomical sections."""
    x,y = np.asarray(rows,float).T
    dx,dy = np.diff(x),np.diff(y)
    slope = dy/dx
    m = np.zeros_like(x)
    good = np.where(slope[1:]*slope[:-1]>0)[0]+1
    a,b = slope[good-1],slope[good]
    m[good] = 2*a*b/(a+b)
    m[0],m[-1] = slope[0],slope[-1]
    i = np.clip(np.searchsorted(x,u)-1,0,len(dx)-1)
    t = np.clip((u-x[i])/dx[i],0,1)
    return y[i]+(dy[i]*t*(3-2*t)+dx[i]*(1-t)*(m[i]*(1-t)-m[i+1]*t))*t


def landmarks(p):
    """Chin, oral slit, tip of nose, palpebral centre, brow and hairline."""
    x,y,z = p.T
    vertical = curve(y,[(1308.39,843.8),(1320.,814.),(1330.,788.),
                        (1343.4,756.),(1363.,711.),(1379.48,676.),
                        (1408.8,619.5),(1424.9,585.5),(1450.,526.),
                        (1476.52,466.),(1510.,394.),(1550.,303.),(1586.44,224.)])
    radius = curve(y,[(1308.,1.99),(1316.,1.91),(1326.,1.89),(1336.,1.98),
                      (1350.,2.01),(1360.,2.095),(1380.,2.235),(1410.,2.365),
                      (1430.,2.37),(1468.,2.42),(1510.,2.37),(1548.,2.245),(1587.,2.17)])
    # Lower the crest under the hair part. The VRoid scalp cuts diagonally
    # through the vertex, so the projection centre varies with height.
    height = 568.-vertical
    depth = z*2.62+4.-33.*transition((y-1530.)/57.)
    return np.column_stack((x*radius,height,depth))


def orbital_ring(angle):
    # The live upper and lower lid return to these very same points.
    c,s = np.cos(angle),np.sin(angle)
    return 113.5+74*c, 618.-65.5*s*(1.+.33*c*c)


def optical_depth(x,y):
    """Rest surface under the eye. No view angle enters the projection."""
    dx,dy = x-110.2,y-620.1
    return 143.15-.436*dx-.00116*dx**2-.00082*dy**2-.037*dy


def planes(x,y):
    """Connected sections through the nasal bridge and soft cheek.

    The centreline follows the profile illustration. The broad section
    turns down to the native temple, separately from the finer nasal ridge.
    This separation avoids creating a shelf under the far eye in 3/4 view.
    """
    crest = curve(y,[(404,250),(457,259),(506,258),(540,253),(570,245),
                     (598,236),(618,231.5),(632,233),(643,238),(656,250.),
                     (666,263.8),(675,272.),(681,272.4),(695,265.8),(708,257),
                     (716,251),(724,247.7),(734,247.6),(741,245.),
                     (747,242.),(753,236.7),(757,231.),(762,228.),
                     (775,226.4),(783,221.),(795,212.2),(811,205.6),
                     (825,200.),(835,195.),(841,186.),(844,177.)])
    width = curve(y,[(400,251),(456,266),(510,263),(570,253),(620,237),
                     (657,218),(680,203),(695,193),(711,181.7),(730,166.7),
                     (750,150.),(760,140.5),(770,129.8),(780,115.),
                     (790,99.),(800,84.),(810,70.),(820,55.),(831,37.),(844,9.)])
    # Depth of the zygomatic plane and the hinge of the jaw.
    side = curve(y,[(410,4.),(520,-18.),(620,-12.),(680,1.),(716,22.),
                    (760,50.),(780,68.),(800,100.),(820,125.),(844,171.)])
    front = curve(y,[(400,250.),(460,251.),(500,235.),(546,202.),(577,185.),
                     (603,172.),(621,168.5),(653,171.),(675,179.),(694,188.),
                     (716,195.),(743,198.),(771,201.),(792,200.),(814,199.),
                     (829,197.),(842,182.),(844,177.)])
    radius = curve(y,[(455,93.),(510,61.),(549,44.),(577,41.),(617,41.),(665,39.),(683,48.),
                      (720,57.),(753,68.),(780,67.),(812,45.),(842,20.)])
    t = np.minimum(.998,x/width)
    fullness = 7.2*np.exp(-((x-115.)/48.)**2-((y-722.)/37.)**2)
    # Carry cheek volume into the diagonal plane of the chin. A vanishing
    # slope at both ends preserves the midline and the mandibular hinge.
    cheek = transition((y-699.)/66.)*transition((834.-y)/55.)
    corner = transition((x-54.)/46.)
    chin = transition((y-768.)/31.)
    power = 2.+.745*cheek*(corner+chin*(1.-corner))
    return side+(front-side)*np.sqrt(1.-t**power)+(crest-front)*np.exp(-(x/radius)**2)+fullness


def cheek_depth(x,y):
    """Upper lip roll and corner dimples. x and y are in head space."""
    z = planes(abs(x)*320,568.-y*320)/320
    dimple = np.exp(-(((np.abs(x)-.131)/.034)**2+((y+.564)/.041)**2))
    return z-.004*dimple


def orbital_field(x,y):
    """The lids ease into the same continuous surface as the outer socket."""
    cx = (x-113.5)/74.
    cy = (y-618.)/(65.5*(1.+.33*np.minimum(1.,cx**2)))
    circle = np.sqrt(cx*cx+cy*cy)
    iris = optical_depth(x,y)
    dome = 4.8*np.maximum(0.,1.-((x-113)/72)**2-((y-620)/61)**2)
    # Leave room for a bulging corneal highlight halfway through closure.
    # Fade to the original edge before joining the face's orbital loop.
    plane = iris+7.68+dome+1.26*(1.-transition((circle-.76)/.24))
    weight = transition((circle-.71)/.70)
    return plane+(planes(x,y)-plane)*weight


def contours(v):
    x,h,z = v.T
    a,y = abs(x),568.-h
    # Preserve the original lower jaw, turn of the temples and forehead.
    # Transition before the side, where (x,y) has two depth solutions.
    hinge = curve(y,[(400,6.),(614,-9.),(680,8.),(719,29.),(755,52.),
                     (780,66.),(800,99.),(818,128.),(832,154.),(843,175.)])
    fit = transition((z-hinge-12.)/74.)*transition((y-420)/78.)*transition((843-y)/36.)
    front = z+fit*(orbital_field(a,y)-z)
    return np.column_stack((x,h,front))


def mandible(points):
    """One continuous chin and mandibular border, in head space.

    Match the arc from each cheek to the mental prominence. Let the plane
    underneath rise back toward the neck before the ramus turns up, avoiding
    a flat shelf on the three-quarter silhouette. Heights and depths refer
    to the same local coordinates as the fitted VRoid cage.
    """
    x,h,z = points.T
    y = 568.-h
    a = np.abs(x)
    extent = transition((y-688.)/62.)*transition((z+144.)/124.)
    arc = curve(a,[(0,.3),(10,.86),(24,-.42),(36,-.52),(50,1.61),
                   (67,5.17),(85,8.19),(102,8.82),(118,6.84),(138,2.85),
                   (152,.33),(175,-.42),(199,0.)])
    underside = curve(z,[(-123.,0.),(-56.,21.),(-11.,28.),(21.,28.),
                          (55.,20.),(83.,12.1),(108.,7.81),(138.,3.37),
                          (169.,.69),(184.,0.),(209.,0.)])
    tuck = underside*np.exp(-(a/85.)**2)*(1.-transition((a-100.)/64.))
    lift = transition((y-661.)/99.)
    drift = 3.65*transition((y-768.)/55.)*transition((z-112.)/73.)*np.exp(-(a/65.)**2)
    height = h+extent*(tuck*lift-arc)
    # A rounded cap joins the left and right halves with a horizontal
    # tangent at the centre. Keep the lower lip and mouth loops untouched.
    centre = 177.-.79*(np.hypot(x,9.)-9.)
    gap = z-centre
    cap = 843.38-(np.hypot(.552*x,5.2)-5.2)
    cap -= (.163+.211*transition((gap+4.)/16.))*(np.hypot(gap,6.)-6.)
    soft = transition((y-795.)/36.)*(1.-transition((abs(gap)-7.)/22.))
    soft *= 1.-transition((a-9.)/28.)
    height += soft*(568.-cap-height)

    # Round the underside across the width of the jaw. At a given depth
    # the neck meets the chin lower at the centre than behind the cheeks.
    # Start the roll behind the visible border so the lower eyelids and
    # the mouth retain their independently fitted attachment loops.
    border = 179.-.69*(np.hypot(x,12.)-12.)
    rise = curve(a,[(0,5.6),(12,6.),(30,6.9),(45,10.4),(66,21.3),
                    (88,34.3),(112,45.),(134,51.),(151,47.),(180,18.),(212,0.)])
    roll = transition((border-z-16.)/100.)*transition((z+219.)/164.)
    cradle = 8.1*np.exp(-((a-68.)/38.)**2-((z-45.)/42.)**2)
    height += (rise*roll-cradle)*transition((y-611.)/122.)
    # Continue up to the occipital bone. The rear hemisphere must turn
    # above the neck instead of forming a second ridge below the ears.
    nape = transition((8.-z)/197.)*transition((241.-a)/50.)
    height += .266*nape*(16.-height+np.hypot(16.-height,13.))
    return np.column_stack((x,height,z+drift))


def round_chin(skin):
    """Widen the tangent arc at the tip, fading out before the lips and neck."""
    x,h,z = skin.T*320.
    return ((4.7*np.exp(-(x/21.)**2)-4.62*np.exp(-(x/61.)**2))
            *transition((-h-214.)/32.)
            *transition((z-48.)/82.)/320.)


def jaw_fairing(skin):
    """Smooth the lower cheek into a short round chin in head-front.jpg units."""
    x,h,z = skin.T*320.
    a = np.abs(x)
    # Mean lower envelope of the fitted cage, sampled every five guide
    # pixels. Correct the roll at 30-60 and the corner below each sidelock
    # without flattening the volume behind the silhouette.
    border = [841.96,841.69,841.06,840.18,839.,837.50,835.68,833.31,830.44,
              827.62,824.83,822.12,819.51,816.96,814.34,811.70,809.08,
              806.27,803.38,800.52,797.72,794.80,791.37,787.78,784.19,
              780.38,776.16,771.47,765.07,756.57,748.54,742.20,735.90]
    u = np.arange(len(border))*5.
    # Zero slope at the midline. The curvature increases again towards
    # the cheek, so no straight segment meets a circular cap at a corner.
    target = (844.30-.505*24.*np.log(np.cosh(u/24.))-.00018*u**2
              -1.18e-8*u**4-6.9e-17*u**8)
    shift = np.asarray(border)-target
    # Blend back into the hidden cheek behind the sidelock.
    shift[-4:] = [-.53, -1.55, -.93, 0.]
    offset = curve(a, [(-5.,shift[1]), *zip(u,shift)])
    depth = 148.-.61*(np.hypot(a,10.)-10.)+19.*transition((a-102.)/32.)
    width = transition((56.-np.abs(z-depth))/40.)
    width *= 1.-.64*transition((z-depth+2.)/23.)
    bottom = curve(a, list(zip(u,border)))
    offset *= width
    # Round the underside seen from below. Fade before the front rim
    # and the neck, keeping both the lip rig and the frontal arc fixed.
    support = transition((z-78.)/27.)*transition((143.-z)/23.)
    support *= transition((depth-z-2.)/15.)
    underside = curve(a, [(-5.,1.26),(0.,1.5),(5.,1.26),(10.,.55),
                           (16.,0.),(25.,-.12),(35.,.35),(40.,.14),
                           (46.,-.18),(56.,0.)])
    rim = (offset-support*underside)*transition((568.-h-bottom+40.)/34.)
    # Carry part of the added height through the underside to avoid
    # steepening the slope between the tip and the base of the jaw.
    base = transition((z-24.)/32.)*transition((97.-z)/30.)
    base *= transition((76.-a)/55.)*transition((-h-188.)/30.)
    return (rim-1.40*base)/320.


def chin_lift(skin):
    """Vertical rest-pose correction in head units, shared by all expressions."""
    x,h,z = skin.T*320.
    a = np.abs(x)
    # Soften the point without flattening the short arc under the mouth.
    # Ease the two straight shoulders into the cheek at drawing scale.
    tip = 2.22*np.exp(-(x/16.)**2)
    jaw = curve(a, [(0.,0.), (24.,0.), (40.,-.2), (64.,1.06),
                    (92.,1.56), (110.,1.55), (125.,1.08), (150.,0.)])
    # Fade in from below the lip and roll off under the jaw before the neck.
    side = transition((146.-z)/31.)
    lower = transition((-h-246.+57.*side)/(23.+11.*side))
    front = transition((z-12.)/67.)
    lift = (tip+jaw)*lower*front/320.
    fitted = skin.copy()
    fitted[:,1] += lift
    rounded = round_chin(fitted)
    fitted[:,1] += rounded
    return lift+rounded+jaw_fairing(fitted)


def fit_boundaries(q,tri,outline,openings,oral):
    """Spread the lid and lip margins into the surrounding loops.

    A positive weighted neighbour stencil prevents a centre crease when
    adapting the asymmetric density of the VRoid cage to both drawings.
    """
    target = q.copy()
    x,h,z = q.T
    locked = np.zeros(len(q),bool)
    locked[outline] = True
    def align(ring,xy):
        # Find the cyclic match that minimises tangential strain.
        offset = np.argmin([np.sum((np.roll(q[ring,:2],i,axis=0)-xy)**2)
                            for i in range(len(ring))])
        ring = np.roll(ring,offset)
        target[ring,:2] = xy
        locked[ring] = True
        return ring
    rings = []
    for sign,ring in zip((1,-1),openings):
        a = np.arange(len(ring))*(2*pi/len(ring))
        u,v = orbital_ring(a)
        rings.append(align(ring[::(-sign)],np.column_stack((u*sign,568.-v))))
    a = np.arange(len(oral))*(2*pi/len(oral))
    loops = align(oral[::-1],np.column_stack((86.*np.cos(a),-188+46.*np.sin(a))))
    area = np.minimum(((abs(x)-113.)/92.)**2+((h+50.)/85.)**2,
                      (x/107.)**2+((h+188.)/58.)**2)
    mask = transition((2.02-area)/.88)*transition((z-18.)/65.)
    influence = .998*mask
    influence[locked] = 0.
    edges = tri[:,[0,1,1,2,2,0]].reshape(-1,2)
    i,j = np.unique(np.vstack((edges,edges[:,::-1])),axis=0).T
    # Use the original anatomical edge spacing as a control on smoothing.
    w = np.linalg.norm(q[i]-q[j],axis=1)**(-.63)
    w /= np.bincount(i,w,minlength=len(q))[i]
    # A convex boundary sits inside a concave domain. Keep one complete
    # ring outside the skin opening during relaxation.
    limit = np.zeros(len(q))
    limit[np.r_[*rings]] = 1.12
    for layer in range(1,5):
        past = limit>0
        limit[np.unique(i[past[j]&~past[i]])] = 1.03+.056*layer
    at = np.where((limit>0)&~locked)[0]
    field = target.copy()
    strength = influence[:,None]
    for _ in range(240):
        mean = np.column_stack([np.bincount(i,w*col[j],minlength=len(q)) for col in field.T])
        field = target+(mean-target)*strength
        u = abs(field[at,0])-113.5
        v = field[at,1]+50.
        r = np.hypot(u/74,v/(65.5*(1+.33*np.minimum(1.,(u/74)**2))))
        s = np.maximum(0.,limit[at]/r-1.)
        field[at,0] += np.sign(field[at,0])*u*s
        field[at,1] += v*s
    return field,rings,loops


def quad_pairs(p,f):
    """Recover the quad strips underlying the material's indexed triangles."""
    edges = {}
    options = []
    for k,(i,j,l) in enumerate(f.tolist()):
        for a,b,c in ((i,j,l),(j,l,i),(l,i,j)):
            if (b,a) in edges:
                m,d = edges[b,a]
                options.append((k,m,a,d,b,c))
            else:
                edges[a,b] = (k,c)
    pairs = np.asarray(options)
    vertices = pairs[:,2:]
    pts = p[vertices]
    delta = np.roll(pts,-1,axis=1)-pts
    lengths = np.linalg.norm(delta,axis=2)
    direction = delta/np.maximum(1.e-8,lengths[:,:,None])
    normals = np.cross(direction,np.roll(direction,-1,axis=1))
    flat = (normals*normals.mean(axis=1,keepdims=True)).sum(axis=2).min(axis=1)
    aspect = lengths.min(axis=1)/np.maximum(1.e-8,lengths.max(axis=1))
    score = flat+.115*aspect
    used = set()
    patches = []
    for j in np.argsort(-score):
        if flat[j]<.22:
            continue
        k,m = pairs[j,:2]
        if k in used or m in used:
            continue
        patches.append(vertices[j].tolist())
        used.update((k,m))
    return patches+[list(t) for k,t in enumerate(f.tolist()) if k not in used]


def back(p,faces,ring):
    """Repurpose the original cheek-to-neck border as a scalp attachment."""
    start = p[ring]
    count = len(ring)
    center = np.array((0.,54.,-271.))
    pointsets = [p]
    last = ring
    angle = np.arange(count)*(2*pi/count)-pi/4
    regular = np.column_stack((260*np.cos(angle),264*np.sin(angle),np.zeros(count)))
    delta = start-center
    for _ in range(3):
        delta = (2*delta+np.roll(delta,-1,axis=0)+np.roll(delta,1,axis=0))*.25
    steps = 9
    for k in range(1,steps+1):
        u = k/steps
        t = u*1.281
        blend = transition(u)
        row = center+(delta+(regular-delta)*blend)*[np.cos(t),np.cos(t),0.]
        row[:,2] += (delta[:,2]*(1.-blend)+260*blend)*(1.-np.sin(t))
        row[:,1] += transition((-start[:,1]-71.)/137.)*78.*np.sin(t)*np.cos(t)*(1.-blend)
        ids = len(p)+(k-1)*count+np.arange(count)
        faces.extend(np.column_stack((np.roll(last,-1),last,ids,np.roll(ids,-1))).tolist())
        last = ids
        pointsets.append(row)
    # Fill the final latitude with a square quad grid, avoiding a high-
    # valence pole under the hair. The outermost arc stays circular.
    n = count//4
    disk = np.empty((n+1,n+1),dtype=int)
    arcs = last.reshape(4,n)
    disk[0,:n],disk[:n,n],disk[n,:0:-1],disk[:0:-1,0] = arcs
    disk[1:n,1:n] = len(p)+steps*count+np.arange((n-1)**2).reshape(n-1,n-1)
    faces.extend(np.stack((disk[:-1,:-1],disk[1:,:-1],disk[1:,1:],disk[:-1,1:]),axis=2).reshape(-1,4).tolist())
    u,v = np.meshgrid(*(2*np.arange(1,n)/n-1,)*2)
    u,v = u.ravel(),v.ravel()
    dy = np.sin(u*pi/4)+u*(np.cos(v*pi/4)-np.cos(pi/4))
    dx = -np.sin(v*pi/4)-v*(np.cos(u*pi/4)-np.cos(pi/4))
    scale = np.cos(1.281)
    depth = 260.*(1-np.sqrt(1.-scale*scale*(dx*dx+dy*dy)))
    pointsets.append(center+np.column_stack((260*scale*dx,264*scale*dy,depth)))
    return np.vstack(pointsets)


def subdivide(vertices,polygons,borders):
    """One Catmull-Clark pass. Retain the ID of every existing point."""
    n = len(vertices)
    number = np.array([len(f) for f in polygons],int)
    polygon_id = np.repeat(np.arange(len(number)),number)
    a = np.concatenate(polygons)
    ends = np.cumsum(number)-1
    b = np.roll(a,-1)
    b[ends] = a[ends+1-number]
    edge,idx,freq = np.unique(np.sort(np.stack((a,b),axis=1),axis=1),
                              axis=0,return_inverse=True,return_counts=True)
    idx = idx.ravel()
    def accumulate(v,ids,k):
        return np.stack([np.bincount(ids,d,minlength=k) for d in v.T],axis=1)
    centers = accumulate(vertices[a],polygon_id,len(number))/number[:,None]
    mid = vertices[edge].mean(axis=1)
    seams = freq==1
    smooth = .25*(2.*mid+accumulate(centers[polygon_id],idx,len(edge)))
    smooth[seams] = mid[seams]
    val = np.bincount(a,minlength=n)[:,None]
    fan = accumulate(centers[polygon_id]+vertices[b],a,n)/val
    result = vertices+(fan-2*vertices)/val
    table = {(i,j):n+k for k,(i,j) in enumerate(edge) if seams[k]}
    rings = []
    for border in borders:
        nxt = np.roll(border,-1)
        ids = [table[min(i,j),max(i,j)] for i,j in zip(border,nxt)]
        result[border] = .75*vertices[border]+.125*(vertices[nxt]+vertices[np.roll(border,1)])
        rings.append(np.stack((border,ids),axis=1).ravel())
    prev = np.roll(idx,1)
    prev[ends+1-number] = idx[ends]
    faces = np.column_stack((a,idx+n,polygon_id+n+len(edge),prev+n))
    return np.vstack((result,smooth,centers)),faces,rings


def retarget(base):
    skin = base.primitive(0,3)
    points = skin['POSITION'].astype(float)*1000
    tri = skin['indices'].astype(int)
    # Replace only the inner loops where the stock lip profile curls in,
    # and two very narrow lash-support loops where pigment used to sit.
    for i in range(8):
        eye_a,eye_b,oral,outline = boundaries(tri)
        cut = np.concatenate([eye_a,eye_b,oral]) if i<2 else oral
        tri = tri[~np.isin(tri,cut).any(axis=1)]
    ids,f = np.unique(tri,return_inverse=True)
    f = f.reshape(-1,3)
    p = points[ids]
    left,right,mouth,outline = boundaries(f)
    if p[left,0].mean()<0:
        left,right = right,left
    if list(map(len,(left,right,mouth,outline)))!=[24,24,36,88]:
        raise ValueError('Unexpected VRoid face loops. Preserve all geometry during export.')
    v,eyes,mouth = fit_boundaries(landmarks(p),f,outline,(left,right),mouth)
    patches = quad_pairs(v,f)
    v = back(v,patches,outline)
    borders = [*eyes,mouth]
    for _ in range(2):
        v,patches,borders = subdivide(v,patches,borders)
    # Impose the exact shared rim after smoothing to eliminate subpixel
    # cracks in neighbouring meshes. These points stay pinned during gaze.
    a = np.arange(len(borders[0]))*(2*pi/len(borders[0]))
    x,y = orbital_ring(a)
    result = mandible(contours(v))
    for sign,ring in zip((1,-1),borders[:2]):
        result[ring] = np.column_stack((sign*x,568.-y,orbital_field(x,y)))
    return result/320.,patches,borders,ids
