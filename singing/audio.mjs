import {execFileSync} from 'node:child_process'
import {existsSync, mkdirSync, readdirSync, readFileSync, statSync} from 'node:fs'
import {join, resolve} from 'node:path'

export const home = join(import.meta.dirname,'.runtime')
export const seed = resolve(process.env.SEED_VC_DIR || join(home,'seed-vc'))
export const python = resolve(process.env.SING_PYTHON || join(home,'venv/bin/python'))
export const reference = join(import.meta.dirname,'references/kimi.wav')
export const endpoint = process.env.SING_HF_ENDPOINT || 'https://hf-mirror.com'
const env = {...process.env, HF_HOME:join(home,'hf'), TORCH_HOME:join(home,'torch'),
  HF_ENDPOINT:endpoint, HF_HUB_DISABLE_IMPLICIT_TOKEN:'1', HF_HUB_DISABLE_XET:'1',
  HF_HUB_DOWNLOAD_TIMEOUT:'120', HF_HUB_ETAG_TIMEOUT:'30',
  NUMBA_CACHE_DIR:join(home,'numba'), MPLCONFIGDIR:join(home,'mpl'), PYTORCH_ENABLE_MPS_FALLBACK:'1'}
// Only public weights are needed. Never forward existing login tokens to a mirror.
for(const key of ['HF_TOKEN','HF_TOKEN_PATH','HUGGING_FACE_HUB_TOKEN','HUGGINGFACE_HUB_TOKEN'])delete env[key]
export function cachedWeights(){
  const root=join(seed,'checkpoints')
  try {
    const files=JSON.parse(readFileSync(join(root,'singing-weights.json'),'utf8'))
    return Object.keys(files).length===9 && Object.entries(files).every(([file,size])=>
      size>0 && statSync(join(root,file)).size===size)
  } catch {return false}
}
export function status(){
  const cli=existsSync(join(seed,'inference.py'))
  if(!existsSync(python))return {seed:cli,python:false}
  try {
    const info=execFileSync(python,['-c','import torch,torchaudio,demucs,librosa,transformers,json; print(json.dumps(dict(torch=torch.__version__,mps=torch.backends.mps.is_available())))'],{env,encoding:'utf8'})
    return {seed:cli,python:true,weightsVerified:cachedWeights(),...JSON.parse(info)}
  } catch {return {seed:cli,python:true,dependencies:false}}
}
function model(args,cwd=home){
  mkdirSync(home,{recursive:true})
  const runtime=cwd===seed&&cachedWeights()?{...env,HF_HUB_OFFLINE:'1',TRANSFORMERS_OFFLINE:'1'}:env
  execFileSync(python,args,{cwd,env:runtime,stdio:'inherit'})
}
export function separate(source,out){
  model(['-m','demucs','-n','htdemucs','--two-stems','vocals','--float32','-d','cpu','-j','0','-o',out,source])
  const dir=join(out,'htdemucs','source')
  return {vocal:join(dir,'vocals.wav'),bed:join(dir,'no_vocals.wav')}
}
export function seedArgs(vocal,out,steps,target){
  return ['inference.py','--source',vocal,'--target',target??reference,'--output',out,
    '--f0-condition','True','--auto-f0-adjust','False','--semi-tone-shift','0',
    '--length-adjust','1.0','--diffusion-steps',String(steps),'--fp16','False']
}
export function convert(vocal,out,steps,target){
  const args=seedArgs(vocal,out,steps,target)
  if(process.platform==='darwin'&&existsSync(join(seed,'modules/rmvpe.py')))
    args[0]=join(import.meta.dirname,'seed_macos.py')
  model(args,seed)
  const results=readdirSync(out).filter(f=>/^vc_.*\.wav$/i.test(f))
  if(results.length!==1)throw Error('Seed-VC 没有返回唯一的 WAV')
  return join(out,results[0])
}
export function ff(args,input){
  return execFileSync('ffmpeg',['-nostdin','-v','error','-xerror','-n',...args],
    {input,maxBuffer:256*1024*1024})
}
export function probe(file){
  const stream=JSON.parse(execFileSync('ffprobe',['-v','error','-select_streams','a:0',
    '-show_entries','stream=codec_name,sample_rate,channels,duration,duration_ts,time_base','-of','json',file])).streams[0]
  if(!stream)throw Error('缺少音频流')
  return {codec:stream.codec_name,channels:stream.channels,rate:+stream.sample_rate,
    seconds:+stream.duration,samples:stream.time_base==='1/44100'?+stream.duration_ts:null}
}
export function normalize(file,dest,channels=2,samples){
  const filter=samples?['-af','aresample=44100,apad,atrim=end_sample='+samples]:[]
  ff(['-i',file,'-map','0:a:0',...filter,'-ar','44100','-ac',String(channels),'-c:a','pcm_f32le',dest])
  const {samples:n}=probe(dest)
  if(!n||samples&&samples!==n)throw Error('音频长度异常')
  return n
}
export function mono(file){
  const data=ff(['-i',file,'-ar','24000','-ac','1','-f','s16le','pipe:1'])
  return new Int16Array(data.buffer,data.byteOffset,data.length/2)
}
export function writeTake(pcm,file){
  execFileSync('ffmpeg',['-nostdin','-v','error','-n','-f','s16le','-ar','24000','-ac','1','-i','pipe:0',file],{input:pcm})
}
export function fit(input,dest,samples){
  const delta=probe(input).seconds-samples/44100
  if(!Number.isFinite(delta)||Math.abs(delta)>.12)throw Error('音轨时长相差超过 120 ms，停止混音，请核对音源版本')
  normalize(input,dest,1,samples)
  return Math.round(delta*1000)
}
function rms(pcm){
  let sum=0,n=0
  for (const s of pcm) if(Math.abs(s)>60){sum+=s*s;n++}
  if(!n)throw Error('人声轨为空或静音')
  return Math.sqrt(sum/n)
}
export function mix(vocal,bed,dest,gain){
  const vocals='pan=stereo|c0=c0|c1=c0,volume='+gain
  const limiter='alimiter=limit=0.94:level=0:latency=1'
  const filter=bed?'[0:a]'+vocals+'[v];[v][1:a]amix=inputs=2:duration=first:normalize=0,'+limiter:vocals+','+limiter
  ff(['-i',vocal,...(bed?['-i',bed]:[]),'-filter_complex',filter,'-ar','44100','-ac','2','-c:a','pcm_s24le',dest])
}

