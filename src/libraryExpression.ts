import {reactions,type EmotionFrame,type Reaction} from './emotion'

type Playback={id:string,time:number}
const ease=(v:number)=>{
  const t=Math.max(0,Math.min(1,v))
  return t*t*(3-2*t)
}
const channels=['amount','blink','other','brow','gazeX','gazeY','glint','startle','ear','spring','spike','wag','lift'] as const
function neutral(){
  return {w:Object.fromEntries(reactions.map(k=>[k,0])) as EmotionFrame['w'],
    amount:0,blink:0,other:0,brow:0,gazeX:0,gazeY:0,glint:0,startle:0,ear:0,spring:0,spike:0,wag:0,lift:0}
}
const rest=neutral()
type Pose=ReturnType<typeof neutral>
const {sin,max}=Math

// Seconds on the baked PC tracks, including their lead-in and recovery.
// Keep the original head, shoulders and hand contacts under skeletal control.
function sample(id:string,t:number):Pose{
  const p=neutral()
  const hold=(a:number,b:number,c:number,d:number)=>ease((t-a)/(b-a))*ease((d-t)/(d-c))
  const beat=(peak:number,inTime:number,outTime:number)=>hold(peak-inTime,peak,peak,peak+outTime)
  const close=(weight:number)=>{p.blink=p.other=weight}
  function face(key:Reaction,amount:number,second?:Reaction,mix=0){
    p.amount=amount
    p.w[key]=amount*(1-mix)
    if(second)p.w[second]=amount*mix
  }
  switch(id){
    case 'Wave':{
      const g=hold(.06,.64,3.92,4.79)
      face('期待',.91*g,'开心',.21+.36*beat(2.86,.44,.61))
      p.blink=hold(1.13,1.29,1.41,1.65)
      p.ear=-.21*beat(1.49,.13,.24)
      p.glint=.64*g
      p.wag=.39*g*sin((t-.31)*5.8)
      p.lift=.28*g
      break
    }
    case 'Wave_Both_Hands':{
      const g=hold(.03,.54,3.85,4.83),up=beat(3.43,.4,.64)
      face('期待',g,'开心',.31+.69*max(up,hold(.62,.88,1.37,1.83)))
      p.glint=.91*g
      p.spring=.61*beat(.69,.31,.53)+.85*up
      p.lift=.44*g
      p.wag=.54*g*sin(6.6*t)
      break
    }
    case 'Bow':{
      const g=hold(.12,.88,4.06,4.8),down=hold(.69,1.48,3.32,4.04)
      face('期待',.63*g,'害羞',.84*down)
      close(hold(.84,1.14,3.54,3.92))
      p.gazeY=.36*down
      p.lift=-.14*down
      break
    }
    case 'Salute':{
      const g=hold(.05,.49,2.71,3.5)
      face('得意',.92*g,'期待',.22)
      p.brow=-.72*g
      p.other=hold(1.21,1.33,1.48,1.7)
      p.ear=.13*beat(2.87,.12,.28)
      p.lift=.37*g
      break
    }
    case 'Nod_Yes':{
      const g=hold(.01,.35,4.37,4.93)
      const nod=max(beat(.58,.28,.33),beat(1.46,.3,.31),beat(2.54,.44,.36),
        beat(3.33,.32,.32),beat(4.25,.42,.38))
      face('期待',.8*g,'开心',.13+.43*nod)
      close(.9*beat(.58,.13,.23))
      p.spring=.32*nod
      p.glint=.52*g
      break
    }
    case 'Shake_No':{
      const g=hold(0,.31,3.86,4.66)
      face('生气',.86*g,'无聊',.22)
      close(hold(.38,.52,.84,1.08))
      p.brow=.64*g
      p.ear=.19*beat(2.51,.14,.23)-.15*beat(3.57,.13,.31)
      p.wag=.28*g*sin(5.4*t)
      break
    }
    case 'Laugh':{
      const g=hold(0,.42,4.05,4.88)
      // Keep the smiling lids curved as the jaw opens on each laugh.
      const breath=.5+.5*sin(14*t-.7)
      face('开心',g*(.69+.31*breath))
      close(hold(.32,.58,2.4,2.84)+.88*hold(2.95,3.18,3.8,4.28))
      p.spring=g*(.18+.49*breath)
      p.wag=.34*g*sin(5.1*t)
      p.lift=.31*g
      break
    }
    case 'Clap':{
      // Measured minima of the distance between the two palms.
      const clap=(at:number)=>beat(at+.045,.13,.32)
      const hit=max(clap(.71),clap(2.42),clap(3.08),clap(3.83))
      const g=hold(.08,.62,4.08,4.83)
      face('期待',.98*g,'开心',.19+.57*hit)
      p.glint=g*(.57+.42*hit)
      p.spring=.59*hit
      p.lift=.31*g+.18*hit
      p.wag=.34*g*sin(t*4.4)
      break
    }
    case 'Surprised':{
      const g=hold(.21,.65,2.39,4.04),recover=hold(1.37,2.24,3.94,4.6)
      face('惊吓',g,'好奇',.73*recover)
      close(beat(.32,.084,.12))
      p.startle=beat(.71,.31,.69)
      p.spike=hold(.31,.56,1.38,2.31)
      p.lift=.58*hold(.34,.7,1.51,2.67)
      p.brow=.73*recover
      break
    }
    case 'Facepalm':{
      const g=hold(.09,.72,3.45,4.57)
      face('无聊',g,'生气',.21)
      close(hold(.53,.77,2.24,2.82))
      p.gazeY=.43*g
      p.brow=-.86*g
      p.ear=.24*hold(.69,1.23,2.22,3.07)
      p.lift=-.19*g
      break
    }
    case 'Shrug':{
      const g=hold(.13,.91,3.96,4.77),shrug=max(beat(2.08,.44,.47),beat(3.08,.5,.64))
      face('好奇',.95*g,'无聊',.24+.5*shrug)
      p.brow=g*(.49+.48*shrug)
      p.gazeX=g*(.41-.88*hold(2.27,2.58,3.5,4.03))
      p.ear=-.23*shrug
      break
    }
    case 'Thinking':{
      const g=hold(.1,.68,3.94,4.76)
      face('好奇',.96*g,'得意',.41*hold(3.46,3.91,4.29,4.67))
      p.gazeY=-.57*g
      p.gazeX=g*(-.61+1.08*hold(2.14,2.44,3.63,4.1))
      p.brow=.85*g
      p.ear=.23*beat(1.67,.26,.33)
      p.spring=.35*beat(3.71,.18,.42)
      break
    }
    case 'Happy':{
      const g=hold(.08,.8,9.24,9.94)
      const cheer=max(beat(1.31,.55,.8),beat(3.22,.67,.7),beat(5.42,.53,.75),beat(8.34,.74,.72))
      face('期待',g,'开心',.38+.62*cheer)
      p.glint=.88*g
      p.lift=g*(.36+.17*cheer)
      p.wag=g*(.37+.18*cheer)*sin(5.42*t)
      p.spring=g*(.14+.69*cheer)
      break
    }
    case 'Bashful':{
      const g=hold(.02,.82,9.74,10.92)
      const peek=max(beat(6.43,.64,.8),beat(9.84,.91,.76))
      face('害羞',.96*g,'开心',.46*peek)
      close(max(hold(.92,1.08,1.46,1.86),hold(3.39,3.78,4.01,4.49),beat(7.62,.16,.32)))
      p.gazeX=g*(.58-1.02*hold(2.1,2.54,4.65,5.38))*(1-peek)
      p.gazeY=g*(.49-.89*peek)
      p.ear=-.21*beat(5.24,.22,.48)
      p.wag=.18*g*sin(t*2.9)
      p.lift=-.1*g
      break
    }
    default:return rest
  }
  return p
}

