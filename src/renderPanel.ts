import {styles,isRenderMode,type RenderMode,type RenderStyle} from './renderStyle'

const key='hajimi.render.v1'

export function renderPanel(onChange:(resize:boolean)=>void){
  const panel=document.querySelector<HTMLElement>('#render-panel')!
  const buttons=[...panel.querySelectorAll<HTMLButtonElement>('[data-render]')]
  const shine=panel.querySelector<HTMLInputElement>('#shine')!
  const level=panel.querySelector<HTMLOutputElement>('#shine-level')!
  let style:RenderStyle
  function apply(mode:RenderMode,amount:number,restore=false){
    const resized=mode!==style.mode
    style.select(mode)
    shine.value=String(amount)
    style.highlights(shine.valueAsNumber/100)
    level.value=shine.value+'%'
    panel.querySelector('#render-current')!.textContent=styles[mode].label
    for(const b of buttons)b.setAttribute('aria-pressed',String(b.dataset.render===mode))
    if(restore)return
    onChange(resized)
    try{localStorage.setItem(key,JSON.stringify({mode,amount:shine.valueAsNumber}))}
    catch{/* Local files and private windows can block storage. */}
  }
  for(const b of buttons)b.onclick=()=>{
    const mode=b.dataset.render
    if(isRenderMode(mode))apply(mode,shine.valueAsNumber)
  }
  shine.oninput=()=>apply(style.mode,shine.valueAsNumber)
  panel.querySelector<HTMLButtonElement>('#render-default')!.onclick=()=>apply('art',100)
  return {attach(next:RenderStyle){
    style=next
    let mode:RenderMode='art',amount=100
    try{
      const stored=JSON.parse(localStorage.getItem(key)??'null')
      if(isRenderMode(stored?.mode))mode=stored.mode
      if(Number.isFinite(stored?.amount))amount=stored.amount
    }catch{/* The default look also works without storage. */}
    apply(mode,amount,true)
  }}
}
