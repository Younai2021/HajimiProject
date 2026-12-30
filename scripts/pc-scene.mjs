import {readFile} from 'node:fs/promises'

// Keep the legacy body and its rig out of all published viewer files.
// Authoring tools still use the unmodified source for the head and patterns.
export const pcScene={
  name:'pc-patterns',
  setup(builder){
    builder.onLoad({filter:/generated[\\/]hajimi\.json$/},async({path})=>{
      const scene=JSON.parse(await readFile(path,'utf8'))
      const cloth=/^(Bodice|Skirt|Lining|Arm\.[LR]|Leg\.[LR])$/
      scene.meshes=scene.meshes.filter(m=>!/^(Body|Bodice|Skirt|Arm\.[LR])$/.test(m.id)).map(m=>{
        if(m.id==='Tail')return {...m,shapes:undefined}
        if(!cloth.test(m.id))return m
        const {id,position,triangles,color,uv}=m
        return {id,position,triangles,color,uv}
      })
      const nodes=[],mapping=new Map()
      scene.nodes.forEach((n,i)=>{
        if(n.part==='Body'||cloth.test(n.part)||['双臂','双腿','衣装','上衣'].includes(n.name))return
        if(n.parent>=0&&!mapping.has(n.parent))return
        mapping.set(i,nodes.length)
        nodes.push({...n,parent:mapping.get(n.parent)??-1})
      })
      scene.nodes=nodes
      return {contents:JSON.stringify(scene),loader:'json'}
    })
  }
}
