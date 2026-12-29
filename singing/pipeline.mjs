import {existsSync,readFileSync,readdirSync,mkdirSync,mkdtempSync} from 'node:fs'
import {join,resolve,basename,dirname} from 'node:path'
import {parseLrc,reading,applyTiming} from './lyrics.mjs'
import {timeline} from './timeline.mjs'
import * as audio from './audio.mjs'

import {master} from './master.mjs'
import {pack,validateRanges,save,project} from './project.mjs'

const wav=/\.(?:wav|flac|mp3|m4a|aac|aiff?|ogg|opus)$/i
function select(files,re,label){
  const candidates=files.filter(f=>re.test(f))
  if(candidates.length>1)throw Error(label+' 存在多个候选文件，请显式指定')
  return candidates[0]
}
export function runProject(path,mode='build'){
  if(!['convert','build','pack'].includes(mode))throw Error('项目模式需为 convert、build 或 pack')
  return pipeline(mode,dirname(resolve(path)),project(path))
}

export async function pipeline(mode,dir,opt,legacyStudio){
  const production=['convert','build','pack'].includes(mode)
  const files=readdirSync(dir,{withFileTypes:true}).filter(f=>f.isFile()).map(f=>join(dir,f.name))
  let lyricFile
  if(!production||mode==='build'){
    if(opt.lyrics)lyricFile=resolve(opt.lyrics)
    else if(!production)lyricFile=select(files,/\.lrc$/i,'--lyrics')
  }
  let lyrics=lyricFile?parseLrc(readFileSync(lyricFile,'utf8')):null
  const mapFile=opt.readings||join(dir,'readings.json')
  const annotation=lyricFile&&lyricFile.replace(/\.lrc$/i,'.timing.json')
  const timing=annotation&&annotation!==lyricFile&&existsSync(annotation)?JSON.parse(readFileSync(annotation,'utf8')):null
  const lexicon={...(lyrics&&(opt.readings||existsSync(mapFile))?JSON.parse(readFileSync(mapFile,'utf8')):{}),...timing?.readings}
  if(timing)lyrics=applyTiming(lyrics,lexicon,timing)
  const {lines=[],...counts}=lyrics??{}
  const missing=[...new Set(lines.flatMap(l=>reading(l.text,lexicon).missing))]
  const candidates=files.filter(f=>wav.test(f))
  const base=resolve(opt.out||join('singing/output',basename(dir)))
  if(mode==='inspect'){
    const summary={...counts,lyricLines:lines.length,timedSyllables:lines.reduce((a,l)=>a+(l.syllables?.length??0),0),missing,firstMs:lines[0]?.startMs,
      lastEndMs:lines.at(-1)?.endMs,audio:candidates.map(file=>({file:basename(file),...audio.probe(file)})),
      reference:audio.probe(audio.reference),runtime:audio.status()}
    mkdirSync(base,{recursive:true})
    const dest=mkdtempSync(join(base,'check-'))
    save(join(dest,'inspection.json'),summary)
    if(lyrics)save(join(dest,'lyrics.json'),lyrics)
    console.log(summary,dest)
    return
  }
  if(opt.vocal&&opt.audio || opt.bed&&!opt.vocal || mode==='finish'&&(!opt.converted||!opt.vocal) ||
    mode==='run'&&opt.converted)throw Error('请检查 --audio、--vocal、--bed 和 --converted 参数组合')
  const steps=Number(opt.steps??30)
  if(!Number.isInteger(steps)||steps<1||steps>100)throw Error('步数范围为 1 到 100')
  const input=opt.vocal||opt.audio||select(files,wav,'--audio')
  if(!input)throw Error('未找到可读取的标准音频，请放入 WAV、FLAC、MP3 或 M4A')
  for(const f of [input,opt.bed,opt.converted].filter(Boolean)){
    if(!wav.test(f))throw Error('仅支持标准音频输入')
    audio.probe(resolve(f))
  }
  if(production){
    if(mode!=='build'&&opt.converted)throw Error('换声或打包前请移除 converted')
    if(!opt.converted)audio.probe(opt.reference)
    if(!opt.readings&&existsSync(mapFile))opt={...opt,readings:mapFile}
  }
  if(mode==='run'||mode==='convert'||mode==='build'&&!opt.converted){
    const s=audio.status()
    if(!s.torch||!s.seed)throw Error('缺少独立推理环境，请先运行 bash singing/setup.sh')
  }
  mkdirSync(base,{recursive:true})
  const out=mkdtempSync(join(base,mode+'-'))
  console.log('工作目录',out)
  const source=join(out,'source.wav')
  const samples=audio.normalize(resolve(input),source,opt.vocal?1:2)
  if(mode==='build')validateRanges(opt,samples)
  if(timing && lyrics.lines.at(-1).endMs>samples/44.1)
    throw Error('逐字标注超出音轨范围，请检查歌曲版本')
  let stems
  if(opt.vocal){
    stems={vocal:source}
    if(opt.bed){
      const file=resolve(opt.bed)
      if(Math.abs(audio.probe(file).seconds-samples/44100)>.12)throw Error('伴奏与人声长度不一致')
      stems.bed=join(out,'bed.wav')
      audio.normalize(file,stems.bed,2,samples)
    }
  }else stems=audio.separate(source,join(out,'stems'))
  if(mode==='pack'){
    pack(out,stems,opt)
    console.log('GPU 输入包与续跑项目',join(out,'Hajimi-Input.zip'),join(out,'resume.json'))
    return out
  }
  if(production)save(join(out,'project.json'),{...opt,audio:undefined,...stems})
  const raw=opt.converted?resolve(opt.converted):audio.convert(stems.vocal,join(out,'converted'),steps,opt.reference)
  const target=join(out,production?'vocal.wav':'kimi.wav')
  const aligned=production?join(out,'aligned.wav'):target
  const deltaMs=audio.fit(raw,aligned,samples)
  let mastering
  if(production){
    save(join(out,'remix.json'),{...opt,audio:undefined,...stems,converted:aligned})
    if(mode==='convert'){
      const score=audio.compare(audio.mono(stems.vocal),audio.mono(aligned))
      save(join(out,'report.json'),{mode,steps,samples,deltaMs,score})
      console.log('已对齐的转换干声',aligned)
      return out
    }
    mastering=master(out,stems,aligned,samples,opt)
  }
  const pcm=audio.mono(target)
  const score=audio.compare(audio.mono(stems.vocal),pcm)
  const mix=join(out,'mix.wav')
  if(!production)audio.mix(target,stems.bed,mix,score.gain)
  if(audio.probe(mix).samples!==samples)throw Error('混音长度与源音轨不一致')
  const report={mode,conversion:opt.converted?'external':{steps,semitones:0,autoF0:false,length:1},
    samples,deltaMs,score,missing,mastering}
  save(join(out,'report.json'),report)
  console.log('音频完成',mix,score)
  if(lyrics&&production){
    const track=timeline(out,lyrics,lexicon,pcm)
    console.log('歌词时间轴',track.lines.length,'句，待检查',track.review.length,'句')
  }else if(lyrics&&legacyStudio)await legacyStudio(out,lyrics,lexicon,pcm)
  return out
}
