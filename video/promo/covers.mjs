import {createCanvas,loadImage} from '@napi-rs/canvas'
import {zipSync} from 'fflate'
import {join,resolve} from 'node:path'
import {mkdirSync,writeFileSync,readFileSync,existsSync} from 'node:fs'
import {execFileSync} from 'node:child_process'

// Logical dimensions. All three layouts are rendered at 2x for delivery.
export const formats = [['16x9',1920,1080],['4x3',1440,1080],['3x4',1080,1440]]
export function exportCovers(out,draw,folder='covers',prefix='cover'){
  const files={}
  for(const [ratio,w,h] of formats){
    const canvas=createCanvas(w*2,h*2),ctx=canvas.getContext('2d')
    ctx.scale(2,2)
    ctx.imageSmoothingQuality='high'
    draw(ctx,w,h,ratio)
    const bytes=canvas.toBuffer('image/jpeg',93)
    if(bytes.length<1000||canvas.width!==w*2||canvas.height!==h*2)throw Error('封面尺寸异常 '+ratio)
    files[prefix+'-'+ratio+'.jpg']=bytes
  }
  const dir=join(out,folder)
  mkdirSync(dir,{recursive:true})
  for(const [name,bytes] of Object.entries(files))writeFileSync(join(dir,name),bytes)
  writeFileSync(dir+'.zip',zipSync(files,{level:0}))
  return files
}

async function frame(file,ms){
  const data=execFileSync('ffmpeg',['-nostdin','-v','error','-ss',String(ms/1000),'-i',file,
    '-frames:v','1','-f','image2pipe','-c:v','png','-'],{maxBuffer:64*1024*1024})
  if(!data.length)throw Error('取帧时间超出视频范围 '+ms+'ms')
  return loadImage(data)
}
async function subject(project,out,base){
  const cfg=project.cover??{}
  if(cfg.image)return loadImage(resolve(base,cfg.image))
  const video=join(out,'preview.mp4')
  if(cfg.atMs!==undefined){
    if(!Number.isFinite(cfg.atMs)||cfg.atMs<0)throw Error('cover.atMs 必须为非负毫秒数')
    return frame(video,cfg.atMs)
  }
  const plan=JSON.parse(readFileSync(join(out,'timeline.json')))
  const folders=plan.shots?plan.shots.map(s=>join(out,'scenes',s.id)):[out]
  for(const dir of folders){
    const file=join(dir,'avatar.mov')
    if(!existsSync(file))continue
    const first=JSON.parse(readFileSync(join(dir,'timeline.json'))).lines?.[0]
    if(!first)continue
    const img=await frame(file,(first.startMs??0)+Math.min(350,Math.floor((first.syllables?.at(-1)?.endMs??0)/2)))
    const probe=createCanvas(32,32)
    probe.getContext('2d').drawImage(img,0,0,32,32)
    if(probe.data().some((a,i)=>i%4===3&&a>180))return img
  }
  const duration=Number(execFileSync('ffprobe',['-v','error','-show_entries','format=duration','-of','csv=p=0',video]))
  return frame(video,Math.floor(duration*350))
}

export async function makeCovers(project,out,base){
  const image=await subject(project,out,base)
  const title=String(project.cover?.title||project.title||project.scenes?.find(s=>s.title)?.title||'Hajimi').trim()
  return exportCovers(out,(c,w,h)=>{
    const vertical=h>w,wide=w>1600
    const bg=c.createLinearGradient(0,h,w,0)
    bg.addColorStop(0,'#111431');bg.addColorStop(.54,'#392e69');bg.addColorStop(1,'#8371b7')
    c.fillStyle=bg;c.fillRect(0,0,w,h)
    for(let i=1;i<=210;i++){
      const x=(i*.618034%1)*w,y=(i*.43283%1)*h,r=i%8===0?3:1.3
      c.fillStyle=i%3?'#ebe6ff77':'#ffdf97'
      c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.fill()
    }
    const boxW=w*(vertical?.94:wide?.52:.51),boxH=h*(vertical?.59:.94)
    const scale=Math.min(boxW/image.width,boxH/image.height)
    const iw=image.width*scale,ih=image.height*scale
    const x=vertical?w/2:w*(wide?.25:.255),y=vertical?h*.781:h*.5
    c.drawImage(image,(vertical?w*.5:w*.728)-iw/2,(vertical?h*.33:h*.50)-ih/2,iw,ih)
    const chars=Array.from(title),limit=vertical?8:wide?7:6
    const rows=Math.min(3,Math.max(1,Math.ceil(chars.length/limit)))
    const count=Math.ceil(chars.length/rows)
    const width=w*(vertical?.89:.43),size=Math.min(vertical?126:wide?164:135,width/count,(vertical?350:660)/rows)
    c.textAlign='center';c.textBaseline='middle'
    c.font='bold '+size+'px "Songti SC"'
    c.fillStyle='#fffaf3';c.shadowColor='#110e38';c.shadowBlur=22
    for(let i=0;i<rows;i++)c.fillText(chars.slice(i*count,(i+1)*count).join(''),x,y+(i-(rows-1)/2)*size*1.15,width)
    c.shadowBlur=0;c.fillStyle='#ffdc99'
    c.font='bold 29px Georgia';c.fillText('H A J I M I   /   3 D',x,y-rows*size*.59-52)
    c.fillRect(x-45,y+rows*size*.59+42,90,4)
  })
}
