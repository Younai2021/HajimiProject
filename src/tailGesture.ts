import * as T from 'three'
import {meshParts} from './parts'

export const durations={natural:.48,slow:5.6,flick:3.2,lift:4.6,puff:4}
export type TailMode=keyof typeof durations
const {sin,cos,PI}=Math
const smooth=T.MathUtils.smoothstep
type Bend={swing:number,lift:number,tip:number}
const rest:Bend={swing:0,lift:0,tip:0}

// Keep the original Blender authoring clip timings independent of the
// longer reference motions in the PC viewer.
const legacyDurations={...durations,natural:.38,flick:1.65,lift:3.5}
function gesture(mode:TailMode,t:number):Bend{
  if(mode==='natural'||mode==='puff'||t>=legacyDurations[mode])return rest
  if(mode==='lift'){
    const rise=(delay:number)=>smooth(t,delay,.96+delay)*(1-smooth(t,1.52+delay,3.12+delay))
    return {swing:-.43*rise(.12),lift:.85*rise(0),tip:(-.56+.13*sin(5*t))*rise(.28)}
  }
  const quick=mode==='flick'
  const envelope=smooth(t,0,quick?.18:.58)*(1-smooth(t,quick?.88:4.64,legacyDurations[mode]))
  const phase=2*PI*t/(quick?.64:2.68)
  return {
    swing:-(quick?.47:.6)*sin(phase)*envelope,
    lift:(quick?.24:.16)*envelope,
    tip:(quick?.64:.4)*sin(phase-(quick?1.23:.76))*envelope
  }
}

// Legacy authoring rig only. The PC viewer and renderer share pcTail.
function gestureTrack(){
  let mode:TailMode='natural',elapsed=Infinity,from=rest,current=rest
  return {
    get active(){return elapsed<legacyDurations[mode]},
    get bend(){return current},
    play(next:TailMode){from=current;mode=next;elapsed=0},
    reset(){mode='natural';elapsed=Infinity;current=from=rest},
    update(dt:number,star:number){
      if(!this.active)return
      elapsed+=dt
      if(!this.active){this.reset();return}
      const next=gesture(mode,elapsed)
      const w=1-smooth(elapsed,0,mode==='natural'?legacyDurations.natural:.24)
      const gain=(1-.66*star)*(1-w)
      current={swing:from.swing*w+next.swing*gain,lift:from.lift*w+next.lift*gain,tip:from.tip*w+next.tip*gain}
    }
  }
}

type Controls=Pick<ReturnType<typeof gestureTrack>,'active'|'play'|'reset'|'update'>&{restore():void}
export const pcGestures=new WeakMap<T.Group,Controls>()

// Add overlapping bends below the waistband. Operate on a copy of the
// resting coordinates so the existing walk, idle curl and pointing keys still
// run on the mesh. Restore the original before changing preview geometry.
export function tailGesture(model:T.Group){
  const controls=pcGestures.get(model)
  if(controls)return controls
  const mesh=meshParts(model).get('Tail')!,track=gestureTrack()
  let buffer:T.BufferAttribute|undefined,base:Float32Array
  function restore(){
    if(!buffer)return
    buffer.array.set(base)
    buffer.needsUpdate=true
    buffer=undefined
  }
  function bend({swing,lift,tip}:Bend){
    if(!buffer){
      buffer=mesh.geometry.getAttribute('position') as T.BufferAttribute
      base=Float32Array.from(buffer.array)
    }
    const a=cos(swing)-1,b=sin(swing),c=cos(lift)-1,d=sin(lift),e=cos(tip)-1,f=sin(tip)
    for(let i=0;i<base.length;i+=3){
      const x=base[i],y=base[i+1],z=base[i+2]
      if(y>=-5.06)continue
      const end=smooth(-y,6.87,7.84),side=smooth(-y,5.92,6.82),up=smooth(-y,5.06,6.18)
      const u=x+end*(e*(x+1.78)-f*(y+7.17))
      const v=y+end*(f*(x+1.78)+e*(y+7.17))
      const h=v+side*(b*(u+.07)+a*(v+6.38))
      buffer.setXYZ(i/3,u+side*(a*(u+.07)-b*(v+6.38)),
        h+up*(c*(h+5.32)-d*(z+1.45)),z+up*(d*(h+5.32)+c*(z+1.45)))
    }
    buffer.needsUpdate=true
  }
  return {
    get active(){return track.active},
    restore,play:track.play,
    reset(){restore();track.reset()},
    update(dt:number,star:number){
      track.update(dt,star)
      if(track.active)bend(track.bend)
      else restore()
    }
  }
}
