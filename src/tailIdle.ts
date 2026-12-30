import * as T from 'three'

const {sin,cos,PI,exp}=Math
const {smoothstep,smootherstep,lerp}=T.MathUtils
const links=24,hz=120,reference=6.8
function pulse(offset:number,width:number){
  const u=offset/width
  return Math.abs(u)<1 ? cos(.5*PI*u)**3 : 0
}

// A damped chain transmits a muscle command from the hip towards the tip.
// Angular velocity is local to each link. Distal links are more compliant.
// Interpolate two fixed-rate steps for displays with arbitrary refresh rates.
function line(rate:number,damping:number){
  const angle=new Float64Array(links+1),speed=angle.slice(),last=angle.slice()
  function reset(){angle.fill(0);speed.fill(0);last.fill(0)}
  function push(source:number){
    last.set(angle)
    angle[0]=source
    for(let i=1;i<=links;i++){
      const w=rate*(1-.28*i/links)
      speed[i]+=w*(w*(last[i-1]-last[i])-2*damping*speed[i])/hz
      angle[i]+=speed[i]/hz
    }
  }
  function read(i:number,u:number,f:number){
    return lerp(lerp(last[i],last[i+1],u),lerp(angle[i],angle[i+1],u),f)
  }
  return {reset,push,read}
}

export function idleTail(){
  const yaw=line(17.5,.68),curl=line(38,.65),lift=line(21,.68)
  const r=new T.Euler(),wave=new T.Vector3()
  let round=0,clock=0,tick=0,f=0,period=reference
  let energy=1,delay=0,bias=1,flourish=1,extent=1
  function clear(){
    yaw.reset();curl.reset();lift.reset()
    tick=0;f=0
  }
  function reset(afterGesture=false){
    clear()
    period=reference;round=delay=0;energy=bias=flourish=extent=1
    clock=afterGesture?-.21:0
  }
  function advance(dt:number){
    if(dt<=0)return
    clock+=dt
    if(clock<=0)return
    if(clock+1e-9>=period){
      clock=Math.max(0,clock-period)
      if(clock<1e-9)clock=0
      clear()
      // Choose the next drive at the boundary. No random inputs per frame.
      round++
      period=6.53+.72*sin(4.27*round)
      energy=.85+.2*cos(2.39*round)
      extent=.8+.2*cos(2.8*round)
      bias=1+.28*sin(1.81*round)
      delay=.28*sin(3.82*round)
      flourish=.68+.42*cos(3.29*round)
    }
    const time=clock*hz
    while(tick<time){
      const t=++tick/hz*reference/period
      // The commands vary in strength, width and timing. No target tip
      // coordinates or intermediate tail poses are prescribed.
      yaw.push(energy*(-.31*pulse(t-.53,.53)+.92*pulse(t-1.57,1.13)
        -.65*pulse(t-3.18-delay,1.16)+.21*flourish*pulse(t-4.24,.89)))
      curl.push(1.06*extent*pulse(t-2.34,1.92)-.025*bias*pulse(t-4.14-delay,1.04))
      lift.push(.54*pulse(t-1.14,1.12)+.32*bias*pulse(t-3.21-delay,1.42)
        +.09*pulse(t-4.57,1.02))
    }
    f=time-tick+1
  }
  function bend(dir:T.Vector3,s:number){
    if(clock<=0)return
    const x=links*s,i=Math.min(links-1,Math.floor(x)),u=x-i
    const a=yaw.read(i,u,f),c=curl.read(i,u,f),b=lift.read(i,u,f)
    const mid=exp(-(((s-.5)/.245)**2)),tip=smoothstep(s,.6,.91)
    const share=1-.56*mid*smoothstep(-a,0,.45)
    const side=(1.1-.52*s)*a*share+(1.94*mid-1.67*tip-.38*(1-s))*c
    const t=clock/period*reference
    const root=exp(-(((s-.245)/.155)**2))
    const reach=.215*root*pulse(t-3.35,2.34)
    const attach=smoothstep(s,0,.135)
    const gain=attach*smootherstep((period-clock)/period,0,.14)
    // Keep nonzero through-velocity at the sculpt even when the next
    // cycle has a different duration. Use seconds for this term.
    const offset=clock<period*.5?clock:clock-period
    const drift=-.125*offset*pulse(offset,.77)*attach*(.5+s)
    const depth=b*(1.24-.49*s)+.09*a*tip+reach
    const twist=(.46*a-.24*b)*smoothstep(s,.18,.91)
    dir.applyEuler(r.set(gain*depth,gain*twist,gain*side+drift,'XYZ'))

    // Preserve the proximal driver. Crossfade directions by arc length
    // so the free end can uncurl, with no position keys inside a cycle.
    if(s<=.24)return
    const mix=smootherstep(s,.24,.5)*smootherstep(Math.min(t,reference-t),0,1.6)
    // Phase progresses root to tip on both strokes. The broader sweep
    // travels with it so a bend can reach the tip after the hip turns.
    const d=s-.235,travelTime=t-1.12*d
    const phase=.53*(t-.58)+4.13*smootherstep(travelTime,-.04,4.55+.25*delay)
    const theta=6.92*d-phase
    const arc=-.49*pulse(t-.36-.77*s,1.11)+(1.25-.07*tip)*pulse(t-2.36-1.16*s,1.66)
      -(1.25-.16*tip)*pulse(t-3.5-1.91*s-delay,1.95)
    const swing=-(1.18+.32*tip)*sin(theta)+(.48+.52*energy)*arc
    // Soft angular limits keep both projected slopes finite. A separate
    // sagittal slope avoids a kink when the lateral arc is nearly level.
    const yawWave=1.39*Math.tanh(swing/1.46)
    const spread=smoothstep(s,.35,.85)
    const pitch=.34-.1*spread-(.08+.56*spread)*cos(theta+.33)+.17*sin(2.24*t-2.54*s+.97)
    wave.set(Math.tan(yawWave),-1,-Math.tan(pitch)).normalize()
    dir.lerp(wave,mix).normalize()
  }
  return {advance,bend,reset,get atOrigin(){return clock<=0}}
}
