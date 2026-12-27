import * as T from 'three'
import {barefootContact,digitFit,spineFit,terminalJoint,wristFit} from './hdRig'
import { bodyCorrectives, meshParts } from './parts'

type Pose = Record<string,T.Quaternion>
const {Vector3:V, Quaternion:Q}=T
const {smoothstep,clamp,lerp}=T.MathUtils
const X=new V(1,0,0), down=new V(0,-1,0), identity=new Q()
const Z=new V(0,0,1), Y=new V(0,1,0)
const ground=-10.60

// Both arm and leg meshes are authored on +X. The right mesh's parent
// reflects X, so rotations (axial vectors) reflect on Y and Z instead.
function local(q:T.Quaternion,src:T.Quaternion|undefined,s:number){
  return src?q.set(src.x,s*src.y,s*src.z,src.w):q.identity()
}

function shape(mesh:T.Mesh,name:string){
  const index=mesh.morphTargetDictionary?.[name]
  return (value:number,w:number)=>{
    if(index===undefined)return
    const weights=mesh.morphTargetInfluences!
    weights[index]=lerp(weights[index],value,w)
  }
}

// Two relative displacement fields rotate the front panels around the hip
// line as the knees rise. Keep the waistband, side trains and back fixed.
// All existing slots retain their indices, and the authored mesh is untouched.
function skirtLift(mesh:T.Mesh,hipY:number){
  const keys=mesh.morphTargetDictionary!,values=mesh.morphTargetInfluences!
  const positions=mesh.geometry.morphAttributes.position!
  const p=mesh.geometry.getAttribute('position')
  if(keys['VRMA.Fold']===undefined){
    const sweep=new T.BufferAttribute(new Float32Array(p.count*3),3)
    const radial=new T.BufferAttribute(new Float32Array(p.count*3),3)
    for(let i=0;i<p.count;i++){
      const x=Math.abs(p.getX(i)),y=p.getY(i),z=p.getZ(i)
      const f=smoothstep(-y,3.41,4.32)*smoothstep(z,-.16,.36)*(1-smoothstep(x,1.25,1.95))
      sweep.setXYZ(i,0,z*f,(hipY-y)*f)
      radial.setXYZ(i,0,(hipY-y)*f,-z*f)
    }
    sweep.name='VRMA.Fold'
    radial.name='VRMA.Curve'
    for(const attr of [sweep,radial]){
      keys[attr.name]=positions.length
      positions.push(attr)
      values.push(0)
    }
  }
  return (angle:number)=>{
    values[keys['VRMA.Fold']]=Math.sin(angle)
    values[keys['VRMA.Curve']]=1-Math.cos(angle)
  }
}

// Discourage the inward swing of a bare arm through the wide dress. Rotate
// on the sphere of reach, preserving segment length and elbow flexion.
function clear(dir:T.Vector3,minX:number){
  if(dir.x>=minX)return
  const f=Math.sqrt(Math.max(0,1-minX*minX)/Math.max(1e-10,1-dir.x*dir.x))
  dir.set(minX,dir.y*f,dir.z*f).normalize()
}

