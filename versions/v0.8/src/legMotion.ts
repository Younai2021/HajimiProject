import * as T from 'three'
import {V,clamp,tau} from './geometry'

// Sagittal gait in the character's own coordinate system (+Z is forward).
// The neutral mesh already has a small bend in the knee.
const smooth=(x:number)=>{const t=clamp(x);return t*t*(3-2*t)}
export const cadence=tau/1.24
const ground=-10.60

function solve(skin:T.SkinnedMesh){
  const [h,k,f]=skin.skeleton.bones
  const hip=h.position.clone(),thigh=k.position.clone(),shin=f.position.clone()
  const ankle=hip.clone().add(thigh).add(shin)
  const a=thigh.length(),b=shin.length()
  const upper=thigh.clone().normalize(),lower=shin.clone().normalize()
  const p=skin.geometry.getAttribute('position')
  let heel=Infinity,toe=-Infinity
  for(let i=0;i<p.count;++i){
    if(p.getY(i)>ground+.0001)continue
    toe=Math.max(toe,p.getZ(i))
    heel=Math.min(heel,p.getZ(i))
  }
  if(!Number.isFinite(toe+heel))throw new Error('Boot does not reach ground')
  const axis=new V(),forward=new V(),bend=new V(),target=new V(),dir=new V()
  const q=new T.Quaternion(),footQ=new T.Quaternion(),right=new V(1,0,0)
  return (p:number,amount:number,dx:number,dy:number)=>{
    if(!amount){
      h.quaternion.identity();k.quaternion.identity();f.quaternion.identity()
      return
    }
    // The planted sole travels back at a constant rate. The swing returns
    // on a Hermite curve with the same velocities at toe-off and contact.
    const stance=.605,step=.822,t=clamp((p-stance)/(1-stance))
    const speed=2*step/stance
    const offset=p<=stance ? step-p*speed :
      -step+2*step*smooth(t)-speed*(1-stance)*t*(1-t)*(1-2*t)
    const roll=amount*(.31*smooth((p-.455)/.225)*(1-smooth((p-.70)/.24))
      -.105*(1-smooth(p/.115)+smooth((p-.86)/.14)))
    const lift=amount*.217*Math.sin(Math.PI*t)**2
    // Rotate about the measured heel or toe, preserving floor contact.
    const pivot=(roll>=0?toe:heel)-ankle.z
    const floor=ground-ankle.y,cs=Math.cos(roll),sn=Math.sin(roll)
    target.set(ankle.x-dx-.041*amount,
      ankle.y-dy+lift+floor*(1-cs)+pivot*sn,
      ankle.z+amount*offset+pivot*(1-cs)-floor*sn)
    axis.subVectors(target,hip)
    const dist=Math.min(a+b-.000001,axis.length())
    axis.normalize()
    const along=(a*a-b*b+dist*dist)/(2*dist)
    forward.set(0,0,1).addScaledVector(axis,-axis.z).normalize()
    bend.copy(hip).addScaledVector(axis,along)
      .addScaledVector(forward,Math.sqrt(Math.max(0,a*a-along*along)))
    h.quaternion.setFromUnitVectors(upper,dir.subVectors(bend,hip).normalize())
    q.setFromUnitVectors(lower,dir.subVectors(target,bend).normalize())
    k.quaternion.copy(h.quaternion).invert().multiply(q)
    f.quaternion.copy(q).invert().multiply(footQ.setFromAxisAngle(right,roll))
  }
}

export function legMotion(legs:T.SkinnedMesh[]){
  const [right,left]=legs.map(solve)
  return (cycle:number,amount:number,pelvis:T.Object3D)=>{
    const turn=(cycle/tau%1+1)%1
    const dx=amount*.102*Math.sin(cycle-.18)
    const dy=-amount*(.024+.083*Math.cos(cycle-.18)**2)
    pelvis.position.set(dx,dy,0)
    right((turn+.5)%1,amount,-dx,dy)
    left(turn,amount,dx,dy)
  }
}
