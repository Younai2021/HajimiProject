import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile,readdir } from 'node:fs/promises'
import { build } from 'esbuild'
import { Vector3 } from 'three'
import { createCanvas,Path2D } from '@napi-rs/canvas'

// Use the saved Blender export and the live player. Keep the 16 MB scene out
// of the module URL so a failed assertion still produces readable diagnostics.
const bundle=await build({
  stdin:{contents:['blender','parts','vrmaClip','vrmaRig'].map(id=>"export * from './src/"+id+"'").join(';'),resolveDir:process.cwd()},
  bundle:true,platform:'node',format:'esm',write:false,
  plugins:[{name:'external-scene',setup(ctx){
    ctx.onLoad({filter:/generated\/hajimi\.json$/},()=>({contents:'{}',loader:'json'}))
  }}]
})
const {blenderCharacter,bodyPreview,meshParts,decodeVrma,vrmaRig}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'))
globalThis.document={createElement:()=>createCanvas(1,1)}
globalThis.Path2D=Path2D
const {model,tick}=blenderCharacter(undefined,JSON.parse(await readFile('src/generated/hajimi.json','utf8')))
const meshes=meshParts(model)
const body=meshes.get('Body')
const skins=[...meshes.values()].filter(m=>m.isSkinnedMesh).map(mesh=>({
  mesh,geometry:mesh.geometry,skeleton:mesh.skeleton,bones:mesh.skeleton.bones.slice()
}))
const apply=vrmaRig(model)
const preview=bodyPreview(model)
const rest=[]
model.traverse(o=>rest.push({
  o,position:o.position.clone(),rotation:o.quaternion.clone(),scale:o.scale.clone(),
  shapes:o.morphTargetInfluences?.slice()
}))
function frame(sample,weight=1,natural=false){
  // Each sample starts with the ordinary animated character, never with the
  // previous VRMA overlay. This also exercises seeking between unrelated clips.
  for(const {o,position,rotation,scale,shapes} of rest){
    o.position.copy(position)
    o.quaternion.copy(rotation)
    o.scale.copy(scale)
    if(shapes)for(let j=0;j<shapes.length;j++)o.morphTargetInfluences[j]=shapes[j]
  }
  preview(natural)
  tick(0,1/60,0,0,0,'微笑',0,false)
  if(sample)apply(sample.pose,sample.hipsDelta,weight)
  model.updateMatrixWorld(true)
}

const folder='assets/Shapeweld/'
const files=(await readdir(folder)).filter(f=>f.endsWith('.vrma')).sort()
async function load(file){
  const b=await readFile(folder+file)
  return decodeVrma(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength))
}

test('All 30 Shapeweld clips drive the existing Blender rig with finite transforms',async()=>{
  assert.equal(files.length,30)
  for(const file of files){
    const clip=await load(file)
    assert.ok(Number.isFinite(clip.duration)&&clip.duration>0,file)
    assert.ok(clip.sample(0).hipsDelta.length()<1e-5,file+' starts off origin')
    for(const phase of [0,.119,.25,.4,.5,.673,.85,1]){
      const label=file+' at '+phase
      const sample=clip.sample(phase*clip.duration)
      assert.ok(sample.pose.hips&&sample.pose.leftHand&&sample.pose.rightFoot,label)
      assert.ok(Number.isFinite(sample.hipsDelta.lengthSq()),label)
      for(const [key,q] of Object.entries(sample.pose))
        assert.ok(Math.abs(q.lengthSq()-1)<1e-5,label+' / '+key)
      for(const natural of [false,true]){
        frame(sample,1,natural)
        const weights=body.morphTargetInfluences
        assert.equal(weights[body.morphTargetDictionary['自然体']],Number(natural),label)
        for(const [key,index] of Object.entries(body.morphTargetDictionary)){
          if(key==='自然体')continue
          if(/^(KneeFlex|KneeFold|HipFlex|HipFold)\.[LR]$/.test(key)){
            assert.ok(weights[index]>=0&&weights[index]<=1,label+' / '+key)
            continue
          }
          const [id,name]=key.split(':'),source=meshes.get(id)
          const sourceWeight=source.morphTargetInfluences[source.morphTargetDictionary[name]]
          assert.equal(weights[index],natural&&id.startsWith('Leg.')?0:sourceWeight,label+' / '+key)
        }
        for(const {o} of rest){
          assert.ok(o.matrixWorld.elements.every(Number.isFinite),label+' / '+o.name)
          assert.ok(Math.abs(o.quaternion.lengthSq()-1)<1e-4,label+' / '+o.name)
          if(o.morphTargetInfluences)assert.ok(o.morphTargetInfluences.every(Number.isFinite),label+' / '+o.name)
        }
      }
    }
  }
  const after=meshParts(model)
  for(const [id,m] of meshes)assert.ok(after.get(id)===m,id+' replaced')
  for(const {mesh,geometry,skeleton,bones} of skins){
    assert.ok(mesh.geometry===geometry&&mesh.skeleton===skeleton,mesh.name)
    assert.equal(skeleton.bones.length,bones.length)
    assert.ok(bones.every((bone,i)=>skeleton.bones[i]===bone),mesh.name+' rig changed')
  }
})

