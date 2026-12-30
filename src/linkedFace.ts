import type {EmotionFrame} from './emotion'
import type {Mood} from './expressionRig'

// Four beats per reaction. Keep the last beat on screen during the fade,
// including when a short tap compresses the full sequence into one gesture.
type Beats=readonly [Mood,Mood,Mood,Mood]
const scenes={
  享受:['惊讶','闭眼','陶醉脸','幸福脸'],
  撒娇:['星星眼','泪眼汪汪','撒娇脸','幸福脸'],
  傲娇:['得意','嘟嘴','偷笑脸','害羞'],
  吃醋:['疑惑','吃醋脸','鼓腮','委屈'],
  恼羞:['惊讶','恼羞脸','生气','咬唇'],
  心虚:['惊讶','滑稽脸','歪嘴','装傻脸'],
  嫌弃:['微笑','无语','嫌弃脸','抿嘴'],
  忍耐:['微笑','鼓腮','强忍眼泪','炸毛脸'],
  陶醉:['陶醉脸','闭眼','融化脸','幸福脸'],
  炸毛:['猫咪竖瞳','惊讶','炸毛脸','猫咪竖瞳'],
  懵圈:['闭眼','空洞眼','装傻脸','疑惑'],
  窃喜:['滑稽脸','抿嘴','窃喜脸','幸福脸']
} as const satisfies Record<string,Beats>
export type Sequence=keyof typeof scenes
export const sequences=Object.keys(scenes) as Sequence[]
export type Accents=Partial<Record<Mood,number>>

export function addMood(frame:EmotionFrame,key:Mood,value:number){
  if(value>0)frame.accents[key]=(frame.accents[key]??0)+value
}

export function stage(frame:EmotionFrame,key:Sequence,progress:number,strength:number){
  const beats=scenes[key]
  const x=Math.min(3,Math.max(0,progress*4-.3))
  const index=Math.min(2,Math.floor(x))
  const t=x-index,f=t*t*(3-2*t)
  addMood(frame,beats[index],strength*(1-f))
  addMood(frame,beats[index+1],strength*f)
  const beat=index+f
  const a=strength*Math.max(0,1-beat)
  const b=strength*Math.max(0,1-Math.abs(beat-1))
  const c=strength*Math.max(0,1-Math.abs(beat-2))
  const d=strength*Math.max(0,beat-2)
  const wave=Math.sin(progress*5*Math.PI)
  switch(key){
    case '享受':
      frame.pitch+=.075*(b+c)-.03*d;frame.wag+=.3*wave*(b+c+d);frame.spring+=.42*d
      break
    case '撒娇':
      frame.glint+=.81*(a+b+c);frame.tilt+=.18*c;frame.lean+=.1*(b+c);frame.lift+=.41*d
      break
    case '傲娇':
      frame.pitch+=.12*d-.11*a;frame.gazeX+=-.86*b+.75*c+.34*d;frame.tilt+=.13*b
      break
    case '吃醋':
      frame.brow+=.61*a;frame.gazeX+=.73*(b+c);frame.gazeY+=.52*d;frame.pitch+=.1*d
      break
    case '恼羞':
      frame.lean-=.08*(a+d);frame.gazeX-=.72*d;frame.gazeY+=.5*d;frame.spike+=.81*c
      break
    case '心虚':
      frame.gazeX+=.96*b*Math.sin(23*progress)-.36*d;frame.tilt-=.08*c;frame.brow+=.62*d
      break
    case '嫌弃':
      frame.pitch-=.08*c;frame.gazeX-=.86*d;frame.lean-=.065*d;frame.tilt+=.08*d
      break
    case '忍耐':
      frame.brow-=.49*b;frame.tilt+=.025*c*Math.sin(80*progress);frame.spike+=d;frame.wag+=.62*d*wave
      break
    case '陶醉':
      frame.pitch-=.085*(b+c);frame.sway+=.033*wave*(b+c);frame.wag+=.25*wave*strength
      break
    case '炸毛':
      frame.spike+=.48*(a+d)+.94*(b+c);frame.wag+=.65*(b+c)*wave;frame.lean-=.1*b;frame.gazeX+=.53*d
      break
    case '懵圈':
      frame.tilt-=.17*c+.085*d;frame.brow+=.56*d;frame.gazeY-=.32*d
      break
    case '窃喜':
      frame.gazeX+=.63*a;frame.pitch+=.09*b;frame.tilt+=.08*c;frame.spring+=.76*d;frame.lift+=.45*d
      break
  }
}
