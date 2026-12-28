import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { direct } from './acting.mjs'
import { speech } from './speech.mjs'

const json=file=>JSON.parse(readFileSync(file,'utf8'))
const hash=data=>createHash('sha256').update(data).digest('hex')
const bank=json('哈基米配音/manifest.json')
const builtin={
  hachimic:()=>import('./plugins/hachimic.mjs'),
  sensevoice:()=>import('./plugins/sensevoice.mjs')
}
const ms=n=>Number.isSafeInteger(n)&&n>=0
export const styles=['normal','angry','soft','impact']

function wave(pcm){
  if(!pcm.length||pcm.length%2)throw Error('空音轨或 PCM16 不完整')
  const b=Buffer.alloc(44+pcm.length)
  b.write('RIFF');b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16)
  b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(24000,24);b.writeUInt32LE(48000,28)
  b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(pcm.length,40)
  pcm.copy(b,44)
  return b
}
function normalize(wav){
  return wave(execFileSync('ffmpeg',['-v','error','-f','wav','-i','pipe:0','-ac','1','-ar','24000',
    '-f','s16le','pipe:1'],{input:wav,maxBuffer:32*1024*1024}))
}

export function spans(pip,frames){
  if(pip===false)return []
  const windows=pip?.windowsMs??[[0,Math.ceil(frames*1000/60)]]
  let last=0
  return windows.map(([a,b])=>{
    const start=Math.ceil(a*.06),end=Math.min(frames,Math.ceil(b*.06))
    if(!ms(a)||!ms(b)||a<last||start>=end||b>Math.ceil(frames*1000/60))throw Error('小窗区间重叠、为空或超出时长')
    last=b
    return [start,end]
  })
}

