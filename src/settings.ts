import type {Tone} from './interactionAudio'
import {version} from '../package.json'
import {modes,type CompanionMode} from './companion'

const storageKey='hajimi.interaction.v2'
type Preferences={
  mode:CompanionMode
  touch:boolean
  voice:boolean
  replies:boolean
  interval:string
  tone:Tone
  volume:number
  effects:number
}
export function compareRelease(tag:unknown,current=version){
  function parts(input:unknown){
    if(typeof input!=='string'||!/^v?\d+\.\d+\.\d+$/.test(input))throw Error('Invalid version')
    return input.replace(/^v/,'').split('.').map(Number)
  }
  const latest=parts(tag),installed=parts(current)
  for(let i=0;i<3;i++)if(latest[i]!==installed[i])return Math.sign(latest[i]-installed[i])
  return 0
}

export async function checkRelease(){
  const controller=new AbortController()
  const timeout=setTimeout(()=>controller.abort(),9000)
  try{
    const result=await fetch('https://api.github.com/repos/Younai2021/HajimiProject/releases/latest',{
      signal:controller.signal,credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store'
    })
    if(result.status===403||result.status===429)return '请求受限，请稍后再试'
    if(!result.ok)throw Error('Release unavailable')
    const {tag_name:tag}=await result.json()
    const order=compareRelease(tag)
    if(order>0)return '发现新版本 '+tag
    return order===0?'已是最新版本':'当前版本高于已发布版本'
  }catch{
    return '无法检查更新，请检查网络或稍后重试'
  }finally{clearTimeout(timeout)}
}

export function settingsPanel(onChange:(key:keyof Preferences)=>void,onFollow:(value:boolean)=>void){
  const get=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T
  const panel=get('settings-panel'),button=get('settings')
  const mode=get<HTMLSelectElement>('pref-mode'),interval=get<HTMLSelectElement>('pref-interval')
  const touch=get<HTMLInputElement>('pref-touch'),voice=get<HTMLInputElement>('pref-voice')
  const replies=get<HTMLInputElement>('pref-replies'),volume=get<HTMLInputElement>('pref-volume')
  const effects=get<HTMLInputElement>('pref-effects')
  const tone=get<HTMLSelectElement>('interaction-tone')
  const look=get<HTMLInputElement>('pref-look')
  for(const style of modes)mode.add(new Option(style,style))
  const prefs:Preferences={mode:'活泼好动',touch:true,voice:true,replies:true,interval:'30',tone:'自动',volume:65,effects:55}
  try{
    // v1 wrote muted preferences on transient audio failures. Restore sound
    // once while retaining the previous interaction style, volume and touch.
    const current=localStorage.getItem(storageKey)
    const saved=JSON.parse(current??localStorage.getItem('hajimi.interaction.v1')??'null')
    if(saved){
      if(!current){
        saved.voice=saved.replies=true
        if(saved.interval==='60')saved.interval='30'
      }
      if(modes.includes(saved.mode))prefs.mode=saved.mode
      for(const key of ['touch','voice','replies'] as const)if(typeof saved[key]==='boolean')prefs[key]=saved[key]
      if([...interval.options].some(o=>o.value===saved.interval))prefs.interval=saved.interval
      if([...tone.options].some(o=>o.value===saved.tone))prefs.tone=saved.tone
      if(Number.isFinite(saved.volume)&&saved.volume>=0&&saved.volume<=100)prefs.volume=saved.volume
      prefs.effects=Number.isFinite(saved.effects)&&saved.effects>=0&&saved.effects<=100?saved.effects:prefs.volume
    }
  }catch{/* Storage is optional for the local viewer. */}
  function render(){
    mode.value=prefs.mode
    touch.checked=prefs.touch
    interval.value=prefs.interval
    const still=prefs.mode==='完全静止'
    touch.disabled=still
    voice.disabled=still||prefs.tone==='仅猫声'
    voice.checked=prefs.voice&&!voice.disabled
    interval.disabled=voice.disabled||!prefs.voice
    replies.checked=prefs.replies
    tone.value=prefs.tone
    tone.disabled=!prefs.replies
    volume.value=String(prefs.volume)
    effects.value=String(prefs.effects)
    get('pref-fx-level').textContent=effects.value+'%'
    get('pref-level').textContent=volume.value+'%'
  }
  function save(patch:Partial<Preferences>){
    Object.assign(prefs,patch)
    render()
    try{localStorage.setItem(storageKey,JSON.stringify(prefs))}catch{}
  }
  render()
  for(const [key,item] of Object.entries({touch,voice,replies,mode,interval,tone,volume,effects})){
    item.oninput=()=>{
      save({[key]:item===volume||item===effects?item.valueAsNumber:item instanceof HTMLSelectElement?item.value:item.checked})
      onChange(key as keyof Preferences)
    }
  }
  look.onchange=()=>onFollow(look.checked)
  function show(open:boolean){
    panel.hidden=!open
    button.setAttribute('aria-expanded',String(open))
  }
  function dismiss(){
    show(false)
    button.focus({preventScroll:true})
  }
  button.onclick=()=>show(panel.hidden)
  get('settings-close').onclick=dismiss
  for(const event of ['pointerdown','focusin'])document.addEventListener(event,e=>{
    if(!panel.hidden&&!(e.target as Element).closest('#settings,#settings-panel'))show(false)
  })
  document.addEventListener('keydown',e=>{
    if(panel.hidden)return
    e.stopImmediatePropagation()
    if(e.key==='Escape'){e.preventDefault();dismiss()}
  },true)
  get('current-version').textContent='v'+version
  const check=get<HTMLButtonElement>('check-update')
  check.onclick=async()=>{
    const info=panel.querySelector<HTMLElement>('.release-info')!
    check.disabled=true
    check.textContent='检查中…'
    info.hidden=true
    get('release-message').textContent=await checkRelease()
    info.hidden=false
    check.disabled=false
    check.textContent='检查更新'
    panel.scrollTop=panel.scrollHeight
  }
  return {prefs,look,close:()=>show(false)}
}
