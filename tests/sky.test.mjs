import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {createCanvas} from '@napi-rs/canvas'

const compiled=await build({entryPoints:['src/sky.ts'],format:'esm',write:false})
const layers=[]
globalThis.document={
  createElement:()=>createCanvas(1,1),
  querySelector:()=>({append:(...canvases)=>layers.push(...canvases)})
}
const {paintSky,animateSky}=await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].contents).toString('base64'))
delete globalThis.document
const [base,lights]=layers
const pixels=c=>c.getContext('2d').getImageData(0,0,c.width,c.height).data

for(const [w,h] of [[960,540],[390,844]]){
  test(`Sky animates only the light layer and preserves its phase at ${w}x${h}`,()=>{
    paintSky(w,h,1,false)
    const day=pixels(base),start=pixels(lights)
    for(let i=0;i<90;i++)animateSky(1/60)
    const moving=pixels(lights)
    assert.deepEqual(pixels(base),day)
    assert.notDeepEqual(moving,start)
    paintSky(w,h,1,true)
    assert.notDeepEqual(pixels(base),day)
    assert.deepEqual(pixels(lights),moving)
    const photo=createCanvas(1,1)
    paintSky(w,h,2,true,photo)
    const still=pixels(photo)
    assert.equal(photo.width,2*w)
    assert.equal(photo.height,2*h)
    assert.deepEqual(pixels(lights),moving)
    animateSky(0)
    assert.deepEqual(pixels(lights),moving)
    paintSky(w,h,2,true)
    const composite=createCanvas(w*2,h*2).getContext('2d')
    composite.drawImage(base,0,0)
    composite.drawImage(lights,0,0)
    const live=pixels(composite.canvas)
    // Flattening two alpha layers can round slightly differently.
    const difference=live.reduce((sum,v,i)=>sum+Math.abs(v-still[i]),0)
    assert.ok(difference/live.length<.02)
    const before=pixels(lights)
    animateSky(.04)
    assert.notDeepEqual(pixels(lights),before)
    assert.deepEqual(pixels(photo),still)
  })
}
