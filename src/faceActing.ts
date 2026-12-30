import type {Recording} from './articulation'
import type {EmotionFrame} from './emotion'

// All cues use the recording clock, including silent intervals. No phase
// accumulators: a seek or a playback-rate change lands on the same pose.
export type Acting={
  smileEye:number,lower:number,wet:number,pupil:number,wide:number,blink:number,
  cat:number,frown:number,pout:number,press:number,bite:number,smirk:number,fang:number,
  blush:number,brow:number
}
const unit=(v:number)=>Math.min(1,Math.max(0,v))
function ease(x:number){const t=unit(x);return t*t*(3-2*t)}
export function directFace(e:EmotionFrame,clip:Recording,id:string,ms:number,gain:number){
  const s=clip.syllables,first=s[0],last=s[s.length-1]
  const ramp=(start:number,end:number)=>ease((ms-start)/Math.max(1,end-start))
  const bump=(center:number,lead:number,hold:number,tail:number)=>
    ramp(center-lead,center)*(1-ramp(center+hold,center+hold+tail))
  const at=(i:number)=>s[Math.min(i,s.length-1)].startMs
  const finish=ramp(last.startMs-60,last.endMs-15)
  const attack=bump(first.startMs+70,140,20,250)
  let gap=0,glance=0,returning=0,blink=0
  for(let i=1;i<s.length;i++){
    const a=s[i-1].endMs,b=at(i),len=b-a
    if(len<110)continue
    const scale=unit((len-80)/190)
    const hold=ramp(a-20,a+Math.min(115,len*.41))*(1-ramp(b-Math.min(140,len*.42),b+20))
    gap+=scale*hold
    glance+=scale*hold*(i%2?1:-1)
    returning+=scale*bump(b-40,145,0,170)
    if(len>360&&i<=2)blink=Math.max(blink,bump(a+len*.52,74,30,132))
  }
  const w=e.w,joy=w.开心,soft=w.害羞,sad=w.委屈,anger=w.生气
  const curious=w.好奇,hope=w.期待,proud=w.得意
  const end=bump(last.endMs-70,190,95,160)
  const a:Acting={
    smileEye:unit(joy*(.18+.48*finish+.33*gap)+.07*hope+.09*proud),
    lower:.59*joy+.52*hope+.80*sad+.41*proud+.31*soft,
    wet:unit(.93*sad+.52*hope+.57*soft+.29*joy),
    pupil:.16*hope+.12*soft+.09*sad-.10*attack*w.惊吓+.06*returning,
    wide:.27*attack+.29*returning+.16*curious,
    blink:blink*(1-.84*anger),
    cat:unit((.45+.55*finish+.34*gap)*(joy+hope)+.45*proud),
    frown:unit(anger+.92*sad),pout:unit(.76*anger+.56*sad+.27*soft*gap),
    press:unit(soft*(.44+.53*gap)+.62*w.无聊),bite:soft*gap*.52,
    smirk:proud*(.66+.30*finish),fang:unit(.78*proud+.52*joy+.37*anger),
    blush:unit(.36*joy+.37*hope+.53*sad+.31*proud),brow:.27*attack+.25*returning-.22*gap
  }
  // Preserve the phonetic timing; cues move the corners and eyelids.
  // Separate anticipatory gaze, a delayed cheek response and the recovery.
  e.gazeX+=gain*(.24*glance+.29*soft*(1-finish)-.19*proud)
  e.gazeY+=gain*(.21*soft-.22*hope-.17*returning-.28*sad*end)
  e.tilt+=gain*(.046*glance+.047*finish*(hope+soft)-.032*attack)
  if(id==='01'){
    const hello=bump(at(0)+104,145,32,208),name=bump(at(3)+110,195,15,240)
    const grin=bump(at(5)+155,224,122,183)
    a.smileEye=.045+.20*hello+.95*grin
    a.blink=blink
    a.wide=.49*hello+.25*returning
    a.cat=unit(.35+.64*gap+.53*name+.64*finish)
    a.fang=unit(.91*hello+.98*name)
    a.lower=.32+.25*hello+.45*grin
    a.pupil=.14*hello+.11*returning
    a.blush=.21+.47*grin
    a.brow=.47*hello+.18*returning
    e.tilt+=gain*(.081*gap-.065*name)
    e.ear+=gain*(.56*hello+.62*grin)
    e.gazeX*=1-.92*gain
  }else if(id==='17'||clip.style==='吃醋嘴软'){
    const turn=ramp(at(6)-180,at(6)+180)
    const check=bump(at(6)-160,225,50,235),huff=bump(at(0)+107,120,70,226)
    const exhale=bump(last.startMs+85,240,113,188)
    a.frown=(1-turn)*.88
    a.pout=(1-turn)*(.54+.46*gap)
    a.press=check*.74
    a.smirk=.49*turn*(1-exhale)
    a.smileEye=turn*(.05+.93*exhale)
    a.blink=.93*huff
    a.cat=turn*(.44+.52*exhale)
    a.fang=.37*turn
    a.lower=.20+.65*turn
    a.wet=.2+.58*turn
    a.pupil=.13*turn
    a.blush=.15+.65*turn
    e.gazeX=gain*(-.73*(1-turn)+.68*check)+e.gazeX*(1-gain)
    e.gazeY+=gain*(.23*(1-turn)-.38*check)
    e.tilt+=gain*(-.062*(1-turn)+.055*turn)
  }else if(id==='20'||clip.style==='撒娇'){
    const plead=bump(s[Math.min(2,s.length-1)].endMs+61,295,107,297)
    const look=ramp(at(8)-72,at(9)-110),ask=bump(at(9)+65,258,102,226)
    a.pout=.14+.8*plead+.54*ask
    a.frown=.39*(1-look)+.37*plead
    a.bite=.62*bump(at(3)-105,157,28,107)
    a.press=.62*look*(1-finish)
    a.cat=.8*finish
    a.wet=.54+.43*look
    a.pupil=.12+.16*ask+.074*finish
    a.lower=.36+.28*plead+.15*finish
    a.wide=.42*ask+.27*finish
    a.smileEye=.31*finish
    a.blink=bump(at(3)-109,67,18,134)
    a.brow=.26*ask-.31*plead
    e.gazeX=gain*(.53*plead-.19*ask)+e.gazeX*(1-gain)
    e.gazeY=gain*(.24*plead-.46*look)+e.gazeY*(1-gain)
    e.tilt+=gain*(-.091*plead+.129*look)
    e.pitch+=gain*(.051*plead+.056*ask)
  }else if(id==='22'||clip.style==='惊喜'){
    const fish=bump(at(2)+85,252,130,246),mine=bump(at(9)+40,260,60,258)
    a.smileEye=fish
    a.wide=.81*attack+.45*mine
    a.cat=.29+.66*fish+.62*finish
    a.fang=.97*fish+.71*attack
    a.wet=.71
    a.pupil=.18*attack+.20*mine
    a.lower=.29+.32*fish
    a.blush=.16+.65*fish
    e.gazeX+=gain*(-.42*gap+.12*mine)
    e.ear+=gain*(.55*attack+.42*mine)
  }else if(id==='23'||id==='24'){
    a.smileEye=.16+.84*bump(at(1)+8,120,47,140)
    a.cat=.92;a.fang=.95
  }else if(w.困倦){
    a.blink=Math.max(a.blink,.85*gap)
    a.press=gap*.53
  }
  // Keep the existing facial mix responsible for the overall attack and
  // release; these independent channels must also reach zero at both ends.
  for(const key of Object.keys(a) as (keyof Acting)[])a[key]*=gain
  e.acting=a
}
