// MITNC-1.0
import {spawn,execFileSync} from 'node:child_process'
import {once} from 'node:events'
import {renameSync,rmSync} from 'node:fs'
import {extname,join,dirname} from 'node:path'
import assert from 'node:assert/strict'

export function probe(path,width,height,count,alpha){
  const {streams}=JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-of','json',path]))
  assert.equal(streams.length,1)
  const s=streams[0]
  assert.deepEqual([s.width,s.height,s.r_frame_rate,s.avg_frame_rate,+s.nb_frames],[width,height,'60/1','60/1',count])
  assert(Math.abs(Number(s.duration)-count/60)<1e-5)
  if(alpha){
    assert.equal(s.codec_tag_string,'ap4h')
    assert.match(s.pix_fmt,/^yuva444p/)
  }else assert.equal(s.codec_name,'h264')
  return {width,height,count,fps:60,duration:+s.duration,codec:s.codec_name,profile:s.profile,format:s.pix_fmt,audio:false}
}

export async function encode(file,w,h,frames,source){
  const alpha=extname(file)==='.mov'
  const temp=join(dirname(file),'.encode-'+process.pid+extname(file))
  const codec=alpha?['-c:v','prores_ks','-profile:v','4444','-alpha_bits','16','-pix_fmt','yuva444p10le']:
    ['-c:v','libx264','-preset','fast','-crf','14','-pix_fmt','yuv420p','-movflags','+faststart']
  const ff=spawn('ffmpeg',['-loglevel','error','-y','-f','rawvideo','-pixel_format','rgba','-video_size',w+'x'+h,
    '-framerate','60','-i','pipe:0','-an','-vf','scale=out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+full_chroma_int',
    '-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709',...codec,'-threads','4',temp],{stdio:['pipe','inherit','inherit']})
  const finished=once(ff,'close')
  let sent=0,pipeError
  ff.stdin.on('error',e=>{pipeError=e})
  try{
    for(const pixels of source){
      if(pipeError)throw pipeError
      assert.equal(pixels.byteLength,w*h*4)
      if(!ff.stdin.write(pixels))await once(ff.stdin,'drain')
      sent++
    }
    ff.stdin.end()
    assert.equal((await finished)[0],0)
    assert.equal(sent,frames)
    const result=probe(temp,w,h,frames,alpha)
    renameSync(temp,file)
    console.log(file,result)
  }finally{
    if(ff.exitCode===null)ff.kill()
    rmSync(temp,{force:true})
  }
}
