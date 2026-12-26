import * as T from 'three'

const V=T.Vector3,Q=T.Quaternion

// Both bind poses face +X. Work in the drawing's 670 × 1200 frame and
// account for the reflection once, when entering the arm's local space.
const point=(x:number,y:number,z:number)=>new V(Math.abs(x-335)/90,(191-y)/90,z)

function palmFrame(s:number,tilt:number,roll:number,depth:number){
  const forward=new V(s*Math.cos(tilt),Math.sin(tilt),depth).normalize()
  const across=new V(s*Math.sin(tilt),-Math.cos(tilt),0).applyAxisAngle(forward,roll)
  const up=forward.negate()
  return new Q().setFromRotationMatrix(new T.Matrix4().makeBasis(across,up,across.clone().cross(up)))
}

function prepare(model:T.Group,s:number){
  const side=s<0?'右臂':'左臂',id=s<0?'Arm.R':'Arm.L'
  const mesh=model.getObjectsByProperty('isSkinnedMesh',true)
    .find(o=>o.name===side||o.name===id||o.userData.blender===id) as T.SkinnedMesh
  const bones=mesh.skeleton.bones
  const [shoulder,bend,arm,wrist,cuff]=bones
  const touch=s<0
  const grip=new Q().fromArray(mesh.userData.grip.palm),inverse=grip.clone().invert()
  const sleeve=mesh.morphTargetDictionary!['指星']
  const target=touch?point(248.2,293.6,.122):point(543,390,1.376)
  const pole=touch?point(179,421,.08):point(480,447,.689)
  const palm=touch?palmFrame(s,.474,.61,-.332):palmFrame(s,.018,-.192,-.009)
  // Index, middle, ring, little finger, thumb. Each tuple gives the
  // spread, knuckle flexion, fingertip curl, twist and lateral arc.
  const shifts=touch?[
    [-.044,.014,-.041], [.259,.558,1.084,.354], [.274,.924,1.725,.268],[.316,.932,1.752,.449], [.456,.789,.204]
  ]:[
    [.094,.102,.076],[-.072,.962,1.246,-.331,-.084],[.039,.958,1.384,-.267,-.014],
    [.208,1.107,1.154,-.196,-.074],[-.265,.031,.092,-.116,.266]
  ]
  const fingers=shifts.map(([fan,curl,bend,twist=0,arc=0],i)=>{
    const spread=[0,.134,.201,.421,0][i]
    // Remove the original resting fan before bending each phalanx.
    const angle=(x:number,z:number,y=0)=>grip.clone().multiply(new Q().setFromEuler(new T.Euler(x,y,z,'ZYX')))
      .multiply(new Q().setFromAxisAngle(new V(0,0,1),-spread)).multiply(inverse)
    return {bone:bones[5+i],knuckle:bones[10+i],base:angle(curl,fan),tip:angle(bend,spread+arc,twist)}
  })
  const start=shoulder.position.clone().add(shoulder.parent!.position)
  const reach=bend.position.length(),span=wrist.position.length()
  const shift=wrist.position.clone().normalize().multiplyScalar(touch?-.5:-.216)
  const mirror=new V(s,1,1),local=new T.Matrix4(),rotation=new T.Matrix4()
  const axis=new V(),end=new V(),elbow=new V(),aim=new V(),ray=new V()
  const upper=new Q(),hand=new Q(),fore=new Q(),flex=new Q(),relative=new Q()
  const upperAxis=bend.position.clone().normalize(),lowerAxis=wrist.position.clone().normalize()
  return (w:number)=>{
    mesh.morphTargetInfluences![sleeve]=w
    if(!w)return
    mesh.updateWorldMatrix(true,false)
    local.copy(mesh.matrixWorld).invert().multiply(model.matrixWorld).scale(mirror)
    // Reach past the front locks before settling onto the cheek.
    end.copy(target)
    if(touch)end.z+=.27*T.MathUtils.smoothstep(w,.538,.821)*(1-T.MathUtils.smoothstep(w,.871,.996))
    end.applyMatrix4(local)
    // Intersect the two spheres of reach, choosing the bend direction
    // with the elbow pole. The final wrist frame is independent of the IK.
    const d=Math.max(.001,axis.subVectors(end,start).length())
    axis.normalize()
    ray.copy(pole).applyMatrix4(local).sub(start)
    const p=(d*d+reach*reach-span*span)/(2*d)
    const h=Math.sqrt(Math.max(0,reach*reach-p*p))
    elbow.copy(ray).addScaledVector(axis,-axis.dot(ray)).setLength(h).addScaledVector(axis,p)
    upper.setFromUnitVectors(upperAxis,ray.copy(elbow).normalize())
    aim.subVectors(end,start).sub(elbow).normalize()
    hand.setFromRotationMatrix(rotation.extractRotation(local)).multiply(palm).multiply(inverse)
    fore.setFromUnitVectors(ray.copy(lowerAxis).applyQuaternion(hand),aim).multiply(hand)
    // The mirrored rigs both flex toward local -X. Keep that bend
    // direction through 180 degrees. A shortest-arc slerp changes sides
    // there, throwing the wrist backward during the transition to a bow.
    // normalize(identity + q) is the half rotation for the chosen sign.
    relative.copy(upper).invert().multiply(fore)
    const sign=relative.x>0?-1:1
    flex.set(sign*relative.x,sign*relative.y,sign*relative.z,1+sign*relative.w).normalize()
    shoulder.quaternion.slerp(upper,w)
    bend.quaternion.slerp(flex,w)
    arm.quaternion.slerp(flex,w)
    wrist.quaternion.slerp(fore.invert().multiply(hand),w)
    cuff.position.lerp(shift,w)
    for(const {bone,knuckle,base,tip} of fingers){
      bone.quaternion.slerp(base,w)
      knuckle.quaternion.slerp(tip,w)
    }
  }
}

/** Call after the regular arm rig and illustration body pose on every tick. */
export function pointing(model:T.Group){
  const touch=prepare(model,-1),star=prepare(model,1)
  return (weight:number)=>{
    const w=T.MathUtils.clamp(weight,0,1)
    touch(w)
    star(w)
  }
}
