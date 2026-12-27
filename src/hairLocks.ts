import {BufferGeometry,MathUtils,Vector3 as V} from 'three'

const {clamp,smoothstep}=MathUtils

// The export keeps a separate indexed surface for each painted ribbon.
// Derive the bones once, from those surfaces, so reordering vertices in
// Blender does not change which curl they belong to.
function ribbons(geometry:BufferGeometry){
  const count=geometry.attributes.position.count
  const parent=Uint32Array.from({length:count},(_,i)=>i)
  const root=(i:number)=>{
    while(parent[i]!==i)i=parent[i]=parent[parent[i]]
    return i
  }
  const triangles=geometry.index!.array
  for(let i=0;i<triangles.length;i+=3){
    const a=root(triangles[i])
    parent[root(triangles[i+1])]=a
    parent[root(triangles[i+2])]=a
  }
  const groups=new Map<number,number[]>()
  for(let i=0;i<count;i++){
    const key=root(i)
    let ids=groups.get(key)
    if(!ids)groups.set(key,ids=[])
    ids.push(i)
  }
  return [...groups.values()].sort((a,b)=>b.length-a.length)
}

type Lock={points:V[],ids:number[],length:number,arcAt:Map<number,number>}

// The vertical UV follows the brush stroke, including the upturned end
// where a height-based weight would run backwards. Average each ring and
// sample it at an approximately constant spacing along its arc.
export function curlGuides(geometry:BufferGeometry){
  const {position:p,uv}=geometry.attributes
  const locks:Lock[]=[]
  const weights=new Float32Array(p.count),along=weights.slice()
  for(const ids of ribbons(geometry)){
    let low=0,front=-Infinity
    for(const i of ids){
      low=Math.min(low,p.getY(i))
      front=Math.max(front,p.getZ(i))
    }
    // Keep the scalp, lining at the nape and short shoulder curls on
    // the shared field. They have tight clearances next to the face.
    if(low> -2.5||front>-.2)continue
    const rings=new Map<number,{centre:V,count:number}>()
    for(const i of ids){
      const t=uv.getY(i)
      let ring=rings.get(t)
      if(!ring)rings.set(t,ring={centre:new V(),count:0})
      ring.centre.x+=p.getX(i)
      ring.centre.y+=p.getY(i)
      ring.centre.z+=p.getZ(i)
      ring.count++
    }
    const keys=[...rings.keys()].sort((a,b)=>a-b)
    const centres=keys.map(t=>{
      const r=rings.get(t)!
      return r.centre.divideScalar(r.count)
    })
    const last=keys.length-1,arc=[0]
    for(let k=1;k<=last;k++)arc.push(arc[k-1]+centres[k-1].distanceTo(centres[k]))
    const length=arc[last]
    if(length<.6)continue
    // Fine highlight strips share both endpoints with the parent ribbon.
    // Bind them to the same knots so the paint cannot peel off in a turn.
    let lock=locks.find(({points})=>points[0].distanceTo(centres[0])<.075&&
      points[points.length-1].distanceTo(centres[last])<.075)
    if(!lock){
      const segments=clamp(Math.ceil(length/.52),3,13)
      const points=[centres[0]]
      for(let j=1,k=1;j<segments;j++){
        const d=length*j/segments
        while(arc[k]<d)k++
        points.push(new V().lerpVectors(centres[k-1],centres[k],(d-arc[k-1])/(arc[k]-arc[k-1])))
      }
      points.push(centres[last])
      const arcAt=new Map(keys.map((t,i)=>[t,arc[i]/length]))
      locks.push(lock={points,length,ids:[],arcAt})
    }
    const ends=lock.points.length-1
    for(const i of ids){
      const t=uv.getY(i)
      // Raised ink strips share ring coordinates but have a different arc.
      // Use the parent distances even where the ink takes a longer path.
      const u=lock.arcAt.get(t)??t
      along[i]=u*ends
      // At the base of a branch inherit the underlying mass of hair.
      // Progressively let the loose tip respond on its own.
      weights[i]=.94*smoothstep(-p.getY(i),1.12,2.87)*smoothstep(u,.04,.88)
      if(weights[i]>0)lock.ids.push(i)
    }
  }
  return {locks,weights,along}
}
