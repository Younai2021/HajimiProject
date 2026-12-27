import * as T from 'three'
import {blenderCharacter,bodyPreview,type BodyDetails} from './blender'
import {pcCharacter} from './siroino'
import {fullOutfit} from './outfit'
import {pcSkin,skinSeams} from './pcSkin'
import {pcBodice} from './pcBodice'
import {pcFootwear} from './pcFootwear'
import {pcSkirt} from './pcSkirt'
import {pcSleeves} from './pcSleeves'

export function pcAvatar(iris?:T.Texture,ready?:()=>void){
  const {patterns, ...avatar}=blenderCharacter(iris,undefined,true)
  const {model}=avatar
  const preview=bodyPreview(model),pc=pcCharacter(model,skinSeams)
  const root=new T.Group()
  root.name='Siroino PC · 衣装'
  model.add(root)
  const chest=new T.Matrix4(),chestOffset=pc.binding.bones.indexOf('Chest')*12
  root.userData.chest=chest
  for(const [id,mesh] of patterns)mesh.name='PC '+id
  const ctx={...pc.binding,parts:patterns,root}
  const footwear=pcFootwear(ctx)
  const garments=[pcBodice(ctx),pcSkirt(ctx),pcSleeves(ctx),footwear]
  const g=pc.mesh.geometry,full=g.index!,clay=pc.mesh.material
  const {skin,faces,shadow,update}=pcSkin(model,ctx,g,ready)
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
  function dress(){
    const version=(g.attributes.position as T.BufferAttribute).version
    if(!root.visible||last===version)return
    const m=ctx.palette,i=chestOffset
    chest.set(m[i],m[i+1],m[i+2],m[i+3],m[i+4],m[i+5],m[i+6],m[i+7],
      m[i+8],m[i+9],m[i+10],m[i+11],0,0,0,1)
    for(const garment of garments)garment.update(outfit)
    update()
    model.position.y=footwear.lift!()
    last=version
  }
  display(false)
  // Bind the hair probes at rest even when the user first opens a posed
  // mannequin or changes display mode while an action is already playing.
  avatar.updateHair(0,false)
  return {...avatar,pc,root,display,dress,shadow}
}
