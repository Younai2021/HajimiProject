"""Bake local Shapeweld VRMA previews on the original Siroino PC rig.

Run attach code after fitting the T-pose and before turning on other handlers.
No extra add-ons. HAJIMI_VRMA_DIR may override assets/Shapeweld.
"""
import json
import math
import os
import struct
from pathlib import Path
import bpy
import numpy as np
from mathutils import Quaternion, Vector, Matrix

FPS = 24
# name, label, count. Clips are discrete, with a held key before each cut.
SHOTS = [
    ('Male_Idle','自然站立',48),
    ('Wave','挥手',120),
    ('Standard_Walk','原地走',56),
    ('Sit_Down','坐下',120),
    ('Bow','鞠躬',120),
    ('Dance_Hip_Hop','嘻哈',120),
]
SIDES = [('left','_L',1), ('right','_R',-1)]
DIGITS = ('Index','Middle','Ring','Little','Thumb')
PHALANGES = ('Proximal','Intermediate','Distal')
X, Y, Z = [Vector(v) for v in ((1,0,0),(0,1,0),(0,0,1))]
DOWN = -Z
I = Quaternion()

def _folder():
    for path in [Path(os.environ.get('HAJIMI_VRMA_DIR','.')),
                 Path.cwd()/'assets'/'Shapeweld',
                 *(d/'assets'/'Shapeweld' for d in Path(__file__).resolve().parents)]:
        if (path/'Wave.vrma').is_file(): return path
    raise FileNotFoundError('Set HAJIMI_VRMA_DIR to the original Shapeweld directory')

def _read(path):
    raw=path.read_bytes()
    magic,version,total,size,kind=struct.unpack_from('<4sIII4s',raw)
    if (magic,version,total,kind)!=(b'glTF',2,len(raw),b'JSON'): raise ValueError(path)
    doc=json.loads(raw[20:20+size])
    start=28+size
    animation=doc['animations'][0]
    nodes=doc['nodes']
    names={node['node']:name for name,node in doc['extensions']['VRMC_vrm_animation']['humanoid']['humanBones'].items()}
    # This reader is for Shapeweld's normalized T-pose collection specifically.
    if any('matrix' in n or n.get('rotation',[0,0,0,1])!=[0,0,0,1] for n in nodes): raise ValueError('Unexpected VRMA bind rotations')
    hip=nodes[next(i for i,name in names.items() if name=='hips')]['translation'][1]
    def accessor(i,k):
        a=doc['accessors'][i]; b=doc['bufferViews'][a['bufferView']]
        if a['componentType']!=5126 or b.get('byteStride',4*k)!=4*k: raise ValueError(i)
        off=start+b.get('byteOffset',0)+a.get('byteOffset',0)
        return np.frombuffer(raw,dtype='<f4',count=k*a['count'],offset=off).reshape(-1,k)
    tracks={}
    duration=0.
    for ch in animation['channels']:
        target=ch['target']
        name=names[target['node']]
        samp=animation['samplers'][ch['sampler']]
        if samp.get('interpolation','LINEAR')!='LINEAR': raise ValueError('Expected linear VRMA')
        times=accessor(samp['input'],1)[:,0]
        duration=max(duration,float(times[-1]))
        if target['path']=='translation':
            xyz=accessor(samp['output'],3)
            # +Y-up / +Z-forward VRMA to +Z-up / -Y-forward Siroino.
            arr=[Vector((x,-z,y))/hip for x,y,z in xyz-xyz[0]]
            tracks['_motion']=(times,arr)
        else:
            quat=accessor(samp['output'],4)
            tracks[name]=(times,[Quaternion((w,x,-z,y)).normalized() for x,y,z,w in quat])
    def sample(t):
        out={}
        for n,(times,arr) in tracks.items():
            j=int(times.searchsorted(t))
            if j==0:out[n]=arr[0].copy()
            elif j>=len(times):out[n]=arr[-1].copy()
            else:
                alpha=max(0.,min(1.,float((t-times[j-1])/(times[j]-times[j-1]))))
                out[n]=arr[j-1].lerp(arr[j],alpha) if n=='_motion' else arr[j-1].slerp(arr[j],alpha)
        return out
    return duration,sample

