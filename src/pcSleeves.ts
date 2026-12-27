import * as T from 'three'
import {clamp,sample} from './geometry'
import type {GarmentContext,Garment} from './pcGarment'

// Both Arm meshes use the same positive-X local pattern from arms.ts.
// Recover distance along the curved seam and the two transverse coordinates
// together, including the rolled lining that extends past the wrist.
const pattern=[
  [1.008,-1.692,-.021],[1.135,-2.084,-.08],[1.251,-2.487,-.166],
  [1.377,-2.89,-.21],[1.537,-3.29,-.201],[1.723,-3.683,-.171],[1.908,-4.108,-.13]
]
const ease=T.MathUtils.smoothstep
const sections=128
function unwrap(p:T.BufferAttribute|T.InterleavedBufferAttribute){
  const cloth=new Float32Array(p.count*3)
  for(let i=0;i<p.count;i++){
    let d=clamp((-p.getY(i)-1.69)/2.42),u=0,v=0
    for(let j=0;j<6;j++){
      const roll=.255+.156*clamp(d*1.81-.55),s=Math.sin(roll),c=Math.cos(roll)
      const tail=Math.max(0,d-1)*2.61
      const x=p.getX(i)-sample(pattern,d,0)-.399*tail
      const y=p.getY(i)-sample(pattern,d,1)+.915*tail
      u=x*c+y*s
      v=p.getZ(i)-sample(pattern,d,2)-.06*tail-.061*clamp((.297-d)*4)
      d+=(x*s-y*c)/2.61
    }
    // Release the old bodice indentation at the armpit before fitting the
    // detached cuff to the upper arm. Keep the tiny offsets between trims.
    const r=Math.hypot(u,v)
    const min=.27-.004*ease(d,.27,.46)-.07*ease(d,.73,.95)
    const scale=1.012+Math.max(0,min-r)*.95/r
    cloth[i*3]=d*sections
    cloth[i*3+1]=u*scale
    cloth[i*3+2]=v*scale
  }
  return cloth
}

