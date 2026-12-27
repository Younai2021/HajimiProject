"""Loft the front hair on the saved, welded lock charts, in head space.

Each row is a transverse section (height, outer X/Z, inner X/Z, crown,
half thickness). Coordinates are in the portrait frame (320 reference
pixels per unit, positive Z points forward). On central blades X runs from left to right. The two
sides of each section share a hem and meet at a single pointed end.
"""
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils.bvhtree import BVHTree

sys.path.insert(0, str(Path(__file__).resolve().parent))
from hair_profile import smooth
from model_data import CI, Source, attr_values, linked_parts, matrix, set_points, transform
from temple_fit import ribbons


MAIN = [
    (1.042,-.013,.619,.013,.619,.003,.002),
    (.951,-.144,.741,.138,.735,.043,.013),
    (.789,-.218,.874,.198,.855,.059,.016),
    (.614,-.242,.928,.225,.919,.066,.017),
    (.448,-.244,.976,.231,.964,.052,.015),
    (.297,-.222,.982,.222,.969,.043,.012),
    (.178,-.184,.964,.194,.951,.036,.013),
    (.092,-.105,.919,.147,.915,.025,.009),
    (.03,-.016,.877,.108,.873,.012,.006),
    (-.026,.063,.842,.105,.836,.006,.003),
    (-.09,.131,.798,.131,.798,0,0),
]
UNDER = [
    (1.037,-.04,.611,.03,.62,.003,.002),
    (.926,-.132,.733,.172,.748,.026,.010),
    (.721,-.185,.856,.236,.857,.029,.012),
    (.527,-.167,.898,.252,.902,.035,.012),
    (.368,-.113,.901,.258,.923,.025,.011),
    (.218,-.061,.873,.223,.898,.019,.009),
    (.117,-.034,.859,.162,.886,.012,.006),
    (.04,-.036,.832,.045,.849,.006,.004),
    (-.029,-.075,.803,-.036,.818,.004,.003),
    (-.089,-.108,.773,-.108,.773,0,0),
]
SPLIT = [
    (.584,-.085,.916,-.034,.926,.003,.002),
    (.364,-.194,.791,-.027,.907,.013,.007),
    (.233,-.178,.774,-.014,.884,.009,.006),
    (.109,-.122,.772,.013,.858,.008,.005),
    (.043,-.058,.789,.018,.821,.004,.002),
    (-.009,.044,.79,.044,.79,0,0),
]
# Outer brow, narrow return at the brow, and the inner fringe nearest
# the centre. The outer brow turns outward, the other two turn under.
BROW = [
    (1.046,.063,.565,.004,.616,.021,.006),
    (.956,.268,.661,.128,.742,.036,.019),
    (.813,.428,.719,.204,.845,.042,.023),
    (.64,.51,.754,.244,.903,.037,.019),
    (.467,.566,.696,.275,.9,.032,.015),
    (.325,.607,.601,.329,.846,.025,.014),
    (.193,.615,.541,.411,.745,.017,.01),
    (.08,.617,.466,.509,.596,.011,.007),
    (.001,.608,.403,.579,.47,.008,.004),
    (-.067,.604,.357,.604,.357,0,0),
]
SLIVER = [
    (.991,.126,.69,.117,.697,.001,.001),
    (.825,.267,.818,.221,.863,.006,.004),
    (.65,.332,.901,.272,.936,.006,.008),
    (.455,.373,.899,.302,.94,.006,.008),
    (.312,.405,.845,.337,.889,.006,.005),
    (.185,.421,.743,.379,.796,.005,.004),
    (.083,.433,.669,.409,.695,.004,.002),
    (-.009,.457,.559,.457,.559,0,0),
]
INSIDE = [
    (1.028,.078,.597,.006,.638,.008,.003),
    (.915,.223,.754,.099,.773,.016,.007),
    (.769,.284,.853,.152,.876,.019,.01),
    (.597,.297,.911,.168,.926,.019,.01),
    (.426,.288,.95,.151,.94,.022,.011),
    (.271,.271,.909,.129,.942,.019,.011),
    (.154,.233,.853,.101,.913,.017,.009),
    (.075,.207,.838,.132,.87,.009,.006),
    (.023,.181,.818,.143,.839,.004,.002),
    (-.027,.125,.792,.125,.792,0,0),
]
# Outer lock. Leave the upper edge at the part, fan it out over the
# forehead, then rotate the section in depth as it passes the cheek.
TEMPLE = [
    (1.093,.001,.477,.001,.621,.012,.006),
    (1.119,.21,.427,.132,.622,.027,.015),
    (1.044,.432,.408,.233,.717,.041,.019),
    (.877,.617,.371,.341,.795,.05,.021),
    (.664,.757,.295,.442,.82,.052,.019),
    (.458,.829,.226,.523,.759,.049,.018),
    (.264,.855,.161,.574,.638,.042,.017),
    (.058,.862,.104,.606,.47,.036,.016),
    (-.106,.853,.083,.618,.351,.03,.014),
    (-.246,.827,.098,.606,.307,.027,.012),
    (-.36,.777,.14,.578,.338,.021,.009),
    (-.446,.698,.214,.531,.383,.016,.007),
    (-.484,.597,.305,.474,.447,.011,.005),
    (-.498,.487,.417,.422,.498,.006,.003),
    (-.505,.389,.532,.389,.532,0,0),
]
CHEEK = [
    (.847,.403,.739,.397,.746,.001,.001),
    (.714,.527,.72,.466,.774,.008,.007),
    (.551,.6,.652,.531,.734,.012,.009),
    (.345,.688,.482,.58,.618,.013,.010),
    (.155,.712,.346,.598,.478,.012,.009),
    (.004,.696,.338,.609,.424,.011,.008),
    (-.14,.683,.316,.602,.359,.010,.007),
    (-.246,.648,.336,.574,.384,.009,.006),
    (-.326,.59,.365,.53,.425,.007,.005),
    (-.368,.512,.42,.484,.449,.003,.003),
    (-.386,.427,.477,.427,.477,0,0),
]
WING = [
    (.949,.514,.28,.514,.28,0,0),
    (.846,.654,.155,.604,.372,.015,.007),
    (.697,.8,.03,.716,.372,.023,.009),
    (.486,.903,-.093,.776,.334,.027,.009),
    (.265,.934,-.156,.806,.276,.024,.009),
    (.069,.926,-.168,.797,.206,.023,.008),
    (-.106,.921,-.144,.783,.176,.022,.008),
    (-.253,.89,-.099,.767,.18,.019,.007),
    (-.372,.852,-.049,.732,.185,.017,.006),
    (-.438,.783,.028,.675,.209,.012,.005),
    (-.487,.693,.119,.625,.261,.008,.003),
    (-.513,.568,.325,.568,.325,0,0),
]
LINING = [
    (.66,.73,.235,.723,.262,.002,.001),
    (.472,.852,.16,.614,.587,.023,.013),
    (.281,.869,.12,.626,.509,.018,.013),
    (.036,.872,.088,.638,.373,.016,.012),
    (-.16,.824,.074,.665,.272,.015,.011),
    (-.315,.776,.107,.63,.288,.013,.009),
    (-.428,.69,.168,.586,.297,.008,.006),
    (-.494,.518,.368,.518,.368,0,0),
]
RETURN = [
    (.035,.859,.175,.847,.181,.002,.001),
    (-.112,.882,.116,.743,.23,.012,.008),
    (-.258,.838,.126,.694,.242,.012,.008),
    (-.371,.755,.156,.641,.268,.01,.006),
    (-.452,.666,.201,.591,.295,.008,.005),
    (-.501,.585,.274,.539,.324,.005,.003),
    (-.523,.489,.378,.489,.378,0,0),
]


