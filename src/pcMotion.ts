import type {BodyPose} from './tracking/body'
import type {Behavior} from './companion'
import {Matrix4,Quaternion,Vector3,MathUtils} from 'three'
import type {decodeVrma} from './vrmaClip'
import type {IdlePose} from './naturalIdle'
import type {EmotionFrame} from './emotion'
import joints from './pcJoints.json'

export type MotionFrame={
  id:string,time:number,dt:number,cut?:boolean,stance?:number,idle?:IdlePose,
  waveTime?:number,breath?:number,external?:ReturnType<typeof decodeVrma>,emotion?:EmotionFrame
}
const {smoothstep,clamp}=MathUtils
const X=new Vector3(1,0,0),Y=new Vector3(0,1,0),Z=new Vector3(0,0,1)
const bind=joints as Record<string,(string|number)[]>
const upright=new Quaternion()

// Fitted Y-up joint heads and parents from Hajimi-Base, in the same units
// as native_export.py. Preserve the PC's extra twist bones and clavicle offsets.
function human(name:string){
  const [part,side]=name.split('_')
  if(!side)return name[0].toLowerCase()+name.slice(1)
  const key=part==='Toe'?'Toes':part==='ThumbProximal'?'ThumbMetacarpal':
    part==='ThumbIntermediate'?'ThumbProximal':part
  return (side==='L'?'left':'right')+key
}
export function pcMotion(names:string[],base:Float32Array){
  const nodes=names.map((name,i)=>{
    const [parent,x,y,z]=bind[name]
    const rest=new Vector3(+x,+y,+z)
    const index=names.indexOf(String(parent))
    if(index>=i||parent&&index===-1)throw Error('Invalid PC hierarchy '+name)
    return {name,key:human(name),index,k:i*12,rest,at:new Vector3(),world:new Quaternion(),
      shift:new Vector3(),q:new Quaternion(),from:new Quaternion(),start:new Vector3(),
      last:new Quaternion(),prior:new Vector3(),overlay:new Quaternion()}
  })
  const byName=Object.fromEntries(nodes.map(n=>[n.name,n]))
  const waving=nodes.filter(n=>n.name.endsWith('_R')&&!/Leg|Foot|Toe|Breast/.test(n.name))
  type Node=typeof nodes[number]
  const mat=new Matrix4(),v=new Vector3(),r=new Quaternion(),turn=new Quaternion()
  function read(m:Float32Array,k:number){
    return mat.set(m[k],m[k+1],m[k+2],m[k+3],m[k+4],m[k+5],m[k+6],m[k+7],
      m[k+8],m[k+9],m[k+10],m[k+11],0,0,0,1)
  }
  function unpack(m:Float32Array){
    for(const n of nodes){
      const p=nodes[n.index]
      n.at.copy(n.rest).applyMatrix4(read(m,n.k))
      n.world.setFromRotationMatrix(mat).normalize()
      n.shift.copy(n.at)
      n.q.copy(n.world)
      if(p){
        r.copy(p.world).invert()
        n.q.premultiply(r)
        n.shift.sub(p.at).applyQuaternion(r)
      }
    }
  }
  function locate(n:Node){
    const p=nodes[n.index]
    n.at.copy(n.shift)
    n.world.copy(n.q)
    if(p){
      n.at.applyQuaternion(p.world).add(p.at)
      n.world.premultiply(p.world)
    }
  }
  // Convert absolute camera directions into each parent's local frame.
  // A missing joint keeps its stance underneath the fading capture weight.
  function capture(m:Float32Array,pose:BodyPose){
    if(!pose.size)return
    unpack(m)
    for(const n of nodes){
      const target=pose.get(n.name)
      if(target){
        turn.copy(target.rotation)
        if(target.global&&n.index>=0)turn.premultiply(r.copy(nodes[n.index].world).invert())
        if(n.name.startsWith('Hand_'))turn.rotateTowards(upright,Math.max(0,turn.angleTo(upright)-1.85))
        n.q.slerp(turn,target.weight)
      }
      locate(n)
    }
    store(m)
  }
  function store(m:Float32Array){
    for(const n of nodes){
      locate(n)
      n.last.copy(n.q);n.prior.copy(n.shift)
      mat.makeRotationFromQuaternion(n.world)
      mat.setPosition(v.copy(n.rest).applyQuaternion(n.world).negate().add(n.at))
      for(let j=0;j<3;j++)for(let c=0;c<4;c++)m[n.k+4*j+c]=mat.elements[j+4*c]
    }
  }

  // VRMA has normalized local rotations in Y-up T-pose space. Use PC link
  // lengths, carry the upper chest on Chest and share roll with twist helpers.
  let lift=0
  function retarget(clip:NonNullable<MotionFrame['external']>,time:number){
    const {pose,hipsDelta,elevation}=clip.sample(time)
    for(const n of nodes){
      const p=nodes[n.index]
      n.shift.copy(n.rest)
      if(p)n.shift.sub(p.rest)
      else{
        v.copy(hipsDelta).multiplyScalar(10.6+n.rest.y)
        // The viewer walks in place. Keep weight transfer and jumps in frame.
        const length=Math.hypot(v.x,v.z)
        if(length>.9){v.x*=.9/length;v.z*=.9/length}
        v.y=clamp(elevation*(10.6+n.rest.y),-5.7,6)
        // A bent rest pose or mismatched leg proportions can float without
        // an actual jump. Use the source hips' rise as the airborne cue.
        lift=smoothstep(elevation,.025,.15)
        n.shift.add(v)
      }
      n.q.copy(pose[n.key]??upright)
      if(n.name==='Chest'&&pose.upperChest)n.q.multiply(pose.upperChest)
      if(n.name.includes('_Twist_')){
        const side=n.name.endsWith('L')?'left':'right'
        const upper=n.name.startsWith('Upper')
        const q=pose[side+(upper?'LowerArm':'Hand')]??upright
        n.q.set(q.x,0,0,q.w).normalize().slerp(upright,upper?.66:.38)
      }
      if(n.name==='Neck'||n.name==='Head')n.q.rotateTowards(upright,Math.max(0,n.q.angleTo(upright)-.89))
      if(n.name.startsWith('UpperArm_')&&!n.name.includes('Twist')){
        const sign=n.name.endsWith('L')?1:-1
        v.copy(X).multiplyScalar(sign).applyQuaternion(n.q)
        const fall=smoothstep(-v.y,.45,.94)*(1-smoothstep(Math.abs(v.z),.25,.7))
        n.q.premultiply(turn.setFromAxisAngle(Z,sign*fall*clamp(.30-sign*v.x,0,.43)))
      }
    }
  }

  // Law of cosines, using the sampled elbow/knee as pole. Keep the wrist
  // or boot orientation after changing reach. Never lengthen a limb.
  const axis=new Vector3(),pole=new Vector3(),to=new Vector3(),old=new Vector3(),endQ=new Quaternion()
  function solve(a:Node,b:Node,c:Node,target:Vector3){
    const l=b.shift.length(),h=c.shift.length()
    axis.subVectors(target,a.at)
    const reach=clamp(axis.length(),Math.abs(l-h)+1e-5,l+h-1e-5)
    if(axis.lengthSq()<1e-9)return
    axis.normalize()
    const along=(reach*reach+l*l-h*h)/(2*reach)
    pole.subVectors(b.at,a.at)
    pole.addScaledVector(axis,-pole.dot(axis))
    if(pole.lengthSq()<1e-9)return
    endQ.copy(c.world)
    to.copy(axis).multiplyScalar(along).addScaledVector(pole.normalize(),Math.sqrt(Math.max(0,l*l-along*along)))
    old.subVectors(b.at,a.at).normalize()
    turn.setFromUnitVectors(old,to.normalize())
    a.q.copy(nodes[a.index].world).invert().multiply(turn).multiply(a.world)
    locate(a);locate(b)
    old.copy(c.shift).applyQuaternion(b.world).normalize()
    to.copy(a.at).addScaledVector(axis,reach).sub(b.at).normalize()
    turn.setFromUnitVectors(old,to)
    b.q.copy(a.world).invert().multiply(turn).multiply(b.world)
    locate(b)
    c.q.copy(b.world).invert().multiply(endQ)
    locate(c)
  }
  const sides=['L','R'].map((s,i)=>{
    const sign=i?-1:1
    const skin:number[]=[]
    for(let k=0;k<base.length;k+=3)if(sign*base[k]>3.76)skin.push(k)
    const forward=new Vector3(0,.96,.28).multiplyScalar(sign)
    const normal=X.clone().multiplyScalar(sign)
    const plane=new Quaternion().setFromRotationMatrix(mat.makeBasis(forward,normal,v.crossVectors(forward,normal)))
      .premultiply(turn.setFromAxisAngle(Z,.101*sign))
    const thumb=new Quaternion().setFromAxisAngle(Z,sign*.48).multiply(turn.setFromAxisAngle(X,-.4))
    const fingers=nodes.filter(n=>n.name.endsWith('_'+s)&&/^(Index|Middle|Ring|Little|Thumb)/.test(n.name))
    return {sign,skin,plane,thumb,fingers,hip:byName['UpperLeg_'+s],knee:byName['LowerLeg_'+s],foot:byName['Foot_'+s],
      arm:byName['UpperArm_'+s],elbow:byName['LowerArm_'+s],hand:byName['Hand_'+s],palm:new Vector3()}
  })
  const goal=new Vector3()
  // Aim the wrists in the PC's Y-up space. Preserve the two arm lengths
  // and elbow plane, then rotate the palm around the solved wrist.
  const across=new Vector3(),palmUp=new Vector3(),finger=new Vector3(),lateral=new Vector3()
  const targetPalm=new Quaternion(),upper=new Quaternion(),lower=new Quaternion()
  function reach(b:Behavior){
    const {kind,t,gain:g,side}=b
    for(const {sign:s,arm,elbow,hand,fingers} of sides){
      if(s!==side&&kind!=='伸懒腰')continue
      const beat=Math.sin(5.6*t)
      let curl=.11,front=.95,out=.15,rise=1,z=-.22,back=.32
      switch(kind){
        case '整理刘海':
          goal.set(s*(.72+.16*beat),-.37+.09*beat,1.58)
          out=-.45+.12*beat;z=-.34;break
        case '拨头发':
          goal.set(s*(1.45+.16*beat),-.64+.27*beat,1.03)
          out=-.52;z=-.44;back=.82;break
        case '摸猫耳':
          goal.set(s*1.335,.31+.084*beat,.704)
          out=-.57;z=-.54;back=.75;break
        case '调整发夹':
          goal.set(s*(1.37+.044*beat),-.36+.048*beat,1.26)
          out=-.56;z=-.42;curl=.16;break
        case '揉眼睛':
          goal.set(s*(.73+.065*beat),-.61+.055*Math.cos(t*5.6),1.25)
          out=-.58;z=-.48;curl=.81;break
        case '打哈欠':
          goal.set(s*.61,-1.06,1.93)
          out=-.73;z=-.94;curl=.24;break
        case '挥手问候':
          goal.set(s*(1.84+.12*beat),-.64,.92)
          front=-1;back=.04;out=.28+.51*Math.sin(t*9);z=.03;curl=.01;break
        case '伸懒腰':
          goal.set(s*(2.43+.12*Math.sin(t*2)),.86,1.19)
          front=-1;out=.43;back=.12;z=-.02;curl=.049;break
        case '玩尾巴':
          goal.set(-2.55,-3.4+.1*beat,.89)
          rise=-1;out=.48;z=-.54;back=.11;curl=.18;break
        default:continue
      }
      // The swept arc brings the wide cuffs in front of the side locks
      // before the fingers move inward to the face.
      locate(arm);locate(elbow);locate(hand)
      const l=elbow.shift.length(),h=hand.shift.length()
      const play=kind==='玩尾巴'
      axis.subVectors(goal,arm.at)
      const reach=clamp(axis.length(),Math.abs(l-h)+.01,l+h-.01)
      axis.normalize()
      const along=(reach*reach+l*l-h*h)/(2*reach)
      pole.set(s*(play?.29:1),-.66,play?-.55:.43)
      pole.addScaledVector(axis,-pole.dot(axis)).normalize()
      to.copy(axis).multiplyScalar(along).addScaledVector(pole,Math.sqrt(Math.max(0,l*l-along*along)))
      old.copy(axis).multiplyScalar(reach).sub(to).normalize()
      to.normalize()
      // +Z points toward the wrist in the bent arm's local frame.
      across.crossVectors(old,to).normalize().multiplyScalar(s)
      finger.copy(to).multiplyScalar(s)
      lateral.crossVectors(finger,across)
      upper.setFromRotationMatrix(mat.makeBasis(finger,across,lateral))
      finger.copy(old).multiplyScalar(s)
      lateral.crossVectors(finger,across)
      lower.setFromRotationMatrix(mat.makeBasis(finger,across,lateral))
      finger.set(out*s,rise,z).normalize().multiplyScalar(s)
      palmUp.set(s*back,0,front)
      lateral.crossVectors(finger,palmUp).normalize()
      palmUp.crossVectors(lateral,finger)
      targetPalm.setFromRotationMatrix(mat.makeBasis(finger,palmUp,lateral))
      targetPalm.premultiply(r.copy(lower).invert())
      lower.premultiply(r.copy(upper).invert())
      upper.premultiply(r.copy(nodes[arm.index].world).invert())
      arm.q.slerp(upper,g)
      elbow.q.slerp(lower,g)
      hand.q.slerp(targetPalm,g)
      for(const n of fingers)if(!n.name.startsWith('Thumb')){
        const bend=kind==='调整发夹'&&n.name.startsWith('Index')?.045:curl
        n.q.slerp(r.setFromAxisAngle(Z,-s*bend),g)
      }
    }
  }
  let clap=0,blend=1
  function contact(id:string,time:number){
    if(id!=='Clap'&&id!=='Standard_Walk')return
    for(const n of nodes)locate(n)
    if(id==='Clap'){
      for(const {sign,hand,palm} of sides)palm.set(sign*3.99,-1.54,-.062).sub(hand.rest).applyQuaternion(hand.world).add(hand.at)
      const [a,b]=sides
      const engage=1-smoothstep(a.palm.distanceTo(b.palm),1.04,2.24)
      // The high clap lifts the flared cuffs into the temple locks. Ease the
      // palms below the chin throughout the approach, even while separated.
      const ceiling=-1.1,soft=.18
      if(!engage&&Math.max(a.palm.y,b.palm.y)<=ceiling-soft)return
      clap=engage
      for(const {arm,elbow,hand,sign,plane,thumb,fingers,palm} of sides){
        hand.world.slerp(plane,engage)
        for(const n of fingers)n.q.slerp(n.name.startsWith('ThumbProximal')?thumb:upright,engage)
        goal.lerpVectors(a.palm,b.palm,.5)
        // Allow for the cuffs near the face, releasing the extra reach as
        // the hands sweep out in front of the torso on the last beat.
        goal.y-=.16
        goal.z+=.16*(1-smoothstep(goal.z,2.34,2.47))
        const rise=MathUtils.lerp(palm.y,goal.y,engage)-ceiling
        goal.x+=sign*.075
        v.set(sign*3.99,-1.54,-.062).sub(hand.rest).applyQuaternion(hand.world)
        goal.sub(v).lerp(hand.at,1-engage)
        goal.y-=rise>=soft?rise:Math.max(0,rise+soft)**2/(4*soft)
        solve(arm,elbow,hand,goal)
      }
    }else{
      // Correct lateral skid during support, preserving the treadmill's
      // intentional fore/aft travel and the swing foot's heel-to-toe roll.
      for(const {hip,knee,foot,sign} of sides){
        const height=(z:number)=>v.set(.43*sign,-10.6,z).sub(foot.rest).applyQuaternion(foot.world).y+foot.at.y
        const y=Math.min(height(-.24),height(.64))
        const plant=1-smoothstep(y,-10.50,-10.06)
        // The 28-frame walk reaches support near frames 0 and 15. Ease
        // laterally through the swing *before* the heel reaches the floor.
        const phase=(time*24+(sign>0?13:28))%28
        const support=1-smoothstep(Math.min(phase,28-phase),6.6,12.8)
        if(!plant&&!support)continue
        goal.copy(foot.at)
        goal.x+=support*clamp(sign*.66-foot.at.x,-.88,.88)
        goal.y+=plant*clamp(-10.6-y,-.055,.055)
        solve(hip,knee,foot,goal)
      }
    }
  }
  // Fingertips extend past the wrist marker. Measure both actual skinned
  // envelopes and finish the reach on their separating plane.
  function finishHands(m:Float32Array,coords:Float32Array){
    if(!clap)return false
    let gap=0
    for(const {skin,sign} of sides){
      let nearest=Infinity
      for(const k of skin)nearest=Math.min(nearest,sign*coords[k])
      gap+=nearest
    }
    const delta=clamp((.009-gap)*.5,-.17,.35)
    for(const {arm,elbow,hand,sign} of sides){
      goal.copy(hand.at)
      goal.x+=sign*delta*(delta>0?blend:clap)
      solve(arm,elbow,hand,goal)
    }
    store(m)
    return true
  }
  let previous:string|MotionFrame['external'],elapsed=1,lastTime=0,weight=0,changed=false
  function reset(){previous=undefined;weight=0;elapsed=1}
  function update(m:Float32Array,frame:MotionFrame,wave?:Float32Array){
    const {external,time,id,cut,dt}=frame
    const key=external??id
    changed=false
    if(cut||previous===undefined)reset()
    else if(previous!==key||time<lastTime-.12&&id!=='Standard_Walk'){
      for(const n of nodes){n.from.copy(n.last);n.start.copy(n.prior)}
      changed=true;elapsed=0
    }
    previous=key;lastTime=time
    if(external)retarget(external,time)
    else unpack(m)
    if(frame.breath){
      const amount=frame.breath
      byName.Chest.shift.y+=.018*amount
      byName.Chest.q.multiply(turn.setFromAxisAngle(X,-.0055*amount))
      byName.Neck.shift.y+=.006*amount
      for(const {arm} of sides)arm.shift.y+=.009*amount
      byName.Head.q.multiply(turn.setFromAxisAngle(X,.009*amount))
    }
    // Rotate above the planted hips. A bow, locomotion, tracking or an
    // authored clip owns the torso and never inherits an idle lean.
    if(frame.emotion&&frame.stance&&!external){
      const {lean,sway}=frame.emotion
      for(const [joint,share] of [[byName.Spine,.57],[byName.Chest,.43]] as const){
        const gain=frame.stance*share
        joint.q.multiply(turn.setFromAxisAngle(X,lean*gain))
        joint.q.multiply(turn.setFromAxisAngle(Z,sway*gain))
      }
    }
    const behavior=frame.emotion?.behavior
    if(behavior&&frame.stance&&!external){
      if(behavior.kind.includes('尾巴')&&!behavior.count){
        byName.Chest.q.multiply(turn.setFromAxisAngle(Y,-.22*behavior.gain))
      }
      for(const n of nodes)locate(n)
      reach(behavior)
    }
    if(wave){
      for(const n of waving){
        r.setFromRotationMatrix(read(wave,nodes[n.index].k)).normalize().invert()
        n.overlay.setFromRotationMatrix(read(wave,n.k)).normalize().premultiply(r)
      }
    }
    if(cut)weight=wave?1:0
    else weight=clamp(weight+(wave?dt*4.8:-dt*4.8),0,1)
    if(weight&&id==='Standard_Walk')for(const n of waving)n.q.slerp(n.overlay,smoothstep(weight,0,1))
    clap=0
    if(!external)contact(id,time)
    elapsed+=dt
    const amount=smoothstep(elapsed,0,.32)
    blend=amount
    clap*=amount
    if(amount<1)for(const n of nodes){
      n.q.slerp(n.from,1-amount)
      n.shift.lerp(n.start,1-amount)
    }
    store(m)
    return amount
  }
  return {update,reset,capture,finishHands,get changed(){return changed},get lift(){return lift}}
}
