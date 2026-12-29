import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {basename,dirname,join,resolve} from 'node:path'
import {zipSync} from 'fflate'
import {ff,probe,reference} from './audio.mjs'
import {interval} from './master.mjs'
export function save(path,data){
  writeFileSync(path,JSON.stringify(data,null,2)+'\n')
}

const defaults={artist:'',steps:30,advanceMs:0,balance:true,vocalDb:0,edits:[],preview:[]}
export function init(folder){
  const dir=resolve(folder)
  mkdirSync(dir,{recursive:true})
  const file=join(dir,'cover.json')
  writeFileSync(file,JSON.stringify({title:basename(dir),audio:'song.wav',...defaults},null,2)+'\n',{flag:'wx'})
  return file
}
function keys(obj,allowed){
  if(!obj||typeof obj!=='object'||Array.isArray(obj))throw Error('需要 JSON 对象')
  for(const key of Object.keys(obj))if(!allowed.includes(key))throw Error('未知配置项 '+key)
}
function number(v,min,max,label){
  if(!Number.isFinite(v)||v<min||v>max)throw Error(label+' 超出范围 '+min+' ~ '+max)
}
export function project(path){
  const dir=dirname(resolve(path))
  const cfg=JSON.parse(readFileSync(path,'utf8'))
  const paths=['audio','vocal','bed','converted','reference','lyrics','readings','out']
  keys(cfg,[...Object.keys(defaults),...paths,'title'])
  const p={...defaults,title:basename(dir),...cfg}
  const local=file=>{
    if(typeof file!=='string'||!file.trim())throw Error('文件路径不能为空')
    return resolve(dir,file)
  }
  for(const k of paths)if(k in p)p[k]=local(p[k])
  if(!!p.audio===!!p.vocal||p.bed&&!p.vocal)throw Error('请选择 audio 或 vocal，bed 需配合 vocal')
  if(typeof p.balance!=='boolean'||!Array.isArray(p.edits)||!Array.isArray(p.preview)||
     typeof p.artist!=='string'||typeof p.title!=='string')throw Error('项目字段类型错误')
  number(p.advanceMs,-120,120,'advanceMs')
  number(p.vocalDb,-60,18,'vocalDb')
  number(p.steps,1,100,'steps')
  if(!Number.isInteger(p.steps))throw Error('steps 需要整数')
  for(const e of p.edits){
    keys(e,['range','mute','gainDb','file','offsetMs','fadeMs'])
    if('file' in e)e.file=local(e.file)
    const actions=Number('mute' in e)+Number('file' in e)+Number('gainDb' in e&&!e.file)
    if(actions!==1||('mute' in e&&e.mute!==true)||('offsetMs' in e&&!e.file))
      throw Error('修音需指定静音、增益或替换文件')
    number(e.gainDb??0,-90,18,'gainDb')
    number(e.offsetMs??0,0,Infinity,'offsetMs')
    number(e.fadeMs??16,0,Infinity,'fadeMs')
  }
  p.reference??=reference
  p.out??=join(import.meta.dirname,'output',basename(dir))
  return p
}

export function validateRanges(p,samples){
  for(const r of p.preview)interval(r,samples)
  for(const e of p.edits){
    const [a,b]=interval(e.range,samples)
    if(2*Math.round((e.fadeMs??16)*44.1)>b-a)throw Error('淡化时长超过修音区间的一半')
    if(e.file&&probe(e.file).seconds*44100+1 < b-a+Math.round((e.offsetMs??0)*44.1))
      throw Error('替换片段长度不足')
  }
  if(Math.abs(Math.round(p.advanceMs*44.1))>=samples)throw Error('延迟补偿超过歌曲长度')
}

// The GPU worker only needs a mono vocal and a reference. Keep the backing,
// lyrics, local paths and edit decisions in the local handoff project.
export function pack(out,stems,p){
  const vocal=join(out,'vocals.flac'),target=join(out,'kimi.wav')
  ff(['-i',stems.vocal,'-map','0:a:0','-map_metadata','-1','-ac','1','-ar','44100','-c:a','flac','-sample_fmt','s32','-bits_per_raw_sample','24',vocal])
  ff(['-i',p.reference,'-map','0:a:0','-map_metadata','-1','-ac','1','-c:a','pcm_s16le',target])
  const entries={'vocals.flac':readFileSync(vocal),'kimi.wav':readFileSync(target)}
  if(Object.values(entries).some(b=>b.length>=100000000))throw Error('单轨超过笔记本的 100 MB 限制')
  writeFileSync(join(out,'Hajimi-Input.zip'),zipSync(entries,{level:0}))
  const {audio,...rest}=p
  save(join(out,'resume.json'),{...rest,vocal:'vocals.flac',bed:stems.bed,converted:'Hajimi-Vocal.wav'})
}
