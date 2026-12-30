import * as T from 'three'
import { clamp, mix } from './geometry'
import {trackedLips,type FacePose} from './tracking/pose'
import { paintFace, type Pose } from './facePaint'
import type { SpeechAccent,SpeechPose } from './articulation'

import {expressions,sculptPreset,type Mood,type Weights} from './expressionRig'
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
  let fang=0,tongue=0,biteKey=0
  function articulate(speech?:SpeechPose){
    const lips=expression.slice()
    if(speech){
      const {smile,round,greeting,surprise,shy,weight}=speech
      for(const [i,v] of [smile,round,lips[2],greeting,surprise,shy].entries())
        lips[i]=mix(lips[i],v,weight)
    }
    // Speech owns the aperture. Preserve expression in a different set
    // of coordinates: corners, midline and depth. A pause never reopens
    // a held grin, and a labial stop keeps both lip loops in contact.
    const talk=speech?.weight??0
    const round=clamp(lips[1]+.36*lips[4])
    const width=clamp(lips[0]+.24*lips[3])
    const open=clamp(width+round)
    const circle=T.MathUtils.smoothstep(round,.11,.73)
    const rest=1-T.MathUtils.smoothstep(open,.012,.31)
    if(speech)lips[5]=mix(lips[5],Math.max(lips[5],expression[5]),talk*rest)
    for(const [key,v] of Object.entries(extras)){
      const i=obj.morphTargetDictionary?.[key]
      if(i===undefined)continue
      let keep=1
      if(key==='垂唇')keep=(1-.50*width)*(1-.88*circle)
      if(key==='偏笑'||key==='歪唇')keep=(1-.31*width)*(1-.85*circle)
      if(key==='颤唇')keep=rest
      if(key==='猫唇')keep=rest
      if(key==='开口猫唇')keep=(1-rest)*(1-.94*circle)
      if(key==='压唇'||key==='嘟唇')keep=(1-.79*width)*(1-.83*circle)
      if(key==='咬下唇')keep=T.MathUtils.smoothstep(width,.10,.25)*(1-.96*width)*(1-circle)
      const style=key==='开口猫唇'||key==='猫唇'?clamp(extras['开口猫唇']+extras['猫唇']):v
      obj.morphTargetInfluences![i]=mix(v,style*keep,talk)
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
      const bite=part.morphTargetDictionary?.['咬合']
      if(bite!==undefined)part.morphTargetInfluences[bite]=biteKey*(1-talk)
      if(part.name==='Teeth'){
        // The raised corner exposes its own canine. Derive the bias from
        // the applied lip keys, including their attenuation during speech.
        const corner=(name:string)=>obj.morphTargetInfluences![obj.morphTargetDictionary![name]]??0
        const tilt=clamp(corner('偏笑')+corner('歪唇'),-1,1)
        const exposure=Math.max(fang,.52*talk)*T.MathUtils.smoothstep(width,.27,.59)*(1-circle)
        const cover=.92*T.MathUtils.smoothstep(Math.abs(tilt),.05,.8)
        const keys=part.morphTargetDictionary
        part.morphTargetInfluences[keys['虎牙.L']]=exposure*(tilt<0?1-cover:1)
        part.morphTargetInfluences[keys['虎牙.R']]=exposure*(tilt>0?1-cover:1)
      }
      const tip=part.morphTargetDictionary?.['吐舌']
      if(tip!==undefined)part.morphTargetInfluences[tip]=tongue*(1-(speech?.weight??0))
      for(let i=0;i<lipKeys.length;i++){
        const slot=part.morphTargetDictionary?.[lipKeys[i]]
        if(slot!==undefined)part.morphTargetInfluences[slot]=lips[i]
      }
    }
    obj.userData.fold?.(clamp(1.35*(extras['嘟唇']??0))*rest)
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
    sculptPreset(w)
    tongue=w.吐舌;biteKey=w.咬唇
    const neutral=w.微笑,happy=w.开心,shy=w.害羞,oh=w.轻声哦
    const surprise=w.惊讶+.84*w.害怕+.63*w.星星眼+.61*w.晕眩+.65*w.死机+.43*w.金钱眼
    const retained=1-(emotion?.amount??0),yawn=emotion?.yawn??0
    const acting=emotion?.acting
    const linked=(...moods:Mood[])=>moods.reduce((a,k)=>a+w[k]-weights[expressions.indexOf(k)]*retained,0)
    const joy=clamp(lids[0]*retained+(acting?.smileEye??emotion?.w.开心??0)
      +.995*w.幸福脸+.56*w.偷笑脸+.73*w.窃喜脸+.31*w.陶醉脸)
    const wink=clamp(lids[1]*retained+linked('眨眼','吐舌'))
    const closed=clamp(lids[2]*retained+linked('闭眼','豆豆眼'))
    const wide=clamp(surprise+.62*(emotion?.w.好奇??0)+.41*(emotion?.w.期待??0)
      +.51*w.软萌脸+.3*w.撒娇脸+.36*w.装傻脸+.35*w.泪眼汪汪+.61*w.炸毛脸+.46*w.蚊香眼+.37*w.猫咪竖瞳)
    const pose:Pose={w,time,happy,joy,wink,surprise:wide,shy,closed,oh,wave:neutral*clamp(wave),down:clamp(lookDown),up:clamp(lookUp),brushed,emotion}
    const round=oh+.64*w.惊讶+.55*w.疑惑+.48*w.困倦+.52*w.晕眩+.68*w.害怕+.52*w.死机
    const grin=happy+.76*pose.wave+.95*w.星星眼+.54*w.爱心眼+.91*w.金钱眼+.48*w.吐舌+.98*w.大哭
    expression=[grin,round+.5*yawn,pose.up,pose.wave,w.惊讶+.42*w.疑惑+.56*w.害怕+.89*yawn,
      shy+.77*w.委屈+.93*w.生气+w.鼓腮+.84*w.无语+w.豆豆眼,pose.down]
    extras={'垂唇':.84*w.委屈+.7*w.生气+.6*w.鼓腮+.51*w.无语+.49*w.豆豆眼+1.46*w.大哭+.54*w.晕眩+.52*w.害怕,
      '偏笑':w.得意,'猫唇':w.猫猫嘴,'鼓颊':w.鼓腮+.29*w.生气,'颤唇':w.晕眩+.68*w.委屈}
    if(emotion)extras['鼓颊']+=.49*emotion.w.生气
    expression[5]-=.42*w.委屈+.43*w.炸毛脸
    const cat=w.猫猫嘴+(acting?.cat??0)
    const pout=w.嘟嘴+.66*w.生气+.79*w.鼓腮-.39*w.炸毛脸+(acting?.pout??0)
    const press=w.抿嘴+(acting?.press??0)
    const bite=w.咬唇+(acting?.bite??0)
    const slash=w.歪嘴
    const feline=w.猫猫笑
    fang=clamp(w.小虎牙+.83*feline+.69*happy+.62*pose.wave+slash+w.得意+(acting?.fang??0))
    expression[0]+=.73*w.小虎牙+.69*feline+.255*w.咬唇+.51*slash+.50*w.得意
    expression[5]=clamp(expression[5]+.87*w.嘟嘴+.61*w.抿嘴+.43*w.咬唇+.31*slash)
    extras['垂唇']=clamp(extras['垂唇']-.21*w.委屈-.35*w.生气-.49*w.鼓腮+.28*w.嘟嘴+.32*w.抿嘴+
      .34*w.咬唇+.42*(acting?.frown??0),0,1.46)
    extras['垂唇']+=.5*w.嫌弃脸+.39*w.强忍眼泪+.39*w.炸毛脸+.44*w.蚊香眼-.42*w.窃喜脸
    extras['颤唇']+=w.强忍眼泪*(.55+.45*Math.sin(time*27))+.68*w.蚊香眼
    extras['偏笑']=clamp(extras['偏笑']+.58*w.窃喜脸+.23*w.装傻脸+(acting?.smirk??0))
    extras['嘟唇']=clamp(pout)
    extras['压唇']=clamp(press)
    extras['歪唇']=slash
    extras['咬下唇']=clamp(bite)
    extras['猫唇']=clamp(cat)
    extras['开口猫唇']=feline
    if(tracked){
      const lips=trackedLips(tracked)
      expression=[lips.smile,lips.round,0,lips.greeting,lips.surprise,lips.shy,0]
      fang=.68*tracked.smile
      extras={'垂唇':tracked.frown*(1-tracked.jaw),'偏笑':tracked.smirk*.65,'猫唇':0,'鼓颊':tracked.puff,'颤唇':0,
        '开口猫唇':0,'嘟唇':0,'咬下唇':0,'压唇':0,'歪唇':0}
      pose.surprise=tracked.wide
    }
    articulate()
    const blinkAmount=T.MathUtils.smoothstep(Math.max(blink,acting?.blink??0,(accent?.blink??0)*neutral),0,.925)
    const eyes=acting?{...pose,surprise:clamp(pose.surprise+acting.wide)}:
      accent?{...pose,joy:pose.joy+neutral*accent.joy,surprise:pose.surprise+neutral*accent.wide}:pose
    obj.userData.eyes?.(eyes,blinkAmount,x,y,tracked)
    obj.userData.blink=blinkAmount
    const key=[
      Math.round((acting?.blush??0)*28),target,Math.round(t*100),Math.round(pose.wave*42),Math.round(pose.down*90),Math.round(pose.up*90),brushed,
      emotion?.amount?Object.values(w).map(n=>Math.round(n*40)).join(','):'',
      w.泪眼汪汪||w.馋嘴脸?Math.floor(time*18):0].join('/')
    if(last!==key){
      fringe??=fringeShadow(head)
      paintFace(c,pose,brushed?undefined:fringe)
      map.needsUpdate=true
      last=key
    }
  }
  return Object.assign(move,{articulate})
}
