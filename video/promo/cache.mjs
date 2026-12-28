import { createHash } from 'node:crypto'
import { existsSync, openSync, readSync, closeSync, readFileSync, writeFileSync, statSync } from 'node:fs'
import { basename } from 'node:path'

export const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
export function fingerprint(path){
  const fd=openSync(path,'r'),bytes=Buffer.alloc(1024*1024),h=createHash('sha256')
  try{
    for(let n;(n=readSync(fd,bytes,0,bytes.length,null));)h.update(bytes.subarray(0,n))
    return h.digest('hex')
  }finally{closeSync(fd)}
}
export async function cached(file,settings,produce){
  const key=hash(settings),stamp=file+'.cache'
  if(existsSync(file)&&existsSync(stamp)){
    const [prior,len]=readFileSync(stamp,'utf8').split(' ')
    if(prior===key&&Number(len)===statSync(file).size){
      console.log('复用',basename(file))
      return key
    }
  }
  await produce()
  writeFileSync(stamp,key+' '+statSync(file).size)
  return key
}
