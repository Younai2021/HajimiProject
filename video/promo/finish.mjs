import { execFileSync } from 'node:child_process'
import { readFileSync,writeFileSync,renameSync,rmSync } from 'node:fs'
import { join } from 'node:path'
import { cached,fingerprint } from './cache.mjs'
import { ticker } from './art.mjs'

const ff=args=>execFileSync('ffmpeg',['-v','error','-nostdin','-y',...args],{stdio:'inherit'})
const volume=n=>{if(!Number.isFinite(n)||n<0||n>2)throw Error('音量应在 0 至 2 之间');return n}
async function mix(out,{frames,timeline,effects,music}){
  // Assemble PCM on exact 800-sample boundaries at 48 kHz. Never concatenate AAC priming.
  const files=timeline.map(s=>join(out,s.voice))
  const voice=join(out,'voice.wav')
  const voiceKey=await cached(voice,files.map(fingerprint),()=>{
    const raw=Buffer.concat(files.map(f=>readFileSync(f).subarray(44)))
    if(raw.length!==frames*800)throw Error('干声长度不符')
    execFileSync('ffmpeg',['-v','error','-y','-f','s16le','-ar','24000','-ac','1','-i','pipe:0','-ar','48000',voice],{input:raw})
  })
  const master=join(out,'mix.wav')
  await cached(master,[voiceKey,music,music&&fingerprint(music.file),effects,effects.map(e=>fingerprint(e.file)),fingerprint(new URL(import.meta.url))],()=>{
    const args=['-i',voice],filters=[],layers=['[narration]']
    const duration=frames/60
    const stereo='aresample=48000,aformat=channel_layouts=stereo'
    filters.push('[0:a]'+stereo+(music?',asplit=2[narration][key]':'[narration]'))
    if(music){
      args.push('-stream_loop','-1','-i',music.file)
      filters.push('[1:a]'+stereo+',atrim=end_sample='+frames*800+',volume='+volume(music.volume??.22)+
        ',afade=t=out:st='+Math.max(0,duration-.65)+':d='+Math.min(.65,duration)+'[music]',
        '[music][key]sidechaincompress=threshold=0.018:ratio=5:attack=15:release=270[bed]')
      layers.push('[bed]')
    }
    effects.forEach((e,i)=>{
      args.push('-i',e.file)
      const tag='[fx'+i+']'
      filters.push('['+(i+(music?2:1))+':a]'+stereo+',volume='+volume(e.volume??.5)+',adelay='+e.sample+'S:all=1'+tag)
      layers.push(tag)
    })
    filters.push(layers.join('')+'amix=inputs='+layers.length+':duration=first:normalize=0,alimiter=limit=0.91:level=0:latency=1[mix]')
    ff([...args,'-filter_complex',filters.join(';'),'-map','[mix]','-ar','48000',master])
  })
  return master
}
export async function finish(out,job){
  const {frames,width,height,progress,videoKeys,timeline}=job
  const list=join(out,'scenes.ffconcat'),picture=join(out,'picture.mp4')
  writeFileSync(list,timeline.map(s=>'file scenes/'+s.id+'/preview.mp4\nduration '+(s.endFrame-s.startFrame)/60).join('\n')+'\n')
  await cached(picture,[videoKeys,progress,fingerprint('video/promo/art.mjs'),fingerprint(new URL(import.meta.url))],()=>{
    const args=['-f','concat','-safe','1','-i',list]
    if(progress){
      const file=join(out,'progress.png')
      writeFileSync(file,ticker(width,height))
      const margin=Math.round(40*Math.min(width,height)/1080)
      args.push('-i',file,'-filter_complex','[0:v]setpts=N/(60*TB)[seq];[seq][1:v]overlay=x='+(-width+margin)+
        '+n*'+(width-2*margin)+'/'+frames+':y=0:format=auto,format=yuv420p[v]','-map','[v]',
        '-r','60','-c:v','libx264','-preset','fast','-crf','15')
    }else args.push('-map','0:v','-c:v','copy')
    ff([...args,'-an',picture])
  })
  const audio=await mix(out,job),temp=join(out,'.final-'+process.pid+'.mp4')
  try{
    ff(['-i',picture,'-i',audio,'-map','0:v','-map','1:a','-c:v','copy','-c:a','aac','-b:a','192k','-movflags','+faststart',temp])
    const {streams}=JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-of','json',temp]))
    const [v,a]=streams
    if(+v.nb_frames!==frames||v.width!==width||v.height!==height||v.avg_frame_rate!=='60/1'||
      +a.sample_rate!==48000||Math.abs(+a.duration-frames/60)>.024)throw Error('全片声画校验失败 '+v.nb_frames+'/'+frames+' '+a.duration)
    renameSync(temp,join(out,'preview.mp4'))
  }finally{rmSync(temp,{force:true})}
}
