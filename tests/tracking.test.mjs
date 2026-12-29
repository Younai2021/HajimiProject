import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {Matrix4,Euler} from 'three'
import {page} from './published-viewer.mjs'
import {readFile} from 'node:fs/promises'
import {trackingAssets} from '../scripts/tracking-assets.mjs'
import {standaloneHTML} from '../scripts/local-viewer.mjs'
const {outputFiles}=await build({stdin:{contents:"export * from './src/tracking/pose'; export * from './src/tracking/session'",resolveDir:process.cwd()},bundle:true,format:'esm',write:false})
const {trackingPose,trackedLips,cameraSession}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'))
const face=(yaw,scores={})=>({scores,matrix:new Matrix4().makeRotationFromEuler(new Euler(0,yaw,0)).toArray()})

test('Tracking waits for an open-eyed baseline, follows asymmetric expressions and releases lost tracking',()=>{
  const driver=trackingPose()
  for(let i=0;i<9;i++)driver.receive(face(.1,{eyeBlinkLeft:.92}),10*i)
  assert.equal(driver.calibrated,false)
  for(let i=0;i<8;i++)driver.receive(face(.1,{jawOpen:.09}),100+i*33)
  assert(driver.calibrated)
  const sample=(ms,mirror=false)=>({...driver.sample(ms,1,mirror,1,.3)})
  assert.equal(sample(360).jaw,0)
  const data=face(.5,{jawOpen:.61,eyeBlinkLeft:.85,browOuterUpRight:.8,cheekPuff:.7,mouthSmileLeft:.85})
  driver.receive(data,400)
  const first=sample(420)
  assert.ok(first.blinkL>.99&&first.blinkR===0&&first.browR>.9&&first.browL===0)
  assert.ok(first.yaw>.38&&first.yaw<.4&&first.puff>.8&&first.jaw>.8)
  assert.ok(trackedLips(first).greeting>.45)
  const mirror=sample(440,true)
  assert.ok(mirror.blinkR>.99&&mirror.blinkL<.01&&mirror.yaw<-.38&&mirror.smirk<0)
  assert.ok(sample(590,true).jaw>.8)
  assert.ok(sample(1200,true).jaw<.002)
  driver.calibrate()
  assert(!driver.calibrated)
  driver.receive({matrix:[NaN],scores:{}},1500)
  assert(!driver.seen(1500))
})

test('Camera lifecycle releases late permissions, in-flight frames and the worker without audio',async t=>{
  let resolvePermission,resolveFrame,stopped=0,terminated=0,closed=0,worker
  const stream={getTracks:()=>[{stop(){stopped++}}],getVideoTracks:()=>[{}]}
  const video={srcObject:null,readyState:2,currentTime:1,play:async()=>{},pause(){}}
  const env={navigator:{mediaDevices:{getUserMedia:opts=>{
    assert.equal(opts.audio,false)
    return new Promise(resolve=>resolvePermission=resolve)
  }}},window:globalThis,isSecureContext:true,OffscreenCanvas:class {},
    Worker:class {constructor(url){this.url=url;worker=this}postMessage({assets}){this.assets=assets}terminate(){terminated++}},
    createImageBitmap:()=>new Promise(resolve=>resolveFrame=resolve),
    document:{baseURI:'https://localhost/',getElementById:()=>({textContent:'{"worker":"./worker.js"}'})}}
  for(const [k,v] of Object.entries(env)){
    const old=Object.getOwnPropertyDescriptor(globalThis,k)
    Object.defineProperty(globalThis,k,{configurable:true,value:v})
    t.after(()=>old?Object.defineProperty(globalThis,k,old):delete globalThis[k])
  }
  const session=()=>cameraSession(video,()=>{},()=>{})
  const early=session(),pending=early.start()
  early.stop();resolvePermission(stream);await pending
  assert.equal(stopped,1);assert.equal(worker,undefined)
  const active=session(),started=active.start()
  resolvePermission(stream);await started
  assert.equal(worker.url,'https://localhost/worker.js')
  worker.onmessage({data:{ready:true}})
  active.tick(100,.03,false,1,0)
  active.stop();active.stop()
  resolveFrame({close(){closed++}})
  await Promise.resolve()
  assert.deepEqual([stopped,terminated,closed,video.srcObject],[2,1,1,null])

  const embedded={worker:'data:text/javascript;base64,YQ==',sdk:'data:text/javascript;base64,Yg=='}
  env.document.getElementById=()=>({textContent:JSON.stringify(embedded)})
  const local=session(),pendingLocal=local.start()
  resolvePermission(stream);await pendingLocal
  assert.match(worker.url,/^blob:/)
  assert.equal(worker.assets.sdk,embedded.sdk)
  assert.equal(await (await fetch(worker.url)).text(),'a')
  local.stop()
  await assert.rejects(fetch(worker.url))
  assert.deepEqual([stopped,terminated],[3,2])
})

test('Standalone viewer embeds the web build’s tracking resources without external files',async()=>{
  const {site:source,files:tracking}=await trackingAssets(await readFile('index.html','utf8'))
  const illustrations=new Set(source.match(/\.\/hajimi card\/[^"]+\.jpg/g))
  const html=await standaloneHTML({source,tracking,illustrations,style:'body{}',script:'const end="</script>"'})
  assert.ok(!/<script[^>]* src=|\.\/(?:src|tracking-|hajimi card\/|node_modules\/)/.test(html))
  assert.ok(html.includes('<script>const end="<\\/script>"</script>'))
  const assets=text=>JSON.parse(text.match(/id="tracking-assets">([^<]+)/)[1])
  const local=assets(html)
  for(const [key,path] of Object.entries(assets(source))){
    const [header,encoded]=local[key].split(',')
    const type=key==='wasm'?'application/wasm':['model','hand','pose'].includes(key)?'application/octet-stream':'text/javascript'
    assert.equal(header,'data:'+type+';base64')
    assert.ok(Buffer.from(encoded,'base64').equals(tracking.get(path.slice(2))),key)
  }
})

test('Tracking ships local, lazy assets and its own panel outside ordinary controls',async()=>{
  const html=await page()
  const files=JSON.parse(html.match(/id="tracking-assets">([^<]+)/)[1])
  assert.equal(Object.keys(files).length,7)
  for(const path of Object.values(files)){
    assert.match(path,/^\.\/tracking-[a-f0-9]{16}\.(js|wasm|task)$/)
    assert.ok(!html.includes('src="'+path+'"'))
  }
  const panel=html.match(/<section [^>]*id="tracking-panel"[^>]*>[\s\S]+?<\/section>/)[0]
  assert.doesNotMatch(panel,/id="(library|motion|mood|voice|outfit|dock)"/)
  const css=await readFile('src/style.css','utf8')
  assert.match(css,/body\.tracking :is\(\.bottom,#shots,#angles,.*#library-panel\)\{display:none!important\}/)
})
