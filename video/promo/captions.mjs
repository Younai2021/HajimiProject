import { createCanvas } from '@napi-rs/canvas'

const palette={
  normal:{size:62,stroke:'#654fcb'},
  angry:{size:62,stroke:'#E85D9C'},
  soft:{size:56,stroke:'#bd8b41'},
  impact:{size:80,stroke:'#E85D9C'}
}
const frame=ms=>Math.ceil(ms*.06-1e-7)
const ease=t=>{const u=Math.max(0,Math.min(1,t));return u*u*(3-2*u)}
const han=s=>/\p{Script=Han}/u.test(s)
const breakAt=/[，、。！？；：,…!?]$/u

// A displayed word can consume several Mandarin mouth cues, e.g. "Vibe" -> 发爱不.
function units(clip){
  const {caption,syllables,id}=clip
  const parts=typeof caption==='string'
    ? Array.from(caption,text=>({text,count:Number(han(text))})):caption
  if(!Array.isArray(parts))throw Error(id+' 字幕格式不正确')
  let index=0
  const tokens=parts.map(({text,count})=>{
    if(!text||typeof text!=='string'||!Number.isInteger(count)||count<0||
      index+count>syllables.length)throw Error(id+' 字幕与读音不匹配')
    const beat=count?[syllables[index].startMs,syllables[index+count-1].endMs]:null
    index+=count
    return {text,beat:beat?.map(ms=>frame(ms+clip.startMs))}
  })
  if(index!==syllables.length)throw Error(id+' 请用 {text,count} 数组指定每个字幕词对应的读音数')
  return tokens
}
export function captions({clips,frames}){
  const cues=[]
  for(const clip of clips){
    if(clip.caption===false)continue
    const rest=units(clip)
    while(rest.length){
      // Prefer phrase boundaries. Keep punctuation attached to its last beat.
      let cut=rest.length
      const stop=rest.slice(0,18).findIndex((u,i)=>i>=5&&/[。！？!?]$/u.test(u.text))
      if(stop>=0 && rest.slice(stop+1).some(u=>u.beat)){
        cut=stop+1
        while(cut<rest.length&&!rest[cut].beat)cut++
      }else if(rest.length>18){
        const pause=rest.slice(0,17).findLastIndex(u=>breakAt.test(u.text))
        cut=pause>=5?pause+1:16
        while(cut<rest.length&&!rest[cut].beat)cut++
      }
      const tokens=rest.splice(0,cut)
      const beats=tokens.filter(t=>t.beat)
      if(!beats.length)throw Error(clip.id+' 字幕没有对应读音')
      const start=beats[0].beat[0],end=Math.min(frames,beats.at(-1).beat[1]+7)
      if(cues.length)cues.at(-1).end=Math.min(start,cues.at(-1).end)
      cues.push({start,end,style:clip.style,emotion:clip.emotion,tokens,text:tokens.map(t=>t.text).join('')})
    }
  }
  return cues
}
export function srt(cues){
  const time=f=>new Date(Math.round(f*1000/60)).toISOString().slice(11,23).replace('.',',')
  return cues.map((c,i)=>(i+1)+'\n'+time(c.start)+' --> '+time(c.end)+'\n'+c.text+'\n').join('\n')
}

export function layout({config,side}){
  const {width=1920,height=1080,pip={},subtitles={}}=config
  if(![width,height].every(v=>Number.isInteger(v)&&v>=320&&v<=4096&&v%2===0))throw Error('宽高须为 320 到 4096 的偶数')
  const k=Math.min(width,height)/1080
  const even=x=>Math.round(x/2)*2
  if(config.host){
    const size=even(900*k)
    return {width,height,k,size,x:even((width-size)/2),y:even((height-size)*.32),margin:0,baseline:height-116*k}
  }
  const size=even((pip.size??360)*k),margin=even((pip.margin??36)*k)
  const x=side===1?margin:width-margin-size,y=height-even((pip.bottom??152)*k)-size
  const bottom=(subtitles.bottom??124)*k
  if(!(size>0&&margin>=0&&x>=0&&x+size<=width&&y>=0&&y+size<=height&&bottom>=70*k&&bottom<=height-200*k))
    throw Error('小窗或字幕超出画面')
  return {width,height,k,size,x,y,margin,baseline:height-bottom}
}