const vec=()=>new T.Vector3()
function sleeve({parts,root,bones,palette:m,base,coords}:GarmentContext,side:'L'|'R'){
  const sign=side==='L'?1:-1
  const id='Arm.'+side,mesh=parts.get(id)!
  mesh.userData.garment=id
  root.add(mesh)
  mesh.frustumCulled=false
  const p=mesh.geometry.getAttribute('position') as T.BufferAttribute
  const cloth=unwrap(p),dst=p.array
  p.setUsage(T.DynamicDrawUsage)
  const hand=bones.indexOf('Hand_'+side)*12
  const upper=bones.indexOf('UpperArm_'+side)*12,lower=bones.indexOf('LowerArm_'+side)*12
  const elbow=vec(),wrist=vec(),arm=vec(),forearm=vec()
  const up=vec(),axis=vec(),front=vec(),outward=vec(),center=vec()
  const bodice=parts.get('Bodice')?.geometry.getAttribute('position')
  const skirt=root.children.find(o=>o.userData.garment==='Skirt') as T.Mesh|undefined
  const hem=skirt?.geometry.getAttribute('position')
  // Integrate pressure over a patch rather than chasing individual pleats.
  // Sampling the dressed pose lets both sides relax independently.
  const upperPad=vec(),cuffPad=vec(),torsoPad=vec(),inside=vec(),otherPad=vec()
  const other:number[]=[]
  for(let i=0;i<base.length;i+=9)if(sign*base[i]<-3.57)other.push(i)
  const palmPoints=new Float32Array(other.length*3)
  function contact(points:ArrayLike<number>|undefined,direction:T.Vector3,along:number,radius:number,out:T.Vector3,stride=27){
    out.set(0,0,0)
    let sum=0
    if(!points)return 0
    for(let i=0;i<points.length;i+=stride){
      const x=points[i]-elbow.x,y=points[i+1]-elbow.y,z=points[i+2]-elbow.z
      const s=x*direction.x+y*direction.y+z*direction.z
      const distance=x*x+y*y+z*z-s*s+.58*(s-along)*(s-along)
      if(distance>=radius*radius)continue
      const w=(radius*radius-distance)**3
      out.x+=w*(s*direction.x-x)
      out.y+=w*(s*direction.y-y)
      out.z+=w*(s*direction.z-z)
      sum+=w
    }
    const length=out.length()
    if(!length)return 0
    out.divideScalar(length)
    return ease(length,0,.00025)*(1-ease(length/sum,radius*.35,radius*.9))
  }
  const bend=new T.Quaternion(),turn=new T.Quaternion()
  function point(out:T.Vector3,k:number,x:number,y:number,z:number){
    x*=sign
    return out.set(
      m[k]*x+m[k+1]*y+m[k+2]*z+m[k+3],
      m[k+4]*x+m[k+5]*y+m[k+6]*z+m[k+7],
      m[k+8]*x+m[k+9]*y+m[k+10]*z+m[k+11])
  }
  // A section stores its centre and two radial vectors. Moving all layers
  // in the same frame keeps the piping seated during a deep elbow bend.
  let rows=0
  for(let i=0;i<cloth.length;i+=3)rows=Math.max(rows,Math.floor(cloth[i])+2)
  const frames=new Float32Array(rows*12)
  const clearance=Float32Array.from({length:rows},(_,i)=>
    i<sections/2 ? .208 : .272-.061*ease(i/sections,.79,.946))
  return (visible:boolean)=>{
    mesh.visible=visible
    if(!visible)return
    point(elbow,upper,2.235718,-1.460725,-.068983)
    point(wrist,lower,3.68644,-1.46073,-.062179)
    point(arm,upper,.733831,-1.460775,-.013149)
    arm.subVectors(elbow,arm).normalize()
    forearm.subVectors(wrist,elbow).normalize()
    up.set(m[upper+1],m[upper+5],m[upper+9])
    up.addScaledVector(arm,-up.dot(arm)).normalize()
    bend.setFromUnitVectors(arm,forearm)
    // The bell settles towards the elbow as the forearm rises or the
    // wrist bends. The embroidery follows the forearm.
    const shoulder=contact(bodice?.array,arm,-.98,.47,upperPad)
    const skirtFold=contact(hem?.array,forearm,1.16,.71,cuffPad)
    const chestFold=contact(bodice?.array,forearm,1.02,.68,torsoPad)
    // Leave room for the other hand as it sweeps across the bell.
    for(let i=0;i<other.length;i++){
      const j=other[i]
      palmPoints[i*3]=coords[j]
      palmPoints[i*3+1]=coords[j+1]
      palmPoints[i*3+2]=coords[j+2]
    }
    const crossed=contact(palmPoints,forearm,.95,.69,otherPad,3)
    cuffPad.multiplyScalar(skirtFold).addScaledVector(torsoPad,chestFold).addScaledVector(otherPad,crossed)
    const cuff=Math.min(1,cuffPad.length())
    cuffPad.normalize()
    const dot=arm.dot(forearm)
    inside.copy(forearm).addScaledVector(arm,-dot).normalize()
    const bendFold=ease(-dot,.26,.72)
    const palm=sign*(m[hand]*forearm.x+m[hand+4]*forearm.y+m[hand+8]*forearm.z)
    const settle=.23*ease(forearm.y,-.55,.83)+.237*(1-ease(palm,.68,.97))
    const gather=Math.min(.62,settle+.275*skirtFold+.128*chestFold+.46*crossed+.105*ease(skirtFold,.82,1)*(1-chestFold))
    for(let i=0;i<frames.length;i+=12){
      const d=i/(12*sections),s=d-.5,t=ease(s,-.17,.17)
      turn.identity().slerp(bend,t)
      axis.copy(arm).applyQuaternion(turn)
      const radial=front.crossVectors(arm,up).multiplyScalar(sign).applyQuaternion(turn)
      outward.crossVectors(radial,axis).multiplyScalar(sign)
      center.copy(elbow)
        .addScaledVector(arm,s*2.56*(1-t))
        .addScaledVector(forearm,s*2.69*t-gather*ease(d,.59,1.11))
        .addScaledVector(outward,-.045+.03*ease(d,.16,.51))
        .addScaledVector(radial,.051*(1-ease(d,.02,.46)))
      // Compress the facing side of the bell and keep the free side full.
      const cap=shoulder*(1-ease(d,.115,.247)),bell=cuff*ease(d,.54,.91)
      const cinch=bendFold*ease(d,.18,.31)*(1-ease(d,.46,.57))
      const pressure=d<.25?upperPad:d<.5?inside:cuffPad
      const tuck=cinch*ease(d,.25,.288)*(1-ease(d,.41,.5))
      center.addScaledVector(inside,-.083*cinch)
      center.addScaledVector(torsoPad,(.072+.048*ease(d,.983,1.057))*bell*chestFold*ease(d,.84,1.08))
      center.addScaledVector(otherPad,.068*crossed*ease(d,.58,.763))
      const direction=pressure===inside?-1:1
      frames[i+9]=direction*outward.dot(pressure)
      frames[i+10]=direction*radial.dot(pressure)
      frames[i+11]=.9*(cap+bell+tuck)
      center.toArray(frames,i)
      outward.toArray(frames,i+3)
      radial.toArray(frames,i+6)
    }
    for(let i=0;i<dst.length;i+=3){
      const d=cloth[i],j=Math.floor(d),t=d-j,h=j*12
      const du=frames[h+9],dv=frames[h+10]
      const depth=-(du*cloth[i+1]+dv*cloth[i+2])
      const fold=frames[h+11]*Math.max(0,depth-clearance[j])
      const u=cloth[i+1]+du*fold,v=cloth[i+2]+dv*fold
      for(let n=0;n<3;n++){
        const k=h+n
        const a=frames[k]+u*frames[k+3]+v*frames[k+6]
        const b=frames[k+12]+u*frames[k+15]+v*frames[k+18]
        dst[i+n]=a+(b-a)*t
      }
    }
    p.needsUpdate=true
  }
}

export function pcSleeves(ctx:GarmentContext):Garment{
  const left=sleeve(ctx,'L'),right=sleeve(ctx,'R')
  // Leave both shoulder openings and the visible ends of the forearms intact.
  const inside=new Uint8Array(ctx.base.length/3)
  const arm=ctx.bones.map(name=>/^(UpperArm|LowerArm)_/.test(name))
  for(let i=0;i<inside.length;i++){
    const x=Math.abs(ctx.base[i*3])
    if(x<1.12||x>2.77)continue
    for(let j=i*ctx.count;j<(i+1)*ctx.count;j++)
      if(ctx.weights[j]>.05&&arm[ctx.joints[j]])inside[i]=1
  }
  return {
    update({sleeves}){left(sleeves);right(sleeves)},
    covered(a,b,c,{sleeves}){return sleeves&&!!(inside[a]&&inside[b]&&inside[c])}
  }
}
