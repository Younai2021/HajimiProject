import * as T from 'three'
import { arms, wrist } from './arms'
import { pointingSleeve } from './sleevePose'
import type { HandRest } from './armMotion'
import { clamp, group } from './geometry'

const smooth=(t:number)=>{const n=clamp(t);return n*n*(3-2*n)}
const shoulder=new T.Vector3(.895,-1.506,0)
const elbow=new T.Vector3(1.377,-2.89,-.21)
const direction=wrist.clone().sub(elbow).normalize()
const lateral=new T.Vector3(-direction.y,direction.x,0).normalize()
const facing=direction.clone().cross(lateral)
const hinge=new T.Vector3(.36,-.932,0)

function joint(name:string,p:T.Vector3){
  const b=new T.Bone()
  b.name=name
  b.position.copy(p)
  return b
}

type Arm=ReturnType<typeof arms>[number]
function bindArm({side,cloth,palm,digits,settle}:Arm,batch:(g:T.Group)=>void){
  // Preserve the sleeve's extent and shoulder weights through batching.
  const parts:{end:number,bone:number,deltoid?:T.BufferAttribute}[]=[]
  let count=0
  side.traverse(child=>{
    if(!(child instanceof T.Mesh))return
    count+=child.geometry.getAttribute('position').count
    const bone=child.parent===cloth?4:0
    parts.push({end:count,bone,deltoid:child.geometry.getAttribute('deltoid')})
  })
  batch(side)
  const src=side.children.find((o):o is T.Mesh=>o instanceof T.Mesh)!
  const g=src.geometry
  const pos=g.getAttribute('position')
  const indices=new Uint16Array(pos.count*4)
  const weights=new Float32Array(pos.count*4)
  const gather=new T.BufferAttribute(new Float32Array(pos.count*3),3)
  gather.name='收袖'
  const roll=new T.BufferAttribute(new Float32Array(pos.count*3),3)
  roll.name='舒腕'
  const p=new T.Vector3(),delta=new T.Vector3()
  let part=0
  for(let i=0;i<pos.count;i++){
    p.fromBufferAttribute(pos,i)
    if(i===parts[part].end)part++
    const {bone,deltoid}=parts[part]
    const lift=deltoid?.getX(i+deltoid.count-parts[part].end)??-1
    if(lift>=0){
      indices.set([5+2*digits.length,0,0,0],4*i)
      weights.set([1-lift,lift,0,0],4*i)
      continue
    }
    const along=delta.subVectors(p,elbow).dot(hinge)
    const upper=smooth((along+.39)/.445)
    const lower=smooth((along+.04)/.445)
    const axial=delta.subVectors(p,wrist).dot(direction)
    // The bell sleeve settles toward the elbow with an oblique opening as it
    // rises. Its motion is independent of the wrist and hand rotation.
    let mix=smooth((axial+.16)/.27)
    if(bone===4){
      // The inside of the ruffle rests against the flared skirt in idle.
      // Round it back into the cuff instead of moving the entire forearm.
      const pressure=smooth((-p.y-3.68)/.63)*smooth((2.06-p.x)/.57)
      gather.setXYZ(i,.147*pressure,.194*pressure,.017*pressure)
      const radius=Math.sqrt(Math.max(.001,delta.lengthSq()-axial*axial))
      const flank=delta.dot(lateral)/radius,back=delta.dot(facing)/radius
      mix=smooth((axial+1.232)/1.16)*(.663+.322*flank+.063*back)
      // The waving arm reaches a tighter bend. Let the gathered inner
      // elbow stay on the forearm while the outer rim slides back.
      if(side.scale.x>0)mix*=.625-.449*smooth((-axial-.535)/.431)*smooth((back-.291)/.491)
    }
    if(deltoid&&axial>-.18){
      // Counter radial shrinkage under linear blend skinning. Only the
      // short transition where forearm and wrist overlap needs this key.
      delta.addScaledVector(direction,-axial).multiplyScalar(1.6*mix*(1-mix))
      roll.setXYZ(i,delta.x,delta.y,delta.z)
    }
    indices.set([0,1,2,bone===4?4:3],i*4)
    weights.set([1-upper,upper-lower,lower*(1-mix),lower*mix],i*4)
  }
  g.setAttribute('skinIndex',new T.Uint16BufferAttribute(indices,4))
  g.setAttribute('skinWeight',new T.Float32BufferAttribute(weights,4))
  const collar=joint('锁骨',new T.Vector3(.475,-1.31,0))
  const a=joint('肩',shoulder.clone().sub(collar.position))
  collar.add(a)
  const b=joint('肘部过渡',elbow.clone().sub(shoulder))
  const c=joint('前臂',new T.Vector3())
  const d=joint('腕',wrist.clone().sub(elbow))
  const cuff=joint('袖口',new T.Vector3())
  a.add(b);b.add(c);c.add(d,cuff)
  const fingers=digits.map(({base,knuckle,name})=>{
    const bone=joint(name,base.clone().sub(wrist))
    const tip=joint(name+'指节',knuckle.clone().sub(base))
    d.add(bone);bone.add(tip)
    return {bone,tip}
  })
  g.morphAttributes.position=[gather]
  g.morphTargetsRelative=true
  const skin=new T.SkinnedMesh(g,src.material)
  skin.name=side.name
  skin.add(collar)
  skin.bind(new T.Skeleton([a,b,c,d,cuff,...fingers.map(f=>f.bone),...fingers.map(f=>f.tip),collar]))
  skin.frustumCulled=false
  src.removeFromParent()
  side.add(skin)
  const grip:HandRest={palm:palm.quaternion.toArray(),joints:digits.map(d=>[d.curl,d.turn])}
  skin.userData.grip=grip
  const raised=pointingSleeve(skin,side.scale.x<0)
  settle(pos as T.BufferAttribute,raised)
  g.morphAttributes.position.push(raised)
  if(side.scale.x>0)g.morphAttributes.position.push(roll)
  skin.updateMorphTargets()
}

export function armRig(parent:T.Group,batch:(g:T.Group)=>void){
  const root=group(parent,'手臂骨架')
  for(const arm of arms(root))bindArm(arm,batch)
}
