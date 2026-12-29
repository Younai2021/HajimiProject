import * as T from 'three'
import {terminalJoint} from './hdRig'
import {meshParts} from './parts'
import {standingFinger} from './pcStance'

export const handModes=['natural','fist','open','soft'] as const
export type HandMode=typeof handModes[number]
export type Side='L'|'R'
const fingers=['Index','Middle','Ring','Little','Thumb']
const segments=['Proximal','Intermediate','Distal']
const smooth=T.MathUtils.smoothstep

// Joint rotations are expressed in the original T pose, palm down, fingers
// along +X. Roll the thumb across the palm rather than folding it like a digit.
function pose(mode:HandMode,i:number,j:number,s:number){
  const fist=mode==='fist',spread=mode==='open'
  if(i===4){
    // Oppose the thumb across the folded index and middle phalanges.
    // The tip travels inwards only after the other digits have curled.
    const [roll,turn,bend]=(fist?[[.43,-.322,-.111],[0,1.125,.404],[0,.691,.057]]:
      spread?[[0,-.18,-.09],[0,-.045,.01],[0,.04,.04]]:
      [[.19,.03,.03],[0,.15,.09],[0,.24,.12]])[j]
    return new T.Quaternion().setFromEuler(new T.Euler(roll,s*turn,-s*bend,'XYZ'))
  }
  const fan=(spread?[-.145,-.04,.08,.235]:fist?[-.023,-.006,.046,.098]:[-.06,-.013,.047,.125])[i]
  const curl=(spread?[[.006,.026,.018],[.012,.02,.017],[.024,.047,.031],[.04,.06,.044]]:
    fist?[[1.17,1.42,.99],[1.20,1.44,1.01],[1.18,1.45,1.05],[1.04,1.42,1.11]]:
    [[.24,.35,.19],[.29,.43,.25],[.36,.54,.31],[.44,.59,.37]])[i][j]
  const rest=[.071,.012,-.026,-.015][i]
  return new T.Quaternion().setFromEuler(new T.Euler(0,s*(j?0:fan),-s*curl,'YXZ'))
    .multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0),j?0:-s*rest))
}

function hand(side:Side){
  const sign=side==='L'?1:-1
  const joints=Array.from({length:15},(_,k)=>{
    const digit=Math.floor(k/3),segment=k%3
    const goals=handModes.map(mode=>pose(mode,digit,segment,sign))
    return {digit,segment,goals,q:new T.Quaternion(),from:new T.Quaternion(),weight:0,start:0}
  })
  // A side waypoint keeps the thumb clear until the fingers have curled.
  const clearance=new T.Quaternion().setFromEuler(new T.Euler(.145,-sign*.68,-sign*.26))
  const tucked=new T.Quaternion().setFromEuler(new T.Euler(0,sign*.50,-sign*.135))
  let mode:HandMode='natural',elapsed=1,version=0,releasing=false
  function play(next:HandMode){
    if(next===mode)return
    for(const j of joints){j.from.copy(j.q);j.start=j.weight}
    // A cancelled curl should not send a still-resting thumb on a detour.
    releasing=mode==='fist'&&joints[12].weight>0
    mode=next;elapsed=0
  }
  function update(dt:number){
    if(elapsed>=.75||dt<=0)return
    elapsed+=dt;version++
    const closing=mode==='fist'||mode==='soft'
    const index=handModes.indexOf(mode)
    for(const j of joints){
      const thumb=j.digit===4
      const goal=j.goals[index]
      if(thumb&&(mode==='fist'||releasing)){
        const open=j.segment===0?clearance:j.segment===1?tucked:j.goals[2]
        const into=j.start?smooth(elapsed,0,.25):smooth(elapsed,.2,.39)
        const out=smooth(elapsed,j.start?.32:.39,.70)
        j.q.copy(j.start?j.from:open).slerp(open,into).slerp(goal,out)
        j.weight=j.start+(1-j.start)*into
        if(mode==='natural')j.weight*=1-out
        continue
      }
      const delay=thumb?(closing?.32:0):
        (releasing?.20:0)+.018*(closing?3-j.digit:j.digit)+j.segment*.026
      const t=smooth(elapsed,delay,delay+(mode==='fist'?.39:.32))
      if(mode==='natural'){
        j.weight=j.start*(1-t)
        j.q.copy(j.from)
      }else{
        j.weight=j.start+(1-j.start)*t
        j.q.copy(j.start?j.from:goal).slerp(goal,t)
      }
    }
  }
  return {side,sign,joints,play,update,get mode(){return mode},get version(){return version},
    get moving(){return elapsed<.75},get active(){return joints.some(j=>j.weight>0)}}
}

export function handControls(){
  const L=hand('L'),R=hand('R')
  return {L,R,update(dt:number){L.update(dt);R.update(dt)},
    reset(){L.play('natural');R.play('natural');L.update(1);R.update(1)},
    get moving(){return L.moving||R.moving},get version(){return L.version+R.version}}
}
export type HandControls=ReturnType<typeof handControls>

