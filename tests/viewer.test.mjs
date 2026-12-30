import {site,viewerBundle,page} from './published-viewer.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile,readdir,writeFile} from 'node:fs/promises'
import {inflateSync} from 'node:zlib'
import { build } from 'esbuild'
import { irisViews } from './iris-visibility.mjs'
import { Box3,OrthographicCamera,Raycaster, Vector3 } from 'three'
const entries=['controls','legMotion','face','parts','blender','articulation','tailGesture','handGesture','renderStyle']
const compiled=await build({stdin:{contents:entries.map(file=>"export * from './src/"+file+"'").join(';'),resolveDir:process.cwd()},bundle:true,format:'esm',platform:'node',write:false})
const lib=await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].contents).toString('base64'))

test('Full view keeps the character above the dock on desktop and phone screens',()=>{
 for(const [w,h,top,foot] of [[1440,900,88,105],[900,710,80,97],[390,844,103,155],[375,667,103,155],[320,560,103,155],[844,390,46,54]]){
  const bounds=lib.cameraBounds(w,h,100)
  const toScreen=y=>h*(.5+(bounds.center-y)/bounds.height)
  assert.ok(toScreen(1.63)>top && toScreen(-10.61)<h-foot,'framing '+w+'x'+h)
  assert.ok(bounds.width>7.3)
  assert.ok(lib.cameraBounds(w,h,100,1).height<bounds.height)
 }
})
test('Close-up keeps the forelock and chin in view including safe areas',()=>{
 for(const [w,h,top,foot] of [[1440,900,0,0],[740,580,0,0],[320,560,0,0],[390,844,59,34],[844,390,0,21],[660,320,0,0]]){
  const b=lib.cameraBounds(w,h,100,1,top,foot)
  const toScreen=y=>h*(.5+(b.center-y)/b.height)
  const portrait=w<=740&&(h>560||w<=h)
  const short=h<=560&&w>h
  const spaceAbove=top+(short?53:portrait?123:82)
  const spaceBelow=foot+(short?65:portrait?188:88)
  assert.ok(toScreen(1.59)>spaceAbove && toScreen(-.855)<h-spaceBelow,'close-up '+w+'x'+h)
  assert.ok(b.width>=3.19-1e-8)
 }
})
test('The four detailed cameras fit between both control bars at 100%',()=>{
 for(const [w,h,top,foot] of [[1440,900,0,0],[761,566,0,0],[740,570,0,0],[320,568,0,0],[390,844,59,34],[844,390,0,21],[660,320,0,0]]){
   const portrait=w<=740&&(h>560||w<=h),short=h<=560&&w>h
   const above=top+(short?81:portrait?154:Math.max(20,.039*h)+104)
   const below=foot+(short?55:portrait?183:88+.044*h)
   for(const [shot,hi,lo,span] of [['head',1.61,-1.08,3.19],['upper',1.66,-3.52,5.29],['skirt',-2.27,-8,6.38],['shoes',-7.29,-10.94,3.7]]){
     const b=lib.cameraBounds(w,h,100,1,top,foot,shot)
     const y=value=>h*(.5+(b.center-value)/b.height)
     assert.ok(y(hi)>above && y(lo)<h-below && b.width>=span-1e-6,shot+' '+w+'x'+h)
   }
 }
})
test('View presets take the nearest route even after many turns',()=>{
 for(let i=-600;i<=600;i++){
  for(const yaw of [0,Math.PI/2,-Math.PI/2,Math.PI,-Math.PI/4,Math.PI/4]){
   const angle=i*.3,target=lib.closest(angle,yaw)
   assert.ok(Math.abs(target-angle)<=Math.PI+1e-8)
   assert.ok(Math.abs(lib.wrap(target-yaw))<1e-8)
  }
 }
})
test('Camera presets accelerate gradually, stay bounded and settle exactly even after interruptions',()=>{
 for(const fps of [24,30,60,120]){
   const step=lib.turnAxis(),dt=1/fps
   let yaw=0
   assert.ok(step(yaw,Math.PI/2,dt)<.017)
   for(const target of [Math.PI/2,-Math.PI/2,0,-.3,.002]){
     for(let n=0;n<2*fps;n++){
       const next=step(yaw,target,dt)
       assert.ok(Math.abs(next-yaw)<=.0811,'abrupt angle step')
       assert.ok(Math.abs(next-target)<=Math.abs(yaw-target)+1e-9)
       yaw=next
     }
     assert.equal(yaw,target)
   }
   for(let n=0;n<3;n++)yaw=step(yaw,Math.PI,dt)
   assert.ok(step(yaw,-1,dt)<yaw)
   assert.equal(step(yaw,1,dt,true),1)
 }
})
test('Orbit keeps the orthographic scale at every depth, including overhead and drag limits',()=>{
 const camera=new OrthographicCamera(-2,2,2.125,-1.875,.1,65)
 const expected=camera.projectionMatrix.clone()
 for(const pitch of [-.52,0,.52,Math.PI/4,lib.overhead,1.35]){
   // Also exercise the previous pitch arguments so a return to the old
   // angle-dependent projection or automatic zoom fails this regression.
   lib.cameraLens(camera,pitch)
   assert.equal(camera.position.z,12)
   assert.ok(expected.equals(camera.projectionMatrix))
   camera.updateMatrixWorld()
   // A pitch around X must preserve the horizontal span of each pair,
   // even though the ear tips and the cheeks move to different depths.
   for(const [x,y,z] of [[1.02,1.44,-.32],[.61,-.28,.39],[.72,.45,.65]]){
     const point=new Vector3(x,y,z).applyAxisAngle(new Vector3(1,0,0),pitch)
     const left=point.clone().setX(-x).project(camera)
     assert.ok(Math.abs(point.project(camera).x-left.x-x)<1e-9)
   }
   for(const zoom of [75,100,150]){
     const args=[390,844,zoom,1,59,34,'head']
     const bounds=lib.cameraBounds(...args,pitch)
     assert.deepEqual(bounds,lib.cameraBounds(...args,0))
     assert.ok(Math.abs(bounds.height*zoom-lib.cameraBounds(390,844,100,1,59,34,'head').height*100)<1e-8)
   }
   const {near,far,projectionMatrix:p}=camera
   for(const depth of [near,1,10,12,15,far]){
     const ndc=new Vector3(1,.5,-depth).applyMatrix4(p)
     assert.ok(Math.abs(ndc.x-.5)<1e-8 && Math.abs(ndc.y-.1875)<1e-8)
     assert.ok(Math.abs(near+(far-near)*(ndc.z*.5+.5)-depth)<1e-7)
     assert.ok(Math.abs(ndc.applyMatrix4(camera.projectionMatrixInverse).z+depth)<1e-8)
   }
 }
})
function createAvatar(scene){
 // Geometry tests run without a GPU. UI and facial artwork are reviewed separately in Chrome.
 const noop=()=>{},ctx=new Proxy({createLinearGradient:()=>({addColorStop:noop}),createRadialGradient:()=>({addColorStop:noop})},{get:(o,k)=>o[k]??noop})
 globalThis.document={createElement:()=>ctx.canvas={getContext:()=>ctx}}
 globalThis.Path2D=class {}
 return lib.blenderCharacter(undefined,scene)
}
test('Full model is finite, arms are bound and feet stay planted during gestures',t=>{
 const a=createAvatar()
 let tri=0,draws=0
 const rig=[]
 a.model.traverse(o=>{
   if(!o.isMesh)return
   ++draws
   tri+=o.geometry.index.count/3
   for(const attr of Object.values(o.geometry.attributes))assert.ok(attr.array.every(Number.isFinite),o.name)
   if(o.isSkinnedMesh){
     rig.push(o)
     const w=o.geometry.attributes.skinWeight.array
     for(let i=0;i<w.length;i+=4)assert.ok(Math.abs(w[i]+w[i+1]+w[i+2]+w[i+3]-1)<1e-5)
   }
 })
 t.diagnostic(tri+' triangles, '+draws+' model meshes')
 assert.deepEqual(rig.map(o=>o.userData.blender).sort(),['Arm.L','Arm.R','Bodice','Body','Hair','Leg.L','Leg.R','Lining'])
 const pelvis=a.model.getObjectByName('腰部')
 const feet=a.model.getObjectByName('衣装')
 const hand=rig.find(o=>o.name==='左臂').skeleton.bones.find(b=>b.name==='腕')
 const run=(wave,bow)=>{
   a.tick(1.2,.016,0,0,0,'微笑',0,false,wave,bow,1.2)
   a.model.updateMatrixWorld(true)
   assert.equal(feet.matrixWorld.elements[13],0)
   return hand.matrixWorld.elements[13]
 }
 const rest=run(0,0)
 assert.ok(run(1,0)>rest+2)
 run(0,1);assert.ok(pelvis.rotation.x>.36)
 assert.equal(run(0,0),rest)
})
test('The walk cycle keeps one sole grounded, clears the arch and returns to the rest pose',()=>{
 const {model,tick}=createAvatar()
 const feet=[]
 model.traverse(o=>{
   if(!o.isSkinnedMesh||!o.name.endsWith('腿'))return
   assert.deepEqual(o.skeleton.bones.map(b=>b.name),['髋','膝','踝'])
   const p=o.geometry.attributes.position
   const ids=[]
   for(let i=0;i<p.count;i++)if(p.getY(i)<-10.01)ids.push(i)
   assert.ok(ids.length>100)
   assert.ok(!ids.some(i=>p.getZ(i)>-.08&&p.getZ(i)<.095&&p.getY(i)<-10.44),'heel and toe must be separate')
   feet.push({o,ids})
 })
 assert.equal(feet.length,2)
 const skirt=model.getObjectByName('衣装').children.find(m=>m.isMesh)
 const v=new Vector3()
 const minY=({o,ids})=>{
   let m=Infinity
   for(const i of ids)m=Math.min(m,o.getVertexPosition(i,v).applyMatrix4(o.matrixWorld).y)
   return m
 }
 const airborne=[0,0]
 for(const amount of [.25,.66,1]){
   for(let i=0;i<48;i++){
     const t=i/48*2*Math.PI/lib.cadence
     tick(t,1/60,0,0,0,'微笑',0,false,0,0,t,amount)
     model.updateMatrixWorld(true)
     const soles=feet.map(minY)
     assert.ok(Math.abs(Math.min(...soles)+10.6)<.001,'sole contact '+soles.join(','))
     soles.forEach((f,j)=>airborne[j]=Math.max(airborne[j],f+10.6))
     assert.ok(skirt.morphTargetInfluences.some(w=>Math.abs(w)>.02))
   }
 }
 assert.ok(airborne.every(height=>height>.16&&height<.36))
 tick(0,.016,0,0,0,'微笑',0,false)
 model.updateMatrixWorld(true)
 for(const {o} of feet)for(const bone of o.skeleton.bones)assert.equal(bone.quaternion.w,1)
 assert.ok(skirt.morphTargetInfluences.every(w=>w===0))
})
// Resolve the same shape keys used by renderer.render, then ray-cast against
// visible triangles. A UV check on the face alone cannot catch a buried iris.
function cameraPose(model,angle){
 const camera=new OrthographicCamera(-2,2,2,-2,.1,65)
 camera.position.z=12
 camera.updateMatrixWorld(true)
 model.rotation.y=angle*Math.PI/180
 model.updateMatrixWorld(true)
 const parts=[]
 model.getObjectByName('头部').traverseVisible(o=>{
   if(!o.isMesh)return
   if(o.userData.blender)o.onBeforeRender(null,null,camera)
   parts.push(o)
 })
 return parts
}
const fromCamera=(parts,target)=>{
 const origin=target.clone();origin.z=4
 return new Raycaster(origin,new Vector3(0,0,-1)).intersectObjects(parts,false)[0]
}
function pupil(model,side){
 const lens=model.getObjectByName('Iris.'+side)
 return lens.getVertexPosition(0,new Vector3()).applyMatrix4(lens.matrixWorld)
}

