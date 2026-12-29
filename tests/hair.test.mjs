import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { inflateSync } from 'node:zlib'
import { BufferAttribute, BufferGeometry } from 'three'
import { build } from 'esbuild'

const compiled=await build({stdin:{contents:`
  export { Group } from 'three'
  export { hair } from './src/hair'
  export { curlGuides } from './src/hairLocks'
  export { illustrationHair } from './src/illustrationHair'
`,resolveDir:process.cwd()},bundle:true,format:'esm',platform:'node',write:false})
const {Group,hair,illustrationHair,curlGuides}=await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].contents).toString('base64'))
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

const scene=JSON.parse(await readFile('src/generated/hajimi.json','utf8'))
const saved=[...scene.meshes,...scene.portrait]
function unpack(id,key,Type=Float32Array){
  const bytes=inflateSync(Buffer.from(saved.find(m=>m.id===id)[key],'base64'))
  return new Type(bytes.buffer,bytes.byteOffset,bytes.length/4)
}

test('Saved rear curls have independent guides along their lengths and fixed roots',()=>{
  const mesh=new BufferGeometry()
  const p=new BufferAttribute(unpack('Hair','position'),3)
  mesh.setAttribute('position',p)
  mesh.setAttribute('uv',new BufferAttribute(unpack('Hair','uv'),2))
  const faces=unpack('Hair','triangles',Uint32Array)
  for(let i=1;i<faces.length;i++)faces[i]+=faces[i-1]
  mesh.setIndex(new BufferAttribute(faces,1))
  const {locks,weights,along}=curlGuides(mesh)
  assert.ok(locks.length>=30 && locks.some(g=>g.points.length===14))
  const seen=new Set()
  for(const {points,ids} of locks){
    const last=points.length-1
    assert.ok(last>=3&&last<=13)
    assert.ok(points.every(p=>Number.isFinite(p.lengthSq())))
    let furthestKnot=0
    for(const i of ids){
      assert.ok(!seen.has(i))
      seen.add(i)
      assert.ok(p.getY(i)<-1.12&&weights[i]>0&&weights[i]<=1)
      assert.ok(along[i]>=0&&along[i]<=last)
      furthestKnot=Math.max(furthestKnot,along[i])
    }
    assert.equal(furthestKnot,last)
  }
  assert.ok(seen.size>40000)
})

test('Saved profile keeps both rear layers round and a solid arch above the crossed centre tips',()=>{
  for(const id of ['Hair','Crown']){
    const p=unpack(id,'position')
    let extent=0
    for(let i=0;i<p.length;i+=3){
      const x=p[i],y=p[i+1],z=p[i+2]
      if(Math.abs(x)<.42&&y>.72&&z<-.48)extent=Math.max(extent,Math.hypot(x,y-.17,z))
    }
    assert.ok(extent>1.06&&extent<1.14,id+' upper rear radius '+extent)
  }
  // Cut the actual triangles along the viewing ray. The recovered shell
  // has no duplicated front/back UV strips. Check the real returns.
  const fringe=unpack('Fringe','position'),face=unpack('Face','position')
  const triangles=unpack('Fringe','triangles',Uint32Array)
  for(let i=1;i<triangles.length;i++)triangles[i]+=triangles[i-1]
  function section(x,y){
    const hits=[]
    for(let i=0;i<triangles.length;i+=3){
      const a=3*triangles[i],b=3*triangles[i+1],c=3*triangles[i+2]
      const dx=fringe[b]-fringe[a],dy=fringe[b+1]-fringe[a+1]
      const ex=fringe[c]-fringe[a],ey=fringe[c+1]-fringe[a+1]
      const det=dx*ey-dy*ex
      if(Math.abs(det)<1e-12)continue
      const u=((x-fringe[a])*ey-(y-fringe[a+1])*ex)/det
      const v=((y-fringe[a+1])*dx-(x-fringe[a])*dy)/det
      if(u>=0&&v>=0&&u+v<=1)hits.push((1-u-v)*fringe[a+2]+u*fringe[b+2]+v*fringe[c+2])
    }
    return hits.sort((a,b)=>b-a)
  }
  for(const sign of [-1,1]){
    let low=0,tip=0
    for(let i=0;i<fringe.length;i+=3){
      const x=sign*fringe[i],y=fringe[i+1]
      if(x>0&&x<.16&&fringe[i+2]>.5&&y<low){low=y;tip=x}
    }
    assert.ok(low>-.163&&low<-.143,'central tips at the bridge of the nose')
    assert.ok(Math.abs(tip-(sign<0?.09:.129))<.012,'asymmetric centre sweep')
    for(const [x,y,min,max] of [[.055,.05,.055,.105],[.055,.12,.08,.13],[.62,-.24,.045,.085],[.74,-.32,.18,.26]]){
      const [front,back]=section(sign*x,y)
      assert.ok(front-back>min&&front-back<max,'solid section at '+[sign*x,y,front,back])
      if(x<.1){
        let skin=-Infinity
        for(let i=0;i<face.length;i+=3)
          if(Math.abs(face[i]-sign*x)<.013&&Math.abs(face[i+1]-y)<.012)skin=Math.max(skin,face[i+2])
        assert.ok(back-skin>.012&&back-skin<.085,'forehead clearance at '+y)
      }
    }
  }
})
