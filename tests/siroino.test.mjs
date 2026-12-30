import {viewerBundle,page} from './published-viewer.mjs'
import assert from 'node:assert/strict'
import test from 'node:test'
import {readFile} from 'node:fs/promises'
import {createRequire} from 'node:module'
import {build} from 'esbuild'
import {createCanvas,Path2D} from '@napi-rs/canvas'
import {Box3,Matrix4,OrthographicCamera,Ray,Vector3} from 'three'
import {pcScene} from '../scripts/pc-scene.mjs'
import {jointSections,foldGaps,foldPocket} from './pc-sections.mjs'

const require=createRequire(import.meta.url)
const data=require('../src/generated/siroino.json')
const catalog=require('../assets/Shapeweld/catalog.json')
const bundle=await build({
  stdin:{contents:"export * from './src/siroino'; export * from './src/companion'; export {gestures as touchGestures} from './src/gesturesList'; export {interactionBody} from './src/interactionBody'; export {libraryExpression} from './src/libraryExpression'; export {characterTouch} from './src/characterTouch'; export {emotionRig} from './src/emotion'; export {forelock} from './src/forelock'; export {meshParts} from './src/parts'; export {decodeVrma} from './src/vrmaClip'; export * from './src/pcAvatar'; export {tailGesture,durations} from './src/tailGesture'; export {skinSeams} from './src/pcSkin'",resolveDir:process.cwd()},
  bundle:true,platform:'node',format:'cjs',write:false,external:['three','@pixiv/three-vrm-materials-mtoon'],
  plugins:[pcScene,{name:'project-scenes',setup(ctx){
    ctx.onLoad({filter:/generated\/(hajimi|siroino)\.json$/},({path})=>({contents:'module.exports=require('+JSON.stringify(path)+')',loader:'js'}))
    ctx.onResolve({filter:/generated\/(hajimi|siroino)\.json$/},args=>args.kind==='require-call'?{path:args.path,external:true}:undefined)
  }}]
})
const lib={}
new Function('module','exports','require',bundle.outputFiles[0].text)(lib,{},require)
const {pcSurface,pcAvatar}=lib.exports

test('Bending keeps the PC elbow and knee sections full without inflating the outside',()=>{
  const pc=pcSurface(),joints=jointSections(pc.binding)
  const check=(id,frame,joint,minAngle,minDepth,maxDepth,minRatio=.89)=>{
    pc.sample(id,frame/data.fps)
    const {angle,thickness,ratio,widthRatio}=joints[joint].measure()
    assert.ok(angle>=minAngle,id+' unexpectedly changed its bend')
    assert.ok(thickness>=minDepth&&thickness<=maxDepth&&ratio>=minRatio&&ratio<1.08,
      id+' / '+frame+' / '+joint+' depth '+thickness+' mm, fraction '+ratio)
    return widthRatio
  }
  const elbow=check('Point',60,0,123,40,48)
  assert.ok(elbow>.90&&elbow<1.08,'elbow width during pointing')
  check('Point',60,2,97,40,48)
  check('Point',60,3,80,76,89)
  check('Point',45.5,0,90,40,49)
  const knee=check('Male_WaveDance',329,1,117,77,88)
  assert.ok(knee>.96&&knee<1.05,'knee width during deep flexion')
  // A rolled forearm presents the longer axis of its oval section in the
  // reference pose. Avoid forcing it to that full depth during the flip.
  const rolled=check('Male_Run2Flip',4,2,35,45,52,.79)
  assert.ok(rolled<1.23,'excessive widening during forearm roll')
  check('Sit_Down',data.clips.Sit_Down.ticks-1,1,65,76,89)
  check('Sit_Down',data.clips.Sit_Down.ticks-1,3,65,76,89)
  pc.sample('Rest',0)
  assert.deepEqual(pc.binding.coords,pc.binding.base)
})

test('Forearm roll preserves the transverse section through clapping and thinking',()=>{
  const pc=pcSurface(),sections=jointSections(pc.binding)
  for(const [id,frame,arm] of [['Clap',72,2],['Thinking',36,0]]){
    for(let t=frame-2;t<=frame+2;t+=.5){
      pc.sample(id,t/data.fps)
      const {widthRatio}=sections[arm].measure()
      assert.ok(widthRatio>.90&&widthRatio<1.08,id+' at '+t+' width '+widthRatio)
    }
  }
})

test('Deep flexion opens progressively beyond the inner crease',()=>{
  const pc=pcSurface(),sections=jointSections(pc.binding)
  function check(id,frame,joint,distances){
    pc.sample(id,frame/data.fps)
    const gaps=foldGaps(pc.binding,sections[joint],distances)
    const pocket=foldPocket(pc.binding,sections[joint],joint===0?30:57,distances.at(-1))
    assert.ok(pocket<1,id+' trapped a '+pocket+' mm opening inside the crease')
    assert.ok(gaps[2]<(joint===0?10:5),id+' contact ends too early '+gaps)
    // A pocket can have correct central depth and still pinch shut farther out.
    assert.ok(gaps.every(v=>Number.isFinite(v)&&v>0),id+' missing or inverted crease '+gaps)
    assert.ok(gaps[0]<10,id+' wide notch at the start of the fold '+gaps)
    for(let i=1;i<gaps.length;i++)
      assert.ok(gaps[i]>gaps[i-1]-.35,id+' re-entrant fold at '+distances[i]+' mm '+gaps)
  }
  check('Point',60,0,[34,40,50,60,70,80,90])
  check('Male_WaveDance',329,1,[60,70,80,90,100,110,120,130,140,150,160])
})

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
  const html=await viewerBundle()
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