// Proximal, middle and terminal pivots from the original Siroino PC rig in
// Y-up model space. The fitting pass translates and uniformly scales the hand.
const pivots=[
  [4.813918,-1.499249,.110863],[5.073282,-1.523317,.092549],[5.22588,-1.538163,.081855],
  [4.80593,-1.467873,-.03573],[5.10381,-1.493932,-.039247],[5.274534,-1.508418,-.041301],
  [4.779848,-1.483384,-.159046],[5.050734,-1.508117,-.152137],[5.213571,-1.522975,-.147985],
  [4.733963,-1.501142,-.265744],[4.950758,-1.516118,-.262523],[5.067683,-1.525298,-.260656],
  [4.387729,-1.626369,.030621],[4.582548,-1.724306,.247469],[4.740456,-1.761453,.31089]
]

export function pcFingers(controls:HandControls,names:string[],base:Float32Array,original:Float32Array){
  const rigs=[controls.L,controls.R].map(h=>{
    const point=(src:Float32Array,n:number)=>new T.Vector3().fromArray(src,3*(n+(h.sign<0?4252:0)))
    const wrist=point(original,1158),fit=point(base,1158)
    const scale=fit.distanceTo(point(base,961))/wrist.distanceTo(point(original,961))
    const hinges=h.joints.map((j,k)=>{
      const p=new T.Vector3().fromArray(pivots[k]);p.x*=h.sign
      const id=names.indexOf(fingers[j.digit]+segments[j.segment]+'_'+h.side)
      const relaxed=standingFinger(j.digit,j.segment,h.sign)
      return {j,id,p,fit:p.clone().sub(wrist).multiplyScalar(scale).add(fit),relaxed}
    })
    return {h,hinges,hand:names.indexOf('Hand_'+h.side)}
  })
  const source=new T.Matrix4(),parent=new T.Matrix4(),current=new T.Matrix4(),target=new T.Matrix4()
  const q=new T.Quaternion(),goal=new T.Quaternion(),v=new T.Vector3()
  function read(m:Float32Array,id:number,out:T.Matrix4){
    const k=id*12
    out.set(m[k],m[k+1],m[k+2],m[k+3],m[k+4],m[k+5],m[k+6],m[k+7],m[k+8],m[k+9],m[k+10],m[k+11],0,0,0,1)
  }
  return (m:Float32Array,raw:boolean,stance=0,reference=m)=>{
    for(const {h,hinges,hand} of rigs){
      if(!stance&&!h.active)continue
      for(const {j,id,p,fit,relaxed} of hinges){
        if(!j.segment){read(reference,hand,source);read(m,hand,parent)}
        read(reference,id,current)
        // Recover the clip's relative rotation before overriding its matrix.
        target.copy(source).invert().multiply(current)
        source.copy(current)
        q.setFromRotationMatrix(target).normalize()
        if(stance){
          // Preserve the thumb's native opposition. Manual gestures always
          // override the illustrated shape and release to it independently.
          goal.copy(relaxed)
          if(j.digit===4)goal.multiply(q)
          q.slerp(goal,stance)
        }
        q.slerp(j.q,j.weight)
        const pivot=raw?p:fit
        target.makeRotationFromQuaternion(q)
        target.setPosition(v.copy(pivot).applyQuaternion(q).negate().add(pivot))
        parent.multiply(target)
        for(let r=0;r<3;r++)for(let c=0;c<4;c++)m[id*12+4*r+c]=parent.elements[r+4*c]
      }
    }
  }
}

// Convert the same gesture to the mirrored local palm frames of the outfit.
// Restore all three phalanges before the next library or procedural sample.
export function dressedFingers(model:T.Group,controls:HandControls){
  const parts=meshParts(model)
  const bindings=[controls.L,controls.R].flatMap(h=>{
    const mesh=parts.get('Arm.'+h.side) as T.SkinnedMesh
    const bones=mesh.skeleton.bones
    const grip=new T.Quaternion().fromArray(mesh.userData.grip.palm)
    const frame=new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(
      new T.Vector3(0,0,-1),new T.Vector3(-1,0,0),new T.Vector3(0,1,0)))
    const inv=frame.clone().invert(),ungrip=grip.clone().invert()
    return h.joints.map(j=>{
      const mid=bones[10+j.digit]
      const bone=j.segment===0?bones[5+j.digit]:j.segment===1?mid:terminalJoint(mid)!
      const axis=mid.position.clone().applyQuaternion(ungrip)
      const fan=Math.atan2(axis.x,-axis.y)
      const adjust=new T.Quaternion().setFromAxisAngle(new T.Vector3(0,0,1),fan)
      const before=grip.clone(),after=ungrip.clone()
      if(j.digit!==4){
        if(j.segment)before.multiply(adjust)
        after.premultiply(adjust.clone().invert())
      }
      before.multiply(inv);after.premultiply(frame)
      return {h,j,bone,before,after,saved:new T.Quaternion(),changed:false}
    })
  })
  const q=new T.Quaternion(),identity=new T.Quaternion()
  return {
    restore(){for(const b of bindings)if(b.changed){b.bone.quaternion.copy(b.saved);b.changed=false}},
    apply(){
      for(const b of bindings){
        const {h,j,bone,before,after}=b
        if(!j.weight||!bone)continue
        b.saved.copy(bone.quaternion);b.changed=true
        q.set(j.q.x,h.sign*j.q.y,h.sign*j.q.z,j.q.w)
        // The outfit thumb has a longer reach across the index fingertip.
        if(j.digit===4&&j.segment===1)q.slerp(identity,.5)
        q.premultiply(before).multiply(after)
        bone.quaternion.slerp(q,j.weight)
      }
    }
  }
}
