import * as T from 'three'
import { colors, decode } from './buffers'
import { makeFace } from './face'
import { refHair } from './refHair'
import { hairSpring } from './hairSpring'
import {renderStyle,type RenderStyle} from './renderStyle'
import { paint } from './hairPaint'
import { hdSkin,studioClay } from './hdSkin'
import { portrait } from './portrait'
import { meshParts,bodyCorrectives } from './parts'
import { wardrobe,type Outfit } from './outfit'
import { playback } from './motion'
import catalog from './generated/hajimi.json'

type Node={
  name:string,parent:number,local:number[],part?:string,
  joint?:string,bone?:boolean,hidden?:boolean
}
type Surface={
  id:string,position:string,triangles:string,color:string,
  uv?:string,pen?:string,coverage?:string,shapes?:Partial<Record<string,string>>,
  skinIndex?:string,skinWeight?:string,bones?:string[],grip?:unknown
  released?:{vertices:string,weights:string,bones:number[]}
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
function hairKeys(layer:Surface,geo:T.BufferGeometry,refit?:ReturnType<typeof refHair>){
  const p=geo.getAttribute('position') as T.BufferAttribute
  const rest=p.array.slice(),n=rest.length
  const key=(name:string)=>refit?refit(name,layer.shapes![name]!):offsets(layer,name,n)
  const low=key('Down'),high=key('Up'),star=key('指星')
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

function restMesh(layer:Surface,base:T.MeshBasicMaterial,style:RenderStyle){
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
    if(layer.coverage)geo.setAttribute('coverage',new T.BufferAttribute(new Uint8Array(decode(layer.coverage)),1,true))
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
  const material=hd?hdSkin(geo):hair||layer.id==='Fringe'?paint(hair,geo.hasAttribute('coverage'),style):base
  let mesh:T.Mesh
  if(layer.bones){
    geo.setAttribute('skinIndex',new T.BufferAttribute(new Uint8Array(decode(layer.skinIndex!)),4))
    geo.setAttribute('skinWeight',new T.BufferAttribute(new Float32Array(decode(layer.skinWeight!)),4))
    mesh=new T.SkinnedMesh(geo,material)
    mesh.frustumCulled=false
    if(layer.grip)mesh.userData.grip=layer.grip
    if(layer.released)mesh.userData.released=layer.released
  }else mesh=new T.Mesh(geo,material)
  mesh.userData.blender=layer.id
  if(hair)mesh.frustumCulled=false
  return mesh
}

// The offline page instantiates only saved Blender surfaces. The authoring
// tools, reference lofts and procedural mesh builders are absent at runtime.
export function blenderCharacter(iris?:T.Texture,asset:SceneData=catalog,native=false){
  if(asset.schema!==3)throw new Error('Unsupported Blender scene format')
  const material=new T.MeshBasicMaterial({side:T.DoubleSide,vertexColors:true})
  const style=renderStyle()
  const layers=new Map(asset.meshes.map(p=>[p.id,p]))
  const patterns=new Map<string,T.Mesh>()
  if(native){
    // Import only fabric, seam paint and indices. No legacy body, shape
    // corrections or armature bindings are instantiated in the PC viewer.
    layers.delete('Body')
    for(const id of clothing){
      // Only the lining and leg trims still use donor patterns. The
      // transferred pieces provide their own geometry and colour buffers.
      if(id==='Lining'||id.startsWith('Leg.')){
        const {position,triangles,color,uv}=layers.get(id)!
        patterns.set(id,restMesh({id,position,triangles,color,uv},material.clone(),style))
      }else{
        const piece=new T.Mesh(new T.BufferGeometry(),material.clone())
        piece.userData.blender=id
        patterns.set(id,piece)
      }
      layers.delete(id)
    }
  }
  const objects:T.Object3D[]=[],joints=new Map<string,T.Object3D>()
  const skins=new Map<T.SkinnedMesh,string[]>()
  let correct:ReturnType<typeof hairKeys>|undefined
  for(const node of asset.nodes){
    if(native&&(node.part==='Body'||(node.part&&clothing.has(node.part))||
        (node.parent>=0&&!objects[node.parent])||['双臂','双腿','衣装','上衣'].includes(node.name))){
      objects.length++
      continue
    }
    let obj:T.Object3D
    if(node.part){
      const layer=layers.get(node.part)
      if(!layer)throw new Error('Missing Blender surface '+node.part)
      const surface=native&&layer.id==='Tail'?{...layer,shapes:undefined}:layer
      const mesh=restMesh(surface,clothing.has(layer.id)?material.clone():material,style)
      if(mesh instanceof T.SkinnedMesh)skins.set(mesh,layer.bones!)
      const refit=native&&(layer.id==='Hair'||layer.id==='Crown')?refHair(layer.id,mesh.geometry):undefined
      if(layer.id==='Hair')correct=hairKeys(layer,mesh.geometry,refit)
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
  portrait(model,asset.portrait,style,iris)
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
  const animation=playback(model,face,correct)
  let spring=native?undefined:hairSpring(model)
  return {...animation,style,patterns,updateHair(dt:number,live:boolean,pose=0,gain=1){
    spring??=hairSpring(model)
    spring(dt,live,pose,gain)
  }}
}


// The exporter splits UV and paint corners. Average the normals on those
// seams in the released shape so the preview doesn't draw false cut lines.
function naturalNormals(g:T.BufferGeometry,key?:number){
  const base=g.getAttribute('position') as T.BufferAttribute
  const delta=key===undefined?undefined:g.morphAttributes.position[key]
  const natural=delta?base.clone():base
  const welded=new Map<string,number>()
  const duplicates:[number,number][]=[]
  for(let i=0;i<base.count;i++){
    if(delta)natural.setXYZ(i,base.getX(i)+delta.getX(i),base.getY(i)+delta.getY(i),base.getZ(i)+delta.getZ(i))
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

// The scalp lies under a fitted cap, and the ear lobes are drawn out to
// meet the studs. Release those two regions when the accessories come off.
// Keep every point on the eye sockets, mouth and front of the face fixed.
function releasedSurface(source:T.BufferGeometry,id:string){
  const geometry=new T.BufferGeometry()
  geometry.setIndex(source.index)
  if(id==='Tail')geometry.setAttribute('color',source.getAttribute('color'))
  geometry.morphAttributes=source.morphAttributes
  geometry.morphTargetsRelative=source.morphTargetsRelative
  const p=source.getAttribute('position').clone()
  geometry.setAttribute('position',p)
  const {smoothstep}=T.MathUtils
  for(let i=0;i<p.count;i++){
    const x=p.getX(i),y=p.getY(i),z=p.getZ(i)
    if(id==='Face'){
      // A rounded rear hemisphere tapers into the nape above the neck.
      const w=smoothstep(-z,-.069,.318)*smoothstep(y,-.68,-.27)
      if(!w)continue
      const ry=y<.185?.702-.115*smoothstep(y,-.564,-.202):.88
      const radius=Math.hypot(x/.823,(y-.185)/ry,(z-.01)/.858)
      const scale=1+w*(1/radius-1)
      p.setXYZ(i,x*scale,.185+(y-.185)*scale,.01+(z-.01)*scale)
    }else if(id==='Tail'){
      // Close the former skirt clearance without moving the animated tip.
      p.setZ(i,z+.408*(1-smoothstep(-y,3.74,4.61)))
    }else{
      const lobe=smoothstep(-y,.076,.378)
      const tuck=.079+.128*lobe-.038*smoothstep(-z,.257,.438)
      p.setXYZ(i,x-Math.sign(x)*tuck,.911*y+.027+(x>0?.031:-.017)*lobe,.89*z+.045)
    }
  }
  naturalNormals(geometry)
  return geometry
}

// Only the waist and thigh skinning differs on the independent mannequin.
// Keep the original buffer attributes intact for toggling at a paused frame.
function releasedBinding(body:T.SkinnedMesh){
  const patch=body.userData.released as Surface['released']
  if(!patch)return ()=>{}
  const g=body.geometry
  const {skinIndex,skinWeight}=g.attributes
  const index=skinIndex.clone(),weight=skinWeight.clone()
  const ids=new Uint32Array(decode(patch.vertices)),values=new Float32Array(decode(patch.weights))
  if(patch.bones.length!==4||values.length!==4*ids.length)throw Error('Invalid mannequin binding')
  ids.forEach((id,i)=>{
    for(let j=0;j<4;j++){
      index.setComponent(id,j,patch.bones[j])
      weight.setComponent(id,j,values[i*4+j])
    }
  })
  return (show:boolean)=>{
    g.setAttribute('skinIndex',show?index:skinIndex)
    g.setAttribute('skinWeight',show?weight:skinWeight)
  }
}

export type BodyDetails={ears?:boolean,tail?:boolean,outfit?:Outfit}
type Preview=(show:boolean,details?:BodyDetails)=>void
const previews=new WeakMap<T.Group,Preview>()

// Keep the same bones, corrective shapes and face controls running. The
// portrait and eyelids share a painted fringe shadow, so switch both to
// the body material, even when the current frame is paused.
export function bodyPreview(model:T.Group){
  const existing=previews.get(model)
  if(existing)return existing
  const fabric:T.Material[]=[]
  const parts=meshParts(model)
  const body=parts.get('Body') as T.SkinnedMesh|undefined
  const bind=body?releasedBinding(body):undefined
  const dress=body?wardrobe(parts):undefined
  const key=body?.morphTargetDictionary?.['自然体']
  const sync=bodyCorrectives(parts)
  const skin=new Map<T.Mesh,T.Mesh['material']>()
  const fitted=new Map<T.Mesh,{original:T.BufferGeometry,released?:T.BufferGeometry}>()
  // playback controls Fringe.visible and Swept.parent.visible independently.
  // Mask the opposite nodes so changing styles in preview cannot expose hair.
  const hidden:T.Object3D[]=['Crown','Hair','Swept','Clip','Pins'].map(id=>parts.get(id)!)
  hidden.push(parts.get('Fringe')!.parent!)
  model.traverse(obj=>{
    if(clothing.has(obj.userData.blender))fabric.push((obj as T.Mesh).material as T.Material)
    if(obj.name==='极光星坠'||obj.name==='下颌描边')hidden.push(obj)
    if(obj instanceof T.Mesh&&/^(Body|Face|Tail|Lids\.[LR]|Auricle\.[LR]|Ear\.[LR])$/.test(obj.userData.blender)){
      skin.set(obj,obj.material)
      if(/^(Face|Tail|Auricle\.[LR])$/.test(obj.userData.blender))fitted.set(obj,{original:obj.geometry})
    }
  })
  const ears=['Ear.L','Ear.R'].map(id=>parts.get(id)!)
  const tail=parts.get('Tail')!
  let ready=!body||!!body.geometry.morphAttributes.normal
  const clay=ready?studioClay():new T.MeshMatcapMaterial({color:0xe0dff3,side:T.DoubleSide})
  if(clay instanceof T.ShaderMaterial)clay.defaultAttributeValues.recess=[0]
  const preview:Preview=(show,details={})=>{
    if(body&&show&&!ready){
      naturalNormals(body.geometry,key)
      ready=true
    }
    bind?.(show)
    // Hide material only: the sleeve and shoe nodes also parent the bones.
    for(const material of fabric)material.visible=!show
    dress?.(show,details.outfit)
    if(body&&key!==undefined)body.morphTargetInfluences![key]=Number(show)
    sync()
    for(const [mesh,material] of skin)mesh.material=show?clay:material
    for(const mesh of hidden)mesh.visible=!show
    for(const ear of ears){
      ear.visible=!show||!!details.ears
      if(show&&ear.visible&&!ear.geometry.hasAttribute('normal'))ear.geometry.computeVertexNormals()
    }
    tail.visible=!show||!!details.tail
    for(const [mesh,state] of fitted){
      const nativeTail=!body&&mesh.userData.blender==='Tail'
      mesh.geometry=(show||nativeTail)&&mesh.visible
        ?(state.released??=releasedSurface(state.original,mesh.userData.blender))
        :state.original
    }
  }
  previews.set(model,preview)
  return preview
}
