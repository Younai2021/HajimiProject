// Read-only QA against the saved Blender master. No browser or network needed.
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {existsSync} from 'node:fs'
import {mkdtemp,readFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {parseArgs} from 'node:util'
import {createCanvas,loadImage} from '@napi-rs/canvas'
import {AnimationMixer,LoopOnce,Texture,Vector3} from 'three'
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js'

const {values:options}=parseArgs({options:{
  full:{type:'boolean'},'legs-only':{type:'boolean'},help:{type:'boolean',short:'h'},
  blend:{type:'string'},glb:{type:'string'}
}})
if(options.help){
  console.log('node scripts/check-glb.mjs [--full] [--legs-only] [--blend PATH] [--glb PATH]')
  console.log('Sample action markers, midpoints and key poses, or use --full for every frame.')
  console.log('Defaults: blender/Hajimi.blend and blender/Hajimi.glb. Set BLENDER_PATH if needed.')
  process.exit(0)
}

const root=fileURLToPath(new URL('..',import.meta.url))
const blend=resolve(options.blend??join(root,'blender/Hajimi.blend'))
const glb=resolve(options.glb??join(root,'blender/Hajimi.glb'))
const legsOnly=options['legs-only']
const positionLimit=2e-5  // metres
const weightLimit=5e-5   // includes float32 rounding of glTF key times

function sampleBlender(folder){
  assert(existsSync(blend),'Missing '+blend+'. Run npm run blender:create first.')
  if(!legsOnly)assert(existsSync(glb),'Missing '+glb+'. Run npm run blender:glb first.')
  const mac='/Applications/Blender.app/Contents/MacOS/Blender'
  const blender=process.env.BLENDER_PATH||(existsSync(mac)?mac:'blender')
  const args=['--background','--factory-startup','-t','5','--disable-autoexec','--python-exit-code','1',
    blend,'-P',join(root,'blender/quality.py'),'--']
  if(options.full)args.push('--full')
  if(!legsOnly)args.push('--glb',glb,'--samples',folder)
  const run=spawnSync(blender,args,{stdio:'inherit'})
  if(run.error?.code==='ENOENT')throw new Error('Set BLENDER_PATH to the Blender executable.')
  if(run.error)throw run.error
  assert(run.status===0,'Blender quality check failed ('+(run.signal??run.status)+')')
}

// Decode the actual embedded images using the project's CPU canvas. Leave
// geometry, skinning, morphs and animation to the ordinary Three.js loader.
async function loadGLB(){
  const data=await readFile(glb)
  const images=new Map()
  const loader=new GLTFLoader()
  loader.register(parser=>({
    name:'HajimiEmbeddedTextures',
    async loadTexture(i){
      const source=parser.json.textures[i].source
      const view=parser.json.images[source].bufferView
      const bytes=Buffer.from(await parser.getDependency('bufferView',view))
      const image=await loadImage(bytes)
      images.set(image,bytes)
      const texture=new Texture(image)
      texture.flipY=false
      return texture
    }
  }))
  const {scene,animations}=await loader.parseAsync(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength),'')
  return {scene,animations,images}
}

function groupMeshes(scene,base){
  const groups=new Map(Object.keys(base).map(name=>[name,[]]))
  scene.traverse(obj=>{
    if(!obj.isMesh)return
    // Multi-material objects such as lids become a group of primitives.
    for(let node=obj;node;node=node.parent){
      const meshes=groups.get(node.userData.name)
      if(meshes){meshes.push(obj);break}
    }
  })
  for(const [name,meshes] of groups)assert(meshes.length,'Missing GLB object '+name)
  return groups
}

