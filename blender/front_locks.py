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
    (.951,-.149,.741,.138,.735,.043,.013),
    (.789,-.231,.874,.206,.855,.059,.016),
    (.614,-.258,.928,.244,.919,.066,.017),
    (.448,-.264,.976,.25,.964,.052,.015),
    (.297,-.236,.982,.239,.969,.042,.012),
    (.178,-.173,.962,.195,.948,.036,.013),
    (.089,-.091,.915,.14,.91,.025,.009),
    (.017,.002,.877,.102,.87,.014,.006),
    (-.022,.077,.848,.107,.848,.004,.002),
    (-.051,.135,.815,.135,.815,0,0),
]
UNDER = [
    (1.037,-.04,.611,.03,.62,.003,.002),
    (.926,-.132,.733,.172,.748,.026,.010),
    (.721,-.185,.856,.236,.857,.029,.012),
    (.527,-.167,.898,.252,.902,.035,.012),
    (.368,-.113,.901,.258,.923,.025,.011),
    (.218,-.061,.873,.223,.898,.019,.009),
    (.125,-.034,.859,.153,.876,.012,.006),
    (.038,-.048,.826,.045,.839,.006,.004),
    (-.019,-.081,.798,-.026,.805,.004,.003),
    (-.058,-.111,.771,-.111,.771,0,0),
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
    (1.046,.065,.565,.004,.616,.021,.006),
    (.952,.291,.663,.143,.742,.036,.019),
    (.793,.532,.676,.204,.845,.042,.023),
    (.61,.646,.641,.252,.903,.037,.019),
    (.46,.665,.579,.303,.861,.026,.015),
    (.327,.672,.533,.354,.818,.022,.014),
    (.194,.673,.446,.431,.723,.017,.01),
    (.088,.67,.379,.529,.588,.011,.007),
    (.004,.651,.353,.588,.435,.008,.004),
    (-.053,.623,.346,.623,.346,0,0),
]
SLIVER = [
    (.991,.126,.69,.117,.697,.001,.001),
    (.825,.267,.818,.221,.863,.006,.004),
    (.65,.332,.901,.272,.936,.006,.008),
    (.455,.369,.899,.302,.94,.006,.008),
    (.312,.384,.845,.323,.889,.006,.005),
    (.185,.4,.743,.362,.796,.005,.004),
    (.083,.428,.669,.395,.695,.004,.002),
    (.016,.469,.566,.469,.566,0,0),
]
INSIDE = [
    (1.028,.078,.597,.006,.638,.008,.003),
    (.915,.223,.754,.099,.773,.016,.007),
    (.769,.303,.84,.152,.876,.019,.01),
    (.597,.318,.908,.168,.926,.019,.01),
    (.426,.304,.939,.151,.94,.022,.011),
    (.271,.272,.886,.129,.942,.019,.011),
    (.154,.228,.825,.101,.913,.017,.009),
    (.082,.186,.801,.078,.881,.01,.007),
    (.038,.151,.788,.088,.838,.005,.003),
    (-.019,.143,.775,.143,.775,0,0),
]
# Outer lock. Leave the upper edge at the part, fan it out over the
# forehead, then rotate the section in depth as it passes the cheek.
TEMPLE = [
    (1.093,.001,.477,.001,.621,.012,.006),
    (1.119,.21,.427,.139,.614,.027,.015),
    (1.044,.438,.408,.263,.682,.041,.019),
    (.877,.64,.368,.365,.731,.044,.021),
    (.664,.801,.285,.485,.718,.042,.019),
    (.458,.893,.198,.585,.602,.038,.018),
    (.264,.93,.133,.643,.491,.037,.017),
    (.058,.945,.081,.646,.399,.031,.016),
    (-.106,.931,.063,.636,.335,.025,.014),
    (-.248,.89,.073,.614,.309,.021,.012),
    (-.357,.809,.108,.563,.345,.018,.009),
    (-.432,.719,.177,.507,.39,.013,.007),
    (-.478,.591,.271,.461,.449,.009,.005),
    (-.504,.475,.39,.413,.492,.005,.003),
    (-.509,.39,.527,.39,.527,0,0),
]
CHEEK = [
    (.847,.451,.641,.445,.649,.001,.001),
    (.714,.579,.593,.521,.68,.008,.007),
    (.551,.676,.507,.594,.617,.012,.009),
    (.345,.74,.419,.637,.539,.013,.010),
    (.155,.742,.35,.636,.45,.012,.009),
    (.004,.717,.315,.619,.379,.011,.008),
    (-.14,.699,.314,.614,.35,.010,.007),
    (-.244,.665,.338,.578,.372,.009,.006),
    (-.317,.584,.368,.513,.409,.007,.005),
    (-.357,.506,.416,.47,.443,.003,.003),
    (-.382,.421,.475,.421,.475,0,0),
]
WING = [
    (.949,.514,.28,.514,.28,0,0),
    (.846,.683,.164,.63,.379,.015,.007),
    (.697,.826,.041,.759,.373,.029,.009),
    (.486,.965,-.081,.861,.337,.045,.009),
    (.265,1.018,-.132,.909,.275,.042,.009),
    (.069,1.034,-.136,.897,.202,.035,.008),
    (-.106,1.021,-.113,.871,.179,.031,.008),
    (-.253,.98,-.056,.811,.193,.029,.007),
    (-.366,.907,.011,.763,.212,.022,.006),
    (-.465,.782,.093,.69,.223,.015,.005),
    (-.522,.67,.19,.622,.295,.008,.003),
    (-.565,.553,.317,.553,.317,0,0),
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
        (.039,.987,.003),(.087,.877,.014),(.113,.737,.018),
        (.116,.586,.017),(.09,.422,.014),(.036,.288,.012),
        (-.042,.188,.009),(-.133,.118,0)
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


def fit(source, objects, rig):
    obj = objects['Fringe']
    mesh = obj.data
    if obj.get('Hajimi front locks') or not obj.get('Hajimi temple fit') or mesh.shape_keys:
        raise ValueError('Expected a master with the temple fit, before the front lock loft')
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
                    pos[:,1]-=(.047+.021*smooth(t,.065,.19))*(.5+.5*q)*(1-smooth(t,.18,.39))
                if s < 0 and path is TEMPLE:
                    # Keep the cheek return inside the raised index finger
                    # during the pointing action, including the approach.
                    turn = smooth(t,.815,.942)
                    pos[:,0] += .032*turn
                    pos[:,1] += .014*turn
                if i==wing and s>0:
                    pos[:,0]-=.04*smooth(pos[:,1],-.48,.22)
                    pos[:,2]+=.063*smooth(pos[:,1],-.43,.1)
                if s>0 and path is TEMPLE:
                    # Roll the gold-eye temple over the recessed clasp.
                    q,t,_=uv[ids].T
                    y=pos[:,1]
                    pos[:,2]+=.055*np.exp(-((y-.216)/.175)**2)*(.50+.50*q)
                    pos[:,0]-=.016*np.exp(-((y-.398)/.19)**2)
                put(i,pos,temple)
            for i,path in [
                (short_tip,[(.691,.1,.407,0),(.701,-.063,.348,.008),(.66,-.19,.331,.009),
                         (.606,-.289,.355,.008),(.524,-.36,.404,.005),(.455,-.389,.464,0)]),
                (long_tip,[(.845,.033,.237,0),(.896,-.121,.231,.009),(.838,-.261,.206,.01),
                         (.754,-.388,.233,.008),(.664,-.484,.283,.006),(.578,-.532,.332,0)])]:
                put(i,thread(path,uv[panels[i]],s),temple)
            ids=panels[wisp]
            x,y,z=p[ids].T
            w=smooth(y,.3,.66) if s>0 else 1
            p[ids,0]-=s*.009*w
            p[ids,2]-=.022*w
            select(temple,ids)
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
        for i in (3,19):
            ids=panels[i]
            t=uv[ids,1]
            p[ids,1]-=.072*np.sin(t*np.pi)
            p[ids,2]+=.024*(1-t)
        root=[
            (1.09,-.003,.24,.003,.24,0,.001), (1.042,-.209,.368,.209,.368,.038,.017),
            (.923,-.401,.56,.401,.56,.089,.019), (.795,-.5,.588,.5,.588,.133,.018),
            (.628,0,.81,0,.81,0,0)]
        p[panels[0]]=loft(root,uv[panels[0]])
        for i in (0,3,19):
            select('分缝',panels[i])
        for label,ids in groups.items():
            obj.vertex_groups.new(name=label).add(ids,1.,'REPLACE')
        # Blend into a small clearance envelope around the unposed face.
        # Only adjust hair depth. The surface and its shape keys stay intact.
        for i in np.flatnonzero((p[:,2]>.10)&(np.abs(p[:,0])<.86)):
            x,y,z=p[i]
            hit = tree.ray_cast((x,y,2),(0,0,-1),2)[0]
            if hit:
                p[i,2]=z+np.logaddexp(0.,(hit.z+.022-z)/.012)*.012
        set_points(mesh.vertices,transform(p,frame.inverted()))
        mesh.update()
        obj['Hajimi front locks']=1
    finally:
        rig.data.pose_position = pose
        bpy.context.view_layer.update()


if __name__ == '__main__':
    # Run on a saved temple-fit master with -P blender/front_locks.py -- new.blend
    dest = Path(sys.argv[sys.argv.index('--')+1]).resolve()
    if dest.exists():
        raise FileExistsError(dest)
    parts = linked_parts()
    fit(Source(dest.parent), parts, parts['Fringe'].find_armature())
    bpy.ops.wm.save_as_mainfile(filepath=str(dest), compress=True)
