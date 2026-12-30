// Reuse the local comparison player, including its syllable highlighter, with
// independent inline audio so this review copy works outside the source tree.
import {readFile,writeFile,mkdir} from 'node:fs/promises'
const read=name=>readFile('哈基米配音/'+name,'utf8')
const {lines}=JSON.parse(await read('交互升级.json'))
const {effects}=JSON.parse(await read('触摸音效.json'))
const chapters=['摸头','猫耳','呆毛','脸颊','尾巴','额头、鼻尖、下巴','头发、发夹','手掌、肩膀、衣袖、鞋子','连续点击','日常与主动互动']
const boundaries=[8,14,20,26,32,40,46,54,64,80]
if(lines.length!==80||effects.length!==22)throw Error('请先生成全部交互录音和音效')
for(const [i,line] of lines.entries()){
  line.id=String(i+1).padStart(2,'0')
  line.emotion=chapters[boundaries.findIndex(n=>i<n)]
  for(const clip of line.clips){
    const data=await readFile('哈基米配音/'+clip.file)
    const pcm=new Int16Array(data.buffer,data.byteOffset+44,clip.samples)
    clip.wave=Array.from({length:160},(_,j)=>{
      const chunk=pcm.subarray(j*pcm.length/160,(j+1)*pcm.length/160)
      return Math.max(1,Math.round(64*Math.sqrt(chunk.reduce((a,v)=>Math.max(a,Math.abs(v)),0)/32768)))
    })
    clip.file='data:audio/wav;base64,'+data.toString('base64')
  }
}
for(const clip of effects){
  clip.name=clip.file.split('/').at(-1).slice(0,-4)
  clip.file='data:audio/wav;base64,'+await readFile('哈基米配音/'+clip.file,'base64')
}
const tools=`<section id="filters">
<label>台词分组 <select id="topic"><option value="">全部 80 句</option>${chapters.map(c=>'<option>'+c+'</option>').join('')}</select></label>
<details><summary>试听 22 个触摸音效</summary><div id="fx"></div></details>
</section>`
const interaction=`
const visible=i=>!$('topic').value||lines[i].emotion===$('topic').value
const fx=new Audio()
$('topic').onchange=()=>{
  mode='';queue=[];voice.pause();fx.pause()
  Array.from(rows.children).forEach((el,i)=>el.hidden=!visible(i))
  load(lines.findIndex((_,i)=>visible(i)),version)
}
const sounds=${JSON.stringify(effects)}
for(const clip of sounds){
  const button=document.createElement('button')
  button.className='queue'
  button.textContent=clip.name
  button.onclick=()=>{
    mode='';queue=[];voice.pause();refresh()
    fx.src=clip.file;fx.play()
  }
  $('fx').append(button)
}
voice.addEventListener('play',()=>fx.pause())
`
const html=(await read('试听.html'))
  .replaceAll('哈基米 · 配音试听','哈基米 · 交互配音试听')
  .replace('8 句台词，2 种语气','80 句台词，2 种语气')
  .replace('请检查两个音频文件夹是否和试听页放在一起。','请确认试听文件完整。')
  .replace("'+clip.file+'","'+lines[idx].text+'")
  .replace('</style>',`#filters,#fx{display:flex;gap:10px;flex-wrap:wrap;align-items:center}
  #filters{margin-top:16px;justify-content:space-between}#filters select{padding:6px 10px;max-width:58vw}
  #filters details[open]{width:100%}summary{color:var(--plum);cursor:pointer;font-weight:600}
  #fx{margin-top:12px}.row[hidden]{display:none}#now{flex:1;min-width:0}.toolbar{flex:none}
  </style>`)
  .replace('<main id="rows"',tools+'<main id="rows"')
  .replace(/^const lines=.*$/m,()=>'const lines='+JSON.stringify(lines)+';')
  .replace('lines.map((_,i)=>[i,v])','lines.map((_,i)=>[i,v]).filter(([i])=>visible(i))')
  .replace('load(0,0);',()=>interaction+'\nload(0,0);')
await mkdir('dist',{recursive:true})
await writeFile('dist/交互配音试听.html',html)
