import type {Vector3} from 'three'
import {icon} from './icons'
import catalog from '../assets/Shapeweld/catalog.json'

type Item=typeof catalog[number]
type Host={
  selecting:()=>void, start:()=>void, pause:(value:boolean)=>void, paused:()=>boolean,
  invalidate:()=>void, notify:(message:string)=>void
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
  let time=0,ended=false,dirty=false
  function show(open:boolean){
    panel.hidden=!open
    toggle.setAttribute('aria-expanded',String(open))
    document.body.classList.toggle('library-open',open)
    host.invalidate()
  }
  function updatePlay(){
    const playing=!!active&&!host.paused()&&!ended
    const label=playing?'暂停动作':ended?'重播动作':'播放动作'
    play.title=label+' (P)'
    play.setAttribute('aria-label',label)
    play.innerHTML=icon(playing?'pause':'play')
    toggle.classList.toggle('has-clip',!!active)
    panel.classList.toggle('playing',playing)
    stop.disabled=seek.disabled=!active
    current.textContent=active?.name??'选择动作'
    for(const b of list.querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.dataset.clip===active?.id))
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
    for(const tab of groups.querySelectorAll('button'))tab.setAttribute('aria-pressed',String(tab.textContent===value))
    for(const row of list.querySelectorAll('button'))row.hidden=row.dataset.group!==group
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
  // Animation data already lives in the native PC asset. Both display
  // modes share this clock, including pause, scrubbing and clip changes.
  function choose(item:Item){
    host.selecting()
    active=item;time=0;dirty=true;ended=false
    if(group!==item.group)category(item.group)
    if(!panel.hidden)list.querySelector<HTMLElement>('[data-clip="'+item.id+'"]')?.scrollIntoView({block:'nearest'})
    host.start()
    updatePlay();readout()
  }
  function adjacent(n:number){
    const index=active?catalog.indexOf(active):catalog.findIndex(a=>a.group===group)
    return catalog[(index+n+catalog.length)%catalog.length]
  }
  function clear(){
    active=undefined;time=0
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
  seek.oninput=()=>{
    if(!active)return
    time=active.seconds*Number(seek.value)/1000
    dirty=true;ended=false
    readout();updatePlay();host.invalidate()
  }
  category(group);updatePlay();readout()
  function after(dt:number){
    const advance=dirty?0:dt
    dirty=false
    if(!active||ended)return
    time+=advance*Number(speed.value)
    if(time>=active.seconds){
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
  return {show,clear,after,updatePlay,togglePlay,refit,playClip,
    get open(){return !panel.hidden},
    get playback(){return active?{id:active.id,time}:undefined},
    get active(){return !!active},
    get moving(){return !!active},
    get dirty(){return dirty},
    get framing(){
      if(active?.id==='Male_Run2Flip')return 1.38
      if(active?.id==='Backflip')return 1.18
      if(active?.group==='舞蹈'||active?.id==='Happy')return 1.12
      return 1
    }}
}