export async function prepare(path,out,plugins=builtin,config=json(path)){
  const base=dirname(resolve(path))
  const inputs=[path,...(Array.isArray(config.lines)?config.lines.map(l=>l.file).filter(Boolean).map(file=>resolve(base,file)):[])]
  if(config.background)inputs.push(resolve(base,config.background))
  const outputs=['timeline.json','voice.wav','avatar.mov','captions.mov','captions.srt','preview.mp4','sky.png','avatar.key']
  if(inputs.some(file=>outputs.some(name=>resolve(out,name)===resolve(file))))throw Error('输入与输出重名，请换一个输出目录')
  const {lines,voice={},gapMs=200,pip={},durationMs}=config
  if(!Array.isArray(lines)||(!lines.length&&!durationMs)||!ms(gapMs))throw Error('请提供 lines 和非负整数间隔')
  if(!['left','right'].includes(pip.side??'right')||!ms(pip.fadeMs??250))throw Error('小窗方位或渐变时长无效')
  const load=async(name,method)=>{
    if(!Object.hasOwn(plugins,name))throw Error('未注册插件 '+name+'，可改用带标注的 WAV')
    const handler=(await plugins[name]())[method]
    if(!handler)throw Error(name+' 不支持 '+method)
    return handler
  }
  const clips=[],pending=[],audio=[],ids=new Set()
  const aligner=config.aligner??voice.plugin??'sensevoice'
  const cache=join(out,'takes')
  mkdirSync(cache,{recursive:true})
  let end=0
  for(const [i,raw] of lines.entries()){
    const line=direct(raw,i)
    const id=line.id??String(i+1),style=line.style??'normal',mood=line.mood??'微笑'
    const startMs=line.startMs??(i?Math.ceil(end)+gapMs:300)
    if(typeof id!=='string'||!id||ids.has(id)||!ms(startMs)||startMs<end)throw Error('台词编号重复或时间重叠 '+id)
    ids.add(id)
    if(!styles.includes(style)||!speech.expressions.includes(mood)||
      (line.ear&&!['left','right','perk','back','auto'].includes(line.ear)))throw Error(id+' 字幕风格、表情或耳朵动作无效')
    let {text,syllables}=line,wav,source
    if(line.bank!=null){
      const b=bank.lines.find(b=>b.id===line.bank)
      const take=b?.clips.find(c=>c.style===(line.take??'活泼'))
      if(!take||line.file||(text&&text!==b.text))throw Error(id+' 未找到匹配台词的原声')
      text=b.text
      syllables??=take.syllables
      source=resolve('哈基米配音',take.file)
    }else if(line.file)source=resolve(base,line.file)
    if(typeof text!=='string'||!text.trim())throw Error(id+' 缺少台词')
    const spoken=line.reading??text
    if(!/\p{Script=Han}/u.test(spoken)||/[a-zA-Z0-9]/.test(spoken))throw Error(id+' 请用 reading 提供汉字读音，数字和外文可保留在字幕中')
    if(source){
      wav=normalize(readFileSync(source))
    }else{
      const request={text,voice:line.voice??voice.id,speed:line.speed??voice.speed,seed:line.seed??voice.seed}
      if(!voice.plugin)throw Error(id+' 缺少音源，请指定 bank、file 或 voice.plugin')
      const key=hash(JSON.stringify([voice.plugin,voice.revision,request]))
      const saved=join(cache,key+'.json')
      let result
      if(existsSync(saved)){
        result=json(saved)
        wav=readFileSync(join(cache,result.digest+'.wav'))
        if(hash(wav)!==result.digest)throw Error(id+' 配音缓存已改变')
      }else{
        const synthesize=await load(voice.plugin,'synthesize')
        result=await synthesize(request)
        wav=normalize(result.wav)
        const digest=hash(wav)
        writeFileSync(join(cache,digest+'.wav'),wav)
        writeFileSync(saved,JSON.stringify({digest,syllables:result.syllables}))
      }
      syllables??=result.syllables
    }
    const digest=hash(wav),file='takes/'+digest+'.wav'
    if(line.digest&&line.digest!==digest)throw Error(id+' 音频已换，请重新对齐')
    if(!existsSync(join(out,file)))writeFileSync(join(out,file),wav)
    else if(hash(readFileSync(join(out,file)))!==digest)throw Error(id+' 项目中的 WAV 与缓存记录不符')
    const durationMs=(wav.length-44)/48,levels=Array.from(speech.speechLevels(wav.buffer))
    if(!levels.some(x=>x>0))throw Error(id+' 音频全静音')
    if(!syllables)pending.push({id:String(i),path:resolve(out,file),words:speech.pronounce(spoken)})
    clips.push({id,startMs,durationMs,text:spoken,caption:line.caption??text,style,mood,ear:line.ear,emotion:line.emotion,variant:line.variant,
      file,digest,syllables,levels})
    end=startMs+durationMs
    audio.push(wav.subarray(44))
  }
  if(durationMs!==undefined&&(!ms(durationMs)||durationMs<end))throw Error('指定时长不足，末句结束于 '+end+' ms')
  const background=config.background && relative(out,resolve(base,config.background))
  let footageMs=0
  if(background && durationMs===undefined){
    const duration=execFileSync('ffprobe',['-v','error','-select_streams','v:0','-show_entries','stream=duration',
      '-of','default=nw=1:nk=1',resolve(out,background)],{encoding:'utf8'})
    footageMs=Number(duration)*1000||0
  }
  const frames=Math.ceil((durationMs??Math.max(footageMs,end+350))*.06-1e-4)
  const windows=spans(pip,frames)
  const review=[]
  if(pending.length){
    const fileFor=({id,words})=>join(cache,'align-'+hash(JSON.stringify([aligner,config.alignmentRevision,clips[id].digest,words]))+'.json')
    const missing=pending.filter(take=>!existsSync(fileFor(take)))
    if(missing.length){
      const align=await load(aligner,'align')
      const results=await align(missing)
      for(const take of missing)writeFileSync(fileFor(take),JSON.stringify(results[take.id]))
    }
    for(const take of pending){
      const {id}=take
      const {syllables,...diagnostic}=json(fileFor(take))
      clips[id].syllables=syllables
      review.push({id:clips[id].id,...diagnostic})
    }
  }
  for(const c of clips){
    if(!Array.isArray(c.syllables)||!c.syllables.length)throw Error(c.id+' 缺少逐字时间')
  }
  const sample=speech.createSpeechSampler({clips})
  const pcm=Buffer.alloc(frames*800)
  for(const [i,c] of clips.entries())audio[i].copy(pcm,c.startMs*48)
  writeFileSync(join(out,'voice.wav'),wave(pcm))
  const frozen={...config,voice:undefined,aligner:undefined,background,
    lines:clips.map(({levels,durationMs,...line})=>line),review}
  writeFileSync(join(out,'timeline.json'),JSON.stringify(frozen,null,2)+'\n')
  if(review.length)console.log('自动对齐，请在 timeline.json 检查 review 和逐字时间。')
  return {config,background:background&&resolve(out,background),clips,frames,windows,
    fade:Math.round((pip.fadeMs??250)*.06),side:pip.side==='left'?1:-1,sample}
}
