import {BufferAttribute,Quaternion,Vector3,MathUtils} from 'three'
import type {EmotionFrame} from './emotion'

export type ForelockMode='natural'|'flutter'|'spike'|'still'

// The Blender Crown contains the face too. Locate the collapsed root of
// fringe.ts's forelock ribbon, then read its exported cross sections.
export function forelock(position:BufferAttribute){
  const v=new Vector3()
  let start=0
  while(start<position.count && v.fromBufferAttribute(position,start)
    .distanceToSquared(root)>1e-9)start++
  // The two collapsed ends have one fewer vertex than the 54 interior rows.
  const rowCount=56,width=41,size=rowCount*width-2
  if(start+size>position.count)throw Error('Missing Crown forelock')
  const rows=Array.from({length:rowCount},(_,i)=>{
    const first=start+Math.max(0,i*width-1),count=i===0||i===rowCount-1?width-1:width
    const points=Array.from({length:count},(_,j)=>new Vector3().fromBufferAttribute(position,first+j))
    const center=points.reduce((c,p)=>c.add(p),new Vector3()).divideScalar(count)
    return {first,points,center}
  })
  if(rows[rowCount-1].center.distanceTo(new Vector3(.313,1.356,.132))>.02)
    throw Error('Unexpected Crown forelock topology')

  // Rotate successive segments, carrying their painted cross sections along.
  // Integrating from the fixed root avoids shrinking the hook during release.
  const up=new Vector3(.12,1,-.32).normalize()
  const segments=rows.map(({center},i)=>{
    const delta=center.clone().sub(rows[Math.max(0,i-1)].center)
    const straighten=new Quaternion().setFromUnitVectors(delta.clone().normalize(),up)
    return {delta,straighten}
  })
  const cursor=new Vector3(),q=new Quaternion(),bend=new Quaternion()
  let mode:ForelockMode='still',time=0
  // Exact critically damped step. Reversing a cue retains velocity instead
  // of starting a new exponential curve at maximum speed.
  function channel(){
    let value=0,speed=0
    return {get value(){return value},step(on:boolean|number,rate:number,dt:number,snap=false){
      if(snap){speed=0;return value=Number(on)}
      const end=Number(on),x=value-end,k=speed+rate*x,decay=Math.exp(-rate*dt)
      value=end+(x+k*dt)*decay
      speed=(speed-rate*k*dt)*decay
      if(Math.abs(value-end)<.0005&&Math.abs(speed)<.01){value=end;speed=0}
      return value
    }}
  }
  const swing=channel(),flutter=channel(),straight=channel(),bounce=channel()
  return {
    contains(index:number){return index>=start&&index<start+size},
    get mode(){return mode},
    get raised(){return mode==='spike'||straight.value>.33},
    get moving(){return !!(swing.value||flutter.value||bounce.value||mode==='natural'||mode==='flutter'||straight.value!==Number(mode==='spike'))},
    play(next:ForelockMode){mode=next},
    update(dt:number,emotion?:EmotionFrame){
      const auto=mode==='natural'?emotion:undefined
      if((!dt&&!auto?.snap)||!this.moving)return
      time+=dt
      const spike=auto?.spike??0
      const rate=mode==='spike'||spike>.45?32:17
      const sway=swing.step(mode==='natural'?1-spike:0,rate,dt,auto?.snap)
      const shake=flutter.step(mode==='flutter',rate,dt)
      const stiff=straight.step(mode==='spike'?1:spike,rate,dt,auto?.snap)
      const hop=bounce.step(auto?.spring??0,27,dt,auto?.snap)
      cursor.copy(rows[0].center)
      for(let i=1;i<rows.length;i++){
        const {first,center,points}=rows[i],{delta,straighten}=segments[i]
        const t=i/(rows.length-1),weight=MathUtils.smoothstep(t,.04,.36)
        const phase=time*2.65-t*.85
        const roll=sway*(.19*Math.sin(phase)+.066*Math.sin(phase*1.71))+
          shake*(.072*Math.sin(time*12-t*1.7)+.024*Math.sin(time*18-t))
        const pitch=sway*.105*Math.cos(phase*.81)+shake*.033*Math.cos(time*12-t)
        q.identity().slerp(straighten,weight*Math.min(1,stiff+.35*hop))
        q.premultiply(bend.setFromAxisAngle(zAxis,weight*roll))
        q.premultiply(bend.setFromAxisAngle(xAxis,weight*pitch))
        cursor.addScaledVector(v.copy(delta).applyQuaternion(q),1-.14*stiff*weight)
        for(let j=0;j<points.length;j++){
          v.copy(points[j]).sub(center).applyQuaternion(q).add(cursor)
          position.setXYZ(first+j,v.x,v.y,v.z)
        }
      }
      position.addUpdateRange(start*3,size*3)
      position.needsUpdate=true
    }
  }
}
const root=new Vector3(0,1.053125,.45),xAxis=new Vector3(1,0,0),zAxis=new Vector3(0,0,1)
