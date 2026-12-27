import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { Box3, MathUtils, Raycaster, Triangle, Vector3 } from 'three'

// blenderCharacter imports src/generated/hajimi.json. Exercise the exported skin,
// shape keys and player together, without needing Blender or a graphics context.
const compiled=await build({
  entryPoints:[fileURLToPath(new URL('../src/blender.ts',import.meta.url))],
  bundle:true,format:'esm',platform:'node',write:false,footer:{js:'//# sourceURL=arm-playback.js'}
})
const {blenderCharacter,bodyPreview}=await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].contents).toString('base64'))
// Only the face texture calls Canvas2D. The geometry and all its deformations are real.
const noop=()=>{},gradient=()=>({addColorStop:noop})
const ctx=new Proxy({createLinearGradient:gradient,createRadialGradient:gradient},{get:(o,k)=>o[k]??noop})
globalThis.document={createElement:()=>ctx.canvas={getContext:()=>ctx}}
globalThis.Path2D=class {}
const {model,tick}=blenderCharacter()
const meshes=new Map(model.getObjectsByProperty('isMesh',true).map(m=>[m.userData.blender,m]))
const body=meshes.get('Body')
const vertex=(mesh,i)=>mesh.getVertexPosition(i,new Vector3()).applyMatrix4(mesh.matrixWorld)
function bone(mesh,name){
  const b=mesh.skeleton.getBoneByName(name)
  assert.ok(b,mesh.name+' missing '+name)
  return b
}
const joint=(mesh,name)=>new Vector3().setFromMatrixPosition(bone(mesh,name).matrixWorld)
function pose({point=0,wave=0,phase=0,open=0,walk=0,bow=0}={}){
  tick(0,1/60,0,0,0,'微笑',0,false,wave,bow,phase,walk,phase,0,0,false,open,point)
  model.updateMatrixWorld(true)
}

// Both sides use the same display names. Match the shared joint by identity.
function weighted(mesh,name,minimum,rig=mesh){
  const index=mesh.skeleton.bones.indexOf(bone(rig,name))
  const {skinWeight,skinIndex}=mesh.geometry.attributes
  const ids=[]
  for(let i=0;i<skinWeight.count;i++){
    for(let k=0;k<skinWeight.itemSize;k++){
      if(skinIndex.getComponent(i,k)===index&&skinWeight.getComponent(i,k)>=minimum)ids.push(i)
    }
  }
  assert.ok(ids.length,mesh.name+' has no vertices weighted to '+name)
  return ids
}

// Locate landmarks in the bind pose. A fresh Blender export may reorder any
// vertex. Follow each distal phalanx to the point farthest from its finger root.
function landmarks(id){
  const mesh=meshes.get(id)
  assert.ok(mesh?.isSkinnedMesh,id)
  const points={}
  for(const name of ['食指','中指','无名指','小指','拇指']){
    const root=joint(mesh,name)
    const distance=i=>vertex(body,i).distanceToSquared(root)
    const tip=weighted(body,name+'末节.'+id.at(-1),.99).reduce((a,b)=>distance(a)>distance(b)?a:b)
    points[name]=[body,tip]
  }
  // Sample the fabric with the largest displacement on each key, including
  // the turned lining, so tracking the cuff bone alone cannot hide a frozen hem.
  const cuff=weighted(mesh,'袖口',.1)
  for(const [key,minTravel] of [['收袖',.15],['指星',1]]){
    const delta=mesh.geometry.morphAttributes.position[mesh.morphTargetDictionary[key]]
    assert.ok(delta,id+' missing '+key+' key')
    const length=i=>new Vector3().fromBufferAttribute(delta,i).length()
    const end=cuff.reduce((a,b)=>length(a)>length(b)?a:b)
    assert.ok(length(end)>minTravel,id+' missing cuff travel on '+key)
    points[key]=[mesh,end]
  }
  return {mesh,sample(){
    const p={}
    for(const [name,[surface,i]] of Object.entries(points))p[name]=vertex(surface,i)
    for(const name of ['肩','前臂','腕','袖口','食指指节'])p[name]=joint(mesh,name)
    return p
  }}
}
const arms=['Arm.R','Arm.L'].map(landmarks)
const [right,left]=arms
const quarterWave=Math.PI/(2*8.8) // seconds to peak sway

// The exporter splits UV or paint discontinuities into coincident vertices.
// Rejoin exactly identical rest positions and track both copies in motion.
function bodySeams(){
  const p=body.geometry.attributes.position
  const byPoint=new Map(),pairs=[]
  const ids=Uint32Array.from({length:p.count},(_,i)=>{
    const key=[p.getX(i),p.getY(i),p.getZ(i)].join(',')
    if(!byPoint.has(key))byPoint.set(key,i)
    const j=byPoint.get(key)
    if(i!==j)pairs.push([i,j])
    return j
  })
  return {ids,pairs}
}

