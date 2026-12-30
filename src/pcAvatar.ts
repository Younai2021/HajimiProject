import type {BodyPose} from './tracking/body'
import * as T from 'three'
import type {FacePose} from './tracking/pose'
import {blenderCharacter,bodyPreview,type BodyDetails} from './blender'
import {pcCharacter} from './siroino'
import {fullOutfit} from './outfit'
import {pcSkin,skinSeams} from './pcSkin'
import {pcBodice} from './pcBodice'
import {pcFootwear} from './pcFootwear'
import {pcSkirt} from './pcSkirt'
import {pcSleeves} from './pcSleeves'
import {clothPaint} from './clothPaint'
import {decode} from './buffers'
import {meshParts} from './parts'
import rootFit from './generated/tailRoot.json'

export function pcAvatar(iris?:T.Texture,ready?:()=>void){
  const {patterns, ...avatar}=blenderCharacter(iris,undefined,true)
  const {model}=avatar
  const preview=bodyPreview(model),pc=pcCharacter(model,skinSeams,avatar.fitTail)
  const root=new T.Group()
  root.name='Siroino PC · 衣装'
  model.add(root)
  const chest=new T.Matrix4(),chestOffset=pc.binding.bones.indexOf('Chest')*12
  root.userData.chest=chest
  for(const [id,mesh] of patterns)mesh.name='PC '+id
  const ctx={...pc.binding,parts:patterns,root}
  const footwear=pcFootwear(ctx)
  const garments=[pcBodice(ctx),pcSkirt(ctx),pcSleeves(ctx),footwear]
  const updateCloth=clothPaint(root)
  const g=pc.mesh.geometry,full=g.index!,clay=pc.mesh.material
  const {skin,faces,shadow,update}=pcSkin(model,ctx,g,avatar.style,ready)
  const indices=new Map<number,T.BufferAttribute>()
  let outfit={...fullOutfit},last=-1
  function display(show:boolean,details:BodyDetails={}){
    if(details.outfit)outfit={...details.outfit}
    preview(show,details)
    root.visible=!show
    pc.mesh.material=show?clay:skin
    if(show){
      model.position.y=0
      g.setIndex(full)
      return
    }
    const key=4*Number(outfit.sleeves)+2*Number(outfit.socks)+Number(outfit.shoes)
    // Keep the full topology untouched. Omit only triangles beneath closed
    // fabric, using one cached draw index per combination of the switches.
    if(!indices.has(key)){
      const list:number[]=[],f=ctx.faces
      for(let j=0;j<f.length;j+=3){
        const a=f[j],b=f[j+1],c=f[j+2]
        if(!garments.some(item=>item.covered?.(a,b,c,outfit)))list.push(faces[j],faces[j+1],faces[j+2])
      }
      indices.set(key,new T.Uint16BufferAttribute(list,1))
    }
    g.setIndex(indices.get(key)!)
    last=-1
    dress()
  }
  let settling=0
  function dress(dt?:number){
    const version=(g.attributes.position as T.BufferAttribute).version
    if(!root.visible)return
    // Keep integrating free edges when the skeleton is cached. A final
    // absolute fit removes all residual drift, even after an abrupt stop.
    if(last!==version)settling=dt===undefined?0:1.35
    else if(dt===0||!settling)return
    else if(dt===undefined||(settling-=dt)<=0){settling=0;dt=undefined}
    const m=ctx.palette,i=chestOffset
    chest.set(m[i],m[i+1],m[i+2],m[i+3],m[i+4],m[i+5],m[i+6],m[i+7],
      m[i+8],m[i+9],m[i+10],m[i+11],0,0,0,1)
    for(const garment of garments)garment.update(outfit,dt)
    updateCloth(skin.uniforms)
    update()
    model.position.y=footwear.lift!()
    last=version
  }
  display(false)
  // The native tail uses the same released buffer for every costume.
  // Fit the fixed rings once, before the spring captures its rest curve.
  const tail=meshParts(model).get('Tail')!
  const tailPoints=tail.geometry.getAttribute('position') as T.BufferAttribute
  const fixed=new Float32Array(decode(rootFit.position))
  if(tailPoints.count!==15298||fixed.length!==(1+64*33)*3)throw Error('Rebuild the tail root for this mesh')
  const coat=tail.geometry.getAttribute('color') as T.BufferAttribute
  const pigment=new Float32Array(decode(rootFit.color))
  if(pigment.length!==fixed.length)throw Error('Tail root paint and rings are out of sync')
  coat.array.set(pigment)
  coat.needsUpdate=true
  tailPoints.array.set(fixed)
  tailPoints.needsUpdate=true
  tail.geometry.computeVertexNormals()
  // Bind the hair probes at rest even when the user first opens a posed
  // mannequin or changes display mode while an action is already playing.
  avatar.updateHair(0,false)
  function track(input:FacePose,time:number,dt:number,live:boolean,body?:BodyPose){
    if(avatar.stars)avatar.stars.visible=false
    pc.restore()
    avatar.tick(time,dt,0,0,0,'微笑',0,live,
      0,0,0,0,0,0,0,false,0,0,undefined,undefined,input)
    pc.stand(0,undefined,{...input,body,breath:live?Math.sin(time*1.68):0})
    dress(live?dt:undefined)
    avatar.updateHair(dt,live,0)
  }
  return {...avatar,pc,root,display,dress,shadow,track}
}
