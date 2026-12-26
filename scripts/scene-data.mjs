import {build} from 'esbuild'
import {createCanvas,Path2D} from '@napi-rs/canvas'
import {writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {createHash} from 'node:crypto'

// Only the initial authoring pass constructs a base mesh. The saved Blender
// file carries its own rest hierarchy, controllers and editable surfaces.
async function source(){
  globalThis.Path2D=Path2D
  globalThis.document={createElement:()=>createCanvas(1,1)}
  const bundle=await build({
    stdin:{contents:"export * from './src/model';export * from './src/parts';export * from './src/legMotion';export {FACE} from './src/face'",resolveDir:process.cwd()},
    platform:'node',bundle:true,write:false,format:'esm'
  })
  return import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'))
}

const armBones=['upper_arm','elbow','forearm','hand','cuff','index.01','middle.01','ring.01','little.01','thumb.01',
  'index.02','middle.02','ring.02','little.02','thumb.02','clavicle']
const legBones=['thigh','shin','foot']
const anchors={Skirt:'hips',Swept:'head',Fringe:'head',Crown:'head',Pins:'head',Clip:'head',Tail:'tail',
  'Ear.L':'ear.L','Ear.R':'ear.R'}

function fingerprint(g){
  return createHash('sha256').update(g.attributes.position.array).update(g.attributes.color.array)
    .update(g.index.array).digest('hex')
}

// Keep the transform tree, including the local frame of each mirrored limb.
// Discard temporary construction guides below an already batched surface.
function hierarchy(model,parts,joints){
  const active=new Set(),nodes=[],ids=new Map(),meshes=new Map()
  const include=o=>{while(o&&!active.has(o)){active.add(o);o=o.parent}}
  for(const [id,o] of parts){include(o);meshes.set(o,id)}
  for(const {object} of joints)include(object)
  for(const name of ['星芒发夹','发髻背饰']){
    const mount=model.getObjectByName(name)
    include(mount)
    for(const child of mount.children)include(child)
  }
  model.traverse(o=>{
    if(!active.has(o))return
    const joint=joints.find(j=>j.object===o)?.id
    ids.set(o,nodes.length)
    nodes.push({name:o.name,parent:ids.get(o.parent)??-1,part:meshes.get(o),joint,
      bone:o.isBone||undefined,hidden:!o.visible||undefined,
      local:[...o.position.toArray(),...o.quaternion.toArray(),...o.scale.toArray()]})
  })
  return nodes
}

function skeleton(model,parts){
  const joints=new Map()
  const add=(id,object,parent=null)=>{
    if(!object)throw new Error('Missing joint '+id)
    joints.set(id,{object,id,parent,rest:object.matrixWorld.clone()})
  }
  add('root',model)
  add('hips',model.getObjectByName('骨盆'),'root')
  add('spine',model.getObjectByName('腰部'),'hips')
  add('head',model.getObjectByName('头部'),'spine')
  add('hair',parts.get('Hair').parent,'head')
  add('tail',model.getObjectByName('尾巴根部'),'hips')
  for(const side of ['L','R']){
    add('ear.'+side,parts.get('Ear.'+side).parent,'head')
    add('drop.'+side,model.getObjectByName('星坠.'+side),'head')
    for(const limb of ['Arm','Leg']){
      const {bones}=parts.get(limb+'.'+side).skeleton
      const names=(limb==='Arm'?armBones:legBones).map(n=>n+'.'+side)
      if(names.length!==bones.length)throw new Error('Unexpected joint count in '+limb)
      // Parents must exist before their children in Blender edit mode.
      const visit=(b,i)=>{
        if(joints.has(names[i]))return
        const parent=bones.indexOf(b.parent)
        if(parent>=0)visit(b.parent,parent)
        add(names[i],b,parent<0?(limb==='Arm'?'spine':'hips'):names[parent])
      }
      bones.forEach(visit)
    }
  }
  return [...joints.values()]
}

const ease=v=>{const u=Math.min(1,Math.max(0,v));return u*u*(3-2*u)}
const pulse=(t,start,end,up,down=up)=>ease((t-start)/up)*ease((end-t)/down)
const markers={1:'Idle · 待机',26:'Wave · 挥手',115:'Look down · 低头',180:'Walk · 行走',271:'Bow · 鞠躬',335:'Look up · 抬头',394:'A-pose · 展臂',451:'Idle · 待机',461:'Reach · 举手',492:'Starlight · 指星',547:'Return · 收势',584:'Rest · 待机'}
const fps=25, frames=600
function pose(frame){
  const time=(frame-1)/fps
  const wave=pulse(frame,26,109,15.5,16.5)
  const down=pulse(frame,115,173,18,15)
  const walk=pulse(frame,180,266,12,12)
  const bow=pulse(frame,271,331,22,26)
  const up=pulse(frame,335,392,17,17)
  const aPose=pulse(frame,394,450,13,13)
  const illustration=pulse(frame,461,582,31,35)
  const blink=Math.max(...[17,102,217,338,469,570].map(f=>Math.max(0,1-Math.abs(frame-f)/3)))
  return [time,1/fps,0,0,blink,'微笑',0,false,wave,bow,(frame-26)/fps,walk,(frame-180)/fps,down,up,false,aPose,illustration]
}

async function paintAtlas(avatar,face,folder){
  // Named, packed tiles for the animation and the expression library.
  const specs=[
    ['Smile','微笑'],['Wave','微笑',1],['Down','微笑',0,1],['Closed','闭眼'],
    ['Happy','开心'],['Oh','轻声哦'],['Wink','眨眼'],['Surprise','惊讶'],
    ['Shy','害羞'],['Blink','微笑',0,0,.53],['Soft','微笑',.45],['Half down','微笑',0,.5],
    ['Up','微笑',0,0,0,1],['Half up','微笑',0,0,0,.5],['Hush','轻声哦',0,1],['Greet','开心',0,0,0,.6]
  ]
  const c=createCanvas(4096,8192),ctx=c.getContext('2d')
  for(const swept of [false,true])for(const [i,[,mood,wave=0,down=0,blink=0,up=0]] of specs.entries()){
    avatar.tick(0,.04,0,0,blink,mood,0,false,wave,0,0,0,0,down,up,swept)
    const rgba=face.material.map.image.getContext('2d').getImageData(0,0,1024,1024)
    ctx.putImageData(rgba,i%4*1024,Math.floor(i/4)*1024+(swept?4096:0))
  }
  await writeFile(join(folder,'expressions.png'),c.toBuffer('image/png'))
  return specs.map(s=>s[0])
}

export async function prepare(folder,animate=true){
  const {character,meshParts,cadence,FACE}=await source()
  const avatar=character(),{model}=avatar
  model.updateMatrixWorld(true)
  const parts=meshParts(model)
  const bones=skeleton(model,parts)
  const manifest={nodes:hierarchy(model,parts,bones),parts:[],bones:bones.map(b=>({name:b.id,parent:b.parent,rest:b.rest.toArray()})),fps,markers,frames}
  const chunks=[]
  let length=0
  function data(a){
    const bytes=Buffer.from(a.buffer,a.byteOffset,a.byteLength)
    chunks.push(bytes)
    const desc={offset:length,count:a.length,type:a instanceof Uint32Array?'u4':a instanceof Uint16Array?'u2':'f4'}
    length+=bytes.length
    return desc
  }
  for(const [id,mesh] of parts){
    const g=mesh.geometry,attrs=g.attributes
    const entry={id,name:mesh.name,rest:mesh.matrixWorld.toArray(),anchor:anchors[id],
      position:data(attrs.position.array),color:data(attrs.color.array),faces:data(g.index.array),
      source:fingerprint(g)}
    if(mesh.userData.grip)entry.grip=mesh.userData.grip
    if(mesh.userData.ranges)entry.sections=mesh.userData.ranges
    if(attrs.uv)entry.uv=data(attrs.uv.array)
    if(attrs.pen)entry.pen=data(attrs.pen.array)
    if(attrs.illustration)entry.illustration=data(attrs.illustration.array)
    if(mesh.isSkinnedMesh){
      entry.bones=mesh.skeleton.bones.map(b=>bones.find(n=>n.object===b).id)
      entry.joints=data(attrs.skinIndex.array)
      entry.weights=data(attrs.skinWeight.array)
    }
    if(g.morphAttributes.position)entry.morphs=g.morphAttributes.position.map(a=>({name:a.name,vertices:data(a.array)}))
    manifest.parts.push(entry)
  }
  const face=model.getObjectByName(FACE)
  if(animate){
    manifest.tiles=await paintAtlas(avatar,face,folder)
    const inv=bones.map(b=>b.rest.clone().invert())
    const shapes=[...parts].filter(([,o])=>o.morphTargetInfluences)
    shapes.push(['Face',face])
    manifest.keys=[]
    for(let frame=1;frame<=frames;frame++){
      const args=pose(frame)
      avatar.tick(...args)
      model.updateMatrixWorld(true)
      const [,,,,blink,,,,wave,bow,,walk,walkTime,down,up,,,illustration]=args
      const tile=bow>.7||blink>.8?3:bow>.53||blink>.3?9:wave>.68?1:wave>.12?10:down>.68?2:down>.17?11:up>.68?12:up>.17?13:0
      const key={frame,tile,blink:face.userData.blink,down,up,matrices:bones.map((b,i)=>b.object.matrixWorld.clone().multiply(inv[i]).toArray()),
        morphs:Object.fromEntries(shapes.map(([id,m])=>[id,m.morphTargetInfluences.slice()]))}
      key.morphs.Hair=[walk*Math.sin(cadence*walkTime-1.8),walk*(.74+.26*Math.cos(2*cadence*walkTime)),down,up,illustration]
      // Store actual samples in model coordinates for independent Blender rig checks.
      if([1,58,148,197,220,252,299,365,421,465,472,478,483,491,512,562,575,599].includes(frame)){
        key.check={}
        for(const [id,o] of parts){
          if(id==='Hair')continue
          const last=o.geometry.attributes.position.count-1,coords=[]
          for(let i=0;i<41;i++){
            const vertex=Math.round(last*i/40)
            const p=o.getVertexPosition(vertex,o.position.clone()).applyMatrix4(o.matrixWorld)
            coords.push([vertex,...p.toArray()])
          }
          key.check[id]=coords
        }
      }
      manifest.keys.push(key)
    }
  }else{
    await writeFile(join(folder,'smile.png'),face.material.map.image.toBuffer('image/png'))
  }
  await writeFile(join(folder,'geometry.bin'),Buffer.concat(chunks))
  await writeFile(join(folder,'scene.json'),JSON.stringify(manifest))
  console.log('Prepared '+parts.size+' surfaces and '+bones.length+' joints.')
}