function arm(mesh:T.SkinnedMesh,side:string,s:number){
  const [upper,elbow,lower,wrist,cuff,...digits]=mesh.skeleton.bones
  const start=upper.position.clone().add(upper.parent!.position)
  const a=elbow.position.length(),b=wrist.position.length()
  const axis=elbow.position.clone().normalize(),foreAxis=wrist.position.clone().normalize()
  // In a VRM T pose the fingers extend along X with the palms facing down.
  // The authored grip's X points towards the little finger, -Y along the fingers.
  const grip=new Q().fromArray(mesh.userData.grip.palm)
  const palm=new Q().setFromRotationMatrix(new T.Matrix4().makeBasis(
    new V(0,0,-1),new V(-1,0,0),new V(0,1,0)
  )).multiply(grip.clone().invert())
  const palmInv=palm.clone().invert()
  const fingers=['Index','Middle','Ring','Little','Thumb'].map((digit,i)=>{
    const k=side+digit
    const tip=digits[i+5],distal=terminalJoint(tip)
    const fit=distal?digitFit(tip,grip,i):undefined
    return {base:digits[i],tip,distal,fit,
      first:k+(i===4?'Metacarpal':'Proximal'),second:k+(i===4?'Proximal':'Intermediate'),last:k+'Distal'}
  })
  const align=fingers[0].distal?wristFit(grip):undefined
  const gather=shape(mesh,'收袖'),roll=shape(mesh,'舒腕')
  const q=new Q(),u=new Q(),f=new Q(),h=new Q(),bend=new Q(),twist=new Q()
  const dir=new V(),fore=new V(),p=new V(),v=new V(),target=new V()
  return (pose:Pose,w:number)=>{
    const shoulder=pose[side+'Shoulder'],arm=pose[side+'UpperArm'],forearm=pose[side+'LowerArm']
    if(!arm&&!forearm&&!shoulder&&!pose[side+'Hand'])return
    // Fold the clavicle channel into the shoulder to keep the collar anchored.
    local(u,shoulder,s).multiply(local(q,arm,s))
    f.copy(u).multiply(local(q,forearm,s))
    h.copy(f).multiply(local(q,pose[side+'Hand'],s)).multiply(palm)
    dir.copy(X).applyQuaternion(u)
    fore.copy(X).applyQuaternion(f)
    target.copy(dir).multiplyScalar(a).addScaledVector(fore,b)
    const lowered=1-smoothstep(dir.y,-.65,-.10)
    const beside=1-smoothstep(Math.abs(dir.z),.52,.96)
    // Front locks occupy the area directly below the cheeks. Angle the
    // upper arms out around them even when reaching toward the face.
    clear(dir,.38*lowered*beside+.36*(1-beside))
    // A hand at the chin is an end-effector constraint. Project the widened
    // elbow onto the circle of valid bends to keep the original reach.
    const reach=target.length()
    const pin=smoothstep(dir.z,.24,.65)*smoothstep(-fore.x,-.15,.32)
    if(pin>0 && reach>.01){
      const along=clamp((a*a+reach*reach-b*b)/(2*a*reach),-1,1)
      target.divideScalar(reach)
      v.copy(dir).addScaledVector(target,-dir.dot(target))
      v.setLength(Math.sqrt(1-along*along)).addScaledVector(target,along)
      dir.lerp(v,pin).normalize()
      v.copy(target).multiplyScalar(reach).addScaledVector(dir,-a).normalize()
      fore.lerp(v,pin).normalize()
    }
    // The raised sleeve passes beside the temple. Preserve the bend while
    // moving the elbow clear of the head and the two curls on the chest.
    const high=smoothstep(dir.y,-.17,.69)
    const forward=smoothstep(dir.z,.1,.72)
    clear(dir,Math.max(.77*high,.53*forward))
    // A lifted upper arm approaches the fixed hair at the temple. Keep
    // the sleeve on the forward side of that small non-deforming region.
    v.set(dir.z,dir.y,dir.x)
    clear(v,lerp(-1,.24,smoothstep(dir.y,-.47,.48)))
    dir.set(v.z,v.y,v.x)
    p.copy(start).addScaledVector(dir,a)
    const y=p.y+fore.y*b,z=p.z+fore.z*b
    const skirt=smoothstep(-y,2.65,4.15)
    const hang=smoothstep(-fore.y,.52,.93)
    const free=1-smoothstep(Math.abs(z),.6,1.66)
    const edge=lerp(1.22,2.27,skirt)*lerp(free,1,hang*.91)
    const clearance=lerp(-1,(edge-p.x)/b,smoothstep(-y,2.55,3.78))
    clear(fore,Math.min(.7,clearance))
    // Limit the backward swing inside the volume occupied by long hair.
    if(fore.y<0 && z<-.72){
      v.set(fore.z,fore.y,fore.x)
      clear(v,Math.min(.28,(-.72-p.z)/b))
      fore.set(v.z,v.y,v.x)
    }
    // When the wrist crosses the bib, route the cuff in front of the
    // locks. Outside that region leave the clip's original reach alone.
    const across=(1-smoothstep(p.x+b*fore.x,.88,1.61))*smoothstep(y,-3.47,-2.61)
    if(across>0){
      const zMin=lerp(1.86,1.22,smoothstep(y,-1.15,-.28))
      v.set(fore.z,fore.y,fore.x)
      clear(v,lerp(fore.z,clamp((zMin-p.z)/b,-1,.92),across))
      fore.set(v.z,v.y,v.x)
    }
    // Give the fingertips room to pass the pinned temple and ear roots.
    // Keep gestures in front of the face and above the head unrestricted.
    const depth=p.z+b*fore.z
    const temple=smoothstep(y,-1.42,-.64)*(1-smoothstep(y,.78,1.62))*
      (1-smoothstep(depth,1.12,1.65))*smoothstep(fore.y,.22,.62)
    const wristEdge=lerp(2.25,1.68,smoothstep(depth,.15,.94))
    clear(fore,lerp(fore.x,clamp((wristEdge-p.x)/b,-1,.68),temple))
    h.slerp(identity,.72*skirt*hang*free)

    // Reconstruct the elbow in the target's bent bind pose. Split the bend
    // across the two coincident pivots. Distribute palm twist down the forearm
    // so that a turned wrist does not collapse the sleeve or the hand.
    u.setFromUnitVectors(axis,dir)
    f.setFromUnitVectors(v.copy(foreAxis).applyQuaternion(u),fore).multiply(u)
    twist.setFromUnitVectors(v.copy(foreAxis).applyQuaternion(h),fore).multiply(h)
    f.slerp(twist,.64)
    q.copy(u).invert().multiply(f)
    bend.identity().slerp(q,.5)
    upper.quaternion.slerp(u,w)
    elbow.quaternion.slerp(bend,w)
    lower.quaternion.slerp(bend,w)
    q.copy(f).invert().multiply(h)
    align?.(q)
    wrist.quaternion.slerp(q,w)
    const lift=smoothstep(y,-3.85,-1.4)
    const fold=.5*(1-dir.dot(fore))
    cuff.position.lerp(v.copy(foreAxis).multiplyScalar(-lift*(.12+.58*fold)),w)
    gather(1-lift,w)
    roll(clamp((1/Math.max(.01,Math.abs(q.w))-1)/.4,0,1),w)
    for(const {base,tip,distal,fit,first,second,last} of fingers){
      if(!pose[first]&&!pose[second]&&!pose[last])continue
      q.copy(palmInv).multiply(local(twist,pose[first],s)).multiply(palm)
      fit?.(q,0)
      base.quaternion.slerp(q,w)
      // Only the legacy two-joint hand needs compounded curl. The new
      // hinge receives the final phalanx in the same authored palm frame.
      q.copy(palmInv).multiply(local(twist,pose[second],s))
      if(!distal)q.multiply(local(twist,pose[last],s))
      q.multiply(palm)
      fit?.(q,1)
      tip.quaternion.slerp(q,w)
      if(distal){
        q.copy(palmInv).multiply(local(twist,pose[last],s)).multiply(palm)
        fit?.(q,2)
        distal.quaternion.slerp(q,w)
      }
    }
  }
}