test('Both actual iris centres clear the fringe, nose and lashes in front and three-quarter views',()=>{
 const {model}=createAvatar()
 const face=model.getObjectByName(lib.FACE)
 const rest=new Box3().setFromBufferAttribute(face.geometry.attributes.position)
 assert.ok(face.material.isMToonMaterial)
 for(const angle of [0,-45,-25,25,45]){
   const parts=cameraPose(model,angle)
   for(const side of ['L','R']){
     const eye=model.getObjectByName('Iris.'+side)
     const centre=pupil(model,side)
     if(angle===0){
       assert.ok(Math.abs(centre.y+(620.1-568)/320)<.001)
       assert.ok(Math.abs(Math.abs(centre.x)-(750.2-640)/320)<.001)
       assert.ok(Math.abs((centre.y-rest.min.y)/(2*Math.abs(centre.x))-1)<.02)
       const uv=eye.geometry.attributes.uv
       assert.ok(Math.abs(uv.getX(0)*2720-(side==='L'?1989:731))<.005)
       assert.ok(Math.abs(uv.getY(0)-.5)<1e-5)
     }
     const hit=fromCamera(parts,centre)
     assert.ok(hit?.object===eye && hit.point.distanceTo(centre)<.002,
       'pupil '+side+' is hidden by '+hit?.object.name+' at '+angle+'°')
   }
 }
})

test('The fringe leaves both frontal irises clear and sweeps smoothly across the far eye from above',async t=>{
 const {model,tick}=createAvatar()
 tick(0,1,0,0,0,'微笑',0,false)
 const frame=irisViews(model,lib.cameraLens)
 const cache=new Map()
 function sample(yaw,pitch){
   const key=yaw+','+pitch
   if(!cache.has(key))cache.set(key,frame(yaw,pitch))
   return cache.get(key)
 }
 for(const side of ['L','R']){
   const sign=side==='L'?1:-1
   const far=(yaw,pitch)=>sample(sign*yaw,pitch)[side]
   const front=sample(0,0)[side]
   assert.equal(front.centre,'Iris.'+side)
   assert.ok(front.ratio>.90)
   assert.equal(front.ratio,front.clear,'no additional frontal iris loss from fringe')
   const overhead=far(25,35)
   let count=0,peak=0,nearMinimum=1
   for(let pitch=25;pitch<=40;pitch++)for(let yaw=20;yaw<=40;yaw++){
     const {ratio,clear,centre}=far(yaw,pitch)
     const near=sample(-sign*yaw,pitch)[side]
     assert.equal(near.centre,'Iris.'+side)
     // The projecting arch can cover the far eye from above. Track its
     // coverage and continuity without flattening the arch to expose it.
     nearMinimum=Math.min(nearMinimum,near.ratio)
     assert.ok(near.ratio>0&&near.ratio<=near.clear&&ratio>=0&&ratio<=clear&&clear<=1)
     if(centre==='Iris.'+side)count++
     if(yaw>20)peak=Math.max(peak,Math.abs(ratio-far(yaw-1,pitch).ratio))
     if(pitch>25)peak=Math.max(peak,Math.abs(ratio-far(yaw,pitch-1).ratio))
   }
   assert.ok(peak<.105,'Abrupt change in projected coverage of '+side+': '+peak)
   t.diagnostic(side+' at 25°/35°: '+(100*overhead.ratio).toFixed(1)+'% of projected area, '+
     count+'/336 centres clear, peak one-degree change '+(100*peak).toFixed(1)+' pp, '+
     'minimum near-eye visibility '+(100*nearMinimum).toFixed(1)+'%')
 }
 // Review the wider pitch range separately. A very oblique view can
 // legitimately be completely occluded by the skull or the other eye.
 for(const yaw of [-90,-60,-45,-30,-15,0,15,30,45,60,90]){
   for(const pitch of [-30,-15,0,15,30,45,60]){
     for(const [side,eye] of Object.entries(sample(yaw,pitch))){
       assert.ok(eye.ratio>=0&&eye.ratio<=eye.clear&&eye.clear<=1)
       if(Math.abs(yaw)<=45&&pitch<=30){
         // At low elevation the narrower bridge exposes the centre of
         // the far eye until the cheek takes over between 45 and 60°.
         if(Math.abs(yaw)===45&&pitch===-30&&((yaw>0)===(side==='L'))){
           assert.equal(eye.centre,'Iris.'+side)
           assert.ok(eye.ratio>.60&&eye.ratio<.85)
           assert.equal(eye.ratio,eye.clear)
         }else if(pitch<=0||yaw===0||((yaw>0)!==(side==='L'))){
           assert.equal(eye.centre,'Iris.'+side,side+' at '+yaw+'°/'+pitch+'°')
         }else{
           // The longer centre sweep can pass over the far pupil in a high view.
           assert.ok(eye.centre==='Fringe'||eye.centre==='Iris.'+side)
         }
       }
       if(Math.abs(yaw)===60&&pitch===-30&&((yaw>0)===(side==='L'))){
         assert.equal(eye.centre,'Face')
         assert.ok(eye.ratio<.02)
       }
       // The FBX bridge leaves a narrow strip of the far iris in profile
       // at 60 degrees. Check its projected area and the turn past it.
       if(Math.abs(yaw)>=60&&Math.abs(pitch)<=15&&((yaw>0)===(side==='L'))){
         if(Math.abs(yaw)===60&&pitch<=0){
           assert.equal(eye.centre,'Iris.'+side)
           assert.ok(eye.ratio>.2&&eye.ratio<.42)
         }else{
           assert.notEqual(eye.centre,'Iris.'+side)
           assert.ok(eye.ratio<(Math.abs(yaw)===60?.08:.01))
         }
       }
     }
   }
 }
 assert.equal(cache.size,747)
 for(const yaw of [-65,65])for(const pitch of [-15,0,15]){
   const side=yaw>0?'L':'R',eye=sample(yaw,pitch)[side]
   assert.notEqual(eye.centre,'Iris.'+side)
   assert.ok(eye.ratio<.01)
 }
 // Keep regular test runs read-only. An audit can export the exact samples
 // used by the assertions. Differences are relative to the previous degree
 // away from centre on each axis. A missing neighbour is left blank.
 if(process.env.HAJIMI_IRIS_CSV){
   const columns=['yaw_deg','pitch_deg']
   for(const iris of ['gold','red'])for(const key of ['visible_pct','no_fringe_pct','centre','yaw_delta_pp','pitch_delta_pp'])
     columns.push(iris+'_'+key)
   const rows=[columns],pct=x=>(100*x).toFixed(3)
   for(const [key,view] of cache){
     const [yaw,pitch]=key.split(',').map(Number)
     const row=[yaw,pitch]
     for(const side of ['L','R']){
       const eye=view[side]
       const step=(x,y)=>{
         const previous=cache.get(x+','+y)
         return previous?pct(eye.ratio-previous[side].ratio):''
       }
       row.push(pct(eye.ratio),pct(eye.clear),eye.centre,
         yaw?step(yaw-Math.sign(yaw),pitch):'',pitch?step(yaw,pitch-Math.sign(pitch)):'')
     }
     rows.push(row)
   }
   await writeFile(process.env.HAJIMI_IRIS_CSV,rows.map(r=>r.join(',')).join('\n')+'\n')
 }
})

