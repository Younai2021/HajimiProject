import type {EmotionFrame,Reaction} from './emotion'

export const modes=['安静陪伴','活泼好动','好奇探索','困倦','完全静止'] as const
export type CompanionMode=typeof modes[number]
export const previews=['整理刘海','拨头发','摸猫耳','调整发夹','观察尾巴','玩尾巴','伸懒腰','揉眼睛','打哈欠','张望','歪头思考','打瞌睡','挥手问候'] as const
export type Preview=typeof previews[number]
export type Region='摸头'|'摸耳朵'|'戳脸颊'|'碰呆毛'|'碰尾巴'
type Kind=Preview|Region
export type Cue={kind:Kind,side:number,count:number}
export type Behavior=Cue&{t:number,gain:number}
const spans:Record<Kind,number>={
  整理刘海:3.2,拨头发:3,摸猫耳:3.4,调整发夹:3.1,观察尾巴:3.5,玩尾巴:4.6,
  伸懒腰:4.1,揉眼睛:3.5,打哈欠:3.7,张望:3.9,歪头思考:3.2,打瞌睡:Infinity,挥手问候:2.8,
  摸头:1.8,摸耳朵:1.45,戳脸颊:1.55,碰呆毛:1.65,碰尾巴:2
}
type Profile={gap:number,nap:number,pool:readonly Preview[]}
const profiles:Record<Exclude<CompanionMode,'完全静止'>,Profile>={
  安静陪伴:{gap:12,nap:150,pool:previews.slice(0,-2)},
  活泼好动:{gap:4,nap:240,pool:['整理刘海','拨头发','摸猫耳','调整发夹','玩尾巴','伸懒腰','张望','摸猫耳','玩尾巴','伸懒腰']},
  好奇探索:{gap:6,nap:180,pool:['拨头发','摸猫耳','调整发夹','观察尾巴','玩尾巴','张望','歪头思考','观察尾巴','张望','歪头思考']},
  困倦:{gap:7,nap:40,pool:['整理刘海','伸懒腰','揉眼睛','打哈欠','揉眼睛','打哈欠']}
}
const {sin,cos,min,max}=Math
const smooth=(x:number)=>{const a=min(1,max(0,x));return a*a*(3-2*a)}
const rest=()=>({kind:'张望' as Kind,t:0,gain:0,side:1,count:0})

// Use viewer time throughout. Browsing the references, pausing, and a
// background tab must never accumulate a burst of queued gestures.
export function companion(random=Math.random,onStart?:(cue:Cue,automatic:boolean)=>void){
  let mode:CompanionMode='安静陪伴',current=rest(),pending:Cue|undefined
  let quiet=0,delay=0,release=0,start=0,repeat=0,chain:Region|undefined,hits=0
  let last:Kind|undefined
  const profile=()=>profiles[mode==='完全静止'?'安静陪伴':mode]
  const wait=()=>profile().gap*(.86+random()*.65)
  function fade(){
    if(current.gain&&!release){release=.38;start=current.gain}
  }
  function cancel(){
    quiet=0;delay=0;pending=undefined;repeat=hits=0;chain=undefined
    fade()
  }
  function reset(next:CompanionMode='安静陪伴'){
    mode=next;current=rest();last=undefined;release=0;cancel()
  }
  function queue(kind:Kind,side:number,count=0){
    quiet=0;delay=0
    pending={kind,side,count};fade()
  }
  function sleeping(){
    return current.kind==='打瞌睡'&&!!current.gain&&!release||pending?.kind==='打瞌睡'
  }
  function wake(){
    quiet=0
    if(!sleeping())return false
    queue('挥手问候',-1)
    return true
  }
  function preview(kind:Preview){
    chain=undefined;repeat=0
    queue(kind,kind==='调整发夹'?1:-1)
  }
  function touch(kind:Region,side:number){
    if(mode==='完全静止'||wake()||pending?.kind==='挥手问候')return
    hits=repeat>0&&chain===kind?min(hits+1,3):1
    chain=kind;repeat=2.6
    queue(kind,side,hits)
  }
  function tick(dt:number,auto:boolean,available:boolean,free=true){
    if(!dt)return current
    repeat=max(0,repeat-dt)
    if(!available||mode==='完全静止')cancel()
    if(release){
      release=max(0,release-dt)
      current={...current,gain:start*smooth(release/.38)}
      if(!release)current=rest()
      return current
    }
    if(!available||mode==='完全静止')return current
    let scheduled=false
    if(auto){
      quiet+=dt
      if(!delay)delay=wait()
      else if(!current.gain)delay-=dt
      if(!pending&&!current.gain&&free&&(quiet>=profile().nap||delay<=0)){
        const pool=profile().pool.filter(kind=>kind!==last)
        const kind=quiet>=profile().nap?'打瞌睡':pool[Math.floor(random()*pool.length)]
        // Approach the ear on the side opposite the raised star pin.
        const right=kind==='摸猫耳'||kind==='拨头发'||kind.includes('尾巴')
        const side=kind==='调整发夹'?1:right||random()<.5?-1:1
        pending={kind,side,count:0};scheduled=true
      }
    }
    if(pending){
      current={...pending,t:0,gain:0};pending=undefined;last=current.kind
      onStart?.(current,scheduled)
    }else if(!current.gain)return current
    const {kind,count}=current,t=current.t+dt,span=spans[kind]
    const attack=count?.16:kind==='打瞌睡'?1.6:.88
    const gain=smooth(t/attack)*smooth((span-t)/(count?.55:.92))
    current=t>=span?rest():{...current,t,gain}
    if(!current.gain)delay=wait()
    return current
  }
  return {tick,preview,touch,wake,cancel,reset,
    select(next:CompanionMode){cancel();mode=next;last=undefined},
    get mode(){return mode},get sleeping(){return sleeping()},
    get active(){return !!(pending||current.gain)}}
}