def spline(path, t):
    p = np.array(path)
    at = np.clip(t, 0, 1)*(len(p)-1)
    k = np.minimum(at.astype(int), len(p)-2)
    w = (at-k)[:,None]
    m = np.gradient(p, axis=0)
    return (p[k] + (p[k+1]-p[k])*w*w*(3-2*w)
            + w*(1-w)*((1-w)*m[k]-w*m[k+1]))


def loft(path, chart, side=1, normal=(0,1)):
    q, t, face = chart.T
    y, a, b, c, d, crown, depth = spline(path,t).T
    u = (q+1)*.5
    arc = np.maximum(0,1-q*q)
    rise = arc*crown + face*np.sqrt(arc)*depth
    x = (1-u)*a+u*c+normal[0]*rise
    z = (1-u)*b+u*d+normal[1]*rise
    return np.column_stack((side*x,y,z))


def thread(path, chart, side, normal=(0,1)):
    return loft([(y,x+w,z,x-w,z,0,w*.22) for x,y,z,w in path],chart,side,normal)


def cross(chart, side):
    # Trace the two separate narrow blades over the rolled centre sheet.
    q,t,f = chart.T
    x, y, w = spline([
        (.035,.987,.003),(.084,.877,.012),(.11,.737,.016),
        (.116,.586,.016),(.094,.422,.015),(.032,.288,.013),
        (-.049,.188,.009),(-.14,.112,0)
    ],t).T
    x = side*(x+q*w)
    h = np.linspace(0.,1.,401)
    heights = spline(MAIN,h)[:,0]
    s = np.interp(y,heights[::-1],h[::-1])
    _,a,b,c,d,arch,depth = spline(MAIN,s).T
    across = np.clip((x-a)/(c-a),0,1)
    k = 4*across*(1-across)
    top = b+(d-b)*across+k*arch+np.sqrt(k)*depth
    return np.column_stack((x,y,top-.002+.007*smooth(t,0,.13)+.006*(side<0)*smooth(t,.08,.25)+w*f*.22*np.sqrt(1-q*q)))


