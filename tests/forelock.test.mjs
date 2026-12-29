import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {inflateSync} from 'node:zlib'
import {BufferAttribute} from 'three'
import {build} from 'esbuild'

const {outputFiles}=await build({entryPoints:['src/forelock.ts'],bundle:true,write:false,format:'esm'})
const {forelock}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'))

test('Forelock keeps its root fixed, holds a spike and returns to the original curl',()=>{
  const crown=JSON.parse(readFileSync('src/generated/hajimi.json','utf8')).meshes.find(m=>m.id==='Crown')
  const rest=new Float32Array(Uint8Array.from(inflateSync(Buffer.from(crown.position,'base64'))).buffer)
  const pos=new BufferAttribute(rest.slice(),3),tuft=forelock(pos)
  const root=rest.findIndex((x,i)=>i%3===0&&Math.hypot(x,rest[i+1]-1.053125,rest[i+2]-.45)<.00003)/3
  const tip=root+2293
  function run(mode){
    tuft.play(mode)
    const xs=[]
    for(let i=0;i<180;i++){tuft.update(1/60);xs.push(pos.getX(tip))}
    assert.deepEqual(pos.array.subarray(0,(root+40)*3),rest.subarray(0,(root+40)*3))
    assert.deepEqual(pos.array.subarray((tip+1)*3),rest.subarray((tip+1)*3))
    return Math.max(...xs)-Math.min(...xs)
  }
  const natural=run('natural')
  run('still')
  const flutter=run('flutter')
  assert.ok(natural>flutter&&flutter>.01)
  run('spike')
  assert.ok(pos.getY(tip)>1.72)
  assert.equal(tuft.moving,false)
  assert.equal(run('spike'),0)
  run('still')
  assert.ok(pos.array.every((x,i)=>Math.abs(x-rest[i])<1e-6))
})
