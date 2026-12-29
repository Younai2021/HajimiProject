import {MathUtils,Vector3} from 'three'

// Sparse, pose-space shape keys on the welded PC body. Build deltas from
// the current bend, before duplicating UV seams. Keep the centre of the
// thigh/calf contact and the joint width, round the two ends of the crease.
export function kneeFold(base:Float32Array,faces:Uint16Array,names:string[]){
  const p=new Vector3(),u=new Vector3(),l=new Vector3(),v=new Vector3(),axis=new Vector3()
  const center=new Vector3(),inside=new Vector3(),across=new Vector3()
  const {smoothstep}=MathUtils
  const keys=['R','L'].map(side=>{
    const upper=12*names.indexOf('UpperLeg_'+side),lower=12*names.indexOf('LowerLeg_'+side)
    const sign=side==='L'?1:-1
    const links=new Map<number,Set<number>>()
    for(let i=0;i<base.length;i+=3)if(sign*base[i]>0&&Math.abs(base[i+1]+6.72)<1.55)links.set(i,new Set())
    for(let i=0;i<faces.length;i+=3)for(let j=0;j<3;j++){
      links.get(3*faces[i+j])?.add(3*faces[i+(j+1)%3]).add(3*faces[i+(j+2)%3])
    }
    const rows=Array.from(links,([i,ring])=>{
      const d=Math.abs(base[i+1]+6.72)
      const outer=smoothstep(base[i+2],.24,.4)
      const pocket=1-smoothstep(base[i+2],.09,.27)
      const mask=(1-smoothstep(d,.23,.91))*(.88*outer+.61*pocket)
      return {i,ring:[...ring],mask,delta:new Vector3()}
    }).filter(row=>row.ring.length)
    return {upper,lower,rows,x:sign*.4733943}
  })
  return (coords:Float32Array,m:Float32Array)=>{
    for(const {upper,lower,rows,x} of keys){
      u.set(m[upper+1],m[upper+5],m[upper+9]).normalize()
      l.set(m[lower+1],m[lower+5],m[lower+9]).normalize()
      const amount=smoothstep(1-u.dot(l),1.07,1.78)
      if(!amount)continue
      axis.crossVectors(u,l).normalize()
      inside.subVectors(u,l).normalize()
      across.addVectors(u,l).normalize()
      for(let j=0;j<3;j++){
        const k=upper+4*j
        center.setComponent(j,m[k]*x-m[k+1]*6.7214146+m[k+2]*.1519772+m[k+3])
      }
      const close=smoothstep(1-u.dot(l),1.17,1.49)
      for(const {i,ring,delta,mask} of rows){
        p.fromArray(coords,i)
        delta.setScalar(0)
        for(const k of ring)delta.add(v.fromArray(coords,k))
        delta.divideScalar(ring.length).sub(p)
        delta.addScaledVector(axis,-delta.dot(axis)).clampLength(0,.045)
        delta.multiplyScalar(mask*amount)
        // Ease both sides toward the bisector, retaining a positive
        // opening that widens progressively away from contact.
        p.sub(center).add(delta)
        const depth=p.dot(inside),h=p.dot(across)
        const zone=smoothstep(depth,.16,.38)*(1-smoothstep(depth,.53,1.29))
        delta.addScaledVector(across,-h*.60*close*zone*(1-smoothstep(Math.abs(h),.045,.25)))
      }
      for(const {i,delta} of rows)p.fromArray(coords,i).add(delta).toArray(coords,i)
    }
  }
}
