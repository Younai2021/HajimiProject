import type {Acting} from './faceActing'
import type {Behavior} from './companion'
import type {Mood,Weights} from './expressionRig'
import {sequences,stage,addMood,type Accents,type Sequence} from './linkedFace'

const originals=['开心','好奇','害羞','生气','委屈','困倦','惊吓','得意','无聊','期待'] as const
export const reactions=[...originals,...sequences] as const
export type Reaction=typeof reactions[number]
type Mix=Record<Reaction,number>
const duration:Mix={开心:3.8,好奇:4.1,害羞:4.4,生气:3.6,委屈:4.6,困倦:5.5,惊吓:2.7,得意:4.3,无聊:5.8,期待:4.6,
  享受:4.2,撒娇:4.7,傲娇:4.3,吃醋:4.45,恼羞:3.7,心虚:4.1,嫌弃:3.8,忍耐:4.6,陶醉:5.1,炸毛:3.4,懵圈:3.9,窃喜:4.1}
const zero=()=>Object.fromEntries(reactions.map(name=>[name,0])) as Mix
const limit=(x:number)=>Math.max(0,Math.min(1,x))
function smooth(x:number){x=limit(x);return x*x*(3-2*x)}
const {sin,exp}=Math

// A fast downstroke, brief closure and a slower release. Both eyes make
// contact even when the second lid starts a few milliseconds later.
function eyelid(t:number){
  return smooth(t/.075)*(1-smooth((t-.107)/.136))
}
function attention(random:()=>number){
  let until=0,blinkIn=0,repeat=false,delay=0,scale=1,x=0,y=0,tx=0,ty=0,side=1
  function reset(){
    until=.72;blinkIn=2.2+random()*1.45;repeat=false;scale=1;delay=.009
    x=y=tx=ty=0;side=1
  }
  reset()
  return {reset,step(dt:number,active:boolean,sleep:number){
    if(!active)return {blink:0,other:0,dx:0,dy:0}
    until-=dt
    if(until<=0){
      until=.55+random()*1.42
      tx=(random()-.5)*.115;ty=(random()-.5)*.074
    }
    const speed=1-exp(-dt*41)
    x+=(tx-x)*speed;y+=(ty-y)*speed
    blinkIn-=dt
    const t=-blinkIn/scale
    const a=eyelid(t),b=eyelid(t-delay)
    const blink=side>0?a:b,other=side>0?b:a
    if(t>.265){
      repeat=!repeat&&random()<.14
      blinkIn=repeat?.08+random()*.11:2.6+2.65*random()
      side=-side;delay=.006+.009*random();scale=.9+random()*.22+sleep*.64
    }
    return {blink,other,dx:x,dy:y}
  }}
}

