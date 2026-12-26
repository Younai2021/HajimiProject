import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {build} from 'esbuild'
import {createCanvas,Path2D} from '@napi-rs/canvas'
import {Quaternion,Vector3} from 'three'

const scene=JSON.parse(await readFile(process.env.HAJIMI_HD_SCENE||'src/generated/hajimi.json','utf8'))
const bundle=await build({
  stdin:{contents:['blender','parts','vrmaClip','vrmaRig','hdRig'].map(id=>"export * from './src/"+id+"'").join(';'),resolveDir:process.cwd()},
  bundle:true,platform:'node',format:'esm',write:false,
  plugins:[{name:'external-scene',setup(ctx){
    ctx.onLoad({filter:/generated\/hajimi\.json$/},()=>({contents:'{}',loader:'json'}))
  }}]
})
const {blenderCharacter,bodyPreview,meshParts,decodeVrma,vrmaRig,spineFit}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'))
globalThis.document={createElement:()=>createCanvas(1,1)}
globalThis.Path2D=Path2D

const {model,tick}=blenderCharacter(undefined,scene)
const parts=meshParts(model),body=parts.get('Body')
const apply=vrmaRig(model),preview=bodyPreview(model)
const refs=[]
model.traverse(obj=>{
  if(obj.isBone||obj.name.startsWith('星坠.')){
    const rot=obj.quaternion.clone(),pos=obj.position.clone()
    refs.push(()=>{obj.quaternion.copy(rot);obj.position.copy(pos)})
  }
})
function frame({pose,hipsDelta},bare=true,w=1){
  for(const restore of refs)restore()
  preview(bare)
  tick(0,1/60,0,0,0,'微笑',0,false)
  apply(pose,hipsDelta,w)
  model.updateMatrixWorld(true)
}
async function clip(id){
  const b=await readFile('assets/Shapeweld/'+id+'.vrma')
  return decodeVrma(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength))
}
const bones=scene.meshes.find(mesh=>mesh.id==='Body').bones
const get=id=>body.skeleton.bones[bones.indexOf(id)]
const hasHD=bones.includes('toes.L')
const hd=hasHD?test:test.skip
const rest=new Quaternion()

test('Chest fitting preserves head orientation and distinguishes counter-rotating segments',()=>{
  const fit=spineFit()
  const spine=new Quaternion().setFromAxisAngle(new Vector3(1,0,0),.32)
  const upperChest=spine.clone().invert()
  const trunk=spine.clone().multiply(upperChest)
  const residual=fit({spine,upperChest},trunk,1)
  assert.ok(trunk.angleTo(rest)>.025&&trunk.angleTo(rest)<.07)
  assert.ok(trunk.multiply(residual).angleTo(rest)<1e-6)
  fit({},trunk,1)
  assert.ok(trunk.angleTo(rest)<1e-6)
})

hd('All twelve new leaf joints deform skin and independently follow the clip',async()=>{
  const indices=body.geometry.getAttribute('skinIndex'),weights=body.geometry.getAttribute('skinWeight')
  const used=new Set()
  for(let i=0;i<indices.count;i++)for(let j=0;j<4;j++)if(weights.getComponent(i,j)>.25)
    used.add(bones[indices.getComponent(i,j)])
  const dance=await clip('Dance_Hip_Hop')
  const sample=dance.sample(dance.duration*.6)
  const copy=Object.fromEntries(Object.entries(sample.pose).map(([k,q])=>[k,q.clone()]))
  frame(sample)
  for(const suffix of ['L','R']){
    const side=suffix==='L'?'left':'right'
    assert.equal(get('toes.'+suffix).parent,get('foot.'+suffix))
    assert.ok(used.has('toes.'+suffix))
    for(const digit of ['Thumb','Index','Middle','Ring','Little']){
      const joint=digit.toLowerCase()+'.03.'+suffix
      const intermediate=get(digit.toLowerCase()+'.02.'+suffix)
      assert.equal(get(joint).parent,intermediate)
      assert.ok(used.has(joint),joint)
      // Supply two different VRM rotations only to this distal hinge.
      // Splay limits are independent of phalanx curl. A rigid digit, or
      // folding the input into the intermediate bone, must fail.
      const rotate=angle=>{
        const axis=digit==='Thumb'?new Vector3(0,1,0):new Vector3(0,0,1)
        const pose={...sample.pose,[side+digit+'Distal']:new Quaternion().setFromAxisAngle(axis,angle)}
        frame({pose,hipsDelta:sample.hipsDelta})
        return [intermediate.quaternion.clone(),get(joint).quaternion.clone()]
      }
      const [mid0,end0]=rotate(0),[mid1,end1]=rotate(-.38)
      assert.ok(mid0.angleTo(mid1)<1e-6,joint+' leaked into middle hinge')
      assert.ok(end0.angleTo(end1)>.16,joint+' distal hinge frozen')
    }
  }
  for(const [k,q] of Object.entries(copy))assert.ok(sample.pose[k].equals(q),k)
  frame(sample,true,0)
  for(const name of bones.filter(n=>/\.03\.|^toes\./.test(n)))assert.ok(get(name).quaternion.angleTo(rest)<1e-6,name)
})