function checkBody(base,groups){
  const names=Object.keys(base).filter(name=>base[name].id==='Body')
  assert.equal(names.length,1,'Expected a single independent Body')
  const used=new Set()
  for(const mesh of groups.get(names[0])){
    assert.ok(mesh.isSkinnedMesh,'Body lost its skin during export')
    const {skinIndex,skinWeight,position}=mesh.geometry.attributes
    assert.equal(skinIndex.count,position.count)
    assert.equal(skinWeight.count,position.count)
    for(let i=0;i<position.count;i++){
      let total=0
      for(let j=0;j<skinWeight.itemSize;j++){
        const w=skinWeight.getComponent(i,j)
        if(w===0)continue
        const bone=mesh.skeleton.bones[skinIndex.getComponent(i,j)]
        assert.ok(bone&&w>0,'Invalid skin influence on Body vertex '+i)
        used.add(bone.userData.name??bone.name)
        total+=w
      }
      assert.ok(Math.abs(total-1)<1e-5,'Unnormalized Body weights on vertex '+i)
    }
  }
  for(const side of ['L','R'])for(const joint of ['upper_arm','hand','index.02','thigh','shin','foot']){
    const name=joint+'.'+side
    assert.ok(used.has(name),'Missing GLB Body influence for '+name)
  }
  console.log('Independent Body skin verified on '+used.size+' deform bones.')
}

function pixels(image,size){
  const ctx=createCanvas(size,size).getContext('2d')
  ctx.drawImage(image,0,0)
  return Buffer.from(ctx.getImageData(0,0,size,size).data)
}

async function checkTextures(folder,base,groups,images){
  const atlas=await loadImage(await readFile(join(folder,'atlas.png')))
  const iris=await readFile(join(folder,'iris.jpg'))
  const size=atlas.width/4
  assert(size===1024&&atlas.height===size*8,'Unexpected expression atlas dimensions')
  const smile=pixels(atlas,size)
  const checked=new Set()
  for(const [name,meshes] of groups){
    const kind=base[name].id?.split('.')[0]
    if(kind==='Lids')assert(meshes.some(m=>!m.material.transparent&&m.material.depthWrite),'Missing solid lid on '+name)
    for(const mesh of meshes){
      const {material,geometry}=mesh
      if((kind==='Lids'||kind==='Spark')&&material.transparent){
        const color=geometry.attributes.color
        assert(material.vertexColors&&color?.itemSize===4,'Missing coverage on '+name)
        let partial=false
        for(let j=0;j<color.count;j++){
          const a=color.getW(j)
          assert(a>=0&&a<=1,'Invalid vertex alpha on '+name)
          if(a>0&&a<1)partial=true
        }
        assert(partial,'No intermediate alpha values on '+name)
      }
      if(!['Face','Lids','Iris'].includes(kind))continue
      const image=material.map?.image
      assert(images.has(image)&&geometry.attributes.uv,'Missing embedded image or UV on '+name)
      if(kind==='Iris')assert(images.get(image).equals(iris),'Iris differs from packed original on '+name)
      else if(!checked.has(image)){
        assert(image.width===size&&image.height===size,'Invalid smile dimensions on '+name)
        assert(pixels(image,size).equals(smile),'Face differs from the first packed expression tile on '+name)
        checked.add(image)
      }
    }
  }
  assert(checked.size,'No smile texture found')
  console.log('Packed iris bytes, smile pixels, eyelid materials and coverage verified.')
}

