"""Fit the VRoid Body to Hajimi's clothing, preserving its anatomical edge flow.

Only the authoring pass needs the VRM. Every resulting face carries the index
of its VRM triangle, and original control points remain selectable in Blender.
All fitting uses Y-up model units. The existing garment and shoulder-opening
measurements are taken from the construction patterns, before seam welding.
"""
from collections import defaultdict
from math import pi
import numpy as np
from vroid import Base

TAU = 2*pi
TARGETS = ('Bodice','Leg.R','Leg.L')
TOP, BOTTOM = -1.216,-1.748
MIDDLE, HALF = (TOP+BOTTOM)/2,(TOP-BOTTOM)/2


def _opening(pattern):
    # Recover the original armhole angle from the midpoint and rim of a
    # section, x(A) / (2*x(A/2)) = cos(A/2). This accounts for the sharp
    # change of slope where the shoulder meets the short neck.
    rows = pattern[:91*57].reshape(91,57,-1)[24:41,:,0]
    opening = pi/2-2*np.arccos(rows[:,-1]/(2*rows[:,42]))
    opening[[0,-1]] = 0.
    return opening


def _wrap(a):
    return (a+pi)%TAU-pi


def _ramp(x,lo,hi):
    t = np.clip((x-lo)/(hi-lo),0,1)
    return t*t*(3-2*t)


def _components(triangles):
    adjacent = defaultdict(list)
    for i,tri in enumerate(triangles):
        for v in tri:
            adjacent[v].append(i)
    used = set()
    for i in range(len(triangles)):
        if i in used:
            continue
        queue = [i]
        used.add(i)
        for k in queue:
            for v in triangles[k]:
                for j in adjacent[v]:
                    if j not in used:
                        queue.append(j)
                        used.add(j)
        yield np.array(sorted(queue))


def _rings(faces):
    edges = np.stack((faces,np.roll(faces,-1,axis=1)),axis=2).reshape(-1,2)
    edge,n = np.unique(np.sort(edges,axis=1),axis=0,return_counts=True)
    adjacent = defaultdict(list)
    for a,b in edge[n==1]:
        adjacent[a].append(b)
        adjacent[b].append(a)
    if np.max(n)>2 or any(len(n)!=2 for n in adjacent.values()):
        raise ValueError('VRoid skin patch should have simple boundary loops')
    todo = set(adjacent)
    while todo:
        ring = [min(todo)]
        todo.remove(ring[0])
        for v in ring:
            nxt = next((j for j in adjacent[v] if j in todo),None)
            if nxt is not None:
                ring.append(nxt)
                todo.remove(nxt)
        yield np.array(ring)


def _patches(base):
    # VRoid cuts at the shoulder and upper thigh. Select the intact UV islands
    # before sharing points along the spine and inner leg. Keep UVs per corner.
    body = base.primitive(1,0)
    p,t = body['POSITION'].astype(float),body['indices'].astype(int)
    for faces in _components(t):
        tri = t[faces]
        xyz = p[tri]
        if xyz[:,:,1].min()>1.:
            continue
        torso = xyz[:,:,1].max()>1.
        lo,hi = (.884,1.293) if torso else (.245,.85)
        valid = ((xyz[:,:,1]>=lo)&(xyz[:,:,1]<=hi)).all(axis=1)
        faces = faces[valid]
        tri = t[faces]
        name = 'Bodice' if torso else 'Leg.L' if p[tri[0,0],0]>0 else 'Leg.R'
        side = -1 if name=='Leg.R' else 1
        if side<0:
            tri = tri[:,::-1]
        xyz,index,inverse = np.unique(p[tri.ravel()],axis=0,return_index=True,return_inverse=True)
        xyz[:,0] *= side
        yield name,xyz,inverse.reshape(-1,3),tri.ravel()[index],faces,body['TEXCOORD_0'][tri]


