import {BufferAttribute,MathUtils,type BufferGeometry} from 'three'
import {colors,decode} from './buffers'
import {bindForelock} from './forelock'
import reference from './generated/refHair.json'

type Part={
  position:string,color:string,faces:string,uv?:string,shapes?:Record<string,string>
  spine?:number[][],along?:string
}

// Replace complete, disconnected surfaces before skinning. Keep the original
// Crown and Hair objects, so touch picking, style switches and the two existing
// spring systems still see the same objects. Offsets in the small FBX asset
// refer to the matching Blender export, including its split paint corners.
export function refHair(id:'Crown'|'Hair',geo:BufferGeometry){
  const {count,cuts,pieces}=reference[id]
  if(geo.attributes.position.count!==count)throw Error('Mismatched Blender hair asset: '+id)
  const map=new Int32Array(count).fill(-1)
  let kept=0
  for(let i=0;i<count;i++){
    if(!cuts.some(([start,end])=>i>=start&&i<end))map[i]=kept++
  }
  let size=kept,indexCount=0
  const parts=pieces.map((part:Part)=>{
    const p=new Float32Array(decode(part.position))
    const f=new Uint16Array(decode(part.faces))
    const start=size
    size+=p.length/3
    indexCount+=f.length
    return {part,start,p,f}
  })
  const original=geo.index!.array
  const indices=new Uint32Array(original.length+indexCount)
  let cursor=0
  for(let i=0;i<original.length;i+=3){
    const a=map[original[i]],b=map[original[i+1]],c=map[original[i+2]]
    if(a<0&&b<0&&c<0)continue
    if(a<0||b<0||c<0)throw Error('Hair replacement splits an existing strand')
    indices[cursor++]=a
    indices[cursor++]=b
    indices[cursor++]=c
  }
  function retain(src:ArrayLike<number>,dest:Float32Array|Uint8Array|Int16Array,width:number){
    for(let i=0;i<count;i++){
      const j=map[i]
      if(j<0)continue
      for(let k=0;k<width;k++)dest[j*width+k]=src[i*width+k]
    }
  }
  for(const [key,attr] of Object.entries(geo.attributes)){
    const width=attr.itemSize
    const data=key==='skinIndex'?new Uint8Array(size*width):new Float32Array(size*width)
    retain(attr.array,data,width)
    geo.setAttribute(key,new BufferAttribute(data,width))
  }
  const {position,color,uv,skinIndex,skinWeight}=geo.attributes
  for(const {part,start,p,f} of parts){
    position.array.set(p,start*3)
    color.array.set(colors(part.color,p.length/3).array,start*3)
    for(let j=0;j<f.length;j++)indices[cursor++]=start+f[j]
    if(part.spine&&part.along){
      bindForelock(position as BufferAttribute,start,part.spine,new Float32Array(decode(part.along)))
    }
    if(id==='Hair'){
      uv.array.set(new Float32Array(decode(part.uv!)),2*start)
      for(let i=start;i<start+p.length/3;i++){
        const fall=MathUtils.smoothstep(-position.getY(i),.48,1.49)
        skinIndex.setXY(i,0,1)
        skinWeight.setXY(i,1-fall,fall)
      }
    }
  }
  geo.setIndex(new BufferAttribute(indices.slice(0,cursor),1))
  geo.userData.refitHair=true
  return (name:string,encoded:string)=>{
    const data=new Int16Array(size*3)
    retain(new Int16Array(decode(encoded)),data,3)
    for(const {part,start} of parts)data.set(new Int16Array(decode(part.shapes![name])),3*start)
    return data
  }
}
