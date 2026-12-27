import * as T from 'three'
import {ConvexHull} from 'three/examples/jsm/math/ConvexHull.js'

export type Outfit={sleeves:boolean,socks:boolean,shoes:boolean}
export const fullOutfit:Readonly<Outfit>={sleeves:true,socks:true,shoes:true}
const worn=new WeakMap<T.Mesh,Readonly<Outfit>>()
export const outfitFor=(body:T.Mesh)=>worn.get(body)??fullOutfit

// The leg batch in legs.ts is ordered knit (including both pins and the
// chain), platform shoe, rear bow, then an independent thigh band on R.
// Find boundaries in the index stream, not by clipping at ankle height.
// The folds, shoe tongue and bow overlap there, even in the bind pose.
function legLayers(mesh:T.Mesh){
  const g=mesh.geometry,p=g.attributes.position,index=g.index!
  const material=mesh.material as T.Material
  const first=(start:number,match:(y:number,z:number)=>boolean)=>{
    for(let i=start;i<index.count;i+=3){
      const j=index.getX(i)
      if(match(p.getY(j),p.getZ(j)))return i
    }
    return index.count
  }
  const shoe=first(0,y=>y< -10)
  const bow=first(shoe,(y,z)=>y> -9.52&&z<-.33)
  const band=first(shoe,y=>y> -7)
  if(!shoe||bow<=shoe||bow>=band)throw Error('Unknown footwear layout on '+mesh.name)
  const knit=new Uint32Array(shoe+index.count-band)
  knit.set(index.array.subarray(0,shoe))
  knit.set(index.array.subarray(band),shoe)
  const knitOnly=new T.BufferAttribute(knit,1)
  const bandOnly=new T.BufferAttribute(index.array.slice(band),1)

  // With no knitted cuff the bow has to sit lower on the leather heel.
  // Keep its attachment rigid instead of following the moving sock fold.
  const fitted=new T.BufferGeometry()
  for(const [name,a] of Object.entries(g.attributes))fitted.setAttribute(name,a)
  const pos=p.clone(),key=mesh.morphTargetDictionary!['指星']
  const delta=g.morphAttributes.position[key].clone()
  fitted.setAttribute('position',pos)
  fitted.morphTargetsRelative=true
  fitted.morphAttributes.position=g.morphAttributes.position.slice()
  fitted.morphAttributes.position[key]=delta
  // Take up the room left by the folded cuff only above the instep.
  for(const i of new Set(index.array.subarray(shoe,bow))){
    const w=T.MathUtils.smoothstep(p.getY(i),-9.96,-9.57)
    pos.setX(i,p.getX(i)*(1-.19*w))
    pos.setZ(i,p.getZ(i)-.15*w*(p.getZ(i)+.065))
  }
  const joints=g.attributes.skinIndex.clone(),weights=g.attributes.skinWeight.clone()
  for(const i of new Set(index.array.subarray(bow,band))){
    pos.setXYZ(i,p.getX(i)-.176,p.getY(i)-.34,p.getZ(i)+.214)
    joints.setXYZW(i,2,0,0,0)
    weights.setXYZW(i,1,0,0,0)
    delta.setXYZ(i,0,0,0)
  }
  fitted.setAttribute('skinIndex',joints)
  fitted.setAttribute('skinWeight',weights)
  fitted.setIndex(new T.BufferAttribute(index.array.slice(shoe),1))
  return ({socks,shoes}:Outfit,preview:boolean)=>{
    mesh.geometry=shoes&&!socks?fitted:g
    g.setIndex(shoes?index:socks?knitOnly:bandOnly)
    material.visible=!preview&&mesh.geometry.index!.count>0
  }
}