def _native(xyz,torso):
    x,y,z = xyz.T
    # Source height, fitted height, lateral and sagittal axes of each section.
    # Register the waist and patella as separate anatomical landmarks.
    rows = [
        (.889,-3.815,0.,.001,.125,.087),(.944,-3.38,0.,.021,.11,.085),
        (.984,-3.047,0.,.034,.096,.073),(1.013,-2.785,0.,.040,.087,.069),
        (1.047,-2.514,0.,.034,.096,.075),(1.082,-2.237,0.,.031,.107,.084),
        (1.124,-1.994,0.,.021,.118,.091),(1.166,-1.755,0.,.003,.13,.082),
        (1.205,-1.472,0.,-.012,.108,.065),(1.246,-1.224,0.,-.023,.068,.044),
        (1.264,-1.083,0.,-.027,.041,.032),(1.277,-.819,0.,-.030,.027,.03),
        (1.29,-.435,0.,-.031,.028,.031)
    ] if torso else [
        (.261,-8.31,.081,-.044,.034,.043),(.313,-8.061,.082,-.045,.04,.047),
        (.375,-7.735,.083,-.044,.042,.052),(.426,-7.49,.083,-.035,.039,.05),
        (.462,-7.36,.08,-.022,.036,.046),(.498,-7.146,.077,-.014,.036,.046),
        (.53,-6.92,.077,-.009,.035,.047),(.56,-6.698,.076,-.006,.036,.046),
        (.602,-6.35,.077,-.004,.04,.051),(.65,-5.929,.08,-.001,.047,.057),
        (.7,-5.445,.082,-.002,.054,.063),(.75,-4.967,.082,0.,.062,.067),
        (.81,-4.38,.075,0.,.07,.068)
    ]
    levels,*values = np.array(rows).T
    h,cx,cz,rx,rz = [np.interp(y,levels,v) for v in values]
    a,b = (x-cx)/rx,(z-cz)/rz
    return np.column_stack((np.arctan2(a,b),h,np.hypot(a,b)-1))


def _relax(coords,points,faces,fixed,attraction=.06):
    # Mean-value weights are positive even around the acute triangles
    # of a kneecap. Unwrap longitude locally so the back has no UV bias.
    v,w,u = faces.ravel(),np.roll(faces,-1,axis=1).ravel(),np.roll(faces,1,axis=1).ravel()
    a,b = points[w]-points[v],points[u]-points[v]
    la,lb = np.linalg.norm(a,axis=1),np.linalg.norm(b,axis=1)
    half = np.linalg.norm(np.cross(a,b),axis=1)/(la*lb+(a*b).sum(axis=1))
    i,j = np.r_[v,v],np.r_[w,u]
    weight = np.r_[half/la,half/lb]
    weight /= np.bincount(i,weight)[i]
    d = coords[i,0]-coords[j,0]
    offset = np.bincount(i,(d-_wrap(d))*weight)
    free = ~fixed
    for k in range(2):
        val = target = coords[:,k].copy()
        for _ in range(140):
            mean = np.bincount(i,val[j]*weight)
            if k==0:
                mean += offset
            val = np.where(free,mean+(target-mean)*attraction,target)
        coords[:,k] = val


def _armhole(q,index,opening):
    side = np.sign(index)
    t = (np.abs(index)-1)*pi/16
    phase = np.abs(index)-1
    delta = np.where(phase<=16,1,-1)*opening[np.minimum(phase,32-phase)]
    q[:,0] = side*(pi/2-delta)
    q[:,1] = MIDDLE+HALF*np.cos(t)
    return q


