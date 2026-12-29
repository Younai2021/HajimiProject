import {join} from 'node:path'
import {ff,probe} from './audio.mjs'

const rate=44100
const sample=ms=>Math.round(ms*rate/1000)
const amplitude=db=>10**(db/20)
function read(file,filter=[]){
  const b=ff(['-i',file,...filter,'-ar','44100','-ac','1','-f','f32le','pipe:1'])
  return new Float32Array(b.buffer,b.byteOffset,b.length/4)
}

// Smooth power over 10 ms frames, then interpolate the gain between frames.
function smooth(values,sigma){
  const n=4*sigma
  const kernel=Array.from({length:2*n+1},(_,i)=>Math.exp(-.5*((i-n)/sigma)**2))
  const sum=kernel.reduce((a,b)=>a+b)
  return values.map((_,i)=>{
    let acc=0
    for(let j=0;j<kernel.length;j++)acc+=kernel[j]*values[Math.min(values.length-1,Math.max(0,i+j-n))]
    return acc/sum
  })
}
function envelope(x){
  const power=new Float64Array(Math.ceil(x.length/441))
  for(let i=0;i<x.length;i++)power[Math.floor(i/441)]+=x[i]**2/441
  return smooth(power,24).map(Math.sqrt)
}
function balance(source,y){
  const a=envelope(source),b=envelope(y)
  const gains=smooth(a.map((v,i)=>{
    const db=20*Math.log10((v+.004)/(b[i]+.004))
    return .62*Math.max(-2,Math.min(3.2,db))+.38*.95
  }),15).map(amplitude)
  for(let i=0;i<y.length;i++){
    const t=Math.max(0,(i-220)/441),j=Math.floor(t)
    y[i]*=gains[j]+(t-j)*((gains[j+1]??gains[j])-gains[j])
  }
}

export function interval(range,samples){
  if(!Array.isArray(range)||range.length!==2||!range.every(Number.isFinite))throw Error('区间需为 [起点毫秒, 终点毫秒]')
  const [a,b]=range.map(sample)
  if(a<0||a>=b||b>samples)throw Error('区间越界或为空 '+range)
  return [a,b]
}
export function edit(y,edits){
  for(const e of edits){
    const [a,b]=interval(e.range,y.length)
    const fade=sample(e.fadeMs??16)
    if(!Number.isFinite(fade)||fade<0||2*fade>b-a)throw Error('淡化时长无效')
    const patch=e.file?read(e.file):null
    const offset=sample(e.offsetMs??0)
    if(patch&&(!Number.isFinite(offset)||offset<0||offset+b-a>patch.length))throw Error('替换片段长度不足')
    const gain=e.mute?0:amplitude(e.gainDb??0)
    for(let i=a;i<b;i++){
      const w=fade?Math.sin(Math.PI/2*Math.min(1,(i-a)/fade,(b-1-i)/fade))**2:1
      const value=patch?patch[offset+i-a]:y[i]
      y[i]+=w*(value*gain-y[i])
    }
  }
}

export function master(out,stems,raw,samples,cfg){
  const dry=join(out,'vocal.wav'),mix=join(out,'mix.wav')
  const y=read(raw,cfg.balance?['-af','highpass=f=55']:[])
  const shift=sample(cfg.advanceMs)
  if(shift>0)y.copyWithin(0,shift).fill(0,-shift)
  if(shift<0)y.copyWithin(-shift,0).fill(0,0,-shift)
  if(cfg.balance)balance(read(stems.vocal),y)
  edit(y,cfg.edits)
  let peak=0
  for(const v of y)peak=Math.max(peak,Math.abs(v))
  if(!Number.isFinite(peak)||!peak)throw Error('处理后人声为空或数值异常')
  ff(['-f','f32le','-ar','44100','-ac','1','-i','pipe:0','-c:a','pcm_f32le',dry],y)
  const flac=['-c:a','flac','-sample_fmt','s32','-bits_per_raw_sample','24']
  const meta=['-metadata','title='+cfg.title,'-metadata','artist='+cfg.artist]
  ff(['-i',dry,'-af','volume='+.93/peak,...flac,join(out,'vocal.flac')])
  const pan='pan=stereo|c0=c0|c1=c0,volume='+amplitude(cfg.vocalDb)
  const sum=stems.bed?'[0:a]'+pan+'[v];[v][1:a]amix=inputs=2:duration=first:normalize=0':pan
  const limit=',volume=-1.45dB,aresample=176400,alimiter=limit=0.865:attack=5:release=85:level=0:latency=1,aresample=44100,apad,atrim=end_sample='+samples
  ff(['-i',dry,...(stems.bed?['-i',stems.bed]:[]),'-filter_complex',sum+limit,'-c:a','pcm_s24le',mix])
  const mp3=['-c:a','libmp3lame','-b:a','320k',...meta]
  ff(['-i',mix,...flac,...meta,join(out,'mix.flac'),...mp3,join(out,'mix.mp3')])
  for(const file of ['vocal.wav','vocal.flac','mix.wav','mix.flac']){
    if(probe(join(out,file)).samples!==samples)throw Error(file+' 采样数异常')
  }
  if(cfg.preview.length){
    const parts=cfg.preview.map((range,i)=>{
      const [a,b]=interval(range,samples)
      const fade=Math.min(.095,(b-a)/rate/2)
      return '[0:a]atrim=start_sample='+a+':end_sample='+b+',asetpts=PTS-STARTPTS,afade=t=in:d='+fade+
        ',afade=t=out:st='+((b-a)/rate-fade)+':d='+fade+'[p'+i+']'
    })
    const graph=parts.join(';')+';'+parts.map((_,i)=>'[p'+i+']').join('')+'concat=n='+parts.length+':v=0:a=1'
    ff(['-i',mix,'-filter_complex',graph,...mp3,join(out,'preview.mp3')])
  }
  return {peak,advanceSamples:shift,edits:cfg.edits.length}
}
