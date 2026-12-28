import { execFileSync } from 'node:child_process'
import { writeFileSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { createCanvas } from '@napi-rs/canvas'
import { build } from 'esbuild'
import { encode } from '../render/encode.mjs'
import { cached,fingerprint } from './cache.mjs'
import { artwork } from './art.mjs'
import { renderAvatar } from './avatar.mjs'
import { captions, layout, srt, subtitleFrames } from './captions.mjs'

function inspect(file){
  return JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-of','json',file])).streams
}

// Reuse the viewer's seeded sky when the project has no footage yet.
async function plate({width:w,height:h,k},title,file){
  const {outputFiles}=await build({entryPoints:['src/sky.ts'],bundle:true,format:'cjs',write:false})
  const module={exports:{}}
  const document={createElement:()=>createCanvas(1,1),querySelector:()=>({append(){}})}
  new Function('module','document',outputFiles[0].text)(module,document)
  const canvas=createCanvas(w,h),ctx=canvas.getContext('2d')
  module.exports.paintSky(w,h,1,true,canvas)
  ctx.fillStyle='#12112662';ctx.fillRect(0,0,w,h)
  if(title){
    ctx.translate(w/2,h*.41);ctx.scale(k,k)
    ctx.textAlign='center';ctx.textBaseline='middle'
    ctx.font='italic 700 192px Baskerville, serif'
    ctx.shadowColor='#190e48';ctx.shadowBlur=26
    const gradient=ctx.createLinearGradient(0,-90,0,90)
    gradient.addColorStop(0,'#fff5ca');gradient.addColorStop(.55,'#ffdf92');gradient.addColorStop(1,'#efb768')
    ctx.fillStyle=gradient;ctx.fillText(title,0,0,w*.78/k)
    ctx.font='700 29px "Avenir Next", sans-serif';ctx.fillStyle='#fff5df'
    ctx.textAlign='right';ctx.fillText('V O I C E',-32,148)
    ctx.textAlign='left';ctx.fillText('S T U D I O',32,148)
    ctx.fillStyle='#ffdf92'
    ctx.beginPath();ctx.moveTo(0,130)
    for(const [x,y] of [[14,148],[0,166],[-14,148],[0,130]])ctx.quadraticCurveTo(0,148,x,y)
    ctx.fill()
    for(const side of [-1,1]){
      ctx.fillStyle='#ffe4a899';ctx.fillRect(side*240,148,side*134,2)
    }
  }
  writeFileSync(file,canvas.toBuffer('image/png'))
}

export async function compose(plan,out,mode){
  const {config,frames,windows,background}=plan
  const box=layout(plan),{width,height,size,x,y}=box
  const cues=captions(plan)
  writeFileSync(join(out,'captions.srt'),srt(cues))
  if(mode==='prepare')return
  const volume=config.backgroundVolume??0
  if(!Number.isFinite(volume)||volume<0||volume>1)throw Error('backgroundVolume 范围为 0 到 1')
  const plateFile=background||join(out,'sky.png')
  const streams=background&&mode!=='subtitles'?inspect(plateFile):[]
  if(background&&mode!=='subtitles'&&!streams.some(s=>s.codec_type==='video'))throw Error('底片没有画面')
  if(mode!=='subtitles')await renderAvatar(plan,out)
  const subs=join(out,'captions.mov')
  const subKey=await cached(subs,[cues,box,config.subtitles,config.host,windows,frames,fingerprint('video/promo/captions.mjs')],
    ()=>encode(subs,width,height,frames,subtitleFrames(plan,cues,box)))
  if(mode==='subtitles')return
  const art=join(out,'graphics.mov')
  const artKey=plan.scene&&await cached(art,[plan.scene,box,frames,windows,!!background,fingerprint('video/promo/art.mjs')],
    ()=>encode(art,width,height,frames,artwork(plan,box)))
  if(!background)await plate(box,config.title,plateFile)

  const args=['-v','error','-nostdin','-y','-i',plateFile,'-i',join(out,'voice.wav'),'-i',subs]
  const filters=['[0:v]setpts=PTS-STARTPTS,fps=60,scale='+width+':'+height+
    ':force_original_aspect_ratio=decrease,pad='+width+':'+height+':(ow-iw)/2:(oh-ih)/2:color=0x121126,'+
    'setsar=1,tpad=stop_mode=clone:stop_duration='+frames/60+',trim=end_frame='+frames+'[base]']
  let main='base'
  if(windows.length){
    args.push('-i',join(out,'avatar.mov'))
    filters.push('[3:v]scale='+size+':'+size+':flags=lanczos[pip]',
      '[base][pip]overlay='+x+':'+y+':format=auto[host]')
    main='host'
  }
  filters.push('['+main+'][2:v]overlay=0:0:format=auto[captioned]')
  if(plan.scene){
    args.push('-i',art)
    filters.push('[captioned]['+(windows.length?4:3)+':v]overlay=0:0:format=auto,format=yuv420p[video]')
  }else filters.push('[captioned]format=yuv420p[video]')
  let audio='1:a'
  if(volume&&streams.some(s=>s.codec_type==='audio')){
    filters.push('[0:a]asetpts=PTS-STARTPTS,volume='+volume+'[bed]',
      '[1:a][bed]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.95:level=0:latency=1[audio]')
    audio='[audio]'
  }
  const preview=join(out,'preview.mp4')
  const key=[subKey,artKey,volume,fingerprint(plateFile),fingerprint(join(out,'voice.wav')),
    windows.length&&fingerprint(join(out,'avatar.key')),fingerprint(new URL(import.meta.url))]
  return cached(preview,key,()=>{
    const temp=join(out,'.preview-'+process.pid+'.mp4')
    try{
      execFileSync('ffmpeg',[...args,'-filter_complex',filters.join(';'),'-map','[video]','-map',audio,
        '-c:v','libx264','-preset','fast','-crf','16','-c:a','aac','-b:a','192k','-ar','48000',
        '-movflags','+faststart',temp],{stdio:'inherit'})
      const v=inspect(temp),video=v.find(s=>s.codec_type==='video'),sound=v.find(s=>s.codec_type==='audio')
      if(+video?.nb_frames!==frames||video.avg_frame_rate!=='60/1'||!sound||
        Math.abs(+sound.duration-frames/60)>.025)throw Error('合成后帧数或音轨时长不符')
      renameSync(temp,join(out,'preview.mp4'))
    }finally{rmSync(temp,{force:true})}
  })
}
