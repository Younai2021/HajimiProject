import type {Object3D} from 'three'
import type {Mood} from './face'
import {clamp,mix} from './geometry'

const duration={auto:.32,left:.86,right:.86,perk:2.16,back:2.65}
export type EarMode=keyof typeof duration

// Radians in the hinge frame. Positive roll points the tip inwards.
// A positive bias lifts the character's right ear (screen left in front).
type Pose=readonly [roll:number,back:number,bias?:number]
const poses:Record<Mood,Pose>={
  微笑:[0,0],开心:[.12,.04],眨眼:[.06,.05,-.14],惊讶:[.395,0],
  害羞:[-.14,.39],闭眼:[-.09,.19],轻声哦:[.16,.03],
  疑惑:[.055,.12,.235],困倦:[-.205,.5,.047],得意:[.09,.1,-.12],
  无语:[-.12,.23,-.062],生气:[-.245,.575],委屈:[-.23,.43,.035],
  大哭:[-.31,.64],吐舌:[.095,.07,-.145],鼓腮:[-.155,.245],
  害怕:[-.32,.68],猫猫嘴:[.18,.045],星星眼:[.365,0],
  爱心眼:[.23,.08],晕眩:[-.105,.34,.16],死机:[-.29,.52,-.08],
  豆豆眼:[.185,.1,.075],金钱眼:[.33,0],黑化:[-.165,.455]
}
const ease=(x:number)=>{const a=clamp(x);return a*a*(3-2*a)}
// Two flicks, with a smaller second excursion and a damped return.
const flick=[[0,0],[.09,.19],[.205,-.245],[.34,.115],[.46,-.052],[.56,.086],[.665,-.052],[.77,.017],[.86,0]]
function twitch(t:number){
  for(let i=1;i<flick.length;i++){
    const [end,b]=flick[i], [start,a]=flick[i-1]
    if(t<=end)return mix(a,b,ease((t-start)/(end-start)))
  }
  return 0
}

export function earGesture(right:Object3D,left:Object3D){
  const hinges=[right,left].map(joint=>({
    joint,home:joint.rotation.clone(),roll:0,back:0,offset:0,pitch:0,start:0,tilt:0
  }))
  let mode:EarMode='auto',elapsed=Infinity
  function play(next:EarMode){
    for(const h of hinges){h.start=h.offset;h.tilt=h.pitch}
    mode=next
    elapsed=0
  }
  function reset(){
    mode='auto';elapsed=Infinity
    for(const h of hinges){
      h.roll=h.back=h.offset=h.pitch=h.start=h.tilt=0
      h.joint.rotation.copy(h.home)
    }
  }
  function update(t:number,dt:number,mood:Mood,pet:number,live:boolean){
    const [roll,back,bias=0]=poses[mood]
    const follow=live?1-Math.exp(-dt*13):1
    elapsed+=dt
    if(elapsed>=duration[mode]){mode='auto';elapsed=Infinity}
    const hold=mode==='perk'||mode==='back'
    const release=1-ease(elapsed/(mode==='auto'?.32:.17))
    for(const [i,h] of hinges.entries()){
      const s=i?1:-1
      h.roll=mix(h.roll,roll-s*bias,follow)
      h.back=mix(h.back,back,follow)
      const idle=live?.032*Math.sin(t*4+i)*(1-h.back):0
      const base=h.roll+.22*pet+idle
      const pitch=h.back*(1-.65*pet)
      h.offset=h.start*release;h.pitch=h.tilt*release
      if(hold){
        const up=mode==='perk'
        const phase=elapsed-i*.028
        const blend=ease(phase/(up?.235:.39))*(1-ease((elapsed-duration[mode]+.63)/.63))
        const settle=up?.042*Math.sin(phase*15)*Math.exp(-phase*3):0
        h.offset+=((up?.43+settle:-.38)-base)*blend
        h.pitch+=((up?0:.8)-pitch)*blend
      }else if(mode===(i?'left':'right')){
        const wave=twitch(elapsed)
        h.offset+=wave
        h.pitch+=.64*Math.max(0,-wave)
      }
      const lean=clamp(pitch+h.pitch,0,.83)
      h.joint.rotation.set(h.home.x-lean,h.home.y+s*.18*lean,
        h.home.z+s*clamp(base+h.offset,-.51,.5))
    }
  }
  return {play,reset,update,get active(){return Number.isFinite(elapsed)},get mode(){return mode}}
}
