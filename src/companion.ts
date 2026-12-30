import {touchFace,type EmotionFrame,type Reaction} from './emotion'
import {gestures,type Gesture} from './gesturesList'
import {gestureMood,regions,touchHistory,type Region,type TouchPlan} from './touchRepertoire'
export type {Region} from './touchRepertoire'

export const modes=['安静陪伴','活泼好动','好奇探索','困倦','完全静止'] as const
export type CompanionMode=typeof modes[number]
export const originalPreviews=['整理刘海','拨头发','摸猫耳','调整发夹','观察尾巴','玩尾巴','伸懒腰','揉眼睛','打哈欠','张望','歪头思考','打瞌睡','挥手问候'] as const
export const previews=[...originalPreviews,...gestures] as const
export type Preview=typeof previews[number]
type Kind=Preview|Region
export type Cue=Partial<TouchPlan>&{kind:Kind,side:number,count:number}
export type Behavior=Cue&{t:number,gain:number}
const spans:Record<string,number>={
  整理刘海:3.2,拨头发:3,摸猫耳:3.4,调整发夹:3.1,观察尾巴:3.5,玩尾巴:4.6,
  伸懒腰:4.1,揉眼睛:3.5,打哈欠:3.7,张望:3.9,歪头思考:3.2,打瞌睡:Infinity,挥手问候:2.8,
  ...Object.fromEntries(regions.map(name=>[name,1.85])),...Object.fromEntries(gestures.map(name=>[name,3.2]))
}
type Profile={gap:number,nap:number,pool:readonly Preview[]}
const profiles:Record<Exclude<CompanionMode,'完全静止'>,Profile>={
  安静陪伴:{gap:12,nap:150,pool:[...originalPreviews.slice(0,-2),'背手探头','检查衣服','猫咪洗脸','抱尾巴','捂嘴偷笑','蹲下发呆']},
  活泼好动:{gap:4,nap:240,pool:['整理刘海','拨头发','摸猫耳','调整发夹','玩尾巴','伸懒腰','张望','摸猫耳','玩尾巴','伸懒腰','猫爪撒娇','开心小跳','摇摆哼哼','捧脸摇晃','双手比心','叉腰挺胸','做鬼脸','向前扑','击掌','展示衣袖']},
  好奇探索:{gap:6,nap:180,pool:['拨头发','摸猫耳','调整发夹','观察尾巴','玩尾巴','张望','歪头思考','观察尾巴','张望','歪头思考','竖耳转头','背手探头','抱尾巴','检查衣服','揉鼻子','猫咪洗脸','打喷嚏']},
  困倦:{gap:7,nap:40,pool:['整理刘海','伸懒腰','揉眼睛','打哈欠','揉眼睛','打哈欠','蹲下发呆','闭眼享受','猫咪洗脸']}
}
const {sin,cos,min,max}=Math
const smooth=(x:number)=>{const a=min(1,max(0,x));return a*a*(3-2*a)}
const rest=():Behavior=>({kind:'张望' as Kind,t:0,gain:0,side:1,count:0})

