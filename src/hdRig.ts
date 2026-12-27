import { Bone, MathUtils, Mesh, Quaternion, SkinnedMesh, Vector3 } from 'three'
import {outfitFor} from './outfit'

const {clamp,smoothstep,DEG2RAD}=MathUtils
const identity=new Quaternion()
const up=new Vector3(0,1,0)

export function terminalJoint(bone:Bone){
  return bone.children.find((child):child is Bone=>!!(child as Bone).isBone)
}

// Match the local SWING_TWIST_X driver on the authored Blender joints.
// Both thigh and shin have X as the hinge axis. Roll and side kicks must
// not engage the front knee bulge or the seated fold by themselves.
function bendX(q:Quaternion){
  return 2*Math.atan2(q.w<0?-q.x:q.x,Math.abs(q.w))
}

export function jointCorrectives(parts:Map<string,Mesh>){
  const body=parts.get('Body')!
  const keys=body.morphTargetDictionary!,values=body.morphTargetInfluences!
  const drive=(side:string)=>{
    const bend=keys['KneeFlex.'+side],lift=keys['HipFlex.'+side]
    const fold=keys['KneeFold.'+side],tuck=keys['HipFold.'+side]
    if(bend===undefined&&lift===undefined)return
    const [thigh,knee]=(parts.get('Leg.'+side) as SkinnedMesh).skeleton.bones
    return ()=>{
      const angle=bendX(knee.quaternion),raise=-bendX(thigh.quaternion)
      if(bend!==undefined)values[bend]=smoothstep(angle,20*DEG2RAD,95*DEG2RAD)
      if(fold!==undefined)values[fold]=smoothstep(angle,78*DEG2RAD,113*DEG2RAD)
      if(lift!==undefined)values[lift]=smoothstep(raise,25*DEG2RAD,90*DEG2RAD)
      if(tuck!==undefined)values[tuck]=smoothstep(raise,82*DEG2RAD,115*DEG2RAD)
    }
  }
  const left=drive('L'),right=drive('R')
  return ()=>{left?.();right?.()}
}

// In a rigid platform boot the metatarsals are held still. For the unshod
// model, cache each sole vertex relative to the ankle and its weighted
// displacement relative to the ball. This evaluates the same two-bone skin
// used by the GPU without uploading, reading back or reskinning the avatar.
const soles=new WeakMap<Bone,ReturnType<typeof measureFoot>>()

export function barefootContact(body:SkinnedMesh|undefined,foot:Bone,ankle:Vector3,s:number){
  if(!soles.has(foot))soles.set(foot,measureFoot(body,foot,ankle,s))
  return soles.get(foot)
}

function measureFoot(body:SkinnedMesh|undefined,foot:Bone,ankle:Vector3,s:number){
  const toe=terminalJoint(foot)
  if(!toe||!body)return
  const {position:p,skinIndex,skinWeight}=body.geometry.attributes
  const key=body.morphTargetDictionary!['自然体']
  const natural=body.geometry.morphAttributes.position[key]
  const toeIndex=body.skeleton.bones.indexOf(toe)
  const footIndex=body.skeleton.bones.indexOf(foot)
  if(toeIndex<0||footIndex<0)throw Error('Missing sole weights on the independent body')
  const sole:number[]=[]
  const pads=[-1,-1],cost=[Infinity,Infinity],pivots=[Infinity,-Infinity]
  for(let i=0;i<p.count;i++){
    if(p.getY(i)>ankle.y||s*p.getX(i)<0)continue
    let weight=0,heel=0
    for(let j=0;j<4;j++){
      const index=skinIndex.getComponent(i,j)
      if(index===toeIndex)weight+=skinWeight.getComponent(i,j)
      if(index===footIndex)heel+=skinWeight.getComponent(i,j)
    }
    if(weight+heel<.99999)continue
    const x=p.getX(i)+natural.getX(i)-ankle.x
    const y=p.getY(i)+natural.getY(i)-ankle.y
    const z=p.getZ(i)+natural.getZ(i)-ankle.z
    if(y+ankle.y< -10.599){
      const pad=z<.3?0:1
      pivots[pad]=pad?Math.max(pivots[pad],z):Math.min(pivots[pad],z)
      const dist=Math.hypot(x,z-(pad?.56:0))
      if(dist<cost[pad]){cost[pad]=dist;pads[pad]=i}
    }
    sole.push(x,y,z,weight*(x-s*toe.position.x),weight*(y-toe.position.y),weight*(z-toe.position.z))
  }
  if(pads.includes(-1))throw Error('Missing contact patch')
  const patch=Float32Array.from(sole)
  const v=new Vector3(),q=new Quaternion()
  const active=()=>body.morphTargetInfluences![key]>.5||!outfitFor(body).shoes
  function height(x:number,y:number,z:number){
    const a=toe!.quaternion
    q.set(a.x,s*a.y,s*a.z,a.w).invert()
    v.set(x,y,z).applyQuaternion(q)
    const dx=v.x-x,dy=v.y-y,dz=v.z-z
    let low=Infinity
    for(let i=0;i<patch.length;i+=6){
      low=Math.min(low,x*patch[i]+y*patch[i+1]+z*patch[i+2]+
        dx*patch[i+3]+dy*patch[i+4]+dz*patch[i+5])
    }
    return low
  }
  function pose(rotation:Quaternion|undefined,weight:number){
    const out=toe!.quaternion.identity()
    if(!rotation||!active())return
    // Reflect the axial vector in the right leg's frame. Keep ordinary
    // recorded flexion intact and cap hyperextension on acrobatic clips.
    q.set(rotation.x,s*rotation.y,s*rotation.z,rotation.w)
    const angle=q.angleTo(identity)
    out.slerp(q,weight*clamp(65*DEG2RAD/Math.max(angle,1e-6),0,1))
  }
  return {height,active,pose,pads,pivots}
}