// Probe actual skinned vertices, not just the source animation or bone tracks.
// A shared root translation cannot change the gap between the left/right pair.
function landmark(id,name,mesh=body){
  const joint=meshes.get(id).skeleton.getBoneByName(name)
  // The middle finger's distal pad now follows a third joint, while the
  // legacy mesh has it bound to the second phalanx.
  const tip=name==='中指指节'?joint.children.find(o=>o.isBone):undefined
  const index=mesh.skeleton.bones.indexOf(tip??joint)
  assert.notEqual(index,-1,id+' missing terminal joint')
  const {skinWeight,skinIndex}=mesh.geometry.attributes
  for(let i=0;i<skinWeight.count;i++)for(let j=0;j<skinWeight.itemSize;j++){
    if(skinIndex.getComponent(i,j)===index&&skinWeight.getComponent(i,j)===1)
      return ()=>mesh.getVertexPosition(i,new Vector3()).applyMatrix4(mesh.matrixWorld)
  }
  assert.fail('No weighted landmark for '+id+' / '+name)
}

test('Boots and feet stay together during a walk and the fade back to idle',async()=>{
  const clip=await load('Standard_Walk.vrma')
  frame()
  for(const id of ['Leg.L','Leg.R']){
    const foot=landmark(id,'踝'),boot=landmark(id,'踝',meshes.get(id))
    const distance=()=>foot().distanceTo(boot())
    const bind=distance()
    for(const weight of [1,.45,0])for(const phase of [0,.25,.5,.75,1]){
      frame(clip.sample(clip.duration*phase),weight)
      assert.ok(Math.abs(distance()-bind)<1e-5,id+' boot slipped at '+phase+' / '+weight)
    }
  }
})

for(const [file,part,bone,axis,min] of [
  ['Wave.vrma','Arm','中指指节','y',1],
  ['Standard_Walk.vrma','Leg','踝','z',.5]
]){
  test(file+' moves the independent '+part+' skin and releases cleanly',async t=>{
    const clip=await load(file)
    const left=landmark(part+'.L',bone),right=landmark(part+'.R',bone)
    const gap=()=>left()[axis]-right()[axis]
    frame()
    const idle=gap(),samples=[]
    for(let i=0;i<=24;i++){
      frame(clip.sample(i*clip.duration/24))
      samples.push(gap())
    }
    const travel=Math.max(...samples)-Math.min(...samples)
    t.diagnostic('Relative '+axis+' travel: '+travel.toFixed(3)+' model units')
    assert.ok(travel>min,'Frozen or imperceptible '+part+' motion')
    frame(clip.sample(clip.duration*.5),0)
    assert.ok(Math.abs(gap()-idle)<1e-6,'Zero-weight overlay changed the idle pose')
  })
}
