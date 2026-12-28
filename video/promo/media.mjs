import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { capture } from './capture.mjs'
import { cached, fingerprint } from './cache.mjs'

const crops={
  tail:[.54,.67,.48], hair:[.50,.23,.45], eyes:[.5,.18,.22],
  head:[.5,.18,.33], hands:[.5,.49,.40], knees:[.5,.76,.30], shoes:[.5,.9,.24]
}
function zoom(focus){
  if(!focus)return ''
  const area=Array.isArray(focus)?focus:crops[focus]
  if(!area||area.length!==3||!area.every(v=>Number.isFinite(v)&&v>=0&&v<=1)||area[2]<.05)throw Error('未知特写范围 '+focus)
  const [cx,cy,z]=area
  const start=n=>Math.min(1-z,Math.max(0,n-z/2))
  return 'crop=iw*'+z+':ih*'+z+':iw*'+start(cx)+':ih*'+start(cy)+','
}

export async function footage(scene,plan,base,out,previous){
  const {width:w,height:h}=plan.config,frames=plan.frames
  const compare=scene.template==='版本对比',tall=w<h
  const speed=scene.rate??(scene.template==='慢动作回放'?.5:1)
  const offset=scene.offsetMs??0
  if(!(Number.isFinite(speed)&&speed>=.1&&speed<=4&&Number.isFinite(offset)&&offset>=0))throw Error('素材偏移或速度无效')
  const crop=zoom(scene.focus)
  async function source(input,slot){
    if(input?.startsWith('@')){
      const take=previous.get(input.slice(1))
      if(!take)throw Error('只能回放已完成的前序镜头 '+input)
      return take
    }
    if(input && !/^v\d+(\.\d+)*$/.test(input)&&input!=='current')return resolve(base,input)
    if(!input&&!scene.action&&!scene.steps)throw Error('镜头缺少素材或网页动作')
    const html=!input||input==='current'?'dist/Hajimi.html':
      [join('versions',input,'Hajimi.html'),join('versions',input,'dist/Hajimi.html')].find(p=>existsSync(p))
    if(!html||!existsSync(html))throw Error('找不到网页版本 '+(input??'current')+'，可用该版本的实录视频代替')
    return capture(html,join(out,slot+'.mp4'),Math.ceil(frames*speed+offset*.06),
      scene.steps??[scene.action??'idle'],scene.clean??compare)
  }
  if(!compare&&!scene.source&&!scene.action&&!scene.steps)return
  const inputs=compare?[await source(scene.before,'before'),await source(scene.after,'after')]:[await source(scene.source,'capture')]
  if(!compare&&!crop&&speed===1&&!offset)return inputs[0]
  const file=join(out,'media.mp4')
  await cached(file,[inputs.map(fingerprint),crop,w,h,frames,offset,speed,compare,fingerprint(new URL(import.meta.url))],()=>{
    const W=compare&&!tall?w/2:w,H=compare&&tall?h/2:h
    const filters=inputs.map((_,i)=>'['+i+':v]setpts=(PTS-STARTPTS)/'+speed+',fps=60,'+crop+
      'scale='+W+':'+H+':force_original_aspect_ratio=decrease,pad='+W+':'+H+':(ow-iw)/2:(oh-ih)/2:color=0x121126,'+
      'setsar=1,format=yuv444p,tpad=stop_mode=clone:stop_duration='+frames/60+',trim=end_frame='+frames+'[v'+i+']')
    if(compare)filters.push('[v0][v1]'+(tall?'v':'h')+'stack=inputs=2[v]')
    execFileSync('ffmpeg',['-v','error','-y',...inputs.flatMap(f=>['-ss',String(offset/1000),'-i',f]),
      '-filter_complex',filters.join(';'),'-map',compare?'[v]':'[v0]','-an','-c:v','libx264',
      '-pix_fmt','yuv420p','-crf','14',file],{stdio:'inherit'})
    const actual=execFileSync('ffprobe',['-v','error','-select_streams','v:0','-show_entries','stream=nb_frames',
      '-of','csv=p=0',file])
    if(+actual!==frames)throw Error('素材截取失败，请检查时间范围')
  })
  return file
}
