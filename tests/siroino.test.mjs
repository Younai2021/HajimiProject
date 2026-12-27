import assert from 'node:assert/strict'
import test from 'node:test'
import {readFile} from 'node:fs/promises'
import {createRequire} from 'node:module'
import {build} from 'esbuild'
import {createCanvas,Path2D} from '@napi-rs/canvas'
import {Matrix4,Vector3} from 'three'
import {pcScene} from '../scripts/pc-scene.mjs'

const require=createRequire(import.meta.url)
const data=require('../src/generated/siroino.json')
const catalog=require('../assets/Shapeweld/catalog.json')
const bundle=await build({
  stdin:{contents:"export * from './src/siroino'; export * from './src/pcAvatar'",resolveDir:process.cwd()},
  bundle:true,platform:'node',format:'cjs',write:false,external:['three','@pixiv/three-vrm-materials-mtoon'],
  plugins:[pcScene,{name:'project-scenes',setup(ctx){
    ctx.onLoad({filter:/generated\/(hajimi|siroino)\.json$/},({path})=>({contents:'module.exports=require('+JSON.stringify(path)+')',loader:'js'}))
    ctx.onResolve({filter:/generated\/(hajimi|siroino)\.json$/},args=>args.kind==='require-call'?{path:args.path,external:true}:undefined)
  }}]
})
const lib={}
new Function('module','exports','require',bundle.outputFiles[0].text)(lib,{},require)
const {pcSurface,pcAvatar}=lib.exports

test('PC preserves its original comparison mesh and all 30 motions plus both gestures',()=>{
  const pc=pcSurface(),g=pc.mesh.geometry
  assert.equal(data.source,'SiroinoSotai PC 1.0 / Basis')
  assert.equal(data.fit,'v0.12')
  assert.equal(data.bones.length,60)
  assert.equal(g.attributes.position.count,8421)
  assert.equal(g.index.count,16704*3)
  assert.equal(Object.keys(data.clips).length,32)
  const basis=g.attributes.position.array.slice()
  pc.sample('Original',0)
  const original=g.attributes.position.array.slice()
  const limits=p=>{
    let low=Infinity,high=-Infinity,reach=0
    for(let i=0;i<p.length;i+=3){
      low=Math.min(low,p[i+1]);high=Math.max(high,p[i+1]);reach=Math.max(reach,Math.abs(p[i]))
    }
    return {low,high,reach}
  }
  const a=limits(original),b=limits(basis)
  assert.ok(Math.abs(a.high-b.high)<1e-5&&Math.abs(a.low-b.low)<1e-5)
  assert.ok(a.reach-b.reach>.55)
  // Slice actual triangles, not a band of nearby vertices. Check both the
  // front outline and the depth without including the raised arms.
  function section(p,mm){
    const level=(mm-1484)/140,idx=g.index.array
    let x=0,minY=Infinity,maxY=-Infinity
    for(let k=0;k<idx.length;k++){
      const i=3*idx[k],j=3*idx[k%3===2?k-2:k+1]
      if((p[i+1]>level)===(p[j+1]>level))continue
      const u=(level-p[i+1])/(p[j+1]-p[i+1])
      x=Math.max(x,Math.abs(p[i]+u*(p[j]-p[i])))
      const y=p[i+2]+u*(p[j+2]-p[i+2])
      minY=Math.min(minY,y);maxY=Math.max(maxY,y)
    }
    return [2*x*140,(maxY-minY)*140]
  }
  for(const [z,width,depth] of [[1080,168,127],[900,289,181],[830,304,160],[700,270,136],[540,214,86],[390,250,88],[250,216,60]]){
    const [w,d]=section(basis,z)
    assert.ok(Math.abs(w-width)<5&&Math.abs(d-depth)<6, 'Unexpected section at '+z+' mm')
  }
  assert.ok(section(original,1080)[0]-section(basis,1080)[0]>10)
  // Check the positions of the medial edges, not only the overall span.
  // Symmetric widths alone cannot tell whether a foot is turned out.
  function medialEdge(p,mm){
    const level=(mm-1484)/140,idx=g.index.array
    let near=Infinity
    for(let k=0;k<idx.length;k++){
      const i=3*idx[k],j=3*idx[k%3===2?k-2:k+1]
      if((p[i+1]>level)===(p[j+1]>level))continue
      const u=(level-p[i+1])/(p[j+1]-p[i+1])
      near=Math.min(near,Math.abs(p[i]+u*(p[j]-p[i]))*140)
    }
    return near
  }
  for(const [z,minX] of [[750,11.5],[510,27],[250,45],[40,26],[15,21]]){
    assert.ok(Math.abs(medialEdge(basis,z)-minX)<3,'Inner contour at '+z+' mm')
  }
  // Measure the posed shoulder surface, including clavicle translation.
  // Reference widths are averaged across the front and back at 1633 mm.
  pc.sample('Apose',pc.duration('Apose'))
  for(const [z,width,tolerance] of [[1350,72.7,4],[1280,283.5,5],[1260,296.4,3],[1240,305.8,3],
                                    [1200,324.7,5],[1160,349.4,5],[1100,392.4,6]]){
    const [measured]=section(g.attributes.position.array,z)
    assert.ok(Math.abs(measured-width)<tolerance,
              'A-pose shoulder/arm width at '+z+' mm was '+measured.toFixed(2)+' mm')
  }
  pc.sample('Rest',0)
  assert.deepEqual(g.attributes.position.array,basis)
  for(const item of catalog)assert.ok(Math.abs(pc.duration(item.id)-item.seconds)<.022,item.id)
  for(const [id,clip] of Object.entries(data.clips)){
    assert.equal(clip.offsets.length,clip.ticks+1)
    for(const f of [0,.437,1]){
      pc.sample(id,f*pc.duration(id))
      assert.ok(pc.head.elements.every(Number.isFinite))
      assert.ok(pc.hips.elements.every(Number.isFinite))
      const pos=g.attributes.position
      let floor=Infinity
      for(let i=0;i<pos.count;i++)floor=Math.min(floor,pos.getY(i))
      assert.ok(floor>=-10.6001,id)
      if(f!==.437||!['Backflip','Male_Run2Flip'].includes(id))assert.ok(floor<-10.58,id+' feet '+floor)
    }
  }
  pc.sample('Rest',0)
  assert.deepEqual(g.attributes.position.array,basis)
  assert.ok(pc.head.equals(new Matrix4()))
})