function leg(mesh:T.SkinnedMesh,side:string,s:number,body:T.SkinnedMesh){
  const [hip,knee,foot]=mesh.skeleton.bones
  const hipSocket=hip.position.clone().add(mesh.parent!.position)
  const ankle=hip.position.clone().add(knee.position).add(foot.position)
  const origin=hipSocket.clone().add(knee.position).add(foot.position)
  const bare=barefootContact(body,foot,origin,s)
  const sole:number[]=[]
  const p=mesh.geometry.getAttribute('position')
  for(let i=0;i<p.count;i++){
    if(p.getY(i)>ground+.34)continue
    sole.push(s*(p.getX(i)-ankle.x),p.getY(i)-ankle.y,p.getZ(i)-ankle.z)
  }
  const thigh=new Q().setFromUnitVectors(knee.position.clone().normalize(),down)
  const shin=new Q().setFromUnitVectors(foot.position.clone().normalize(),down)
  const unbindThigh=thigh.clone().invert(),unbindShin=shin.clone().invert()
  const q=new Q(),t=new Q(),v=new V(),toe=new V()
  const mid=new V(),end=new V()
  function apply(pose:Pose,w:number,unbend:T.Quaternion){
    if(pose[side+'UpperLeg']||pose[side+'LowerLeg']||pose[side+'Foot']){
      hip.quaternion.slerp(local(q,pose[side+'UpperLeg'],s).premultiply(unbend).multiply(thigh),w)
      knee.quaternion.slerp(local(q,pose[side+'LowerLeg'],s).premultiply(unbindThigh).multiply(shin),w)
      foot.quaternion.slerp(local(q,pose[side+'Foot'],s).premultiply(unbindShin),w)
    }
    bare?.pose(pose[side+'Toes'],w)
    mid.copy(knee.position).applyQuaternion(hip.quaternion)
    end.copy(foot.position).applyQuaternion(knee.quaternion).applyQuaternion(hip.quaternion).add(mid)
  }
  function support(pelvis:T.Object3D,spread:number,kneeYaw:number){
    if(spread||kneeYaw){
      // Widen the stance without turning the sole or changing knee flexion.
      q.copy(hip.quaternion).multiply(knee.quaternion).multiply(foot.quaternion)
      hip.quaternion.premultiply(t.setFromAxisAngle(Z,spread))
      if(kneeYaw)hip.quaternion.premultiply(t.setFromAxisAngle(Y,kneeYaw))
      foot.quaternion.copy(hip.quaternion).multiply(knee.quaternion).invert().multiply(q)
    }
    // Calculate support in character space, independent of viewer rotation.
    toe.copy(hipSocket).applyQuaternion(pelvis.quaternion).add(pelvis.position)
    q.copy(pelvis.quaternion).multiply(local(t,hip.quaternion,s))
    toe.add(v.copy(knee.position).applyQuaternion(q))
    q.multiply(local(t,knee.quaternion,s))
    toe.add(v.copy(foot.position).applyQuaternion(q))
    q.multiply(local(t,foot.quaternion,s))
    const x=2*(q.x*q.y+q.w*q.z),y=1-2*(q.x*q.x+q.z*q.z),z=2*(q.y*q.z-q.w*q.x)
    if(bare?.active())return toe.y+bare.height(x,y,z)
    let low=Infinity
    for(let i=0;i<sole.length;i+=3)low=Math.min(low,x*sole[i]+y*sole[i+1]+z*sole[i+2])
    return toe.y+low
  }
  return {apply,support,mid,end}
}