test('One continuous skin connects the torso, both feet and all fingertips',()=>{
  const {ids}=bodySeams()
  const p=body.geometry.attributes.position
  const parent=ids.slice()
  const root=i=>{
    while(parent[i]!==i)i=parent[i]=parent[parent[i]]
    return i
  }
  const edges=new Map()
  const index=body.geometry.index.array
  for(let i=0;i<index.length;i+=3){
    for(let j=0;j<3;j++){
      const a=ids[index[i+j]],b=ids[index[i+(j+1)%3]]
      parent[root(a)]=root(b)
      const key=Math.min(a,b)*p.count+Math.max(a,b)
      edges.set(key,(edges.get(key)??0)+1)
    }
  }
  const skin=root(weighted(body,'腰部',.999)[0])
  const plates=new Set()
  for(const {mesh} of arms){
    for(const finger of ['食指','中指','无名指','小指','拇指']){
      const pieces=new Set(weighted(body,finger+'末节.'+mesh.userData.blender.at(-1),.99).map(root))
      assert.ok(pieces.delete(skin),mesh.name+' detached '+finger)
      assert.equal(pieces.size,1,mesh.name+' missing nail or extra loose parts on '+finger)
      plates.add([...pieces][0])
    }
  }
  assert.equal(plates.size,10,'separate nail plates')
  for(const id of ['Leg.L','Leg.R']){
    const ankle=weighted(body,'踝',.99,meshes.get(id))
    assert.ok(ankle.every(i=>root(i)===skin),id+' detached foot')
    assert.ok(weighted(body,'前掌.'+id.at(-1),.99).every(i=>root(i)===skin),id+' detached forefoot')
  }
  // The neck joins the independently animated face. No other open border
  // should remain, including the old armholes, waist or upper thigh cuts.
  let neckEdges=0
  for(const [edge,count] of edges){
    if(count===2)continue
    const a=Math.floor(edge/p.count),b=edge%p.count
    assert.ok(root(a)===skin&&count===1&&Math.min(p.getY(a),p.getY(b))>-.8,
      'unexpected body edge '+a+' to '+b+' with '+count+' adjacent triangles')
    neckEdges++
  }
  assert.equal(neckEdges,66,'only the neck border remains open')
})

test('Body seams remain closed across gestures even with the clothing hidden',()=>{
  const {pairs}=bodySeams()
  const garments=['Bodice','Arm.L','Arm.R','Leg.L','Leg.R','Skirt','Lining'].map(id=>meshes.get(id))
  const preview=bodyPreview(model),original=body.material
  const weight=name=>body.morphTargetInfluences[body.morphTargetDictionary[name]]
  assert.equal(weight('自然体'),0)
  try{
    preview(true)
    assert.ok(garments.every(mesh=>!mesh.material.visible))
    assert.ok(body.material.visible&&body.material!==original)
    assert.ok(body.geometry.attributes.normal.array.every(Number.isFinite))
    for(const id of ['Arm.L','Arm.R','Leg.L','Leg.R']){
      for(const key of Object.keys(meshes.get(id).morphTargetDictionary)){
        const name=id+':'+key
        const delta=body.geometry.morphAttributes.position[body.morphTargetDictionary[name]]
        assert.ok(delta?.array.some(Boolean),'missing skin deformation on '+name)
      }
    }
    for(const action of [{point:.65},{point:1},{wave:1},{open:1},{walk:1,phase:.42},{bow:1},{}]){
      pose(action)
      for(const [i,j] of pairs){
        const gap=vertex(body,i).distanceTo(vertex(body,j))
        assert.ok(gap<.00002,'body seam gap '+gap+' at '+JSON.stringify(action))
      }
      assert.equal(weight('自然体'),1)
      for(const id of ['Leg.L','Leg.R']){
        const sock=meshes.get(id)
        assert.equal(sock.morphTargetInfluences[sock.morphTargetDictionary['指星']],action.point??0)
        assert.equal(weight(id+':指星'),0)
      }
      for(const {mesh} of arms)for(const [key,index] of Object.entries(mesh.morphTargetDictionary)){
        const name=mesh.userData.blender+':'+key
        assert.equal(weight(name),mesh.morphTargetInfluences[index],name)
      }
    }
  }finally{
    preview(false)
  }
  assert.ok(body.material===original)
  assert.ok(garments.every(mesh=>mesh.material.visible))
  pose({point:.65})
  assert.equal(weight('自然体'),0)
  for(const id of ['Leg.L','Leg.R'])assert.equal(weight(id+':指星'),.65)
})

