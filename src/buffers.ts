import * as T from 'three'
import { unzlibSync } from 'fflate'

const linear=Float32Array.from({length:256},(_,i)=>{
  const c=i/255
  return c<=.04045?c/12.92:((c+.055)/1.055)**2.4
})

export function decode(blob:string){
  const encoded=atob(blob)
  const bytes=new Uint8Array(encoded.length)
  for(let i=0;i<bytes.length;i++)bytes[i]=encoded.charCodeAt(i)
  const raw=unzlibSync(bytes)
  return raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.byteLength) as ArrayBuffer
}
export function colors(blob:string,count:number){
  const b=new Uint8Array(decode(blob))
  if(b.length!==count*3)throw new Error('Invalid Blender color buffer')
  const rgb=new Float32Array(b.length)
  for(let i=0;i<b.length;i++)rgb[i]=linear[b[i]]
  return new T.BufferAttribute(rgb,3)
}