/** Overlay normalized VRM humanoid rotations on one freshly evaluated Hajimi
 * frame. The original controller owns the rest pose, expressions and dynamics.
 * All inputs are read-only, including shared or cached quaternion samples. */
export function vrmaRig(model:T.Group){
  const parts=meshParts(model)
  const syncBody=bodyCorrectives(parts)
  const part=(id:string)=>parts.get(id) as T.SkinnedMesh
  const leftArm=arm(part('Arm.L'),'left',1),rightArm=arm(part('Arm.R'),'right',-1)
  const body=part('Body')
  const leftLeg=leg(part('Leg.L'),'left',1,body),rightLeg=leg(part('Leg.R'),'right',-1,body)
  const fit=terminalJoint(part('Leg.L').skeleton.bones[2])?spineFit():undefined
  const hipY=part('Leg.L').skeleton.bones[0].position.y
  const pivot=new V(0,hipY,0),height=hipY-ground
  const pelvis=model.getObjectByName('骨盆')!,waist=model.getObjectByName('腰部')!
  const head=model.getObjectByName('头部')!,hair=part('Hair').parent!
  const drops=['星坠.R','星坠.L'].map(id=>model.getObjectByName(id)!)
  const step=shape(part('Skirt'),'迈步'),raise=shape(part('Skirt'),'轻抬')
  const lift=skirtLift(part('Skirt'),hipY)
  const q=new Q(),unbend=new Q(),v=new V(),offset=new V(),angles=new T.Euler(0,0,0,'YXZ')
  return (pose:Pose,hipsDelta:T.Vector3,weight:number)=>{
    const w=clamp(weight,0,1)
    if(!w){lift(0);syncBody();return}
    // The authored pelvis node is at model origin near the face. Rotate
    // around the actual hip sockets and scale displacement to leg height.
    offset.copy(pivot).applyQuaternion(pelvis.quaternion).add(pelvis.position)
    q.copy(pose.spine??identity).multiply(pose.chest??identity).multiply(pose.upperChest??identity)
    v.copy(down).applyQuaternion(pose.hips??identity)
    const forward=smoothstep(-v.z,.12,.74)*smoothstep(-v.y,0,.65)
    const bow=forward*smoothstep(-v.copy(down).applyQuaternion(q).z,.24,.74)
    // The source torso can fold past horizontal. Share a smaller bow between
    // skirt and torso while retaining the incoming leg angles in world space.
    unbend.setFromAxisAngle(X,-.49*bow)
    pelvis.quaternion.slerp(unbend.premultiply(pose.hips??identity),w)
    unbend.setFromAxisAngle(X,.49*bow)
    offset.lerp(v.copy(hipsDelta).multiplyScalar(height).add(pivot),w)
    pelvis.position.copy(offset).sub(v.copy(pivot).applyQuaternion(pelvis.quaternion))

    q.slerp(identity,.39*bow)
    const residual=fit?.(pose,q,w)
    waist.quaternion.slerp(q,w)
    const pitch=head.rotation.x,tilt=head.rotation.z,yaw=head.rotation.y
    q.copy(pose.neck??identity).multiply(pose.head??identity)
    angles.setFromQuaternion(q,'YXZ')
    q.setFromEuler(angles.set(.76*angles.x,.65*angles.y,.78*angles.z,'YXZ'))
    head.quaternion.premultiply(q.slerp(identity,1-w))
    if(residual)head.quaternion.premultiply(residual)
    // Keep the procedural ear, hair and pendant motion, compensating only
    // for the additional pitch and tilt from the external animation.
    const dx=head.rotation.x-pitch,dz=head.rotation.z-tilt
    hair.rotation.x-=.87*dx+.31*bow*w
    hair.rotation.y-=.9*(head.rotation.y-yaw)
    hair.rotation.z-=.86*dz
    // Rotate about the neck pivot rather than the centre of the skull.
    hair.position.lerp(v.set(0,.65,0).applyQuaternion(hair.quaternion),.83*w)
    for(const drop of drops){
      drop.rotation.x-=.94*dx
      drop.rotation.z-=.95*dz
    }
    leftArm(pose,w)
    rightArm(pose,w)
    leftLeg.apply(pose,w,unbend)
    rightLeg.apply(pose,w,unbend)
    // Some source skeletons stand with both ankles almost coincident. Allow
    // for Hajimi's boots and thighs, using the combined span to retain sway.
    const separation=(a:T.Vector3,b:T.Vector3,limit:number)=>
      (limit-.94-a.x-b.x)/Math.max(4,-a.y-b.y)
    const spread=clamp(Math.max(separation(leftLeg.end,rightLeg.end,.89),
      separation(leftLeg.mid,rightLeg.mid,.81)),0,.21)*w
    // At deep hip flexion a roll around Z has almost no leverage to
    // separate the knees. Use only the residual gap after that roll.
    const a=leftLeg.mid,b=rightLeg.mid
    const width=.94+(a.x+b.x)*Math.cos(spread)-(a.y+b.y)*Math.sin(spread)
    const bare=(body?.morphTargetInfluences?.[body.morphTargetDictionary!['自然体']]??0)>.5
    const kneeYaw=bare?w*smoothstep(Math.min(a.z,b.z),1.55,2.35)*clamp((.80-width)/Math.max(3,a.z+b.z),0,.085):0
    const gap=Math.min(leftLeg.support(pelvis,spread,kneeYaw),rightLeg.support(pelvis,spread,kneeYaw))-ground
    // Resolve foot penetration and short hovering gaps. Leave airborne
    // motion alone when an upward root track carries both feet off the floor.
    const airborne=smoothstep(hipsDelta.y,.04,.15)
    pelvis.position.y-=gap*(gap>0?1-airborne:1)
    const left=leftLeg.mid.z/leftLeg.mid.length(),right=rightLeg.mid.z/rightLeg.mid.length()
    step(clamp((left-right)*2.5,-1,1),w)
    raise(clamp(Math.max(left,right)*3.5,0,1),w)
    const legPitch=(k:T.Vector3)=>Math.atan2(Math.max(0,k.z),Math.max(.01,-k.y))
    lift(w*clamp(Math.max(legPitch(leftLeg.mid),legPitch(rightLeg.mid))-.22,0,1.35))
    syncBody()
  }
}
