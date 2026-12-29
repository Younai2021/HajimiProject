import {Euler,Matrix4} from 'three'
import {clamp,wrap} from '../controls'
import type {SpeechPose} from '../articulation'

export type Sample={matrix:number[],scores:Record<string,number>}
export const zones={head:'头部',eyes:'眼球',blink:'眼睑',brow:'眉毛',mouth:'开合与圆唇',corner:'嘴角',cheek:'脸颊'}
export type Gains=Partial<Record<keyof typeof zones,number>>
const neutral=()=>({
  yaw:0,pitch:0,roll:0,x:0,y:0,blinkL:0,blinkR:0,browL:0,browR:0,
  wide:0,smile:0,jaw:0,pucker:0,press:0,puff:0,frown:0,smirk:0
})
export type FacePose=ReturnType<typeof neutral>
const keys=Object.keys(neutral()) as (keyof FacePose)[]
const sym=(v:number)=>clamp(v,-1,1)
const dead=(v:number,d:number)=>Math.sign(v)*Math.max(0,Math.abs(v)-d)

// Model coefficients are person-dependent. Calibrate the resting gaze, mouth
// and brows as well as orientation. Translation and scale never drive the lens.
function measure({matrix,scores:s}:Sample){
  const {x:pitch,y:yaw,z:roll}=new Euler().setFromRotationMatrix(
    new Matrix4().extractRotation(new Matrix4().fromArray(matrix)),'YXZ')
  const pair=(name:string)=>((s[name+'Left']??0)+(s[name+'Right']??0))*.5
  const brow=(side:string)=>.65*(s.browInnerUp??0)+.75*(s['browOuterUp'+side]??0)-(s['browDown'+side]??0)
  return {pitch,yaw,roll,
    x:((s.eyeLookOutLeft??0)+(s.eyeLookInRight??0)-(s.eyeLookInLeft??0)-(s.eyeLookOutRight??0))*.5,
    y:pair('eyeLookDown')-pair('eyeLookUp'),
    blinkL:s.eyeBlinkLeft??0,blinkR:s.eyeBlinkRight??0,browL:brow('Left'),browR:brow('Right'),
    wide:pair('eyeWide'),smile:pair('mouthSmile'),jaw:s.jawOpen??0,
    pucker:Math.max(s.mouthPucker??0,s.mouthFunnel??0),press:pair('mouthPress'),
    puff:s.cheekPuff??0,frown:pair('mouthFrown'),smirk:(s.mouthSmileLeft??0)-(s.mouthSmileRight??0)
      +.45*((s.mouthFrownRight??0)-(s.mouthFrownLeft??0))}
}

export function trackingPose(){
  let base=neutral(),recent=neutral(),count=0,last=-Infinity,hold=250
  const current=neutral()
  function calibrate(){
    count=0;base=neutral();last=-Infinity
  }
  function receive(sample:Sample,now:number){
    if(!Number.isFinite(now)||now<=last||sample.matrix.length!==16||!sample.matrix.every(Number.isFinite))return
    const raw=measure(sample)
    if(!keys.every(k=>Number.isFinite(raw[k])))return
    if(count<8){
      if(Math.max(raw.blinkL,raw.blinkR)>.48||raw.jaw>.4)return
      if(now-last>600)calibrate()
      count++
      for(const k of keys)base[k]+=(raw[k]-base[k])/count
    }
    // Allow for slower camera delivery without treating a quiet frame as a lost face.
    hold=clamp(1.8*(now-last),215,460)
    recent=raw;last=now
  }
  function sample(now:number,dt:number,mirror:boolean,gain:number,smooth:number,z:Gains={}){
    const target=neutral(),dir=mirror?-1:1
    const live=count===8&&now-last<hold
    if(live){
      const diff=(k:keyof FacePose)=>recent[k]-base[k]
      const scale=(zone:keyof typeof zones)=>gain*(z[zone]??1)
      const value=(k:keyof FacePose,s:number,zone:keyof typeof zones)=>clamp((diff(k)-.025)*s*scale(zone))
      target.yaw=clamp(dir*dead(wrap(diff('yaw')),.009)*scale('head'),-.68,.68)
      target.pitch=clamp(dead(wrap(diff('pitch')),.009)*scale('head'),-.36,.4)
      target.roll=clamp(dir*dead(wrap(diff('roll')),.009)*scale('head'),-.45,.45)
      // Eye-look coefficients become unreliable under a closed lid.
      if(Math.min(recent.blinkL,recent.blinkR)>.5){
        target.x=current.x;target.y=current.y
      }else{
        const gaze=(v:number)=>Math.tanh(v*scale('eyes')*1.12)
        target.x=gaze(dir*dead(diff('x'),.029)*2.82)
        target.y=gaze(dead(diff('y'),.036)*2.53)
      }
      for(const side of ['L','R'] as const){
        const src=mirror?(side==='L'?'R':'L'):side
        const b='blink'+src as 'blinkL'|'blinkR'
        target[`blink${side}`]=clamp((diff(b)-.045)*scale('blink')/Math.max(.24,.68-base[b]))
        target[`brow${side}`]=sym(dead(diff(`brow${src}`),.035)*1.7*scale('brow'))
      }
      target.jaw=value('jaw',1.75,'mouth');target.smile=value('smile',1.52,'corner')
      target.pucker=value('pucker',1.32,'mouth');target.press=value('press',1.55,'mouth')
      target.wide=value('wide',2,'blink');target.puff=value('puff',1.46,'cheek')
      target.frown=value('frown',1.45,'corner')
      target.smirk=sym(dir*dead(diff('smirk'),.045)*1.24*scale('corner'))
    }
    for(const k of keys){
      const delta=target[k]-current[k]
      const fast=k==='jaw'||k==='press'||k==='x'||k==='y'
      const moving=Math.min(1,Math.abs(delta)/(fast?.16:.11))
      const speed=!live?8:k.startsWith('blink')?70:
        (fast?32:22)/(1+smooth*4*(1-moving))+(fast?24:15)*moving
      current[k]+=delta*(1-Math.exp(-dt*speed))
    }
    return current
  }
  return {calibrate,receive,sample,get calibrated(){return count===8},seen:(now:number)=>now-last<Math.max(450,hold)}
}

// Keep teeth and tongue in the same corrective basis as the recorded speech rig.
export function trackedLips(p:FacePose):SpeechPose{
  const open=p.jaw*(1-p.press),round=p.pucker*(1-p.smile*.55)
  const greeting=.64*open*(1-round),surprise=.45*open*round
  return {weight:1,greeting,surprise,
    smile:.76*greeting+(1-round)*(.16*open+.46*p.smile*(1-open)),
    round:.64*surprise+round*open*.46,shy:(1-open)*Math.max(.53*round,.6*p.press)}
}
