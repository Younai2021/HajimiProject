import upgrade from '../哈基米配音/交互升级.json'
import foley from '../哈基米配音/触摸音效.json'
import {idleLines,pools} from './touchRepertoire'
import {directFace} from './faceActing'
import {refine,prosody,voiceMood} from './voicePerformance'
import bank from '../哈基米配音/manifest.json'
import extra from '../哈基米配音/互动.json'
import {createSpeechSampler} from '../video/lipsync'
import {speechTrack,type Recording,type SpeechPose} from './articulation'
import type {CompanionMode,Cue,Preview} from './companion'
import {reactions,touchFace,type EmotionFrame,type Reaction} from './emotion'

export const dialogue=[...bank.lines,...extra.lines,...upgrade.lines]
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

const effects=[...extra.effects,...foley.effects].map((clip):Take=>({
  id:clip.id,clip,track(ms,levels){
    if(clip.style==='音效'||clip.id==='rumble'||clip.id==='purr')return rest
    const air=levels?.[Math.floor(ms/10)]??0
    const weight=Math.max(0,Math.min(1,ms/65,(clip.durationMs-ms)/130,air*2.5))
    return {...rest,weight,smile:.09,round:.08+.2*air,surprise:.065*air}
  }
}))

export const touchEffects=effects.slice(extra.effects.length)
const effect=(id:string)=>effects.find(x=>x.id===id)
const softTake=(mode:CompanionMode,tone:Tone)=>tone==='软糯'||tone==='自动'&&(mode==='安静陪伴'||mode==='困倦')
const newTakes=new Map(upgrade.lines.map(line=>[Number(line.id.slice(5)),line]))

// Legacy cues are also used for standalone previews and idle chatter.
export function response(cue:Cue,mode:CompanionMode,tone:Tone):Take|undefined{
  if(mode==='完全静止')return
  const {kind,count}=cue
  if(kind==='摸头'&&count===1||kind==='打瞌睡')return effect('purr')
  if(kind==='碰尾巴'&&count>1)return effect('hiss')
  if(tone==='仅猫声')return
  const soft=softTake(mode,tone)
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
  const recent:string[]=[],sounds:string[]=[]
  function pick(pool:Take[]){
    if(!pool.length)return
    const history=pool[0].clip.syllables.length?recent:sounds
    // Relax oldest exclusions first for small per-action sets.
    let choices=pool
    for(let i=0;i<history.length;i++){
      const fresh=pool.filter(t=>!history.includes(t.id,i))
      if(fresh.length){choices=fresh;break}
    }
    const chosen=choices[Math.floor(random()*choices.length)]
    history.push(chosen.id)
    if(history.length>(history===recent?5:2))history.shift()
    return chosen
  }
  return (cue:Cue,mode:CompanionMode,tone:Tone)=>{
    if(mode==='完全静止')return
    const style=Number(softTake(mode,tone))
    const spoken=(numbers:readonly number[])=>numbers.flatMap(n=>{
      const line=newTakes.get(n)
      return line?[makeTake(line,style)]:[]
    })
    if(cue.region&&cue.feedback){
      if(cue.feedback==='轻触')return
      const pool=pools[cue.region]
      const fx=effect(cue.effect??pool.sounds[0])
      if(tone==='仅猫声'||cue.feedback==='短音'||cue.feedback==='特别'&&random()<.5){
        const cats=tone==='仅猫声'
        const preferred=cats&&fx?.clip.style!=='猫声'?effect(cue.cat??pool.cats[0]):fx
        if(cue.combo||!preferred||!sounds.includes(preferred.id)||!pool.sounds.includes(preferred.id))return preferred&&pick([preferred])
        return pick((cats?pool.cats:pool.sounds).map(id=>effect(id)!))
      }
      const choices=spoken(cue.lines??[])
      // Keep the primary choice tied to the gesture. If its lines are all
      // recent, allow matching responses from the original voice bank.
      if(!cue.combo&&choices.every(t=>recent.includes(t.id))){
        const old=response({...cue,kind:cue.region,count:2},mode,tone)
        if(old?.clip.syllables.length)choices.push(old)
        if(tone==='自动'){
          for(const key of replies[cue.region]??[]){
            const line=extra.lines.find(x=>x.key===key)!
            choices.push(makeTake(line,line.clips.length===1?0:style))
          }
        }
      }
      return pick(choices)??fx
    }
    const first=response(cue,mode,tone)
    if(tone==='仅猫声'||first&&!first.clip.syllables.length)return first
    const choices=spoken(idleLines[cue.kind as Preview]??[])
    if(tone==='自动'){
      const names=cue.count===2&&cue.kind!=='摸头'?['ouch','stop','warn']:replies[cue.kind]??[]
      for(const key of names){
        const line=extra.lines.find(x=>x.key===key)!
        choices.push(makeTake(line,line.clips.length===1?0:style))
      }
    }
    if(first)choices.push(first)
    return pick(choices)
  }
}

// Replace part of the gesture's facial expression at a phrase boundary,
// preserving its hands, body and the independently timed mouth shapes.
export function voiceExpression(e:EmotionFrame,clip:Recording,ms:number,id="",levels?:Float32Array){
  const ramp=(x:number)=>{
    const t=Math.max(0,Math.min(1,x))
    return t*t*(3-2*t)
  }
  const tail=clip.durationMs-(clip.syllables.at(-1)?.endMs??0)
  const gain=ramp(ms/125)*ramp((clip.durationMs-ms)/Math.max(145,Math.min(275,tail+64)))
  const phrase=(i:number)=>ramp((ms-clip.syllables[i].startMs+210)/370)
  function face(key:Reaction,weight:number){
    const mix=gain*weight
    for(const name of reactions)e.w[name]=(e.w[name]??0)*(1-mix)
    e.w[key]+=mix
    e.amount+=(1-e.amount)*mix
  }
  if(!gain||!clip.syllables.length)return
  if(id.startsWith('touch')&&!e.behavior){
    const n=Number(id.slice(5))
    const key:Reaction=n<=8?'开心':n<=14?'害羞':n<=20?'好奇':n<=26?'害羞':n<=31?'惊吓':
      n<=35?'委屈':n<=38?'好奇':n<=40?'开心':n<=45?'得意':n<=49?'开心':n<=54?'好奇':
      n<=63?'生气':n<=68?'开心':n<=71?'得意':n<=75?'好奇':'期待'
    face(key,.72)
  }
  if(id==='touch71'||id==='touch62')touchFace(e,'馋嘴脸',ms/clip.durationMs,gain*.88)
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
  directFace(e,clip,id,ms,gain)
}