// Crossfade the displayed expression on interruption. A seek, including
// one on a paused frame, samples the destination without carrying history.
export function libraryExpression(){
  let previous:string|undefined,last=rest,from:Pose|undefined,elapsed=0
  return (e:EmotionFrame,clip:Playback|undefined,dt:number,seek=false)=>{
    if(clip?.id!==previous){
      // A switch back from manual control may enter mid-gesture. New
      // clips already have an authored lead-in starting from zero.
      const resume=previous===undefined&&elapsed>0&&clip&&clip.time>0
      from=last!==rest||resume?last:undefined
      previous=clip?.id
      elapsed=0
    }
    elapsed+=dt
    if(seek||elapsed>=.28)from=undefined
    const p=clip?sample(clip.id,clip.time):rest
    let pose=p
    if(from){
      const a=ease(elapsed/.28)
      pose=neutral()
      for(const key of reactions)pose.w[key]=from.w[key]*(1-a)+p.w[key]*a
      for(const key of channels)pose[key]=from[key]*(1-a)+p[key]*a
    }
    last=pose.amount>0?pose:rest
    if(!pose.amount)return
    Object.assign(e.w,pose.w)
    for(const key of channels){
      if(key==='blink'||key==='other')e[key]=max(e[key],pose[key])
      else e[key]=pose[key]
    }
  }
}