def _smooth(a,b,t):
    f=max(0.,min(1.,(t-a)/(b-a)))
    return f*f*(3.-2.*f)

def _angle(q,i):
    return 2.*math.atan2(q[i] if q.w>=0 else -q[i],abs(q.w))

def _limit(q,angle):
    r=q.copy()
    if r.w<0:r.negate()
    return I.slerp(r,min(1.,angle/max(1.e-6,r.angle)))

def _spread(v,side,cutoff):
    if side*v.x>=cutoff:return v
    scale=math.sqrt(max(0.,1.-cutoff*cutoff)/max(1.e-9,1.-v.x*v.x))
    return Vector((side*cutoff, v.y*scale, v.z*scale)).normalized()

def _clavicle_shift(size,sign,direction,fitted):
    # The original motion solver adds 27 mm on each side when the arms
    # drop. The mannequin needs only 12 mm to clear the rib cage.
    clearance=.0126+.014*_smooth(.17,.59,abs(direction.y)) if fitted else .029
    return sign*size*clearance*_smooth(.08,.83,-direction.z)

def _arm(p,out,side,suffix,s,bones,id):
    shoulder=_limit(I.slerp(p[side+'Shoulder'],.85),.268)
    raw_u=p[side+'Shoulder']@p[side+'UpperArm']
    raw_f=raw_u@p[side+'LowerArm']
    raw_h=raw_f@p[side+'Hand']
    # Keep the forward reach on the outside of the ribcage. Limit the
    # clavicle independently so the shoulder and armpit do not fold together.
    axis=s*X
    target=raw_u@axis
    fall=_smooth(.31,.84,-target.z)
    reach=1-_smooth(.31,.78,abs(target.y))
    clearance=max(.39*_smooth(.10,.51,-target.y),-1.+fall*(1.32+.06*reach))
    direction=_spread(target,s,clearance)
    u=axis.rotation_difference(direction).slerp(target.rotation_difference(direction)@raw_u,.71)
    fore=raw_f@axis
    elbow=bones['UpperArm'+suffix].head_local+direction*bones['UpperArm'+suffix].length
    end=elbow+fore*bones['LowerArm'+suffix].length
    weight=_smooth(.13,.29,(bones['UpperArm'+suffix].head_local.z-end.z)/bones['Head'].head_local.z)
    weight*=1.-_smooth(.15,.34,abs(end.y)/bones['Head'].head_local.z)
    seat=_smooth(.018,.16,-p['_motion'].z) if id in ('Sit_Down','Sitting_Idle') else 0.
    weight=max(weight,seat,.91 if id=='Bow' else 0.)
    # Ease the fingers past the thighs as the knees fold.
    transit=seat*(1.-_smooth(.28,.46,-p['_motion'].z))
    span=(3.12+.46*seat+1.08*transit)*bones['UpperLeg'+suffix].head_local.x
    margin=s*(span-elbow.x)/bones['LowerArm'+suffix].length
    # A low wrist can still carry the fingertips across a stepping thigh.
    dropped=_smooth(.54,.84,-fore.z)*_smooth(.49,.71,-direction.z)
    fore_goal=_spread(fore,s,max(-1.+1.05*dropped,-1.+weight*(1.+min(.66,margin))))
    f=fore.rotation_difference(fore_goal)@raw_f
    lower=u.inverted()@f
    angle=(lower@axis).angle(axis)
    # Soften only the end of the elbow swing, preserving the forearm's
    # original axial rotation. Recompute the wrist relative to this swing.
    if angle>1.65:
        peak=1.65+.246*math.tanh((angle-1.65)/.246)
        inward=axis.rotation_difference(lower@axis)
        lower=I.slerp(inward,peak/angle)@inward.inverted()@lower
        f=u@lower
    hand=_limit(f.inverted()@raw_h,.74)
    out.update({'Shoulder'+suffix:shoulder,'UpperArm'+suffix:shoulder.inverted()@u,
                'LowerArm'+suffix:lower,'Hand'+suffix:hand,
                'UpperArm_Twist'+suffix:Quaternion(X,.34*_angle(lower,1)),
                'LowerArm_Twist'+suffix:Quaternion(X,.62*_angle(hand,1))})
    # Independently rotate all three hinges, with the splay measured in the
    # original PC hand. A reflected right side reverses axial Y and Z.
    for i,digit in enumerate(DIGITS):
        for j,part in enumerate(PHALANGES):
            n=digit+part
            q=p[side+n]
            lateral=s*_angle(q,3)
            flex=s*_angle(q,2)
            if digit=='Thumb':
                turn=max(-.20,min(.12,.35*lateral)) if not j else max(-.26,min(.26,.55*lateral))
                bend=max(-.14,min(.23,(.09 if not j else 0)+.40*flex))
            else:
                target=(-.10,-.019,.024,.194)[i]
                bind=(bones[n+suffix].tail_local-bones[n+suffix].head_local).normalized()
                rest=math.atan2(bind.y,s*bind.x)
                turn=target-rest+max(-.024,min(.024,.24*(lateral-(.13,.087,0,-.19)[i]))) if not j else 0.
                bend=max(-.21,min((.74,.64,.39)[j],flex))
            out[n+suffix]=Quaternion(Z,s*turn)@Quaternion(Y,s*bend)

