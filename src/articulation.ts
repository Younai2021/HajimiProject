import {measurePitch} from './voicePerformance'
// The authored lip contours are shared by the face, enamel and tongue. Stay
// inside their convex hull. 招呼 and 惊讶 are *correctives* in blender/mouth.py,
// stored relative to .76 of the smile and .64 of the rounded shape.
export type Syllable={char:string,startMs:number,endMs:number}
export type Recording={style:string,file:string,durationMs:number,syllables:Syllable[],url?:string}
export type SpeechPose={
  tongue?:number,enamel?:number,
  smile:number,round:number,greeting:number,surprise:number,shy:number,weight:number
}
const clamp=(x:number)=>Math.max(0,Math.min(1,x))
const ease=(x:number)=>{const t=clamp(x);return t*t*(3-2*t)}
const mix=(a:number,b:number,t:number)=>a+(b-a)*t

// Full smile, forward "o", open greeting, small circle, closed pursed lips.
// The unassigned weight holds the neutral mouth seam.
const shapes={
  rest:[0,0,0,0,0],
  seal:[0,0,0,0,.49],
  a:   [.22,.19,.57,.02,0],
  e:   [.09,.13,.41,.04,.12],
  i:   [.285,0,.025,0,0],
  o:   [0,.70,.13,.16,0],
  u:   [0,.035,0,.715,.25],
  yu:  [0,.04,0,.47,.49],
  hiss:[.105,.02,.035,0,.29],
  n:   [.09,.02,.105,.02,.27],
} as const
type Shape=keyof typeof shapes
type Gesture=[number,Shape]
// Fractions of the *recorded* syllable, not uniform character durations.
// Lead a bilabial stop slightly, articulate the vowel, then anticipate the
// next consonant. A held final and a diphthong follow different paths.
const sounds:Record<string,Gesture[]>={
  嗨:[[.02,'e'],[.31,'a'],[.55,'a'],[.88,'i']],
  我:[[.02,'u'],[.52,'o'],[.79,'o']],
  是:[[.08,'hiss'],[.39,'hiss'],[.74,'n']],
  哈:[[.06,'e'],[.42,'a'],[.78,'a']],
  基:[[.06,'hiss'],[.47,'i'],[.75,'i']],
  米:[[0,'seal'],[.20,'seal'],[.43,'i'],[.80,'i']],
  咦:[[.09,'i'],[.58,'i'],[.84,'i']],
  你:[[.06,'n'],[.60,'i'],[.79,'i']],
  在:[[.04,'hiss'],[.52,'a'],[.83,'i']],
  叫:[[.03,'hiss'],[.27,'i'],[.55,'a'],[.88,'o']],
  吗:[[0,'seal'],[.23,'seal'],[.58,'a'],[.79,'e']],
  哇:[[.02,'u'],[.25,'o'],[.53,'a'],[.81,'a']],
  这:[[.04,'hiss'],[.37,'hiss'],[.72,'e']],
  么:[[0,'seal'],[.25,'seal'],[.68,'e']],
  多:[[.02,'n'],[.35,'u'],[.70,'o']],
  小:[[.03,'hiss'],[.34,'i'],[.64,'a'],[.89,'o']],
  鱼:[[.09,'yu'],[.68,'yu']],
  干:[[.03,'n'],[.39,'a'],[.65,'a'],[.89,'n']],
  啊:[[.12,'a'],[.54,'a'],[.78,'a']],
  呜:[[.12,'u'],[.68,'u'],[.83,'yu']],
  真:[[.04,'hiss'],[.24,'hiss'],[.56,'e'],[.88,'n']],
  好:[[.08,'e'],[.39,'a'],[.63,'a'],[.90,'o']],
  吃:[[.07,'hiss'],[.39,'hiss'],[.72,'n'],[.85,'hiss']],
  不:[[0,'seal'],[.35,'u'],[.64,'u']],
  没:[[0,'seal'],[.23,'seal'],[.55,'e'],[.83,'i']],
  偷:[[.05,'hiss'],[.45,'o'],[.84,'u']],
  欸:[[.06,'e'],[.53,'e'],[.86,'i']],
  嘴:[[.08,'hiss'],[.50,'u'],[.81,'i']],
  边:[[0,'seal'],[.22,'seal'],[.44,'i'],[.69,'e'],[.87,'n']],
  有:[[.07,'i'],[.50,'o'],[.86,'u']],
  喵:[[0,'seal'],[.13,'seal'],[.25,'i'],[.47,'a'],[.69,'a'],[.91,'o']],
  困:[[.08,'n'],[.38,'u'],[.67,'o'],[.88,'n']],
  呀:[[.05,'i'],[.44,'a'],[.72,'a'],[.87,'e']],
  晚:[[.01,'u'],[.45,'a'],[.79,'n']],
  安:[[.16,'a'],[.51,'a'],[.84,'n']],
  明:[[0,'seal'],[.23,'seal'],[.53,'i'],[.81,'n']],
  天:[[.04,'hiss'],[.35,'i'],[.65,'e'],[.86,'n']],
  见:[[.04,'hiss'],[.27,'i'],[.55,'e'],[.87,'n']]
}