test('The frontal skin projection crosses the nose without reflecting a UV triangle',()=>{
 const {model}=createAvatar()
 const face=model.getObjectByName(lib.FACE)
 const {position:p,uv}=face.geometry.attributes
 let checked=0
 for(let i=0;i<p.count;i++){
   if(p.getZ(i)<.12||Math.abs(p.getY(i))>.98)continue
   assert.ok(Math.abs(uv.getX(i)-(.5+.5*p.getX(i)))<1e-5,'reflected front UV at '+i)
   assert.ok(Math.abs(uv.getY(i)-(.5+.5*p.getY(i)))<1e-5,'moved front UV at '+i)
   checked++
 }
 assert.ok(checked>10000)
 const ink=face.getObjectByName('下颌描边')
 assert.equal(ink.geometry,face.geometry)
 assert.equal(ink.morphTargetInfluences,face.morphTargetInfluences)
 assert.doesNotMatch(ink.material.vertexShader,/cameraPosition|viewDirection/)
})

test('Both cheek locks wrap in from the eye corners and divide into staggered points beside the smile',()=>{
 const {model}=createAvatar()
 const geo=lib.meshParts(model).get('Fringe').geometry
 const p=geo.attributes.position
 assert.ok(!geo.getAttribute('profile')&&!geo.morphAttributes.position)
 // The FBX returns are welded. Locate their ends by the inward turn
 // in each height band, independently of texture coordinates.
 for(const sign of [-1,1]){
   function inward(top,bottom){
     let point={x:Infinity}
     for(let i=0;i<p.count;i++){
       const x=sign*p.getX(i),y=p.getY(i),z=p.getZ(i)
       if(y<top&&y>bottom&&x>.3&&x<point.x&&z>.25)point={x,y,z}
     }
     assert.ok(Number.isFinite(point.x),'missing lock at '+bottom)
     return point
   }
   const widths=[-.125,-.18,-.24,-.31,-.37].map(y=>inward(y+.008,y-.008).x)
   // The leading edge now runs across the end of the lash. Compare
   // adjacent sections too, so a small V-shaped cut cannot pass.
   assert.ok(widths[0]>.563&&widths[0]<.608,'outer lash overlap')
   const edge=[-.08,-.10,-.12,-.14,-.16].map(y=>inward(y+.006,y-.006))
   for(const [j,point] of edge.entries()){
     assert.ok(point.x<.61&&point.z>.39,'continuous hair in front of the lash')
     if(j)assert.ok(Math.abs(point.x-edge[j-1].x)<.008,'notch beside the lash')
   }
   for(let j=1;j<widths.length;j++)assert.ok(widths[j]<widths[j-1],'outward kink '+widths)
   const short=inward(-.35,-.44),long=inward(-.46,-.58)
   assert.ok(short.y>-.433&&short.y<-.404&&short.x>.44&&short.x<.48)
   assert.ok(long.y>-.55&&long.y<-.52&&long.x>.39&&long.x<.44)
   assert.ok(short.y-long.y>.096&&short.x-long.x>.024,'two distinct tips next to the smile')
   assert.ok(short.z>.5&&short.z<.55&&long.z>.47&&long.z<.52,'cheek depth')
   assert.ok(short.z-long.z>.014&&short.z-long.z<.05,'short point curls further forward')
   let low=0,rear=0
   for(let i=0;i<p.count;i++){
     const x=sign*p.getX(i),y=p.getY(i),z=p.getZ(i)
     if(x>.41&&x<.55&&z>.355)low=Math.min(low,y)
     if(x>.6&&x<.78&&z<.24)rear=Math.min(rear,y)
   }
   assert.ok(low<long.y-.01&&low>long.y-.045,'lower lock curls back up at the tip')
   assert.ok(rear<low-.016&&rear>-.6,'separate lower layer by the jaw')
 }
})

test('Fringe transparency is feathered over each outer lash only',()=>{
 const {model}=createAvatar()
 const {geometry,material}=lib.meshParts(model).get('Fringe')
 const {position:p,coverage}=geometry.attributes
 assert.ok(coverage.normalized&&coverage.count===p.count&&material.depthWrite)
 assert.ok(material.defines.LASH_VEIL)
 for(const sign of [-1,1]){
   let thinnest=1,feather=0
   for(let i=0;i<p.count;i++){
     const x=sign*p.getX(i),alpha=coverage.getX(i)
     if(x<=0||alpha===1)continue
     assert.ok(x>.49&&x<.70&&Math.abs(p.getY(i)+.113)<.08&&p.getZ(i)>.28)
     thinnest=Math.min(thinnest,alpha)
     if(alpha>.85&&alpha<.98)feather++
   }
   assert.ok(thinnest>.5&&thinnest<.8&&feather>10,'missing partial coverage')
 }
})

test('Orbit leaves the same locks, clips and facial vertices in head space through 360 degrees',()=>{
 const {model,tick}=createAvatar()
 const parts=lib.meshParts(model),head=model.getObjectByName('头部')
 const fringe=parts.get('Fringe')
 // Check the vertex path too. CPU tests cannot see a displacement in GLSL.
 for(const id of ['Fringe','Hair']){
   const {vertexShader}=parts.get(id).material
   assert.equal(vertexShader.match(/modelViewMatrix/g)?.length,1)
   assert.match(vertexShader,/gl_Position\s*=\s*projectionMatrix\s*\*\s*modelViewMatrix/)
   assert.doesNotMatch(vertexShader,/\b(?:cameraPosition|viewMatrix|profile)\b/)
 }
 const set=['Fringe','Swept','Crown','Hair','Clip','Pins'].map(id=>parts.get(id))
 set.push(...[lib.FACE,'Teeth','Tongue'].map(k=>model.getObjectByName(k)))
 const relative=m=>head.matrixWorld.clone().invert().multiply(m.matrixWorld)
 const p=fringe.geometry.attributes.position,rest=p.array.slice()
 for(const [mood,gaze,down,swept] of [['微笑',0,0,false],['开心',.7,0,false],['轻声哦',0,.7,true]]){
   tick(1,.016,gaze,0,0,mood,0,false,0,0,0,0,0,down,0,swept)
   model.rotation.x=0
   cameraPose(model,0)
   const shapes=set.map(m=>m.morphTargetInfluences?.slice())
   const frames=set.map(m=>relative(m).elements)
   for(let a=-180;a<=180;a++){
     model.rotation.x=.61*Math.sin(a*Math.PI/90)
     cameraPose(model,a)
     set.forEach((m,i)=>{
       const error=relative(m).elements.some((x,j)=>Math.abs(x-frames[i][j])>1e-9)
       assert.ok(!error,m.name+' moved at '+a)
       assert.deepEqual(m.morphTargetInfluences,shapes[i])
     })
   }
   assert.deepEqual(p.array,rest)
 }
})
test('A moving orbit adds no impulse to a walking character',()=>{
 const a=createAvatar(),b=createAvatar()
 const joints=({model})=>{
   const parts=lib.meshParts(model),locks=parts.get('Hair')
   const tracked=[locks.parent,parts.get('Tail').parent.parent,model.getObjectByName('星坠.R'),model.getObjectByName('星坠.L')]
   return ()=>[...locks.material.uniforms.swing.value.toArray(),...tracked.flatMap(m=>m.quaternion.toArray())]
 }
 const still=joints(a),moving=joints(b)
 let responds=false
 for(let i=0;i<120;i++){
   const t=i/60
   cameraPose(b.model,i*4)
   for(const actor of [a,b])actor.tick(t,1/60,Math.sin(t*4),0,0,'微笑',0,true,0,0,t,.8)
   assert.deepEqual(still(),moving())
   responds ||= Math.abs(still()[3])>.001
 }
 assert.ok(responds,'real head motion should still create inertia')
})

