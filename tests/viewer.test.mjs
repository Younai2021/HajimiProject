import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile,readdir,writeFile} from 'node:fs/promises'
import {inflateSync} from 'node:zlib'
import { build } from 'esbuild'
import { irisViews } from './iris-visibility.mjs'
import { Box3,OrthographicCamera,Raycaster, Vector3 } from 'three'
const entries=['controls','legMotion','face','parts','blender','articulation']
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
   for(const [shot,hi,lo,span] of [['head',1.61,-1,3.19],['upper',1.66,-3.52,5.29],['skirt',-2.27,-8,6.38],['shoes',-7.29,-10.94,3.7]]){
     const b=lib.cameraBounds(w,h,100,1,top,foot,shot)
     const y=value=>h*(.5+(b.center-value)/b.height)
     assert.ok(y(hi)>above && y(lo)<h-below && b.width>=span-1e-6,shot+' '+w+'x'+h)
   }
   const lens=lib.cameraBounds(w,h,100,1,top,foot,'head',lib.overhead)
   const overheadY=value=>h*(.5+(lens.center-value)/lens.height)
   assert.ok(overheadY(1.87)>above&&overheadY(-1.08)<h-below&&lens.width>=3.5,'overhead '+w+'x'+h)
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
test('Overhead framing holds the head plane steady and resolves true depth at every tilt',()=>{
 const camera=new OrthographicCamera(-2,2,2.125,-1.875,.1,65)
 const expected=camera.projectionMatrix.clone()
 for(let i=0;i<=55;i++){
   lib.cameraLens(camera,1.35*i/55)
   const {near,far,projectionMatrix:p}=camera,m=p.elements
   const eye=camera.position.z
   const ratio=(m[15]-m[11]*far)/(m[15]-m[11]*near)
   const projected=d=>new Vector3(1,.5,-d).applyMatrix4(p)
   const fixed=projected(eye)
   assert.ok(Math.abs(fixed.x-.5)<1e-8 && Math.abs(fixed.y-.1875)<1e-8)
   assert.ok(projected(eye+3).x<=.5+1e-9)
   for(const depth of [near,1,eye,eye+3,far]){
     const ndc=projected(depth)
     const sample=ndc.z*.5+.5
     const recovered=near+(far-near)*sample/((1-sample)*ratio+sample)
     assert.ok(Math.abs(recovered-depth)<1e-7)
     assert.ok(Math.abs(ndc.applyMatrix4(camera.projectionMatrixInverse).z+depth)<1e-8)
   }
 }
 lib.cameraLens(camera,0)
 assert.ok(expected.equals(camera.projectionMatrix))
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

test('The oblique overhead sweep keeps both pupils clear around 25° yaw and 35° pitch',async t=>{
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
   const problem=far(25,35)
   assert.ok(problem.ratio>.79&&problem.clear-problem.ratio<.03,
     side+' pupil behind '+problem.centre+' or masked by bangs at 25°/35°')
   let count=0,peak=0
   for(let pitch=25;pitch<=40;pitch++)for(let yaw=20;yaw<=40;yaw++){
     const {ratio,clear,centre}=far(yaw,pitch)
     const near=sample(-sign*yaw,pitch)[side]
     assert.equal(near.centre,'Iris.'+side)
     assert.ok(near.ratio>.8&&ratio<=clear&&clear<=1)
     if(centre==='Iris.'+side)count++
     if(yaw<=30||yaw<=35&&pitch<=35){
       assert.equal(centre,'Iris.'+side,side+' blocked by '+centre+' at '+yaw+'°/'+pitch+'°')
       assert.ok(ratio>.51,'Unexpectedly narrow iris at '+yaw+'°/'+pitch+'°')
     }
     if(yaw>20)peak=Math.max(peak,Math.abs(ratio-far(yaw-1,pitch).ratio))
     if(pitch>25)peak=Math.max(peak,Math.abs(ratio-far(yaw,pitch-1).ratio))
   }
   // At the steepest tilts both the nose and the bangs can mask the far eye.
   assert.ok(count>=290&&peak<.105,'Interrupted or excessive occlusion of '+side)
   t.diagnostic(side+' at 25°/35°: '+(100*problem.ratio).toFixed(1)+'% of projected area, '+
     count+'/336 centres clear, peak one-degree change '+(100*peak).toFixed(1)+' pp')
 }
 // Review the wider pitch range separately. A very oblique view can
 // legitimately be completely occluded by the skull or the other eye.
 for(const yaw of [-90,-60,-45,-30,-15,0,15,30,45,60,90]){
   for(const pitch of [-30,-15,0,15,30,45,60]){
     for(const [side,eye] of Object.entries(sample(yaw,pitch))){
       assert.ok(eye.ratio>=0&&eye.ratio<=eye.clear&&eye.clear<=1)
       if(Math.abs(yaw)<=30&&pitch<=30)assert.equal(eye.centre,'Iris.'+side)
       if(Math.abs(yaw)>=60&&Math.abs(pitch)<=15&&((yaw>0)===(side==='L')))assert.ok(eye.ratio<.01)
     }
   }
 }
 assert.equal(cache.size,747)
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
 const {position:p,uv}=geo.attributes
 assert.ok(!geo.getAttribute('profile')&&!geo.morphAttributes.position)
 for(const sign of [-1,1]){
   // Measure the published front projection in the coordinates of head-front.
   // The lock UV reaches the end of each blade at v=1, after mesh welding.
   const tips=new Map(),rows=[598,623,646,669,685].map(y=>({y,x:Infinity}))
   for(let i=0;i<p.count;i++){
     const x=sign*320*p.getX(i),y=568-320*p.getY(i)
     if(x<90||x>298||y<585)continue
     if(Math.abs(uv.getX(i))>.99){
       for(const row of rows)if(Math.abs(row.y-y)<4.6)row.x=Math.min(row.x,x)
     }
     if(uv.getY(i)>.99999&&y>680&&x<204){
       const id=[x,y].map(Math.round).join(',')
       if(!tips.has(id))tips.set(id,{x,y,i})
     }
   }
   const widths=rows.map(row=>row.x)
   assert.ok(widths[0]>181&&widths[0]<210,'keep close to the outer lashes')
   for(let j=1;j<widths.length;j++)assert.ok(widths[j]<=widths[j-1]+1,'outward kink '+widths)
   assert.ok(widths.at(-1)<widths[0]-20,'wrap towards the cheek')
   const ends=[...tips.values()]
   assert.ok(ends.length>=4,'short strands behind the two silhouette points')
   const short=ends.find(t=>t.y<714&&t.x<141)
   const long=ends.find(t=>t.y>735&&t.y<765&&t.x<137)
   assert.ok(short&&long&&short.y+32<long.y&&long.x<short.x,'leave two distinct tips next to the smile')
   for(const tip of [short,long]){
     const z=p.getZ(tip.i)
     assert.ok(z>.37&&z<.58,'carry the tip around the cheek in profile')
   }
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
 function underside(side,station){
   let bottom=0
   for(let k=0;k<index.count;k+=3){
     for(let j=0;j<3;j++){
       const a=index.getX(k+j),b=index.getX(k+(j+1)%3)
       const x=320*(side?p.getZ(a):p.getX(a)),y=320*(side?p.getZ(b):p.getX(b))
       if((x<station)===(y<station))continue
       const t=(station-x)/(y-x)
       bottom=Math.max(bottom,568-320*(p.getY(a)*(1-t)+p.getY(b)*t))
     }
   }
   return bottom
 }
 // Measurements in the 1280-pixel head guides, with room for the ink.
 const middle=underside(false,0)
 assert.ok(Math.abs(middle-843)<2)
 for(const [x,y] of [[10,841],[30,832],[60,817],[90,800],[120,780],[140,761]]){
   const left=underside(false,-x),right=underside(false,x)
   assert.ok(Math.abs(left-right)<1.5,'asymmetric jaw at '+x)
   assert.ok(Math.abs((left+right)/2-y)<3,'cheek arc at '+x)
 }
 const roll=[60,90,120,150,180].map(z=>underside(true,z))
 assert.ok(Math.abs(roll[4]-middle)<2,'chin depth')
 assert.ok(roll[4]-roll[0]>35&&roll[4]-roll[0]<47,'under-jaw slope')
 for(let i=1;i<roll.length;i++)assert.ok(roll[i]>roll[i-1],'fold under the jaw')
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
       const mouth=fromCamera(parts,new Vector3(sign*.674,-.58,0))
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

test('Independent eyelids and corneal highlights remain coordinated through expressions and gaze',()=>{
 const {model,tick}=createAvatar()
 const pose=(mood,x=0,y=0,blink=0)=>tick(1,1/60,x,y,blink,mood,0,false)
 const key=(name,k)=>{
   const o=model.getObjectByName(name)
   return o.morphTargetInfluences[o.morphTargetDictionary[k]]
 }
 const track=['Eyeball','Iris','Spark']
 for(const mood of lib.expressions){
   pose(mood,.73,-.56)
   for(const side of ['L','R']){
     const shut=mood==='开心'||mood==='闭眼'||(mood==='眨眼'&&side==='R')
     for(const optical of track)assert.equal(model.getObjectByName(optical+'.'+side).visible,!shut)
     assert.equal(key('Lids.'+side,'Joy')+key('Lids.'+side,'Blink'),Number(shut))
     assert.equal(key('Lids.'+side,'Wide'),Number(mood==='惊讶'))
     assert.equal(key('Iris.'+side,side==='R'?'In':'Out'),.73)
     assert.equal(key('Spark.'+side,'Rise'),.56)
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
 assert.deepEqual(lib.expressions,['微笑','开心','眨眼','惊讶','害羞','闭眼','轻声哦'])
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
test('Standalone file embeds all source illustrations once each and has no external scripts',async()=>{
 const html=await readFile('dist/Hajimi.html','utf8')
 const embedded=[...html.matchAll(/<img[^>]*?src="data:image\/jpeg;base64,([^"]+)"/g)].map(m=>m[1])
 const images=new Set(embedded)
 const files=(await readdir('hajimi card',{recursive:true})).filter(f=>/\.jpg$/i.test(f))
 assert.ok(files.length>=26)
 assert.equal(embedded.length,files.length)
 assert.equal(images.size,files.length)
 assert.doesNotMatch(html,/<script[^>]+src=|<link[^>]+stylesheet/)
 for(const name of files){
   const bytes=await readFile('hajimi card/'+name)
   assert.ok(images.has(bytes.toString('base64')),name)
 }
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

test('All 16 offline takes have matched timing, measured dynamics and deterministic speech poses',async t=>{
 const bank=JSON.parse(await readFile('哈基米配音/manifest.json','utf8'))
 const html=await readFile('dist/Hajimi.html','utf8')
 const audio=new Set([...html.matchAll(/data:audio\/wav;base64,([a-zA-Z0-9+/=]+)/g)].map(m=>m[1]))
 assert.equal(bank.lines.length,8)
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