// Span the spaces between the toes with the outer envelope of the released
// forefoot. Reuse the exact surface vertices and their individual toe weights,
// so the knit bends with the ball and has the same contact patch as bare skin.
function toeCover(index:T.BufferAttribute,p:T.BufferAttribute){
  const extra:number[]=[]
  for(const s of [-1,1]){
    const ids=new Map<T.Vector3,number>()
    for(let i=0;i<p.count;i++)if(p.getY(i)<-10.25&&p.getZ(i)>.55&&s*p.getX(i)>0)
      ids.set(new T.Vector3().fromBufferAttribute(p,i),i)
    const hull=new ConvexHull().setFromPoints([...ids.keys()])
    for(const face of hull.faces){
      if(face.normal.z<-.95)continue // open at the instep
      for(let k=0;k<3;k++)extra.push(ids.get(face.getEdge(k).head().point)!)
    }
  }
  const triangles=new Uint32Array(index.count+extra.length)
  triangles.set(index.array);triangles.set(extra,index.count)
  return new T.BufferAttribute(triangles,1)
}

// Split the saved natural-body displacement locally. Never release the
// waistband or change the binding of the skirt while changing footwear.
function skinLayers(body:T.Mesh){
  const g=body.geometry,key=body.morphTargetDictionary!['自然体']
  const position=g.attributes.position as T.BufferAttribute,normal=g.attributes.normal as T.BufferAttribute
  const color=g.attributes.color as T.BufferAttribute,index=g.index!
  const shape=g.morphAttributes.position[key],shading=g.morphAttributes.normal[key]
  const {smoothstep}=T.MathUtils
  const base={position,normal,color,index}
  const cache=new Map<number,typeof base>([[3,base]])
  function layer(socks:boolean,shoes:boolean){
    const p=position.clone(),n=normal.clone(),rgb=color.clone()
    const cream=new T.Color('#fff7f2'),lilac=new T.Color('#c6b6de'),thread=new T.Color()
    const v=new T.Vector3()
    for(let i=0;i<p.count;i++){
      const d=-position.getY(i)
      if(d<7.2)continue
      // Keep the insole fit when only the sock comes off. The released
      // ankle is lower, so borrow just the transverse calf profile here.
      const blend=shoes?smoothstep(d,7.2,7.65)*(1-smoothstep(d,8.7,9.51)):
        socks?smoothstep(d,8.44,9.5):smoothstep(d,7.2,7.65)
      p.setXYZ(i,position.getX(i)+blend*shape.getX(i),
        position.getY(i)+(shoes?0:blend*shape.getY(i)),position.getZ(i)+blend*shape.getZ(i))
      v.fromBufferAttribute(shading,i).multiplyScalar(blend)
      v.set(v.x+normal.getX(i),v.y+normal.getY(i),v.z+normal.getZ(i)).normalize()
      n.setXYZ(i,v.x,v.y,v.z)
      if(socks&&d>8.87){
        const z=p.getZ(i)
        const heel=smoothstep(-z,.12,.30)*smoothstep(-p.getY(i),10.18,10.49)
        const seam=.25*Math.exp(-(((z-.75)*68)**2))
        thread.copy(cream).lerp(lilac,.12+.45*heel+.38*smoothstep(z,.72,.8)+seam)
        rgb.setXYZ(i,thread.r,thread.g,thread.b)
      }
    }
    return {position:p,normal:n,color:rgb,index:socks?toeCover(index,p):index}
  }
  return ({socks,shoes}:Outfit)=>{
    const id=2*Number(socks)+Number(shoes)
    if(!cache.has(id))cache.set(id,layer(socks,shoes))
    const skin=cache.get(id)!
    g.setAttribute('position',skin.position)
    g.setAttribute('normal',skin.normal)
    g.setAttribute('color',skin.color)
    g.setIndex(skin.index)
  }
}

export function wardrobe(parts:Map<string,T.Mesh>){
  const body=parts.get('Body')!
  const sleeves=['Arm.L','Arm.R'].map(id=>parts.get(id)!.material as T.Material)
  let dress:ReturnType<typeof legLayers>[]|undefined
  let selected=fullOutfit
  return (preview:boolean,choice?:Outfit)=>{
    if(choice)selected={...choice}
    const outfit=preview?fullOutfit:selected
    worn.set(body,outfit)
    if(!outfit.socks||!outfit.shoes)dress??=[
      legLayers(parts.get('Leg.L')!),legLayers(parts.get('Leg.R')!),skinLayers(body)
    ]
    dress?.forEach(set=>set(outfit,preview))
    for(const sleeve of sleeves)sleeve.visible=!preview&&outfit.sleeves
  }
}
