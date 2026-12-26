import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'

const compiled=await build({stdin:{contents:"export {Group,Vector3} from 'three';export {catEar} from './src/headDetails'",resolveDir:process.cwd()},bundle:true,format:'esm',platform:'node',write:false})
const {Group,Vector3,catEar}=await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].contents).toString('base64'))
function makeEar(side){
  const joint=catEar(new Group(),side)
  joint.updateWorldMatrix(true,true)
  const points=[],colors=[],faces=[]
  joint.traverse(m=>{
    if(!m.isMesh)return
    const {position,color}=m.geometry.attributes,base=points.length
    assert.equal(position.count,color.count)
    assert.ok(position.array.every(Number.isFinite))
    assert.ok(color.array.every(Number.isFinite))
    for(let i=0;i<position.count;i++){
      points.push(new Vector3().fromBufferAttribute(position,i).applyMatrix4(m.matrixWorld))
      colors.push(new Vector3().fromBufferAttribute(color,i))
    }
    for(const i of m.geometry.index.array)faces.push(base+i)
  })
  return {joint,points,colors,faces}
}
const left=makeEar(1),right=makeEar(-1)

test('Both ear shells and each fur wisp are closed, consistently wound and outward facing',()=>{
  for(const {points,faces} of [left,right]){
    const n=points.length,edges=new Set(),parent=points.map((_,i)=>i)
    function root(i){
      while(i!==parent[i])i=parent[i]
      return i
    }
    const normal=new Vector3(),edge=new Vector3(),volume=new Map()
    assert.ok(n>0)
    for(let i=0;i<faces.length;i+=3){
      const [a,b,c]=faces.slice(i,i+3)
      normal.subVectors(points[b],points[a]).cross(edge.subVectors(points[c],points[a]))
      assert.ok(normal.length()>1e-9,'degenerate triangle '+i/3)
      for(const [u,v] of [[a,b],[b,c],[c,a]]){
        assert.ok(!edges.has(n*u+v),'repeated oriented edge')
        edges.add(n*u+v)
        parent[root(u)]=root(v)
      }
    }
    for(const key of edges)assert.ok(edges.has((key%n)*n+Math.floor(key/n)),'open seam')
    for(let i=0;i<faces.length;i+=3){
      const [a,b,c]=faces.slice(i,i+3),id=root(a)
      volume.set(id,(volume.get(id)??0)+points[a].dot(normal.crossVectors(points[b],points[c]))/6)
    }
    assert.equal(new Set(parent.map(root)).size,volume.size,'isolated vertex')
    for(const v of volume.values())assert.ok(v>1e-10,'empty or inverted solid')
  }
})

test('Mirrored ear hinges preserve a single pointed apex and the same lining colours',()=>{
  const snapshot=({points,colors},side)=>points.map(({x,y,z},i)=>
    [x*side,y,z,...colors[i].toArray()].map(v=>Math.round(v*1e5)).join(',')).sort()
  assert.deepEqual(snapshot(left,1),snapshot(right,-1))
  for(const [ear,s] of [[left,1],[right,-1]]){
    const high=Math.max(...ear.points.map(p=>p.y))
    const tips=ear.points.filter(p=>p.y>high-1e-5)
    assert.equal(tips.length,1)
    assert.ok(high>1.35&&high<1.52)
    assert.ok((tips[0].x-ear.joint.position.x)*s>.27)
  }
})