// Use viewer time throughout. Browsing the references, pausing, and a
// background tab must never accumulate a burst of queued gestures.
export function companion(random=Math.random,onStart?:(cue:Cue,automatic:boolean)=>void){
  let mode:CompanionMode='安静陪伴',current=rest(),pending:Cue|undefined
  let quiet=0,delay=0,release=0,start=0
  const history=touchHistory(random)
  const profile=()=>profiles[mode==='完全静止'?'安静陪伴':mode]
  const wait=()=>profile().gap*(.86+random()*.65)
  let fadeTime=.38
  function fade(touch=false){
    if(current.gain&&!release){
      // Keep time for a landing on lateral jumps and back turns.
      const land=current.kind==='横跳躲避'||current.kind==='生闷气'||current.kind==='开心小跳'
      fadeTime=touch&&!land?.18:.38
      release=fadeTime;start=current.gain
    }
  }
  function cancel(){
    quiet=0;delay=0;pending=undefined;history.reset()
    fade()
  }
  function reset(next:CompanionMode='安静陪伴'){
    mode=next;current=rest();release=0;cancel()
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
    history.reset()
    queue(kind,kind==='调整发夹'?1:-1)
  }
  function touch(kind:Region,side:number){
    if(mode==='完全静止')return
    const next=history.next(kind,side,sleeping())
    quiet=0;delay=0
    if(next.combo==='梦中抖耳'&&current.kind==='打瞌睡'&&!release){
      // Stay asleep without replaying the nod or interrupting the closed lids.
      current={...current,...next,t:1.6}
      onStart?.(current,false)
      return
    }
    pending=next;fade(true)
  }
  function other(side:number){
    if(mode==='完全静止'||wake())return
    history.breakChain()
    const kind=history.fresh<Preview>(['歪头思考','张望','检查衣服','背手探头','挥手问候'],k=>k)
    queue(kind,side)
  }
  function tick(dt:number,auto:boolean,available:boolean,free=true){
    if(!dt)return current
    history.advance(dt)
    if(!available||mode==='完全静止')cancel()
    if(release){
      release=max(0,release-dt)
      current={...current,gain:start*smooth(release/fadeTime)}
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
        const pool:readonly Preview[]=history.affectionate?['歪头蹭手','仰头求摸','猫爪撒娇','求抱抱']:
          history.guarded?['抱胸扭头','生闷气','张望','护发']:profile().pool
        const kind=quiet>=profile().nap?'打瞌睡':history.fresh(pool,k=>k)
        // Approach the ear on the side opposite the raised star pin.
        const right=kind==='摸猫耳'||kind==='拨头发'||kind.includes('尾巴')
        const side=kind==='调整发夹'?1:right||random()<.5?-1:1
        pending={kind,side,count:0};scheduled=true
      }
    }
    if(pending){
      current={...pending,t:0,gain:0};pending=undefined;history.remember(current.kind)
      onStart?.(current,scheduled)
    }else if(!current.gain)return current
    const {kind,count}=current,t=current.t+dt,span=spans[kind]
    const gesture=kind in gestureMood
    const attack=gesture?.46:count?.16:kind==='打瞌睡'?1.6:.88
    const gain=smooth(t/attack)*smooth((span-t)/(gesture?.72:count?.55:.92))
    current=t>=span?rest():{...current,t,gain}
    if(!current.gain)delay=wait()
    return current
  }
  return {tick,preview,touch,other,wake,cancel,reset,
    select(next:CompanionMode){cancel();mode=next},
    get mode(){return mode},get sleeping(){return sleeping()},
    get active(){return !!(pending||current.gain)}}
}

