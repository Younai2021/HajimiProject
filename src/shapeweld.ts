import type {Vector3} from 'three'
import {libraryAudio} from './libraryAudio'
import {icon} from './icons'
import {decodeVrma} from './vrmaClip'
import catalog from '../assets/Shapeweld/catalog.json'

type Item=typeof catalog[number]&{external?:ReturnType<typeof decodeVrma>}
type Host={
  selecting:()=>void, start:()=>void, pause:(value:boolean)=>void, paused:()=>boolean,
  canSpeak:()=>boolean, invalidate:()=>void, notify:(message:string)=>void
}

// Retained for the historical VRMA comparison tool and its test fixtures.
export function stageOffset(target:Vector3,delta:Vector3){
  target.copy(delta)
  const r=Math.hypot(delta.x,delta.z)
  if(r>.14){
    const f=(.14+.17*Math.tanh((r-.14)/.17))/r
    target.x*=f
    target.z*=f
  }
  return target
}

const $=<E extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as E
const button=(id:string)=>$<HTMLButtonElement>(id)
const format=(seconds:number)=>seconds.toFixed(1)+'s'


export function shapeweld(host:Host){
  const panel=$('library-panel'),toggle=button('library')
  const groups=$('clip-groups'),list=$('clip-list'),play=button('clip-play'),stop=button('clip-stop')
  const seek=$<HTMLInputElement>('clip-seek'),speed=$<HTMLSelectElement>('clip-speed')
  const mode=$<HTMLSelectElement>('clip-mode'),current=$('clip-current'),clock=$('clip-time')
  let group='问候',active:Item|undefined
  let time=0,ended=false,dirty=false,seeking=false,scrubbing=false,request=0
  const items:Item[]=[...catalog]
  const expression=button('clip-expression'),sound=button('clip-sound')
  const audio=libraryAudio($<HTMLAudioElement>('clip-audio'),()=>{
    resetSound()
    host.notify('声音加载失败，动作将静音继续')
  })
  function resetSound(){
    sound.setAttribute('aria-pressed','false')
    silence()
  }
  function silence(){
    audio.stop()
    refit()
    host.invalidate()
  }
  function selectSound(){
    if(active&&sound.getAttribute('aria-pressed')==='true'&&host.canSpeak())audio.select(active.id)
    else audio.stop()
  }
  function syncSound(jump=false){
    audio.sync(time,!!active&&!host.paused()&&!ended&&!scrubbing,Number(speed.value),jump)
  }
  sound.onclick=()=>{
    if(sound.getAttribute('aria-pressed')==='true'){resetSound();return}
    sound.setAttribute('aria-pressed','true')
    selectSound()
    syncSound()
    refit()
    host.invalidate()
    host.notify(host.canSpeak()?'动作声音已开启，循环只播第一遍。再点动作可重听':'手动配音优先，收起配音面板后再点动作可试听')
  }
  speed.onchange=()=>syncSound()
  const file=$<HTMLInputElement>('clip-file')
  function show(open:boolean){
    panel.hidden=!open
    toggle.setAttribute('aria-expanded',String(open))
    document.body.classList.toggle('library-open',open)
    host.invalidate()
  }
  function updatePlay(jump=false){
    const playing=!!active&&!host.paused()&&!ended
    syncSound(jump)
    const label=playing?'暂停动作':ended?'重播动作':'播放动作'
    play.title=label+' (P)'
    play.setAttribute('aria-label',label)
    play.innerHTML=icon(playing?'pause':'play')
    toggle.classList.toggle('has-clip',!!active)
    panel.classList.toggle('playing',playing)
    stop.disabled=seek.disabled=!active
    current.textContent=active?.name??'选择动作'
    for(const b of list.querySelectorAll<HTMLButtonElement>('button[data-clip]'))b.setAttribute('aria-pressed',String(b.dataset.clip===active?.id))
  }
  function readout(){
    const total=active?.seconds??0
    const s=total?format(time)+' / '+format(total):''
    if(clock.textContent!==s){clock.textContent=s;seek.setAttribute("aria-valuetext",s)}
    seek.value=total?String(Math.round(time/total*1000)):'0'
    seek.style.setProperty('--fill',Number(seek.value)/10+'%')
  }
  function category(value:string){
    group=value
    sound.hidden=expression.hidden=group!=='问候'&&group!=='反应'
    for(const tab of groups.querySelectorAll('button'))tab.setAttribute('aria-pressed',String(tab.textContent===value))
    for(const row of list.querySelectorAll<HTMLButtonElement>('button[data-group]'))row.hidden=row.dataset.group!==group
    list.scrollTop=0
  }
  for(const name of new Set(catalog.map(item=>item.group))){
    const b=document.createElement('button')
    b.textContent=name;b.onclick=()=>category(name);groups.append(b)
  }
  for(const item of catalog){
    const b=document.createElement('button')
    b.dataset.clip=item.id;b.dataset.group=item.group;b.title=item.name+' · '+item.id
    b.innerHTML='<span>'+item.name+'</span><small>'+format(item.seconds)+'</small>'+icon('play')
    b.onclick=()=>choose(item);list.append(b)
  }
  // Keep a single session-only slot beside the baked library. Nothing
  // from a local file is inserted as markup, fetched or persisted.
  async function load(source:File){
    const token=++request
    if(!/\.vrma$/i.test(source.name)||source.size>32*1024*1024){
      host.notify('请选择 32 MB 以内的 .vrma 动作文件')
      return
    }
    try{
      const buffer=await source.arrayBuffer()
      if(token!==request)return
      const external=decodeVrma(buffer)
      if(!(external.duration>0))throw Error('空动作')
      const item:Item={id:'local',name:source.name.replace(/\.vrma$/i,'')||'本地动作',
        seconds:external.duration,group,external}
      items[catalog.length]=item
      const row=document.createElement('button'),name=document.createElement('span')
      name.textContent=item.name
      row.append(name)
      row.title=source.name+' · '+format(item.seconds)
      row.dataset.clip=item.id
      row.onclick=()=>choose(item)
      list.querySelector('[data-clip="local"]')?.remove()
      $('clip-tools').after(row)
      choose(item)
      host.notify('已载入本地动作 · '+format(item.seconds))
    }catch{
      if(token===request)host.notify('无法读取该 VRMA，请检查人形骨骼和关键帧')
    }
  }
  button('clip-import').onclick=()=>file.click()
  file.onchange=()=>{
    const source=file.files?.[0]
    file.value=''
    if(source)void load(source)
  }
  panel.ondragover=e=>e.preventDefault()
  panel.ondrop=e=>{
    e.preventDefault()
    const source=e.dataTransfer?.files[0]
    if(source)void load(source)
  }
  function choose(item:Item){
    request++
    host.selecting()
    active=item;time=0;dirty=true;ended=seeking=scrubbing=false
    if(!item.external&&group!==item.group)category(item.group)
    if(!panel.hidden)list.querySelector<HTMLElement>('[data-clip="'+item.id+'"]')?.scrollIntoView({block:'nearest'})
    selectSound()
    host.start()
    updatePlay();readout()
  }
  function adjacent(n:number){
    const index=active?items.indexOf(active):items.findIndex(a=>a.group===group)
    return items[(index+n+items.length)%items.length]
  }
  function clear(){
    audio.stop()
    request++;active=undefined;time=0;seeking=scrubbing=false
    dirty=true;updatePlay();readout();host.invalidate()
  }
  button('library-close').onclick=()=>{show(false);toggle.focus({preventScroll:true})}
  button('clip-prev').onclick=()=>choose(adjacent(-1))
  button('clip-next').onclick=()=>choose(adjacent(1))
  stop.onclick=()=>{clear();host.start()}
  function togglePlay(){
    if(!active||ended)choose(active??adjacent(0))
    else host.pause(!host.paused())
  }
  play.onclick=togglePlay
  mode.onchange=()=>{
    if(active&&ended&&mode.value!=='once')void choose(mode.value==='all'?adjacent(1):active)
  }
  seek.onpointerdown=event=>{
    if(!active)return
    seek.setPointerCapture(event.pointerId)
    scrubbing=true
    syncSound()
  }
  seek.onlostpointercapture=()=>{
    scrubbing=false
    syncSound()
  }
  seek.oninput=()=>{
    if(!active)return
    time=active.seconds*Number(seek.value)/1000
    dirty=seeking=true;ended=false
    readout();updatePlay(true);host.invalidate()
  }
  category(group);updatePlay();readout()
  function after(dt:number){
    const advance=dirty||scrubbing?0:dt
    dirty=seeking=false
    if(!active||ended)return
    time=audio.advance(time,advance*Number(speed.value))
    if(time>=active.seconds){
      audio.stop()
      if(mode.value==='loop')time%=active.seconds
      else{
        time=active.seconds;ended=true;updatePlay()
        if(mode.value==='all')choose(adjacent(1))
      }
    }
    readout()
  }
  // Refit attachments at the current sample without advancing the clock.
  function refit(){
    if(host.paused())dirty=true
  }
  function playClip(id:string){
    const item=catalog.find(entry=>entry.id===id)
    if(item)void choose(item)
  }
  return {show,clear,after,updatePlay,togglePlay,refit,playClip,silence,resetSound,
    get soundPose(){return audio.pose(time)},
    get open(){return !panel.hidden},
    get playback(){return active?{id:active.id,time,external:active.external}:undefined},
    get seeking(){return seeking},
    get active(){return !!active},
    get moving(){return !!active},
    get dirty(){return dirty},
    get framing(){
      if(active?.external)return Math.min(1.72,1.05+.55*active.external.maxRise)
      if(active?.id==='Male_Run2Flip')return 1.38
      if(active?.id==='Backflip')return 1.18
      if(active?.group==='舞蹈'||active?.id==='Happy')return 1.12
      return 1
    }}
}