test('The chin rounds into a single, symmetric jaw and rises toward the neck',()=>{
 const {model}=createAvatar()
 const {index,attributes}=model.getObjectByName(lib.FACE).geometry
 const p=attributes.position
 // Slice the triangles themselves. Subdivision gives the two jaw halves
 // different vertex spacing, so a nearest-vertex check can miss a notch.
 function underside(side,station,pitch=0){
   const cos=Math.cos(pitch),sin=Math.sin(pitch)
   let bottom=0
   for(let k=0;k<index.count;k+=3){
     for(let j=0;j<3;j++){
       const a=index.getX(k+j),b=index.getX(k+(j+1)%3)
       const x=320*(side?p.getZ(a):p.getX(a)),y=320*(side?p.getZ(b):p.getX(b))
       if((x<station)===(y<station))continue
       const t=(station-x)/(y-x)
       const height=p.getY(a)*(1-t)+p.getY(b)*t
       const depth=p.getZ(a)*(1-t)+p.getZ(b)*t
       bottom=Math.max(bottom,568-320*(height*cos-depth*sin))
     }
   }
   return bottom
 }
 // Measurements in the 1280-pixel head guides, with room for the ink.
 const middle=underside(false,0)
 assert.ok(Math.abs(middle-843)<2)
 const shoulders=(underside(false,-20)+underside(false,20))/2
 assert.ok(middle-shoulders>2&&middle-shoulders<4,'rounded tip without a flat ledge')
 const fromBelow=-20*Math.PI/180
 for(const sign of [-1,1]){
   const rise=underside(false,0,fromBelow)-underside(false,sign*10,fromBelow)
   assert.ok(rise>0&&rise<1.5,'smooth centre from below at '+sign)
 }
 // Check each cheek independently. The former rounded cap produced a
 // second bend near x=40 even when all isolated landmarks were in range.
 for(const sign of [-1,1]){
   let previous=middle,slope=0
   for(let x=10;x<=140;x+=10){
     const current=underside(false,sign*x)
     const next=(previous-current)/10
     assert.ok(next>=slope-.015,'jaw changes curvature at '+sign*x)
     assert.ok(next-slope<.29,'abrupt jaw corner at '+sign*x)
     previous=current
     slope=next
   }
 }
 for(const [x,y] of [[10,841],[30,835],[60,820],[90,803],[120,783],[140,763]]){
   const left=underside(false,-x),right=underside(false,x)
   assert.ok(Math.abs(left-right)<1.5,'asymmetric jaw at '+x)
   assert.ok(Math.abs((left+right)/2-y)<3,'cheek arc at '+x)
 }
 // The donor chin sits further back, with its low point at Z ≈ .47.
 const roll=[60,90,120,135,150].map(z=>underside(true,z))
 assert.ok(Math.abs(roll[4]-middle)<2,'chin depth')
 assert.ok(roll[4]-roll[0]>35&&roll[4]-roll[0]<47,'under-jaw slope')
 for(let i=1;i<roll.length;i++)assert.ok(roll[i]>roll[i-1],'fold under the jaw')
 // A frontal pass alone misses a pinch on either side when the underside
 // turns away from the camera. Sample the projected silhouette on each
 // side and check that it bows gently below the chord, never inside it.
 for(const degrees of [18,27,32,40]){
   const pitch=degrees*Math.PI/180
   const centre=underside(false,0,pitch)
   for(const sign of [-1,1]){
     const [inner,mid,outer]=[.06,.11,.22].map(x=>underside(false,sign*320*x,pitch))
     const bulge=mid-(inner+(outer-inner)*(.11-.06)/(.22-.06))
     assert.ok(bulge>.35&&bulge<2.9,'chin shoulder at '+[degrees,sign,bulge])
     assert.ok(centre-mid>10&&centre-mid<15,'rounded chin at '+[degrees,sign])
   }
 }
})

test('The near eye follows the cheek into profile and leaves the lip contour clear',()=>{
 const {model}=createAvatar()
 for(const sign of [-1,1]){
   const side=sign<0?'L':'R'
   for(const degrees of [55,65,75,82,90]){
     const parts=cameraPose(model,degrees*sign)
     const p=pupil(model,side)
     const hit=fromCamera(parts,p)
     assert.equal(hit?.object.name,'Iris.'+side,'near eye at '+degrees*sign+'° hidden by '+hit?.object.name)
     if(degrees===90){
       assert.ok(Math.abs(p.x*sign-.475)<.005)
       // Probe inside the lip, then beyond the outer profile.
       const mouth=fromCamera(parts,new Vector3(sign*.613,-.58,0))
       assert.equal(fromCamera(parts,new Vector3(sign*.69,-.58,0))?.object,undefined)
       assert.equal(mouth?.object.name,lib.FACE)
     }
   }
 }
})

test('Iris, highlights, eyelids and lashes stay fixed to the head through a full revolution',()=>{
 const {model}=createAvatar()
 const parts=['Eyeball','Iris','Spark','Lids','Lashes','Brows'].flatMap(name=>
   ['L','R'].map(side=>model.getObjectByName(name+'.'+side)))
 const side=['R','L']
 const rest=side.map(sign=>pupil(model,sign))
 const shapes=parts.map(p=>p.morphTargetInfluences.slice())
 for(let angle=-180;angle<=180;angle++){
   cameraPose(model,angle)
   parts.forEach((p,i)=>{
     assert.ok(p.visible,p.name+' switched off at '+angle)
     assert.deepEqual(p.morphTargetInfluences,shapes[i],p.name+' changed at '+angle)
   })
   for(let i=0;i<2;i++){
     const v=rest[i],a=angle*Math.PI/180
     const projected=new Vector3(v.x*Math.cos(a)+v.z*Math.sin(a),v.y,v.z*Math.cos(a)-v.x*Math.sin(a))
     assert.ok(pupil(model,side[i]).distanceTo(projected)<1e-6)
   }
 }
})

test('Pointer gaze leads head motion, recentres and keeps both pupils visible at the corners',()=>{
 const {model,tick}=createAvatar()
 const head=model.getObjectByName('头部')
 const iris=model.getObjectByName('Iris.L')
 const out=()=>iris.morphTargetInfluences[iris.morphTargetDictionary.Out]
 tick(0,1/60,.25,0,0,'微笑',0,true)
 assert.ok(out()/.5>2*head.rotation.y/(.21*.25))
 for(let i=1;i<=30;i++)tick(i/60,1/60,0,0,0,'微笑',0,true)
 assert.ok(out()<.00001)
 for(const x of [-1,1])for(const y of [-1,1]){
   tick(1,1/60,x,y,0,'微笑',0,false)
   const parts=cameraPose(model,0)
   for(const side of ['L','R']){
     const hit=fromCamera(parts,pupil(model,side))
     assert.equal(hit?.object.name,'Iris.'+side)
   }
 }
})

test('Vertical gaze moves the lid seam with the lashes and fades out during closure',()=>{
 const {model,tick}=createAvatar()
 for(const side of ['L','R'])for(const y of [-.5,.5]){
   for(const blink of [0,.5,1]){
     tick(1,1/60,0,y,blink,'微笑',0,false)
     for(const name of ['Lids','Lashes','Eyeball']){
       const m=model.getObjectByName(name+'.'+side)
       const value=k=>m.morphTargetInfluences[m.morphTargetDictionary[k]]
       assert.equal(value(y<0?'FollowDown':'FollowUp'),0)
       assert.equal(value(y<0?'FollowUp':'FollowDown'),.75*(1-value('Blink')))
     }
   }
 }
})

test('Independent eyelids and corneal highlights remain coordinated through expressions and gaze',()=>{
 const {model,tick}=createAvatar()
 const pose=(mood,x=0,y=0,blink=0)=>tick(1,1/60,x,y,blink,mood,0,false)
 const key=(name,k)=>{
   const o=model.getObjectByName(name)
   return o.morphTargetInfluences[o.morphTargetDictionary[k]]
 }
 const track=['Eyeball','Iris','Spark']
 for(const mood of lib.expressions){
   pose(mood,.25,-.5)
   for(const side of ['L','R']){
     if(lib.expressions.indexOf(mood)>=31){
       const part=k=>key('Lids.'+side,k)
       const aperture=1-part('Joy')-part('Blink')
       assert.ok(aperture>=-1e-7&&aperture<=1&&part('Wide')<=aperture+1e-7,mood)
       const matte=['空洞眼','漫画震惊脸','加载中','蚊香眼'].includes(mood)
       for(const optical of track)assert.equal(model.getObjectByName(optical+'.'+side).visible,
         aperture>.005&&!(optical==='Spark'&&matte),mood+' '+optical)
       for(const k of ['Out','In','Rise','Fall'])assert.equal(key('Iris.'+side,k),key('Spark.'+side,k))
       continue
     }
     const shut=['开心','闭眼','豆豆眼','大哭'].includes(mood)||(['眨眼','吐舌'].includes(mood)&&side==='R')
     const half=({'困倦':.49,'无语':.35,'得意':.27,'黑化':.21,'猫猫嘴':.17,'生气':.12,'鼓腮':.09,'疑惑':side==='L'?.16:0})[mood]??0
     const wide=({'惊讶':1,'害怕':.84,'星星眼':.63,'晕眩':.61,'死机':.65,'金钱眼':.43})[mood]??0
     for(const optical of track)assert.equal(model.getObjectByName(optical+'.'+side).visible,!shut&&!(optical==='Spark'&&['晕眩','死机'].includes(mood)))
     assert.equal(key('Lids.'+side,'Joy')+key('Lids.'+side,'Blink'),shut?1:half)
     assert.equal(key('Lids.'+side,'Wide'),wide)
     if(['害羞','疑惑','无语'].includes(mood))continue
     assert.equal(key('Iris.'+side,side==='R'?'In':'Out'),.5)
     assert.equal(key('Spark.'+side,'Rise'),.75)
   }
 }
 pose('微笑',0,0,.44)
 for(const side of ['L','R']){
   const half=key('Lids.'+side,'Blink')
   assert.ok(half>0&&half<1)
   assert.equal(key('Lashes.'+side,'Blink'),half)
 }
 pose('微笑',0,0,1)
 assert.ok(!model.getObjectByName('Eyeball.R').visible)
 pose('微笑')
 assert.equal(key('Lids.L','Blink'),0)
})