// Layer onto the same face, ears and tail signals as the emotion panel.
// Hand targets are evaluated on the planted PC skeleton after chest motion.
export function accompany(e:EmotionFrame,b:Behavior){
  const {kind,side:s,t,gain:g,count}=b
  if(!g)return
  e.behavior=b
  const pulse=sin(t*5),again=count>1,third=count>2
  function face(key:Reaction,weight:number){
    e.w[key]+=g*weight;e.amount=min(1,e.amount+g*weight)
  }
  function close(amount:number){
    e.blink=max(e.blink,amount*g);e.other=max(e.other,amount*g)
  }
  switch(kind){
    case '整理刘海':case '拨头发':case '调整发夹':case '摸猫耳':{
      const ear=kind==='摸猫耳',brush=kind==='拨头发'
      face(ear?'开心':'期待',ear?.44:.28)
      e.gazeX=s*g*(brush?.38:.24);e.gazeY=-.18*g
      e.pitch+=g*(brush?.04:.085);e.tilt+=s*g*(ear?.11:.052)
      if(ear)e.ear=s*g*(.26+.18*pulse)
      if(brush)e.sway=-.046*s*g
      break
    }
    case '观察尾巴':case '玩尾巴':
      face('好奇',.58);e.gazeX=-.96*g;e.gazeY=.87*g
      e.pitch+=.18*g;e.tilt+=.115*g;e.sway=.056*g
      e.brow+=.63*g
      if(kind==='观察尾巴'){e.wag=-g*(.73+.22*sin(t*3));e.lift=g*.63}
      break
    case '伸懒腰':
      face('开心',.43);close(.98);e.pitch-=.21*g
      e.lean=-.1*g;e.sway=.07*g*sin(t*1.85);e.lift=.43*g
      break
    case '揉眼睛':
      face('困倦',.41);close(.9);e.pitch+=.14*g;e.tilt+=s*g*.058
      if(s>0)e.other=max(e.other,g);else e.blink=max(e.blink,g)
      break
    case '打哈欠':
      face('困倦',.82);e.yawn=g*smooth((t-.54)/.84)*smooth((3.08-t)/.95)
      close(e.yawn);e.pitch+=.1*g-.27*e.yawn;e.lean=-.08*e.yawn
      break
    case '张望':
      face('好奇',.44);e.gazeX=s*g*Math.tanh(3.5*sin(1.66*t))
      e.gazeY=-.21*g*cos(t*2);e.sway=-.046*e.gazeX
      break
    case '歪头思考':
      face('好奇',.68);e.brow+=.72*g;e.tilt=-.23*s*g
      e.gazeX=-.43*s*g;e.gazeY=-.52*g;e.pitch-=.06*g
      break
    case '打瞌睡':
      face('困倦',.68);close(1)
      e.pitch+=g*(.22+.095*sin(t*1.62));e.tilt=.13*s*g;e.lean=.06*g
      e.sway=.035*g*sin(t*1.1)
      break
    case '挥手问候':
      face('开心',.64);face('期待',.34)
      e.pitch+=g*.095*sin(t*5);e.tilt=.088*g;e.wag=.48*g*sin(t*6);e.spring=g*.69
      break
    case '摸头':
      if(third){
        face('生气',.96);e.spike=g;e.lean=-.08*g;e.wag=.72*g*sin(t*9)
        break
      }
      face(again?'害羞':'开心',.9);close(again?.78:.25)
      e.pitch+=g*(.092+.05*pulse);e.tilt=s*g*.13;e.wag=g*(again?.49:.29)*sin(t*6)
      break
    case '摸耳朵':
      face(third?'生气':again?'害羞':'好奇',.75);e.ear=s*g*(.33+.24*sin(t*15))
      if(third)e.spike=.86*g
      e.tilt=s*g*(again?.17:.09);e.gazeX=.5*s*g
      break
    case '戳脸颊':
      face(third?'生气':again?'害羞':'惊吓',third?.94:.7)
      e.tilt=s*g*.146;e.gazeX=.74*s*g;e.lean=-.056*g
      if(third)e.spike=.83*g
      if(s>0)e.other=max(e.other,.72*g);else e.blink=max(e.blink,.72*g)
      break
    case '碰呆毛':
      face(third?'生气':again?'惊吓':'好奇',.78);e.spike=g*(again?1:.51);e.spring=g*(.5+.5*sin(14*t))
      e.gazeY=-.8*g;e.pitch-=.083*g
      break
    case '碰尾巴':
      face(again?'生气':'惊吓',.81);e.spike=g*.82;e.gazeX=-.75*g;e.gazeY=.56*g
      e.wag=g*(again?.91:.64)*sin(t*(again?9:6));e.lift=.53*g;e.lean=-.11*g
      break
  }
}