def _pose(p,bones,id):
    out={}
    hip=p['hips']
    # The neck carries a large stylized head. Soften extreme bends while
    # retaining the horizontal heading and distributing the bow over the spine.
    bow=_smooth(.12,.7,(hip@DOWN).y) if id=='Bow' else 0.
    sit=_smooth(.08,.38,(hip@DOWN).y) if id in ('Sit_Down','Sitting_Idle') else 0.
    pelvis=I.slerp(hip,1.-.24*bow-.68*sit)
    out['Hips']=pelvis
    out['Spine']=I.slerp(p['spine'],.95-.38*bow)
    out['Chest']=I.slerp(p['chest']@p['upperChest'],.92-.30*bow)
    out['Neck']=I.slerp(_limit(p['neck'],.67),.80)
    out['Head']=I.slerp(_limit(p['head'],.81),.77)
    for side,suf,s in SIDES:
        _arm(p,out,side,suf,s,bones,id)
        a,b='UpperLeg'+suf,'LowerLeg'+suf
        upper=pelvis.inverted()@hip@p[side+'UpperLeg']
        lower=upper@p[side+'LowerLeg']
        upper_bind=(bones[a].tail_local-bones[a].head_local).normalized().rotation_difference(DOWN)
        lower_bind=(bones[b].tail_local-bones[b].head_local).normalized().rotation_difference(DOWN)
        # Keep the ankles from crossing on the wider target hips. Restore
        # the recorded global foot and toe orientation after correction.
        shin=lower@DOWN
        thigh=upper@DOWN
        knee=bones[a].head_local+thigh*bones[a].length
        ankle=knee+shin*bones[b].length
        x0=s*bones[a].head_local.x
        excess=max(0.,1.02*x0-s*knee.x,1.31*x0-s*ankle.x)
        spread=Quaternion(Y,-s*min(.16,excess/(bones[a].length+bones[b].length)))
        out[a]=spread@upper@upper_bind
        out[b]=upper_bind.inverted()@p[side+'LowerLeg']@lower_bind
        # Limit the combined twist and dorsiflexion at the deepest dip.
        ankle_turn=lower_bind.inverted()@lower.inverted()@spread.inverted()@lower@p[side+'Foot']
        out['Foot'+suf]=_limit(ankle_turn,.93)
        out['Toe'+suf]=_limit(p[side+'Toes'],math.radians(65.))
    return out

