import { Group, MathUtils, Quaternion, Vector3 } from 'three'
import { decode } from './buffers'
import { icon } from './icons'
import { decodeVrma } from './vrmaClip'
import { vrmaRig } from './vrmaRig'
import catalog from '../assets/Shapeweld/catalog.json'

type Item=typeof catalog[number]&{packed?:string}
type Clip=ReturnType<typeof decodeVrma>
type Frame=ReturnType<Clip['sample']>
type Host={
  start:()=>void, pause:(value:boolean)=>void, paused:()=>boolean,
  invalidate:()=>void, notify:(message:string)=>void
}

// These clips have matching starts and ends. Keep their original cadence.
const closedLoops=new Set(['Standard_Walk','Backflip','Bboy_Uprock','Male_Breakdance',
  'Male_WaveDance','samba_dancing','Bashful','Happy','Male_Idle','Male_HappyIdle','Catwalk_Idle'])
const cache=new Map<string,Clip>()
async function load(item:Item){
  const hit=cache.get(item.id)
  if(hit)return hit
  let raw:ArrayBuffer
  if(item.packed)raw=decode(item.packed)
  else {
    const response=await fetch('./assets/Shapeweld/'+item.id+'.vrma')
    if(!response.ok)throw Error('Missing '+item.id+'.vrma')
    raw=await response.arrayBuffer()
  }
  const data=decodeVrma(raw)
  if(Math.abs(data.duration-item.seconds)>.002)throw Error('Unexpected duration for '+item.id)
  if(cache.size>=4)cache.delete(cache.keys().next().value!)
  cache.set(item.id,data)
  return data
}

// Keep root travel inside the turntable, with full range for small shifts.
// Height is handled separately by the retargeter's boot contacts.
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

function frameCopy():Frame {
  return {pose:Object.create(null),hipsDelta:new Vector3()}
}
function copyFrame(to:Frame,from:Frame){
  to.hipsDelta.copy(from.hipsDelta)
  for(const [key,q] of Object.entries(from.pose))(to.pose[key]??=new Quaternion()).copy(q)
}
const $=<E extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as E
const button=(id:string)=>$<HTMLButtonElement>(id)
const format=(seconds:number)=>seconds.toFixed(1)+'s'
const smooth=(n:number)=>MathUtils.smoothstep(n,0,1)

export function shapeweld(host:Host){
  const panel=$('library-panel'),toggle=button('library')
  const groups=$('clip-groups'),list=$('clip-list'),play=button('clip-play'),stop=button('clip-stop')
  const seek=$<HTMLInputElement>('clip-seek'),speed=$<HTMLSelectElement>('clip-speed')
  const mode=$<HTMLSelectElement>('clip-mode'),current=$('clip-current'),clock=$('clip-time')
  let group='问候',active:Item|undefined,clip:Clip|undefined,request=0
  let time=0,fade=0,blend=0,blendLength=.26,ended=false,dirty=false,rendered=false
  const sampled=frameCopy(),prior=frameCopy()
  let rig:ReturnType<typeof vrmaRig>
  let restore:(()=>void)|undefined,save:()=>void
  // Put the exact procedural transforms back before the next base tick, so
  // seeking, rapid switches and repeated playback cannot accumulate rotations.
  function bind(model:Group){
    rig=vrmaRig(model)
    const joints:{save:()=>void,restore:()=>void}[]=[]
    model.traverse(obj=>{
      if(obj.type!=='Bone'&&!obj.name.startsWith('星坠.'))return
      const pos=obj.position.clone(),rot=obj.quaternion.clone()
      joints.push({save(){pos.copy(obj.position);rot.copy(obj.quaternion)},
        restore(){obj.position.copy(pos);obj.quaternion.copy(rot)}})
    })
    const reset=()=>{for(const j of joints)j.restore();rig(sampled.pose,sampled.hipsDelta,0)}
    save=()=>{for(const j of joints)j.save();restore=reset}
  }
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
    const total=clip?.duration??0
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
  function transition(seconds:number){
    if(!rendered){blend=0;return}
    copyFrame(prior,sampled)
    blend=blendLength=seconds
  }
  async function choose(item:Item){
    const id=++request
    try{
      const data=await load(item)
      if(id!==request)return
      transition(.26)
      active=item;clip=data;time=0;dirty=true;ended=false
      if(group!==item.group)category(item.group)
      if(!panel.hidden)list.querySelector<HTMLElement>('[data-clip="'+item.id+'"]')?.scrollIntoView({block:'nearest'})
      host.start()
      updatePlay();readout()
    }catch(error){
      if(id!==request)return
      console.error(error)
      host.notify('未能读取「'+item.name+'」动作')
    }
  }
  function adjacent(n:number){
    const index=active?catalog.indexOf(active):catalog.findIndex(a=>a.group===group)
    return catalog[(index+n+catalog.length)%catalog.length]
  }
  function clear(immediate=false){
    ++request
    active=undefined;clip=undefined;time=0;blend=0;ended=false
    if(immediate){fade=0;rendered=false}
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
    if(!clip)return
    time=clip.duration*Number(seek.value)/1000
    dirty=true;fade=1;blend=0;ended=false
    readout();updatePlay();host.invalidate()
  }
  category(group);updatePlay();readout()
  function before(){
    restore?.();restore=undefined
  }
  function after(dt:number){
    const advance=dirty?0:dt
    dirty=false
    if(!clip&&!fade){rendered=false;return}
    if(clip&&active){
      if(!ended)time+=advance*Number(speed.value)
      if(time>=clip.duration&&!ended){
        if(mode.value==='loop'){
          time%=clip.duration
          // A genuine walk cycle already shares its end pose. Avoid slowing
          // the planted foot at the seam. Blend clips with distinct endpoints.
          if(!closedLoops.has(active.id))transition(.24)
        }else{
          time=clip.duration;ended=true;updatePlay()
          if(mode.value==='all')void choose(adjacent(1))
        }
      }
      const frame=clip.sample(time)
      copyFrame(sampled,frame)
      stageOffset(sampled.hipsDelta,frame.hipsDelta)
      if(blend>0){
        blend=Math.max(0,blend-advance)
        const w=smooth(blend/blendLength)
        for(const key in sampled.pose)sampled.pose[key].slerp(prior.pose[key],w)
        sampled.hipsDelta.lerp(prior.hipsDelta,w)
      }
      readout()
    }
    fade=MathUtils.clamp(fade+(clip?1:-1)*dt/.28,0,1)
    if(fade>0){
      save()
      rig(sampled.pose,sampled.hipsDelta,smooth(fade))
      rendered=true
    }else rendered=false
  }
  // Changing footwear while paused changes both the contact surface and
  // the toe DOFs. Re-evaluate the current sample without advancing the clock.
  function refit(){
    if(rendered&&host.paused())dirty=true
  }
  return {bind,show,clear,before,after,updatePlay,togglePlay,refit,
    get open(){return !panel.hidden},
    get active(){return !!active},
    get moving(){return !!clip||fade>0},
    get dirty(){return dirty},
    get framing(){
      if(active?.id==='Male_Run2Flip')return 1.38
      if(active?.id==='Backflip')return 1.18
      if(active?.group==='舞蹈'||active?.id==='Happy')return 1.12
      return 1
    }}
}
