import * as T from 'three'

// Forearm roll changes the direction of the bend through an oval section.
// Measure along the hinge axis in both frames so rolling an intact elbow
// doesn't trigger a correction. Only the width across the fold may change.
export function elbowVolume(base:Float32Array,faces:Uint16Array,bones:string[]){
  const a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3(),hit=new T.Vector3()
  const line=new T.Ray(),arm=new T.Matrix4()
  const center=new T.Vector3(),normal=new T.Vector3(),axis=new T.Vector3()
  const sides=['L','R'].map(side=>{
    const pivot=new T.Vector3((side==='L'?1:-1)*2.235718,-1.460725,-.068983)
    const up=12*bones.indexOf('UpperArm_'+side),low=12*bones.indexOf('LowerArm_'+side)
    const points:number[]=[],falloff:number[]=[],triangles:number[]=[]
    for(let i=0;i<base.length;i+=3){
      const d=a.fromArray(base,i).distanceTo(pivot)
      if(d>=.47)continue
      points.push(i)
      falloff.push(1-T.MathUtils.smoothstep(d,.22,.47))
    }
    for(let i=0;i<faces.length;i+=3){
      if(a.fromArray(base,3*faces[i]).distanceTo(pivot)<.55)
        triangles.push(3*faces[i],3*faces[i+1],3*faces[i+2])
    }
    function width(p:Float32Array,at:T.Vector3,dir:T.Vector3){
      let total=0
      line.origin.copy(at)
      for(let sign=-1;sign<=1;sign+=2){
        line.direction.copy(dir).multiplyScalar(sign)
        let nearest=Infinity
        for(let i=0;i<triangles.length;i+=3){
          if(line.intersectTriangle(a.fromArray(p,triangles[i]),b.fromArray(p,triangles[i+1]),
            c.fromArray(p,triangles[i+2]),false,hit))nearest=Math.min(nearest,hit.distanceToSquared(at))
        }
        total+=Math.sqrt(nearest)
      }
      return total
    }
    return (coords:Float32Array,m:Float32Array)=>{
      a.set(m[up],m[up+4],m[up+8]).normalize()
      b.set(m[low],m[low+4],m[low+8]).normalize()
      const bend=T.MathUtils.smoothstep(1-a.dot(b),.39,.90)
      if(!bend||normal.crossVectors(a,b).lengthSq()<1e-8)return
      normal.normalize()
      arm.set(m[up],m[up+1],m[up+2],m[up+3],m[up+4],m[up+5],m[up+6],m[up+7],
                m[up+8],m[up+9],m[up+10],m[up+11],0,0,0,1)
      center.copy(pivot).applyMatrix4(arm)
      axis.copy(normal).transformDirection(arm.invert())
      const rest=width(base,pivot,axis),posed=width(coords,center,normal)
      if(!Number.isFinite(rest+posed)||posed>=rest*.95||posed<=0)return
      const gain=bend*Math.min(.096,.95*rest/posed-1)
      for(let i=0;i<points.length;i++){
        const k=points[i],p=a.fromArray(coords,k)
        const distance=b.subVectors(p,center).dot(normal)
        p.addScaledVector(normal,distance*gain*falloff[i]).toArray(coords,k)
      }
    }
  })
  return (coords:Float32Array,m:Float32Array)=>{
    for(const correct of sides)correct(coords,m)
  }
}
