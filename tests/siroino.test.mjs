import assert from 'node:assert/strict'
import test from 'node:test'
import {readFile} from 'node:fs/promises'
import {createRequire} from 'node:module'
import {build} from 'esbuild'
import {createCanvas,Path2D} from '@napi-rs/canvas'
import {Matrix4,Vector3} from 'three'
import {pcScene} from '../scripts/pc-scene.mjs'
import {jointSections,foldGaps,foldPocket} from './pc-sections.mjs'

const require=createRequire(import.meta.url)
const data=require('../src/generated/siroino.json')
const catalog=require('../assets/Shapeweld/catalog.json')
const bundle=await build({
  stdin:{contents:"export * from './src/siroino'; export * from './src/pcAvatar';export {skinSeams} from './src/pcSkin'",resolveDir:process.cwd()},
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

test('Viewer idle matches the dressed front plate without changing the mannequin legs or bone lengths',async()=>{
  const src=await readFile('src/main.ts','utf8')
  assert.ok(src.includes('else pc.stand(ease(apart),idlePose)'))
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
    pc.stand(blend)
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