// Layer onto the same face, ears and tail signals as the emotion panel.
// Hand targets are evaluated on the planted PC skeleton after chest motion.
export function accompany(e:EmotionFrame,b:Behavior){
  const {kind,side:s,t,gain:g}=b
  if(!g)return
  e.behavior=b
  const pulse=sin(t*5)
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
  }
  if(kind==='打瞌睡'){
    if(b.combo==='梦中抖耳')e.ear=s*g*.66*sin((t-1.6)*18)*smooth((2.36-t)/.55)
    return
  }
  const progress=t/spans[kind]
  const mood=b.emotion??gestureMood[kind as Gesture]
  if(mood)touchFace(e,mood,progress,g*.93)
  const beat=(center:number,width:number)=>Math.exp(-(((t-center)/width)**2))
  function wag(speed=5,range=.42){
    e.wag+=g*range*sin(t*speed);e.spring=max(e.spring,g*(.34+.25*pulse))
  }
  switch(kind){
    case '歪头蹭手':case '闭眼享受':
      e.tilt+=s*g*(.14+.085*sin(4*t));e.pitch+=g*.057*pulse;close(.91);wag(4,.32);break
    case '仰头求摸':case '求抱抱':
      e.pitch-=g*(.145+.044*pulse);e.glint=max(e.glint,.86*g);wag();break
    case '猫爪撒娇':case '捧脸摇晃':case '害羞扭动':
      if(kind==='猫爪撒娇')touchFace(e,'软萌脸',progress,.78*g*beat(1.24,.65))
      e.tilt+=.125*g*sin(4.6*t);e.pitch+=.074*g;e.ear+=.22*g*pulse;wag();break
    case '双手比心':case '击掌':case '展示衣袖':
      e.glint=max(e.glint,.84*g);e.tilt+=s*g*.084;wag(6);break
    case '向前扑':case '轻拍屏幕':case '猫爪威吓':
      if(kind==='轻拍屏幕')touchFace(e,'坏笑脸',progress,.85*g*beat(1.44,.56))
      e.pitch+=.092*g*pulse;e.spike=max(e.spike,g*.7);wag(8,.56);break
    case '做鬼脸':
      touchFace(e,'鬼脸',progress,.95*g);e.tilt+=.13*g*s;wag();break
    case '叉腰挺胸':case '背手探头':
      e.pitch-=.082*g;e.tilt+=s*g*.14*sin(2.1*t);e.lift=.58*g;wag(4);break
    case '开心小跳':case '横跳躲避':
      e.pitch+=g*(.08-.2*(beat(.84,.22)+beat(1.66,.22)));e.spring=g;wag(7,.62);break
    case '捂嘴偷笑':case '摇摆哼哼':
      e.tilt+=g*.125*sin(4.3*t);e.pitch+=.05*g*sin(t*12);wag();break
    case '抱胸扭头':case '生闷气':case '跺脚':
      e.gazeX+=s*g*(.8-1.56*smooth((t-1.52)/.45));e.pitch+=g*.058*pulse;wag(8);break
    case '护耳':case '护发':case '护尾':case '捂脸颊':case '后仰躲避':case '缩脚':
      e.pitch+=.059*g;e.tilt+=s*.051*g;e.ear+=s*g*.24;wag(8,.28);break
    case '打喷嚏':{
      const sneeze=beat(1.24,.14)
      touchFace(e,'漫画震惊脸',progress,g*beat(.85,.24))
      e.pitch+=g*(.236*sneeze-.157*beat(.95,.26));e.spike=g*sneeze
      close(beat(1.28,.29));e.spring=g*beat(1.52,.28);break
    }
    case '揉鼻子':case '揉额头':case '猫咪洗脸':
      e.pitch+=.054*g;e.tilt+=.051*g*sin(5.8*t);close(.85);wag(3,.23);break
    case '检查衣服':case '抱尾巴':case '蹲下发呆':
      e.gazeY+=.7*g;e.pitch+=.115*g;e.tilt+=.083*g*s;break
    case '竖耳转头':
      e.gazeX=s*g*.91;e.ear=-s*g*.17;e.spike=.57*g;e.lift=.5*g;break
  }
  // Keep feedback local even when the chosen full-body action is shared.
  switch(b.region){
    case '摸头':e.pitch+=.056*g;e.tilt+=s*.045*g;wag(4,.22);break
    case '摸耳朵':e.ear=s*g*(.46+.24*sin(15*t));e.gazeX=.52*s*g;break
    case '戳脸颊':
      e.tilt+=s*.095*g;e.gazeX=.76*s*g
      if(s>0)e.other=max(e.other,.75*g);else e.blink=max(e.blink,.75*g)
      if(!b.combo&&kind==='戳脸颊')touchFace(e,'鼓腮',progress,g*beat(.58,.36))
      break
    case '碰呆毛':e.spike=g*(.58+.32*pulse);e.spring=g*(.5+.5*sin(14*t));e.gazeY=-.85*g;break
    case '碰尾巴':e.gazeX=-.78*g;e.gazeY=.57*g;e.wag=g*.8*sin(t*8);e.spike=max(e.spike,.73*g);break
    case '敲额头':e.pitch-=.13*g*beat(.3,.28);e.brow+=.56*g;break
    case '点鼻尖':e.pitch-=.08*g*beat(.3,.31);e.gazeY=.58*g;close(.84*beat(.3,.24));break
    case '挠下巴':e.pitch-=.13*g;close(.74);wag(3,.25);break
    case '拨长发':e.gazeX=s*g*.72;e.tilt+=s*g*.086;break
    case '点发夹':e.gazeX=s*g*.67;e.gazeY=-.67*g;e.glint=.94*g;break
    case '碰手掌':e.gazeX=s*g*.42;e.spring=.8*g;break
    case '拍肩膀':e.gazeX=s*g*.88;e.tilt+=s*g*.11;break
    case '拉衣袖':e.gazeX=s*g*.72;e.gazeY=.69*g;break
    case '碰鞋子':e.gazeY=g;e.pitch+=.13*g;e.ear=s*.3*g;break
  }
  switch(b.combo){
    case '重启':touchFace(e,t<.66?'死机':t<2.25?'加载中':'豆豆眼',progress,g);e.spring=g*beat(2.27,.32);break
    case '晕头转向':touchFace(e,'蚊香眼',progress,g);e.tilt=.26*g*sin(8*t);break
    case '耳朵接力':
      e.ear=s*g*sin(9*t)*smooth((1.9-t)/.4);touchFace(e,'委屈',progress,g*smooth((t-1.35)/.42));break
    case '和好':touchFace(e,'幸福脸',progress,g*smooth((t-1.43)/.52));break
    case '送星星':touchFace(e,'星星眼',progress,g);e.glint=g;break
    case '超级陶醉':e.tilt+=s*.082*g;close(1);break
    case '反击':touchFace(e,'挑衅脸',progress,g*beat(1.9,.6));e.spike=g;e.ear+=g*.34*sin(13*t);break
  }
}