def parting(chart, side):
    # A crescent between the brow and the rolled temple. Loft along X here
    # so both edges can turn through the high point without folding back.
    q,t,face = chart.T
    x,top,bottom,z = spline([
        (.023,1.042,1.039,.604),(.072,1.069,1.022,.636),
        (.131,1.076,1.009,.658),(.203,1.04,.975,.699),
        (.275,.962,.923,.759),(.345,.87,.851,.805),
        (.414,.766,.766,.827)
    ], t).T
    y = .5*((1-q)*top+(1+q)*bottom)
    z += (top-bottom)*(.39*q+.05*face*np.sqrt(np.maximum(0,1-q*q)))
    return np.column_stack((side*x,y,z))


def charts(mesh):
    # A welded tip has different UVs on neighbouring loops. The section
    # collapses at t=1, so its transverse parameter is immaterial.
    index = np.empty(len(mesh.loops), np.int32)
    mesh.loops.foreach_get('vertex_index',index)
    uv = attr_values(mesh.uv_layers['UVMap'].data,2,'uv')
    side = attr_values(mesh.attributes['Pen Width'].data,1,'value')
    out = np.empty((len(mesh.vertices),3))
    out[index] = np.column_stack((uv,np.sign(side)))
    return out


# Lowest authored vertex ID on each connected blade. Blender may reorder
# vertices on save. Use persistent IDs rather than the order of mesh islands.
CHART_STARTS = (
    0, 725, 1737, 4909, 5254, 6329, 7106, 13505, 15551, 15958, 16376, 16931,
    19553, 20684, 22017, 25852, 26557, 27638, 29458, 33576, 33921, 34996,
    35836, 36613, 43012, 45058, 45465, 45883, 46438, 49060, 50191, 51524,
    53318, 53893, 58966, 59941,
)


def lock_panels(mesh):
    ids = np.empty(len(mesh.vertices), np.int32)
    mesh.attributes['Hajimi_ID'].data.foreach_get('value', ids)
    panels = sorted(ribbons(mesh), key=lambda group: ids[group].min())
    if tuple(ids[group].min() for group in panels) != CHART_STARTS:
        raise ValueError('Unexpected front lock topology. Check the authored UV charts.')
    return panels