test('Switching clothes on a held frame keeps the same PC mesh, joints and head transform',()=>{
  globalThis.document={createElement:()=>createCanvas(1,1)}
  globalThis.Path2D=Path2D
  const {model,tick,display,dress,pc,root}=pcAvatar()
  const head=model.getObjectByName('头部')
  const rest=model.matrixWorld.clone().invert().multiply(head.matrixWorld)
  const surface=pc.mesh.geometry.attributes.position
  model.rotation.y=.75
  for(const id of ['Rest','Point','Sit_Down','Sitting_Idle','Male_Idle']){
    display(true)
    pc.restore()
    tick(1,.016,0,0,0,'微笑',0,false)
    pc.apply(id,pc.duration(id))
    const held=surface.array.slice()
    for(const show of [true,false,true,false]){
      display(show)
      pc.apply(id,pc.duration(id))
      dress()
      model.updateMatrixWorld(true)
      const target=model.matrixWorld.clone().multiply(pc.head).multiply(rest)
      const drift=Math.max(...target.elements.map((n,i)=>Math.abs(n-head.matrixWorld.elements[i])))
      assert.ok(drift<1e-5)
      assert.equal(model.getObjectByName('素体'),undefined)
      assert.equal(model.getObjectsByProperty('name','SiroinoSotai_PC').length,1)
      assert.equal(pc.mesh.visible,true)
      assert.equal(root.visible,!show)
      if(!show){
        const tail=model.getObjectsByProperty('name','尾巴').find(m=>m.isMesh)
        assert.ok(tail.visible&&tail.geometry.hasAttribute('color'))
      }
      assert.equal(pc.mesh.geometry.attributes.position,surface)
      assert.deepEqual(surface.array,held)
      if(show)assert.equal(pc.mesh.geometry.index.count,16704*3)
    }
  }
})

