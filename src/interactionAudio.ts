import {refine,prosody,voiceMood} from './voicePerformance'
import bank from '../哈基米配音/manifest.json'
import extra from '../哈基米配音/互动.json'
import {createSpeechSampler} from '../video/lipsync'
import {speechTrack,type Recording,type SpeechPose} from './articulation'
import type {CompanionMode,Cue} from './companion'
import {reactions,type EmotionFrame,type Reaction} from './emotion'

export const dialogue=[...bank.lines,...extra.lines]
export type Tone='自动'|'活泼'|'软糯'|'仅猫声'
export type Take={id:string,clip:Recording,track:ReturnType<typeof speechTrack>}

const rest:SpeechPose={weight:0,smile:0,round:0,shy:0,surprise:0,greeting:0}

// Preserve the hand-keyed original 8 lines. New takes use Mandarin
// pronunciation with their own locally aligned syllables and audio levels.
export function makeTake(line:typeof dialogue[number],style:number):Take{
  const {id,text}=line,clip=line.clips[style]
  if(!('key' in line))return {id,clip,track:refine(clip,text,speechTrack(clip))}
  let sample:ReturnType<typeof createSpeechSampler>|undefined,previous:Float32Array|undefined
  return {id,clip,track:refine(clip,text,(ms,levels)=>{
    if(!sample||levels!==previous){
      previous=levels
      sample=createSpeechSampler({clips:[{...clip,text,id,startMs:0,levels:levels&&Array.from(levels)}]})
    }
    return sample(id,ms)??rest
  })}
}

const effects=extra.effects.map((clip):Take=>({
  id:clip.id,clip,track(ms,levels){
    if(clip.id==='purr')return rest
    const air=levels?.[Math.floor(ms/10)]??0
    const weight=Math.min(1,ms/65,(clip.durationMs-ms)/130)
    return {...rest,weight,smile:.09,round:.08+.2*air,surprise:.065*air}
  }
}))

// The cat sounds have their own envelopes and never go through the
// Mandarin pronunciation model. Repeated touches escalate on the same
// counter as the ears, hair and expression.
export function response(cue:Cue,mode:CompanionMode,tone:Tone):Take|undefined{
  if(mode==='完全静止')return
  const {kind,count}=cue
  const effect=(id:string)=>effects.find(x=>x.id===id)
  if(kind==='摸头'&&count===1||kind==='打瞌睡')return effect('purr')
  if(count>=3||kind==='碰尾巴'&&count>1)return effect('hiss')
  if(tone==='仅猫声')return
  const soft=tone==='软糯'||tone==='自动'&&(mode==='安静陪伴'||mode==='困倦')
  const say=(key:string)=>{
    const line=extra.lines.find(line=>line.key===key)!
    return makeTake(line,line.clips.length===1?0:Number(soft))
  }
  if(tone==='自动'){
    const scene=scenes[kind]
    if(scene)return say(scene)
  }
  const original=(id:string)=>makeTake(bank.lines.find(line=>line.id===id)!,Number(soft))
  switch(kind){
    case '挥手问候':return say('back')
    case '摸头':return say('pet')
    case '摸耳朵':return count===1?original('02'):say('ear')
    case '戳脸颊':return count===1?original('06'):say('cheek')
    case '碰呆毛':return say('tuft')
    case '碰尾巴':return say('tail')
    case '歪头思考':return say('work')
    case '张望':return say('fish')
    case '打哈欠':return original('07')
  }
}

const scenes:Partial<Record<Cue['kind'],string>>={
  挥手问候:'jealous',摸头:'cling',碰尾巴:'protest',歪头思考:'stall',张望:'delight',打哈欠:'sleep'
}

const replies:Partial<Record<Cue['kind'],string[]>>={
  摸头:['petmore','giggle','relax','thanks'],摸耳朵:['ouch','crooked','hey'],
  戳脸颊:['face','hey','huh'],碰呆毛:['wiggle','hair','hey','huh'],碰尾巴:['stop','letgo','surprised'],
  挥手问候:['come','miss','back'],歪头思考:['noisy','huh','work'],张望:['fishy','look','fish'],
  打哈欠:['nap','sigh'],揉眼睛:['nap','sigh'],伸懒腰:['sigh','giggle'],
  整理刘海:['hair','wiggle'],拨头发:['hair','wiggle'],摸猫耳:['giggle','huh'],
  玩尾巴:['giggle','look'],观察尾巴:['huh','look'],调整发夹:['hey','giggle']
}
export function replyPicker(random=Math.random){
  const recent:string[]=[]
  return (cue:Cue,mode:CompanionMode,tone:Tone)=>{
    const first=response(cue,mode,tone)
    if(mode==='完全静止'||tone!=='自动'||first?.id==='hiss'||first?.id==='purr')return first
    const names=cue.count===2&&cue.kind!=='摸头'?['ouch','stop','warn']:replies[cue.kind]??[]
    const pool=names.map(key=>{
      const line=extra.lines.find(x=>x.key===key)!
      return makeTake(line,Number(line.clips.length>1&&(mode==='困倦'||mode==='安静陪伴')))
    })
    if(first)pool.push(first)
    if(!pool.length)return
    const fresh=pool.filter(t=>!recent.includes(t.id))
    const choices=fresh.length?fresh:pool.filter(t=>t.id!==recent.at(-1))
    const chosen=choices[Math.floor(random()*choices.length)]??pool[0]
    recent.push(chosen.id)
    if(recent.length>3)recent.shift()
    return chosen
  }
}

// Replace part of the gesture's facial expression at a phrase boundary,
// preserving its hands, body and the independently timed mouth shapes.
export function voiceExpression(e:EmotionFrame,clip:Recording,ms:number,id="",levels?:Float32Array){
  const ramp=(x:number)=>{
    const t=Math.max(0,Math.min(1,x))
    return t*t*(3-2*t)
  }
  const gain=ramp(ms/165)*ramp((clip.durationMs-ms)/280)
  const phrase=(i:number)=>ramp((ms-clip.syllables[i].startMs+210)/370)
  function face(key:Reaction,weight:number){
    const mix=gain*weight
    for(const name of reactions)e.w[name]*=1-mix
    e.w[key]+=mix
    e.amount+=(1-e.amount)*mix
  }
  if(!gain||!clip.syllables.length)return
  const mood=voiceMood(id,clip.style)
  if(mood)face(mood,clip.style==='软糯'?.42:.63)
  switch(clip.style){
    case '吃醋嘴软':{
      const forgive=phrase(6)
      face('生气',.88*(1-forgive))
      face('开心',.65*forgive)
      e.gazeX-=.68*gain*(1-forgive)
      break
    }
    case '心虚装忙':{
      const proud=phrase(3)
      face('害羞',.63*(1-proud))
      face('得意',.84*proud)
      e.gazeX+=.45*gain*(1-proud)
      break
    }
    case '护尾炸毛':
      face('生气',.88)
      e.spike=Math.max(e.spike,.92*gain)
      break
    case '撒娇':
      face('害羞',.59)
      face('期待',.74*phrase(9))
      e.glint=Math.max(e.glint,.78*gain)
      break
    case '困倦':
      face('困倦',.68)
      break
    case '惊喜':
      face('期待',.72)
      e.glint=Math.max(e.glint,.96*gain)
      break
  }
  prosody(e,clip,ms,levels,gain*(clip.style==='软糯'?.74:1))
}
