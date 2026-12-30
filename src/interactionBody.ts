import type {Recording} from './articulation'
import type {Behavior,CompanionMode} from './companion'
import {footwork,type Footwork} from './footwork'
import {gesturePose,type GesturePose} from './pcGesture'
import type {IdlePose} from './naturalIdle'

type Speech={clip:Recording,ms:number}
type Arm={shoulder:number,elbow:number,wrist:number}
export type BodyMotion={
  load:number,dip:number,turn:number,lean:number,roll:number,relax:number,
  left:Arm,right:Arm,feet:Footwork,gesture?:GesturePose
}
const styles={
  活泼好动:{pace:1,range:1},好奇探索:{pace:.88,range:.91},
  安静陪伴:{pace:.69,range:.64},困倦:{pace:.52,range:.48}
}
const {min,max,abs,exp,sin}=Math
function ease(x:number){
  const u=min(1,max(0,x))
  return u*u*(3-2*u)
}

// A gesture spans a phrase. Starting another one on every syllable makes
// the whole body bounce at the consonant rate.
function phrase({clip,ms}:Speech){
  let beat=0
  for(const [i,word] of clip.syllables.entries()){
    if(i&&word.startMs-clip.syllables[i-1].endMs<145)continue
    const t=ms-word.startMs
    beat=max(beat,ease((t+170)/275)*ease((860-t)/680))
  }
  return beat*(clip.style==='软糯'?.58:1)
}

// Exact critically damped response for a held target. Changing target
// during a weight transfer preserves both position and velocity.
function follower(){
  let x=0,v=0
  return (target:number,rate:number,dt:number)=>{
    const delta=x-target,c=v+rate*delta,decay=exp(-rate*dt)
    x=target+(delta+c*dt)*decay
    v=(v-rate*c*dt)*decay
    return x
  }
}
function channels(){
  return {load:follower(),dip:follower(),turn:follower(),lean:follower(),roll:follower(),relax:follower(),
    left:[follower(),follower(),follower()],right:[follower(),follower(),follower()]}
}

