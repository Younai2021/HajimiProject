import * as T from 'three'
import {colors,decode} from './buffers'
import {clothLag} from './pcDrape'

type Pattern={position:string,index:string,color:string,counts:number[]}

// Detached garments exported by blender/refit/skirt.py. The PC's current
// paint shader and the Blender snapshot both consume linear vertex colour.
export function referenceCloth(data:Pattern,mirror=false,sleeve=false){
  const src=new Int16Array(decode(data.position)),n=src.length/3
  const xyz=Float32Array.from(src,v=>v/3200)
  const Index=n<65536?Uint16Array:Uint32Array
  const faces=new Index(decode(data.index))
  if(mirror)for(let i=0;i<faces.length;i+=3){
    const a=faces[i]
    faces[i]=faces[i+1]
    faces[i+1]=a
  }
  const g=new T.BufferGeometry()
  // A rest-space chart, so embroidery travels with the cloth as it gathers.
  const uv=new Float32Array(n*2)
  for(let i=0;i<n;i++){
    const x=xyz[i*3],y=xyz[i*3+1],z=xyz[i*3+2]-(sleeve?0:.397)
    uv[2*i]=.5+Math.atan2(x,z)/(2*Math.PI)
    uv[2*i+1]=sleeve?(1.8-y)/3.2:(y+8.1)/5.6
  }
  g.setAttribute('uv',new T.BufferAttribute(uv,2))
  g.setIndex(new T.BufferAttribute(faces,1))
  g.setAttribute('color',colors(data.color,n))
  g.setAttribute('position',new T.BufferAttribute(xyz,3))
  return g
}

// The two terminal drops share the train's travel at the eyelet. Use the
// deformed long axis for a rigid turn, leaving the engraved stars unsheared.
export function skirtDrops(source:T.BufferAttribute,posed:T.BufferAttribute,counts:number[]){
  let end=source.count
  const drops=counts.slice(-2).reverse().map(count=>{
    const last=end,start=end-count
    end=start
    let pin=start,tip=start
    for(let i=start;i<last;i++){
      if(source.getY(i)>source.getY(pin))pin=i
      if(source.getY(i)<source.getY(tip))tip=i
    }
    const origin=new T.Vector3().fromBufferAttribute(source,pin)
    const axis=new T.Vector3().fromBufferAttribute(source,tip).sub(origin).normalize()
    const direction=new T.Vector3(),center=new T.Vector3(),p=new T.Vector3()
    const turn=new T.Quaternion(),lag=clothLag(13.4,1.02)
    return (hips:T.Quaternion,dt?:number)=>{
      center.fromBufferAttribute(posed,pin)
      direction.fromBufferAttribute(posed,tip).sub(center)
      direction.addScaledVector(lag(center,dt),.74).normalize()
      turn.setFromUnitVectors(p.copy(axis).applyQuaternion(hips),direction).multiply(hips)
      for(let i=start;i<last;i++){
        p.fromBufferAttribute(source,i).sub(origin).applyQuaternion(turn).add(center)
        posed.setXYZ(i,p.x,p.y,p.z)
      }
    }
  })
  const hips=new T.Quaternion()
  return (inverse:T.Matrix4,dt?:number)=>{
    hips.setFromRotationMatrix(inverse).normalize().invert()
    for(const fit of drops)fit(hips,dt)
  }
}