// A soft 10 ms envelope lends dynamics to sustained vowels. Sibilants,
// breaths and digital silence alone can never open the mouth.
export function speechLevels(wav:ArrayBuffer){
  const view=new DataView(wav)
  if(view.byteLength<46||view.getUint32(0)!==0x52494646||view.getUint32(8)!==0x57415645||
     view.getUint16(20,true)!==1||view.getUint16(22,true)!==1||view.getUint16(34,true)!==16||
     view.getUint32(36)!==0x64617461)throw Error('Expected a mono PCM16 WAV')
  const width=Math.round(view.getUint32(24,true)/100)
  if(!width)throw Error('Invalid sample rate')
  const samples=new Int16Array(wav,44),n=Math.ceil(samples.length/width)
  const energy=new Float32Array(n)
  let peak=0
  for(let j=0;j<n;j++){
    let sum=0
    for(let i=j*width;i<Math.min(samples.length,(j+1)*width);i++)sum+=samples[i]*samples[i]
    peak=Math.max(peak,energy[j]=Math.sqrt(sum/width))
  }
  const levels=energy.map((_,i)=>{
    let total=0
    for(let j=-4;j<=4;j++)total+=(5-Math.abs(j))*(energy[i+j]??0)
    return clamp(Math.pow(total*1.7/(25*(peak||1)),.54))
  })
  measurePitch(samples,width*100,levels)
  return levels
}

type Cue={ms:number,shape:Shape}
export function speechTrack(clip:Recording){
  const cues:Cue[]=[]
  const {syllables,durationMs}=clip
  function add(ms:number,shape:Shape){
    if(ms<(cues.at(-1)?.ms??0))throw Error('Out of order speech cues in '+clip.file)
    cues.push({ms,shape})
  }
  for(const [i,s] of syllables.entries()){
    const {char,startMs:start,endMs:end}=s
    const len=end-start,before=syllables[i-1],after=syllables[i+1]
    const pattern=sounds[char]
    if(!pattern||!(len>0)||end>durationMs)throw Error('Invalid speech cue '+char+' in '+clip.file)
    if(!before||start-before.endMs>=80)add(Math.max(0,start-65,before?.endMs??0),'rest')
    if(pattern[0][1]==='seal'){
      // /b/ is released at the audible burst. /m/ instead sustains the seal.
      const lead=char==='不'?24:13
      add(Math.max(0,start-lead,(cues.at(-1)?.ms??0)+.01),'seal')
    }
    for(const [t,shape] of pattern)add(start+t*len,shape)
    if(!after||after.startMs-end>=80)add(Math.min(durationMs,end+8),'rest')
  }
  if(cues.length<2)throw Error('Missing speech cues in '+clip.file)
  const first=syllables[0].startMs,last=syllables[syllables.length-1].endMs
  // Sampling is an absolute function of the audio clock. Scrubbing backwards,
  // changing rate or skipping a render frame cannot accumulate a time offset.
  return (ms:number,levels?:Float32Array):SpeechPose=>{
    let lo=0,hi=cues.length-1
    while(hi-lo>1){
      const mid=(lo+hi)>>1
      if(ms<cues[mid].ms)hi=mid
      else lo=mid
    }
    const a=cues[lo],b=cues[hi],t=ease((ms-a.ms)/(b.ms-a.ms))
    const x=ms/10,j=Math.floor(x)
    const power=levels?mix(levels[j]??0,levels[j+1]??0,x-j):.75
    const drive=.76+.24*power
    const value=(i:number)=>mix(shapes[a.shape][i],shapes[b.shape][i],t)
    const greeting=value(2)*drive,surprise=value(3)*drive
    return {
      smile:value(0)*drive+.76*greeting,round:value(1)*drive+.64*surprise,
      // Keep the corners gathered as the voice softens on a rounded vowel.
      greeting,surprise,shy:value(4)+(1-drive)*(value(3)+value(1)),
      weight:ease(ms/first)*ease((durationMs-ms)/(durationMs-last))
    }
  }
}