// Export splits vertices on material boundaries and UV seams. Keep every
// matching rest vertex until one consistent match can be made for the clip.
function matchPoints(meshes,{xyz,deltas},name){
  const p=new Vector3(),expected=new Vector3()
  return xyz.map((point,i)=>{
    const rest=new Vector3().fromArray(point), candidates=[]
    for(const mesh of meshes){
      const pos=mesh.geometry.attributes.position
      for(let j=0;j<pos.count;j++){
        if(p.fromBufferAttribute(pos,j).distanceToSquared(rest)<1e-12)
          candidates.push({mesh,j,max:0,frame:null})
      }
    }
    assert(candidates.length,'Unmatched rest position '+name+' sample '+i)
    if(!deltas)return candidates
    // Match all shape displacements on the same physical vertex. In
    // particular, a zero-weight static target must still be usable later.
    const valid=candidates.filter(({mesh,j})=>{
      assert.ok(mesh.geometry.morphTargetsRelative,'Expected glTF morph deltas on '+name)
      for(const [key,samples] of Object.entries(deltas)){
        const slot=mesh.morphTargetDictionary?.[key]
        const attr=mesh.geometry.morphAttributes.position?.[slot]
        if(!attr||!(p.fromBufferAttribute(attr,j).distanceTo(expected.fromArray(samples[i]))<1e-6))return false
      }
      return true
    })
    assert.ok(valid.length,'Unmatched GLB shape deltas on '+name+' sample '+i)
    return valid
  })
}

function compareAnimation({scene,animations},reference,groups){
  const {base,frames,first,last,fps}=reference
  const clip=animations.find(a=>a.name==='Hajimi')??animations[0]
  assert(clip&&Math.abs(clip.duration-(last-first)/fps)<1e-4,'GLB timeline length differs from Blender')
  const mixer=new AnimationMixer(scene)
  const action=mixer.clipAction(clip).setLoop(LoopOnce,1)
  action.clampWhenFinished=true
  action.play()
  const matches=new Map()
  for(const [name,meshes] of groups)matches.set(name,matchPoints(meshes,base[name],name))
  const p=new Vector3(),expected=new Vector3()
  let count=0,maxWeight=0
  for(const [frame,pose] of Object.entries(frames)){
    mixer.setTime(Math.min(clip.duration,(Number(frame)-first)/fps))
    scene.updateMatrixWorld(true)
    for(const [name,{xyz,weights}] of Object.entries(pose)){
      const points=matches.get(name)
      for(const mesh of groups.get(name)){
        for(const [i,key] of base[name].morphs.entries()){
          const slot=mesh.morphTargetDictionary?.[key]
          const error=Math.abs(mesh.morphTargetInfluences?.[slot]-weights[i])
          assert(error<=weightLimit,'Frame '+frame+' '+name+' morph '+key+' error '+error)
          maxWeight=Math.max(maxWeight,error)
        }
      }
      for(let i=0;i<points.length;i++){
        expected.fromArray(xyz[i])
        for(const sample of points[i]){
          sample.mesh.getVertexPosition(sample.j,p).applyMatrix4(sample.mesh.matrixWorld)
          const error=p.distanceTo(expected)
          assert(Number.isFinite(error),'Invalid GLB pose on '+name+' frame '+frame)
          if(error>sample.max){sample.max=error;sample.frame=frame}
        }
        count++
      }
    }
  }
  let max=0,worst=''
  for(const [name,points] of matches){
    for(const [i,candidates] of points.entries()){
      const best=candidates.reduce((a,b)=>a.max<=b.max?a:b)
      if(best.max>max){
        max=best.max
        worst=name+' sample '+i+' frame '+best.frame
      }
    }
  }
  console.log(count+' samples on '+groups.size+' objects. Max world error '+max.toExponential(5)+
    ' m ('+worst+'), max morph error '+maxWeight.toExponential(5)+'.')
  assert(count&&max<=positionLimit,'GLB position error exceeds '+positionLimit+' m')
}

const temp=await mkdtemp(join(tmpdir(),'hajimi-qa-'))
try{
  const folder=join(temp,'samples')
  sampleBlender(folder)
  if(!legsOnly){
    const reference=JSON.parse(await readFile(join(folder,'reference.json'),'utf8'))
    const loaded=await loadGLB()
    const groups=groupMeshes(loaded.scene,reference.base)
    checkBody(reference.base,groups)
    await checkTextures(folder,reference.base,groups,loaded.images)
    compareAnimation(loaded,reference,groups)
  }
}finally{
  await rm(temp,{recursive:true,force:true})
}