// A separate layer for the interaction tab. It has no claim on the voice
// timer or either hand, so authored reaches can still take over mid-shift.
export function interactionBody(random=Math.random){
  let f=channels(),steps=footwork(random),pose:BodyMotion|undefined
  let time=0,next=0,support=0,twist=0,lean=0,hand=0,release=0
  function reset(){
    if(!pose)return
    f=channels();steps=footwork(random);pose=undefined
    time=next=support=twist=lean=hand=release=0
  }
  function step(dt:number,mode:CompanionMode|undefined,idle:IdlePose,b?:Behavior,look=0,voice?:Speech){
    if(mode==='完全静止'){reset();return}
    if(!dt)return pose
    if(!mode&&!pose)return
    const active=!!mode
    if(active)release=0
    else if((release+=dt)>=.48){reset();return}
    const {pace,range}=styles[mode??'安静陪伴']
    const g=b?.gain??0,s=b?.side??1,kind=b?.kind
    const sleep=kind==='打瞌睡'?g:0
    const speed=pace*(1-.78*sleep)
    time+=dt*speed
    if(active&&time>=next){
      // Hands and shoulders can change while the hips stay over the
      // same leg. Ease out of a deep lean before choosing a new side.
      const side=random()<.5?-1:1
      if(abs(support)>.7)support*=.36
      else if(!support||random()<.56){
        const deep=!!support&&random()<.17
        support=side*(deep?.84+.12*random():.23+.33*random())
      }
      twist=(random()-.5)*.17
      lean=(random()-.32)*.065
      hand=(random()<.68?-1:1)*Math.sign(support)*(.25+.75*random())
      next=time+2.1+2.4*random()
    }
    const amplitude=range*(1-.88*sleep)
    const drift=sin(2.35*time+.64*sin(1.27*time))
    const beat=voice?phrase(voice):0
    const action=b&&gesturePose(b)
    const touch=!action&&b?.count?g:0
    const pet=kind==='摸头'||kind==='挠下巴'?touch:0
    const local=kind==='拉衣袖'||kind==='碰手掌'||kind==='拍肩膀'||kind==='拨长发'?touch:0
    const recoil=touch-pet-.45*local
    const wave=kind==='挥手问候'?g:0
    const think=kind==='歪头思考'?g:0
    const stretch=kind==='伸懒腰'?g:0
    const reach=action?0:g-touch-wave-think-stretch-sleep
    const follow=(channel:ReturnType<typeof follower>,target:number,rate:number)=>
      channel(active?target:0,active?rate:21,dt)
    const relax=follow(f.relax,1,8)
    const base=support*amplitude*(1-.78*g-.74*abs(idle.shift))
    const target=base+.065*drift*amplitude+.82*idle.shift
      +s*(.46*pet-.62*recoil-.63*wave+.54*think-.32*reach)
    const shift=follow(f.load,max(-1,min(1,target)),3.4*speed+1.6+5*touch)
    const feet=steps(dt,pace,range,shift,target,b,release,!!action)
    const load=shift*(1-.78*abs(feet.support))+.78*feet.support
    const lag=shift-target
    const dip=follow(f.dip,.016*abs(lag)+.008*amplitude*(1+drift)+.057*pet+.04*recoil
      +.018*wave+.012*beat+.02*sleep,9+6*touch)
    const turn=follow(f.turn,amplitude*(twist+.035*drift)*(1-g)+.14*look
      +s*(.115*think-.145*wave-.14*recoil)-.065*idle.arm,6.4)
    const pitch=follow(f.lean,lean*amplitude*(1-g)+.022*beat+.048*wave+.072*think
      +.065*pet-.035*recoil+.022*sleep,7.8)
    const roll=follow(f.roll,-.04*load+.044*idle.tilt+.024*lag
      +s*(.045*recoil-.037*pet-.04*think+.025*wave),7.3)

    function arm(side:number,chain:typeof f.left):Arm{
      const free=max(0,side*hand)
      const gesture=max(0,side*idle.arm)
      const lift=free*amplitude*(.59+.27*drift)*(1-g)
        +beat*(.12+.68*free)+.86*gesture+.68*recoil+.28*pet+(side===s?.61:0)*local
        +(s===side?.16:.78)*think
      const shoulder=follow(chain[0],min(1,lift)+.22*side*lag+.12*side*load,8.5)
      const elbow=follow(chain[1],min(1.1,lift+.1+.13*side*drift*amplitude),6.8)
      const wrist=follow(chain[2],elbow+.32*max(0,side*idle.wrist),8.6)
      return {shoulder,elbow,wrist}
    }
    pose={feet,load,dip,turn,lean:pitch,roll,relax,left:arm(1,f.left),right:arm(-1,f.right)}
    if(action){
      // Keep the weight transfer and planted boot positions from the idle
      // layer. Authored jumps translate the root after leg IK.
      const effort=mode==='困倦'?.64:1
      action.air*=effort
      action.travel*=effort
      action.step*=effort
      pose.gesture=action
      pose.load=load*(1-g)+action.load*g*effort
      pose.turn+=action.turn*g*effort
      pose.dip+=action.dip*g*effort
      pose.lean+=action.lean*g*effort
      pose.roll+=action.roll*g*effort
      pose.left.shoulder+=action.shrug*g*effort
      pose.right.shoulder+=action.shrug*g*effort
      if(action.air){
        // Curl the trailing boot higher. The arc is zero throughout
        // compression, including the instants of lift-off and landing.
        const tuck=action.air*g
        const trail=(sign:number)=>{
          const foot=sign>0?feet.left:feet.right
          const amount=(sign===s?.45:.19)*tuck
          return {...foot,z:foot.z-amount,pitch:foot.pitch+.61*amount,lift:foot.lift+amount}
        }
        pose.feet={left:trail(1),right:trail(-1),support:0}
      }else if(action.step&&feet.support*s<=0){
        const key=s>0?'left':'right',foot=feet[key],lift=action.step*g
        pose.feet={...feet,[key]:{...foot,lift:foot.lift+lift,
          z:foot.z-(kind==='缩脚'?.48:.06)*lift,pitch:foot.pitch+.18*lift}}
      }
    }
    return pose
  }
  return {step,reset}
}
