import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {inflateSync} from 'node:zlib'
import {BufferAttribute,BufferGeometry} from 'three'
import {build} from 'esbuild'

const entry="export {refHair} from './src/refHair'; export {forelock} from './src/forelock'"
const {outputFiles}=await build({stdin:{contents:entry,resolveDir:process.cwd()},bundle:true,write:false,format:'esm'})
const {refHair,forelock}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'))
const read=name=>JSON.parse(readFileSync('src/generated/'+name+'.json','utf8'))
const scene=read('hajimi'),asset=read('refHair')
const unpack=s=>Uint8Array.from(inflateSync(Buffer.from(s,'base64'))).buffer

function apply(id){
  const layer=scene.meshes.find(m=>m.id===id),g=new BufferGeometry()
  const p=new Float32Array(unpack(layer.position))
  g.setAttribute('position',new BufferAttribute(p,3))
  g.setAttribute('color',new BufferAttribute(new Float32Array(p.length),3))
  if(id==='Hair'){
    g.setAttribute('uv',new BufferAttribute(new Float32Array(unpack(layer.uv)),2))
    g.setAttribute('skinIndex',new BufferAttribute(new Uint8Array(unpack(layer.skinIndex)),4))
    g.setAttribute('skinWeight',new BufferAttribute(new Float32Array(unpack(layer.skinWeight)),4))
  }
  const faces=new Uint32Array(unpack(layer.triangles))
  for(let i=1;i<faces.length;i++)faces[i]+=faces[i-1]
  g.setIndex(new BufferAttribute(faces,1))
  const fix=refHair(id,g)
  const {position}=g.attributes
  const cut=asset[id].cuts.reduce((sum,[a,b])=>sum+b-a,0)
  const kept=p.length/3-cut
  let start=kept
  for(const piece of asset[id].pieces){
    const fbx=new Float32Array(unpack(piece.position))
    assert.deepEqual(position.array.subarray(start*3,start*3+fbx.length),fbx)
    start+=fbx.length/3
  }
  assert.equal(start,position.count)
  assert.ok(g.index.array.every(i=>i<position.count))
  return {layer,fix,g,kept}
}

test('FBX forelock remains touchable, straightens, and restores without moving the new buns',()=>{
  const {g}=apply('Crown'),p=g.attributes.position
  const tuft=forelock(p),rest=p.array.slice()
  const height=()=>p.array.reduce((max,x,i)=>i%3===1&&tuft.contains((i-1)/3)?Math.max(max,x):max,-Infinity)
  const heightAtRest=height()
  assert.ok(heightAtRest>1.5)
  tuft.play('spike')
  for(let i=0;i<90;i++)tuft.update(1/60)
  assert.ok(height()>heightAtRest+.24)
  assert.ok(p.array.every((x,i)=>tuft.contains(Math.floor(i/3))||x===rest[i]))
  tuft.play('still')
  for(let i=0;i<90;i++)tuft.update(1/60)
  assert.deepEqual(p.array,rest)
})

test('FBX chest curls keep the pitch and pointing correctives, both bones and finite brush coordinates',()=>{
  const {layer,fix,g,kept}=apply('Hair')
  const {position,skinWeight,uv}=g.attributes
  assert.ok(uv.array.every(Number.isFinite))
  for(let i=kept;i<position.count;i++){
    const w=skinWeight.getX(i)+skinWeight.getY(i)
    assert.ok(Math.abs(w-1)<1e-6)
  }
  for(const key of ['Up','Down','指星']){
    const values=fix(key,layer.shapes[key])
    assert.equal(values.length,position.array.length)
    assert.ok(values.subarray(3*kept).some(x=>x!==0))
  }
})
