import {dialogue,makeTake,replyPicker,type Take,type Tone} from './interactionAudio'
import type {Cue,CompanionMode} from './companion'
import { speechAccent,speechLevels,speechTrack,type Recording } from './articulation'
import { icon } from './icons'

const element=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T
const seconds=(ms:number)=>(ms/1000).toFixed(2)

const source=(clip:Recording)=>clip.url??'./哈基米配音/'+clip.file

// The packaged viewer already contains PCM16 WAVs. Read those bytes directly
// so file-based WebKit does not have to fetch or decode a data URL.
async function voiceBytes(clip:Recording){
  const src=source(clip)
  const prefix='data:audio/wav;base64,'
  if(!src.startsWith(prefix))return (await fetch(src)).arrayBuffer()
  const raw=atob(src.slice(prefix.length))
  const bytes=new Uint8Array(raw.length)
  for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i)
  return bytes.buffer
}

function channel(available:()=>boolean,onFailure:()=>void,level:number){
  let context:AudioContext|undefined,gain:GainNode
  let effectsLevel=level,playingEffect=false
  const currentLevel=()=>playingEffect?effectsLevel:level
  let serial=0,pending=false,enabled=false
  let waking:Promise<boolean>|undefined
  let current:{take:Take,stop:()=>void,elapsed:()=>number,levels:Float32Array}|undefined
  let fallback:HTMLAudioElement|undefined
  const cache=new Map<string,{buffer?:AudioBuffer,levels:Float32Array}>()

  // Start resume within the gesture. A clip may be ready before the audio
  // device, especially on a first launch or after waking the Mac.
  function unlock(){
    if(!enabled)return
    try{
      if(!context||context.state==='closed'){
        context=new AudioContext()
        gain=context.createGain()
        gain.gain.value=currentLevel()
        gain.connect(context.destination)
      }
      const ctx=context
      if(ctx.state==='running'||waking)return
      waking=ctx.resume().then(()=>ctx.state==='running',()=>false)
        .finally(()=>{if(context===ctx)waking=undefined})
    }catch{context=undefined}
  }
  function enable(){
    enabled=true
    unlock()
    return !!context||typeof Audio!=='undefined'
  }
  function stop(){
    serial++
    pending=false
    current?.stop()
    current=undefined
    if(fallback){
      fallback.onended=null
      fallback.pause()
      fallback=undefined
    }
  }
  function disable(){
    enabled=false
    stop()
    waking=undefined
    if(context&&context.state!=='closed')void context.close()
    context=undefined
  }
  async function play(take:Take){
    if(!enabled||current||pending||!available())return
    pending=true
    playingEffect=!take.clip.syllables.length
    if(context)gain.gain.value=currentLevel()
    const id=++serial
    const valid=()=>id===serial&&available()
    unlock()
    const ctx=context
    try{
      let data=cache.get(take.clip.file)
      if(!data||ctx&&!data.buffer){
        const wav=await voiceBytes(take.clip)
        if(!valid())return
        const levels=speechLevels(wav)
        let buffer:AudioBuffer|undefined
        if(ctx){
          if(take.clip.url?.startsWith('data:audio/wav;base64,')){
            const pcm=new Int16Array(wav,44)
            buffer=ctx.createBuffer(1,pcm.length,new DataView(wav).getUint32(24,true))
            const samples=buffer.getChannelData(0)
            for(let i=0;i<pcm.length;i++)samples[i]=pcm[i]/32768
          }else buffer=await ctx.decodeAudioData(wav)
        }
        data={buffer,levels}
        cache.set(take.clip.file,data)
      }
      if(!valid())return
      if(ctx&&ctx.state!=='running'&&waking){
        let timer:ReturnType<typeof setTimeout>|undefined
        try{await Promise.race([waking,new Promise(resolve=>{timer=setTimeout(resolve,1200)})])}
        finally{clearTimeout(timer)}
      }
      if(!valid())return
      if(ctx?.state==='running'&&data.buffer){
        const node=ctx.createBufferSource()
        node.buffer=data.buffer
        node.connect(gain)
        node.onended=()=>{
          node.disconnect()
          if(id===serial)current=undefined
        }
        const started=ctx.currentTime
        node.start(started)
        current={take,levels:data.levels,elapsed:()=>ctx.currentTime-started,
          stop(){node.onended=null;node.stop();node.disconnect()}}
      }else{
        // An interrupted Web Audio device must not permanently mute the viewer.
        const audio=fallback=new Audio(source(take.clip))
        audio.volume=currentLevel()
        audio.onended=()=>{if(id===serial){current=undefined;fallback=undefined}}
        await audio.play()
        if(!valid()||audio.ended){audio.pause();return}
        current={take,levels:data.levels,elapsed:()=>audio.currentTime,stop:()=>audio.pause()}
      }
      return true
    }catch{
      if(id===serial){stop();onFailure()}
    }finally{
      if(id===serial)pending=false
    }
  }
  function sample(){
    if(!current)return
    const {elapsed,take,levels}=current
    const ms=Math.min(take.clip.durationMs,1000*elapsed())
    return {id:take.id,levels,clip:take.clip,ms,pose:take.track(ms,levels),accent:speechAccent(take.id,take.clip,ms),key:take.id+'-'+serial+'-'+ms}
  }
  return {enable,unlock,disable,play,stop,sample,
    volume(value:number,fx=value){
      level=Math.max(0,Math.min(value,1))
      effectsLevel=Math.max(0,Math.min(fx,1))
      if(context)gain.gain.value=currentLevel()
      if(fallback)fallback.volume=currentLevel()
    },
    get busy(){return pending||!!current}}
}

