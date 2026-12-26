import * as T from 'three'
import { clamp, mix } from './geometry'
import { paintFace, type Pose } from './facePaint'
import type { SpeechAccent,SpeechPose } from './articulation'

export const expressions = ['微笑','开心','眨眼','惊讶','害羞','闭眼','轻声哦'] as const
export type Mood = typeof expressions[number]

export type OcularPose = (pose:Pose,blink:number,x:number,y:number)=>void
export const FACE='脸部 / 动态表情'
const lipKeys=['露齿','圆唇','抬颌','招呼','惊讶','含羞','俯唇']

// Project the edges of each swept hair lock into the face canvas once. The
// two extrema of the lock's U coordinate trace its sides from root to tip.
// A common winding keeps overlapping locks from cutting holes in the shade.
function fringeShadow(head:T.Object3D){
  const fringe=head.getObjectByName('交叠刘海与贴脸发束')
  if(!(fringe instanceof T.Mesh))return
  const {uv,position}=fringe.geometry.attributes
  const index=fringe.geometry.index
  if(!uv||!index)return
  // Blender may reorder points or split them at a UV seam. Follow mesh
  // connectivity and sort the two edges by their distance along the lock.
  const parent=Uint32Array.from({length:uv.count},(_,i)=>i)
  function root(i:number){
    while(parent[i]!==i){
      parent[i]=parent[parent[i]]
      i=parent[i]
    }
    return i
  }
  for(let i=0;i<index.count;i+=3){
    const a=root(index.getX(i))
    parent[root(index.getX(i+1))]=a
    parent[root(index.getX(i+2))]=a
  }
  const locks=new Map<number,[number[],number[]]>()
  for(let i=0;i<uv.count;i++){
    const u=uv.getX(i)
    if(Math.abs(Math.abs(u)-1)>1e-5)continue
    const id=root(i)
    if(!locks.has(id))locks.set(id,[[],[]])
    locks.get(id)![u>0?1:0].push(i)
  }
  const along=(a:number,b:number)=>uv.getY(a)-uv.getY(b)
  const paths:string[]=[]
  for(const [left,right] of locks.values()){
    if(!left.length||!right.length)continue
    const outline:number[][]=[]
    for(const i of left.sort(along).concat(right.sort(along).reverse())){
      const x=640+320*position.getX(i),y=568-320*position.getY(i)
      const prev=outline[outline.length-1]
      if(!prev||x!==prev[0]||y!==prev[1])outline.push([x,y])
    }
    if(!outline.some(p=>p[1]>417))continue
    const area=outline.reduce((a,[x,y],k)=>{
      const [x1,y1]=outline[(k+1)%outline.length]
      return a+x*y1-y*x1
    },0)
    if(area<0)outline.reverse()
    paths.push('M'+outline.map(([x,y])=>x.toFixed(1)+' '+y.toFixed(1)).join('L')+'Z')
  }
  return new Path2D(paths.sort().join(''))
}

export function makeFace(head:T.Object3D){
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=1024
  const c=canvas.getContext('2d',{alpha:false})!
  const map=new T.CanvasTexture(canvas)
  map.colorSpace=T.SRGBColorSpace
  map.anisotropy=4
  // While sampling actions for Blender this holds just the animation
  // channels. The runtime supplies the actual native portrait and eye rig.
  const obj=new T.Mesh(new T.BufferGeometry(),new T.MeshBasicMaterial({map}))
  obj.name=FACE
  obj.morphTargetInfluences=lipKeys.map(()=>0)
  obj.morphTargetDictionary=Object.fromEntries(lipKeys.map((key,i)=>[key,i]))
  head.add(obj)
  const weights=expressions.map(()=>0)
  const lids=[0,0,0]
  let from=weights.slice(),fromLids=lids.slice(),target=-1,progress=1,last=''
  let fringe:Path2D|undefined
  // Keep the expression separate from the spoken pose. This lets a frozen
  // body still articulate a scrubbed syllable and release to the exact smile.
  let expression=lipKeys.map(()=>0)
  function articulate(speech?:SpeechPose){
    const lips=expression.slice()
    if(speech){
      const {smile,round,greeting,surprise,shy,weight}=speech
      for(const [i,v] of [smile,round,lips[2],greeting,surprise,shy].entries())
        lips[i]=mix(lips[i],v,weight)
    }
    for(const part of [obj,...(obj.userData.mouth??[])]){
      for(let i=0;i<lipKeys.length;i++){
        const slot=part.morphTargetDictionary?.[lipKeys[i]]
        if(slot!==undefined)part.morphTargetInfluences[slot]=lips[i]
      }
    }
  }
  function move(x:number,y:number,blink:number,mood:Mood,dt=1/60,wave=0,lookDown=0,lookUp=0,brushed=false,accent?:SpeechAccent){
    const index=expressions.indexOf(mood)
    if(target!==index){
      // Restart at the current blend when a gesture interrupts a transition.
      from=weights.slice()
      fromLids=lids.slice()
      progress=target<0?1:0
      target=index
    }
    progress=clamp(progress+dt/.216)
    const t=progress*progress*(3-2*progress)
    for(let i=0;i<weights.length;i++)weights[i]=mix(from[i],Number(i===target),t)
    // Lids close before the cheeks finish lifting and reopen a little slower.
    const lidTarget=[mood==='开心',mood==='眨眼',mood==='闭眼']
    const lidTime=T.MathUtils.smoothstep(progress,0,lidTarget.some(Boolean)?.67:.87)
    for(let i=0;i<lids.length;i++)lids[i]=mix(fromLids[i],Number(lidTarget[i]),lidTime)
    const [neutral,happy,,surprise,shy,,oh]=weights
    const [joy,wink,closed]=lids
    const pose:Pose={happy,joy,wink,surprise,shy,closed,oh,wave:neutral*clamp(wave),down:clamp(lookDown),up:clamp(lookUp),brushed}
    expression=[happy+.76*pose.wave,oh+.64*surprise,pose.up,pose.wave,surprise,shy,pose.down]
    articulate()
    const blinkAmount=T.MathUtils.smoothstep(Math.max(blink,(accent?.blink??0)*neutral),0,.925)
    const eyes=accent?{...pose,joy:pose.joy+neutral*accent.joy,surprise:pose.surprise+neutral*accent.wide}:pose
    obj.userData.eyes?.(eyes,blinkAmount,x,y)
    obj.userData.blink=blinkAmount
    const key=[
      target,Math.round(t*100),Math.round(pose.wave*42),Math.round(pose.down*90),Math.round(pose.up*90),brushed].join('/')
    if(last!==key){
      fringe??=fringeShadow(head)
      paintFace(c,pose,brushed?undefined:fringe)
      map.needsUpdate=true
      last=key
    }
  }
  return Object.assign(move,{articulate})
}
