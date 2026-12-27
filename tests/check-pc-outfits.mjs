// Standalone motion regression for the PC viewer. This checks renderable
// geometry, layer state and floor contacts, not triangle intersections.
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {build} from 'esbuild'
import {createCanvas,Path2D} from '@napi-rs/canvas'
import {readFile} from 'node:fs/promises'

globalThis.document={createElement:()=>createCanvas(1,1)}
globalThis.Path2D=Path2D
const require=createRequire(import.meta.url)
const {outputFiles}=await build({
  entryPoints:['src/pcAvatar.ts'],platform:'node',bundle:true,write:false,format:'cjs',
  external:['three','@pixiv/three-vrm-materials-mtoon'],
  plugins:[{name:'scene',setup(build){
    build.onLoad({filter:/generated\/(hajimi|siroino)\.json$/},({path})=>({
      contents:'module.exports=require('+JSON.stringify(path)+')',loader:'js'
    }))
    build.onResolve({filter:/generated\/(hajimi|siroino)\.json$/},args=>args.kind==='require-call'?{path:args.path,external:true}:undefined)
  }}]
})
const lib={}
new Function('module','exports','require',outputFiles[0].text)(lib,{},require)
const {pc,model,root,display,dress}=lib.exports.pcAvatar()
const data=require('../src/generated/siroino.json')
const masks=process.argv.length>2?process.argv.slice(2).map(Number):[0,1,2,3,4,5,6,7]
const sources=['pcAvatar','pcBodice','pcFootwear','pcSkirt','pcSleeves','siroino']
const start=await Promise.all(sources.map(id=>readFile('src/'+id+'.ts','utf8')))
const valid=new WeakSet()
function floor(mesh){
  const g=mesh.geometry,xyz=g.attributes.position.array
  if(!valid.has(g.index)){
    assert.ok(g.index.count>0&&g.index.count%3===0)
    for(const v of g.index.array)assert.ok(3*v<xyz.length)
    valid.add(g.index)
  }
  let bottom=Infinity
  for(let k=0;k<xyz.length;k+=3){
    if(!Number.isFinite(xyz[k]+xyz[k+1]+xyz[k+2]))throw Error('Invalid coordinate in '+mesh.name)
    bottom=Math.min(bottom,xyz[k+1])
  }
  return bottom
}
for(const mask of masks){
  assert.ok(Number.isInteger(mask)&&mask>=0&&mask<8)
  const outfit={sleeves:!!(mask&4),socks:!!(mask&2),shoes:!!(mask&1)}
  display(false,{outfit})
  let frames=0,maxError=0
  const startTime=performance.now()
  for(const [id,clip] of Object.entries(data.clips)){
    for(let frame=0;frame<clip.ticks;frame++){
      pc.sample(id,frame/data.fps)
      dress()
      const ground=floor(pc.mesh)
      let lowest=ground
      for(const mesh of root.children){
        const boot=mesh.name.startsWith('星辉厚底鞋')
        const sock=/^长袜|^针织|^袜足/.test(mesh.name)
        const sleeve=mesh.userData.garment?.startsWith('Arm.')
        const expected=boot?outfit.shoes:sock?outfit.socks:sleeve?outfit.sleeves:true
        assert.equal(mesh.visible,expected)
        if(!mesh.visible)continue
        const y=floor(mesh)
        if(boot)lowest=Math.min(lowest,y)
      }
      const error=Math.abs(lowest+model.position.y-ground)
      if(!(error<1e-5))throw Error([mask,id,frame,error].join(' '))
      maxError=Math.max(maxError,error)
      frames++
    }
  }
  console.log(JSON.stringify({mask,frames,maxError,seconds:(performance.now()-startTime)/1000}))
}
for(const [i,id] of sources.entries()){
  if(start[i]!==await readFile('src/'+id+'.ts','utf8'))console.warn('Source changed during check: '+id)
}
