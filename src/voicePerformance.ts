import type {Recording,SpeechPose} from './articulation'
import type {EmotionFrame,Reaction} from './emotion'
import {pronounce} from '../video/lipsync/pronounce'

const unit=(x:number)=>Math.max(0,Math.min(1,x))
function smooth(x:number){const t=unit(x);return t*t*(3-2*t)}
const tones=new WeakMap<Float32Array,Float32Array>()
// Estimate pitch relative to the speaker's median. Aperiodic breath and
// unvoiced consonants have no pitch cue. This runs once per decoded take.
export function measurePitch(samples:Int16Array,rate:number,levels:Float32Array){
  const skip=Math.max(1,Math.round(rate/6000)),hz=rate/skip
  const pcm=new Float32Array(Math.floor(samples.length/skip))
  for(let j=0;j<pcm.length;j++)for(let k=0;k<skip;k++)pcm[j]+=samples[j*skip+k]/skip
  const out=new Float32Array(levels.length)
  for(let j=0;j<levels.length;j+=2){
    if(levels[j]<.16)continue
    const start=Math.max(0,Math.round((j/100-.016)*hz)),n=Math.round(.024*hz)
    if(start+n+hz/120>=pcm.length)break
    let best=.62
    for(let lag=Math.ceil(hz/560);lag<=hz/120;lag++){
      let xy=0,xx=0,yy=0
      for(let i=start;i<start+n;i++){
        const a=pcm[i],b=pcm[i+lag]
        xy+=a*b;xx+=a*a;yy+=b*b
      }
      const score=xy/Math.sqrt(1+xx*yy)-lag*.0015
      if(score>best){best=score;out[j]=hz/lag}
    }
  }
  const voiced=out.filter(x=>x>0).sort()
  const median=voiced[voiced.length>>1]||280
  for(let j=0;j<out.length;j+=2){
    if(out[j])out[j]=Math.max(-1,Math.min(1,2.1*Math.log2(out[j]/median)))
    if(j)out[j-1]=(out[j-2]+out[j])*.5
  }
  tones.set(levels,out)
}

// Extra controls are applied after either the hand-keyed or Mandarin track.
// Never scale a corrective independently of its parent mouth shape.
export function refine(clip:Recording,text:string,track:(ms:number,levels?:Float32Array)=>SpeechPose){
  const words=pronounce(text),s=clip.syllables,last=s.at(-1)!.endMs
  return (ms:number,levels?:Float32Array):SpeechPose=>{
    const p=track(ms,levels)
    if(ms>=last){
      const release=smooth((clip.durationMs-ms)/Math.max(1,clip.durationMs-last))
      return {...p,smile:0,greeting:0,round:0,surprise:0,shy:0,weight:release}
    }
    const i=s.findIndex(v=>v.endMs>ms),v=s[i]
    if(!v)return p
    const py=words[i].pinyin,span=v.endMs-v.startMs,t=(ms-v.startMs)/span
    if(t<0)return p
    const onset=1-smooth((t-.05)/.36)
    const next=s[i+1],pause=!next||next.startMs-v.endMs>=75
    const release=pause?smooth((v.endMs-ms)/Math.min(52,.28*span)):1
    const seal=/^[bpm]/.test(py)?1-smooth((t-(py[0]==='m'?.17:.045))/.18):0
    const round=/^(wu|yu|[jqx]u)|[ouüv]/.test(py)?Math.sin(Math.PI*t)**2:0
    const circle=.14*round*(1-seal)*unit(3*p.round)
    const f=release*(1-seal)
    const a=f*(1-circle)
    const tongue=onset*Number(/^(zh|ch|sh|[dtnlr])/.test(py))
    const teeth=onset*Number(/^[fszcjxq]/.test(py))
    return {weight:p.weight,smile:p.smile*a,greeting:p.greeting*a,
      round:p.round*a+.64*circle*f,surprise:p.surprise*a+circle*f,
      shy:unit(p.shy*a+.52*seal*release),tongue:tongue*f,enamel:teeth*f}
  }
}

const tags:Record<string,Reaction>={
  '01':'开心','02':'好奇','03':'期待','04':'开心','05':'惊吓','06':'害羞','07':'困倦','08':'困倦',
  '09':'得意','10':'生气','11':'得意','12':'委屈','13':'期待','14':'好奇','15':'害羞','16':'好奇',
  轻笑:'开心',开心:'开心',亲昵:'期待',轻嗔:'委屈',抗议:'生气',意外:'惊吓',疑惑:'好奇',不舍:'害羞',
  心虚:'害羞',得意:'得意',制止:'生气',招呼:'期待',俏皮:'开心',吃惊:'惊吓',害羞:'害羞',满足:'开心',
  警告:'生气',着急:'生气',嘴软:'害羞',迷糊:'困倦',疑问:'好奇',叹气:'无聊'
}
export const voiceMood=(id:string,style:string)=>tags[style]??tags[id]

export function prosody(e:EmotionFrame,clip:Recording,ms:number,levels:Float32Array|undefined,gain:number){
  const s=clip.syllables
  if(!gain||!s.length)return
  const pitch=levels&&tones.get(levels)
  function at(data:Float32Array|undefined,when:number){
    const i=Math.round(when/10)
    let sum=0
    if(data)for(let k=-6;k<=6;k++)sum+=(7-Math.abs(k))*(data[i+k]??0)
    return sum/49
  }
  const i=s.findIndex(v=>v.endMs>ms),word=s[i]
  // Each syllable keeps its own timing even as the playhead crosses
  // into the next one. Overlap smoothly instead of switching peaks.
  function beat(delay:number,width?:number){
    let a=0
    for(const v of s){
      const dt=ms-delay-v.startMs
      const span=width??(100-30*unit(150/(v.endMs-v.startMs)))
      if(Math.abs(dt)>4*span)continue
      const strength=.24+.5*at(levels,v.startMs+60)+.24*at(pitch,v.startMs+60)
      a+=(1-a)*strength*Math.exp(-((dt/span)**2))
    }
    return a*gain
  }
  const pause=word&&i>0?smooth((ms-s[i-1].endMs)/180)*smooth((word.startMs-ms)/210)*gain:0
  const high=at(pitch,ms+30)*gain,eyes=beat(-56),ears=beat(30),tail=beat(208)
  // Let the head lead a slower weight shift across several syllables.
  const nod=beat(88,185),body=beat(155,285)
  const w=e.w,soft=w.困倦+w.无聊
  e.brow+=.32*high+.24*eyes-.18*pause
  e.gazeX+=.37*pause+.16*eyes*(w.好奇-w.害羞)
  e.gazeY+=.25*pause-.15*high
  e.ear+=.46*ears*(1-soft)+.11*high
  e.spring+=.55*beat(95)*(1-soft)
  e.pitch+=.044*nod+.076*pause+.082*soft-.052*w.得意
  e.tilt+=.115*w.好奇-.058*w.害羞
  e.lean+=.032*body+.024*pause+.043*w.期待-.05*w.惊吓
  e.sway+=.021*body*Math.sin(ms*.005)
  e.wag+=tail*(.27+.38*w.生气)*Math.sin(ms*.008)*(1-soft)
  e.lift+=.34*tail*(1-soft)
}
