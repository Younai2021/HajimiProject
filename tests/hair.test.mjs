import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'

const compiled=await build({stdin:{contents:`
  export { Group } from 'three'
  export { hair } from './src/hair'
  export { illustrationHair } from './src/illustrationHair'
`,resolveDir:process.cwd()},bundle:true,format:'esm',platform:'node',write:false})
const {Group,hair,illustrationHair}=await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].contents).toString('base64'))
const flow=new Group()
hair(new Group(),flow)
const {geometry,userData:{ranges}}=flow.getObjectByName('长发与发梢')
const {uv}=geometry.attributes
const dynamic=ranges.filter(([a])=>uv.getY(a)<2)
const byName=new Map(dynamic.map(row=>[row[2],row]))
const rest=geometry.clone()
const delta=illustrationHair(rest,ranges)

function stride(a){
  let step=1
  while(uv.getY(a+step)===0)step++
  return step
}

test('Every loose lock and filament is individually named and moves with a closed seam',()=>{
  assert.equal(new Set(ranges.map(row=>row[2])).size,ranges.length)
  assert.ok(dynamic.length>=50)
  let filaments=0
  for(const [a,b,id] of dynamic){
    assert.match(id,/\.[LR]$/)
    if(id.startsWith('细丝 · ')){
      filaments++
      assert.ok(byName.has(id.slice('细丝 · '.length)),id)
    }
    const step=stride(a)
    for(const attr of [rest.attributes.position,delta]){
      const values=attr.array.subarray(a*3,b*3)
      assert.ok(values.every(Number.isFinite),id)
      assert.ok(values.some(x=>Math.abs(x)>.0001),id)
      for(let k=a;k<b;k+=step){
        for(let j=0;j<3;j++)assert.equal(attr.array[k*3+j],attr.array[(k+step-1)*3+j],id)
      }
    }
  }
  assert.ok(filaments>=8)
})

test('The same guide follows an edited nape even after root coordinates change',()=>{
  const edit=geometry.clone(),p=edit.attributes.position
  const [a,b]=byName.get('肩外粉卷.L')
  for(let i=a;i<a+stride(a);i++)p.setXYZ(i,p.getX(i)+.081,p.getY(i)-.06,p.getZ(i)+.08)
  const next=illustrationHair(edit,ranges)
  for(const axis of ['getX','getY','getZ'])assert.ok(Math.abs(delta[axis](b-1)-next[axis](b-1))<1e-6)
})

test('The wrist strands and inner shoulder locks stay rooted throughout the pointing transition',()=>{
  const pairs=[['腕侧飞丝','肩后中层',.606],['肩胛垂卷','背侧内浪',.28]]
  for(const side of ['.L','.R'])for(const [fork,parent,station] of pairs){
    const [a,b]=byName.get(parent+side),step=stride(a)
    const first=a+Math.round(station*((b-a)/step-1))*step
    const [tip]=byName.get(fork+side)
    for(const t of [0,.25,.5,.75,1])for(const axis of ['getX','getY','getZ']){
      const point=i=>rest.attributes.position[axis](i)+delta[axis](i)*t
      let sum=0
      for(let i=0;i<step-1;i++)sum+=point(first+i)
      assert.ok(Math.abs(sum/(step-1)-point(tip))<1e-6,fork+side+' detached at '+t)
    }
  }
})

test('A broken range or unknown guide fails during authoring',()=>{
  const alter=(key,newId)=>ranges.map(([a,b,id])=>[a,b,id===key?newId:id])
  assert.throws(()=>illustrationHair(geometry,[]),/Missing hair sections/)
  assert.throws(()=>illustrationHair(geometry,alter('肩前卷.R','bad.R')),/Missing hair guide/)
  assert.throws(()=>illustrationHair(geometry,alter('细丝 · 肩后中层.L','细丝 · bad.L')),/Missing hair guide/)
  assert.throws(()=>illustrationHair(geometry,alter('肩前外丝.R','肩前卷.R')),/Invalid hair section/)
  assert.throws(()=>illustrationHair(geometry,ranges.slice(0,-1)),/Incomplete hair sections/)
})
