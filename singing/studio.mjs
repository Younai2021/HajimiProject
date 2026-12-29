import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {speech} from '../video/promo/speech.mjs'
import {prepare} from '../video/promo/prepare.mjs'
import {captions,srt} from '../video/promo/captions.mjs'
import {estimate,reading} from './lyrics.mjs'
import {writeTake} from './audio.mjs'

import {save} from './project.mjs'
export async function makeStudio(out,lyrics,lexicon,pcm){
  const durationMs=Math.floor(pcm.length/24)
  const lines=[],review=[],pending=[]
  const takes=join(out,'lines')
  mkdirSync(takes)
  for(const [index,lyric] of lyrics.lines.entries()){
    const {startMs,endMs,text}=lyric
    const end=Math.min(endMs??durationMs,durationMs)
    const id='line-'+String(index+1).padStart(3,'0')
    if(startMs>=end){review.push({id,reason:'歌词超出音频范围'});continue}
    const {spoken,caption,missing}=reading(text,lexicon)
    const data=pcm.subarray(startMs*24,end*24)
    const syllables=lyric.syllables??estimate(data,spoken)
    if(missing.length)review.push({id,missing})
    if(!syllables.length){review.push({id,reason:'未检测到足够人声或缺少中文读音'});continue}
    const file='lines/'+id+'.wav'
    const path=join(out,file)
    writeTake(data,path)
    const line={id,startMs,file,text:spoken,caption,syllables,emotion:'认真'}
    lines.push(line)
    if(!lyric.syllables)pending.push({id,path,words:speech.pronounce(spoken),line})
  }
  if(!lines.length)throw Error('没有歌词匹配人声。请核对歌曲版本和歌词时间')
  let aligned=0
  if(process.env.SENSEVOICE_DIR){
    const {align}=await import('../video/promo/plugins/sensevoice.mjs')
    // The speech aligner caps syllables at 1.3 s. Keep long held vowels on
    // the energy track, and isolate failures instead of losing the whole song.
    const batch=items=>{
      if(!items.length)return
      let results
      try {results=align(items)} catch {
        if(items.length>1){
          const mid=Math.floor(items.length/2)
          batch(items.slice(0,mid));batch(items.slice(mid))
        }else review.push({id:items[0].id,reason:'对齐失败，沿用能量估计'})
        return
      }
      for(const item of items){
        const r=results[item.id]
        const anchors=r.anchorsMs.filter(t=>t!==null).length
        if(anchors>=item.words.length*.6&&r.review.length<=item.words.length*.5){
          lines.find(l=>l.id===item.id).syllables=r.syllables
          aligned++
          if(r.review.length)review.push({id:item.id,flags:r.review})
        }else review.push({id:item.id,reason:'识别锚点不足，沿用能量估计'})
      }
    }
    batch(pending.filter(t=>t.line.syllables.every(s=>s.endMs-s.startMs<=1300)).map(({line,...take})=>take))
  }
  const project=join(out,'studio.json')
  save(project,{durationMs,host:true,lines})
  const dest=join(out,'studio')
  const plan=await prepare(project,dest)
  writeFileSync(join(out,'captions.srt'),srt(captions(plan)))
  const info={lines:lines.length,timedLines:lines.length-pending.length,asrLines:aligned,estimatedLines:pending.length-aligned,review}
  save(join(out,'alignment.json'),info)
  return info
}

export async function render(out){
  const {compose}=await import('../video/promo/compose.mjs')
  const {execFileSync}=await import('node:child_process')
  const dest=join(out,'studio')
  const plan=await prepare(join(out,'studio.json'),dest)
  await compose(plan,dest,'render')
  execFileSync('ffmpeg',['-nostdin','-v','error','-n','-i',join(dest,'preview.mp4'),'-i',join(out,'mix.wav'),
    '-map','0:v','-map','1:a','-c:v','copy','-c:a','aac','-b:a','256k','-movflags','+faststart',join(out,'performance.mp4')])
}
