import * as T from 'three'
import {barefootContact} from './hdRig'

// Character-space angles fitted to the full-body drawing at 90 px/unit.
// The pose rotates with the model, independently of the viewing angle.
const rotation=(x:number,y:number,z:number,order:T.EulerOrder='YXZ')=>
  new T.Quaternion().setFromEuler(new T.Euler(x,y,z,order))
const hipTurn=rotation(-.211,-.525,.053)
const chestTurn=rotation(-.363,-.538,-.010)
const gazeTurn=rotation(-.132,-.084,.338,'ZYX')
const beltTarget=new T.Vector3(-.217,-2.961,0)
const toSpine=hipTurn.clone().invert().multiply(chestTurn)
const toHead=chestTurn.clone().invert().multiply(gazeTurn)

const vec=(x=0,y=0,z=0)=>new T.Vector3(x,y,z)
const ground=-10.6
const direction=vec(1,0,0)
const mirror=(q:T.Quaternion,s:number)=>q.set(q.x,s*q.y,s*q.z,q.w)

// A roll changes which part of the outsole touches down. Measure the
// rigid sole once, then interpolate its clearance rather than ankle height.
function supportHeight(mesh:T.SkinnedMesh,s:number,ankle:T.Vector3,body?:T.SkinnedMesh){
  const bare=barefootContact(body,mesh.skeleton.bones[2],ankle.clone().add(mesh.parent!.position),s)
  const p=mesh.geometry.getAttribute('position')
  const sole:number[]=[]
  let bottom=Infinity
  for(let i=0;i<p.count;i++)bottom=Math.min(bottom,p.getY(i))
  // A banked shoe rolls onto the curved rim before touching its flat pads.
  for(let i=0;i<p.count;i++)if(p.getY(i)<bottom+.25){
    sole.push(s*(p.getX(i)-ankle.x),p.getY(i)-ankle.y,p.getZ(i)-ankle.z)
  }
  return (q:T.Quaternion)=>{
    const x=2*(q.x*q.y+q.w*q.z),y=1-2*(q.x*q.x+q.z*q.z),z=2*(q.y*q.z-q.w*q.x)
    if(bare?.active())return -bare.height(x,y,z)
    let min=Infinity
    for(let i=0;i<sole.length;i+=3)min=Math.min(min,x*sole[i]+y*sole[i+1]+z*sole[i+2])
    return -min
  }
}