def _sole(rig,body):
    # Precompute the weighted skin points actually on the foot. Evaluate
    # in rig space at each frame so the heel-to-toe roll meets the floor.
    mesh=body.data
    co=np.empty(len(mesh.vertices)*3,dtype=np.float32)
    mesh.vertices.foreach_get('co',co)
    pos=co.reshape(-1,3)
    m=np.array(rig.matrix_world.inverted()@body.matrix_world)
    pos=pos@m[:3,:3].T+m[:3,3]
    bones=rig.data.bones
    low=min(bones['Foot'+side].head_local.z for side in ('_L','_R'))
    indices=np.flatnonzero(pos[:,2]<low+.016)
    groups={g.index:g.name for g in body.vertex_groups if g.name in bones}
    data={}
    for i,k in enumerate(indices):
        for g in mesh.vertices[int(k)].groups:
            if g.group in groups and g.weight>1.e-7:
                data.setdefault(groups[g.group],[]).append((i,g.weight))
    patch={}
    total=np.zeros(len(indices))
    for name,rows in data.items():
        ix,w=np.array(rows).T
        ix=ix.astype(int)
        patch[name]=(ix,w,pos[indices[ix]])
        total[ix]+=w
    keep=total>1.e-6
    if not keep.any():raise ValueError('No weighted sole samples')
    def floor(rot):
        levels=np.zeros(len(indices))
        transforms={}
        def world(n):
            if n not in transforms:
                b=bones[n]
                point=b.head_local
                local=Matrix.Translation(point)@rot.get(n,I).to_matrix().to_4x4()@Matrix.Translation(-point)
                transforms[n]=world(b.parent.name)@local if b.parent else local
            return transforms[n]
        for n,(ids,w,xyz) in patch.items():
            row=np.array(world(n)[2])
            levels[ids]+=w*(xyz@row[:3]+row[3])
        return float((levels[keep]/total[keep]).min())
    return floor

def _arm_weights(rig,body):
    """Reblend existing deform bones on the calibrated PC cage once.
    Distances are metres in its horizontal T-pose. No rest coordinates,
    shape keys, bone lengths or non-deforming selection groups are changed.
    """
    if body.get('Hajimi arm weights')=='0.10':return
    mesh=body.data
    bones=rig.data.bones
    groups=body.vertex_groups
    deform={g.index for g in groups if g.name in bones and bones[g.name].use_deform}
    coords=np.array([v.co for v in mesh.vertices])
    weights=np.zeros((len(coords),len(groups)))
    for v in mesh.vertices:
        for comp in v.groups:
            if comp.group in deform:weights[v.index,comp.group]=comp.weight
    raw=weights.copy()

    def smooth(u):
        t=np.clip(u,0.,1.)
        return t*t*(3.-2.*t)

    def blend(fade,channels,values):
        # Partition only the participating bones at the finger web, leaving
        # the weight on neighbouring fingers and the palm unchanged.
        source=weights[:,channels]
        target=source.sum(axis=1)[:,None]*np.stack(values,axis=1)
        weights[:,channels]+=(target-source)*fade[:,None]

    for _,suffix,s in SIDES:
        x=coords[:,0]*s
        y,z=coords[:,1:].T
        arm=bones['UpperArm'+suffix].head_local
        sx=arm.x*s
        ex=bones['LowerArm'+suffix].head_local.x*s
        wx=bones['Hand'+suffix].head_local.x*s

        def assign(fade,profile):
            ids=np.flatnonzero(fade>.0001)
            old=weights[ids]
            output=np.zeros_like(old)
            for name,w in profile.items():
                key=name if name=='Chest' else name+suffix
                output[:,groups[key].index]=w[ids]
            weights[ids]=old+(output-old)*fade[ids,None]

        # Treat the deltoid and armpit as a continuous surface across
        # clavicle and arm. Fade back to the original weights at both ends.
        f=smooth((x-sx+.050)/.047)*smooth((sx+.105-x)/.055)*smooth((z-arm.z+.083)/.043)
        a=smooth((x-sx+.034)/.097)
        clav=smooth((x-sx+.031)/.051)
        tw=.2*smooth((x-sx-.022)/.094)
        assign(f,{'Chest':(1-a)*(1-clav),'Shoulder':(1-a)*clav,
                  'UpperArm':a*(1-tw),'UpperArm_Twist':a*tw})

        # A wider interpolation on the inside of the elbow prevents the
        # forearm and biceps from folding over a single tight edge loop.
        f=smooth((.11-np.abs(x-ex))/.045)*smooth((z-arm.z+.10)/.04)
        t=np.clip(.5+(x-ex)/(.078+.094*smooth((.018-y)/.043)),0,1)
        a=.15*smooth((ex-x)/.05)
        b=.22*smooth((x-ex)/.07)
        assign(f,{'UpperArm':(1-t)*a,'UpperArm_Twist':(1-t)*(1-a),
                  'LowerArm':t*(1-b),'LowerArm_Twist':t*b})

        f=smooth((.029-np.abs(x-wx))/.015)*smooth((z-arm.z+.10)/.04)
        t=smooth((x-wx+.022)/.044)
        a=.14*smooth((wx-x)/.022)
        assign(f,{'LowerArm':(1-t)*a,'LowerArm_Twist':(1-t)*(1-a),'Hand':t})

        channels=[groups[name+suffix].index for name in ('Hand','IndexProximal','MiddleProximal')]
        pivot=bones['IndexProximal'+suffix].head_local
        dx=x-pivot.x*s
        dy=y-pivot.y-.011
        f=smooth((.016-np.abs(dx-.013))/.011)*smooth((.007-np.abs(dy))/.004)
        u=smooth((dy+.006)/.012)
        a=smooth((dx+.007)/.026)
        blend(f,channels,[1-a,a*(1-u),a*u])

        # Align both hinges with the measured phalanges. The thumb has a
        # different plane of flexion and keeps its native weights.
        for digit in DIGITS[:4]:
            channels=[groups[digit+segment+suffix].index for segment in PHALANGES]
            joints=[s*bones[digit+segment+suffix].head_local.x for segment in PHALANGES]
            f=smooth((x-joints[1]+.016)/.009)
            a=smooth((x-joints[1]+.009)/.018)
            b=smooth((x-joints[2]+.008)/.016)
            blend(f,channels,[1.-a,a-b,b])

    ids=np.flatnonzero((np.abs(weights-raw)>.0001).any(axis=1))
    for i in ids:
        w=weights[i]
        best=np.argsort(w)[-4:]
        best=best[w[best]>0]
        if not len(best):raise ValueError(f'Unweighted arm vertex {i}')
        w[best]/=w[best].sum()
        for n in np.flatnonzero(raw[i]>0):
            if n not in best:groups[int(n)].remove([int(i)])
        for n in best:groups[int(n)].add([int(i)],w[n],'REPLACE')
    mesh.update()
    body['Hajimi arm weights']='0.10'
    print('Siroino: reweighted',len(ids),'arm and hand vertices',flush=True)


