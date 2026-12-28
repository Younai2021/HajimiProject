import { speechTrack, type SpeechPose } from '../../src/articulation'
import type { Recording } from '../../src/articulation'
import bank from '../../哈基米配音/manifest.json'
import { gestures, pronounce, type Shape } from './pronounce'

export type SpeechClip = Recording & { id:string, startMs:number, text:string }
export type SpeechManifest = { clips:PreparedClip[], character?:string, fps?:number, durationMs?:number }
export type SpeechSampler = (id:string, localMs:number)=>SpeechPose | undefined
export { pronounce } from './pronounce'
export type PreparedClip = SpeechClip & { levels?:number[] }

const original = new Set(bank.lines.map(line=>line.clips[0].syllables.map(s=>s.char).join('')))
const ease=(x:number)=>{const t=Math.min(1,Math.max(x,0));return t*t*(3-2*t)}
function mix(a:SpeechPose,b:SpeechPose,t:number,weight:number):SpeechPose{
  const lerp=(x:number,y:number)=>x+(y-x)*t
  return {smile:lerp(a.smile,b.smile),round:lerp(a.round,b.round),
    greeting:lerp(a.greeting,b.greeting),surprise:lerp(a.surprise,b.surprise),
    shy:lerp(a.shy,b.shy),weight}
}

// The source rig keeps its shapes private. Sample its exact authored keyframes
// at both power endpoints. Every channel is affine in power, including shy.
function palette(power:number):Record<Shape,SpeechPose>{
  const levels=new Float32Array(121).fill(power)
  function at(char:string,phase:number){
    return speechTrack({file:'palette',style:'',durationMs:1200,
      syllables:[{char,startMs:100,endMs:1100}]})(100+phase*1000,levels)
  }
  return {rest:at('嗨',-.065),seal:at('不',0),a:at('嗨',.31),e:at('嗨',.02),
    i:at('嗨',.88),o:at('我',.52),u:at('不',.35),yu:at('鱼',.09),
    hiss:at('是',.08),n:at('是',.74)}
}
const soft=palette(0),loud=palette(1)

function compile(clip:PreparedClip){
  const {syllables, durationMs, text, id}=clip
  const readings=pronounce(text)
  const chars=syllables.map(s=>s.char).join('')
  if(!Number.isFinite(durationMs)||durationMs<=0||readings.length!==syllables.length||
     syllables.some((s,i)=>s.char!==readings[i].char || !Number.isFinite(s.startMs) ||
       !Number.isFinite(s.endMs) || !(s.startMs>=(syllables[i-1]?.endMs??0)
       && s.endMs>s.startMs && s.endMs<=durationMs))) throw Error(id+' invalid transcript/timestamps')
  const levels=clip.levels && Float32Array.from(clip.levels)
  if(levels && (levels.length!==Math.ceil(durationMs/10)||levels.some(v=>!(v>=0&&v<=1))))
    throw Error(id+' invalid 10 ms levels')
  const first=syllables[0].startMs,last=syllables[syllables.length-1].endMs
  const legacy=original.has(chars) && first>0 && last<durationMs ? speechTrack(clip) : undefined
  const cues:{ms:number,shape:Shape}[]=[]
  function add(ms:number,shape:Shape){
    const prev=cues.at(-1)
    if(prev && ms<prev.ms)throw Error(id+' non-monotonic gesture')
    if(prev && ms===prev.ms) prev.shape=shape
    else cues.push({ms,shape})
  }
  if(!legacy)for(const [i,s] of syllables.entries()){
    const start=s.startMs,end=s.endMs,len=end-start,prev=syllables[i-1]
    const pattern=gestures(readings[i])
    if(!prev||start>prev.endMs) add(Math.max(prev?.endMs??0,start-65),'rest')
    if(pattern[0][1]==='seal'){
      const lead=readings[i].pinyin.startsWith('m')?13:24
      add(Math.max(0,start-lead,cues.at(-1)?.ms??0),'seal')
    }
    for(const [t,shape] of pattern)add(start+len*t,shape)
    if(end!==syllables[i+1]?.startMs)add(end,'rest')
  }
  return (ms:number):SpeechPose|undefined=>{
    if(!Number.isFinite(ms)||ms<0||ms>=last||ms>=durationMs)return
    let lo=0,hi=syllables.length
    while(lo<hi){
      const mid=(lo+hi)>>>1
      if(ms<syllables[mid].endMs)hi=mid
      else lo=mid+1
    }
    const silent=ms<syllables[lo].startMs
    const x=ms/10,j=Math.floor(x),f=x-j
    const power=levels?(levels[j]??0)*(1-f)+(levels[j+1]??0)*f:.75
    let pose:SpeechPose
    if(legacy) pose=legacy(ms,levels)
    else{
      lo=0; hi=cues.length-1
      while(hi-lo>1){
        const mid=(lo+hi)>>>1
        if(ms<cues[mid].ms)hi=mid
        else lo=mid
      }
      const a=cues[lo],b=cues[hi],t=ease((ms-a.ms)/(b.ms-a.ms))
      const shape=(key:Shape)=>mix(soft[key],loud[key],power,1)
      pose=mix(shape(a.shape),shape(b.shape),t,first>0?ease(ms/first):1)
    }
    // A consonant may purse the lips in advance, but never open in a gap.
    if(silent||power===0)return {smile:0,round:0,greeting:0,surprise:0,
      shy:pose.smile===0&&pose.round===0?pose.shy:0,
      // A full seal must suppress the underlying open-mouth expression too.
      weight:pose.shy===soft.seal.shy?1:pose.weight}
    return pose
  }
}

export function createSpeechSampler(manifest:SpeechManifest):SpeechSampler{
  const tracks=new Map<string,ReturnType<typeof compile>>()
  for(const clip of manifest.clips){
    if(!clip.syllables.length) continue
    if(tracks.has(clip.id)) throw Error('Duplicate clip '+clip.id)
    tracks.set(clip.id,compile(clip))
  }
  return (id,localMs)=>tracks.get(id)?.(localMs)
}
