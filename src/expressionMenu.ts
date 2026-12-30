import {expressions,type Mood} from './expressionRig'
import {reactions,type Reaction,type emotionRig} from './emotion'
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
  嘟嘴:eyes+'M9 15q2-2 3 0t3 0m-5 2q2 1 4 0',
  抿嘴:eyes+'M8 16q4 1 8 0m-6 2h4',
  咬唇:eyes+'M8 16q3-2 8-1q-2 5-8 1m5-1v2',
  歪嘴:eyes+'M8 16q4 2 9-2',
  小虎牙:eyes+'M7 14h10q-4 8-10 0m2 0 1.5 3 1.5-3',
  猫猫笑:'M6 10q2-3 4 0m4 0q2-3 4 0M7 14q3 2 5 0q2 2 5 0q-5 9-10 0',
  黑化:'M5 9h14M8 9v3m8-3v3M9 15q3 4 6 0',
  幸福脸:'M6 11q2-4 4 0m4 0q2-4 4 0M8 15q4 5 8 0m-10-2h1m10 0h1',
  陶醉脸:'M6 10q2 2 4 0m4 0q2 2 4 0M9 15q1 3 3 0q2 3 3 0',
  撒娇脸:'M6 8l3-2m6 0 3 2M8 10v2m8-2v2M10 16q2-2 4 0',
  偷笑脸:'M6 11l4-1m4 0 4 1m-9 5q5 2 7-2',
  软萌脸:'M8 9a1.5 2 0 1 0 .1 0M16 9a1.5 2 0 1 0 .1 0M11 16h2',
  融化脸:'M6 10q2 3 4 0m4 0q2 3 4 0M10 15q2 5 4 0z',
  坏笑脸:eyes+'M6 7h4m4 1 4-2M8 15q6 4 9-2l-3 5-1-2',
  挑衅脸:'M6 9l4 1m4 0 4-2M8 10v1m8-2v2m-7 5q6 1 7-2',
  装傻脸:'M8 9v1m8-1v1M10 16q2-2 4 0M6 7l3-1',
  滑稽脸:'M5 11q2-4 5 0m3 0q2-4 5 0m-9-1v1m8-1v1M7 14q5 6 10-1',
  鬼脸:'M6 9l4 1-4 2m10-3v2M8 14q4 2 8 0m-6 1q2 7 4 0',
  窃喜脸:'M6 11q2-3 4 0m4 0q2-3 4 0m-9 5 6-1',
  嫌弃脸:'M6 10h4m4 0h4m-11 0v1m8-1v1M9 17q2-3 7-1',
  吃醋脸:'M6 9l4 1m4 0 4-1M7 9v2m8-1v1M7 14v2m10-2v2m-6-1h2',
  恼羞脸:'M6 8l4 2m4 0 4-2M6 13h2m8 0h2m-9 4q3-3 6 0',
  泪眼汪汪:eyes+'M6 13q2 2 4 0m4 0q2 2 4 0m-1 2v1m-6 1h2',
  强忍眼泪:'M6 8l3-2m6 0 3 2M6 11h4m4 0h4m-9 6q2-3 3 0t3 0',
  炸毛脸:'M6 8l4 2m4 0 4-2m-9 6h6l-1 3-2-2-2 2z',
  猫咪竖瞳:'M8 8v5m8-5v5M5 10q3-4 6 0m2 0q3-4 6 0M10 16h4',
  蚊香眼:'M8 10a1 1 0 1 1-1 1a2 2 0 1 1 2 1m7-2a1 1 0 1 1-1 1a2 2 0 1 1 2 1M10 16h4',
  空洞眼:'M8 10a1 1 0 1 1 0 .1m8-.1a1 1 0 1 1 0 .1M10 16h4',
  漫画震惊脸:'M8 8a2 2 0 1 1-.1 0M16 8a2 2 0 1 1-.1 0M10 17l2-3 2 3z',
  加载中:'M7 11v.1m5-.1v.1m5-.1v.1M10 16h4',
  馋嘴脸:'M8 8v4m-2-2h4m6-2v4m-2-2h4M8 14q4 5 8 0m-1 1v3'
}
export function moodIcon(name:Mood){
  const d=shapes[name]
  return d?'<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9.4"/><path d="'+d+'"/></svg>':icon(originals[expressions.indexOf(name)])
}
const icons:Record<Reaction,Mood>={
  开心:'开心',好奇:'疑惑',害羞:'害羞',生气:'生气',委屈:'委屈',困倦:'困倦',惊吓:'惊讶',得意:'得意',无聊:'无语',期待:'星星眼',
  享受:'幸福脸',撒娇:'撒娇脸',傲娇:'偷笑脸',吃醋:'吃醋脸',恼羞:'恼羞脸',心虚:'装傻脸',
  嫌弃:'嫌弃脸',忍耐:'强忍眼泪',陶醉:'陶醉脸',炸毛:'炸毛脸',懵圈:'空洞眼',窃喜:'窃喜脸'
}
type Driver=ReturnType<typeof emotionRig>
export function expressionMenu(panel:HTMLElement,choose:(name:Mood)=>void,rig:Driver,activate:()=>void){
  const linked=document.createElement('div')
  linked.id='reactions'
  linked.innerHTML=`
    <div id="reaction-grid"></div>
    <div class="emotion-line"><label for="emotion-level">强度</label>
      <input type="range" id="emotion-level" min="0" max="100" value="100">
      <output for="emotion-level">100%</output></div>
    <div id="emotion-blend" class="emotion-line" hidden>
      <span></span><input aria-label="第二种情绪占比" id="emotion-ratio" type="range" min="0" max="100" value="50"><output for="emotion-ratio"></output></div>
    <div id="reaction-actions">
      <button id="emotion-mix" title="依次选择两种情绪，再拖动混合滑杆">混合</button>
      <button id="emotion-hold" title="保持当前情绪，关闭后自然消退">保持</button>
      <button id="emotion-micro" title="自然眨眼、眼球微动与眉毛微表情">微动</button>
      <button id="emotion-stop" title="平滑回到原来的微笑">恢复</button>
    </div>
    <div id="emotion-status" aria-live="polite"></div>`

  const groups=[['常用',0,7],['情绪',7,18],['特殊',18,25],['嘴型',25,31],
    ['可爱',31,37],['调皮',37,43],['脾气',43,49],['漫画',49,expressions.length]] as const
  const row=document.createElement('div'),grid=document.createElement('div')
  row.className='mood-groups';grid.className='mood-grid'
  panel.append(row,grid,linked)
  const buttons=expressions.map(name=>{
    const b=document.createElement('button')
    b.dataset.mood=name
    b.innerHTML=moodIcon(name)+name
    b.onclick=()=>choose(name)
    grid.append(b)
    return b
  })
  function select(group:number){
    linked.hidden=group!==groups.length
    grid.hidden=!linked.hidden
    panel.classList.toggle('linked',!linked.hidden)
    const [,start,end]=groups[group]??['',0,0]
    buttons.forEach((b,i)=>b.hidden=i<start||i>=end)
    Array.from(row.children).forEach((b,i)=>b.setAttribute('aria-pressed',String(i===group)))
  }
  groups.forEach(([name],i)=>{
    const b=document.createElement('button')
    b.textContent=name;b.onclick=()=>select(i)
    row.append(b)
  })
  select(0)
  const tab=document.createElement('button')
  tab.textContent='联动';tab.id='reaction-tab'
  tab.onclick=()=>select(groups.length)
  row.append(tab)
  const find=<E extends HTMLElement=HTMLElement>(selector:string)=>linked.querySelector<E>(selector)!
  const mix=find('#emotion-mix'),hold=find('#emotion-hold'),micro=find<HTMLButtonElement>('#emotion-micro')
  const level=find<HTMLInputElement>('#emotion-level'),ratio=find<HTMLInputElement>('#emotion-ratio')
  const status=find('#emotion-status'),blend=find('#emotion-blend')
  let combining=false,subtle=true
  function pressed(b:HTMLElement,on:boolean){b.setAttribute('aria-pressed',String(on))}
  const options=reactions.map(name=>{
    const b=document.createElement('button')
    b.dataset.reaction=name;b.innerHTML=moodIcon(icons[name])+name
    b.onclick=()=>{
      activate()
      if(combining&&rig.first&&name!==rig.first)rig.play(rig.first,name)
      else rig.play(name)
      refresh()
    }
    find('#reaction-grid').append(b)
    return b
  })
  function refresh(){
    const {first,second}=rig
    for(const b of options)pressed(b,b.dataset.reaction===first||b.dataset.reaction===second)
    pressed(hold,rig.hold);pressed(mix,combining);pressed(micro,subtle&&!micro.disabled)
    blend.hidden=!second
    level.value=String(Math.round(100*rig.level))
    ratio.value=String(Math.round(100*rig.mix))
    level.nextElementSibling!.textContent=level.value+'%'
    ratio.previousElementSibling!.textContent=first?first+' '+(100-ratio.valueAsNumber)+'%':''
    ratio.nextElementSibling!.textContent=second?second+' '+ratio.value+'%':''
    const label=second?first+' + '+second:first
    status.textContent=combining&&!second?(first?'已选'+first+'，再选一种情绪':'依次选择两种情绪'):
      (label??'选择情绪')+(rig.hold?' · 持续保持':' · 自然消退')
    const button=document.getElementById('mood')!
    button.classList.toggle('reacting',!!first)
    button.querySelector('span')!.textContent=first??'表情'
    button.setAttribute('aria-label',first?'表情 · '+label:'表情')
    if(first)button.querySelector('.ic')!.outerHTML=moodIcon(icons[first])
  }
  mix.onclick=()=>{
    combining=!combining
    if(!combining&&rig.first&&rig.second){activate();rig.play(rig.first)}
    refresh()
  }
  hold.onclick=()=>{rig.hold=!rig.hold;rig.extend();refresh()}
  micro.onclick=()=>{subtle=!subtle;refresh()}
  level.oninput=()=>{rig.level=level.valueAsNumber/100;rig.extend();refresh()}
  ratio.oninput=()=>{rig.mix=ratio.valueAsNumber/100;rig.extend();refresh()}
  find('#emotion-stop').onclick=()=>{activate();rig.stop();combining=false;refresh()}
  return {
    refresh,
    get micro(){return subtle},
    reduced(value:boolean){micro.disabled=value;refresh()},
    select(name:Mood){
      const i=expressions.indexOf(name)
      select(groups.findIndex(([,start,end])=>i>=start&&i<end))
      combining=false;refresh()
    },
    reset(){subtle=true;combining=false;refresh()}
  }
}
