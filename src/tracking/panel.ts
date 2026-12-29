import {cameraSession} from './session'
import {trackingPose,zones,type Gains} from './pose'
import {disabled,type Options} from './body'

export function trackingPanel(exit:()=>void){
  const el=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T
  const video=el<HTMLVideoElement>('tracking-video'),panel=el('tracking-panel')
  const status=el('tracking-status'),camera=el('tracking-camera'),preview=el('tracking-preview')
  const settings=el('tracking-settings'),options=el('tracking-options'),mirror=el('tracking-mirror')
  const calibrate=el<HTMLButtonElement>('tracking-calibrate')
  const gain=el<HTMLInputElement>('tracking-gain'),smooth=el<HTMLInputElement>('tracking-smooth')
  const rest=trackingPose(),body=disabled(),gains:Gains={}
  const statusBody=el('body-status')
  const inputs=[gain,smooth]
  function notice(s:string){statusBody.hidden=!s;statusBody.textContent=s}
  for(const key of Object.keys(zones) as (keyof Gains)[]){
    const label=document.createElement('label'),input=document.createElement('input'),out=document.createElement('output')
    input.type='range';input.min='0';input.max='200';input.defaultValue='100'
    input.id='tracking-'+key;out.id=input.id+'-value';out.htmlFor.add(input.id)
    input.addEventListener('input',()=>{gains[key]=input.valueAsNumber/100})
    label.append(zones[key],input,out);el('tracking-zones').append(label)
    inputs.push(input)
  }
  const buttons=[...options.querySelectorAll<HTMLButtonElement>('[data-track]')]
  function setBody(){
    for(const b of buttons)b.setAttribute('aria-pressed',String(body[b.dataset.track as keyof Options]))
    session?.body.configure(body)
  }
  for(const b of buttons)b.onclick=()=>{
    const key=b.dataset.track as keyof Options
    body[key]=!body[key]
    if(key==='full')body.upper=false
    if(key==='upper')body.full=false
    setBody()
  }
  el('tracking-default').onclick=()=>{
    for(const input of inputs){input.value=input.defaultValue;input.dispatchEvent(new Event('input'))}
    Object.assign(body,disabled());setBody();notice('')
  }
  let session:ReturnType<typeof cameraSession>|undefined,mirrored=true,show=false
  function message(value:string){
    if(status.textContent!==value)status.textContent=value
    panel.classList.toggle('tracking-live',value==='正在跟踪')
  }
  function update(){
    video.hidden=!show||!session
    video.style.transform=mirrored?'scaleX(-1)':'none'
    preview.setAttribute('aria-pressed',String(show))
    mirror.setAttribute('aria-pressed',String(mirrored))
    settings.setAttribute('aria-expanded',String(!options.hidden))
    calibrate.disabled=!session
    camera.textContent=session?'关闭摄像头':'开启摄像头'
    camera.setAttribute('aria-pressed',String(!!session))
  }
  function start(){
    if(session||document.hidden)return
    session=cameraSession(video,message,()=>{session=undefined;message('摄像头已关闭');update()},notice)
    setBody()
    update()
    void session.start()
  }
  function stop(){session?.stop()}
  camera.onclick=()=>session?stop():start()
  settings.onclick=()=>{options.hidden=!options.hidden;update()}
  preview.onclick=()=>{show=!show;update()}
  mirror.onclick=()=>{mirrored=!mirrored;update()}
  calibrate.onclick=()=>session?.calibrate()
  el('tracking-exit').onclick=exit
  for(const slider of inputs){
    const key='hajimi.'+slider.id
    try{slider.value=localStorage.getItem(key)??slider.defaultValue}catch{}
    slider.oninput=()=>{
      el(slider.id+'-value').textContent=slider.value+'%'
      try{localStorage.setItem(key,slider.value)}catch{}
    }
    slider.dispatchEvent(new Event('input'))
  }
  return {
    open(){panel.hidden=false;start()},
    close(){stop();show=false;Object.assign(body,disabled());setBody();notice('');options.hidden=panel.hidden=true;update()},
    stop,
    get scope(){return body.full?'full':body.upper||body.hands||body.fingers?'upper':'head'},
    body(now:number,dt:number){return session?.body.sample(now,dt,mirrored)},
    sample(now:number,dt:number){
      return session?.tick(now,dt,mirrored,gain.valueAsNumber/100,smooth.valueAsNumber/100,gains)
        ??rest.sample(now,dt,false,1,0)
    }
  }
}
