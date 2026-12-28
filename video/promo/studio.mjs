import { dirname,join,resolve } from 'node:path'
import { mkdirSync,writeFileSync,readFileSync } from 'node:fs'
import { prepare } from './prepare.mjs'
import { compose } from './compose.mjs'
import { layout,captions,srt } from './captions.mjs'
import { footage } from './media.mjs'
import { infer } from './acting.mjs'
import { finish } from './finish.mjs'

const formats={'16:9':[1920,1080],'9:16':[1080,1920],'1:1':[1080,1080],'4:3':[1440,1080],'3:4':[1080,1440]}
const templates=['片头','全屏主持','小窗讲解','功能演示','版本对比','局部特写','慢动作回放','技术讲解','更新清单','结尾互动']
export function compile(project){
  const {scenes,format='16:9'}=project
  if(!Object.hasOwn(formats,format)||!Array.isArray(scenes)||!scenes.length)throw Error('请检查 format 和 scenes')
  const [width,height]=formats[format],ids=new Set()
  return scenes.map((s,i)=>{
    const id=s.id??'shot'+(i+1)
    if(typeof id!=='string'||!/^[a-zA-Z0-9_-]+$/.test(id)||ids.has(id))throw Error('镜头编号无效或重复 '+id)
    ids.add(id)
    if(!templates.includes(s.template))throw Error(id+' 未知模板 '+s.template)
    const host=s.template==='全屏主持'
    let pip=s.pip??(['小窗讲解','技术讲解'].includes(s.template)||host)
    if(pip)pip={...project.pip,...(pip===true?{}:pip)}
    if(pip&&s.highlight&&!s.pip?.side)pip.side=s.highlight[0]+s.highlight[2]/2>.5?'left':'right'
    const {dialogue,bank,file,emotion,durationMs,template,title,items,highlight,clicks,transition,labels,rate}=s
    if(s.lines&&(dialogue||bank||file))throw Error(id+' 请在 lines 和单句台词中选择一种')
    const lines=(s.lines??(dialogue||bank||file?[{text:dialogue,bank,file,take:s.take,reading:s.reading,
      caption:s.caption,syllables:s.syllables,style:s.style,startMs:s.startMs,seed:s.seed}]:[]))
      .map((l,j)=>Object.fromEntries(Object.entries({emotion:emotion??infer(l.text),variant:(i+j)%3,...l}).filter(([,v])=>v!==undefined)))
    if(durationMs!==undefined&&(!Number.isSafeInteger(durationMs)||durationMs<1))throw Error(id+' 时长须为正整数毫秒')
    if(!lines.length&&!durationMs)throw Error(id+' 无台词时请写 durationMs')
    if(!Array.isArray(clicks??[])||clicks?.some(c=>!Array.isArray(c)||c.length!==3||!c.every(Number.isFinite)||c[0]<0||c.slice(1).some(n=>n<0||n>1)))throw Error(id+' 点击提示坐标无效')
    if(items&&(!Array.isArray(items)||items.length>5))throw Error(id+' 每页最多 5 项')
    if(['功能演示','局部特写','慢动作回放'].includes(template)&&!s.source&&!s.action&&!s.steps)throw Error(id+' 缺少演示素材或动作')
    if(template==='版本对比'&&(!s.before||!s.after))throw Error(id+' 需要 before 和 after')
    if(template==='局部特写'&&!s.focus)throw Error(id+' 请指定 focus')
    if(highlight&&(!Array.isArray(highlight)||highlight.length!==4||!highlight.every(v=>v>=0&&v<=1)||
      highlight[0]+highlight[2]>1||highlight[1]+highlight[3]>1))throw Error(id+' 重点框越界')
    const config={width:project.width??width,height:project.height??height,lines,pip,host,durationMs,
      voice:project.voice,aligner:project.aligner,alignmentRevision:project.alignmentRevision,gapMs:project.gapMs,subtitles:{...project.subtitles,...s.subtitles}}
    const art={template,title,items,highlight,clicks,labels,rate,transition:transition??project.transition,
      version:s.version??project.version,subtitle:s.subtitle}
    if(['片头','技术讲解','更新清单','结尾互动'].includes(template))art.title??=project.title??'Hajimi'
    return {id,config,art,scene:s}
  })
}
export async function studio(path,out,mode,project){
  const shots=compile(project),base=dirname(resolve(path)),previous=new Map(),timeline=[],subs=[],effects=[]
  const frozen=[],videoKeys=[]
  let frames=0
  mkdirSync(out,{recursive:true})
  if(['timeline.json','project.json'].some(f=>join(out,f)===resolve(path)))throw Error('请换输出目录，保留原分镜')
  for(const {id,config,art,scene} of shots){
    const folder=join(out,'scenes',id)
    console.log('镜头',id,scene.template)
    const plan=await prepare(path,folder,undefined,config)
    layout(plan)
    plan.scene=art
    if(mode==='render')plan.background=await footage(scene,plan,base,folder,previous)
    const key=await compose(plan,folder,mode)
    previous.set(id,plan.background??join(folder,'preview.mp4'))
    videoKeys.push(key)
    for(const c of captions(plan))subs.push({...c,start:c.start+frames,end:c.end+frames})
    for(const fx of scene.sfx??[]){
      if(!Number.isFinite(fx.atMs??0)||(fx.atMs??0)<0||(fx.atMs??0)*.06>=plan.frames)throw Error(id+' 音效位置超出镜头')
      effects.push({...fx,file:resolve(base,fx.file),sample:frames*800+Math.round((fx.atMs??0)*48)})
    }
    timeline.push({id,template:scene.template,startFrame:frames,endFrame:frames+plan.frames,
      voice:'scenes/'+id+'/voice.wav',timings:'scenes/'+id+'/timeline.json'})
    frames+=plan.frames
    const take=JSON.parse(readFileSync(join(folder,'timeline.json')))
    const locked={...scene,id,lines:take.lines.map(l=>({...l,file:join('scenes',id,l.file)}))}
    for(const field of ['dialogue','bank','file','syllables','reading','caption'])delete locked[field]
    for(const field of ['source','before','after']){
      if(locked[field]&&!/^(?:@|current$|v\d+(\.\d+)*$)/.test(locked[field]))locked[field]=resolve(base,locked[field])
    }
    if(scene.sfx)locked.sfx=scene.sfx.map(fx=>({...fx,file:resolve(base,fx.file)}))
    frozen.push(locked)
  }
  const music=project.music&&{...project.music,file:resolve(base,project.music.file)}
  writeFileSync(join(out,'captions.srt'),srt(subs))
  writeFileSync(join(out,'timeline.json'),JSON.stringify({fps:60,frames,shots:timeline,effects},null,2))
  writeFileSync(join(out,'project.json'),JSON.stringify({...project,voice:undefined,aligner:undefined,music,scenes:frozen},null,2))
  if(mode==='render')await finish(out,{frames,timeline,effects,music,videoKeys,progress:project.progress!==false,
    width:shots[0].config.width,height:shots[0].config.height})
  return {frames}
}