test('Waving opens all five fingers and lifts the sleeve, then returns to the relaxed pose',()=>{
 const {model,tick}=createAvatar()
 const arm=model.getObjectsByProperty('name','左臂').find(o=>o.isSkinnedMesh)
 const {bones}=arm.skeleton
 const cuff=bones.find(b=>b.name==='袖口')
 const fingers=bones.filter(b=>b.name.endsWith('指节'))
 assert.equal(fingers.length,5)
 const pose=amount=>{
   tick(1,1/60,0,0,0,'微笑',0,false,amount,0,1)
   return fingers.map(b=>b.quaternion.w)
 }
 const curled=pose(0)
 assert.ok(curled.every(w=>w<1))
 assert.ok(pose(.5).every((w,i)=>w>curled[i]&&w<1))
 // The wave illustration keeps a soft curl in the little finger and a
 // much smaller one in the ring finger. A rigid flat hand is incorrect.
 const fan=pose(1).map(w=>2*Math.acos(w)*180/Math.PI)
 const limits=[[0,2.5],[0,2.5],[3,7],[12,18],[2,7]]
 for(const [i,[lo,hi]] of limits.entries()){
   assert.ok(fan[i]>=lo&&fan[i]<=hi,fingers[i].name+' flexion '+fan[i])
 }
 assert.ok(cuff.position.length()>.5)
 assert.deepEqual(pose(0),curled)
 assert.equal(cuff.position.length(),0)
})
test('The right wrist follows a continuous arc when changing from pointing to a bow',()=>{
 const {model,tick}=createAvatar()
 const arm=model.getObjectsByProperty('name','右臂').find(o=>o.isSkinnedMesh)
 const wrist=arm.skeleton.bones.find(b=>b.name==='腕')
 const smooth=t=>t*t*(3-2*t)
 const previous=new Vector3(),current=new Vector3()
 for(let frame=120;frame<=172;frame++){
   const t=frame/240
   // Follow the same overlapping ramps as the viewer.
   const star=smooth(1-1.14*t),bow=smooth(t/.87)
   tick(t,1/240,0,0,0,'微笑',0,false,0,bow,t,0,0,0,0,false,0,star)
   wrist.getWorldPosition(current)
   if(frame>120)assert.ok(current.distanceTo(previous)<.18,'wrist jump at '+t)
   previous.copy(current)
 }
})
test('Hair and tail motion follows the stride and is still at rest with reduced motion',()=>{
 const {model,tick}=createAvatar()
 const locks=model.getObjectByName('长发与发梢').material.uniforms
 const tip=model.getObjectsByProperty('name','尾巴').find(o=>o.isMesh)
 const weights=tip.morphTargetInfluences
 const pose=(t,walk,live)=>tick(t,.016,0,0,0,'微笑',0,live,0,0,t,walk)
 pose(.21,1,true)
 assert.equal(locks.swing.value.z,1)
 assert.ok(Math.abs(locks.swing.value.y-.21*lib.cadence)<1e-9)
 assert.ok(Math.abs(weights[0])>.05)
 assert.ok(Math.abs(weights[0]**2+(1-weights[1])**2-1)<1e-6)
 pose(1.1,0,false)
 assert.equal(locks.swing.value.z,0)
 assert.equal(locks.idle.value,0)
 assert.deepEqual(weights,[0,0,0])
})
test('Tail gestures keep the waist fixed, blend across interruptions and release exactly',()=>{
 const {model}=createAvatar(),control=lib.tailGesture(model)
 const mesh=lib.meshParts(model).get('Tail'),p=mesh.geometry.attributes.position
 const base=p.array.slice(),root=mesh.parent.parent.position.clone()
 const tip=Array.from({length:p.count},(_,i)=>i).reduce((a,b)=>p.getY(a)<p.getY(b)?a:b)
 const point=()=>new Vector3().fromBufferAttribute(p,tip)
 const start=point()
 for(const mode of ['slow','flick','lift']){
   control.play(mode)
   let last=start,left=0,right=0,rise=0
   for(let i=0;i<Math.ceil(lib.durations[mode]*60)+1;i++){
     control.update(1/60,0)
     const q=point()
     left=Math.min(left,q.x-start.x);right=Math.max(right,q.x-start.x);rise=Math.max(rise,q.y-start.y)
     assert.ok(q.distanceTo(last)<.47,mode+' tip jump')
     last=q
     if(i===25){
       assert.deepEqual(mesh.parent.parent.position,root)
       for(let k=0;k<p.count;k++)if(base[3*k+1]>=-5.06)
         for(let j=0;j<3;j++)assert.equal(p.array[3*k+j],base[3*k+j])
     }
   }
   if(mode==='lift')assert.ok(rise>1)
   else assert.ok(left<-.5&&right>.5)
   assert.equal(control.active,false)
   assert.deepEqual(p.array,base)
 }
 for(const mode of ['slow','flick','lift','natural']){
   const prev=p.array.slice()
   control.play(mode);control.update(0,0)
   assert.deepEqual(p.array,prev)
   control.update(.42,0)
   const held=p.array.slice()
   control.update(0,0)
   assert.deepEqual(p.array,held)
 }
 assert.deepEqual(p.array,base)
 control.play('lift');control.update(1,0);control.reset()
 assert.deepEqual(p.array,base)
})
test('The rear pins and roots turn with the crown while the lower locks can lag',()=>{
 const {model,tick}=createAvatar()
 const parts=lib.meshParts(model),hair=parts.get('Hair'),pins=parts.get('Pins')
 const crown=parts.get('Crown')
 assert.deepEqual(hair.skeleton.bones.map(b=>b.name),['头部','长发'])
 assert.match(hair.material.vertexShader,/#include <skinning_vertex>/)
 const {position:p,skinIndex:j,skinWeight:w}=hair.geometry.attributes
 const roots=[],tips=[]
 let blended=0
 for(let i=0;i<p.count;i++){
   const fall=Math.max(0,Math.min(1,(-p.getY(i)-.48)/1.01))
   const expected=fall*fall*(3-2*fall)
   const weight=j.getX(i)===1?w.getX(i):j.getY(i)===1?w.getY(i):0
   assert.ok(Math.abs(weight-expected)<.00001,'hair influence at '+i)
   if(p.getY(i)>-.479)roots.push(i)
   else if(p.getY(i)<-3)tips.push(i)
   if(weight>.01&&weight<.99)blended++
 }
 assert.ok(roots.length>1000&&tips.length>1000&&blended>1000)
 const sample=ids=>ids.filter((_,i)=>i%101===0)
 const selected=sample(roots),ends=sample(tips)
 const matrix=m=>crown.matrixWorld.clone().invert().multiply(m.matrixWorld)
 const point=(i,transform)=>hair.getVertexPosition(i,new Vector3()).applyMatrix4(transform)
 model.updateMatrixWorld(true)
 const rootRest=selected.map(i=>point(i,matrix(hair)))
 const endRest=ends.map(i=>point(i,matrix(hair)))
 const anchor=matrix(pins).elements
 let lag=false
 for(const [down,up,reach] of [[0,0,0],[1,0,0],[0,1,0],[0,0,1],[.4,0,.45]]){
   tick(1,.08,.84,-.2,0,'微笑',0,true,.45,0,.81,.32,.23,down,up,false,0,reach)
   model.updateMatrixWorld(true)
   const transform=matrix(hair)
   assert.ok(matrix(pins).elements.every((v,i)=>Math.abs(v-anchor[i])<1e-8))
   selected.forEach((i,k)=>assert.ok(point(i,transform).distanceTo(rootRest[k])<1e-5,'root '+i))
   lag ||= ends.some((i,k)=>point(i,transform).distanceTo(endRest[k])>.05)
 }
 assert.ok(lag)
})

test('The ear joints, hair ornaments and facial texture follow their intended controllers',()=>{
 const {model,tick}=createAvatar()
 const ears=model.getObjectsByProperty('name','猫耳').filter(o=>o.isGroup)
 const pin=model.getObjectByName('星芒发夹')
 const back=model.getObjectByName('发髻背饰')
 const map=model.getObjectByName('脸部 / 动态表情').material.map
 assert.equal(ears.length,2)
 assert.ok(pin.position.x>0 && pin.position.z>0)
 assert.equal(pin.children.filter(o=>o.name==='四角星').length,3)
 assert.equal(back.parent.name,'后星座')
 const start=ears.map(ear=>ear.rotation.z)
 const version=map.version
 tick(1,.03,0,0,0,'微笑',0,false)
 assert.equal(map.version,version)
 tick(1,.03,0,0,0,'开心',1,false)
 assert.ok(map.version>version)
 assert.ok(ears[0].rotation.z<start[0] && ears[1].rotation.z>start[1])
 const rev=map.version
 for(const mood of ['微笑','惊讶','害羞','眨眼']){
   tick(2,.04,.5,-.6,0,mood,0,true)
 }
 assert.ok(map.version>=rev+4)
 assert.equal(back.parent.rotation.y,0)
 assert.ok(Math.abs(model.getObjectByName('长发').rotation.y)>0)
})
test('A smile, a blink and an O mouth control the lip loops, tooth arch and tongue together',()=>{
 const {model,tick}=createAvatar()
 const face=model.getObjectByName('脸部 / 动态表情')
 assert.deepEqual(lib.expressions.slice(0,7),['微笑','开心','眨眼','惊讶','害羞','闭眼','轻声哦'])
 function pose(mood,dt=.25,wave=0){
   tick(1,dt,0,0,0,mood,0,true,wave)
   const deps=['露齿','圆唇','抬颌','招呼','惊讶','含羞','俯唇']
   const weight=(obj,k)=>obj.morphTargetInfluences[obj.morphTargetDictionary[k]]
   for(const name of ['Teeth','Tongue']){
     const mesh=model.getObjectByName(name)
     assert.ok(mesh?.geometry.index.count>3000)
     for(const k of deps){
       if(k!=='抬颌'&&k!=='含羞')assert.equal(weight(mesh,k),weight(face,k))
     }
   }
   return deps.map(key=>weight(face,key))
 }
 assert.deepEqual(pose('闭眼'),[0,0,0,0,0,0,0])
 const [half]=pose('开心',.09)
 assert.ok(half>0&&half<1)
 assert.deepEqual(pose('开心'),[1,0,0,0,0,0,0])
 assert.deepEqual(pose('轻声哦'),[0,1,0,0,0,0,0])
 assert.deepEqual(pose('惊讶'),[0,.64,0,0,1,0,0])
 assert.deepEqual(pose('害羞'),[0,0,0,0,0,1,0])
 assert.ok(pose('微笑',.25,1)[0]>.5)
 assert.deepEqual(pose('微笑'),[0,0,0,0,0,0,0])
})
test('Web gallery preserves all source illustrations as local assets',async()=>{
 const html=await page()
 const embedded=[...html.matchAll(/<img[^>]*?src="\.\/(art-[a-f0-9]{16}\.jpg)"/g)].map(m=>m[1])
 // The ignored 3D reference folder contains modeling textures, not gallery art.
 const files=(await readdir('hajimi card',{recursive:true})).filter(f=>!/^3d_models[\\/]/.test(f)&&/\.jpg$/i.test(f))
 assert.ok(files.length>=26)
 assert.equal(embedded.length,files.length)
 const images=new Set(await Promise.all(embedded.map(name=>readFile(site+name,'base64'))))
 assert.equal(images.size,files.length)
 for(const name of files)assert.ok(images.has(await readFile('hajimi card/'+name,'base64')),name)
})

test('Blender paint, topology and both articulated drops are bound to the current model',async()=>{
 const asset=JSON.parse(await readFile('src/generated/hajimi.json','utf8'))
 const {model}=createAvatar(asset)
 const parts=lib.meshParts(model)
 assert.equal(parts.size,18)
 assert.deepEqual(new Set(asset.meshes.map(l=>l.id)),new Set(parts.keys()))
 assert.equal(asset.schema,3)
 for(const layer of asset.meshes){
   const g=parts.get(layer.id).geometry
   const unpack=x=>inflateSync(Buffer.from(x,'base64'))
   assert.ok(unpack(layer.position).equals(Buffer.from(g.attributes.position.array.buffer)),layer.id+' came from the saved rest mesh')
   const triangles=unpack(layer.triangles)
   let last=0
   assert.equal(triangles.length,g.index.count*4)
   for(let i=0;i<g.index.count;i++){
     last+=triangles.readInt32LE(4*i)
     assert.equal(g.index.array[i],last)
     assert.ok(last>=0&&last<g.attributes.position.count)
   }
   if(layer.bones){
     assert.equal(layer.bones.length,parts.get(layer.id).skeleton.bones.length)
     assert.ok(unpack(layer.skinIndex).equals(Buffer.from(g.attributes.skinIndex.array.buffer)))
     assert.ok(unpack(layer.skinWeight).equals(Buffer.from(g.attributes.skinWeight.array.buffer)))
   }
 }
 assert.equal(model.userData.blenderVersion,asset.blender)
 for(const [id,mesh] of parts){
   assert.equal(mesh.userData.blender,id)
   const {color,position}=mesh.geometry.attributes
   assert.equal(color.count,position.count)
   assert.ok(color.array.every(v=>v>=0&&v<=1))
 }
 const jewels=model.getObjectsByProperty('name','极光星坠')
 assert.deepEqual(jewels.map(m=>m.parent.name).sort(),['星坠.L','星坠.R'])
 for(const {geometry:g} of jewels){
   assert.ok(g.index.count>1000)
   assert.ok(g.index.array.every(i=>i<g.attributes.position.count))
   assert.ok(g.attributes.position.array.every(Number.isFinite))
 }
})
test('Picture modes respect pixel budgets, isolate avatars and retain highlight strength',()=>{
 const a=lib.renderStyle(),b=lib.renderStyle(),u=a.uniforms,vector=u.toon.value
 assert.equal(a.mode,'art')
 for(const invalid of [undefined,true,'constructor','__proto__','default'])assert.equal(lib.isRenderMode(invalid),false)
 a.night(true)
 a.highlights(0)
 for(const mode of ['fine','art','anime','lite']){
   assert.ok(lib.isRenderMode(mode))
   const s=lib.styles[mode]
   a.select(mode)
   assert.equal(u.toon.value,vector)
   assert.deepEqual(vector.toArray(),[s.shadow,s.softness,s.rim,0])
   assert.equal(u.starLight.value,0)
   assert.equal(u.economy.value,mode==='lite')
   assert.equal(u.celBands.value,mode==='anime')
   assert.equal(u.nightLight.value,1)
   for(const [w,h,dpr] of [[390,844,3],[1024,720,1],[3840,2160,2]]){
     const ratio=lib.renderRatio(mode,w,h,dpr)
     assert.ok(ratio>0&&ratio<=s.maxDpr&&w*h*ratio**2<=s.pixels+.01)
   }
 }
 assert.ok(lib.renderRatio('lite',1024,720,1)<lib.renderRatio('art',1024,720,1))
 a.select('fine')
 a.highlights(2)
 assert.equal(vector.w,1.5*lib.styles.fine.gloss)
 a.highlights(NaN)
 assert.equal(vector.w,lib.styles.fine.gloss)
 assert.equal(b.uniforms.toon.value.w,lib.styles.art.gloss)
 assert.equal(b.uniforms.nightLight.value,0)
})
test('Picture switches update the shared face, eye and hair light without changing the pose',()=>{
 const {model,tick,style}=createAvatar()
 const parts=lib.meshParts(model),face=model.getObjectByName(lib.FACE)
 const iris=model.getObjectByName('Iris.L')
 const shader={uniforms:{},vertexShader:'#include <uv_vertex>',fragmentShader:'#include <map_fragment>'}
 iris.material.onBeforeCompile(shader)
 assert.equal(shader.uniforms.toon,style.uniforms.toon)
 for(const part of ['Fringe','Hair'])assert.equal(parts.get(part).material.uniforms.toon,style.uniforms.toon)
 const field=face.material.uniforms.faceField.value
 const {data,width,height}=field.image
 const sample=(x,y,channel)=>data[2*(Math.floor((y+1)*height/2)*width+Math.floor((x+1)*width/2))+channel]
 for(const y of [-.3,-.15,.1]){
   assert.ok(sample(.31,y,0)<127&&sample(.31,y,1)>128)
   for(const ch of [0,1]){
     assert.ok(sample(-.7,y,ch)<127&&sample(.85,y,ch)>128)
     for(let i=1;i<width;i++){
       const x=(2*i+1)/width-1
       assert.ok(Math.abs(sample(x,y,ch)-sample(x-2/width,y,ch))<=2)
     }
   }
 }
 for(const id of [lib.FACE,'Lids.L','Lids.R']){
   const material=model.getObjectByName(id).material
   assert.equal(material.uniforms.toon,style.uniforms.toon)
   assert.equal(material.uniforms.faceField.value,field)
 }
 tick(0,.04,.65,-.4,.25,'微笑',0,false,0,0,0,0,0,.2)
 const gaze=shader.uniforms.eyeGaze.value.clone()
 assert.ok(gaze.x>0&&gaze.y<0)
 const pose=face.morphTargetInfluences.slice(),geometry=face.geometry
 for(const mode of ['anime','lite','fine','art']){
   style.select(mode)
   assert.equal(face.geometry,geometry)
   assert.deepEqual(face.morphTargetInfluences,pose)
   assert.ok(gaze.equals(shader.uniforms.eyeGaze.value))
 }
})
test('Face and eyelids share the fringe shadow and clear it in the swept hairstyle',()=>{
 const {model,tick}=createAvatar()
 const face=model.getObjectByName(lib.FACE).material
 const depth=face.uniforms.fringeDepth.value
 assert.ok(depth.image.data.some(z=>z>150))
 assert.ok(depth.image.data.some(z=>z===0))
 for(const swept of [false,true,false]){
   tick(0,.04,0,0,0,'微笑',0,false,0,0,0,0,0,0,0,swept)
   for(const id of [lib.FACE,'Lids.L','Lids.R']){
     const material=model.getObjectByName(id).material
     material.onBeforeRender()
     assert.equal(material.uniforms.fringeDepth.value,depth)
     assert.equal(material.uniforms.fringeStrength.value,swept?0:1)
   }
 }
})
test('Pitch bends the long locks, raises the chin, and leaves the shoulders and pendants level',()=>{
 const {model,tick}=createAvatar()
 const parts=lib.meshParts(model),head=model.getObjectByName('头部')
 const hair=parts.get('Hair').geometry.attributes.position
 const pose=(down=0,up=0,swept=false)=>{
   tick(0,.04,0,0,0,'微笑',0,false,0,0,0,0,0,down,up,swept)
   model.updateMatrixWorld(true)
   assert.equal(parts.get('Fringe').visible,!swept)
   assert.equal(parts.get('Swept').parent.visible,swept)
   assert.equal(model.getObjectByName(lib.FACE).morphTargetInfluences[2],up)
   assert.ok(Math.abs(head.rotation.x-(down*30-up*25)*Math.PI/180)<1e-7)
   for(const m of model.getObjectsByProperty('name','极光星坠')){
     const gravity=new Vector3(0,-1,0).transformDirection(m.matrixWorld)
     assert.ok(gravity.y<-.999)
   }
   return parts.get('Bodice').matrixWorld.toArray()
 }
 const fixed=pose(),raw=hair.array.slice()
 assert.deepEqual(pose(1,0),fixed)
 const down=hair.array.slice()
 assert.ok(raw.some((v,i)=>Math.abs(v-down[i])>.3))
 const version=hair.version
 assert.deepEqual(pose(1,0,true),fixed)
 assert.equal(hair.version,version)
 assert.deepEqual(pose(0,1,true),fixed)
 assert.ok(raw.some((v,i)=>(v-down[i])*(v-hair.array[i])<-.08))
 pose()
 assert.deepEqual(hair.array,raw)
})
test('The A stance draws both wrists back, relaxes the fingertips and returns to idle',()=>{
 const {model,tick}=createAvatar()
 const arms=['左臂','右臂'].map(name=>model.getObjectsByProperty('name',name).find(o=>o.isSkinnedMesh))
 const pose=(amount)=>{
   tick(0,.04,0,0,0,'微笑',0,false,0,0,0,0,0,0,0,false,amount)
   model.updateMatrixWorld(true)
   return arms.map(({skeleton:{bones}})=>({
     palm:new Vector3().setFromMatrixPosition(bones.find(b=>b.name==='腕').matrixWorld),
     tips:bones.filter(b=>b.name.endsWith('指节')).map(b=>b.quaternion.w)
   }))
 }
 const idle=pose(0),open=pose(1)
 for(const [i,{palm,tips}] of open.entries()){
   assert.ok(palm.z<idle[i].palm.z-.05)
   assert.ok(tips.every((v,j)=>v>idle[i].tips[j]&&v<1))
 }
 assert.ok(Math.abs(open[0].palm.x+open[1].palm.x)<1e-6)
 assert.deepEqual(pose(0),idle)
})

test('The viewer embeds the action recordings, interaction sounds and original 16 hand-keyed takes',async t=>{
 const bank=JSON.parse(await readFile('哈基米配音/manifest.json','utf8'))
 const extra=JSON.parse(await readFile('哈基米配音/互动.json','utf8'))
 const html=await viewerBundle()
 const audio=new Set([...html.matchAll(/data:audio\/wav;base64,([a-zA-Z0-9+/=]+)/g)].map(m=>m[1]))
 assert.equal(bank.lines.length,8)
 const actions=JSON.parse(await readFile('哈基米配音/动作库.json','utf8'))
 for(const clip of actions.lines.flatMap(line=>line.clips)){
   const wav=await readFile('哈基米配音/'+clip.file)
   assert.ok(audio.delete(wav.toString('base64')),clip.file)
 }
 const upgraded=JSON.parse(await readFile('哈基米配音/交互升级.json','utf8'))
 const fx=JSON.parse(await readFile('哈基米配音/触摸音效.json','utf8'))
 assert.equal(upgraded.lines.length,80)
 assert.equal(fx.effects.length,22)
 for(const clip of [...upgraded.lines.flatMap(line=>line.clips),...fx.effects]){
   const wav=await readFile('哈基米配音/'+clip.file)
   assert.ok(audio.delete(wav.toString('base64')),clip.file)
   assert.equal(wav.length,44+clip.samples*2)
   assert.equal(wav.readUInt32LE(24),24000)
   assert.ok(Math.abs(clip.samples/24-clip.durationMs)<.01)
 }
 assert.equal(audio.size,62)
 assert.deepEqual(extra.effects.map(c=>c.id),['purr','hiss'])
 for(const clip of extra.lines.flatMap(line=>line.clips).concat(extra.effects)){
   const wav=await readFile('哈基米配音/'+clip.file)
   assert.ok(audio.delete(wav.toString('base64')),clip.file)
   assert.equal(wav.readUInt32LE(24),24000)
   assert.equal(wav.length,44+2*clip.samples)
   assert.ok(Math.abs(clip.samples/24-clip.durationMs)<.01)
 }
 assert.equal(audio.size,16)
 let count=0,samples=0
 for(const line of bank.lines){
  assert.deepEqual(line.clips.map(c=>c.style),['活泼','软糯'])
  for(const clip of line.clips){
   const data=await readFile('哈基米配音/'+clip.file)
   assert.ok(audio.delete(data.toString('base64')),clip.file)
   assert.equal(data.readUInt32LE(24),24000)
   assert.ok(Math.abs((data.length-44)/48-clip.durationMs)<.01)
   assert.equal(clip.syllables.map(s=>s.char).join(''),line.text.replace(/[^一-鿿]/g,''))
   const curve=lib.speechTrack(clip)
   const levels=lib.speechLevels(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength))
   assert.ok(Math.max(...levels)>.55)
   assert.equal(curve(0,levels).weight,0)
   assert.equal(curve(clip.durationMs,levels).weight,0)
   for(let ms=0;ms<clip.durationMs;ms+=4){
    const pose=curve(ms,levels)
    const {turn,tilt,nod,joy,wide,blink}=lib.speechAccent(line.id,clip,ms)
    assert.ok([turn,tilt,nod].every(a=>Math.abs(a)<.1))
    assert.ok([joy,wide,blink].every(a=>a>=0&&a<=1))
    const {smile,round,greeting,surprise,shy}=pose
    const direct=[smile-.76*greeting,round-.64*surprise,greeting,surprise,shy]
    assert.ok(direct.every(v=>v>=-1e-8)&&direct.reduce((a,b)=>a+b,0)<=1+1e-8,clip.file+' '+ms)
    assert.ok(Object.values(pose).every(v=>Number.isFinite(v)&&v>=0&&v<=1))
    samples++
   }
   for(const [k,s] of clip.syllables.entries()){
    const start=curve(s.startMs,levels)
    assert.equal(start.weight,1)
    if('不米没吗边么明喵'.includes(s.char)){
     assert.equal(start.smile+start.round,0,s.char+' must close the lips')
    }
    const next=clip.syllables[k+1]
    if(next&&next.startMs-s.endMs>120){
      const gap=curve((next.startMs+s.endMs)/2,levels)
      assert.equal(gap.smile+gap.round+gap.shy,0,'quiet pause')
    }
    assert.deepEqual(curve(s.startMs,levels),start,'seeking backwards')
    count++
   }
  }
 }
 assert.equal(count,98)
 t.diagnostic(samples+' speech samples and '+count+' recorded syllables')
})

