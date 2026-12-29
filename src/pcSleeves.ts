import * as T from 'three'
import {clothLag} from './pcDrape'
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
  const folds=new Float32Array(p.count*3)
  // Reinforce the existing oblique ridges where the painted crease bends.
  // Evaluate on the unwrapped pattern once, including duplicate seam vertices.
  const ridge=(x:number)=>Math.exp(-((x/.032)**2))-.4*Math.exp(-(((x+.035)/.021)**2))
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
    const r=Math.hypot(u,v),a=Math.atan2(u,v)
    const min=.27-.004*ease(d,.27,.46)-.07*ease(d,.73,.95)
    const high=.374-.032*Math.sin(2*a-.56)+.011*Math.cos(4*a)
    const low=Math.max(high+.054,.472+.033*Math.sin(2*a+.171)-.012*Math.cos(a))
    const turn=Math.max(low+.055,.565+.038*Math.sin(a-.56))
    const pleat=(ridge(d-high)+.9*ridge(d-low)+.68*ridge(d-turn))*ease(d,.303,.36)
    const flute=Math.sin(5*a+3.4*d)*ease(d,.53,.79)*(1-ease(d,.82,.96))
    const scale=1.012+(Math.max(0,min-r)*.95+.013*pleat+.012*flute)/r
    cloth[i*3]=d*sections
    cloth[i*3+1]=u*scale
    cloth[i*3+2]=v*scale
    folds[i*3]=pleat/r
    folds[i*3+1]=ease(d,.65,1.08)
    folds[i*3+2]=ease(d,.857,1.105)
  }
  return {cloth,folds}
}

const vec=()=>new T.Vector3()
// A moving wrist excites two damped modes. The turned lining takes slightly
// longer to recover than the stiffer gilt band. Nothing oscillates at rest.
function wristLag(rate:number){
  const follow=clothLag(rate,1.24,1.2)
  return (wrist:T.Vector3,dt?:number)=>{
    const lag=follow(wrist,dt)
    return lag.multiplyScalar(.215/Math.sqrt(1+3.5*lag.lengthSq()))
  }
}

// Project the actual skirt onto a small grid along the forearm. A single
// pressure plane would flatten the entire lace fan, including its free edge.
function hemContact(){
  const n=22,scale=9,tangent=vec(),field=new Float32Array(n*n)
  // Shallow at the contact patch, below the grid floor by four cells.
  // A moving sample can then leave the stencil without a step at the lip.
  function falloff(d:number){
    const q=d*d
    return q*(.021+.000239*q*q)
  }
  return (skirt:ArrayLike<number>,elbow:T.Vector3,axis:T.Vector3,normal:T.Vector3,
    contact:number,sleeve:T.BufferAttribute['array'])=>{
    if(contact<=0)return
    tangent.crossVectors(axis,normal).normalize()
    field.fill(-.84)
    for(let i=0;i<skirt.length;i+=12){
      const x=skirt[i]-elbow.x,y=skirt[i+1]-elbow.y,z=skirt[i+2]-elbow.z
      const h=x*normal.x+y*normal.y+z*normal.z
      if(h<-.84||h>.78)continue
      const a=3+scale*(x*axis.x+y*axis.y+z*axis.z)
      if(a< -4||a>n+4)continue
      const b=scale*(x*tangent.x+y*tangent.y+z*tangent.z)+n/2
      if(b< -4||b>n+4)continue
      const first=Math.max(0,Math.floor(b-4)),end=Math.min(n,b+5)
      const peak=h+.07-7.5*Math.max(0,h-.28)**2
      for(let q=Math.max(0,Math.floor(a-4));q<Math.min(n,a+5);q++){
        const row=peak-falloff(a-q)
        if(row<=-.84)continue
        for(let r=first;r<end;r++){
          const k=q*n+r
          field[k]=Math.max(field[k],row-falloff(b-r))
        }
      }
    }
    const strength=ease(contact,0,.1)
    for(let i=0;i<sleeve.length;i+=3){
      const x=sleeve[i]-elbow.x,y=sleeve[i+1]-elbow.y,z=sleeve[i+2]-elbow.z
      const a=3+scale*(x*axis.x+y*axis.y+z*axis.z)
      if(a<=1||a>=n-1)continue
      const side=x*tangent.x+y*tangent.y+z*tangent.z,b=scale*side+n/2
      if(b<=0||b>=n-1)continue
      const h=x*normal.x+y*normal.y+z*normal.z
      if(h>.28)continue
      const l=a|0,r=b|0,k=l*n+r
      const first=field[k]+(field[k+1]-field[k])*(b-r)
      const next=field[k+n]+(field[k+n+1]-field[k+n])*(b-r)
      const target=first+(next-first)*(a-l)
      // The far lip can catch on the skirt when the raised arm crosses
      // the waist. Fold its corner back before lifting the facing side.
      const pressure=strength*ease(a,1,5)
      if(target>-.18&&Math.abs(side)>.32){
        const tuck=.128*Math.sign(side)*pressure*ease(Math.abs(side),.32,.66)
          *ease(target,-.18,.17)*(1-ease(h,.09,.28))
        sleeve[i]-=tangent.x*tuck
        sleeve[i+1]-=tangent.y*tuck
        sleeve[i+2]-=tangent.z*tuck
      }
      // Preserve a clear central passage even when the skirt touches skin.
      const limit=-.202+1.5*side*side-.045*(1-ease(a,10,14))
      const delta=Math.min(target,.16,limit)-h
      if(delta<=0)continue
      const dist=.94*delta*pressure
      sleeve[i]+=normal.x*dist
      sleeve[i+1]+=normal.y*dist
      sleeve[i+2]+=normal.z*dist
    }
  }
}

