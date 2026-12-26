import * as T from 'three'
import { colors, decode } from './buffers'
import { makeFace } from './face'
import { hairSpring } from './hairSpring'
import { paint } from './hairPaint'
import { hdSkin,studioClay } from './hdSkin'
import { portrait } from './portrait'
import { meshParts,bodyCorrectives } from './parts'
import { playback } from './motion'
import catalog from './generated/hajimi.json'

type Node={
  name:string,parent:number,local:number[],part?:string,
  joint?:string,bone?:boolean,hidden?:boolean
}
type Surface={
  id:string,position:string,triangles:string,color:string,
  uv?:string,pen?:string,shapes?:Partial<Record<string,string>>,
  skinIndex?:string,skinWeight?:string,bones?:string[],grip?:unknown
}
type SceneData={
  schema:number,blender:string,nodes:Node[],meshes:Surface[],
  portrait:Parameters<typeof portrait>[1],
  accessories:{joint:string,position:string,index:string,color:string}[]
}

function offsets(layer:Surface,name:string,size:number){
  const encoded=layer.shapes?.[name]
  if(!encoded)throw new Error('Missing Blender key '+layer.id+' / '+name)
  const a=new Int16Array(decode(encoded))
  if(a.length!==size)throw new Error('Wrong shape key size in '+layer.id)
  return a
}

// The hair shader consumes lock coordinates. Adjust its rest surface only
// during a change of pose, independently of the moving highlights and tips.
function hairKeys(layer:Surface,geo:T.BufferGeometry){
  const p=geo.getAttribute('position') as T.BufferAttribute
  const rest=p.array.slice(),n=rest.length
  const low=offsets(layer,'Down',n),high=offsets(layer,'Up',n),star=offsets(layer,'指星',n)
  let lastDown=0,lastUp=0,lastPose=0
  p.setUsage(T.DynamicDrawUsage)
  return (down:number,up:number,pose:number)=>{
    if(lastDown===down&&lastUp===up&&lastPose===pose)return
    lastDown=down;lastUp=up;lastPose=pose
    for(let i=0;i<n;i++)p.array[i]=rest[i]+(low[i]*down+high[i]*up+star[i]*pose)/8192
    p.needsUpdate=true
  }
}

const clothing=new Set(['Bodice','Skirt','Lining','Arm.L','Arm.R','Leg.L','Leg.R'])

function restMesh(layer:Surface,base:T.MeshBasicMaterial){
  const geo=new T.BufferGeometry()
  const pos=new Float32Array(decode(layer.position))
  const index=new Uint32Array(decode(layer.triangles))
  for(let i=1;i<index.length;i++)index[i]+=index[i-1]
  geo.setAttribute('position',new T.BufferAttribute(pos,3))
  geo.setIndex(new T.BufferAttribute(index,1))
  geo.setAttribute('color',colors(layer.color,pos.length/3))
  if(layer.uv)geo.setAttribute('uv',new T.BufferAttribute(new Float32Array(decode(layer.uv)),2))
  if(layer.id==='Fringe'){
    geo.setAttribute('pen',new T.BufferAttribute(new Float32Array(decode(layer.pen!)),4))
  }else if(layer.shapes&&layer.id!=='Hair'){
    geo.morphTargetsRelative=true
    geo.morphAttributes.position=Object.keys(layer.shapes).map(name=>{
      const delta=offsets(layer,name,pos.length)
      const attr=new T.BufferAttribute(Float32Array.from(delta,x=>x/8192),3)
      attr.name=name
      return attr
    })
  }
  const hair=layer.id==='Hair',hd=layer.id==='Body'&&layer.bones?.includes('toes.L')
  const material=hd?hdSkin(geo):hair||layer.id==='Fringe'?paint(hair):base
  let mesh:T.Mesh
  if(layer.bones){
    geo.setAttribute('skinIndex',new T.BufferAttribute(new Uint8Array(decode(layer.skinIndex!)),4))
    geo.setAttribute('skinWeight',new T.BufferAttribute(new Float32Array(decode(layer.skinWeight!)),4))
    mesh=new T.SkinnedMesh(geo,material)
    mesh.frustumCulled=false
    if(layer.grip)mesh.userData.grip=layer.grip
  }else mesh=new T.Mesh(geo,material)
  mesh.userData.blender=layer.id
  if(hair)mesh.frustumCulled=false
  return mesh
}

