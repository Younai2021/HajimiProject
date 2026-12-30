export type IdlePose=Readonly<{shift:number,tilt:number,arm:number,wrist:number}>
type Voice={readonly busy:boolean,start:()=>void,stop:()=>void}
type Gesture='shift'|'tilt'|'arm'
const gestures:Gesture[]=['shift','tilt','arm']
const durations={shift:3.2,tilt:2.1,arm:1.48}
const maxDuration=Math.max(...Object.values(durations))*1.16
const rest:IdlePose={shift:0,tilt:0,arm:0,wrist:0}
const ease=(v:number)=>{
  const t=Math.max(0,Math.min(1,v))
  return t*t*(3-2*t)
}

// Signed amounts are in character space. The wrist follows the elbow and
// settles last. Vary both the length of the hold and the return to rest.
function sample(kind:Gesture,t:number,gain:number):IdlePose{
  const pulse=(start:number,peak:number,leave:number,end:number)=>
    gain*ease((t-start)/(peak-start))*ease((end-t)/(end-leave))
  if(kind==='shift')return {...rest,shift:pulse(0,.35,.54,1)}
  if(kind==='tilt')return {...rest,tilt:pulse(0,.29,.48,1)}
  return {...rest,arm:pulse(0,.37,.47,.92),wrist:pulse(.14,.46,.52,1)}
}

// The viewer owns the clock. There are no background timeouts to fire
// while paused, looking at the references or waiting on a manual action.
export function naturalIdle(voice:Voice,random=Math.random){
  let enabled=false,interval=0,scheduled=0,moveIn=0,sayIn:number|undefined
  let last:Gesture|undefined,gesture:Gesture|undefined
  let elapsed=0,duration=0,gain=0,pose=rest
  let release=0,from=rest
  const gap=()=>4+random()*6
  const silence=()=>interval*(1+random())

  function interrupt(){
    if(voice.busy)voice.stop()
    moveIn=0; sayIn=undefined
    if(gesture){
      from=pose
      release=.18
      gesture=undefined
    }
  }
  function configure(on:boolean,seconds:number){
    enabled=on
    interval=on?seconds:0
    if(!on)interrupt()
    if(!interval)voice.stop()
    sayIn=undefined
  }
  // An autonomous gesture can use the final few seconds of a speech window.
  // Once claimed, the standalone line waits for the next full interval.
  function claimVoice(){
    if(!interval||sayIn===undefined||sayIn>5||voice.busy)return false
    if(sayIn>0&&sayIn>scheduled-interval)return false
    sayIn=scheduled=silence()
    return true
  }
  function tick(dt:number,available:boolean,reduced=false,clock=dt,reserved=false){
    if(!dt)return pose
    if(!enabled||!available)interrupt()
    if(reduced){gesture=undefined;release=0;pose=rest}
    if(release){
      release=Math.max(0,release-dt)
      const w=ease(release/.18)
      pose=release?{shift:from.shift*w,tilt:from.tilt*w,arm:from.arm*w,wrist:from.wrist*w}:rest
      return pose
    }
    if(!enabled||!available||voice.busy)return pose
    if(interval){
      sayIn??=scheduled=silence()
      sayIn-=clock
      // Leave room for the syllable-timed head movements and eyelids.
      if(sayIn<=0&&!gesture&&!reserved){
        sayIn=scheduled=silence()
        moveIn=gap()
        voice.start()
        return pose
      }
    }
    if(reduced||reserved)return pose
    if(!gesture){
      if(!moveIn)moveIn=gap()
      moveIn-=clock
      if(moveIn>0||(sayIn!==undefined&&sayIn<maxDuration))return pose
      const choices=gestures.filter(k=>k!==last)
      gesture=last=choices[Math.floor(random()*choices.length)]
      duration=durations[gesture]*(.84+.32*random())
      gain=(random()<.5?-1:1)*(.66+.34*random())
      elapsed=0
    }
    elapsed+=dt
    if(elapsed>=duration){
      gesture=undefined
      moveIn=gap()
      pose=rest
    }else pose=sample(gesture,elapsed/duration,gain)
    return pose
  }
  return {configure,interrupt,tick,claimVoice,
    reset(){configure(false,0);release=0;pose=rest},
    get moving(){return !!(gesture||release)},get enabled(){return enabled},get interval(){return interval}}
}