test('Published viewer defaults to PC clothing, body review keeps the fitted T and A poses',async()=>{
  const src=await readFile('src/main.ts','utf8')
  assert.ok(src.includes("inspectBody(document.body.dataset.start==='body'||location.hash==='#body')"))
  assert.ok(src.includes("pc.apply('Rest',0)"))
  const html=await readFile('dist/Hajimi.html','utf8')
  assert.ok(!html.includes('旧着装'))
  const body=require('../src/generated/hajimi.json').meshes.find(m=>m.id==='Body')
  assert.ok(body.position.length>5000&&!html.includes(body.position.slice(0,5000)))
  assert.ok(html.includes(data.position.slice(0,5000)))
})

test('Manual gestures isolate each PC hand, including on a held frame, then restore the clip',()=>{
  const pc=pcSurface(),p=pc.mesh.geometry.attributes.position.array,rest=p.slice()
  const {L,R}=pc.hands
  for(const id of ['Rest','Original','Male_Idle','Wave','Point']){
    const sample=()=>{pc.sample(id,.25);return p.slice()}
    const baseline=sample()
    L.play('fist');pc.hands.update(.19)
    assert.ok(L.joints[0].weight>L.joints[2].weight)
    assert.equal(L.joints[12].weight,0)
    pc.hands.update(1)
    const left=sample()
    R.play('open');pc.hands.update(1)
    const both=sample()
    let l=0,r=0
    for(let i=0;i<p.length;i++){
      const x=rest[i-i%3]
      if(left[i]!==baseline[i]){assert.ok(x>3.6);l++}
      if(both[i]!==left[i]){assert.ok(x< -3.6);r++}
    }
    assert.ok(l>300&&r>300)
    L.play('soft');pc.hands.update(1)
    assert.notDeepEqual(sample(),both)
    R.play('natural');pc.hands.update(.1)
    R.play('fist');pc.hands.update(.1)
    assert.ok(sample().every(Number.isFinite))
    pc.hands.reset()
    assert.deepEqual(sample(),baseline)
  }
})

test('Natural idle shifts the native hips over planted feet and lifts just one forearm',()=>{
  const pc=pcSurface(),p=pc.mesh.geometry.attributes.position.array,bind=p.slice()
  for(const time of [0,.3,1.45,3.85,5.79]){
    pc.sample('Male_Idle',time)
    const before=p.slice(),hips=pc.hips.elements[12],head=pc.head.elements[12]
    for(const sign of [-1,1]){
      pc.sample('Male_Idle',time,{shift:sign,arm:0,wrist:0,tilt:0})
      for(const j of pc.soles)assert.deepEqual(p.slice(3*j,3*j+3),before.slice(3*j,3*j+3))
      assert.ok((pc.hips.elements[12]-hips)*sign>.04)
      assert.ok((pc.head.elements[12]-head)*sign>.03)
      pc.sample('Male_Idle',time,{shift:0,arm:sign,wrist:sign,tilt:0})
      let reach=0
      for(let i=0;i<p.length;i+=3){
        const d=Math.hypot(p[i]-before[i],p[i+1]-before[i+1],p[i+2]-before[i+2])
        if(bind[i]*sign<0)assert.equal(d,0)
        reach=Math.max(reach,d)
      }
      assert.ok(reach>.36&&reach<.95,'finger displacement '+reach)
      pc.sample('Male_Idle',time)
      assert.deepEqual(p,before)
    }
  }
})