// One clock per reaction keeps movement continuous when either component
// of a mix changes. The weights form a convex blend with the manual face.
export function emotionRig(random:()=>number=Math.random){
  const eyes=attention(random)
  const weights=zero(),phase=zero()
  let primary:Reaction|undefined,secondary:Reaction|undefined
  let time=0,age=0,amount=0
  function play(first:Reaction,second?:Reaction){
    primary=first;secondary=second===first?undefined:second
    if(weights[first]===0)phase[first]=0
    if(secondary&&!weights[secondary])phase[secondary]=0
    age=0
  }
  function stop(){primary=secondary=undefined;age=0}
  return {
    play,stop,level:1,mix:.5,hold:false,
    // Extending a preview must not restart a flinch or a yawn mid-motion.
    extend(){age=0},
    get first(){return primary},get second(){return secondary},
    get active(){return !!primary||amount>0},
    reset(){
      stop();eyes.reset();time=amount=0
      this.level=1;this.mix=.5;this.hold=false
      for(const k of reactions)phase[k]=weights[k]=0
    },
    step(dt:number,live=true,micro=true){
      time+=dt
      if(primary&&!this.hold)age+=dt
      const span=Math.max(primary?duration[primary]:0,secondary?duration[secondary]:0)
      const level=limit(this.level)*(this.hold?1:smooth((span-age)/.94))
      const mix=secondary?limit(this.mix):0
      const rate=live?1-exp(-dt*(primary==='惊吓'?23:primary?13:8)):1
      amount=0
      for(const key of reactions){
        const target=level*(key===primary?1-mix:key===secondary?mix:0)
        const v=weights[key]+(target-weights[key])*rate
        weights[key]=!live||dt>0&&Math.abs(target-v)<.00035?target:v
        amount+=weights[key]
        if(live)phase[key]+=dt
      }
      if(primary&&!this.hold&&age>=span)stop()
      const w={...weights}
      const eye=eyes.step(dt,live&&micro,w.困倦)
      const gesture=(key:Reaction)=>live?phase[key]:0
      const doze=gesture('困倦')%7.4
      const yawn=w.困倦*smooth((doze-.45)/.84)*(1-smooth((doze-1.92)/1.05))
      const search=live?Math.tanh(2.4*sin(gesture('无聊')*2.35)):.65
      const startle=w.惊吓*(live?exp(-gesture('惊吓')*2.65):0)
      const joy=gesture('开心'),angry=gesture('生气')
      const wag=live?.46*w.开心*sin(joy*5.9)+.59*w.生气*sin(angry*9.4)*(.63+.37*sin(angry*3.1)):0
      const pulse=live?sin(4.3*time):0
      const brow=live&&micro?.5*sin(2.07*time)*smooth((sin(time*1.4)-.5)*2):0
      const frame={
        accents:{} as Accents,
        acting:undefined as Acting|undefined,behavior:undefined as Behavior|undefined,snap:false,ear:0,w,amount:limit(amount),...eye,yawn,startle,
        brow:brow+.78*w.好奇-.73*w.得意,
        gazeX:.38*w.好奇+.61*w.害羞+.78*search*w.无聊-.14*w.得意,
        gazeY:-.33*w.好奇+.57*w.害羞+.27*w.委屈-.22*w.期待+.12*w.困倦,
        pitch:.127*w.害羞+.204*w.委屈+.129*w.困倦-.175*yawn-.162*w.得意-.086*w.惊吓-.15*startle+.05*w.生气,
        tilt:-.208*w.好奇+.107*w.害羞+.078*w.得意+.057*w.委屈+.075*w.困倦*sin(doze*2.6),
        lean:.116*w.期待+.034*w.好奇+.053*w.委屈-.112*w.惊吓-.122*startle-.038*w.得意,
        sway:live?.054*w.无聊*sin(gesture('无聊')*2)+.069*w.困倦*sin(doze*2.35):0,
        spike:.91*w.生气+w.惊吓,
        spring:live?w.开心*(.55+.45*sin(joy*12))+.2*w.期待*(.5+.5*pulse):0,
        wag,lift:.73*w.得意+.22*w.开心+.23*w.生气+.14*w.期待,
        glint:w.期待*(.83+.16*pulse)+.29*w.委屈
      }
      for(const key of sequences)if(w[key]){
        const progress=live?limit(phase[key]/(duration[key]-.55)):.58
        stage(frame,key,progress,w[key])
      }
      return frame
    }
  }
}
export type EmotionFrame=ReturnType<ReturnType<typeof emotionRig>['step']>

// The same beats drive interactive gestures and panel previews. A manual
// preset occupies the balance of the mix after named reactions are counted.
export function touchFace(frame:EmotionFrame,name:Reaction|Mood,progress:number,strength:number){
  const gain=limit(strength)
  if(!gain)return
  for(const key of reactions)frame.w[key]*=1-gain
  for(const key of Object.keys(frame.accents) as Mood[])frame.accents[key]!*=1-gain
  frame.amount+=(1-frame.amount)*gain
  if(reactions.includes(name as Reaction)){
    frame.w[name as Reaction]+=gain
    if(sequences.includes(name as Sequence))stage(frame,name as Sequence,limit(progress),gain)
  }else addMood(frame,name as Mood,gain)
}

// Speech can replace part of an interaction after its beats were sampled.
// Share the surviving accent weight between the ears, lids and skin.
export function visitAccents(frame:EmotionFrame,apply:(key:Mood,weight:number)=>void){
  const keys=Object.keys(frame.accents) as Mood[]
  if(!keys.length)return
  let room=frame.amount,total=0
  for(const key of originals)room-=frame.w[key]
  for(const key of keys)total+=frame.accents[key]!
  if(total>0&&room>0)for(const key of keys)apply(key,room*frame.accents[key]!/total)
}

// Compose the existing sculpted keys before skin, lids, lips and the iris
// sample them. Keep the independently articulated speech layer last.
export function blendFace(base:Weights,frame:EmotionFrame){
  const {amount,w}=frame
  for(const key of Object.keys(base) as (keyof Weights)[])base[key]*=1-amount
  base.微笑+=.4*w.好奇+.38*w.无聊+.82*w.期待
  base.疑惑+=.6*w.好奇
  base.开心+=w.开心+.18*w.期待
  base.害羞+=w.害羞
  base.生气+=.81*w.生气
  base.鼓腮+=.19*w.生气
  base.委屈+=w.委屈
  base.困倦+=w.困倦
  base.害怕+=.57*w.惊吓
  base.惊讶+=.43*w.惊吓
  base.得意+=w.得意
  base.无语+=.62*w.无聊
  visitAccents(frame,(key,weight)=>{base[key]=(base[key]??0)+weight})
}