export function typeset(ctx,cue,plan,box){
  const {width,k,size,margin,baseline}=box
  const {windows,side,config:{subtitles:options={}}}=plan
  const reserve=!plan.config.host&&windows.some(([a,b])=>a<cue.end&&b>cue.start)?size+margin:0
  const center=(width+reserve*side)/2,max=width-reserve-140*k
  if(max<240*k)throw Error('小窗过宽，字幕空间不足')
  const style=cue.style,soft=style==='soft',impact=style==='impact'
  const {stroke,size:base}=palette[style]
  const h=base*k*(options.scale??1)
  if(!(h>=base*k*.6&&h<=base*k*1.3))throw Error('字幕缩放范围为 0.6 到 1.3')
  const font='800 '+h+'px '+(options.font??'"Avenir Next", "Hiragino Sans GB", "PingFang SC", sans-serif')
  ctx.font=font
  const items=cue.tokens.map(t=>({...t,w:ctx.measureText(t.text).width}))
  const total=items.reduce((s,t)=>s+t.w,0)
  let rows=[items]
  if(total>max){
    let best=Infinity,cut=1,w=0
    for(let i=1;i<items.length;i++){
      w+=items[i-1].w
      if(!items[i].beat)continue
      const score=Math.max(w,total-w)+(breakAt.test(items[i-1].text)?0:h*.6)
      if(score<best){best=score;cut=i}
    }
    rows=[items.slice(0,cut),items.slice(cut)]
  }
  const glyphs=[]
  for(const [i,row] of rows.entries()){
    const span=row.reduce((s,t)=>s+t.w,0)
    const scale=Math.min(1,max/span)
    if(scale<.7)throw Error('字幕过长，请分句或减小字号。'+cue.text)
    let x=center-span*scale/2
    for(const token of row){
      glyphs.push({...token,x,y:baseline-(rows.length-1-i)*h*1.38,scale})
      x+=token.w*scale
    }
  }
  const tone={害羞:'#D97BA9',得意:'#B58539',疑惑:'#805ACB',认真:'#534994'}[cue.emotion]
  return {glyphs,font,soft,impact,stroke:options.colors?.[style]??tone??stroke}
}

export function* subtitleFrames(plan,cues,box){
  const {width,height,k}=box
  const canvas=createCanvas(width,height),ctx=canvas.getContext('2d')
  ctx.lineJoin='round';ctx.lineCap='round';ctx.textBaseline='middle';ctx.textAlign='left'
  const blank=Buffer.alloc(width*height*4)
  const layouts=cues.map(c=>typeset(ctx,c,plan,box))
  let i=0
  for(let f=0;f<plan.frames;f++){
    while(i<cues.length&&f>=cues[i].end)i++
    const cue=cues[i]
    if(!cue||f<cue.start){yield blank;continue}
    const {glyphs,font,soft,impact,stroke}=layouts[i]
    const fade=ease((f-cue.start)/(soft?13:6))
    ctx.clearRect(0,0,width,height)
    ctx.font=font
    ctx.globalAlpha=.6+.4*fade-.33*ease((f-cue.end+5)/5)
    const shake=cue.emotion==='炸毛'?Math.sin(1.7*f)*k*5*(1-ease((f-cue.start)/25)):0
    const positions=glyphs.map(g=>{
      const beat=g.beat,on=beat&&f>=beat[0]&&(impact||f<beat[1])
      const bounce=on&&!soft&&cue.emotion!=='认真'?Math.sin(Math.PI*Math.min(1,(f-beat[0])/Math.max(1,Math.min(10,beat[1]-beat[0])))):0
      return {...g,on,x:g.x+shake,y:g.y+((soft?4:10)*(1-fade)-(impact?11:4)*bounce)*k}
    })
    for(const shadow of [true,false]){
      ctx.lineWidth=(shadow?(soft?12:17):(soft?5:9))*k
      ctx.strokeStyle=shadow?'#130c31c9':stroke
      for(const {text,x,y,on,scale} of positions){
        ctx.save();ctx.translate(x,y);ctx.scale(scale,scale)
        ctx.strokeText(text,0,(shadow?4:1)*k)
        if(!shadow){
          ctx.fillStyle=soft?'#FFF6DF':on?(plan.config.subtitles?.highlight??'#ffdf81'):'#fff'
          ctx.fillText(text,0,0)
        }
        ctx.restore()
      }
    }
    if(['兴奋','得意','疑惑'].includes(cue.emotion)){
      const last=positions.at(-1)
      const x=last.x+last.w*last.scale+24*k,y=last.y-22*k
      ctx.save();ctx.translate(x,y);ctx.scale(k,k)
      ctx.fillStyle='#FFDE80'
      if(cue.emotion==='疑惑'){
        ctx.font='800 44px "Avenir Next", sans-serif';ctx.rotate(.23)
        ctx.fillText('?',-8,-9+5*Math.sin(f*.21))
      }else{
        const r=15+5*Math.sin(f*.28)
        ctx.beginPath();ctx.moveTo(0,-r)
        for(const [a,b] of [[r*.72,0],[0,r],[-r*.72,0],[0,-r]])ctx.quadraticCurveTo(0,0,a,b)
        ctx.fill()
      }
      ctx.restore()
    }
    yield ctx.getImageData(0,0,width,height).data
  }
}