function sleeve({parts,root,bones,palette:m,base,coords}:GarmentContext,side:'L'|'R'){
  const sign=side==='L'?1:-1
  const id='Arm.'+side,mesh=parts.get(id)!
  mesh.userData.garment=id
  root.add(mesh)
  mesh.frustumCulled=false
  const p=mesh.geometry.getAttribute('position') as T.BufferAttribute
  const {cloth,folds}=unwrap(p),dst=p.array
  const band=wristLag(22),lining=wristLag(15)
  p.setUsage(T.DynamicDrawUsage)
  const hand=bones.indexOf('Hand_'+side)*12
  const upper=bones.indexOf('UpperArm_'+side)*12,lower=bones.indexOf('LowerArm_'+side)*12
  const elbow=vec(),wrist=vec(),arm=vec(),forearm=vec()
  const up=vec(),axis=vec(),front=vec(),outward=vec(),center=vec()
  const bodice=parts.get('Bodice')?.geometry.getAttribute('position')
  const skirt=root.children.find(o=>o.userData.garment==='Skirt') as T.Mesh|undefined
  const hem=skirt?.geometry.getAttribute('position')
  const clearHem=hemContact(),skirtPad=vec(),rimPad=vec()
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
  return (visible:boolean,dt?:number)=>{
    if(!mesh.visible)dt=undefined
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
    const skirtFold=contact(hem?.array,forearm,1.16,.71,skirtPad)
    const chestFold=contact(bodice?.array,forearm,1.02,.68,torsoPad)
    // Leave room for the other hand as it sweeps across the bell.
    for(let i=0;i<other.length;i++){
      const j=other[i]
      palmPoints[i*3]=coords[j]
      palmPoints[i*3+1]=coords[j+1]
      palmPoints[i*3+2]=coords[j+2]
    }
    const crossed=contact(palmPoints,forearm,.95,.69,otherPad,3)
    cuffPad.copy(skirtPad).multiplyScalar(skirtFold).addScaledVector(torsoPad,chestFold).addScaledVector(otherPad,crossed)
    const cuff=Math.min(1,cuffPad.length())
    cuffPad.normalize()
    const dot=arm.dot(forearm)
    inside.copy(forearm).addScaledVector(arm,-dot).normalize()
    const innerU=inside.dot(up),innerV=sign*inside.dot(front.crossVectors(arm,up))
    // A wave rarely bends past 95 degrees. Gather early on the inside
    // of the elbow while keeping the deep-bend clearance correction.
    const crease=ease(-dot,-.84,.08)
    const bendFold=.21*crease+.79*ease(-dot,.26,.72)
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
    // Beyond the elbow the last radial frame is common to the whole bell.
    // Only gravity transverse to the forearm deforms its opening. The axial
    // component was already handled by gather. Attenuate near contacts and
    // let the low side ease out more than the high side presses on the wrist.
    const fall=.119*ease(forearm.y,-.84,-.15)
    const stiff=band(wrist,dt),soft=lining(wrist,dt)
    const free=1-.84*cuff
    const ax=stiff.dot(outward)-fall*outward.y,ay=stiff.dot(front)-fall*front.y
    const bx=soft.dot(outward)-fall*outward.y-ax,by=soft.dot(front)-fall*front.y-ay
    const az=.36*stiff.dot(forearm),bz=.36*soft.dot(forearm)-az
    for(let i=0;i<dst.length;i+=3){
      const d=cloth[i],j=Math.floor(d),t=d-j,h=j*12
      const du=frames[h+9],dv=frames[h+10]
      let u=cloth[i+1],v=cloth[i+2],slide=0
      if(crease&&folds[i]){
        const raised=.022*crease*folds[i]*(.23+.77*ease(innerU*u+innerV*v,-.18,.22))
        u+=u*raised
        v+=v*raised
      }
      if(folds[i+1]){
        const w=folds[i+1]*free,mix=folds[i+2]
        const x=ax+bx*mix,y=ay+by*mix,weight=x*u+y*v
        const swing=w*(.7+clamp(4.4*weight,-.36,.36))
        u+=swing*x
        v+=swing*y
        slide=w*(az+bz*mix-.84*weight)
      }
      const depth=-(du*u+dv*v)
      const fold=frames[h+11]*Math.max(0,depth-clearance[j])
      u+=du*fold
      v+=dv*fold
      for(let n=0;n<3;n++){
        const k=h+n
        const a=frames[k]+u*frames[k+3]+v*frames[k+6]
        const b=frames[k+12]+u*frames[k+15]+v*frames[k+18]
        dst[i+n]=a+(b-a)*t
      }
      if(slide){
        dst[i]+=forearm.x*slide
        dst[i+1]+=forearm.y*slide
        dst[i+2]+=forearm.z*slide
      }
    }
    if(hem){
      // The free lace reaches farther than the bell. Use this wider probe
      // only for glancing contact, never to gather the whole sleeve.
      const mix=1-ease(skirtFold,.005,.15)
      const rim=mix?contact(hem.array,forearm,1.27,.916,rimPad):0
      if(mix)skirtPad.lerp(rimPad,mix).normalize()
      clearHem(hem.array,elbow,forearm,skirtPad,skirtFold+.8*mix*rim,dst)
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
    update({sleeves},dt?:number){left(sleeves,dt);right(sleeves,dt)},
    covered(a,b,c,{sleeves}){return sleeves&&!!(inside[a]&&inside[b]&&inside[c])}
  }
}
