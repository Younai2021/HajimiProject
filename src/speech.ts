import {dialogue,makeTake,replyPicker,type Take,type Tone} from './interactionAudio'
import type {Cue,CompanionMode} from './companion'
import { speechAccent,speechLevels,speechTrack,type Recording } from './articulation'
import { icon } from './icons'

const element=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T
const seconds=(ms:number)=>(ms/1000).toFixed(2)

const source=(clip:Recording)=>clip.url??'./哈基米配音/'+clip.file

// Keep manual selection, transport and playback rate independent. Unlock
// Web Audio on the switch click, not on the later random playback frame.
function channel(available:()=>boolean,onFailure:()=>void,level:number){
  let context:AudioContext|undefined,gain:GainNode
  let serial=0,pending=false
  let current:{take:Take,node:AudioBufferSourceNode,started:number,levels:Float32Array}|undefined
  const cache=new Map<string,{buffer:AudioBuffer,levels:Float32Array}>()
  function enable(){
    try{
      if(!context){
        context=new AudioContext()
        gain=context.createGain()
        gain.gain.value=level
        gain.connect(context.destination)
      }
      const ctx=context
      void ctx.resume().catch(()=>{if(context===ctx)onFailure()})
      return true
    }catch{return false}
  }
  function stop(){
    serial++
    pending=false
    if(current){
      current.node.onended=null
      current.node.stop()
      current.node.disconnect()
      current=undefined
    }
  }
  function disable(){
    stop()
    void context?.close()
    context=undefined
  }
  async function play(take:Take){
    const ctx=context
    if(!ctx||current||pending||!available())return
    pending=true
    const id=++serial
    try{
      let data=cache.get(take.clip.file)
      if(!data){
        const response=await fetch(source(take.clip))
        const wav=await response.arrayBuffer()
        const levels=speechLevels(wav),buffer=await ctx.decodeAudioData(wav)
        data={buffer,levels}
        cache.set(take.clip.file,data)
      }
      // A manual action may have taken over during fetch or decoding.
      if(id!==serial)return
      pending=false
      if(!available())return
      if(ctx.state!=='running'){onFailure();return}
      const node=ctx.createBufferSource()
      node.buffer=data.buffer
      node.connect(gain)
      node.onended=()=>{
        node.disconnect()
        if(id===serial)current=undefined
      }
      const started=ctx.currentTime
      node.start(started)
      current={take,node,started,levels:data.levels}
      return true
    }catch{
      if(id===serial){stop();onFailure()}
    }
  }
  function sample(){
    if(!current||!context)return
    const {started,take,levels}=current
    const ms=Math.min(take.clip.durationMs,1000*(context.currentTime-started))
    return {id:take.id,levels,clip:take.clip,ms,pose:take.track(ms,levels),accent:speechAccent(take.id,take.clip,ms),key:take.id+'-'+serial+'-'+ms}
  }
  return {enable,disable,play,stop,sample,
    volume(value:number){
      level=Math.max(0,Math.min(value,1))
      if(context)gain.gain.value=level
    },
    get busy(){return pending||!!current}}
}

export function idleVoice(available:()=>boolean,onFailure:()=>void,random=Math.random){
  const player=channel(available,onFailure,.35)
  const takes=dialogue.filter(line=>['02','04','06','07'].includes(line.id)).map(line=>makeTake(line,1))
  let last=''
  async function start(){
    if(player.busy)return
    const choices=takes.filter(t=>t.id!==last)
    const take=choices[Math.floor(random()*choices.length)]
    if(await player.play(take))last=take.id
  }
  return {enable:player.enable,disable:player.disable,start,stop:player.stop,sample:player.sample,
    get busy(){return player.busy}}
}

export function interactionVoice(available:()=>boolean,onFailure:()=>void){
  const player=channel(available,onFailure,.65)
  const choose=replyPicker()
  let enabled=false,next=0
  return {
    enable(){enabled=player.enable();return enabled},
    disable(){enabled=false;next=0;player.disable()},
    stop:player.stop,volume:player.volume,sample:player.sample,
    get enabled(){return enabled},get busy(){return player.busy},
    async react(cue:Cue,mode:CompanionMode,tone:Tone,automatic:boolean,time:number){
      // User touches and explicit previews bypass idle chatter throttling.
      if(!enabled||!available()||automatic&&(time<next||player.busy))return
      const take=choose(cue,mode,tone)
      if(!take)return
      player.stop()
      if(await player.play(take))next=time+24
    }
  }
}

