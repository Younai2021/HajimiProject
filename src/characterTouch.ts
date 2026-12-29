import {Raycaster,Mesh,Vector2,Vector3,type Camera,type Group} from 'three'
import {meshParts} from './parts'
import {FACE} from './face'
import type {Region} from './companion'

// Pick only on pointer release. The closest visible surface wins, so a
// tail behind a leg and an ear hidden by a raised sleeve cannot be tapped.
export function characterTouch(model:Group,forelock:(index:number)=>boolean){
  const parts=meshParts(model),face=model.getObjectByName(FACE)!
  const ray=new Raycaster(),point=new Vector2(),local=new Vector3()
  const meshes:Mesh[]=[]
  return (camera:Camera,x:number,y:number):{region:Region,side:number}|undefined=>{
    model.updateWorldMatrix(true,true)
    meshes.length=0
    model.traverseVisible(o=>{
      if(!(o instanceof Mesh)||o.name.includes('描边')||o.name==='前发轮廓'||o===parts.get('Stars'))return
      // These vertices move in place without replacing the geometry.
      if(o===parts.get('Tail')||o===parts.get('Crown')||o.name==='SiroinoSotai_PC'){
        o.geometry.computeBoundingSphere()
        if(o.geometry.boundingBox)o.geometry.computeBoundingBox()
      }
      meshes.push(o)
    })
    ray.setFromCamera(point.set(x,y),camera)
    const hit=ray.intersectObjects(meshes,false)[0]
    if(!hit)return
    const o=hit.object
    const {x:px,y:py}=face.worldToLocal(local.copy(hit.point))
    const side=px>0?1:-1
    if(o===parts.get('Tail'))return {region:'碰尾巴',side:-1}
    if(o===parts.get('Ear.L')||o===parts.get('Ear.R'))
      return {region:'摸耳朵',side:o===parts.get('Ear.L')?1:-1}
    if(o===parts.get('Crown')&&hit.face&&forelock(hit.face.a))return {region:'碰呆毛',side}
    if(o===face&&py<-.17&&py>-.67&&Math.abs(px)>.09)return {region:'戳脸颊',side}
    if(o===parts.get('Crown')||o===parts.get('Fringe')||o===parts.get('Swept')||
      o===parts.get('Clip')||o===parts.get('Pins')||o===face||o===parts.get('Hair')&&py>-.48)
      return {region:'摸头',side}
  }
}