test('Bilabials close during an open smile, vowels reshape the actual rig and release restores the pose',async()=>{
 const {model,tick,articulate}=createAvatar()
 const bank=JSON.parse(await readFile('哈基米配音/manifest.json','utf8'))
 const mouth=[lib.FACE,'Teeth','Tongue'].map(id=>model.getObjectByName(id))
 const weights=()=>mouth.map(m=>[...m.morphTargetInfluences])
 const value=(m,k)=>m.morphTargetInfluences[m.morphTargetDictionary[k]]
 tick(0,.5,0,0,0,'开心',0,false,0,0,0,0,0,.42)
 const original=weights(),eye=model.getObjectByName('Lids.L'),eyelids=[...eye.morphTargetInfluences]
 const key=mouth[0].material.map.version
 for(const v of [0,1]){
  const no=bank.lines[4].clips[v]
  const curve=lib.speechTrack(no)
  for(const {startMs,endMs} of no.syllables.slice(0,3)){
   articulate(curve(startMs))
   for(const m of mouth){
    assert.equal(value(m,'露齿')+value(m,'圆唇'),0)
    assert.equal(value(m,'俯唇'),.42)
   }
   articulate(curve((startMs+endMs)/2))
   for(const m of mouth)assert.ok(value(m,'惊讶')>.6)
  }
  const eat=bank.lines[3].clips[v],speech=lib.speechTrack(eat)
  const [aa,uu]=eat.syllables
  articulate(speech((aa.startMs+aa.endMs)/2))
  assert.ok(value(mouth[0],'招呼')>.5)
  articulate(speech((uu.startMs+uu.endMs)/2))
  assert.ok(value(mouth[0],'圆唇')>.42)
  for(const part of mouth.slice(1))for(const k of ['露齿','招呼','圆唇','惊讶','俯唇']){
    assert.equal(value(part,k),value(mouth[0],k),part.name+' '+k)
  }
  assert.deepEqual(eye.morphTargetInfluences,eyelids)
  assert.equal(mouth[0].material.map.version,key,'speech must not repaint the face')
  articulate()
  assert.deepEqual(weights(),original)
 }
})

