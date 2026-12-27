import {expressions,type Mood} from './expressionRig'
import {icon} from './icons'

const originals=['smile','happy','wink','surprise','shy','closed','oh']
const eyes='M8 10v1m8-1v1'
const shapes:Partial<Record<Mood,string>>={
  疑惑:eyes+'M6 7l4-1m4 2h3m-6 8a1.4 1.4 0 1 0 2.8 0a1.4 1.4 0 1 0-2.8 0',
  困倦:'M6 11h4m4 0h4m-8 5q2-1 4 0',
  得意:'M6 10h4m4 0 4-1m-8 7q4 1 6-2',
  无语:'M6 9h4m4 0h4m-6 7h4M8 9v2m8-2v2',
  生气:'M6 8l4 2m4 0 4-2m-9 8q3-3 6 0',
  委屈:eyes+'M6 8l3-2m6 0 3 2m-9 9q3-4 6 0m2-4v1',
  大哭:'M6 11l4-1m4 0 4 1m-11 2v3m10-3v3m-7 1q2-6 4 0z',
  吐舌:'M6 10h4m6-1v1m-8 4q4 2 8 0m-6 1q2 7 4 0',
  鼓腮:eyes+'M6 14q-1 1 0 2m12-2q1 1 0 2m-7-1h2',
  害怕:eyes+'M6 8l3-2m6 0 3 2m-8 9q2-6 4 0z',
  猫猫嘴:'M6 10q2-2 4 0m4 0q2-2 4 0M8 14q2 4 4 0q2 4 4 0',
  星星眼:'M8 7v5M5.5 9.5h5M16 7v5m-2.5-2.5h5M9 15q3 4 6 0',
  爱心眼:'M8 12C2 8 7 6 8 9C9 6 14 8 8 12M16 12C10 8 15 6 16 9C17 6 22 8 16 12M9 15q3 4 6 0',
  晕眩:'M8 10a1 1 0 1 0-1 1a2 2 0 1 0-2-2m11 1a1 1 0 1 0-1 1a2 2 0 1 0-2-2M9 16q1-2 3 0t3 0',
  死机:'M6 8l4 4m-4 0 4-4m4 0 4 4m-4 0 4-4m-8 8h4',
  豆豆眼:eyes+'M11 16h2',
  金钱眼:'M10 8H7q-2 1 1 2t0 2H6m2-5v6m10-5h-3q-2 1 1 2t0 2h-2m2-5v6M9 15q3 4 6 0',
  黑化:'M5 9h14M8 9v3m8-3v3M9 15q3 4 6 0'
}
export function moodIcon(name:Mood){
  const d=shapes[name]
  return d?'<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9.4"/><path d="'+d+'"/></svg>':icon(originals[expressions.indexOf(name)])
}
export function expressionMenu(panel:HTMLElement,choose:(name:Mood)=>void){
  const groups=[['常用',0,7],['情绪',7,18],['特殊',18,25]] as const
  const row=document.createElement('div'),grid=document.createElement('div')
  row.className='mood-groups';grid.className='mood-grid'
  panel.append(row,grid)
  const buttons=expressions.map(name=>{
    const b=document.createElement('button')
    b.dataset.mood=name
    b.innerHTML=moodIcon(name)+name
    b.onclick=()=>choose(name)
    grid.append(b)
    return b
  })
  function select(group:number){
    const [,start,end]=groups[group]
    buttons.forEach((b,i)=>b.hidden=i<start||i>=end)
    Array.from(row.children).forEach((b,i)=>b.setAttribute('aria-pressed',String(i===group)))
  }
  groups.forEach(([name],i)=>{
    const b=document.createElement('button')
    b.textContent=name;b.onclick=()=>select(i)
    row.append(b)
  })
  select(0)
  return (name:Mood)=>select(groups.findIndex(([,start,end])=>{
    const i=expressions.indexOf(name)
    return i>=start&&i<end
  }))
}