test('Body inspection clears both hair styles and keeps the current expression and pose',()=>{
  const preview=bodyPreview(model),face=meshes.get('Face')
  const head=['Face','Lids.L','Lids.R','Auricle.L','Auricle.R'].map(id=>meshes.get(id))
  const trim=['Crown','Hair','Fringe','Swept','Clip','Pins'].map(id=>meshes.get(id))
  const drops=model.getObjectsByProperty('name','极光星坠')
  const ears=['Ear.L','Ear.R'].map(id=>meshes.get(id)),tail=meshes.get('Tail')
  const initial=[body,...head,...ears,tail].map(m=>[m,m.material,m.geometry])
  const visible=mesh=>{
    for(let o=mesh;o;o=o.parent)if(!o.visible)return false
    return mesh.material.visible
  }
  const style=swept=>tick(0,0,0,0,0,'惊讶',0,false,0,0,0,0,0,0,0,swept,0,.62)
  try{
    style(false)
    const pose=face.morphTargetInfluences.slice(),dressed=face.geometry
    preview(true)
    assert.deepEqual(face.morphTargetInfluences,pose)
    assert.ok(head.every(m=>visible(m)&&m.material===body.material))
    assert.ok([...trim,...drops,...ears,tail].every(m=>!visible(m)))
    const front=dressed.attributes.position,clay=face.geometry.attributes.position
    for(let i=0;i<front.count;i++){
      if(front.getZ(i)>.07)assert.ok(new Vector3().fromBufferAttribute(front,i)
        .equals(new Vector3().fromBufferAttribute(clay,i)),'face landmark moved')
    }
    for(const swept of [true,false,true]){
      style(swept)
      assert.ok([...trim,...drops].every(m=>!visible(m)),'hair escaped preview mask')
    }
    preview(true,{ears:true})
    assert.ok(ears.every(visible)&&!visible(tail))
    preview(true,{tail:true})
    assert.ok(ears.every(m=>!visible(m))&&visible(tail))
    assert.ok(tail.geometry.attributes.normal.array.every(Number.isFinite))
  }finally{
    preview(false)
  }
  assert.ok(visible(meshes.get('Swept'))&&!visible(meshes.get('Fringe')))
  assert.ok([...drops,...ears,tail].every(visible))
  for(const [mesh,material,geometry] of initial){
    assert.ok(mesh.material===material&&mesh.geometry===geometry,mesh.name+' failed to restore')
  }
})

test('Pointing follows the illustration, with one fingertip just outside the cheek',()=>{
  pose({point:1})
  const r=right.sample(),l=left.sample()
  // Coordinates in the original 670 × 1200 illustration, plus depth in model units.
  function target(label,p,x,y,z){
    const error=p.distanceTo(new Vector3((x-335)/90,(191-y)/90,z))
    assert.ok(error<.04,label+' off target by '+error)
  }
  target('cheek wrist',r.腕,247,295,.13)
  // Same XY landmark. The fitted VRoid cheek lies deeper in the rotated
  // head. Use its depth and independently check the actual gap below.
  target('cheek index',r.食指,315,245,-.324)
  target('pointing wrist',l.腕,543,390,1.376)
  target('pointing index',l.食指,631,376,1.45)
  target('raised thumb',l.拇指,589,340,1.44)
  const ray=new Raycaster(r.食指指节,r.食指.clone().sub(r.食指指节).normalize())
  const hit=ray.intersectObject(model.getObjectByName('脸部 / 动态表情'),false)[0]
  assert.ok(hit,'the index misses the cheek')
  const gap=hit.distance-r.食指指节.distanceTo(r.食指)
  assert.ok(gap>0&&gap<.025,'cheek clearance '+gap)
  assert.ok(l.中指.y>l.无名指.y&&l.无名指.y>l.小指.y)
  for(const p of [l.中指,l.无名指,l.小指])assert.ok(p.x<l.食指.x-.4&&p.z>l.食指.z+.1)
})

test('The waving wrist leads a fanned hand while the sleeve slides back',()=>{
  const tips=[]
  for(const phase of [quarterWave,3*quarterWave]){
    pose({wave:1,phase})
    const hand=left.sample()
    assert.ok(hand.腕.y>hand.前臂.y+1&&hand.腕.z>hand.前臂.z+.35)
    assert.ok(hand.袖口.distanceTo(hand.前臂)>.7&&hand.袖口.y<hand.前臂.y)
    const fan=[hand.拇指,hand.食指,hand.中指,hand.无名指,hand.小指]
    for(const [i,p] of fan.entries()){
      assert.ok(p.y>hand.腕.y+.55)
      if(i)assert.ok(p.x>fan[i-1].x+.05)
    }
    assert.ok(right.sample().腕.y< -3.9)
    tips.push(hand.食指)
  }
  assert.ok(tips[1].x-tips[0].x>.3,'the hand must swing across the wave')
})

