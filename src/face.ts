import * as T from 'three'
import { clamp, mix } from './geometry'
import {trackedLips,type FacePose} from './tracking/pose'
import { paintFace, type Pose } from './facePaint'
import type { SpeechAccent,SpeechPose } from './articulation'

import {expressions,type Mood,type Weights} from './expressionRig'
import {blendFace,type EmotionFrame} from './emotion'
export {expressions,type Mood}

export type OcularPose = (pose:Pose,blink:number,x:number,y:number,tracked?:FacePose)=>void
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
  let extras:Record<string,number>={}
  function articulate(speech?:SpeechPose){
    const lips=expression.slice()
    if(speech){
      const {smile,round,greeting,surprise,shy,weight}=speech
      for(const [i,v] of [smile,round,lips[2],greeting,surprise,shy].entries())
        lips[i]=mix(lips[i],v,weight)
    }
    for(const [key,v] of Object.entries(extras)){
      const i=obj.morphTargetDictionary?.[key]
      if(i!==undefined)obj.morphTargetInfluences![i]=key==='鼓颊'?v:v*(1-(speech?.weight??0))
    }
    for(const part of [obj,...(obj.userData.mouth??[])]){
      // Teeth and tongue have separate local origins. Avoid displacing
      // the entire mouth seam or carrying a consonant into the next frame.
      if(part!==obj){
        const oral=part.userData.restOral??=part.position.clone()
        part.position.copy(oral)
        const amount=(speech?.weight??0)*(part.name==='Tongue'?speech?.tongue??0:speech?.enamel??0)
        part.position.y+=(part.name==='Tongue'?.006:-.002)*amount
        part.position.z+=(part.name==='Tongue'?.004:.002)*amount
      }
      const tip=part.morphTargetDictionary?.['吐舌']
      if(tip!==undefined)part.morphTargetInfluences[tip]=weights[expressions.indexOf('吐舌')]*(1-(speech?.weight??0))
      for(let i=0;i<lipKeys.length;i++){
        const slot=part.morphTargetDictionary?.[lipKeys[i]]
        if(slot!==undefined)part.morphTargetInfluences[slot]=lips[i]
      }
    }
  }
  function move(x:number,y:number,blink:number,mood:Mood,dt=1/60,wave=0,lookDown=0,lookUp=0,brushed=false,accent?:SpeechAccent,time=0,tracked?:FacePose,emotion?:EmotionFrame){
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
    const lidTarget=[mood==='开心'||mood==='大哭',mood==='眨眼'||mood==='吐舌',mood==='闭眼'||mood==='豆豆眼']
    const lidTime=T.MathUtils.smoothstep(progress,0,lidTarget.some(Boolean)?.67:.87)
    for(let i=0;i<lids.length;i++)lids[i]=mix(fromLids[i],Number(lidTarget[i]),lidTime)
    const w=Object.fromEntries(expressions.map((name,i)=>[name,weights[i]])) as Weights
    if(emotion?.amount)blendFace(w,emotion)
    const neutral=w.微笑,happy=w.开心,shy=w.害羞,oh=w.轻声哦
    const surprise=w.惊讶+.84*w.害怕+.63*w.星星眼+.61*w.晕眩+.65*w.死机+.43*w.金钱眼
    const retained=1-(emotion?.amount??0),yawn=emotion?.yawn??0
    const joy=lids[0]*retained+(emotion?.w.开心??0),wink=lids[1]*retained,closed=lids[2]*retained
    const wide=surprise+.62*(emotion?.w.好奇??0)+.41*(emotion?.w.期待??0)
    const pose:Pose={w,time,happy,joy,wink,surprise:wide,shy,closed,oh,wave:neutral*clamp(wave),down:clamp(lookDown),up:clamp(lookUp),brushed,emotion}
    const round=oh+.64*w.惊讶+.55*w.疑惑+.48*w.困倦+.52*w.晕眩+.68*w.害怕+.52*w.死机
    const grin=happy+.76*pose.wave+.95*w.星星眼+.54*w.爱心眼+.91*w.金钱眼+.48*w.吐舌+.98*w.大哭
    expression=[grin,round+.5*yawn,pose.up,pose.wave,w.惊讶+.42*w.疑惑+.56*w.害怕+.89*yawn,
      shy+.77*w.委屈+.93*w.生气+w.鼓腮+.84*w.无语+w.豆豆眼,pose.down]
    extras={'垂唇':.84*w.委屈+.7*w.生气+.6*w.鼓腮+.51*w.无语+.49*w.豆豆眼+1.46*w.大哭+.54*w.晕眩+.52*w.害怕,
      '偏笑':w.得意,'猫唇':w.猫猫嘴,'鼓颊':w.鼓腮+.29*w.生气,'颤唇':w.晕眩+.68*w.委屈}
    if(emotion)extras['鼓颊']+=.49*emotion.w.生气
    if(tracked){
      const lips=trackedLips(tracked)
      expression=[lips.smile,lips.round,0,lips.greeting,lips.surprise,lips.shy,0]
      extras={'垂唇':tracked.frown*(1-tracked.jaw),'偏笑':tracked.smirk*.65,'猫唇':0,'鼓颊':tracked.puff,'颤唇':0}
      pose.surprise=tracked.wide
    }
    articulate()
    const blinkAmount=T.MathUtils.smoothstep(Math.max(blink,(accent?.blink??0)*neutral),0,.925)
    const eyes=accent?{...pose,joy:pose.joy+neutral*accent.joy,surprise:pose.surprise+neutral*accent.wide}:pose
    obj.userData.eyes?.(eyes,blinkAmount,x,y,tracked)
    obj.userData.blink=blinkAmount
    const key=[
      target,Math.round(t*100),Math.round(pose.wave*42),Math.round(pose.down*90),Math.round(pose.up*90),brushed,
      emotion?.amount?Object.values(emotion.w).map(n=>Math.round(n*40)).join(','):''].join('/')
    if(last!==key){
      fringe??=fringeShadow(head)
      paintFace(c,pose,brushed?undefined:fringe)
      map.needsUpdate=true
      last=key
    }
  }
  return Object.assign(move,{articulate})
}
