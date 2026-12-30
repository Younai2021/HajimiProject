// Run after touch-voice.py. Reuse the Mandarin sampler and offline aligner from promo.
import {align} from '../video/promo/plugins/hachimic.mjs'
import {build} from 'esbuild'
import {readFileSync,writeFileSync,mkdirSync,renameSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'

const root=fileURLToPath(new URL('../',import.meta.url))
const raw=join(root,'workspace/touch-voice/raw'),dest=join(root,'哈基米配音')
const {outputFiles}=await build({entryPoints:[join(root,'video/lipsync/index.ts')],bundle:true,format:'esm',write:false})
const {pronounce,createSpeechSampler}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].text).toString('base64'))
const doc=readFileSync(join(root,'docs/交互模式升级清单.md'),'utf8').split('## 四、')[1].split('## 五、')[0]
const texts=Array.from(doc.matchAll(/^\d+\. (.+)$/gm),m=>m[1])
if(texts.length!==80)throw Error('请检查文案数量')
const bank={
  character:'哈基米',generator:'HachiMic',voiceId:'kimi',voiceName:'预设音色1-哈基米',
  synthetic:true,sampleRateHz:24000,channels:1,encoding:'WAV PCM_S16LE',
  timingNotes:'活泼与软糯采用同一预设，分开合成。逐字时长由本地听写与波形估计。',lines:[]
}

// Match the interaction bank level targets and leave headroom for the effects channel.
function master(bytes,soft){
  if(bytes.toString('ascii',0,4)!=='RIFF'||bytes.toString('ascii',36,40)!=='data'||
    bytes.readUInt16LE(20)!==1||bytes.readUInt16LE(22)!==1||bytes.readUInt32LE(24)!==24000||
    bytes.readUInt16LE(34)!==16||bytes.readUInt32LE(40)!==bytes.length-44)
    throw Error('需要标准单声道 24 kHz PCM16 WAV')
  const pcm=new Int16Array(bytes.buffer,bytes.byteOffset+44,(bytes.length-44)/2)
  const mean=pcm.reduce((a,b)=>a+b,0)/pcm.length
  const x=Float32Array.from(pcm,y=>y-mean)
  let peak=0,sum=0
  for(const [i,v] of x.entries()){
    // Temper sibilants in the slower take without changing its timing.
    if(soft&&i)x[i]=.84*v+.16*x[i-1]
    peak=Math.max(peak,Math.abs(x[i]))
    sum+=x[i]*x[i]
  }
  const rms=Math.sqrt(sum/x.length)
  if(!(rms>=8))throw Error('空录音')
  const gain=32767*Math.min(.86/peak,10**((soft?-21.9:-20.7)/20)/rms)
  for(let i=0;i<x.length;i++)pcm[i]=Math.round(gain*x[i]*Math.min(1,i/144,(x.length-i-1)/144))
  return pcm.length
}

const takes=[],files=new Map()
for(const [i,text] of texts.entries()){
  const id='touch'+String(i+1).padStart(2,'0')
  const words=pronounce(text),clips=[]
  for(const [n,style] of ['活泼','软糯'].entries()){
    const source=join(raw,id+'-'+n),meta=JSON.parse(readFileSync(source+'.json','utf8'))
    const spelling=s=>s.replace(/[^一-鿿]/gu,'')
    if(meta.voice!==bank.voiceId||spelling(meta.text)!==spelling(text))throw Error('请重新生成 '+id+' '+style)
    const file='交互升级/'+style+'/'+id+'.wav'
    const wav=readFileSync(source+'.wav')
    const samples=master(wav,n===1)
    const stage=join(raw,id+'-'+n+'-normalized.wav')
    writeFileSync(stage,wav)
    files.set(file,stage)
    clips.push({style,file,durationMs:Math.round(samples/24*1000)/1000,samples,syllables:[]})
    takes.push({id:file,path:stage,words})
  }
  bank.lines.push({id,key:id,title:text,text,clips})
}
if(!takes.length)throw Error('没有配音')
const results=align(takes)
writeFileSync(join(raw,'../alignment.json'),JSON.stringify(results,null,2))
for(const line of bank.lines)for(const clip of line.clips){
  const r=results[clip.file]
  console.log(line.id,clip.style,line.text,r.transcript,r.review.map(w=>w.index+' '+w.reasons.join('/')).join(' '))
  clip.syllables=r.syllables
  const last=clip.syllables.at(-1)
  last.endMs=Math.min(last.endMs,clip.durationMs)
  const sample=createSpeechSampler({clips:[{...clip,id:line.id,startMs:0,text:line.text}]})
  for(const {startMs,endMs} of clip.syllables){
    const pose=sample(line.id,(startMs+endMs)/2)
    if(!pose||!Object.values(pose).every(Number.isFinite))throw Error('无效口型 '+clip.file)
  }
}
for(const style of ['活泼','软糯'])mkdirSync(join(dest,'交互升级',style),{recursive:true})
for(const [file,stage] of files)renameSync(stage,join(dest,file))
const output=join(dest,'交互升级.json')
writeFileSync(output+'.tmp',JSON.stringify(bank,null,2)+'\n')
renameSync(output+'.tmp',output)