def refine_outline(p, panels, uv):
    # Tuck the lining and the return under the main curl. The thin flyaway
    # keeps an air gap at eye level and rejoins the temple above the clasp.
    for i in (1,4,5,10,14,15,16,17,20,21,22,27):
        ids = panels[i]
        x,y,z = p[ids].T
        # The hidden lining is close to the skin. Only the outer roll
        # has room to move behind the shorter edge of the cheek lock.
        if i in (10,27):
            root = 1-smooth(uv[ids,1],0,.32)
            p[ids,2] += .125*root
            pull = .085*smooth(abs(x),.62,1.03)+.052*root+.035*smooth(y,.56,.94)
            # Leave a narrow seat for the fixed outer star. Its pin runs
            # through this filament at the gold-eye temple.
            free = smooth(abs(y-.235),.066,.296) if i == 10 else 1-.73*smooth(y,-.28,.2)*(1-smooth(y,.68,.92))
            p[ids,0] -= np.sign(x)*pull*free
            p[ids,2] -= .041*smooth(abs(x),.68,1.03)*free
        elif i == 1:
            turn = smooth(-y,.16,.345)*smooth(x,.69,.87)
            p[ids,0] -= .079*turn
            p[ids,2] -= .036*turn
        elif i in (5,22):
            p[ids,0] -= np.sign(x)*.041*smooth(abs(x),.52,.94)
            p[ids,1] += .038*(1-smooth(y,-.48,-.21))
        elif i in (15,16,17):
            # Keep the overlap over the ear while tapering the forward edge.
            back = (.009+.024*smooth(z,-.25,.08))*(1-smooth(y,.02,.47))
            p[ids,0] += back*smooth(abs(x),.85,1.103)
        else:
            p[ids,0] -= np.sign(x)*.103*smooth(abs(x),.85,1.103)


def tint_locks(mesh, panels):
    # Paint the roots and tip transitions in lock coordinates so the
    # individual brush strokes stay attached when the head turns.
    attr = mesh.color_attributes['Hajimi']
    rgb = attr_values(attr.data,4,'color')
    v = np.empty(len(mesh.loops),np.int32)
    mesh.loops.foreach_get('vertex_index',v)
    panel = np.empty(len(mesh.vertices),np.int32)
    for i,ids in enumerate(panels):
        panel[ids] = i
    u,t = attr_values(mesh.uv_layers['UVMap'].data,2,'uv').T
    lab = panel[v]
    def glaze(mask, color):
        weight = np.clip(mask,0,1)[:,None]
        rgb[:,:3] += (np.array(color)-rgb[:,:3])*weight
    temple = np.isin(lab,[6,23])
    inside = np.isin(lab,[13,30])
    brow = np.isin(lab,[11,28])
    edge = 1-abs(u)
    glaze(.76*np.isin(lab,[0,3,19]), (.089,.069,.252))
    glaze(.33*brow*(1-smooth(u,-1,-.22))*(1-smooth(t,.11,.57)),(.077,.059,.235))
    glaze(.52*temple*smooth(u,.38,.95)*smooth(t,.012,.061)*(1-smooth(t,.10,.25)),(.074,.059,.205))
    glaze(.11*inside*(1-smooth(u,-.95,.1))*smooth(t,.28,.83),(.135,.079,.28))
    glaze(.13*temple*smooth(u,.45,1)*(1-smooth(t,.32,.57)),(.12,.088,.32))
    glaze(.22*temple*smooth(t,.55,.94)*smooth(edge,0,.45),(.77,.34,.77))
    glaze(.20*np.isin(lab,[2,18])*(1-smooth(t,.34,.88)),(.105,.097,.32))
    glaze(.35*np.isin(lab,[34,35])*smooth(t,.16,.7),(.215,.14,.38))
    set_points(attr.data,rgb,'color')