test('Spring guides trail real head turns, settle and ignore scene orbits and seeks',()=>{
 const {model,tick,updateHair}=createAvatar()
 const parts=lib.meshParts(model)
 const {position,springOffset}=parts.get('Hair').geometry.attributes
 const fringe=parts.get('Fringe').geometry.attributes.springOffset
 const point=new Vector3()
 const magnitude=(attr,i)=>point.fromBufferAttribute(attr,i).length()
 let tip=0
 for(let i=0;i<position.count;i++)if(position.getY(i)<position.getY(tip))tip=i
 tick(0,1/60,0,0,0,'微笑',0,true)
 updateHair(0,true)
 const idle=magnitude(springOffset,tip)
 for(let i=1;i<=8;i++){
   model.rotation.y=i*.53
   updateHair(1/60,true)
   assert.ok(Math.abs(magnitude(springOffset,tip)-idle)<1e-5)
 }
 // Only rotate the head after the base tick, as the external player does.
 model.getObjectByName('头部').rotation.y=.22
 updateHair(1/60,true)
 const lag=magnitude(springOffset,tip)
 assert.ok(lag>.25)
 let bangs=0
 for(let i=0;i<fringe.count;i+=13)bangs=Math.max(bangs,magnitude(fringe,i))
 assert.ok(bangs>.005&&bangs<.09)
 for(let i=0;i<position.count;i++)if(position.getY(i)>=-.48)assert.equal(magnitude(springOffset,i),0)
 for(let i=0;i<75;i++)updateHair(1/60,true)
 assert.ok(magnitude(springOffset,tip)<lag*.12,'tips should settle')
 model.getObjectByName('头部').rotation.y=-.25
 updateHair(0,true)
 assert.ok(magnitude(springOffset,tip)<.001)
 assert.ok(fringe.array.every(x=>x===0))
 model.getObjectByName('头部').rotation.y=0
 updateHair(1/30,false)
 assert.ok(fringe.array.every(x=>x===0))
})