hd('Toe flexion follows each foot, with a planted bare sole and rigid platform boots',async t=>{
  const walk=await clip('Standard_Walk')
  const p=body.geometry.attributes.position,v=new Vector3(),samples=[]
  const footIds=[]
  for(let i=0;i<p.count;i++)if(p.getY(i)<-9.54)footIds.push(i)
  const max=[0,0]
  for(let j=0;j<32;j++){
    const sample=walk.sample(j*walk.duration/32)
    frame(sample)
    let bottom=Infinity
    for(const i of footIds)bottom=Math.min(bottom,body.getVertexPosition(i,v).applyMatrix4(body.matrixWorld).y)
    samples.push(Math.abs(bottom+10.60))
    const left=get('toes.L').quaternion,right=get('toes.R').quaternion
    const raw=sample.pose.rightToes
    assert.ok(left.angleTo(sample.pose.leftToes)<1e-6)
    assert.ok(right.angleTo(new Quaternion(raw.x,-raw.y,-raw.z,raw.w))<1e-6)
    max[0]=Math.max(max[0],left.angleTo(rest));max[1]=Math.max(max[1],right.angleTo(rest))
    frame(sample,false)
    assert.ok(left.angleTo(rest)<1e-6&&right.angleTo(rest)<1e-6)
  }
  t.diagnostic('Maximum toe rotations in degrees '+max.map(n=>(n*180/Math.PI).toFixed(1)).join(', ')+', maximum ground gap '+Math.max(...samples).toFixed(6))
  assert.ok(max.every(n=>n>.6))
  assert.ok(Math.max(...samples)<.001)
})

hd('Joint keys match the Blender local X swing-twist curves',()=>{
  const sync=bodyPreview(model)
  const key=name=>body.morphTargetInfluences[body.morphTargetDictionary[name]]
  const x=new Vector3(1,0,0),z=new Vector3(0,0,1)
  const set=(joint,angle)=>get(joint).quaternion.setFromAxisAngle(z,.8)
    .multiply(new Quaternion().setFromAxisAngle(x,angle*Math.PI/180))
  for(const side of ['L','R']){
    for(const [k,h,expected] of [[0,0,0],[57.5,-57.5,.5],[110,-100,1]]){
      set('thigh.'+side,h)
      set('shin.'+side,k)
      sync(true)
      assert.ok(Math.abs(key('KneeFlex.'+side)-expected)<1e-6)
      assert.ok(Math.abs(key('HipFlex.'+side)-expected)<1e-6)
    }
  }
})

hd('Knee and hip correctives engage on sitting and release on return to idle',async()=>{
  const sit=await clip('Sit_Down')
  const values=()=>['KneeFlex.L','KneeFlex.R','HipFlex.L','HipFlex.R'].map(k=>body.morphTargetInfluences[body.morphTargetDictionary[k]])
  for(const natural of [false,true]){
    const sample=sit.sample(sit.duration*.72)
    frame(sample,natural)
    const seated=values()
    assert.ok(seated.every(x=>x>.3&&x<=1),seated.join(','))
    frame(sample,natural,0)
    assert.deepEqual(values(),[0,0,0,0])
  }
})

hd('Recorded gestures keep the fingertip pads apart while allowing a closed hand',async t=>{
  const {skinIndex,skinWeight,position}=body.geometry.attributes
  // Estimate each pad centre from the bound skin, independent of vertex order.
  // This detects the crossing caused by applying parallel source rotations to
  // the existing fan. Separate BVH checks cover the webbing and wrist folds.
  const pads=bones.map((name,index)=>{
    if(!name.includes('.03.'))return
    const centre=new Vector3(),p=new Vector3()
    let count=0
    for(let i=0;i<position.count;i++)for(let k=0;k<4;k++){
      if(skinIndex.getComponent(i,k)!==index||skinWeight.getComponent(i,k)<.95)continue
      centre.add(p.fromBufferAttribute(position,i))
      count++
    }
    assert.ok(count>10,name)
    centre.divideScalar(count).applyMatrix4(body.skeleton.boneInverses[index])
    return {name,centre,p,bone:get(name)}
  }).filter(Boolean)
  const hands=['L','R'].map(side=>pads.filter(pad=>pad.name.endsWith('.'+side)))
  const catalog=JSON.parse(await readFile('assets/Shapeweld/catalog.json','utf8'))
  let gap=Infinity,curl=0
  const rot=new Quaternion()
  for(const {id} of catalog){
    const data=await clip(id)
    for(let j=0;j<24;j++){
      frame(data.sample(data.duration*j/24))
      for(const hand of hands){
        for(const {bone,p,centre} of hand){
          p.copy(centre).applyMatrix4(bone.matrixWorld)
          rot.copy(bone.parent.parent.quaternion).multiply(bone.parent.quaternion).multiply(bone.quaternion)
          curl=Math.max(curl,rot.angleTo(rest))
        }
        for(let a=0;a<hand.length;a++)for(let b=a+1;b<hand.length;b++){
          const d=hand[a].p.distanceTo(hand[b].p)
          assert.ok(d>.08,id+' '+hand[a].name+' crossed '+hand[b].name)
          gap=Math.min(gap,d)
        }
      }
    }
  }
  assert.ok(curl>2,'the recording lost deep finger flexion')
  t.diagnostic('Smallest pad spacing '+gap.toFixed(4)+' model units. Largest combined finger curl '+(curl*180/Math.PI).toFixed(1)+' degrees.')
})
