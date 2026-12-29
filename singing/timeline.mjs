import {writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {reading,estimate} from './lyrics.mjs'

function stamp(ms){
  const pad=n=>String(n).padStart(2,'0')
  return [Math.floor(ms/3600000),Math.floor(ms/60000)%60,Math.floor(ms/1000)%60]
    .map(pad).join(':')+','+String(ms%1000).padStart(3,'0')
}

// Preserve every in-range caption, even for languages without a reading map.
// Line times are absolute. Syllable times are offsets from the line start.
export function timeline(out,lyrics,lexicon,pcm){
  const durationMs=Math.floor(pcm.length/24)
  const lines=[],review=[]
  for(const [i,line] of lyrics.lines.entries()){
    const {startMs,text}=line
    const endMs=Math.min(line.endMs??durationMs,durationMs)
    if(startMs>=endMs){
      review.push({line:i+1,reason:'歌词超出音频范围'})
      continue
    }
    const {spoken,missing}=reading(text,lexicon)
    const syllables=line.syllables??estimate(pcm.subarray(startMs*24,endMs*24),spoken)
    if(!syllables.length||missing.length)review.push({line:i+1,missing,reason:'读音或人声不足'})
    const timing=line.syllables?'provided':syllables.length?'estimated':'none'
    lines.push({startMs,endMs,text,syllables,timing})
  }
  if(!lines.length)throw Error('歌词时间超出音频范围')
  const data={durationMs,lines,review}
  writeFileSync(join(out,'timeline.json'),JSON.stringify(data,null,2)+'\n')
  writeFileSync(join(out,'captions.srt'),lines.map(({startMs,endMs,text},i)=>
    [i+1,stamp(startMs)+' --> '+stamp(endMs),text,''].join('\n')).join('\n'))
  return data
}
