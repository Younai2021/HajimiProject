"""Bake six local Shapeweld VRMA previews on the original Siroino PC rig.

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

def _arm(p,out,side,suffix,s,bones,id):
    shoulder=I.slerp(p[side+'Shoulder'],.85)
    raw_u=p[side+'Shoulder']@p[side+'UpperArm']
    raw_f=raw_u@p[side+'LowerArm']
    raw_h=raw_f@p[side+'Hand']
    # Open the upper arm very slightly around the lower ribcage, preserving
    # the recorded elbow plane and allowing gestures out in front of the face.
    axis=s*X
    target=raw_u@axis
    fall=_smooth(.31,.84,-target.z)
    reach=1-_smooth(.31,.78,abs(target.y))
    direction=_spread(target,s,-1.+(1.38*fall*reach+1.32*fall*(1.-reach)))
    u=axis.rotation_difference(direction).slerp(target.rotation_difference(direction)@raw_u,.71)
    fore=raw_f@axis
    elbow=bones['UpperArm'+suffix].head_local+direction*bones['UpperArm'+suffix].length
    end=elbow+fore*bones['LowerArm'+suffix].length
    weight=_smooth(.13,.29,(bones['UpperArm'+suffix].head_local.z-end.z)/bones['Head'].head_local.z)
    weight*=1.-_smooth(.15,.34,abs(end.y)/bones['Head'].head_local.z)
    seat=_smooth(.018,.16,-p['_motion'].z) if id=='Sit_Down' else 0.
    weight=max(weight,seat,.91 if id=='Bow' else 0.)
    # Ease the fingers past the thighs as the knees fold.
    transit=seat*(1.-_smooth(.28,.46,-p['_motion'].z))
    margin=((2.86+.72*seat+1.08*transit)*bones['UpperLeg'+suffix].head_local.x*s-s*elbow.x)/bones['LowerArm'+suffix].length
    fore_goal=_spread(fore,s,-1.+weight*(1.+min(.66,margin)))
    f=fore.rotation_difference(fore_goal)@raw_f
    hand=_limit(f.inverted()@raw_h,1.16)
    lower=u.inverted()@f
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
                target=(-.065,-.009,.047,.099)[i]
                bind=(bones[n+suffix].tail_local-bones[n+suffix].head_local).normalized()
                rest=math.atan2(bind.y,s*bind.x)
                turn=target-rest+max(-.024,min(.024,.24*(lateral-(.13,.087,0,-.19)[i]))) if not j else 0.
                bend=max(-.21,min((1.10,1.34,1.)[j],flex))
            out[n+suffix]=Quaternion(Z,s*turn)@Quaternion(Y,s*bend)

def _pose(p,bones,id):
    out={}
    hip=p['hips']
    # The neck carries a large stylized head. Soften extreme bends while
    # retaining the horizontal heading and distributing the bow over the spine.
    bow=_smooth(.12,.7,(hip@DOWN).y) if id=='Bow' else 0.
    sit=_smooth(.08,.38,(hip@DOWN).y) if id=='Sit_Down' else 0.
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
        out['Foot'+suf]=lower_bind.inverted()@lower.inverted()@spread.inverted()@lower@p[side+'Foot']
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

def animate(rig,body):
    scene=bpy.context.scene
    scene.render.fps=FPS
    scene.render.fps_base=1.
    scene.frame_start=1
    scene.frame_end=sum(shot[2] for shot in SHOTS)
    scene.use_preview_range=False
    scene.timeline_markers.clear()
    rig.data.pose_position='POSE'
    anim=rig.animation_data_create()
    anim.action=None
    anim.use_nla=False
    for pb in rig.pose.bones:
        pb.rotation_mode='QUATERNION'
        pb.matrix_basis=Matrix.Identity(4)
    folder=_folder()
    bones=rig.data.bones
    rest={b.name:b.matrix_local.to_quaternion() for b in bones}
    floor=_sole(rig,body)
    size=bones['Hips'].head_local.z
    shots=[]
    positions=[]
    tracks={}
    shifts={'Shoulder_L':[],'Shoulder_R':[]}
    for id,label,count in SHOTS:
        duration,sample=_read(folder/(id+'.vrma'))
        start=len(positions)+1
        scene.timeline_markers.new(label+' | '+id,frame=start)
        shots.append(dict(id=id,name=label,start=start,end=start+count-1))
        for i in range(count):
            t=(i/float(FPS))%duration if id=='Standard_Walk' else min(i/FPS,duration)
            p=sample(t)
            data=_pose(p,bones,id)
            for name,q in data.items():
                r=rest[name]
                key=(r.inverted()@q@r).normalized()
                keys=tracks.setdefault(name,[])
                if keys and keys[-1].dot(key)<0:key.negate()
                keys.append(key)
            for suffix,sign in [('_L',1),('_R',-1)]:
                name='UpperArm'+suffix
                direction=data['Shoulder'+suffix]@data[name]@(X*sign)
                shift=sign*size*.029*_smooth(.08,.83,-direction.z)
                shifts['Shoulder'+suffix].append(rest['Shoulder'+suffix].inverted()@Vector((shift,0,0)))
            delta=p['_motion']*size
            # Preserve sway, not travel outside the framing of the preview.
            d=math.hypot(delta.x,delta.y)
            if d>size*.30:
                distance=size*(.30+.17*math.tanh((d/size-.30)/.17))
                delta.x*=distance/d;delta.y*=distance/d
            delta.z=-floor(data)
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
