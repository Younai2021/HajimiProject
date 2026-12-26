import * as T from 'three'
import { group } from './geometry'
import { hair } from './hair'
import { makeFace } from './face'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

import {torso} from './torso'
import {armRig} from './armRig'
import {legRig} from './legRig'
import {skirt} from './skirt'
import {tail} from './tail'
import {playback} from './motion'
import {illustrationHair} from './illustrationHair'

// Combine static pieces by joint, keeping independent transforms for the ears and locks.
function batch(node:T.Object3D) {
  node.updateWorldMatrix(true,true)
  const inv=node.matrixWorld.clone().invert()
  const parts:T.BufferGeometry[]=[]
  const old:T.Mesh[]=[]
  node.traverse(child=>{
    // Keep the dynamic face texture and the fringe's custom per-lock coordinates.
    if(!(child instanceof T.Mesh)||!child.material.isMeshBasicMaterial||child.material.map||!child.geometry.index)return
    const g=child.geometry.clone().applyMatrix4(new T.Matrix4().multiplyMatrices(inv,child.matrixWorld))
    for(const key in g.attributes)if(key!=='position'&&key!=='color')g.deleteAttribute(key)
    if(!g.hasAttribute('color')){
      const data=new Float32Array(g.getAttribute('position').count*3)
      for(let i=0;i<data.length;i+=3)child.material.color.toArray(data,i)
      g.setAttribute('color',new T.BufferAttribute(data,3))
    }
    parts.push(g)
    old.push(child)
  })
  if(!parts.length)return
  const merged=mergeGeometries(parts)
  old.forEach(m=>{m.removeFromParent();m.geometry.dispose()})
  const o=new T.Mesh(merged,new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide}))
  o.name=node.name
  node.add(o)
}
// The upper rings follow the ribcage and the lower ones stay inside
// the animated waistband. Blend all adjoining layers in the same space.
function bindTorso(chest:T.Group,spine:T.Bone,hips:T.Bone,head:T.Bone){
  const shell=chest.children.find((object):object is T.Mesh=>object instanceof T.Mesh)!
  const geometry=shell.geometry,p=geometry.getAttribute('position')
  const indices=new Uint16Array(p.count*4),weights=new Float32Array(p.count*4)
  for(let i=0;i<p.count;i++){
    const amount=T.MathUtils.smoothstep(-p.getY(i),2.414,3.252)
    const neck=.8*(1-T.MathUtils.smoothstep(-p.getY(i),.435,.772))
    indices[i*4+1]=1
    indices[i*4+2]=2
    weights[i*4]=1-amount-neck
    weights[i*4+1]=amount
    weights[i*4+2]=neck
  }
  geometry.setAttribute('skinIndex',new T.BufferAttribute(indices,4))
  geometry.setAttribute('skinWeight',new T.BufferAttribute(weights,4))
  const cloth=new T.SkinnedMesh(geometry,shell.material)
  cloth.name=shell.name
  shell.removeFromParent()
  chest.add(cloth)
  chest.updateWorldMatrix(true,true)
  cloth.bind(new T.Skeleton([spine,hips,head]))
}

// Transfer the free lengths to the trailing joint only below the pins.
function bindLocks(head:T.Bone,flow:T.Bone){
  const locks=flow.getObjectByName('长发与发梢') as T.Mesh
  const g=locks.geometry
  const reach=illustrationHair(g,locks.userData.ranges)
  g.setAttribute('illustration',reach)
  const p=g.getAttribute('position')
  const joints=new Uint16Array(4*p.count),weights=new Float32Array(4*p.count)
  for(let i=0;i<p.count;i++){
    const fall=T.MathUtils.smoothstep(-p.getY(i),.48,1.49)
    // Bring the cheek locks under the fingers before the hand reaches the face.
    // Preserve the longer falloff through the pinned back layers.
    const front=T.MathUtils.smoothstep(p.getZ(i),.05,.34)
    const guide=T.MathUtils.smoothstep(-p.getY(i),.48,1.49-.41*front)
    reach.setXYZ(i,guide*reach.getX(i),guide*reach.getY(i),guide*reach.getZ(i))
    joints[4*i+1]=1
    weights[4*i]=1-fall
    weights[4*i+1]=fall
  }
  g.setAttribute('skinIndex',new T.BufferAttribute(joints,4))
  g.setAttribute('skinWeight',new T.BufferAttribute(weights,4))
  const hair=new T.SkinnedMesh(g,locks.material)
  hair.name=locks.name
  hair.userData=locks.userData
  locks.removeFromParent()
  flow.add(hair)
  flow.updateWorldMatrix(true,true)
  hair.bind(new T.Skeleton([head,flow]))
}

// Base construction runs only when creating a new Blender master.
export function character(){
  const model=new T.Group()
  model.name='Hajimi'
  const pelvis=new T.Bone(),waist=new T.Bone()
  pelvis.name='骨盆'
  waist.name='腰部'
  waist.position.y=-3.12
  model.add(pelvis)
  const body=group(pelvis,'衣装')
  pelvis.add(waist)
  const upper=group(waist,'上半身',0,3.12,0)
  const chest=group(upper,'上衣')
  torso(chest)
  armRig(group(upper,'双臂'),batch)
  legRig(group(pelvis,'双腿'),batch)
  skirt(body,batch)
  tail(pelvis,batch)
  const head=new T.Bone(),flow=new T.Bone()
  head.name='头部'
  head.position.y=-.65
  upper.add(head)
  const skull=group(head,'面部与发冠',0,.65,0)
  flow.name='长发'
  flow.position.y=.65
  head.add(flow)
  const face=makeFace(skull)
  const {ears,brushed}=hair(skull,flow)
  const clip=new T.Group()
  clip.name='发夹座'
  clip.add(skull.getObjectByName('星芒发夹')!)
  batch(clip)
  const pins=new T.Group()
  pins.name='后星座'
  pins.add(flow.getObjectByName('发髻背饰')!)
  batch(pins)
  brushed.name='挽起刘海'
  batch(brushed)
  brushed.visible=false
  for (const ear of ears) head.attach(ear)
  ;[chest,skull,...ears].forEach(batch)
  bindTorso(chest,waist,pelvis,head)
  skull.add(brushed,clip,pins)
  // The hinges sit under the two studs. Their filigree and cut stones are
  // authored in Blender, and these transforms drive both the rig and WebGL.
  for(const s of [-1,1])group(skull,s>0?'星坠.L':'星坠.R',s*1.005,-.47,-.231)
  bindLocks(head,flow)
  return playback(model,face)
}