// The offline page instantiates only saved Blender surfaces. The authoring
// tools, reference lofts and procedural mesh builders are absent at runtime.
export function blenderCharacter(iris?:T.Texture,asset:SceneData=catalog){
  if(asset.schema!==3)throw new Error('Unsupported Blender scene format')
  const material=new T.MeshBasicMaterial({side:T.DoubleSide,vertexColors:true})
  const layers=new Map(asset.meshes.map(p=>[p.id,p]))
  const objects:T.Object3D[]=[],joints=new Map<string,T.Object3D>()
  const skins=new Map<T.SkinnedMesh,string[]>()
  let correct:ReturnType<typeof hairKeys>|undefined
  for(const node of asset.nodes){
    let obj:T.Object3D
    if(node.part){
      const layer=layers.get(node.part)
      if(!layer)throw new Error('Missing Blender surface '+node.part)
      const mesh=restMesh(layer,clothing.has(layer.id)?material.clone():material)
      if(mesh instanceof T.SkinnedMesh)skins.set(mesh,layer.bones!)
      if(layer.id==='Hair')correct=hairKeys(layer,mesh.geometry)
      obj=mesh
      layers.delete(node.part)
    }else obj=node.bone?new T.Bone():new T.Group()
    obj.name=node.name
    obj.position.fromArray(node.local)
    obj.quaternion.fromArray(node.local,3)
    obj.scale.fromArray(node.local,7)
    obj.visible=!node.hidden
    if(node.joint)joints.set(node.joint,obj)
    if(node.parent>=0)objects[node.parent].add(obj)
    objects.push(obj)
  }
  const model=objects[0] as T.Group
  if(layers.size||!correct)throw new Error('Incomplete Blender hierarchy')
  model.updateMatrixWorld(true)
  for(const [skin,names] of skins){
    const bones=names.map(name=>{
      const bone=joints.get(name)
      if(!(bone instanceof T.Bone))throw new Error('Missing joint '+name)
      return bone
    })
    skin.bind(new T.Skeleton(bones))
  }
  const face=makeFace(model.getObjectByName('面部与发冠')!)
  portrait(model,asset.portrait,iris)
  for(const drop of asset.accessories){
    const joint=joints.get(drop.joint)
    if(!joint)throw new Error('Missing accessory joint '+drop.joint)
    const geo=new T.BufferGeometry()
    const pos=new T.BufferAttribute(new Float32Array(decode(drop.position)),3)
    geo.setAttribute('position',pos)
    geo.setAttribute('color',colors(drop.color,pos.count))
    geo.setIndex(new T.BufferAttribute(new Uint32Array(decode(drop.index)),1))
    const pendant=new T.Mesh(geo,material)
    pendant.name='极光星坠'
    joint.add(pendant)
  }
  model.userData.blenderVersion=asset.blender
  return {...playback(model,face,correct),updateHair:hairSpring(model)}
}


// The exporter splits UV and paint corners. Average the normals on those
// seams in the released shape so the preview doesn't draw false cut lines.
function naturalNormals(g:T.BufferGeometry,key:number){
  const base=g.getAttribute('position') as T.BufferAttribute
  const natural=base.clone(),delta=g.morphAttributes.position[key]
  const welded=new Map<string,number>()
  const duplicates:[number,number][]=[]
  for(let i=0;i<base.count;i++){
    natural.setXYZ(i,base.getX(i)+delta.getX(i),base.getY(i)+delta.getY(i),base.getZ(i)+delta.getZ(i))
    const id=base.getX(i)+','+base.getY(i)+','+base.getZ(i)
    const first=welded.get(id)
    if(first===undefined)welded.set(id,i)
    else duplicates.push([i,first])
  }
  const sample=new T.BufferGeometry()
  sample.setAttribute('position',natural)
  sample.setIndex(g.index)
  sample.computeVertexNormals()
  const n=sample.getAttribute('normal') as T.BufferAttribute
  for(const [i,j] of duplicates)n.setXYZ(j,n.getX(i)+n.getX(j),n.getY(i)+n.getY(j),n.getZ(i)+n.getZ(j))
  sample.normalizeNormals()
  for(const [i,j] of duplicates)n.copyAt(i,n,j)
  g.setAttribute('normal',n)
}

// A neutral studio material shows the true surface without the shadows
// painted under the collar, boots and lace. The same skinned mesh and
// animation keep running when the user switches the wardrobe on or off.
export function bodyPreview(model:T.Group){
  const fabric:T.Material[]=[]
  const body=model.getObjectByName('素体') as T.SkinnedMesh
  const original=body.material
  const key=body.morphTargetDictionary!['自然体']
  const sync=bodyCorrectives(meshParts(model))
  model.traverse(obj=>{
    if(clothing.has(obj.userData.blender))fabric.push((obj as T.Mesh).material as T.Material)
  })
  let ready=!!body.geometry.morphAttributes.normal
  const clay=ready?studioClay():new T.MeshMatcapMaterial({color:0xe0dff3,side:T.DoubleSide})
  return (show:boolean)=>{
    if(show&&!ready){
      naturalNormals(body.geometry,key)
      ready=true
    }
    body.morphTargetInfluences![key]=Number(show)
    sync()
    body.material=show?clay:original
    // Arm and leg nodes also parent bones, so hide the materials only.
    for(const material of fabric)material.visible=!show
  }
}