test('The fanned fingertips follow detail-wave in wrist space',()=>{
  pose({wave:1,phase:1.2})
  const p=left.sample()
  // The supplied 1280-square wave detail, aligned at the wrist. Compare
  // each digit separately so a stiff, uniformly spread fan fails.
  for(const [name,x,y] of [['食指',1048,530],['中指',1096,530],['无名指',1111,553],['小指',1141,611],['拇指',950,601]]){
    const dx=1016+219*(p[name].x-p.腕.x)-x
    const dy=748-219*(p[name].y-p.腕.y)-y
    assert.ok(Math.hypot(dx,dy)<8,name+' off the waving silhouette')
  }
})

test('Wrists, fingertips and both sleeve layers unfold and retrace their paths',()=>{
  // At 40 equal weight intervals, bound the step and its change. The cheek
  // hand deliberately slows and turns as it clears the hair before contact.
  for(const [mode,step,bend] of [['point',.28,.08],['wave',.28,.04],['open',.03,.005]]){
    const trace=[]
    const intervals=40
    for(let frame=0;frame<=2*intervals;frame++){
      const k=Math.min(frame,2*intervals-frame),weight=k/intervals
      pose({[mode]:weight,phase:quarterWave})
      const sample=arms.map(a=>a.sample())
      for(const [side,points] of sample.entries()){
        const arm=arms[side].mesh
        const at=mode+' '+weight+' '+arm.name
        const influence=key=>arm.morphTargetInfluences[arm.morphTargetDictionary[key]]
        assert.equal(influence('指星'),mode==='point'?weight:0,at+' pointing key')
        if(k===0||k===intervals){
          const gathered=k===0||(mode==='wave'&&arm===right.mesh)
          assert.equal(influence('收袖'),Number(gathered),at+' resting cuff')
        }
        for(const [name,p] of Object.entries(points)){
          const label=at+' '+name
          if(frame>intervals)assert.ok(p.distanceTo(trace[k][side][name])<1e-5,label+' failed to return')
          else if(k){
            const previous=trace[k-1][side][name]
            const delta=p.clone().sub(previous)
            assert.ok(delta.length()<step,label+' jumped')
            if(k>1){
              const lastStep=previous.clone().sub(trace[k-2][side][name])
              assert.ok(delta.distanceTo(lastStep)<bend,label+' kinked')
            }
          }
        }
      }
      if(frame<=intervals)trace.push(sample)
    }
  }
})

test('The front curl clears the sleeve clasp while waving and looking down to the left',()=>{
  const lock=meshes.get('Hair'),arm=left.mesh
  const p=lock.geometry.attributes.position,indices=arm.geometry.index.array
  const tr=new Triangle(),closest=new Vector3()
  for(const start of [2.86,3.57,3.93,4.64]){
    tick(start,1/60,1,1,0,'微笑',0,false)
    for(let f=1;f<=150;f++){
      const phase=f/60,t=start+phase
      tick(t,1/60,1,1,0,'微笑',0,true,MathUtils.smoothstep(phase,0,.62),0,phase)
      if(f<42||f%12)continue
      model.updateMatrixWorld(true)
      const points=[]
      // Front locks have back = 0 and a stationary gait. Apply the remaining
      // free-end movement in the same local space as hairPaint.ts.
      for(let i=0;i<p.count;i++){
        const x=p.getX(i),y=p.getY(i),z=p.getZ(i)
        if(x<.77||x>.96||y< -2.44||y> -2.09||z<.4||z>.71)continue
        const fall=-y-.48,curl=MathUtils.smoothstep(fall,.59,2.15)
        const breeze=1.64*t-.87*fall+.47*x+.39*z
        const q=new Vector3(x+.014*curl*Math.sin(breeze),y,z+.013*curl*(1+Math.cos(breeze)))
        points.push(lock.applyBoneTransform(i,q).applyMatrix4(lock.matrixWorld))
      }
      assert.ok(points.length>0)
      const bounds=new Box3().setFromPoints(points).expandByScalar(.008)
      const sleeve=Array.from({length:arm.geometry.attributes.position.count},(_,i)=>vertex(arm,i))
      for(let i=0;i<indices.length;i+=3){
        tr.setFromPointsAndIndices(sleeve,indices[i],indices[i+1],indices[i+2])
        if(!bounds.intersectsTriangle(tr))continue
        for(const q of points){
          const gap=tr.closestPointToPoint(q,closest).distanceTo(q)
          assert.ok(gap>.008,'front curl at '+t+' s, sleeve clearance '+gap)
        }
      }
    }
  }
})