// Preserve the established torso hierarchy. Fit its long axis to the chord
// through lumbar, chest and upper-chest segments. Retain the original twist
// and restore the residual pitch and roll above the neck. A short arc limit
// keeps the neckline, shoulder sockets and hand-to-face poses registered.
export function spineFit(){
  const spine=new Quaternion(),swing=new Quaternion(),residual=new Quaternion()
  const axis=new Vector3(),chord=new Vector3()
  return (pose:Record<string,Quaternion>,target:Quaternion,weight:number)=>{
    spine.copy(pose.spine??identity)
    chord.copy(up).applyQuaternion(spine).multiplyScalar(.43)
    spine.multiply(pose.chest??identity)
    chord.addScaledVector(axis.copy(up).applyQuaternion(spine),.35)
    spine.multiply(pose.upperChest??identity)
    chord.addScaledVector(axis.copy(up).applyQuaternion(spine),.22).normalize()
    axis.copy(up).applyQuaternion(spine)
    swing.setFromUnitVectors(axis,chord)
    const angle=swing.angleTo(identity)
    const scale=.55/Math.max(1,angle/(6*DEG2RAD))
    swing.slerp(identity,1-scale)
    residual.copy(target).premultiply(swing).invert().multiply(target)
    target.premultiply(swing)
    return residual.slerp(identity,1-weight)
  }
}

// The source hand is nearly parallel. Hajimi's little and ring fingers fan
// out in the bind pose. Resolve each hinge in its own ray before applying
// curl, otherwise the fingertips cut through their neighbours when flexed.
export function digitFit(joint:Bone,grip:Quaternion,index:number){
  const inverse=grip.clone().invert()
  const ray=joint.position.clone().applyQuaternion(inverse)
  const fan=Math.atan2(ray.x,-ray.y)
  const z=new Vector3(0,0,1),x=new Vector3(1,0,0)
  const release=new Quaternion().setFromAxisAngle(z,-fan).multiply(inverse)
  const hinge=new Quaternion(),source=new Quaternion()
  const base=[-.074,.015,.091,.192][index]
  const centre=[.13,.087,0,-.19][index]
  return (rotation:Quaternion,segment:number)=>{
    source.copy(inverse).multiply(rotation).multiply(grip)
    if(index===4){
      // The thumb opens across the palm. Keep its base out of the web
      // between thumb and index while retaining flexion at both knuckles.
      const radial=2*Math.atan2(source.w<0?-source.z:source.z,Math.abs(source.w))
      const bend=bendX(source)
      const turn=segment===0?clamp(radial*.38,-.23,.118):clamp(radial*.55,-.24,.24)
      const fold=segment===0?clamp(.13+.34*bend,-.028,.29):clamp(.41*bend,-.16,.21)
      return rotation.copy(grip).multiply(hinge.setFromAxisAngle(z,turn))
        .multiply(hinge.setFromAxisAngle(x,fold)).multiply(inverse)
    }
    const radial=2*Math.atan2(source.w<0?-source.z:source.z,Math.abs(source.w))
    const range=segment===0?1.08:segment===1?1.36:1.05
    const fold=clamp(bendX(source),-.22,range)
    const spread=segment===0?base+clamp(.32*(radial-centre),-.034,.034):fan
    return rotation.copy(grip).multiply(hinge.setFromAxisAngle(z,spread))
      .multiply(hinge.setFromAxisAngle(x,fold)).multiply(release)
  }
}

// Redirect the most extreme lateral wrist poses before the two skin rings
// at the thumb pad fold over. Preserve ordinary flexion and forearm twist.
export function wristFit(grip:Quaternion){
  const inverse=grip.clone().invert()
  const z=new Vector3(0,0,1).applyQuaternion(grip),q=new Quaternion()
  return (wrist:Quaternion)=>{
    q.copy(inverse).multiply(wrist).multiply(grip)
    const angle=2*Math.atan2(q.w<0?-q.z:q.z,Math.abs(q.w))
    const over=Math.abs(angle)-32*DEG2RAD
    if(over<=0)return
    const margin=12*DEG2RAD
    const excess=over-margin*Math.tanh(over/margin)
    wrist.premultiply(q.setFromAxisAngle(z,-Math.sign(angle)*excess))
  }
}