export function speechPlayer(notify:(text:string)=>void,idleFailure:()=>void){
  const panel=element('speech'),trigger=element('voice')
  const audio=element<HTMLAudioElement>('voice-audio')
  const play=element<HTMLButtonElement>('voice-play')
  const rate=element<HTMLSelectElement>('voice-rate'),mode=element<HTMLSelectElement>('voice-mode')
  const line=element<HTMLSelectElement>('voice-line'),words=element('voice-words')
  const seek=element<HTMLInputElement>('voice-seek'),clock=element('voice-time')
  const styles=[...panel.querySelectorAll<HTMLButtonElement>('[data-style]')]
  const emotion=element('voice-emotion')
  const lines=dialogue
  let index=0,style=0,serial=0,drawn=-1,lit=-1,fromDrag=false,active=false
  let clip:Recording,track:ReturnType<typeof speechTrack>,letters:HTMLSpanElement[]=[]
  const levels=new Map<string,Float32Array>()
  // Some media backends expose ended before paused at a track boundary.
  const isPlaying=()=>!audio.paused&&!audio.ended
  const idle=idleVoice(()=>panel.hidden&&!isPlaying()&&!document.hidden,idleFailure)
  lines.forEach(item=>{
    const label=item.clips.length===1?'〔'+item.clips[0].style+'〕':''
    line.add(new Option(item.id+'　'+label+item.text,item.id))
  })

  function update(ms:number){
    const now=Math.round(ms)
    if(drawn===now)return
    drawn=now
    const which=clip.syllables.findIndex(s=>ms>=s.startMs&&ms<s.endMs)
    if(lit!==which){
      letters[lit]?.classList.remove('spoken')
      letters[which]?.classList.add('spoken')
      lit=which
    }
    seek.value=String(now)
    seek.style.setProperty('--elapsed',100*ms/clip.durationMs+'%')
    const time=seconds(ms)+' / '+seconds(clip.durationMs)
    if(clock.textContent!==time)clock.textContent=time
    seek.setAttribute('aria-valuetext',time+' 秒')
  }
  function button(){
    const playing=isPlaying()
    play.innerHTML=icon(playing?'pause':'play')
    const text=playing?'暂停台词':'播放台词'
    play.setAttribute('aria-label',text)
    play.title=text+' (V)'
  }
  function failed(){
    active=false
    audio.pause()
    update(0)
    button()
    notify('无法播放这条配音，请重新选择台词。')
  }
  function start(){
    if(panel.hidden)return
    if(audio.ended||audio.currentTime*1000>=clip.durationMs-.5)audio.currentTime=0
    active=true
    const selected=serial
    audio.playbackRate=Number(rate.value)
    audio.play().catch((error:DOMException)=>{
      if(selected!==serial||error.name==='AbortError')return
      if(error.name==='NotAllowedError')notify('请点播放按钮开始配音。')
      else failed()
    })
    button()
  }
  function toggle(){
    if(isPlaying())pause()
    else start()
  }
  function pause(){
    audio.pause()
    if(active)update(audio.currentTime*1000)
    button()
  }
  function select(i:number,v=style,playNow=isPlaying()){
    serial++
    fromDrag=active=false
    audio.pause()
    index=(i+lines.length)%lines.length
    style=v
    const item=lines[index]
    line.selectedIndex=index
    // A character-specific reading has a single performance. Remember the
    // user's previous choice for the next line with two readings.
    const single=item.clips.length===1
    const take=makeTake(item,single?0:style)
    clip=take.clip
    track=take.track
    element('voice-index').textContent=item.id+' / '+String(lines.length).padStart(2,'0')
    emotion.hidden=!single
    emotion.textContent=single?clip.style:''
    styles.forEach((el,k)=>{
      el.hidden=single
      el.setAttribute('aria-pressed',String(k===style))
    })
    words.replaceChildren()
    letters=[]
    for(const ch of item.text){
      const span=document.createElement('span')
      span.textContent=ch
      words.append(span)
      if(clip.syllables[letters.length]?.char===ch)letters.push(span)
    }
    lit=drawn=-1
    seek.max=String(Math.ceil(clip.durationMs))
    update(0)
    const src=source(clip)
    audio.src=src
    audio.defaultPlaybackRate=audio.playbackRate=Number(rate.value)
    // Analyze this take only once. Playback never has to wait for analysis.
    const file=clip.file
    if(!levels.has(file)){
      fetch(src).then(r=>r.arrayBuffer()).then(buf=>levels.set(file,speechLevels(buf)))
        .catch(()=>{ /* Keep phonetic motion if the amplitude track is unavailable. */ })
    }
    button()
    if(playNow)start()
  }

  audio.onplay=button
  audio.onpause=()=>{
    if(active&&audio.paused)update(audio.currentTime*1000)
    button()
  }
  audio.onerror=failed
  audio.onended=()=>{
    if(panel.hidden||!audio.ended)return
    if(mode.value==='loop')start()
    else if(mode.value==='all'&&index+1<lines.length)select(index+1,style,true)
    else {active=false;audio.pause();update(clip.durationMs);button()}
  }
  play.onclick=toggle
  element('voice-next').onclick=()=>select(index+1)
  element('voice-prev').onclick=()=>select(index-1)
  line.onchange=()=>select(line.selectedIndex)
  rate.onchange=()=>{audio.defaultPlaybackRate=audio.playbackRate=Number(rate.value)}
  styles.forEach((el,v)=>el.onclick=()=>{if(v!==style)select(index,v)})
  seek.onpointerdown=e=>{
    if(e.button!==0)return
    fromDrag=isPlaying()
    if(fromDrag)pause()
    seek.setPointerCapture(e.pointerId)
  }
  seek.oninput=()=>{
    const ms=Math.min(clip.durationMs,seek.valueAsNumber)
    active=true
    audio.currentTime=ms/1000
    update(ms)
  }
  seek.onlostpointercapture=()=>{
    if(fromDrag&&audio.currentTime*1000<clip.durationMs-.5)start()
    fromDrag=false
  }
  function show(open:boolean){
    idle.stop()
    if(open===!panel.hidden)return
    panel.hidden=!open
    trigger.setAttribute('aria-expanded',String(open))
    if(open)select(index,style,false)
    else {
      serial++
      active=fromDrag=false
      audio.pause()
    }
  }
  return {
    show,toggle,idle,
    get open(){return !panel.hidden},
    get playing(){return idle.busy||isPlaying()},
    pause(){idle.stop();fromDrag=false;pause()},
    sample(){
      if(panel.hidden)return idle.sample()
      if(!active)return
      const ms=Math.min(clip.durationMs,audio.currentTime*1000)
      update(ms)
      return {id:line.value,levels:levels.get(clip.file),clip,ms,pose:track(ms,levels.get(clip.file)),accent:speechAccent(line.value,clip,ms),key:serial+'-'+ms}
    }
  }
}