test('All 55 moods release their face, lash, brow and tongue changes',()=>{
 const {model,tick,articulate}=createAvatar()
 assert.equal(new Set(lib.expressions).size,55)
 const pose=name=>tick(0,1,0,0,0,name,0,false)
 const face=model.getObjectByName(lib.FACE),tongue=model.getObjectByName('Tongue')
 const key=(mesh,k)=>mesh.morphTargetInfluences[mesh.morphTargetDictionary[k]]
 for(const name of lib.expressions){
   pose(name)
   assert.equal(key(tongue,'吐舌'),Number(name==='吐舌'||name==='鬼脸'))
   assert.equal(key(face,'猫唇'),({猫猫嘴:1,陶醉脸:.86,滑稽脸:.76,猫咪竖瞳:.53})[name]??0)
   assert.equal(model.getObjectByName('Lashes.R').visible,name!=='豆豆眼')
   for(const m of [face,tongue])assert.ok(m.morphTargetInfluences.every(Number.isFinite))
   articulate({weight:1,smile:0,round:0,greeting:0,surprise:0,shy:0})
   assert.equal(key(tongue,'吐舌'),0)
   articulate()
   assert.equal(key(tongue,'吐舌'),Number(name==='吐舌'||name==='鬼脸'))
   pose('微笑')
   assert.ok(face.morphTargetInfluences.every(x=>!x))
   assert.equal(model.getObjectByName('Brows.L').rotation.z,0)
 }
})

test('Iris artwork animates on the native lens and releases to the original texture',async()=>{
 const {createCanvas,Path2D,loadImage}=await import('@napi-rs/canvas')
 const {Texture}=await import('three')
 const prevDoc=globalThis.document,prevPath=globalThis.Path2D
 try{
   globalThis.document={createElement:()=>createCanvas(1,1)}
   globalThis.Path2D=Path2D
   const iris=new Texture(await loadImage('hajimi card/eyes-iris.jpg'))
   const {model,tick}=lib.blenderCharacter(iris)
   const lens=model.getObjectByName('Iris.L').material
   const frames=new Set()
   for(const name of ['星星眼','爱心眼','晕眩','死机','金钱眼','黑化','猫咪竖瞳','蚊香眼','空洞眼','漫画震惊脸','加载中','炸毛脸']){
     tick(.2,1,0,0,0,name,0,true)
     assert.notEqual(lens.map,iris)
     const first=lens.map.image.toBuffer('image/png')
     frames.add(first.toString('base64'))
     tick(.43,.23,0,0,0,name,0,true)
     const moving=['星星眼','爱心眼','晕眩','蚊香眼','加载中'].includes(name)
     assert.equal(!first.equals(lens.map.image.toBuffer('image/png')),moving)
     tick(1,1,0,0,0,'微笑',0,true)
     assert.equal(lens.map,iris)
   }
   assert.equal(frames.size,12)
 }finally{
   globalThis.document=prevDoc
   globalThis.Path2D=prevPath
 }
})

test('Paired ear hinges follow all moods, honour manual overrides and return to the current mood',()=>{
 const {model,tick,ears}=createAvatar(),parts=lib.meshParts(model)
 const joints=['Ear.R','Ear.L'].map(id=>parts.get(id).parent)
 const roots=joints.map(j=>j.position.clone())
 const pose=(mood='微笑',dt=1/60)=>tick(0,dt,0,0,0,mood,0,false)
 const angles=()=>joints.map(j=>[j.rotation.x,j.rotation.y,j.rotation.z])
 const poses=new Set()
 for(const mood of lib.expressions){
   pose(mood)
   assert.ok(angles().flat().every(Number.isFinite))
   poses.add(JSON.stringify(angles()))
 }
 assert.equal(poses.size,55)
 pose('疑惑')
 assert.ok(-joints[0].rotation.z>joints[1].rotation.z+.3)
 for(const [mode,index] of [['left',1],['right',0]]){
   pose()
   const base=angles()
   ears.play(mode)
   let min=0,max=0
   for(let k=0;k<60;k++){
     pose()
     assert.deepEqual(angles()[1-index],base[1-index])
     const z=joints[index].rotation.z
     min=Math.min(z,min);max=Math.max(z,max)
   }
   assert.ok(min<-.16&&max>.16)
   assert.equal(ears.mode,'auto')
   assert.deepEqual(angles(),base)
 }
 pose('害羞')
 const goal=angles()
 ears.play('perk');pose('微笑',.45)
 assert.ok(joints[0].rotation.z<-.4&&joints[1].rotation.z>.4)
 const held=angles()
 ears.play('back');pose('微笑',0)
 assert.deepEqual(angles(),held)
 pose('微笑',.65)
 assert.ok(joints.every(j=>j.rotation.x<-.7))
 const back=angles()
 pose('微笑',0);assert.deepEqual(angles(),back)
 pose('害羞',.1);assert.deepEqual(angles(),back)
 ears.play('auto');pose('害羞',.4)
 assert.deepEqual(angles(),goal)
 assert.ok(!ears.active)
 ears.play('back');pose('害羞',.8);pose('害羞',2)
 assert.deepEqual(angles(),goal)
 ears.reset()
 joints.forEach((j,i)=>assert.ok(j.position.equals(roots[i])))
 assert.ok(angles().flat().every(x=>x===0))
})

test('Outfit gestures preserve wrist, cuff and opposite hand and restore authored rotations',()=>{
 const {model}=createAvatar(),parts=lib.meshParts(model),hands=lib.handControls()
 const binding=lib.dressedFingers(model,hands)
 const pose=side=>parts.get('Arm.'+side).skeleton.bones.map(b=>b.quaternion.toArray())
 const l=pose('L'),r=pose('R')
 hands.L.play('soft');hands.update(1);binding.apply()
 assert.deepEqual(pose('L').slice(0,5),l.slice(0,5))
 assert.notDeepEqual(pose('L').slice(5),l.slice(5))
 assert.deepEqual(pose('R'),r)
 binding.restore()
 assert.deepEqual(pose('L'),l)
 hands.R.play('fist');hands.update(1);binding.apply()
 assert.notDeepEqual(pose('R'),r)
 binding.restore()
 assert.deepEqual(pose('R'),r)
})

test('Dressed natural idle holds boot contacts, moves one wrist, and leaves no residual tilt',()=>{
 const {model,tick}=createAvatar(),parts=lib.meshParts(model)
 const sample=(shift=0,tilt=0,arm=0)=>{
   tick(.5,1/60,0,0,0,'微笑',0,true,0,0,0,0,0,0,0,false,0,0,undefined,{shift,tilt,arm,wrist:arm})
   model.updateMatrixWorld(true)
   return ['L','R'].map(side=>{
     const leg=parts.get('Leg.'+side),points=leg.geometry.attributes.position
     const sole=[]
     for(let i=0;i<points.count;i++)if(points.getY(i)<-10.59)
       sole.push(leg.getVertexPosition(i,new Vector3()).applyMatrix4(leg.matrixWorld))
     const wrist=parts.get('Arm.'+side).skeleton.bones[3].getWorldPosition(new Vector3())
     return {sole,wrist}
   })
 }
 const rest=sample(),head=model.getObjectByName('头部'),pelvis=model.getObjectByName('骨盆')
 for(const sign of [1,-1]){
   for(const step of [.01,.3,.7,1]){
     const shifted=sample(sign*step)
     assert.ok(pelvis.position.x*sign>.1*step)
     shifted.forEach(({sole},side)=>{
       assert.ok(sole.length>0)
       for(const [i,p] of sole.entries())assert.ok(p.distanceTo(rest[side].sole[i])<1e-4)
     })
   }
   sample(0,sign)
   assert.ok(head.rotation.z*sign>.08)
   const hands=sample(0,0,sign)
   hands.forEach(({wrist},side)=>{
     const d=wrist.distanceTo(rest[side].wrist)
     if((side===0)===(sign===1))assert.ok(d>.16&&d<.65,'wrist displacement '+d)
     else assert.equal(d,0)
   })
   assert.deepEqual(sample(),rest)
   assert.equal(head.rotation.z,0)
 }
})