// Estimate F0 on short voiced windows only. Subsample 24 kHz PCM to 8 kHz
// after a box filter. Pick the first strong local peak of normalized correlation.
function pitch(pcm,start){
  const x=new Float64Array(480)
  for(let i=0;i<x.length;i++){
    const j=start+3*i
    x[i]=(pcm[j]+pcm[j+1]+pcm[j+2])/3
  }
  if(x.reduce((s,v)=>s+v*v,0)/x.length<180**2)return null
  const corr=new Float64Array(117)
  for(let lag=6;lag<corr.length;lag++){
    let xy=0,xx=0,yy=0
    for(let i=0;i<360;i++){
      xy+=x[i]*x[i+lag];xx+=x[i]**2;yy+=x[i+lag]**2
    }
    corr[lag]=xy/Math.sqrt(xx*yy+1)
  }
  const threshold=Math.max(.65,.9*Math.max(...corr))
  for(let k=7;k<116;k++){
    const a=corr[k-1],b=corr[k],c=corr[k+1]
    if(b>=threshold && b>a && b>=c)return 8000/(k+.5*(a-c)/(a-2*b+c))
  }
  return null
}
export function compare(original,result){
  const gain=Math.min(2,Math.max(.5,rms(original)/rms(result)))
  const errors=[]
  let voiced=0
  for(let i=0;i+1440<=Math.min(original.length,result.length);i+=1200){
    const a=pitch(original,i)
    if(!a)continue
    voiced++
    const b=pitch(result,i)
    if(b)errors.push(Math.abs(1200*Math.log2(b/a)))
  }
  errors.sort((a,b)=>a-b)
  const quantile=q=>errors.length?Math.round(errors[Math.floor(errors.length*q)]):null
  return {gain,voiced,matched:errors.length,medianAbsCents:quantile(.5),p90AbsCents:quantile(.9)}
}
