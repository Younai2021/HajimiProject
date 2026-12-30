import {touchRay} from './touchRay'
import {Raycaster,Mesh,Vector2,Vector3,type Camera,type Group} from 'three'
import {meshParts} from './parts'
import {FACE} from './face'
import type {Region} from './companion'
import type {GarmentContext} from './pcGarment'
import {skinSeams} from './pcSkin'

// Pick only on pointer release. The closest visible surface wins, so a
// tail behind a leg and an ear hidden by a raised sleeve cannot be tapped.
export function characterTouch(model:Group,forelock:(index:number)=>boolean,rig?:Pick<GarmentContext,'base'|'palette'|'bones'>){
  const parts=meshParts(model),face=model.getObjectByName(FACE)!
  const ray=new Raycaster(),point=new Vector2(),local=new Vector3()
  const meshes:Mesh[]=[]
  const intersect=touchRay()
  return (camera:Camera,x:number,y:number,wholeCharacter=false):{region:Region|'其他部位',side:number}|undefined=>{
    model.updateWorldMatrix(true,true)
    meshes.length=0
    model.traverseVisible(o=>{
      if(!(o instanceof Mesh)||o.name.includes('描边')||o.name==='前发轮廓'||o===parts.get('Stars'))return
      meshes.push(o)
    })
    ray.setFromCamera(point.set(x,y),camera)
    const hit=intersect(ray,meshes)
    if(!hit)return
    const o=hit.object
    const {x:px,y:py}=face.worldToLocal(local.copy(hit.point))
    const side=px>0?1:-1
    if(o===parts.get('Tail'))return {region:'碰尾巴',side:-1}
    if(o===parts.get('Ear.L')||o===parts.get('Ear.R'))
      return {region:'摸耳朵',side:o===parts.get('Ear.L')?1:-1}
    if(o===parts.get('Crown')&&hit.face&&forelock(hit.face.a))return {region:'碰呆毛',side}
    // Coordinates follow the head through turns. Include the low fringe over
    // the forehead, the eyelids and mouth pieces which sit above the skin.
    const ax=Math.abs(px)
    if(o===parts.get('Clip')||o===parts.get('Pins')||o.name==='极光星坠')
      return {region:wholeCharacter?'点发夹':'摸头',side}
    if(o===parts.get('Hair')&&(wholeCharacter||py>-.48))return {region:py>-.48?'摸头':'拨长发',side}
    const portrait=o===face||/^(Eyeball|Lashes|Iris|Lids|Brows|Spark|Teeth|Tongue|鬓发|刘海下)/.test(o.name)
    if(wholeCharacter){
      if(portrait&&py<-.57&&ax<.36)return {region:'挠下巴',side}
      if(portrait&&ax<.152&&py<-.21&&py>=-.57)return {region:'点鼻尖',side}
      if((portrait||o===parts.get('Fringe')||o===parts.get('Swept'))&&ax<.53&&py>=.04&&py<.46)
        return {region:'敲额头',side}
    }
    if(portrait&&py<-.17&&py>-.67&&ax>.09)return {region:'戳脸颊',side}
    if(o===parts.get('Crown')||o===parts.get('Fringe')||o===parts.get('Swept')||portrait)
      return {region:'摸头',side}
    if(!wholeCharacter)return
    // Use the bind surface on the moving skin, so a raised hand covering a
    // face and crossed feet are identified by their own side.
    const pos=model.worldToLocal(local.copy(hit.point))
    const garment:string=o.userData.garment??''
    const sign=o.name.endsWith('.L')?1:o.name.endsWith('.R')?-1:Math.sign(pos.x)||1
    if(o.name==='SiroinoSotai_PC'&&hit.face&&rig){
      const n=rig.base.length/3,i=hit.face.a
      const v=3*(i<n?i:skinSeams[i-n])
      const x=rig.base[v],y=rig.base[v+1],side=x<0?-1:1
      if(Math.abs(x)>3.5)return {region:'碰手掌',side}
      if(y< -9.65)return {region:'碰鞋子',side}
      if(y> -1.96&&Math.abs(x)>.35)return {region:'拍肩膀',side}
    }
    if(/^(星辉厚底鞋|针织袜套|袜足)/.test(o.name))return {region:'碰鞋子',side:sign}
    if(garment.startsWith('Arm.')||garment==='Bodice'){
      // The shoulder seam travels with the upper arm, even during a reach.
      if(rig){
        const k=rig.bones.indexOf('UpperArm_'+(sign>0?'L':'R'))*12
        const m=rig.palette
        const d=(j:number)=>m[j]*sign*.734-m[j+1]*1.461-m[j+2]*.013+m[j+3]
        if(Math.hypot(pos.x-d(k),pos.y-d(k+4),pos.z-d(k+8))<.52)
          return {region:'拍肩膀',side:sign}
      }
      if(garment.startsWith('Arm.'))return {region:'拉衣袖',side:sign}
    }
    return {region:'其他部位',side:sign}
  }
}