def fit_front_locks(source, objects, rig):
    obj = objects['Fringe']
    mesh = obj.data
    # A v1 master already carries the fitted backing panels and selections.
    # Re-loft the named charts from their UVs without applying that fit twice.
    revision = obj.get('Hajimi front locks', 0)
    if revision not in (0, 1) or not obj.get('Hajimi temple fit') or mesh.shape_keys:
        raise ValueError('Expected a temple-fit or v1 front-lock master')
    pose = rig.data.pose_position
    rig.data.pose_position = 'REST'
    bpy.context.view_layer.update()
    try:
        frame = matrix(source.parts['Fringe']['rest']).inverted() @ CI @ obj.matrix_world
        original = attr_values(mesh.vertices,3,'co')
        p = transform(original, frame)
        uv = charts(mesh)
        panels = lock_panels(mesh)
        skin = objects['Face']
        points = transform(attr_values(skin.data.shape_keys.reference_key.data,3,'co'), CI @ skin.matrix_world)
        skin.data.calc_loop_triangles()
        tree = BVHTree.FromPolygons(points.tolist(),[t.vertices[:] for t in skin.data.loop_triangles],all_triangles=True)
        groups = {}
        def select(label,ids):
            groups.setdefault('前发 · '+label,[]).extend(ids)
        def put(idx,points,label):
            ids = panels[idx]
            p[ids] = points
            select(label,ids)
        for i,path in [(33,MAIN),(31,UNDER),(32,SPLIT)]:
            put(i,loft(path,uv[panels[i]]),'中央刘海')
        for i,side in [(34,1),(35,-1)]:
            put(i,cross(uv[panels[i]],side),'中央刘海')
        for s,suffix,wing,base,first in [(1,'.L',2,4,5),(-1,'.R',18,20,22)]:
            brow,temple='侧刘海'+suffix,'鬓发'+suffix
            fold,outer,cheek,short_tip,long_tip,wisp,arch,sliver,inner = range(first,first+9)
            for i,path in [(arch,BROW),(sliver,SLIVER),(inner,INSIDE)]:
                put(i,loft(path,uv[panels[i]],s),brow)
            for i,path,normal in [(wing,WING,(1,0)),(base,LINING,(.55,.84)),
                                  (fold,RETURN,(.28,.96)),(outer,TEMPLE,(.58,.82)),
                                  (cheek,CHEEK,(.47,.88))]:
                ids=panels[i]
                pos=loft(path,uv[ids],s,normal)
                if path is TEMPLE:
                    q,t,_=uv[ids].T
                    pos[:,1]-=(.048+.013*smooth(t,.065,.19))*(.5+.5*q)*(1-smooth(t,.18,.39))
                if s < 0 and path is WING:
                    # Overlap the small return behind the ear. Keep the
                    # outer edge tucked in below the eyebrow.
                    y = pos[:,1]
                    sweep = smooth(y,-.49,-.14)*(1-smooth(y,.67,.95))
                    pos[:,0] -= (.079-.047*smooth(pos[:,2],.05,.34))*sweep
                if s < 0 and path is TEMPLE:
                    # Keep the cheek return inside the raised index finger
                    # during the pointing action, including the approach.
                    turn = smooth(t,.73,.904)
                    pos[:,0] += .044*turn
                    pos[:,1] += .015*turn
                    pos[:,2] -= .013*turn
                if i==wing and s>0:
                    pos[:,0]-=.01*smooth(pos[:,1],-.48,.22)
                    pos[:,2]+=.063*smooth(pos[:,1],-.43,.1)
                if s>0 and path is TEMPLE:
                    # Roll the gold-eye temple over the recessed clasp.
                    q,t,_=uv[ids].T
                    y=pos[:,1]
                    pos[:,2]-=.032*np.exp(-((y-.216)/.135)**2)*smooth(q,.14,.88)
                    pos[:,2]+=.088*np.exp(-((y-.382)/.158)**2)*(1-smooth(q,-.97,-.31))
                    pos[:,0]-=.008*np.exp(-((y-.398)/.19)**2)
                put(i,pos,temple)
            for i,path in [
                (short_tip,[(.672,.1,.435,0),(.67,-.063,.345,.007),(.643,-.19,.339,.008),
                         (.606,-.289,.355,.008),(.524,-.36,.404,.005),(.455,-.389,.464,0)]),
                (long_tip,[(.814,.033,.218,0),(.82,-.121,.208,.009),(.793,-.261,.193,.008),
                         (.731,-.38,.202,.007),(.668,-.478,.253,.005),(.595,-.559,.32,0)])]:
                put(i,thread(path,uv[panels[i]],s),temple)
            if not revision:
                ids=panels[wisp]
                x,y,z=p[ids].T
                w=smooth(y,.3,.66) if s>0 else 1
                p[ids,0]-=s*.009*w
                p[ids,2]-=.022*w
            select(temple,panels[wisp])
        if not revision:
            # Keep roots and thin, wrapped backing panels behind each temple.
            for i in [1,14,15,16,17,21]:
                ids=panels[i]
                x,y,z=p[ids].T
                curl=1-smooth(y,-.57,.117)
                p[ids,0]-=np.sign(x)*curl*(.055 if i==1 else .093)
                if i in (1,14):
                    p[ids,0]-=np.sign(x)*(.045 if i==14 else .057)*smooth(y,-.47,-.155)*(1-smooth(y,.52,.77))
                p[ids,1]+=curl*(.082 if i in [17,21] else .038)
                p[ids,2]+=curl*(.048 if i in [17,21] else .02)
                select('鬓发.L' if i==1 else '鬓发.R',ids)
            ids=panels[15]
            p[ids,0]+=.065*(1-smooth(uv[ids,1],0,.32))
            p[ids,1]-=.054*(1-smooth(uv[ids,1],0,.32))
            p[ids,2]+=.052*(1-smooth(uv[ids,1],0,.32))
        for i,side in [(3,1),(19,-1)]:
            p[panels[i]] = parting(uv[panels[i]],side)
        root=[
            (1.09,-.003,.24,.003,.24,0,.001), (1.042,-.209,.46,.209,.46,.046,.017),
            (.923,-.401,.60,.401,.60,.148,.019), (.795,-.5,.588,.5,.588,.133,.018),
            (.628,0,.81,0,.81,0,0)]
        p[panels[0]]=loft(root,uv[panels[0]])
        for i in (0,3,19):
            select('分缝',panels[i])
        if not revision:
            for label,ids in groups.items():
                obj.vertex_groups.new(name=label).add(ids,1.,'REPLACE')
        refine_outline(p, panels, uv)
        tint_locks(mesh, panels)
        # Blend into a small clearance envelope around the unposed face.
        # Only adjust hair depth. The surface and its shape keys stay intact.
        for i in np.flatnonzero((p[:,2]>.10)&(np.abs(p[:,0])<.86)):
            x,y,z=p[i]
            hit = tree.ray_cast((x,y,2),(0,0,-1),2)[0]
            if hit:
                p[i,2]=z+np.logaddexp(0.,(hit.z+.022-z)/.012)*.012
        set_points(mesh.vertices,transform(p,frame.inverted()))
        mesh.update()
        obj['Hajimi front locks']=2
    finally:
        rig.data.pose_position = pose
        bpy.context.view_layer.update()