// Small reactions are keyed to the recorded syllables too. Only the neutral,
// live idle pose uses these accents. Manual expressions and actions take priority.
export function speechAccent(id:string,clip:Recording,ms:number){
  const {syllables:s,durationMs}=clip
  const strength=clip.style==='软糯'?.74:1
  const span=(i:number,j:number,lead=120,tail=145)=>{
    const a=s[i].startMs,b=s[j].endMs
    return ease((ms-a+lead*.5)/lead)*ease((b-ms+tail*.5)/tail)
  }
  const amount=ease(ms/170)*ease((durationMs-ms)/190)
  let tilt=0,turn=0,nod=0,wide=0,joy=0,blink=0
  switch(id){
    default:
      if(!s.length)break
      tilt=(clip.style==='疑惑'?-.095:.037)*span(0,s.length-1)
      nod=.036*span(0,0)
      if(clip.style==='轻笑'||clip.style==='开心')joy=.85*span(0,1)
      if(clip.style==='叹气')blink=.95*span(0,0,300,500)
      break
    case '01':
      wide=.36*span(0,0)
      tilt=-.051*span(3,5,295,245)
      nod=.037*span(3,3,180,195)
      break
    case '02':
      wide=.51*span(0,0)
      tilt=.091*span(1,5,470,250)
      break
    case '03':
      wide=.87*span(0,1,150,350)
      nod=-.053*span(0,0)
      tilt=-.054*span(4,6,275,215)
      break
    case '04':
      nod=.048*span(1,1,215,190)
      joy=span(2,4,180,210)
      tilt=.052*span(2,4,330,270)
      break
    case '05':
      turn=.052*Math.sin(2*Math.PI*(ms-s[0].startMs)/(s[2].endMs-s[0].startMs))*span(0,2)
      wide=.47*span(0,2)
      tilt=-.05*span(4,6,260,250)
      break
    case '06':
      wide=.57*span(0,0)
      tilt=-.087*span(2,7,410,300)
      nod=-.038*span(5,7)
      break
    case '07':
      blink=span(1,3,360,380)
      tilt=.086*span(0,4,540,360)
      nod=.057*span(1,3,460,450)
      break
    case '08':
      blink=span(0,1,220,220)
      nod=.058*span(0,1,250,270)
      tilt=-.061*span(2,4,240,270)
      break
    case '09':case '17':{
      // Look away on 哼, then soften only after the pause.
      const last=id==='09'?7:5
      turn=-.096*span(0,last,280,460)
      blink=.87*span(0,0,190,280)
      joy=.9*span(last+1,s.length-1,360,300)
      tilt=.062*joy
      break
    }
    case '10':case '19':
      wide=.72*span(0,0)
      turn=.061*Math.sin(ms*.014)*span(1,3)
      nod=-.046*span(1,2)
      break
    case '11':case '18':{
      const pause=id==='11'?8:2
      tilt=.082*span(pause-1,pause,300,280)
      blink=span(pause,pause,170,200)
      nod=.063*span(pause+1,pause+2,140,240)
      joy=.74*span(pause+1,s.length-1)
      break
    }
    case '12':case '13':case '20':
      tilt=-.087*span(1,s.length-1,470,370)
      joy=.65*span(s.length-3,s.length-1)
      break
    case '14':case '15':case '16':
      wide=.58*span(0,2,240,330)
      tilt=.065*span(2,s.length-1,340,370)
      break
    case '21':
      blink=Math.max(.85*span(0,1,250,480),span(5,9,430,420))
      nod=.086*span(5,9,660,390)
      tilt=-.069*span(1,9,530,380)
      break
    case '22':
      wide=.91*span(0,0,150,410)
      nod=-.055*span(0,0)
      joy=.95*span(1,3,260,240)
      tilt=.086*span(4,10,340,330)
      break
  }
  return {tilt:tilt*amount*strength,turn:turn*amount*strength,nod:nod*amount*strength,
    wide:wide*amount*strength,joy:joy*amount,blink:blink*amount}
}
export type SpeechAccent=ReturnType<typeof speechAccent>