test('Both thumbs clear the curled fingers through fist transitions',()=>{
  const pc=pcSurface(),{base,coords,joints,weights,bones,count,faces}=pc.binding
  for(const hand of [pc.hands.L,pc.hands.R]){
    hand.play('fist')
    hand.update(.12)
    hand.play('natural')
    hand.update(.25)
    assert.equal(hand.joints[12].weight,0,'an interrupted curl must not start thumb opposition')
  }
  pc.hands.reset()
  const ray=new Ray(),hit=new Vector3()
  function cuts(tri,other){
    for(let i=0;i<3;i++){
      const p=tri[i],q=tri[(i+1)%3]
      ray.origin.copy(p)
      ray.direction.subVectors(q,p).normalize()
      if(ray.intersectTriangle(...other,false,hit)&&p.distanceToSquared(hit)<p.distanceToSquared(q))return true
    }
    return false
  }
  const points=new Map(),thumb=[],fingers=[]
  const digit=Array.from({length:base.length/3},(_,i)=>{
    let best=i*count
    for(let j=best+1;j<(i+1)*count;j++)if(weights[j]>weights[best])best=j
    const name=bones[joints[best]]
    return name.startsWith('Thumb')?2:/^(Index|Middle|Ring|Little)/.test(name)?1:0
  })
  for(let i=0;i<faces.length;i+=3){
    const ids=Array.from(faces.subarray(i,i+3)),kind=ids.map(j=>digit[j]).sort()[1]
    if(!kind)continue
    const vertices=ids.map(j=>{
      if(!points.has(j))points.set(j,new Vector3())
      return points.get(j)
    })
    const group=kind===2?thumb:fingers
    group.push({vertices,box:new Box3()})
  }
  for(const mode of ['natural','fist','open','fist','soft','fist','natural']){
    pc.hands.L.play(mode);pc.hands.R.play(mode)
    for(let frame=1;frame<=24;frame++){
      pc.hands.update(1/30);pc.sample('Apose',pc.duration('Apose'),undefined,1)
      for(const [i,p] of points)p.fromArray(coords,i*3)
      for(const f of fingers)f.box.setFromPoints(f.vertices)
      for(const t of thumb){
        t.box.setFromPoints(t.vertices)
        for(const f of fingers)if(t.box.intersectsBox(f.box)){
          assert.ok(!cuts(t.vertices,f.vertices)&&!cuts(f.vertices,t.vertices),mode+' frame '+frame)
        }
      }
    }
  }
  // In the palm-down bind frame the tip crosses the index towards
  // the middle finger. A dangling thumb also clears the mesh.
  pc.hands.L.play('fist');pc.hands.R.play('fist');pc.hands.update(1)
  pc.sample('Rest',0)
  for(const tip of [1068,1068+4252]){
    assert.ok(coords[3*tip+1]<-1.8&&Math.abs(coords[3*tip+2])<.06)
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
  const html=await page()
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

function tailFixture(){
  globalThis.document={createElement:()=>createCanvas(1,1)}
  globalThis.Path2D=Path2D
  const {model,pc,tick}=pcAvatar()
  const control=lib.exports.tailGesture(model)
  const tail=model.getObjectsByProperty('name','尾巴').find(m=>m.isMesh)
  const p=tail.geometry.attributes.position,v=new Vector3()
  function center(ring){
    if(ring===240)return new Vector3().fromBufferAttribute(p,p.count-1)
    const c=new Vector3()
    for(let i=1;i<=64;i++)c.add(v.fromBufferAttribute(p,64*(ring-1)+i))
    return c.multiplyScalar(1/64)
  }
  function measure(){
    const root=center(24),tip=center(240)
    let length=0,last=root
    for(let i=27;i<=240;i+=3){
      const point=center(i)
      length+=point.distanceTo(last)
      last=point
    }
    return {length,tip,chord:root.distanceTo(tip)}
  }
  function step(time,dt,live=true){
    pc.restore()
    tick(time,dt,0,0,0,'微笑',0,live)
    control.update(dt,0)
    pc.stand()
  }
  return {pc,tick,control,p,center,measure,step,coat:tail.getObjectByName('尾巴短毛')}
}

test('PC tail idle and panel gestures settle on the original curved mesh',()=>{
  const {control,p,center,measure,step,coat}=tailFixture()
  const {durations}=lib.exports
  const rest=p.array.slice(),base=measure()
  assert.ok(base.chord/base.length<.85&&center(168).x<base.tip.x-.3)
  let time=0,last=base.tip,maxStep=0,drift=0
  function frame(){
    step(time+=1/60,1/60)
    const {length,tip}=measure()
    drift=Math.max(drift,Math.abs(length/base.length-1))
    maxStep=Math.max(maxStep,last.distanceTo(tip))
    last=tip
    return tip
  }
  const limits={idle:.18,slow:.18,flick:.7,lift:.46,puff:.85}
  const fur=coat.geometry.attributes.position
  const lengths=()=>Array.from({length:fur.count/6},(_,i)=>
    new Vector3().fromBufferAttribute(fur,i*6).distanceTo(new Vector3().fromBufferAttribute(fur,i*6+5)))
  for(const mode of Object.keys(limits)){
    if(mode!=='idle')control.play(mode)
    let motion=0,flex=0,rise=0,left=0,right=0,hairs
    maxStep=drift=0
    const frames=mode==='idle'?408:Math.ceil(durations[mode]*60)
    for(let f=0;f<frames;f++){
      const tip=frame()
      left=Math.max(left,tip.x)
      right=Math.max(right,-tip.x)
      if(mode==='puff'){
        if(f===42)assert.deepEqual(p.array,rest)
        if(f===58)hairs=lengths()
        if(f===95){
          assert.ok(coat.visible&&hairs.length>=100)
          const chord=center(60).distanceTo(tip)
          const chain=center(60).distanceTo(center(150))+center(150).distanceTo(tip)
          assert.ok(chord/chain>.998&&tip.y>center(60).y,'stiff raised tail')
          lengths().forEach((length,i)=>assert.ok(length<.22&&Math.abs(length-hairs[i])<.00001))
        }
      }else assert.equal(coat.visible,false)
      motion=Math.max(motion,tip.distanceTo(base.tip))
      rise=Math.max(rise,tip.y-base.tip.y)
      // A rigid pendulum would keep every internal chord unchanged.
      flex=Math.max(flex,Math.abs(center(24).distanceTo(tip)-base.chord))
      if(f===42)assert.deepEqual(p.array.subarray(0,64*35*3),rest.subarray(0,64*35*3))
    }
    assert.ok(maxStep<limits[mode],mode+' tip jump '+maxStep)
    assert.ok(drift<.005,mode+' length drift '+drift)
    assert.equal(coat.visible,false)
    if(mode==='flick')assert.ok(left>4&&right>4,'missing flick reversal')
    if(mode==='idle'||mode==='slow')assert.ok(left>2&&right>2,'missing sweep')
    assert.ok(motion>.6&&flex>.15,mode+' lacks internal flex')
    if(mode==='lift')assert.ok(rise>2)
    assert.equal(control.active,false)
    assert.deepEqual(p.array,rest,mode+' did not settle on the original sculpt')
    for(let f=0;f<12;f++)frame()
    if(mode==='idle')assert.notDeepEqual(p.array,rest,'the next idle cycle should already be moving')
    else assert.deepEqual(p.array,rest)
  }
  for(const mode of ['slow','flick','lift','puff','natural']){
    const before=p.array.slice()
    control.play(mode)
    step(time,0)
    assert.deepEqual(p.array,before,'jump on '+mode)
    maxStep=drift=0
    for(let f=0;f<(mode==='natural'?30:mode==='puff'?96:mode==='lift'?160:55);f++)frame()
    assert.ok(maxStep<.85&&drift<.005,'discontinuity switching to '+mode)
    const held=p.array.slice()
    step(time,0)
    assert.deepEqual(p.array,held)
  }
  assert.deepEqual(p.array,rest)
  assert.equal(coat.visible,false)
})

test('Idle tail carries motion along the curve and across the cycle boundary',()=>{
  const {control,p,step,center}=tailFixture(),rest=p.array.slice()
  const peaks=[60,120,240].map(ring=>({ring,x:-Infinity,frame:0}))
  // Measure the heading of the last sections independently. Translating
  // a rigid hook can delay its position peak without rolling the bend.
  const troughs=[148,172,196,220].map(ring=>({ring,yaw:Infinity,frame:0}))
  let before,at,after
  for(let i=1;i<=409;i++){
    step(i/60,1/60)
    for(const entry of peaks){
      const x=center(entry.ring).x
      if(x>entry.x){entry.x=x;entry.frame=i}
    }
    if(i>=90&&i<=201)for(const entry of troughs){
      const dir=center(Math.min(entry.ring+24,236)).sub(center(entry.ring))
      const yaw=Math.atan2(dir.x,-dir.y)
      if(yaw<entry.yaw){entry.yaw=yaw;entry.frame=i}
    }
    if(i===407)before=center(240)
    if(i===408){at=center(240);assert.deepEqual(p.array,rest)}
    if(i===409)after=center(240)
  }
  assert.ok(peaks[0].frame+8<peaks[1].frame&&peaks[1].frame+8<peaks[2].frame)
  for(let i=1;i<troughs.length;i++){
    assert.ok(troughs[i].frame>troughs[i-1].frame+4,'bend stalled before the tip')
    assert.ok(troughs[i].yaw<-.45,'distal section did not join the sweep')
  }
  const incoming=at.clone().sub(before),outgoing=after.clone().sub(at)
  assert.ok(incoming.length()>.001&&outgoing.length()>.001)
  assert.ok(incoming.distanceTo(outgoing)<.002,'velocity changed at the seam')
  // Identical elapsed time, including substeps and a pause in mid-swing.
  function sample(fps){
    control.reset()
    for(let i=1;i<=fps*2;i++)step(i/fps,1/fps)
    const held=p.array.slice()
    step(2,0)
    assert.deepEqual(p.array,held)
    return center(240)
  }
  const at30=sample(30)
  for(const fps of [60,120,144])assert.ok(sample(fps).distanceTo(at30)<.0001)
})

test('PC tail clears the shins during a fast tuck',()=>{
  const {control,pc,tick,center}=tailFixture()
  const v=new Vector3()
  // Probe the shin and heel surface during flips and a high kick,
  // including interpolated samples between the 24 Hz animation keys.
  const {base:body,coords}=pc.binding
  for(const [id,first] of [['Male_Run2Flip',36],['Backflip',36],['samba_dancing',336]]){
    control.reset()
    for(let f=first-36;f<=first+16;f++){
      pc.restore()
      tick(f/60,1/60,0,0,0,'微笑',0,true)
      pc.apply(id,f/60)
      if(f<first)continue
      for(let ring=96;ring<=168;ring+=6){
        const c=center(ring).applyMatrix4(pc.hips)
        let distance=Infinity
        for(let i=0;i<coords.length;i+=3){
          if(body[i+1]>-7)continue
          distance=Math.min(distance,v.fromArray(coords,i).distanceToSquared(c))
        }
        assert.ok(distance>.4**2,id+' heel contact at '+f)
      }
    }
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

test('Dressed idle retains a rounded shoulder cap and a low, broad block heel',()=>{
  globalThis.document={createElement:()=>createCanvas(1,1)}
  globalThis.Path2D=Path2D
  const {pc,root,dress,display}=pcAvatar()
  pc.stand();dress()
  const {coords,faces}=pc.binding
  // Intersect the posed skin with two vertical planes, independent of
  // tessellation. This samples the exposed cap, not the collar or sleeve.
  function top(x){
    let y=-Infinity
    for(let i=0;i<faces.length;i+=3)for(let e=0;e<3;e++){
      const a=3*faces[i+e],b=3*faces[i+(e+1)%3]
      if(coords[a]<=x&&coords[b]>x){
        const t=(x-coords[a])/(coords[b]-coords[a])
        y=Math.max(y,coords[a+1]+(coords[b+1]-coords[a+1])*t)
      }
    }
    return y
  }
  for(const s of [1,-1]){
    const slope=(top(s*90/140)-top(s*120/140))*140/30
    const angle=Math.atan(slope)*180/Math.PI
    assert.ok(angle>13&&angle<19,'shoulder slope: '+angle)
  }
  for(const socks of [true,false]){
    display(false,{outfit:{sleeves:true,shoes:true,socks}})
    for(const side of ['L','R']){
      const p=root.getObjectByName('星辉厚底鞋与蝴蝶结.'+side).geometry.attributes.position
      let back=Infinity,front=-Infinity
      for(let i=0;i<p.count;i++)if(p.getY(i)<-10.35){
        back=Math.min(back,p.getZ(i));front=Math.max(front,p.getZ(i))
      }
      const length=front-back
      let heel=0,arch=Infinity,cap=0
      for(let i=0;i<p.count;i++){
        const u=(p.getZ(i)-back)/length,h=(p.getY(i)+10.96)/length
        if(u<.4&&h<.05)heel=Math.max(heel,u)
        if(u>.36&&u<.4)arch=Math.min(arch,h)
        if(u>.88)cap=Math.max(cap,h)
      }
      assert.ok(heel>.27&&heel<.34,'heel span: '+heel)
      assert.ok(arch>.12&&arch<.22,'arch clearance: '+arch)
      assert.ok(cap>.30&&cap<.39,'toe height: '+cap)
    }
  }
})

test('Viewer idle matches the dressed front plate without changing the mannequin legs or bone lengths',async()=>{
  const src=await readFile('src/main.ts','utf8')
  assert.ok(!src.includes("pc.apply('Male_Idle'"))
  globalThis.document={createElement:()=>createCanvas(1,1)}
  globalThis.Path2D=Path2D
  const {pc,display,dress,model}=pcAvatar()
  const {coords,palette,bones}=pc.binding
  pc.apply('Apose',pc.duration('Apose'))
  const mannequin=coords.slice(),markers=palette.slice()
  function joint(name,x,y,z,sign){
    const offset=12*bones.indexOf(name+(sign===1?'_L':'_R'))
    return new Vector3(sign*x,y-1484,z).multiplyScalar(1/140)
      .applyMatrix4(new Matrix4().set(...palette.slice(offset,offset+12),0,0,0,1)).multiplyScalar(140)
  }
  const arms=sign=>[
    joint('UpperArm',102.736,1279.491,-1.841,sign),
    joint('LowerArm',313.001,1279.498,-9.658,sign),
    joint('Hand',516.102,1279.498,-8.705,sign)
  ]
  const [a,b,c]=arms(1)
  for(const blend of [0,.15,.37,.5,.85,1,0]){
    pc.animate({id:'Apose',time:pc.duration('Apose'),stance:1-blend,breath:0,dt:1/60,cut:true})
    const viewer=coords.slice()
    pc.stand(blend)
    // Allow Float32 rotation round-off and floor alignment below 0.001 mm.
    assert.ok(coords.every((n,i)=>Math.abs(n-viewer[i])<.000005),'viewer standing pose drift')
    for(const [i,name] of bones.entries())if(/^(Hips|UpperLeg|LowerLeg|Foot|Toe)/.test(name))
      assert.deepEqual(palette.slice(i*12,i*12+12),markers.slice(i*12,i*12+12))
    for(const sign of [1,-1]){
      const [s,e,w]=arms(sign)
      assert.ok(Math.abs(s.distanceTo(e)-a.distanceTo(b))<.01)
      assert.ok(Math.abs(e.distanceTo(w)-b.distanceTo(c))<.01)
      if(!blend)assert.ok(Math.abs(sign*w.x-274)<3)
    }
    if(blend===1)assert.deepEqual(coords,mannequin)
  }
  dress()
  // front.jpg is 1279 by 2292. Match crown to shoe sole at the same
  // orthographic scale as the review plate, without fitting each hand.
  const pxPerUnit=128*2107/1597
  const landmarks=[[1078,1090,1190],[1083,1060,1214],[1099,1046,1207],[1108,1032,1196],[1068,1007,1189]]
  for(const [id,x,y] of landmarks)for(const sign of [1,-1]){
    const j=3*(id+(sign===1?0:4252))
    const dx=sign*coords[j]*pxPerUnit+640-x
    const dy=2208-(10.6+coords[j+1]+model.position.y)*pxPerUnit-y
    assert.ok(Math.hypot(dx,dy)<12,'tip '+id+' off by '+dx+', '+dy)
  }
  const held=coords.slice()
  for(let mask=0;mask<8;mask++){
    display(false,{outfit:{sleeves:!!(mask&4),socks:!!(mask&2),shoes:!!(mask&1)}})
    pc.stand();dress()
    assert.deepEqual(coords,held)
    display(true);pc.stand()
    assert.deepEqual(coords,held)
  }
  display(false)
  for(const id of ['Male_Idle','Wave','Bow','Point','Standard_Walk','Rest']){
    pc.apply(id,pc.duration(id))
    pc.stand()
    assert.deepEqual(coords,held,id+' left a pose offset')
  }
  for(const side of ['R','L'])for(const mode of ['fist','open','soft']){
    pc.hands[side].play(mode);pc.hands.update(1);pc.stand()
    const tip=3*(1078+(side==='L'?0:4252)),other=3*(1078+(side==='R'?0:4252))
    assert.notDeepEqual(coords.slice(tip,tip+3),held.slice(tip,tip+3))
    assert.deepEqual(coords.slice(other,other+3),held.slice(other,other+3))
    pc.hands[side].play('natural');pc.hands.update(1);pc.stand()
    assert.deepEqual(coords,held)
  }
  for(const sign of [-1,1]){
    pc.stand(0,{shift:sign,tilt:0,arm:0,wrist:0})
    for(const v of pc.soles)assert.deepEqual(coords.slice(3*v,3*v+3),held.slice(3*v,3*v+3))
    pc.stand(0,{shift:0,tilt:0,arm:sign,wrist:sign})
    assert.notDeepEqual(coords,held)
    pc.stand()
    assert.deepEqual(coords,held)
  }
})

test('PC skin keeps seam normals welded, the navel visible and all original body points stationary across outfit changes',()=>{
  globalThis.document={createElement:()=>createCanvas(1,1)}
  globalThis.Path2D=Path2D
  const {Raycaster}=require('three')
  const {pc,display,dress,root,model}=pcAvatar()
  const {base,coords}=pc.binding,g=pc.mesh.geometry
  const {restPoint,uv,recess,normal,position}=g.attributes
  const count=base.length/3
  assert.equal(uv.count,position.count)
  assert.ok(uv.count>count)
  assert.ok(recess.getX(1211)>.2)
  // Separate parts (including nails) can have coincident bind positions
  // but different normals. Compare to each UV corner's actual PC owner.
  const {skinSeams}=lib.exports
  assert.equal(skinSeams.length,position.count-count)
  const copies=Array.from(skinSeams,(source,k)=>[count+k,source])
  function checkCopies(){
    for(const [i,j] of copies){
      for(const attribute of [normal,position,restPoint])for(let axis=0;axis<3;axis++)
        assert.equal(attribute.getComponent(i,axis),attribute.getComponent(j,axis))
      assert.equal(recess.getX(i),recess.getX(j))
    }
  }
  const plain=pcSurface()
  pc.stand()
  dress()
  plain.sample('Apose',plain.duration('Apose'),undefined,1)
  assert.deepEqual(coords,plain.binding.coords)
  checkCopies()
  model.updateMatrixWorld(true)
  const pit=new Vector3().fromBufferAttribute(position,1211).applyMatrix4(pc.mesh.matrixWorld)
  const ray=new Raycaster(new Vector3(pit.x,pit.y,10),new Vector3(0,0,-1))
  const hits=ray.intersectObjects([pc.mesh,...root.children.filter(m=>m.visible)],false)
  assert.equal(hits[0]?.object.name,'SiroinoSotai_PC')
  assert.ok(Math.abs(hits[0].point.z-pit.z)<.001)
  for(const id of Object.keys(data.clips)){
    const t=pc.duration(id)*.426
    plain.sample(id,t)
    pc.apply(id,t);dress()
    assert.deepEqual(coords,plain.binding.coords)
    checkCopies()
  }
  display(true)
  assert.equal(g.index.count,pc.binding.faces.length)
  display(false)
  checkCopies()
})

test('Tracked head, independent eyes and mouth survive PC fitting and release cleanly',()=>{
  globalThis.document={createElement:()=>createCanvas(1,1)}
  globalThis.Path2D=Path2D
  const avatar=pcAvatar(),{model,pc}=avatar
  const part=name=>model.getObjectByName(name)
  const weight=(name,key)=>part(name).morphTargetInfluences[part(name).morphTargetDictionary[key]]
  pc.stand()
  const before=pc.binding.coords.slice()
  avatar.track({yaw:.35,roll:-.12,pitch:.16,x:.42,y:.11,blinkL:1,blinkR:0,browL:1,browR:0,
    wide:0,smile:.3,jaw:.8,pucker:.1,press:0,puff:.4,frown:0,smirk:0},1,.033,true)
  assert.equal(weight('Lids.L','Blink'),1)
  assert.equal(weight('Lids.R','Blink'),0)
  assert.equal(weight('Iris.L','Out'),.42)
  assert.ok(part('Brows.L').position.y>part('Brows.R').position.y)
  assert.ok(weight('Teeth','招呼')>.4)
  assert.equal(weight('Teeth','招呼'),weight('Tongue','招呼'))
  assert.equal(part('头部').rotation.y,.35)
  assert.ok(pc.binding.coords.every(Number.isFinite))
  assert.notDeepEqual(before,pc.binding.coords)
  pc.restore()
  avatar.tick(1,0,0,0,0,'微笑',0,false)
  pc.stand()
  assert.deepEqual(pc.binding.coords,before)
  assert.equal(weight('Lids.L','Blink'),0)
  assert.equal(weight('Teeth','招呼'),0)
  assert.equal(part('头部').rotation.y,0)
})

test('PC clothing lags the pose, preserves rigid drops and resets on settle or seek',()=>{
  globalThis.document={createElement:()=>createCanvas(1,1)}
  globalThis.Path2D=Path2D
  const {pc,dress,root}=pcAvatar()
  const names=['Skirt','Arm.L','Arm.R']
  const cloth=names.map(id=>root.children.find(m=>m.userData.garment===id).geometry.attributes.position.array)
  const snapshot=()=>cloth.map(p=>p.slice())
  function exact(expected,label){
    for(const [i,p] of cloth.entries())
      assert.ok(p.every((v,j)=>v===expected[i][j]),label+' / '+names[i])
  }
  pc.stand()
  dress()
  const rest=snapshot(),dt=1/data.fps
  // Bounds of the original flared PC fit, in model coordinates. Test
  // against the original cut as well as checking for drift after motion.
  let left=Infinity,right=-Infinity,bottom=Infinity
  for(let i=0;i<rest[0].length;i+=3){
    left=Math.min(left,rest[0][i])
    right=Math.max(right,rest[0][i])
    bottom=Math.min(bottom,rest[0][i+1])
  }
  assert.ok(Math.abs(right-left-5.82731)<.03,'standing skirt lost its flare')
  assert.ok(Math.abs(bottom+7.94383)<.025,'standing drops changed height')
  // Select fabric above the drops and the free edge of the waving cuff
  // in the dressed pose. Track the same vertices throughout the motion.
  function region(p,include){
    const ids=[]
    for(let i=0;i<p.length;i+=3)if(include(p[i],p[i+1]))ids.push(i)
    assert.ok(ids.length>20,'missing garment landmarks')
    return ids
  }
  const train=region(rest[0],(x,y)=>Math.abs(x)>2.1&&y< -6.3&&y> -6.9)
  const cuff=region(rest[2],(_,y)=>y< -4.16)
  function rms(a,b,ids){
    let sum=0
    for(const i of ids)for(let j=i;j<i+3;j++)sum+=(a[j]-b[j])**2
    return Math.sqrt(sum/ids.length)
  }
  // Distances between the four extremal points on each hanging star
  // must stay fixed as it rotates with the ribbon.
  const chords=[]
  for(const sign of [-1,1]){
    const ids=region(rest[0],(x,y)=>sign*x>2&&y< -7.5)
    const tips=[0,1].flatMap(k=>[1,-1].map(s=>
      ids.reduce((a,b)=>s*(rest[0][a+k]-rest[0][b+k])>0?a:b)))
    assert.equal(new Set(tips).size,4)
    for(const i of tips)for(const j of tips)if(i<j)
      chords.push(p=>Math.hypot(p[i]-p[j],p[i+1]-p[j+1],p[i+2]-p[j+2]))
  }
  function play(id,end){
    pc.sample(id,end*dt)
    dress()
    const absolute=snapshot()
    for(let f=0;f<=end;f++){
      pc.sample(id,f*dt)
      dress(f?dt:undefined)
      for(const length of chords)
        assert.ok(Math.abs(length(cloth[0])-length(rest[0]))<1e-5,id+' deformed a pendant')
    }
    return absolute
  }
  const walk=play('Standard_Walk',11),held=snapshot()
  const lag=rms(cloth[0],walk[0],train)
  assert.ok(lag>.02,'train locked to the hips')
  for(let i=0;i<4;i++)dress(0)
  exact(held,'pause advanced the cloth')
  // Keep the skeleton cached. Settling must not require a new pose.
  for(let i=1;i<=1.5*data.fps;i++){
    dress(dt)
    if(i===3){
      const remaining=rms(cloth[0],walk[0],train)
      assert.ok(remaining>1e-4&&remaining<lag,'train snapped or failed to settle')
    }
  }
  exact(walk,'residual motion after 1.5 seconds')
  const wave=play('Wave',24)
  assert.ok(rms(cloth[2],wave[2],cuff)>.008,'cuff locked to the forearm')
  dress()
  exact(wave,'absolute seek retained history')
  pc.stand()
  dress()
  exact(rest,'standing pose drifted')
})

function animatedRig(){
  globalThis.document={createElement:()=>createCanvas(1,1)}
  globalThis.Path2D=Path2D
  return pcAvatar()
}
function matrixFor(pc,name){
  const k=12*pc.binding.bones.indexOf(name)
  return new Matrix4().set(...pc.binding.palette.subarray(k,k+12),0,0,0,1)
}

test('PC breathing moves the chest, shoulders and head, leaving both feet fixed',()=>{
  const {pc}=animatedRig()
  function pose(breath){
    pc.animate({id:'Apose',time:pc.duration('Apose'),stance:1,dt:1/60,cut:true,breath})
    return ['Chest','UpperArm_R','Head','Foot_L','Foot_R'].map(name=>matrixFor(pc,name))
  }
  const rest=pose(0),up=pose(1),down=pose(-1)
  for(let i=0;i<3;i++){
    const height=m=>new Vector3(0,-1.46,0).applyMatrix4(m).y
    assert.ok(height(up[i])>height(rest[i])&&height(rest[i])>height(down[i]))
    assert.ok(height(up[i])-height(down[i])<.09)
  }
  for(let i of [3,4])assert.ok(rest[i].equals(up[i])&&rest[i].equals(down[i]))
  assert.deepEqual(pose(0),rest)
})

test('Walking accepts a right-arm wave and speech without changing either leg or the other arm',()=>{
  const {pc,articulate,model}=animatedRig()
  const lips=model.getObjectByName('脸部 / 动态表情')
  const base={id:'Standard_Walk',time:.29,cut:true,dt:1/60}
  pc.animate(base)
  const joints=['UpperLeg_R','LowerLeg_L','Foot_L','Foot_R','Hand_L','Hand_R']
  const before=joints.map(n=>matrixFor(pc,n))
  const original=lips.morphTargetInfluences.slice()
  pc.animate({...base,waveTime:1.4})
  articulate({smile:.2,greeting:.55,shy:0,round:.15,surprise:0,weight:1})
  assert.notDeepEqual(lips.morphTargetInfluences,original)
  for(let i=0;i<5;i++)assert.ok(before[i].equals(matrixFor(pc,joints[i])),joints[i])
  const wrist=new Vector3(-3.68644,-1.46073,-.06218)
  assert.ok(wrist.clone().applyMatrix4(matrixFor(pc,'Hand_R')).y>wrist.clone().applyMatrix4(before[5]).y+2)
  pc.animate(base)
  assert.ok(matrixFor(pc,'Hand_R').equals(before[5]))
})

test('Interrupting a transition blends from the last visible PC pose, while seek is absolute',()=>{
  const {pc}=animatedRig()
  const tick=(id,time,dt,cut=false)=>pc.animate({id,time,dt,cut})
  tick('Wave',1.4,0,true)
  const {coords}=pc.binding
  const distance=(a,b)=>a.reduce((m,v,i)=>Math.max(m,Math.abs(v-b[i])),0)
  for(const [id,time] of [['Bow',1.98],['Sit_Down',2.5],['Standard_Walk',.32]]){
    const prior=coords.slice()
    tick(id,time,0)
    assert.ok(distance(prior,coords)<.0001,id+' zero-time jump')
    for(let i=0;i<7;i++)tick(id,time,1/60)
    assert.ok(distance(prior,coords)>.04)
  }
  for(let i=0;i<24;i++)tick('Standard_Walk',.32,1/60)
  const end=coords.slice()
  tick('Wave',1,0,true);tick('Standard_Walk',.32,0,true)
  assert.ok(distance(end,coords)<.0001)
})

test('Two-bone contact keeps a small separating gap on claps and reduces lateral walk skid',()=>{
  const pc=pcSurface(),{base,coords}=pc.binding
  const hands=[1,-1].map(s=>{
    const ids=[]
    for(let i=0;i<base.length;i+=3)if(s*base[i]>3.76)ids.push(i)
    return ()=>ids.reduce((min,k)=>Math.min(min,coords[k]*s),Infinity)
  })
  for(let f=0;f<=118;f++){
    const time=f/24
    pc.sample('Clap',time,undefined,0,undefined,{id:'Clap',time,dt:1/24})
    const gap=hands[0]()+hands[1]()
    assert.ok(gap>0,'hands crossed at '+f)
    if(f>=46&&f<=64)for(const s of [1,-1]){
      const palm=new Vector3(3.99*s,-1.54,-.062).applyMatrix4(matrixFor(pc,s>0?'Hand_L':'Hand_R'))
      assert.ok(palm.y<-.99,'high clap lifted the cuffs to the temple locks at '+f)
    }
    if([18,60,72,90].includes(f))assert.ok(gap<.02,'palms apart at '+f)
  }
  function skid(ik){
    const last=[],step=[]
    for(let f=0;f<=140;f++){
      const time=f/120
      pc.sample('Standard_Walk',time,undefined,0,undefined,ik?{id:'Standard_Walk',time,dt:1/120,cut:f===0}:undefined)
      let floor=Infinity
      for(let k=1;k<coords.length;k+=3)floor=Math.min(floor,coords[k])
      assert.ok(Math.abs(floor+10.6)<.001)
      pc.soles.forEach((i,j)=>{
        const p=new Vector3().fromArray(coords,3*i)
        if(last[j]&&Math.max(p.y,last[j].y)<-10.54)step.push(Math.abs(p.x-last[j].x))
        last[j]=p
      })
    }
    assert.ok(step.length>180)
    return [step.reduce((a,b)=>a+b,0)/step.length,Math.max(...step)]
  }
  const raw=skid(false),ik=skid(true)
  assert.ok(ik[0]<raw[0]*.4&&ik[1]<raw[1]*.5)
})

test('Local VRMA drives the fitted PC, keeps stationary soles grounded and preserves jumps',async()=>{
  const {pc}=animatedRig()
  const {decodeVrma}=lib.exports
  assert.throws(()=>decodeVrma(new ArrayBuffer(8)))
  const bind=pc.binding.coords.slice()
  let airborne=false
  for(const {id} of catalog){
    const bytes=await readFile('assets/Shapeweld/'+id+'.vrma')
    const external=decodeVrma(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength))
    assert.ok(external.channels.includes('hips')&&external.duration>0)
    for(const t of [0,.23,.5,.69,1]){
      pc.animate({id:'local',time:external.duration*t,external,cut:true,dt:0})
      assert.ok(pc.binding.palette.every(Number.isFinite),id)
      const {coords}=pc.binding
      let floor=Infinity
      for(let k=1;k<coords.length;k+=3)floor=Math.min(floor,coords[k])
      assert.ok(floor>=-10.601,id)
      if(['Standard_Walk','Sitting_Idle','Wave'].includes(id))assert.ok(floor< -10.59,id)
      if(id==='Backflip'&&floor> -9.5)airborne=true
    }
  }
  assert.ok(airborne)
  pc.apply('Rest',0)
  assert.deepEqual(pc.binding.coords,bind)
})

test('PC ears keep their embedded roots through overlapping cues and release independently',()=>{
  const {model,tick,ears}=animatedRig()
  const [right,left]=model.getObjectsByProperty('name','猫耳').filter(o=>o.isMesh).sort((a,b)=>a.parent.position.x-b.parent.position.x)
  const root=ear=>{
    const p=ear.geometry.attributes.position
    let i=0
    while(i<p.count&&p.getY(i)>-.27)i++
    assert.ok(i<p.count)
    return ()=>new Vector3().fromBufferAttribute(p,i).applyQuaternion(ear.parent.quaternion)
  }
  const anchors=[root(right),root(left)],initial=anchors.map(fn=>fn())
  const step=()=>tick(0,.04,0,0,0,'微笑',0,false)
  ears.play('left');step();step()
  const peak=left.parent.rotation.z
  ears.play('right')
  for(let i=0;i<26;i++){
    step()
    anchors.forEach((fn,k)=>assert.ok(fn().distanceTo(initial[k])<.00001))
    if(i===2)assert.ok(left.parent.rotation.z<peak-.2&&Math.abs(right.parent.rotation.z)>.06)
  }
  assert.equal(ears.mode,'auto')
})

test('Linked expressions move the eyes ahead of the head, keep soles planted and yield lips to speech',()=>{
  const {pc,model,tick,articulate}=animatedRig(),rig=lib.exports.emotionRig(()=>.6)
  const head=model.getObjectByName('头部'),face=model.getObjectByName('脸部 / 动态表情')
  const morph=(mesh,name)=>mesh.morphTargetInfluences[mesh.morphTargetDictionary[name]]
  const iris=model.getObjectByName('Iris.L'),dt=1/60
  let t=0
  function step(x=0){
    t+=dt
    const e=rig.step(dt,true,false)
    pc.restore()
    tick(t,dt,x,0,0,'微笑',0,true,0,0,0,0,0,0,0,false,0,0,undefined,undefined,undefined,0,e)
    pc.animate({id:'Apose',time:pc.duration('Apose'),dt,stance:1,emotion:e})
  }
  step()
  const feet=['Foot_L','Foot_R'].map(name=>matrixFor(pc,name))
  const chest=matrixFor(pc,'Chest')
  step(.5)
  const eye=morph(iris,'Out')/.75,turn=head.rotation.y/.105
  assert.ok(eye>turn*2&&turn>0)
  rig.hold=true
  rig.play('期待')
  for(let i=0;i<45;i++)step()
  assert.ok(!matrixFor(pc,'Chest').equals(chest))
  for(const [i,name] of ['Foot_L','Foot_R'].entries())assert.ok(matrixFor(pc,name).equals(feet[i]))
  rig.play('好奇');for(let i=0;i<45;i++)step()
  assert.ok(head.rotation.z<-.16&&morph(model.getObjectByName('Lids.L'),'Wide')>.5)
  rig.play('生气');for(let i=0;i<45;i++)step()
  const cheek=morph(face,'鼓颊')
  assert.ok(cheek>.8&&cheek<=1)
  articulate({weight:1,smile:.16,round:.2,greeting:.1,surprise:.2,shy:0})
  assert.equal(morph(face,'鼓颊'),cheek)
  rig.play('困倦');for(let i=0;i<95;i++)step()
  assert.ok(morph(face,'圆唇')>.9&&morph(model.getObjectByName('Lids.L'),'Blink')>.99)
  articulate({weight:1,smile:.16,round:.2,greeting:.1,surprise:.2,shy:0})
  assert.ok(Math.abs(morph(face,'圆唇')-.2)<1e-6)
  articulate();assert.ok(morph(face,'圆唇')>.9)
})

test('Manual forelock, ears and tail can interrupt a linked reaction and return to it',()=>{
  const {pc,model,tick,ears}=animatedRig(),parts=lib.exports.meshParts(model)
  const tail=lib.exports.tailGesture(model),p=parts.get('Tail').geometry.attributes.position
  const rig=lib.exports.emotionRig(),tuft=lib.exports.forelock(parts.get('Crown').geometry.attributes.position)
  const ear=parts.get('Ear.L').parent
  tuft.play('natural');rig.hold=true
  let t=0
  const step=(dt=1/60)=>{
    t+=dt
    const e=rig.step(dt,true,false)
    pc.restore();tuft.update(dt,e)
    tick(t,dt,0,0,0,'微笑',0,true,0,0,0,0,0,0,0,false,0,0,undefined,undefined,undefined,0,e)
    if(tail.active)tail.update(dt,0)
    pc.animate({id:'Apose',time:pc.duration('Apose'),dt,stance:1,emotion:e})
    return new Vector3().fromBufferAttribute(p,p.count-1)
  }
  rig.play('惊吓','得意')
  for(let i=0;i<70;i++)step()
  const rest=ear.rotation.x,prior=step()
  assert.ok(tuft.raised)
  tuft.play('still');tail.play('lift');ears.play('back')
  assert.ok(prior.distanceTo(step(0))<.0001)
  for(let i=0;i<70;i++)step()
  assert.ok(!tuft.raised&&!tuft.moving&&ear.rotation.x<rest-.4)
  const lifted=step()
  tuft.play('natural');ears.play('auto');tail.play('natural')
  assert.ok(lifted.distanceTo(step(0))<.0001)
  let prev=lifted
  for(let i=0;i<70;i++){
    const next=step()
    assert.ok(prev.distanceTo(next)<.64,'tail discontinuity at '+i)
    prev=next
  }
  assert.ok(tuft.raised&&!tail.active&&Math.abs(ear.rotation.x-rest)<.025)
})

test('Companion wrist reaches preserve both arm lengths, planted soles and return to rest',()=>{
  const {pc}=animatedRig(),rig=lib.exports.emotionRig(),joints=require('../src/pcJoints.json')
  const position=name=>new Vector3(...joints[name].slice(1)).applyMatrix4(matrixFor(pc,name))
  function pose(b){
    const emotion=rig.step(.05,true,false)
    if(b)lib.exports.accompany(emotion,b)
    pc.animate({id:'Apose',time:pc.duration('Apose'),stance:1,dt:.05,emotion,cut:true})
    const chain=s=>['UpperArm','LowerArm','Hand'].map(n=>position(n+'_'+s))
    return {hands:[chain('L'),chain('R')],feet:['Foot_L','Foot_R'].map(n=>matrixFor(pc,n))}
  }
  const rest=pose()
  for(const name of lib.exports.previews){
    const c=lib.exports.companion()
    c.preview(name)
    let b
    for(let i=0;i<32;i++)b=c.tick(.05,false,true)
    const {hands,feet}=pose(b)
    for(const [i,chain] of hands.entries()){
      const initial=rest.hands[i]
      for(const j of [0,1])assert.ok(Math.abs(chain[j].distanceTo(chain[j+1])-initial[j].distanceTo(initial[j+1]))<1e-5,name)
      assert.ok(feet[i].equals(rest.feet[i]),name)
    }
    if(['整理刘海','拨头发','摸猫耳','调整发夹','揉眼睛','打哈欠','挥手问候'].includes(name)){
      const i=name==='调整发夹'?0:1
      assert.ok(hands[i][2].y>-1.3,name)
      assert.ok(hands[1-i][2].y<-3.8,name)
    }
    if(name==='伸懒腰')assert.ok(hands.every(a=>a[2].y>.35))
    c.cancel()
    for(let i=0;i<10;i++)b=c.tick(.05,false,true)
    assert.deepEqual(pose(b),rest)
  }
})

test('All interaction gestures keep rig lengths, unique body poses and real sole heights',()=>{
  const {touchGestures,interactionBody}=lib.exports
  assert.equal(touchGestures.length,37)
  const pc=pcSurface(),joints=require('../src/pcJoints.json'),time=pc.duration('Apose')
  const point=name=>new Vector3(...joints[name].slice(1)).applyMatrix4(matrixFor(pc,name))
  const idle={shift:0,arm:0,tilt:0,wrist:0},dt=1/60
  function sample(kind,t,side=1,gain=1){
    const behavior={kind,t,side,count:1,gain}
    const body=interactionBody(()=>.43).step(dt,'活泼好动',idle,behavior)
    const emotion={behavior,lean:0,sway:0}
    pc.sample('Apose',time,undefined,1,undefined,{id:'Apose',time,dt,cut:true,stance:1,body,emotion,shoes:false})
    assert.ok(pc.binding.palette.every(Number.isFinite),kind+' at '+t)
    const chain=[]
    for(const side of ['L','R'])for(const [a,b,c] of [['UpperArm','LowerArm','Hand'],['UpperLeg','LowerLeg','Foot']]){
      const [root,mid,end]=[a,b,c].map(name=>point(name+'_'+side))
      chain.push(root.distanceTo(mid),mid.distanceTo(end))
    }
    const sole=[Infinity,Infinity]
    for(let i=0;i<pc.binding.coords.length;i+=3){
      const k=Number(pc.binding.base[i]<0)
      sole[k]=Math.min(sole[k],pc.binding.coords[i+1]+10.6)
    }
    return {action:body.gesture,chain,sole}
  }
  const rest=sample('张望',0,1,0)
  const distinct=new Set()
  for(const kind of touchGestures){
    for(const side of [-1,1]){
      const {action,chain,sole}=sample(kind,.84,side)
      assert.ok(action,kind)
      for(const [i,len] of chain.entries())assert.ok(Math.abs(len-rest.chain[i])<1e-4,kind+' segment '+i)
      if(kind==='开心小跳'||kind==='横跳躲避')assert.ok(Math.min(...sole)>.54,kind)
      else if(kind==='跺脚'||kind==='缩脚'){
        assert.ok(sole[Number(side<0)]>.18&&Math.abs(sole[Number(side>0)])<.003,kind+' support '+side)
      }else assert.ok(sole.every(h=>Math.abs(h)<.005),kind+' sole '+sole)
      if(side===1)distinct.add(['Hips','Chest','Hand_L','Hand_R'].flatMap(name=>point(name).toArray().map(v=>v.toFixed(3))).join('/'))
    }
  }
  assert.equal(distinct.size,touchGestures.length)
  for(const kind of ['开心小跳','横跳躲避','生闷气']){
    for(const t of [.44,2.7]){
      const {sole,action}=sample(kind,t)
      assert.ok(Math.abs(action.travel)+Math.abs(action.spin)<1e-6,kind)
      assert.ok(sole.every(h=>Math.abs(h)<.005),kind+' landing')
    }
  }
  sample('蹲下发呆',1)
  const crouch=point('Hips').y
  sample('生闷气',1)
  assert.ok(point('Hips').y>crouch+1.1)
  assert.ok(matrixFor(pc,'Hips').elements[0]<-.5)
  sample('横跳躲避',1.25)
  assert.ok(point('Hips').x<-.51)
  for(const kind of ['横跳躲避','生闷气']){
    // During an interrupted hold the local clock stands still as gain fades.
    const {sole}=sample(kind,1.25,1,.5)
    assert.ok(Math.min(...sole)>.24,kind+' slid through the return')
  }
})

test('Tail guard, bristling and cradling give the tip distinct paths, then restore the rest curve',()=>{
  const {model,tick,pc}=animatedRig()
  const rig=lib.exports.emotionRig(()=>.4),tail=lib.exports.meshParts(model).get('Tail')
  const coat=tail.getObjectByName('尾巴短毛'),p=tail.geometry.attributes.position
  function sample(kind,t){
    const e=rig.step(.05,false,false)
    if(kind)lib.exports.accompany(e,{kind,t,side:-1,count:1,gain:1,emotion:kind==='猫爪威吓'?'炸毛':undefined})
    pc.restore()
    tick(t,.05,0,0,0,'微笑',0,false,0,0,0,0,0,0,0,false,0,0,undefined,undefined,undefined,0,e)
    pc.animate({id:'Apose',time:pc.duration('Apose'),dt:.05,cut:true,stance:1,emotion:e})
    return new Vector3().fromBufferAttribute(p,p.count-1)
  }
  sample('',0)
  const rest=p.array.slice()
  sample('护尾',.45)
  assert.equal(coat.visible,true)
  const hidden=sample('护尾',1.72)
  assert.ok(hidden.z<-.8&&Math.abs(hidden.x)<1.65)
  const hugged=sample('抱尾巴',1.72)
  assert.ok(hugged.z>1&&hugged.x<-1&&hugged.y>hidden.y+1)
  assert.deepEqual(p.array.slice(0,3*64*33),rest.slice(0,3*64*33))
  sample('猫爪威吓',.68)
  assert.equal(coat.visible,true)
  sample('',0)
  assert.equal(coat.visible,false)
  assert.deepEqual(p.array,rest)
})

test('Ray picking resolves the actual PC surface, ear side, tuft vertex range and visible tail',()=>{
  const {pc,model,dress}=animatedRig(),camera=new OrthographicCamera(-7,7,2,-12,.1,65)
  pc.stand();dress()
  camera.position.z=12;camera.updateMatrixWorld()
  const parts=lib.exports.meshParts(model),tuft=lib.exports.forelock(parts.get('Crown').geometry.attributes.position)
  const pick=lib.exports.characterTouch(model,tuft.contains,pc.binding)
  function hit(x,y,wholeCharacter=false){
    const p=new Vector3(x,y,0).applyMatrix4(model.matrixWorld).project(camera)
    return pick(camera,p.x,p.y,wholeCharacter)
  }
  model.updateMatrixWorld(true)
  assert.equal(hit(-5,0),undefined)
  const crown=parts.get('Crown'),points=crown.geometry.attributes.position
  const tuftPoint=new Vector3()
  for(let i=0;i<points.count;i++){
    if(!tuft.contains(i))continue
    const v=new Vector3().fromBufferAttribute(points,i)
    if(v.y>tuftPoint.y)tuftPoint.copy(v)
  }
  assert.equal(hit(tuftPoint.x,tuftPoint.y-.02)?.region,'碰呆毛')
  assert.equal(hit(0,.58)?.region,'摸头')
  assert.equal(hit(.33,-.4)?.region,'戳脸颊')
  for(const [x,y,region] of [
    [0,.24,'敲额头'],[0,-.4,'点鼻尖'],[0,-.7,'挠下巴'],[.74,.45,'点发夹'],[-.8,-.6,'拨长发'],
    [.72,-1.48,'拍肩膀'],[1.17,-2.2,'拉衣袖'],[2.02,-4.32,'碰手掌'],[.55,-10.4,'碰鞋子']
  ]){
    const picked=hit(x,y,true)
    assert.equal(picked?.region,region)
    if(x)assert.equal(picked.side,Math.sign(x),region)
  }
  assert.equal(hit(.55,-10.4),undefined)
  for(const s of [-1,1])assert.deepEqual(hit(.87*s,1.01),{region:'摸耳朵',side:s})
  model.rotation.y=Math.PI;model.updateMatrixWorld(true)
  assert.equal(hit(.27,-4.42)?.region,'碰尾巴')
  parts.get('Tail').visible=false
  assert.equal(hit(.27,-4.42),undefined)
  assert.equal(hit(.27,-4.42,true)?.region,'其他部位')
  assert.equal(hit(-5,0,true),undefined)
})


test('Paused library scrubs restore the eyes, ears, forelock and tail without editing the captured bones',()=>{
  const {pc,model,tick,articulate}=animatedRig(),parts=lib.exports.meshParts(model)
  const rig=lib.exports.emotionRig(),express=lib.exports.libraryExpression()
  const face=model.getObjectByName('脸部 / 动态表情')
  const morph=(mesh,name)=>mesh.morphTargetInfluences[mesh.morphTargetDictionary[name]]
  const tuft=lib.exports.forelock(parts.get('Crown').geometry.attributes.position)
  const tail=parts.get('Tail').geometry.attributes.position
  tuft.play('natural')
  function seek(id,time,on=true){
    const e=rig.step(0,true,false)
    e.snap=true
    express(e,on?{id,time}:undefined,0,true)
    pc.restore()
    tuft.update(0,e)
    tick(2,0,0,0,0,'微笑',0,true,0,0,0,0,0,0,0,false,0,0,undefined,undefined,undefined,0,e)
    pc.animate({id,time,dt:0,cut:true})
    return {raised:tuft.raised,tip:new Vector3().fromBufferAttribute(tail,tail.count-1),
      ear:parts.get('Ear.R').parent.quaternion.clone(),round:morph(face,'圆唇'),
      eye:morph(model.getObjectByName('Iris.L'),'Out')}
  }
  const a=seek('Surprised',1.14),bones=pc.binding.palette.slice()
  assert.ok(a.raised&&a.round>.35)
  articulate({weight:1,smile:.12,round:.19,greeting:0,surprise:0,shy:0})
  assert.equal(morph(face,'圆唇'),.19)
  const b=seek('Surprised',1.14,false)
  assert.deepEqual(pc.binding.palette,bones)
  assert.ok(!b.raised&&b.round===0&&b.ear.angleTo(a.ear)>.2&&b.tip.distanceTo(a.tip)>.1)
  const left=seek('Thinking',1.12),right=seek('Thinking',3.1)
  assert.ok(Math.abs(left.eye-right.eye)>.2)
  const again=seek('Surprised',1.14)
  assert.ok(again.raised&&again.tip.distanceTo(a.tip)<1e-6&&again.ear.angleTo(a.ear)<1e-6)
  assert.equal(again.round,a.round)
})

test('Interaction moves each free foot, plants the support sole and preserves limb lengths',()=>{
  const pc=pcSurface(),joints=require('../src/pcJoints.json')
  const body=lib.exports.interactionBody(()=>.51),dt=1/30
  const idle={shift:0,arm:0,tilt:0,wrist:0}
  const frame={id:'Apose',time:pc.duration('Apose'),stance:1,dt}
  const apply=motion=>pc.sample(frame.id,frame.time,undefined,1,undefined,{...frame,body:motion})
  const at=name=>new Vector3(...joints[name].slice(1)).applyMatrix4(matrixFor(pc,name))
  apply()
  const rest=pc.binding.coords.slice()
  const pads=()=>pc.soles.map(i=>new Vector3().fromArray(pc.binding.coords,3*i))
  const initial=pads(),lifted=new Set(),landed=new Set()
  let before=initial
  const length=name=>at(name).distanceTo(at(joints[name][0]))
  const links=['L','R'].flatMap(s=>['LowerLeg','Foot','LowerArm','Hand'].map(n=>n+'_'+s))
  const sizes=links.map(length),hips=[],arms=[]
  let previous=at('Hips')
  // Two deliberate transfers separated by a long, quiet stance.
  for(let i=0;i<850;i++){
    idle.shift=i<85?1:i>750?-1:0
    const motion=body.step(dt,'活泼好动',idle)
    apply(motion)
    const current=at('Hips')
    assert.ok(previous.distanceTo(current)<.068,'hip jumped on a change of support')
    previous=current
    hips.push(current.x)
    arms.push(at('Hand_R').sub(at('UpperArm_R')).z)
    const soles=pads()
    let planted=0
    // Heel and forefoot together distinguish a weight-bearing foot from
    // a heel roll, and detect sliding even after a new landing position.
    for(const [j,foot] of [[0,motion.feet.right],[2,motion.feet.left]]){
      const fixed=soles[j].distanceTo(before[j])<1e-5&&soles[j+1].distanceTo(before[j+1])<1e-5
      if(fixed)planted++
      if(foot.lift>.1){
        assert.ok(!fixed&&Math.min(soles[j].y,soles[j+1].y)>-10.51)
        assert.ok((j===0?1:-1)*motion.feet.support>.95)
        lifted.add(j)
      }
      if(fixed&&lifted.has(j)&&soles[j].distanceTo(initial[j])>.2&&soles[j].y< -10.58)landed.add(j)
    }
    assert.ok(planted>=1,'both feet moving at frame '+i)
    before=soles
    links.forEach((name,j)=>assert.ok(Math.abs(length(name)-sizes[j])<1e-5,name))
  }
  assert.ok(Math.max(...hips)-Math.min(...hips)>.32)
  assert.equal(lifted.size,2)
  assert.equal(landed.size,2)
  assert.ok(Math.max(...arms)-Math.min(...arms)>.45)
  for(let i=0;i<16;i++)apply(body.step(dt,undefined,idle))
  assert.deepEqual(pc.binding.coords,rest)
  body.reset()
  apply(body.step(dt,undefined,idle))
  assert.deepEqual(pc.binding.coords,rest)
})

test('An interaction step rolls onto the actual platform or bare toes before lifting',()=>{
  const {pc,dress,display,root,model}=animatedRig(),dt=1/30
  const boots=root.children.filter(m=>m.name.startsWith('星辉厚底鞋'))
  const body=lib.exports.interactionBody(()=>.51),idle={shift:0,arm:0,tilt:0,wrist:0}
  function sole(sign,shoes){
    const a=shoes?boots[sign>0?0:1].geometry.attributes.position.array:pc.binding.coords
    let low=Infinity,heel=Infinity
    for(let i=0;i<a.length;i+=3){
      if(!shoes&&a[i]*sign<=0)continue
      const h=a[i+1]+model.position.y+10.6
      if(a[i+2]<-.08)heel=Math.min(heel,h)
      low=Math.min(low,h)
    }
    return {low,heel}
  }
  let heel=false,roll=false,swing=false
  for(let i=0;i<600;i++){
    idle.shift=i<85?1:0
    const motion=body.step(dt,'活泼好动',idle)
    const step=motion.feet.right
    if(!heel&&step.pitch>.075&&!step.lift&&step.z>.2)heel=true
    else if(!roll&&step.pitch>.075&&!step.lift)roll=true
    else if(!swing&&step.lift>.12)swing=true
    else continue
    for(const shoes of [true,false]){
      display(false,{outfit:{sleeves:true,shoes,socks:shoes}})
      pc.animate({id:'Apose',time:pc.duration('Apose'),stance:1,body:motion,shoes,dt,cut:true})
      dress()
      const free=sole(-1,shoes)
      assert.ok(Math.abs(sole(1,shoes).low)<.002)
      assert.ok(Math.abs(free.low-step.lift)<.002)
      assert.ok(free.heel>.045)
    }
  }
  assert.ok(heel&&roll&&swing)
})
