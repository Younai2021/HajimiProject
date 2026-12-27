import type {Group, Mesh} from 'three'
import {jointCorrectives} from './hdRig'
import {outfitFor} from './outfit'

// These stable names are shared with the Blender collections and vertex maps.
// Labels in Chinese remain available in the app and in the scene inspector.
const ids:Record<string,string>={
  '素体':'Body','漂浮星':'Stars','衣装':'Skirt','裙装内衬':'Lining',
  '上衣':'Bodice','右臂':'Arm.R','左臂':'Arm.L',
  '交叠刘海与贴脸发束':'Fringe','面部与发冠':'Crown',
  '长发与发梢':'Hair','后星座':'Pins','发夹座':'Clip','右腿':'Leg.R','左腿':'Leg.L','尾巴':'Tail','挽起刘海':'Swept'
}

export function meshParts(model:Group){
  const meshes=new Map<string,Mesh>()
  model.traverse(o=>{
    if(!(o as Mesh).isMesh)return
    const id=o.name==='猫耳'?('Ear.'+(o.parent!.position.x>0?'L':'R')):ids[o.name]
    if(!id)return
    if(meshes.has(id))throw new Error('Duplicate mesh ID '+id)
    meshes.set(id,o as Mesh)
  })
  return meshes
}

// The separate body shares bones with the garments, but each mesh owns its
// own blend weights. Resolve the exported "Arm.L:舒腕" etc. once at binding.
// Keep the original controllers active even when the clothing is hidden.
export function bodyCorrectives(parts:Map<string,Mesh>){
  const body=parts.get('Body')
  if(!body)return ()=>{} // The authoring rig still builds the limbs separately.
  const slots=body.morphTargetDictionary!,weights=body.morphTargetInfluences!
  const natural=slots['自然体']
  const driveJoints=jointCorrectives(parts)
  const links=Object.entries(slots).filter(([name,index])=>index!==natural&&!/^(KneeFlex|KneeFold|HipFlex|HipFold)\.[LR]$/.test(name)).map(([name,target])=>{
    const [id,key]=name.split(':')
    const source=parts.get(id)
    const index=source?.morphTargetDictionary?.[key]
    if(!source?.morphTargetInfluences||index===undefined)throw new Error('Missing body controller '+name)
    const sock=name==='Leg.L:指星'||name==='Leg.R:指星'
    return {values:source.morphTargetInfluences,index,target,sock,cuff:key==='收袖'}
  })
  return ()=>{
    driveJoints()
    // The calf tucks under a raised sock only in the dressed pose. Keep the
    // natural foot shape and all upper-body corrections independent of it.
    const {socks,sleeves}=outfitFor(body)
    const dressed=socks?1-(weights[natural]??0):0
    for(const {values,index,target,sock,cuff} of links)
      weights[target]=values[index]*(sock?dressed:cuff&&!sleeves?0:1)
  }
}
