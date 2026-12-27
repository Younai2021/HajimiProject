// Measure local depth along the bisector of the bend, through the bone pivot.
// Units match the body exporter (140 mm/viewer unit). Exclude unrelated limbs.
import {Matrix4,Vector3,Ray} from 'three'

export function jointSections({base,coords,palette,bones,faces}){
  const sections=[]
  for(const side of ['R','L'])for(const limb of ['Arm','Leg']){
    const sign=side==='R'?-1:1,arm=limb==='Arm'
    const pivot=arm ? new Vector3(sign*2.235718,-1.460725,-.068983)
                    : new Vector3(sign*.473394,-6.721414,.151977)
    const axis=arm?new Vector3(sign,0,0):new Vector3(0,-1,0)
    const upper=bones.indexOf('Upper'+limb+'_'+side)*12
    const lower=bones.indexOf('Lower'+limb+'_'+side)*12
    const candidates=[],point=new Vector3()
    for(let i=0;i<faces.length;i+=3){
      if(point.fromArray(base,3*faces[i]).distanceTo(pivot)>(arm?.72:.98))continue
      candidates.push(3*faces[i],3*faces[i+1],3*faces[i+2])
    }
    const v=new Vector3(),w=new Vector3(),t=new Vector3(),hit=new Vector3()
    const ray=new Ray()
    function depths(p,o,d){
      return [1,-1].map(sign=>{
        ray.origin.copy(o)
        ray.direction.copy(d).multiplyScalar(sign)
        let min=Infinity
        for(let i=0;i<candidates.length;i+=3){
          if(ray.intersectTriangle(v.fromArray(p,candidates[i]),w.fromArray(p,candidates[i+1]),
            t.fromArray(p,candidates[i+2]),false,hit))min=Math.min(min,o.distanceToSquared(hit))
        }
        return Math.sqrt(min)*140
      })
    }
    function matrix(i){return new Matrix4().set(...palette.subarray(i,i+12),0,0,0,1)}
    function measure(){
      const u=matrix(upper),l=matrix(lower)
      const center=pivot.clone().applyMatrix4(u)
      const a=axis.clone().transformDirection(u),b=axis.clone().transformDirection(l)
      const angle=a.angleTo(b)*180/Math.PI
      const normal=a.clone().cross(b).normalize()
      const radial=a.clone().sub(b).normalize()
      const inverse=u.invert()
      const original=normal.clone().cross(a).normalize().transformDirection(inverse)
      const [front,back]=depths(coords,center,radial)
      const [x,y]=depths(base,pivot,original)
      const [left,right]=depths(coords,center,normal)
      const [restLeft,restRight]=depths(base,pivot,normal.clone().transformDirection(inverse))
      return {center,normal,radial,a,b,angle,front,back,rest:x+y,thickness:front+back,
        ratio:(front+back)/(x+y),widthRatio:(left+right)/(restLeft+restRight)}
    }
    sections.push({limb,side,pivot,measure})
  }
  return sections
}
// Slice the crease on both sides instead of measuring only the pivot.
// Scan in the plane of flexion, in millimetres from the joint centre.
export function foldGaps(binding,section,distances){
  const {base,coords,faces}=binding
  const {center,a,b,radial}=section.measure()
  const along=a.clone().add(b).normalize()
  const ray=new Ray(),p=new Vector3(),q=new Vector3(),r=new Vector3(),hit=new Vector3()
  const range=section.limb==='Arm'?1.24:2.06
  return distances.map(distance=>{
    const cuts=[]
    ray.origin.copy(center).addScaledVector(radial,-distance/140).addScaledVector(along,-2)
    ray.direction.copy(along)
    for(let k=0;k<faces.length;k+=3){
      const i=3*faces[k]
      p.fromArray(base,i)
      if(p.x*section.pivot.x<=0||p.distanceTo(section.pivot)>range)continue
      if(ray.intersectTriangle(p.fromArray(coords,i),q.fromArray(coords,3*faces[k+1]),
        r.fromArray(coords,3*faces[k+2]),false,hit))cuts.push(140*hit.sub(center).dot(along))
    }
    cuts.sort((x,y)=>x-y)
    return cuts.length===4?cuts[2]-cuts[1]:NaN
  })
}


// Orthographic silhouette scan, in the same bend plane as the comparison
// sheets. A narrow entrance with a wider gap behind it creates a visible hole.
// Keep this distinct from the surface-to-surface measurement above.
export function foldPocket({base,coords,faces},section,start,end){
  const {center,a,b,radial}=section.measure()
  const along=a.clone().add(b).normalize()
  const upper=new Float64Array(end+1).fill(-Infinity)
  const lower=new Float64Array(end+1).fill(Infinity)
  const arm=section.limb==='Arm'
  const point=new Vector3()
  const samples=[]
  for(let i=0;i<base.length;i+=3){
    point.fromArray(base,i)
    if(point.x*section.pivot.x<=0||point.distanceTo(section.pivot)>(arm?1.2:2.1))continue
    const length=arm?(point.x-section.pivot.x)*Math.sign(point.x):section.pivot.y-point.y
    point.fromArray(coords,i).sub(center).multiplyScalar(140)
    samples[i/3]={x:point.dot(along),y:-point.dot(radial),length}
  }
  for(let k=0;k<faces.length;k+=3){
    for(let j=0;j<3;j++){
      const p=samples[faces[k+j]],q=samples[faces[k+(j+1)%3]]
      if(!p||!q||q.y<=p.y)continue
      for(let y=Math.max(start,Math.ceil(p.y));y<=end&&y<q.y;y++){
        const t=(y-p.y)/(q.y-p.y),x=p.x+t*(q.x-p.x)
        if(p.length+t*(q.length-p.length)<0)upper[y]=Math.max(upper[y],x)
        else lower[y]=Math.min(lower[y],x)
      }
    }
  }
  let peak=0,pocket=0
  for(let y=start;y<=end;y++){
    const gap=Math.max(0,lower[y]-upper[y])
    if(!Number.isFinite(gap))throw Error('Incomplete profile at '+y+' mm')
    peak=Math.max(peak,gap)
    pocket=Math.max(pocket,peak-gap)
  }
  return pocket
}