def _parameterize(points,faces,opening):
    torso = opening is not None
    q = _native(points,torso)
    fixed = np.zeros(len(q),bool)
    shoulder = np.zeros(len(q),dtype=np.int32)
    for ring in _rings(faces):
        fixed[ring] = True
        h = points[ring,1].mean()
        if torso and 1.15<h<1.25:
            # Keep 20 original VRoid shoulder corners, introducing the
            # additional samples only on edges that cross two A-pose steps.
            ring = np.roll(ring,-np.argmax(points[ring,1]))
            side = int(np.sign(points[ring,0].mean()))
            if points[ring[1],2]<points[ring[-1],2]:
                ring = np.roll(ring[::-1],1)
            bottom = np.argmin(points[ring,1])
            turn = np.interp(np.arange(len(ring)),[0,bottom,len(ring)],[0,16,32])
            shoulder[ring] = side*(1+np.rint(turn).astype(int))
            q[ring] = _armhole(q[ring],shoulder[ring],opening)
        else:
            q[ring,1] = (-3.815 if h<1 else -.435) if torso else (-8.31 if h<.5 else -4.38)
    _relax(q,points,faces,fixed,.022 if torso else .06)
    return q,shoulder


def _split(q,shoulder,f,source,uv,opening,cuff=False):
    """Conforming refinement. A single shared edge decision keeps all
    bordering triangles attached, including at different detail levels."""
    torso = opening is not None
    links = np.stack((f,np.roll(f,-1,axis=1)),axis=2).reshape(-1,2)
    edges,inv = np.unique(np.sort(links,axis=1),axis=0,return_inverse=True)
    a,b = edges.T
    delta = q[b]-q[a]
    delta[:,0] = _wrap(delta[:,0])
    p = q[a]+.5*delta
    p[:,0] = _wrap(p[:,0])
    length = np.hypot(delta[:,0]*(.6 if torso else .31),delta[:,1])
    h = -p[:,1]
    if torso:
        target = np.where(h<1.18,.071,.062)
        target = np.where((h>=1.29)&(h<2.22),.046,target)
        target = np.where((h>1.645)&(h<2.17)&(abs(p[:,0])>2.42),.023,target)
        target = np.where(h>3.69,.028,target)
        target = np.where((h>3.397)&(abs(p[:,0])<.127),.016,target)
        navel = (abs(h-3.023)<.14)&(abs(p[:,0])<.155)
        target = np.where(navel,.008,target)
    else:
        target = np.full(len(h),.075)
        target = np.where((h>6.49)&(h<7.37),.046,target)
        target = np.where(h>8.098,.041,target)
        if cuff:
            target = np.where((h>8.121)&(h<8.234),.027,target)
        front = abs(p[:,0])
        target = np.where((h>6.648)&(h<7.108)&(front<.89),.022,target)
        target = np.where((h>6.66)&(h<7.078)&(abs(front-.569)<.197),.012,target)
        target = np.where((abs(h-6.731)<.065)&(front<.29),.0075,target)
        target = np.where((abs(h-6.936)<.195)&(abs(front-2.68)<.188),.019,target)
    add = length>target
    s,t = shoulder[a],shoulder[b]
    rim = (s*t>0)
    diff = ((np.abs(t)-np.abs(s)+16)%32)-16
    add[rim] = abs(diff[rim])==2
    if not add.any():
        return q,shoulder,f,source,uv
    middle = np.zeros(len(a),dtype=np.int32)
    new = rim&add
    middle[new] = np.sign(s[new])*(1+(abs(s[new])-1+diff[new]//2)%32)
    if new.any():
        p[new] = _armhole(p[new],middle[new],opening)
    cells,parents,tex = _refine(f,source,uv,inv,add,len(q))
    return np.vstack((q,p[add])),np.r_[shoulder,middle[add]],cells,parents,tex


def _refine(f,source,uv,inv,add,count):
    """Split only tagged edges, preserving each parent triangle and its UV chart."""
    mid = np.where(add,count+np.cumsum(add)-1,-1)[inv.reshape(-1,3)]
    slots = np.column_stack((f,mid))
    uvs = np.concatenate((uv,.5*(uv+np.roll(uv,-1,axis=1))),axis=1)
    flag = (mid>=0) @ [1,2,4]
    templates = [
        [(0,1,2)],[(0,3,2),(3,1,2)],[(1,4,0),(4,2,0)],[(1,4,3),(3,4,2),(3,2,0)],
        [(2,5,1),(5,0,1)],[(0,3,5),(5,3,1),(5,1,2)],[(2,5,4),(4,5,0),(4,0,1)],
        [(0,3,5),(3,1,4),(5,4,2),(3,4,5)]]
    cells,parents,tex = [],[],[]
    for code,template in enumerate(templates):
        idx = np.flatnonzero(flag==code)
        slots_used = np.array(template)
        cells.append(slots[idx][:,slots_used].reshape(-1,3))
        tex.append(uvs[idx][:,slots_used,:].reshape(-1,3,2))
        parents.append(np.repeat(source[idx],len(template)))
    return np.vstack(cells),np.concatenate(parents),np.vstack(tex)


def _lookup(grid,row,col,periodic=False):
    # Cubic along a section, linear between the authored height samples.
    i = np.clip(np.floor(row).astype(int),0,len(grid)-2)
    j = np.floor(col).astype(int)
    u,v = (col-j)[:,None],(row-i)[:,None]
    def gather(k):
        x = (j+k)%(grid.shape[1]-1) if periodic else np.clip(j+k,0,grid.shape[1]-1)
        return grid[i,x]*(1-v)+grid[i+1,x]*v
    a,b,c,d = (gather(k) for k in (-1,0,1,2))
    t = b+.5*u*((c-a)+u*(2*a-5*b+4*c-d+u*(3*(b-c)+d-a)))
    return t


def _sample(q,shoulder,pattern,opening):
    torso = opening is not None
    a,h,r = q.T
    if torso:
        front,back = pattern[:2*91*57].reshape(2,91,57,-1)
        row = np.interp(-h,-front[:,0,1],np.arange(91))
        t = np.arange(17)*pi/16
        gap = np.interp(-h,-(MIDDLE+HALF*np.cos(t)),opening)
        first = abs(a)<=pi/2
        local = np.where(first,a,_wrap(a-pi))
        col = 28*(1+np.clip(local/(pi/2-gap),-1.,1.))
        values = np.empty((len(a),pattern.shape[1]))
        for which,grid in ((first,front),(~first,back)):
            values[which] = _lookup(grid,row[which],col[which])
        fixed = shoulder!=0
        k = abs(shoulder[fixed])-1
        start = k<=16
        row = np.where(start,k,32-k)+24
        col = np.where((shoulder[fixed]>0)==start,56,0)
        values[fixed] = np.where(start[:,None],front[row,col],back[row,col])
    else:
        leg = pattern[:53*67].reshape(67,53,-1)
        row = np.interp(-h,-leg[:,0,1],np.arange(67))
        values = _lookup(leg,row,(-a/TAU%1)*52,True)
    return values


def _bell(x,w):
    return np.exp(-np.square(x/w))


def _mix(rgb,hexcode,weight):
    tint = np.array(list(bytes.fromhex(hexcode)))/255.
    linear = np.where(tint<=.04045,tint/12.92,((tint+.055)/1.055)**2.4)
    rgb += (linear-rgb)*np.clip(weight,0,1)[:,None]


def _waist(q):
    # The upper lip of the V belt turns underneath the torso. Terminate
    # the covered edge between the hidden lace seam and the turned lip.
    a,y,_ = q.T
    notch = np.maximum(0.,1-1.08*np.sqrt(np.sin(a)**2+.000676))
    front = np.cos(a)>0
    end = 3.045+np.where(front,.333,.164)*notch
    start = 2.26+.885*_bell(np.sin(a),.428)*front
    rim = _ramp(-y,3.42,3.807)
    t = np.clip((-y-start)/(3.815-start),0,1)
    y += (3.815-end)*t*t*(2.-t)
    return rim


def _waist_weights(co,amt):
    # Ease the front darts toward the skirt's hip bind slightly earlier
    # than the bodice. The sash stays rigid while the spine bows.
    x,y,z = co[:,:3].T
    side = _ramp(abs(x),.197,.438)*_ramp(z,-.244,.207)
    return np.maximum(amt,_ramp(-y,2.759-.38*side,3.019-.207*side))


def _torso(q,shoulder,values,hem):
    p,rgb = values[:,:3],values[:,3:6]
    a,y,r = q.T
    s,c = np.sin(a),np.cos(a)
    x,d = abs(p[:,0]),-y
    front,rear = _ramp(c,.05,.58),_ramp(-c,.05,.58)
    distances = np.linalg.norm(p[:,None]-p[shoulder!=0][None,:],axis=2).min(axis=1)
    free = _ramp(distances,0.,.09)
    # The collar has a turned, darker lining. Narrow the neck beneath
    # it, then recover the muscle line as it joins the shoulder.
    f,b = np.maximum(c,0),np.maximum(-c,0)
    neckline = .873-.011*b*b+.139*f**3+.09*f**34+.021*_bell(f-.765,.239)
    lip = _ramp(d-neckline,-.076,-.012)*(1-_ramp(d-neckline,.046,.145))
    wrap = _bell(abs(a)-1.994,.253)*_bell(d-2.393,.312)
    bridge = _bell(x-.446,.12)*_bell(d-1.186,.053)*_bell(c,.42)
    shift = np.clip(r,-.18,.18)*.024-.019*lip-.031*wrap-.019*bridge
    tendon = _bell(abs(a)-.664,.20)*_bell(d-.98,.242)
    shift += .004*tendon
    # The chin casts one broad, warm shadow into the high collar. Keeping
    # the low centre of the V in shadow separates it during a 30° nod.
    # The upper neck reaches inside the jaw. Its ring blends onto the
    # head joint in _replace, leaving the lower neck seated in the collar.
    p[:,1] += .098*(1-_ramp(d,.435,.618))
    neck = 1-_ramp(d-neckline,-.033,.101)
    cast = 1-_ramp(d,.658+.206*f,.933+.222*f)
    _mix(rgb,'d08180',neck*(.186+.16*f+.098*cast))
    _mix(rgb,'f9b6a4',neck*(.039+.195*_bell(abs(a)-1.247,.389)))
    _mix(rgb,'c06a79',.113*tendon+.261*lip)
    # A shallow clavicle plane under the V. Keep the exact moving
    # armhole in the same position and colour as the sewn upper arm.
    clavicle = 1.579-.176*x+.178*x*x
    ridge = _bell(x-.259,.34)*front
    ridge_hi = _bell(d-clavicle,.046)*ridge
    ridge_lo = _bell(d-clavicle-.052,.047)*ridge
    shift += .008*ridge_hi-.007*ridge_lo
    edge = 1.371+.398*np.clip(x/.618,0,1)
    collar = _bell(d-edge-.028,.059)*front
    shoulder_tone = _bell(x-.524,.145)*_bell(d-1.371,.153)
    _mix(rgb,'da7881',free*(.22*collar+.17*ridge_lo+.11*shoulder_tone))
    _mix(rgb,'fff9ec',free*(.30*ridge_hi+.23*front*_bell(x-.31,.17)*_bell(d-1.797,.207)))
    _mix(rgb,'c77483',free*.094*front*_bell(x,.144)*_bell(d-1.934,.156))
    # The back drawing uses two curved scapular shadows and a softer
    # central valley, tapering out at the topstitch and shoulder straps.
    curve = .163+.181*_ramp(d,1.736,2.089)
    arch = _bell(d-1.901,.178)*rear
    blade = _bell(x-curve,.024+.022*_ramp(d,1.78,2.12))*arch
    rim = _bell(x-curve+.009,.018+.006*_ramp(d,1.78,2.12))*arch
    raised = _bell(x-curve-.087,.088)*arch
    spine = _bell(x,.041)*_bell(d-2.091,.233)*rear
    shift += .005*raised-.011*blade-.009*spine
    _mix(rgb,'fff2e6',free*.298*raised)
    _mix(rgb,'d27679',free*(.221*blade+.131*rim+.175*spine))
    # A real depression replaces the old floating navel mark. Soften
    # the transitions into the waistband and the lower edge of the sash.
    belly = _bell(d-3.006,.288)*front
    pit = _bell(x,.0092)*_bell(d-3.021,.039)*front
    lip = _bell(x,.029)*_bell(d-3.040,.060)*front
    plane = _bell(x-.108,.145)*belly
    flank = _bell(x-.418,.174)*belly
    shift += .006*plane-.010*flank-.017*pit-.003*lip
    shift -= .038*_bell(abs(s)-.863,.26)*_bell(d-2.699,.146)
    _mix(rgb,'fff6e7',.215*plane+.241*lip)
    _mix(rgb,'e88186',.231*flank+.137*lip+.094*front*_bell(d-2.69-.78*x,.105))
    _mix(rgb,'a24d59',.887*pit)
    _mix(rgb,'c67279',.161*_bell(x,.014)*_bell(d-3.013,.061)*front)
    _mix(rgb,'ffe2e2',.176*belly)
    p[:,0] += s*shift*free
    p[:,2] += c*shift*free
    tuck = .026*_bell(abs(s)-.72,.221)*rear
    p[:,0] += hem*((.697-.068*s**4-tuck)*s-p[:,0])
    p[:,2] += hem*((.486-tuck)*c-p[:,2])


def _calf(name,q,pattern,values):
    # Fit both end positions. The right cuff rises while the left stocking
    # slides down, so their insertions cannot share a fixed horizontal cut.
    a,y,_ = q.T
    s,c = np.sin(a),np.cos(a)
    d = -y
    if name=='Leg.R':
        cuff = 7.89+.063*c+.031*c*c-.024*s
        end = cuff+.082
        weight = _ramp(d,7.198,8.183)
        level = np.maximum(0,(d-7.51)/.80)
        rest = d-(8.31-end)*level
        raised = rest-.218*weight
    else:
        level = np.maximum(0,(d-7.49)/.82)
        rest = d-.503*level
        raised = d-.084*level
    for is_pose,height in enumerate((rest,raised)):
        coords = q.copy()
        coords[:,1] = -height
        sample = _sample(coords,None,pattern,None)
        if name=='Leg.R':
            # The turned rib ends 85 thousandths inside the outer roll.
            gap = rest-cuff
            w = _ramp(gap,-.158,-.001)
            radius = .283-.028*_ramp(gap,-.002,.0178)-.042*_ramp(gap,.013,.069)
            target_x = .078-.004*weight*is_pose+radius*s
            target_z = -.067+.038*(1-np.maximum(0,gap/.308))+.034*weight*is_pose+(.009+radius)*c
            sample[:,0] += w*(target_x-sample[:,0])
            sample[:,2] += w*(target_z-sample[:,2])
        if is_pose:
            values[:,7:10] = sample[:,:3]-values[:,:3]
        else:
            values[:,:7] = sample[:,:7]


def _knee(q,values):
    p,rgb = values[:,:3],values[:,3:6]
    a,y,r = q.T
    s,c = np.sin(a),np.cos(a)
    d = -y
    front,rear = _ramp(c,.16,.72),_ramp(-c,.16,.72)
    # Preserve the patellar profile of each native leg through the bend,
    # then blend to the fitted thigh band and the cuff on either end.
    native = _ramp(d,5.52,6.02)*(1-_ramp(d,7.35,7.58))
    shift = np.clip(r,-.2,.2)*.088*native
    cap = _bell(d-6.853,.182)*_bell(s,.478)*front
    tendon = _bell(d-7.111,.163)*_bell(s,.183)*front
    v = np.clip((d-6.703)/.286,0,1)
    knee = np.sin(pi*v)
    track = abs(a)-(.633-.207*v+.079*knee+.026*np.sign(s))
    groove = _bell(track,.034)*knee**.78
    side = _bell(track,.147)*_bell(d-6.866,.226)*front
    crease = abs(_wrap(a-pi))-(.441+.164*_ramp(d,6.761,7.079))
    popliteal = _bell(crease,.061)*_bell(d-6.961,.104)*rear
    shift += .012*cap+.004*tendon-.010*side-.0035*groove-.006*popliteal
    hollow = _bell(d-7.076,.158)*_bell(s,.61)*rear
    shift -= .009*hollow
    p[:,0] += s*shift
    p[:,2] += c*shift
    # Fine reds stay warm even when the skin is turned away from the key.
    _mix(rgb,'fff9ed',.25*cap+.116*tendon)
    _mix(rgb,'e89187',.094*side+.068*tendon+.108*hollow)
    _mix(rgb,'bf6b71',(.348+.056*np.sign(s))*groove+.246*popliteal)
    lace = 5.22+.041*np.cos(7*a+.23)+.014*np.sin(15*a+.31)-.042*s
    _mix(rgb,'cc7476',.215*(1-_ramp(d-lace,-.022,.021)))
    warm = _bell(s+.825,.27)*_bell(d-5.905,.716)
    _mix(rgb,'e89191',.101*warm)
    spec = _bell(a-.081,.043)*_bell(d-6.727,.013)+.84*_bell(a-.163,.026)*_bell(d-6.75,.008)
    _mix(rgb,'fffffa',np.minimum(1.,1.51*spec))


def _even(q,f,shoulder):
    # Relax the fine tessellation between fixed shoulder pins. On the
    # original T-pose this surface runs horizontally toward each arm.
    i,j = f.ravel(),np.roll(f,-1,axis=1).ravel()
    offset = np.bincount(i,q[i,0]-q[j,0]-_wrap(q[i,0]-q[j,0]))
    count = np.bincount(i)
    free = (shoulder==0)&(q[:,1]<-.436)&(q[:,1]>-3.814)
    for _ in range(22):
        for axis in range(2):
            avg = (np.bincount(i,q[j,axis])+(offset if axis==0 else 0))/count
            q[free,axis] += .43*(avg[free]-q[free,axis])


def _fit(name,points,faces,indices,source,uv,pattern):
    torso = name=='Bodice'
    opening = _opening(pattern) if torso else None
    q,shoulder = _parameterize(points,faces,opening)
    for _ in range(5):
        q,shoulder,faces,source,uv = _split(q,shoulder,faces,source,uv,opening,name=='Leg.R')
    if torso:
        _even(q,faces,shoulder)
        hem = _waist(q)
    samples = _sample(q,shoulder,pattern,opening)
    if torso:
        _torso(q,shoulder,samples,hem)
    else:
        _calf(name,q,pattern,samples)
        _knee(q,samples)
    return q,shoulder,faces,source,uv,samples


def _pattern(source,part,ob):
    from model_data import attr_values
    # Pattern dimensions come from torso.ts (two 56x90 panels and a navel
    # mark) and legs.ts (a 52x66 skin and six tapered knee accents).
    if part['id']=='Bodice':
        count = 2*57*91+11*7
    else:
        count = 53*67+4*(10+4*8)+2*(8+3*6)
    raw = source.data(part['position'],3)[:count]
    triangles = source.data(part['faces'],3)
    if np.any((triangles.min(axis=1)<count)&(triangles.max(axis=1)>=count)):
        raise ValueError('The skin cuts have moved on '+ob.name)
    if part['id']=='Bodice':
        if not np.allclose(raw[[0,24*57,40*57,90*57],1],[-.435,TOP,BOTTOM,-3.815]):
            raise ValueError('Changed shoulder pattern')
    elif not np.allclose(raw[[0,53*66],1],[-4.38,-8.31]):
        raise ValueError('Changed leg pattern')
    paint = ob.data.color_attributes['Hajimi']
    if paint.domain!='POINT' or len(paint.data)!=part['position']['count']//3:
        raise ValueError('Fit body only once after shading and before seam welding')
    colors = attr_values(paint.data,4,'color')[:count]
    delta = np.zeros_like(raw)
    if 'morphs' in part:
        key, = part['morphs']
        if key['name']!='指星':
            raise ValueError('Unexpected leg key '+key['name'])
        delta = source.data(key['vertices'],3)[:count]
    return np.column_stack((raw,colors,delta)).astype(float)


def _replace(ob,part,count,indices,faces,parents,uv,values):
    import bmesh
    from model_data import C, matrix, transform
    name = part['id']
    mat = C @ matrix(part['rest'])
    torso = name=='Bodice'
    if mat.to_3x3().determinant()<0:
        faces,uv = faces[:,::-1],uv[:,::-1]
    xyz = transform(values[:,:3],mat)
    delta = transform(values[:,7:10],mat,True)
    y,z = values[:,1],values[:,2]
    amount = _waist_weights(values,_ramp(-y,2.414,3.252)) if torso else _ramp(-y-.33*(z-.16),6.73,7.50)
    # Free the lower neck from the turning head before the collar edge.
    # The upper ring sits farther inside the retargeted skull than it
    # does on the fitting pattern.
    follow = .8*(1-_ramp(-y,.36,.772)) if torso else np.zeros_like(y)
    bones = [ob.vertex_groups[j].index for j in part['bones']]
    skin = ob.vertex_groups.new(name='VRoid · 颈肩腰胯' if torso else 'VRoid · 腿膝').index
    controls = ob.vertex_groups.new(name='VRoid · 原生控制点').index
    mesh = ob.data
    bm = bmesh.new()
    try:
        bm.from_mesh(mesh)
        bm.verts.ensure_lookup_table()
        bmesh.ops.delete(bm,geom=bm.verts[:count],context='VERTS')
        src = bm.verts.layers.int.new('VRoid Point')
        tri = bm.faces.layers.int.new('VRoid Triangle')
        tex = bm.loops.layers.uv.new('VRoid')
        tint = bm.verts.layers.float_color['Hajimi']
        old = bm.verts.layers.int['Hajimi_ID']
        keys = list(bm.verts.layers.shape.items())
        deform = bm.verts.layers.deform.active
        vertices = []
        for i,p in enumerate(xyz):
            v = bm.verts.new(p)
            v[old] = -1-i
            if i<len(indices):
                v[src] = int(indices[i])+1
                v[deform][controls] = 1.
            v[deform][skin] = 1.
            w,h = float(amount[i]),float(follow[i])
            if w+h<1:
                v[deform][bones[0]] = 1-w-h
            if w>0:
                v[deform][bones[1]] = w
            if h>0:
                v[deform][bones[2]] = h
            for label,k in keys:
                v[k] = p+delta[i] if label=='指星' else p
            v[tint] = values[i,3:7]
            vertices.append(v)
        for n,(i,j,k) in enumerate(faces):
            f = bm.faces.new((vertices[i],vertices[j],vertices[k]))
            f.smooth = True
            f[tri] = int(parents[n])+1
            for loop,coord in zip(f.loops,uv[n]):
                loop[tex].uv = coord
        for edge in bm.edges:
            if edge.verts[0][old]>=0 or not edge.is_manifold:
                continue
            l,r = edge.link_loops
            if (l[tex].uv-r.link_loop_next[tex].uv).length>1e-6 or (l.link_loop_next[tex].uv-r[tex].uv).length>1e-6:
                edge.seam = True
        bm.normal_update()
        bm.to_mesh(mesh)
        mesh.update()
    finally:
        bm.free()
    print('VRoid',name,'from',len(indices),'source points and',len(np.unique(parents)),
          'triangles to',len(xyz),'points and',len(faces),'faces.',flush=True)


def fit(source,surfaces,base=None):
    patches = list(_patches(base or Base()))
    if sorted(p[0] for p in patches)!=sorted(TARGETS):
        raise ValueError('Missing VRoid skin islands')
    for patch in patches:
        name,_,_,indices,_,_ = patch
        obj,part = surfaces[name],source.parts[name]
        pattern = _pattern(source,part,obj)
        _,_,faces,parents,uv,values = _fit(*patch,pattern)
        if not np.isfinite(values).all() or not np.isfinite(uv).all():
            raise ValueError('Non-finite VRoid skin samples on '+name)
        _replace(obj,part,len(pattern),indices,faces,parents,uv,values)
