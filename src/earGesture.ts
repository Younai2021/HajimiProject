import {Mesh,Quaternion,Vector3,MathUtils,type Object3D} from 'three'
import type {Mood} from './face'
import {visitAccents,type EmotionFrame} from './emotion'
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
  豆豆眼:[.185,.1,.075],金钱眼:[.33,0],黑化:[-.165,.455],
  嘟嘴:[-.144,.26,.06],抿嘴:[-.05,.225,-.07],咬唇:[-.19,.37,.106],
  歪嘴:[.071,.084,-.19],小虎牙:[.202,.013,-.132],猫猫笑:[.252,.027,.036],
  幸福脸:[.204,.075],陶醉脸:[-.04,.23,.035],撒娇脸:[-.12,.24,.082],
  偷笑脸:[.1,.12,-.153],软萌脸:[.196,.061],融化脸:[-.164,.38,.033],
  坏笑脸:[.187,.04,-.17],挑衅脸:[.044,.103,.176],装傻脸:[.08,.146,.138],
  滑稽脸:[.048,.16,-.245],鬼脸:[.091,.087,-.22],窃喜脸:[.137,.11,.033],
  嫌弃脸:[-.13,.234,-.12],吃醋脸:[-.18,.313,.09],恼羞脸:[-.21,.41,-.08],
  泪眼汪汪:[-.228,.48,.022],强忍眼泪:[-.26,.54,.04],炸毛脸:[-.33,.703],
  猫咪竖瞳:[.314,.042],蚊香眼:[-.06,.36,.183],空洞眼:[-.16,.465],
  漫画震惊脸:[.435,.002],加载中:[-.082,.314,.011],馋嘴脸:[.358,.013,.061]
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

// Counter-rotate the embedded part of the ear in joint space. Blend only
// through the ear base so lining, rim and fur stay together at the tip.
function earRoot(joint:Object3D){
  const shell=joint.children.find(o=>o instanceof Mesh&&o.name==='猫耳') as Mesh|undefined
  if(!shell)return ()=>{}
  const p=shell.geometry.attributes.position,home=joint.quaternion.clone()
  const inverse=new Quaternion(),q=new Quaternion(),v=new Vector3()
  const base=p.array.slice(),ids:number[]=[],weights:number[]=[]
  for(let i=0;i<p.count;i++){
    if(p.getY(i)>.22)continue
    ids.push(i)
    weights.push(1-MathUtils.smoothstep(p.getY(i),-.23,.22))
  }
  const last=home.clone()
  return ()=>{
    if(last.equals(joint.quaternion))return
    last.copy(joint.quaternion)
    inverse.copy(last).invert().multiply(home)
    for(let k=0;k<ids.length;k++){
      const i=ids[k]
      v.fromArray(base,i*3).applyQuaternion(q.identity().slerp(inverse,weights[k]))
      p.setXYZ(i,v.x,v.y,v.z)
    }
    p.needsUpdate=true
  }
}

export function earGesture(right:Object3D,left:Object3D){
  const hinges=[right,left].map(joint=>({
    joint,root:earRoot(joint),home:joint.rotation.clone(),roll:0,back:0,offset:0,pitch:0,start:0,tilt:0,
    cue:'auto' as EarMode,time:Infinity
  }))
  let mode:EarMode='auto',elapsed=Infinity
  function play(next:EarMode){
    for(const [i,h] of hinges.entries()){
      if((next==='left'||next==='right')&&next!==(i?'left':'right')&&h.cue===(i?'left':'right'))continue
      h.start=h.offset;h.tilt=h.pitch
      h.cue=(next==='left'||next==='right')&&next!==(i?'left':'right')?'auto':next
      h.time=0
    }
    mode=next
    elapsed=0
  }
  function reset(){
    mode='auto';elapsed=Infinity
    for(const h of hinges){
      h.roll=h.back=h.offset=h.pitch=h.start=h.tilt=0
      h.cue='auto';h.time=Infinity
      h.joint.rotation.copy(h.home)
      h.root()
    }
  }
  function update(t:number,dt:number,mood:Mood,pet:number,live:boolean,emotion?:EmotionFrame){
    let [roll,back,bias=0]=poses[mood]
    if(emotion){
      const {w,amount}=emotion
      roll=roll*(1-amount)+.405*w.开心+.095*w.好奇-.21*w.害羞-.18*w.生气-.315*w.委屈
        -.22*w.困倦+.4*w.惊吓+.19*w.得意-.09*w.无聊+.39*w.期待
      back=back*(1-amount)+.49*w.害羞+.52*w.生气+.72*w.委屈+.49*w.困倦+.16*w.无聊
      bias=bias*(1-amount)+.29*w.好奇-.14*w.得意+.1*w.无聊
      visitAccents(emotion,(name,gain)=>{
        const [r,b,d=0]=poses[name]
        roll+=gain*r;back+=gain*b;bias+=gain*d
      })
    }
    const follow=live&&!emotion?.snap?1-Math.exp(-dt*13):1
    elapsed+=dt
    if(elapsed>=duration[mode]){mode='auto';elapsed=Infinity}
    for(const [i,h] of hinges.entries()){
      h.time+=dt
      if(h.time>=duration[h.cue]){h.time=Infinity;h.cue='auto'}
      const hold=h.cue==='perk'||h.cue==='back'
      const release=1-ease(h.time/(h.cue==='auto'?.32:.17))
      const s=i?1:-1
      const touch=Math.max(0,s*(emotion?.ear??0))
      h.roll=mix(h.roll,roll-s*bias-touch,follow)
      h.back=mix(h.back,back+touch*.78,follow)
      const idle=live?.032*Math.sin(t*4+i)*(1-h.back):0
      const base=h.roll+.22*pet+idle
      const pitch=h.back*(1-.65*pet)
      h.offset=h.start*release;h.pitch=h.tilt*release
      if(hold){
        const up=h.cue==='perk'
        const phase=h.time-i*.028
        const blend=ease(phase/(up?.235:.39))*(1-ease((h.time-duration[h.cue]+.63)/.63))
        const settle=up?.042*Math.sin(phase*15)*Math.exp(-phase*3):0
        h.offset+=((up?.43+settle:-.38)-base)*blend
        h.pitch+=((up?0:.8)-pitch)*blend
      }else if(h.cue===(i?'left':'right')){
        const wave=twitch(h.time)
        h.offset+=wave
        h.pitch+=.64*Math.max(0,-wave)
      }
      const lean=clamp(pitch+h.pitch,0,.83)
      h.joint.rotation.set(h.home.x-lean,h.home.y+s*.18*lean,
        h.home.z+s*clamp(base+h.offset,-.51,.5))
      h.root()
    }
  }
  function track(t:number,smile:number,wide:number,frown:number){
    for(const [i,h] of hinges.entries()){
      const roll=.095*smile+.19*wide-.14*frown+.022*Math.sin(t*4+i)
      h.joint.rotation.set(h.home.x-.28*frown,h.home.y,h.home.z+(i?1:-1)*roll)
      h.root()
    }
  }
  return {play,reset,update,track,get active(){return Number.isFinite(elapsed)},get mode(){return mode}}
}
