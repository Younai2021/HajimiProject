import { build } from 'esbuild'
import { createRequire } from 'node:module'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createCanvas, loadImage, Image, Path2D } from '@napi-rs/canvas'
import { pcScene } from '../../scripts/pc-scene.mjs'
import { encode, probe } from '../render/encode.mjs'

import { acting } from './acting.mjs'
let bundle
export async function portraitSource(){
  bundle??=build({entryPoints:['video/promo/portrait.ts'],bundle:true,platform:'node',
    format:'cjs',write:false,plugins:[pcScene],target:'node22'})
  return (await bundle).outputFiles[0]
}
export function opacity(f,windows,fade){
  const span=windows.find(([a,b])=>a<=f && f<b)
  if(!span)return 0
  if(!fade)return 1
  const [a,b]=span, k=Math.min(fade,Math.floor((b-a-1)/2))
  if(!k)return 1
  const x=Math.min(1,(f-a)/k,(b-1-f)/k)
  return x*x*(3-2*x)
}

export async function renderAvatar({clips,frames,windows,fade,side,sample,config},out){
  if(!windows.length)return
  const size=config.host?900:540
  const source=await portraitSource()
  if(config.host)side=0
  const iris=readFileSync('hajimi card/eyes-iris.jpg')
  const ticks=[]
  let i=0
  const cast=clips.length?clips:[{startMs:0,mood:config.mood??"微笑"}]
  for(let f=0;f<frames;f++){
    const ms=f*1000/60
    while(i+1<cast.length && cast[i+1].startMs<=ms)i++
    const c=cast[i], t=ms-c.startMs
    ticks.push([f,opacity(f,windows,fade),side,c.mood,t>=0&&t<1000/60?c.ear:null,sample(c.id,t),acting(c,t,side)])
  }
  // Subtitle styling, layout and replacement footage do not invalidate the portrait.
  const key=createHash('sha256').update(source.contents).update(iris).update(JSON.stringify(ticks)).digest('hex')
  const file=join(out,'avatar.mov'),stamp=join(out,'avatar.key')
  if(existsSync(file)&&existsSync(stamp)&&readFileSync(stamp,'utf8')===key){
    probe(file,size,size,frames,true)
    console.log('复用透明头像轨')
    return
  }
  const {context}=await import('../render/angle.mjs')
  const gl=context(size,size)
  const globals={document:{createElement:()=>createCanvas(1,1)},Image,Path2D}
  const previous=Object.getOwnPropertyDescriptors(globalThis)
  try{
    Object.assign(globalThis,globals)
    const mod={exports:{}}
    new Function('module','exports','require',source.text)(mod,mod.exports,createRequire(import.meta.url))
    const step=await mod.exports.portrait(gl,await loadImage(iris))
    const blank=Buffer.alloc(size*size*4)
    function* feed(){
      let last=-Infinity
      for(const tick of ticks){
        const [f,alpha]=tick
        if(!alpha){yield blank;continue}
        // Settle springs before each visible span. Skip long hidden intervals.
        for(let n=Math.max(last+1,f-90);n<f;n++){
          if(n<0)step(n,0,side,cast[0].mood,undefined,undefined,ticks[0][6])
          else step(...ticks[n])
        }
        yield step(...tick)
        last=f
        if(f%60===0)console.log('头像',f,'/',frames)
      }
    }
    await encode(file,size,size,frames,feed())
    writeFileSync(stamp,key)
  } finally {
    gl.close()
    for(const name of Object.keys(globals)){
      if(previous[name])Object.defineProperty(globalThis,name,previous[name])
      else delete globalThis[name]
    }
  }
}