export function idleVoice(available:()=>boolean,onFailure:()=>void,random=Math.random){
  const player=channel(available,onFailure,.35)
  let tone:Tone='软糯',mode:CompanionMode='安静陪伴',extended=false
  const takes=dialogue.filter(line=>['02','04','06','07'].includes(line.id)).map(line=>makeTake(line,1))
  const recent:string[]=[]
  const daily=dialogue.filter(line=>line.id.startsWith('touch')&&Number(line.id.slice(5))>=65)
  async function start(){
    if(player.busy||tone==='仅猫声')return
    const v=Number(tone==='软糯'||tone==='自动'&&(mode==='安静陪伴'||mode==='困倦'))
    const choices=extended&&daily.length>5?daily.filter(l=>!recent.includes(l.id)).map(l=>makeTake(l,v)):
      takes.filter(t=>t.id!==recent.at(-1))
    const take=choices[Math.floor(random()*choices.length)]
    if(await player.play(take)){recent.push(take.id);if(recent.length>5)recent.shift()}
  }
  return {enable:player.enable,unlock:player.unlock,disable:player.disable,volume:player.volume,start,stop:player.stop,sample:player.sample,
    configure(next:Tone,style:CompanionMode){tone=next;mode=style;extended=true},
    get busy(){return player.busy}}
}

export function interactionVoice(available:()=>boolean,onFailure:()=>void,defaultOn=false){
  const player=channel(available,onFailure,.65)
  const choose=replyPicker()
  let enabled=defaultOn,next=0
  let delayed:{take:Take,at:number}|undefined
  function stop(){delayed=undefined;player.stop()}
  return {
    unlock(){if(enabled)player.enable()},
    enable(){enabled=true;return player.enable()},
    disable(){enabled=false;next=0;delayed=undefined;player.disable()},
    stop,volume:player.volume,sample:player.sample,
    get enabled(){return enabled},get busy(){return !!delayed||player.busy},
    advance(t:number){
      if(!delayed||t<delayed.at)return
      const {take}=delayed
      delayed=undefined
      return player.play(take)
    },
    async audition(take:Take){
      if(!enabled||!available())return
      player.enable();stop()
      return player.play(take)
    },
    async react(cue:Cue,mode:CompanionMode,tone:Tone,automatic:boolean,time:number){
      // User touches and explicit previews bypass idle chatter throttling.
      if(!enabled||!available()||automatic&&(time<next||player.busy))return
      const take=choose(cue,mode,tone)
      if(!take)return
      player.enable()
      stop()
      // Cue impact sounds against the visible pose. Never leave a browser
      // timer running after the user has interrupted the action.
      const at=take.id==='sneeze'?.765:take.id==='pad'&&cue.kind==='击掌'?.84:
        take.id==='step'&&cue.kind==='跺脚'?.93:0
      if(at){delayed={take,at};return}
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
  lines.forEach((item,i)=>{
    const label=item.clips.length===1?'〔'+item.clips[0].style+'〕':''
    line.add(new Option(String(i+1).padStart(2,'0')+'　'+label+item.text,item.id))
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
    element('voice-index').textContent=String(index+1).padStart(2,'0')+' / '+String(lines.length).padStart(2,'0')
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
