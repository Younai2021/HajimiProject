import {Euler,MathUtils,Matrix4,Quaternion,Vector3} from 'three'

export type Options={fingers:boolean,hands:boolean,upper:boolean,full:boolean}
export const disabled=():Options=>({fingers:false,hands:false,upper:false,full:false})
export type Point={x:number,y:number,z:number,visibility?:number}
export type Hand={left:boolean,points:Point[],score:number}
export type Detection={pose?:Point[],hands?:Hand[]}
type Target={rotation:Quaternion,global:boolean,weight:number,time:number}
export type BodyPose=Map<string,Target>
const {clamp}=MathUtils
const vector=(p:Point,mirror:boolean)=>new Vector3(mirror?-p.x:p.x,-p.y,-p.z)
const finite=(p:Point)=>p&&[p.x,p.y,p.z].every(Number.isFinite)
const ok=(p:Point)=>finite(p)&&(p.visibility??1)>.48
const valid=(v:Vector3)=>v.lengthSq()>1e-8
const rotation=(x:number,y:number,z:number)=>new Quaternion().setFromEuler(new Euler(x,y,z))
const fingers=['Thumb','Index','Middle','Ring','Little'],links=['Proximal','Intermediate','Distal']

// All media coordinates are converted into the character's Y-up space.
// Body segments are directions, so a camera cannot stretch PC bone lengths.
export function bodyTracker(){
  const targets:BodyPose=new Map(),output:BodyPose=new Map()
  function receive(frame:Detection,options:Options,mirror:boolean,time:number){
    function put(name:string,q:Quaternion,global=true){
      if(!q.toArray().every(Number.isFinite))return
      targets.set(name,{rotation:q,global,time,weight:1})
    }
    const p=frame.pose
    if(p?.length===33&&(options.hands||options.upper||options.full)){
      const a=p.map(v=>vector(v,mirror))
      const seen=(...indices:number[])=>indices.every(i=>ok(p[i]))
      if((options.upper||options.full)&&seen(11,12,23,24)){
        const across=a[11].clone().sub(a[12]).multiplyScalar(mirror?-1:1)
        const up=a[11].clone().add(a[12]).sub(a[23]).sub(a[24])
        const roll=clamp(-Math.atan2(up.x,Math.max(.05,up.y)),-.47,.47)
        const bend=clamp(Math.atan2(up.z,Math.max(.05,up.y)),-.36,.68)
        const yaw=clamp(-Math.atan2(across.z,Math.max(.05,across.x)),-.85,.85)
        const hips=a[23].clone().sub(a[24]).multiplyScalar(mirror?-1:1)
        const twist=options.full?clamp(-Math.atan2(hips.z,Math.max(.05,hips.x)),-.55,.55):0
        if(options.full)put('Hips',rotation(0,twist,0),false)
        for(const joint of ['Chest','Spine'])put(joint,rotation(.5*bend,.5*(yaw-twist),.5*roll),false)
        const shrug=clamp(Math.atan2(across.y,Math.max(.05,across.x))-roll,-.24,.24)
        for(const side of ['_L','_R'])put('Shoulder'+side,rotation(0,0,shrug),false)
      }
      for(const i of [0,1]){
        const sign=Boolean(i)===mirror?1:-1,side=sign>0?'_L':'_R'
        function aim(name:string,start:number,end:number,leg=false){
          if(!seen(start+i,end+i))return
          const v=a[end+i].clone().sub(a[start+i])
          if(v.length()<.06)return
          v.normalize()
          if(leg)v.y=Math.min(.12,v.y)
          else v.x=sign*Math.max(-.74,sign*v.x)
          if(!valid(v))return
          const axis=leg?new Vector3(0,-1,0):new Vector3(sign,0,0)
          const q=new Quaternion().setFromUnitVectors(axis,v.normalize())
          put(name+side,q)
          if(!leg)put(name+'_Twist'+side,q)
        }
        aim('UpperArm',11,13);aim('LowerArm',13,15)
        if(options.full){
          aim('UpperLeg',23,25,true);aim('LowerLeg',25,27,true)
          if(seen(27+i,31+i)){
            const d=a[31+i].clone().sub(a[27+i])
            put('Foot'+side,rotation(clamp(-Math.atan2(d.y,d.z)-.39,-.46,.6),clamp(Math.atan2(d.x,d.z),-.7,.7),0))
          }
        }
      }
    }
    const used=new Set<string>()
    for(const hand of frame.hands??[]){
      // Hand landmarks have no visibility estimate. Some SDK builds fill
      // this field with zero, so use the handedness score for this stream.
      if(!(hand.score>=.55)||hand.points.length!==21||!hand.points.every(finite))continue
      // HandLandmarker assumes mirrored input. Camera frames are unflipped.
      const sign=hand.left===mirror?1:-1,side=sign>0?'_L':'_R'
      if(used.has(side))continue
      used.add(side)
      const h=hand.points.map(v=>vector(v,mirror))
      const delta=(a:number,b:number)=>h[b].clone().sub(h[a])
      if(options.hands){
        const x=delta(0,9).multiplyScalar(sign).normalize()
        const y=delta(17,5).cross(x).normalize(),z=x.clone().cross(y)
        if(valid(z))put('Hand'+side,new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x,y,z)))
      }
      if(!options.fingers)continue
      for(let i=0;i<5;i++)for(let j=0;j<3;j++){
        const k=1+i*4+j
        const prev=delta(j?k-1:0,k),next=delta(k,k+1)
        if(!valid(prev)||!valid(next))continue
        const bend=clamp(prev.angleTo(next)-.045,0,[1.22,1.48,1.1][j])
        const fan=j?0:clamp((i-2.35)*delta(0,9).angleTo(next)*.34,-.25,.25)
        const q=i===0?rotation(j?0:.22,sign*(j?bend:-.19),-sign*.23*bend):rotation(0,sign*fan,-sign*bend)
        put(fingers[i]+links[j]+side,q,false)
      }
    }
  }
  function sample(now:number,dt:number){
    for(const [name,t] of targets){
      const q=output.get(name)??{...t,rotation:t.rotation.clone(),weight:0}
      const age=now-t.time,live=age<210
      const change=q.rotation.angleTo(t.rotation)
      q.rotation.slerp(t.rotation,1-Math.exp(-dt*(15+Math.min(28,change*30))))
      q.weight+=((live?1:0)-q.weight)*(1-Math.exp(-dt*(live?16:10)))
      if(!live&&q.weight<.001){targets.delete(name);output.delete(name)}
      else output.set(name,q)
    }
    return output
  }
  return {receive,sample,release(){for(const t of targets.values())t.time=-Infinity}}
}