def _right_ankle(bones,rot):
    # Forward kinematics, using the same rest-space axes as _sole.
    joint=bones['Foot_R']
    point=joint.head_local.copy()
    while joint.parent:
        joint=joint.parent
        pivot=joint.head_local
        point=pivot+rot.get(joint.name,I)@(point-pivot)
    return point

def animate(rig,body,native=False):
    folder=_folder()
    clips=SHOTS
    if native:
        from native_deform import prepare, adjust
        from native_gestures import pose_at
        prepare(rig,body)
        catalog={i['id']:i for i in json.loads((folder/'catalog.json').read_text())}
        priority=[s[0] for s in SHOTS]+['Sitting_Idle']
        clips=[(id,catalog[id]['name'],1+round(catalog[id]['seconds']*FPS))
               for id in priority+[k for k in catalog if k not in priority]]
        clips.extend([('Point','指星',61),('Apose','展臂',31)])
    else:
        _arm_weights(rig,body)
    scene=bpy.context.scene
    scene.render.fps=FPS
    scene.render.fps_base=1.
    scene.frame_start=1
    scene.frame_end=sum(shot[2] for shot in clips)
    scene.use_preview_range=False
    scene.timeline_markers.clear()
    rig.data.pose_position='POSE'
    anim=rig.animation_data_create()
    anim.action=None
    anim.use_nla=False
    for pb in rig.pose.bones:
        pb.rotation_mode='QUATERNION'
        pb.matrix_basis=Matrix.Identity(4)
    bones=rig.data.bones
    rest={b.name:b.matrix_local.to_quaternion() for b in bones}
    floor=_sole(rig,body)
    size=bones['Hips'].head_local.z
    fitted=bool(native and body.get('Hajimi mannequin fit'))
    shots=[]
    positions=[]
    tracks={}
    shifts={'Shoulder_L':[],'Shoulder_R':[]}
    for id,label,count in clips:
        gesture=id in ('Point','Apose')
        if not gesture:duration,sample=_read(folder/(id+'.vrma'))
        start=len(positions)+1
        scene.timeline_markers.new(label+' | '+id,frame=start)
        shots.append(dict(id=id,name=label,start=start,end=start+count-1))
        for i in range(count):
            if gesture:
                data=pose_at(id,i/(count-1),bones)
                p={'_motion':Vector((0,0,0))}
            else:
                t=(i/FPS)%duration if not native and id=='Standard_Walk' else min(i/FPS,duration)
                p=sample(t)
                data=_pose(p,bones,id)
                if native:adjust(p,data,bones,id)
            # A gesture can omit unanimated joints. Never shorten a track.
            for name in (rest if native else data):
                q=data.get(name,I)
                r=rest[name]
                key=(r.inverted()@q@r).normalized()
                keys=tracks.setdefault(name,[])
                if keys and keys[-1].dot(key)<0:key.negate()
                keys.append(key)
            for suffix,sign in [('_L',1),('_R',-1)]:
                name='UpperArm'+suffix
                direction=data['Shoulder'+suffix]@data[name]@(X*sign)
                shift=_clavicle_shift(size,sign,direction,fitted)
                shifts['Shoulder'+suffix].append(rest['Shoulder'+suffix].inverted()@Vector((shift,0,0)))
            delta=p['_motion']*size
            # Preserve sway, not travel outside the framing of the preview.
            d=math.hypot(delta.x,delta.y)
            if d>size*.30:
                distance=size*(.30+.17*math.tanh((d/size-.30)/.17))
                delta.x*=distance/d;delta.y*=distance/d
            if id=='Point':
                ankle=_right_ankle(bones,data)
                if i==0:anchor=ankle
                delta.x,delta.y=anchor.x-ankle.x,anchor.y-ankle.y
            contact=-floor(data)
            # During a somersault, the feet can be above the head. Preserve
            # the source height in flight and switch back at foot contact.
            if native and id in ('Backflip','Male_Run2Flip'):
                takeoff,landing=(16,33) if id=='Backflip' else (8,32)
                air=_smooth(takeoff,takeoff+2,i)*(1-_smooth(landing-2,landing,i))
                delta.z=contact+air*max(0.,delta.z-contact)
            else:
                delta.z=contact
            positions.append(rest['Hips'].inverted()@delta)
    action=bpy.data.actions.new('Siroino PC · Shapeweld')
    slot=action.slots.new('OBJECT',rig.name)
    anim.action=action
    anim.action_slot=slot
    layer=action.layers.new('VRMA')
    bag=layer.strips.new(type='KEYFRAME').channelbag(slot,ensure=True)
    cuts={row['end']-1 for row in shots}
    times=np.arange(1,len(positions)+1,dtype=np.float32)
    def put(name,prop,rows):
        path=rig.pose.bones[name].path_from_id(prop)
        matrix=np.array(rows,dtype=np.float32)
        for axis,values in enumerate(matrix.T):
            fc=bag.fcurves.new(path,index=axis,group_name=name)
            fc.keyframe_points.add(len(values))
            fc.keyframe_points.foreach_set('co',np.column_stack((times,values)).ravel())
            for i,key in enumerate(fc.keyframe_points):key.interpolation='CONSTANT' if i in cuts else 'LINEAR'
            fc.update()
    for name,rots in tracks.items():put(name,'rotation_quaternion',rots)
    put('Hips','location',positions)
    for name,rows in shifts.items():
        # Siroino clavicles are unconnected. Give the upper arm room over the ribcage.
        put(name,'location',rows)
    rig['preview_shots']=json.dumps(shots,ensure_ascii=False)
    scene.frame_set(1)
    bpy.context.view_layer.update()
    print('Baked',len(tracks),'bone rotations,',len(positions),'frames',shots,flush=True)
    return shots
