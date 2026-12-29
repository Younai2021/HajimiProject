// Mixed exports may begin with several JSON credit lines before standard LRC.
const stamp = /\[(\d+):([0-5]\d)(?:[.:](\d{1,3}))?\]/g
const credit = /^(?:词曲|作词|作曲|词|曲|编曲|演唱|制作[^\s:：]*|吉他|贝斯|和声[^\s:：]*|录音[^\s:：]*|混音[^\s:：]*|母带[^\s:：]*|发行|OP|SP|监制|出品|键盘|鼓)\s*[:：]/i

export function parseLrc(input) {
  const events = []
  let offset = 0, metadata = 0
  for (const raw of input.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) continue
    if (line.startsWith('{')) {
      const data = JSON.parse(line)
      if (!Array.isArray(data.c) || !Number.isFinite(data.t)) throw Error('未知的 JSON 歌词行')
      metadata++
      continue
    }
    const shift = line.match(/^\[offset:([+-]?\d+)\]$/i)
    if (shift) { offset = Number(shift[1]); continue }
    const tags = [...line.matchAll(stamp)]
    if (!tags.length) {
      if (/^\[[a-z]+:.*\]$/i.test(line)) { metadata++; continue }
      throw Error('歌词时间戳格式有误，请检查 LRC')
    }
    const text = line.replace(stamp, '').trim()
    for (const [,m,s,f=''] of tags) {
      const time = (+m*60 + +s)*1000 + +f.padEnd(3,'0')
      events.push({time, text, kind:!text ? 'gap' : credit.test(text) ? 'credit' : 'lyric'})
    }
  }
  events.sort((a,b)=>a.time-b.time)
  const lines = []
  for (const [i,e] of events.entries()) {
    if (e.kind !== 'lyric') continue
    const startMs = Math.max(0,e.time-offset)
    const endMs = events[i+1] ? events[i+1].time-offset : null
    if (endMs !== null && endMs <= startMs) throw Error('歌词时间重叠或偏移超界，位置 '+e.time+' ms')
    lines.push({startMs,endMs,text:e.text})
  }
  if (!lines.length) throw Error('没有可用的演唱时间戳')
  return {metadata,offset,events:events.length,credits:events.filter(e=>e.kind==='credit').length,
    gaps:events.filter(e=>e.kind==='gap').length,lines}
}

export function reading(text, lexicon={}) {
  let spoken = ''
  const missing = []
  const caption = Array.from(text.matchAll(/[a-zA-Z0-9']+|./gu), ([word])=>{
    if (/^[a-zA-Z0-9']/.test(word) && !Object.hasOwn(lexicon,word)) missing.push(word)
    const value = Object.hasOwn(lexicon,word) ? lexicon[word] : word
    const sounds = value.match(/\p{Script=Han}/gu) ?? []
    spoken += sounds.join('')
    return {text:word,count:sounds.length}
  })
  return {spoken,caption,missing}
}

// A fallback for sung passages without reliable ASR. Fit boundaries to 10 ms
// vocal energy dips near the expected beats. Never infer activity from the mix.
export function estimate(pcm, spoken) {
  const chars = Array.from(spoken)
  const levels = []
  for (let i=0;i<pcm.length;i+=240) {
    let sum = 0
    for (let j=i;j<Math.min(i+240,pcm.length);j++) sum+=pcm[j]**2
    levels.push(Math.sqrt(sum/240))
  }
  const peak = levels.reduce((a,b)=>Math.max(a,b),0)
  const active = levels.flatMap((v,i)=>v>Math.max(60,peak*.045)?[i]:[])
  if (!chars.length || active.length<chars.length*2) return []
  const cuts = [0], spacing = active.length/chars.length
  for (let k=1;k<chars.length;k++) {
    const ideal = spacing*k
    const low = Math.max(cuts.at(-1)+2,Math.ceil(ideal-spacing*.44))
    const high = Math.min(active.length-2*(chars.length-k),Math.floor(ideal+spacing*.44))
    let best=Infinity, cut=low
    for (let j=low;j<=high;j++) {
      const gap = active[j]-active[j-1]
      const cost = (gap>5 ? -.4 : (levels[active[j]]+levels[active[j-1]])/(2*peak)) + 3*((j-ideal)/spacing)**2
      if (cost<best) { best=cost; cut=j }
    }
    cuts.push(cut)
  }
  cuts.push(active.length)
  return chars.map((char,i)=>({char,startMs:active[cuts[i]]*10,
    endMs:Math.min(pcm.length/24,(active[cuts[i+1]-1]+1)*10)}))
}

// Optional sidecar. A stale edit must never put the right mouth shapes on the
// wrong words. Song times are absolute, individual syllable times are local.
export function applyTiming(lyrics,lexicon,timing){
  if(!Array.isArray(timing.lines)||timing.lines.length!==lyrics.lines.length)
    throw Error('逐字标注与 LRC 行数不符')
  const errors=[]
  const lines=lyrics.lines.map((line,i)=>{
    const {startMs,endMs,syllables}=timing.lines[i]
    const {spoken,missing}=reading(line.text,lexicon)
    if(startMs!==line.startMs||endMs!==line.endMs||missing.length||!Array.isArray(syllables)||
       !syllables.length||syllables.length!==spoken.length||syllables.some((s,j)=>
         s.char!==spoken[j]||!Number.isSafeInteger(s.startMs)||!Number.isSafeInteger(s.endMs)||
         s.startMs<(syllables[j-1]?.endMs??0)||s.endMs<=s.startMs||s.endMs>endMs-startMs))
      errors.push(i+1)
    return {...line,syllables}
  })
  if(errors.length)throw Error('逐字标注与歌词或时间不符，行号 '+errors.join(', '))
  return {...lyrics,lines}
}