// The skinned meshes mirror the left and right legs in local X. Solve in
// the model frame, then reflect each quaternion into its bone's bind frame.
function planted(model:T.Group,s:number){
  const right=s<0
  const part=model.getObjectByName(right?'右腿':'左腿')!
  const mesh=part.children.find((o):o is T.SkinnedMesh=>o instanceof T.SkinnedMesh)!
  const [hip,knee,ankle]=mesh.skeleton.bones
  const detail=mesh.morphTargetDictionary?.['指星']
  const top=hip.position.clone(),upper=knee.position.clone(),lower=ankle.position.clone()
  const a=upper.length(),b=lower.length()
  const neutralA=Math.atan2(upper.z,-upper.y),neutralB=Math.atan2(lower.z,-lower.y)
  const target=right?vec(-.277,-9.54,-.18):vec(.802,-8.228,.97)
  const shoe=right?rotation(0,.061,0):rotation(.70,-.306,.315)
  const sole=supportHeight(mesh,s,top.clone().add(upper).add(lower),model.getObjectByName('素体') as T.SkinnedMesh)
  const soleY=right?ground:target.y-sole(shoe)
  const turn=right ? -.524 : -.697
  const pole=vec(Math.sin(turn),0,Math.cos(turn))
  const twist=lower.clone().normalize().negate()
  const base=vec(),tip=vec(),delta=vec(),across=vec(),up=vec(),front=vec()
  const frame=new T.Matrix4()
  const thigh=new T.Quaternion(),shin=new T.Quaternion(),foot=new T.Quaternion()
  const hinge=new T.Quaternion()
  return (w:number,pelvis:T.Object3D,rest:T.Vector3)=>{
    if(detail!==undefined)mesh.morphTargetInfluences![detail]=w
    hip.position.copy(top)
    if(!w)return 0
    // Recover the current gait before applying the new pelvis transform.
    mirror(thigh.copy(hip.quaternion),s)
    shin.multiplyQuaternions(thigh,mirror(hinge.copy(knee.quaternion),s))
    foot.multiplyQuaternions(shin,mirror(hinge.copy(ankle.quaternion),s))
    base.copy(top).add(part.position).add(rest)
    tip.copy(upper).applyQuaternion(thigh).add(base)
    tip.add(delta.copy(lower).applyQuaternion(shin))
    // Delay the toe point while this leg is still carrying weight.
    const ease=right ? w : w*(.281+.719*w*(2-w))
    const height=T.MathUtils.lerp(tip.y-sole(foot),soleY,ease)
    foot.slerp(shoe,ease)
    tip.lerp(target,w)
    tip.y=height+sole(foot)
    // The pelvis tips over the support side. Slide the hip sockets under
    // the skirt, keeping the original thigh and shin lengths throughout.
    hip.position.y-=w*(right ? .211 : -.051)
    hip.position.z=top.z-w*(right ? .055 : .14)
    base.copy(hip.position).add(part.position).applyQuaternion(pelvis.quaternion).add(pelvis.position)
    up.subVectors(base,tip)
    const d=Math.min(a+b,up.length())
    up.normalize()
    front.set(0,Math.sin(neutralA),Math.cos(neutralA)).applyQuaternion(thigh).lerp(pole,w)
    across.crossVectors(up,front).normalize()
    front.crossVectors(across,up).normalize()
    // Project each femur onto the hip-to-ankle axis and swing the knee
    // toward the chosen pole. A final twist follows the foot at the cuff.
    const along=(a*a-b*b+d*d)/(2*d)
    const bend=Math.sqrt(Math.max(0,a*a-along*along))
    frame.makeBasis(across,up,front)
    thigh.setFromRotationMatrix(frame)
    shin.copy(thigh).multiply(hinge.setFromAxisAngle(direction,neutralB+Math.atan2(bend,d-along)))
    shin.multiply(hinge.setFromAxisAngle(twist,w*(right ? .379 : .478)))
    thigh.multiply(hinge.setFromAxisAngle(direction,neutralA-Math.atan2(bend,along)))
    mirror(hip.quaternion.copy(pelvis.quaternion).invert().multiply(thigh),s)
    mirror(knee.quaternion.copy(thigh).invert().multiply(shin),s)
    mirror(ankle.quaternion.copy(shin).invert().multiply(foot),s)
    return height-ground
  }
}

// Garment shape keys use this same body transform in reverse at full weight.
export function illustrationBelt(){
  const origin=vec().copy(beltTarget).sub(vec(0,-3.12,0).applyQuaternion(hipTurn))
  return new T.Matrix4().compose(origin,hipTurn,vec(1,1,1))
}

/** Apply once after each regular gait and upper-body update, before the arms. */
export function illustration(model:T.Group){
  const pelvis=model.getObjectByName('骨盆')!
  const waist=model.getObjectByName('腰部')!
  const head=model.getObjectByName('头部')!
  const belt=vec(),rest=vec(),offset=vec()
  const right=planted(model,-1),left=planted(model,1)
  return (weight:number)=>{
    const w=T.MathUtils.clamp(weight,0,1)
    // The gait rewrites the pelvis position and joint rotations each frame.
    // This layer also owns the pelvis orientation and both hip origins.
    pelvis.quaternion.identity()
    rest.copy(pelvis.position)
    if(w){
      belt.copy(waist.position).add(rest).lerp(beltTarget,w)
      pelvis.quaternion.slerp(hipTurn,w)
      pelvis.position.copy(belt).sub(offset.copy(waist.position).applyQuaternion(pelvis.quaternion))
    }
    const support=right(w,pelvis,rest),raised=left(w,pelvis,rest)
    if(!w)return
    // Entering during a stride can put the right foot in mid-air. Transfer
    // weight without leaving the ground while the two motions overlap.
    pelvis.position.y-=Math.max(0,Math.min(support,raised))
    waist.quaternion.slerp(toSpine,w)
    waist.scale.y=T.MathUtils.lerp(waist.scale.y,1,w)
    head.quaternion.slerp(toHead,w)
    head.position.y=T.MathUtils.lerp(head.position.y,-.65,w)
  }
}