def refine_pink_temple(mesh, frame):
    # Viewer left, away from the star. Only the backing, the roll and the
    # free strand move. Keep the fringe, part and pointed cheek tips fixed.
    panels = lock_panels(mesh)
    original = attr_values(mesh.vertices,3,'co')
    p = transform(original,frame)
    ids = np.concatenate([panels[i] for i in (15,16,17,18,21,23,24)])
    x,y,z = p[ids].T
    belt = smooth(y,-.51,-.17)*(1-smooth(y,.48,.95))
    rear = np.isin(ids,np.concatenate([panels[i] for i in (15,16,17)]))
    # The back of the roll needs clearance over the crown above the ear.
    wrap = smooth(y,-.19,.077)
    pull = np.where(rear, .078*(1-smooth(y,-.189,.181)),
                    .29*np.maximum(-x-.79,0)*(1-wrap))
    p[ids,0] += pull*belt
    # Nest the short return behind the main sheet at the brow.
    ret = panels[21]
    p[ret,2] -= .061*smooth(p[ret,1],-.41,-.20)
    roll = panels[23]
    cheek = np.concatenate((roll, panels[24]))
    x,y,z = p[cheek].T
    # Align the inner edge without moving the brow or either cheek tip.
    seat = .015*smooth(y,-.36,-.18)*(1-smooth(y,-.15,-.04))
    seat += .035*smooth(y,.07,.35)
    p[cheek,0] -= seat*(1-smooth(y,.47,.78))*(1-smooth(-x,.594,.78))

    # Let the wisp run tangent to the root, clear the bulk at eye level,
    # and turn back towards the cheek. Preserve the original width profile.
    wisp = panels[27]
    x,y,z = p[wisp].T
    shift,depth = spline([
        (0,0),(.042,.034),(.064,.068),(.050,.058),(.018,.045),
        (-.022,.023),(-.060,.02),(-.105,.023),(-.092,.02)
    ],(.95-y)/1.30).T
    p[wisp,0] += shift
    p[wisp,1] += .024*smooth(-y,.054,.35)
    p[wisp,2] += depth
    moved = np.concatenate((ids,wisp))
    original[moved] = transform(p[moved],frame.inverted())
    set_points(mesh.vertices,original)

    # Brush a narrow, tapering reflection in the direction of the curl.
    attr = mesh.color_attributes['Hajimi']
    rgb = attr_values(attr.data,4,'color')
    vertex = np.empty(len(mesh.loops),np.int32)
    mesh.loops.foreach_get('vertex_index',vertex)
    active = np.isin(vertex,roll)
    u,t = attr_values(mesh.uv_layers['UVMap'].data,2,'uv')[active].T
    band = np.exp(-((u+.38-.13*np.sin(5*t))/.10)**2)
    light = .21*band*smooth(t,.16,.36)*(1-smooth(t,.59,.84))
    rgb[active,:3] += (np.array([.76,.67,1.])-rgb[active,:3])*light[:,None]
    shadow = np.isin(vertex,np.concatenate([panels[i] for i in (15,16,17)]))
    h = p[vertex[shadow],1]
    shade = .30*smooth(h,-.32,.18)*(1-smooth(h,.46,.77))
    rgb[shadow,:3] += (np.array([.09,.08,.29])-rgb[shadow,:3])*shade[:,None]
    set_points(attr.data,rgb,'color')
    mesh.update()


def fit(source, objects, rig):
    obj = objects['Fringe']
    if obj.get('Hajimi temple flow') or obj.data.shape_keys:
        raise ValueError('Expected an unrefined front-lock master')
    if obj.get('Hajimi front locks',0) != 2:
        fit_front_locks(source,objects,rig)
    pose = rig.data.pose_position
    rig.data.pose_position = 'REST'
    bpy.context.view_layer.update()
    try:
        frame = matrix(source.parts['Fringe']['rest']).inverted() @ CI @ obj.matrix_world
        refine_pink_temple(obj.data,frame)
        obj['Hajimi temple flow'] = 1
    finally:
        rig.data.pose_position = pose
        bpy.context.view_layer.update()


if __name__ == '__main__':
    # Run on a saved temple-fit, v1 or v2 master with -P blender/front_locks.py -- new.blend
    dest = Path(sys.argv[sys.argv.index('--')+1]).resolve()
    if dest.exists():
        raise FileExistsError(dest)
    parts = linked_parts()
    fit(Source(dest.parent), parts, parts['Fringe'].find_armature())
    bpy.ops.wm.save_as_mainfile(filepath=str(dest), compress=True)