test('All eight PC outfits follow every motion and restore the chosen layers after inspection',async()=>{
  const html=await readFile('dist/Hajimi.html','utf8')
  assert.match(html,/id="outfit"[^>]*aria-controls="outfit-panel"/)
  assert.deepEqual([...html.matchAll(/role="switch" aria-checked="true" data-garment="(\w+)"/g)].map(m=>m[1]),
    ['sleeves','socks','shoes'])
  globalThis.document={createElement:()=>createCanvas(1,1)}
  globalThis.Path2D=Path2D
  const {model,tick,pc,root,display,dress,updateHair}=pcAvatar()
  const garments=root.children
  const byId=id=>garments.find(m=>m.userData.garment===id)
  const boots=garments.filter(m=>m.name.startsWith('星辉厚底鞋'))
  const stockings=garments.filter(m=>m.name.startsWith('针织袜套')||m.name==='袜足')
  assert.equal(boots.length,2)
  assert.equal(stockings.length,3)
  const surface=pc.mesh.geometry.attributes.position
  for(let mask=0;mask<8;mask++){
    const outfit={sleeves:!!(mask&4),socks:!!(mask&2),shoes:!!(mask&1)}
    display(false,{outfit})
    const check=()=>{
      assert.ok(root.visible&&byId('Bodice').visible&&byId('Skirt').visible&&byId('Lining').visible)
      assert.equal(pc.mesh.geometry.attributes.position,surface)
      for(const s of ['L','R'])assert.equal(byId('Arm.'+s).visible,outfit.sleeves)
      for(const m of boots)assert.equal(m.visible,outfit.shoes)
      for(const m of stockings)assert.equal(m.visible,outfit.socks)
      assert.equal(model.getObjectByName('素体'),undefined)
    }
    check()
    const index=pc.mesh.geometry.index
    for(const id of Object.keys(data.clips)){
      pc.restore()
      tick(1,.016,0,0,0,'微笑',0,false)
      pc.apply(id,pc.duration(id)*.453)
      dress()
      check()
      if(['Wave','Male_Idle','Sitting_Idle','Point'].includes(id)){
        updateHair(.016,true)
        model.updateMatrixWorld(true)
        for(const m of garments)if(m.visible)
          assert.ok(m.geometry.attributes.position.array.every(Number.isFinite),id+' / '+m.name)
      }
      let floor=Infinity,sole=Infinity
      for(let i=0;i<surface.count;i++)floor=Math.min(floor,surface.getY(i))
      if(outfit.shoes)for(const m of boots){
        const p=m.geometry.attributes.position
        for(let i=0;i<p.count;i++)sole=Math.min(sole,p.getY(i))
      }
      assert.ok(Math.abs(Math.min(floor,sole)+model.position.y-floor)<1e-5,id)
      if(!outfit.shoes)assert.equal(model.position.y,0)
    }
    const held=surface.array.slice()
    display(true)
    assert.ok(!root.visible&&pc.mesh.visible)
    display(false)
    check()
    assert.equal(pc.mesh.geometry.index,index)
    assert.deepEqual(surface.array,held)
    pc.sample('Rest',0)
    dress()
    for(let i=0;i<pc.binding.palette.length;i++)assert.equal(pc.binding.palette[i],Number([0,5,10].includes(i%12)))
  }
})

test('The PC tail clears the ground through the full sit and seated idle',()=>{
  globalThis.document={createElement:()=>createCanvas(1,1)}
  globalThis.Path2D=Path2D
  const {model,pc,tick,display}=pcAvatar()
  display(false,{outfit:{shoes:false,socks:false,sleeves:false}})
  const tail=model.getObjectsByProperty('name','尾巴').find(m=>m.isMesh)
  const v=new Vector3()
  for(const id of ['Sit_Down','Sitting_Idle']){
    for(let f=0;f<data.clips[id].ticks;f++){
      pc.restore()
      tick(f/data.fps,1/data.fps,0,0,0,'微笑',0,true)
      pc.apply(id,f/data.fps)
      model.updateMatrixWorld(true)
      let floor=Infinity
      for(let i=0;i<tail.geometry.attributes.position.count;i++)
        floor=Math.min(floor,tail.getVertexPosition(i,v).applyMatrix4(tail.matrixWorld).y)
      assert.ok(floor>=-10.6001,id+' frame '+f+' / '+floor)
    }
  }
})
