import bank from '../哈基米配音/manifest.json'
import { speechAccent,speechLevels,speechTrack,type Recording } from './articulation'
import { icon } from './icons'

const element=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T
const seconds=(ms:number)=>(ms/1000).toFixed(2)

export function speechPlayer(notify:(text:string)=>void){
  const panel=element('speech'),trigger=element('voice')
  const audio=element<HTMLAudioElement>('voice-audio')
  const play=element<HTMLButtonElement>('voice-play')
  const rate=element<HTMLSelectElement>('voice-rate'),mode=element<HTMLSelectElement>('voice-mode')
  const line=element<HTMLSelectElement>('voice-line'),words=element('voice-words')
  const seek=element<HTMLInputElement>('voice-seek'),clock=element('voice-time')
  const styles=[...panel.querySelectorAll<HTMLButtonElement>('[data-style]')]
  const lines=bank.lines
  let index=0,style=0,serial=0,drawn=-1,lit=-1,fromDrag=false,active=false
  let clip:Recording,track:ReturnType<typeof speechTrack>,letters:HTMLSpanElement[]=[]
  const levels=new Map<string,Float32Array>()
  // Some media backends expose ended before paused at a track boundary.
  const isPlaying=()=>!audio.paused&&!audio.ended
  lines.forEach(item=>line.add(new Option(item.id+'　'+item.text,item.id)))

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
    clip=item.clips[style]
    track=speechTrack(clip)
    element('voice-index').textContent=item.id+' / '+String(lines.length).padStart(2,'0')
    styles.forEach((el,k)=>el.setAttribute('aria-pressed',String(k===style)))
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
    const src=clip.url??'./哈基米配音/'+clip.file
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
    show,toggle,
    get open(){return !panel.hidden},
    get playing(){return isPlaying()},
    pause(){fromDrag=false;pause()},
    sample(){
      if(!active||panel.hidden)return
      const ms=Math.min(clip.durationMs,audio.currentTime*1000)
      update(ms)
      return {pose:track(ms,levels.get(clip.file)),accent:speechAccent(line.value,clip,ms),key:serial+'-'+ms}
    }
  }
}
