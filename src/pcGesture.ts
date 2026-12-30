import type {Behavior} from './companion'

type Triple=[number,number,number]
// All coordinates are in the fitted PC bind frame. X, finger spread and
// elbow pole are mirrored for the right arm before solving.
type Reach={
  wrist:Triple, fingers:Triple, curl:number,
  palm?:[number,number], pole?:Triple, anchor?:'Chest'|'Head'|'Hips',
  shape?:'heart'|'point'|'spread', weight?:number
}
export type GesturePose={
  load:number, dip:number, turn:number, lean:number, roll:number,
  // Root movement during flight, plus a single-leg lift relative to stance.
  air:number, travel:number, spin:number, step:number, shrug:number, glance:number,
  left?:Reach,right?:Reach
}
const {sin,cos,min,max,PI}=Math
function smooth(t:number){
  const u=min(1,max(0,t))
  return u*u*(3-2*u)
}
const arc=(x:number)=>max(0,1-x*x)
const wave=(x:number)=>Math.abs(x)<1?.5+.5*cos(PI*x):0

// Anticipation, ballistic flight and a soft knee compression on landing.
// The moving root translates only between toe-off and touchdown.
function hop(p:GesturePose,t:number,peak:number,width:number){
  const u=(t-peak)/width
  p.air+=.5*70*width*width*arc(u)
  p.dip+=.175*wave((t-peak+width+.135)/.135)+.144*wave((t-peak-width-.14)/.14)
  return smooth(.5+.5*u)
}

const hand=(wrist:Triple,fingers:Triple,curl=.12,extra?:Partial<Reach>):Reach=>({wrist,fingers,curl,...extra})
const open={palm:[.12,-1] as [number,number],shape:'spread' as const}
const head={anchor:'Head' as const}
function cheeks(x:number,y:number,z:number):Reach{
  return hand([x,y,z],[-.3,1,-.27],.12,{...head,palm:[.65,.65]})
}
function paw(height:number,z:number,curl:number):Reach{
  return hand([1.13,height,z],[-.19,.31,.95],curl,{palm:[.15,-1],pole:[.78,-1,.2]})
}
function fold(raised:boolean):Reach{
  return hand([-.06,raised?-2.13:-2.91,raised?1.49:1.35],[-1,.17,-.24],.23,
    {pole:[1,-.55,.09],palm:[.12,.88]})
}

export function gesturePose(b:Behavior):GesturePose|undefined{
  const {kind,t,side:s}=b
  const p:GesturePose={load:0,dip:0,turn:0,lean:0,roll:0,air:0,travel:0,spin:0,step:0,shrug:0,glance:0}
  const beat=sin(5.6*t),sway=sin(3.7*t),double=wave((t-.88)/.34)+wave((t-1.87)/.34)
  const both=(a:Reach)=>{p.left=p.right=a}
  const active=(a:Reach)=>{if(s>0)p.left=a;else p.right=a}
  switch(kind){
    case '歪头蹭手':
      p.load=s*(.44+.22*beat);p.lean=.082+.046*beat;p.roll=-s*(.068+.042*beat)
      p.turn=s*.142;p.dip=.023+.035*double
      break
    case '仰头求摸':
      p.lean=-.087;p.dip=.1*(1-double);p.shrug=.46*double
      both(hand([.95,-2.12+.35*double,1.86],[-.22,.72,.79],.28,{palm:[1,-.2]}))
      break
    case '猫爪撒娇':
      p.lean=.08;p.roll=.057*sway;p.shrug=.46
      p.left=paw(-1.72+.26*beat,1.86+.21*beat,.57+.2*beat)
      p.right=paw(-1.72-.26*beat,1.86-.21*beat,.57-.2*beat)
      // A palm tap turns the nearer paw into a little double punch.
      if(b.region==='碰手掌'){
        const fist=s>0?p.left:p.right
        fist.curl=.62+.52*double
        fist.wrist[2]+=.42*double
      }
      break
    case '捧脸摇晃':
      p.load=.42*sway;p.roll=.095*sway;p.turn=-.07*sway;p.shrug=.6
      both(cheeks(.88,-1.02,1.01))
      break
    case '双手比心':
      p.dip=.048*double;p.lean=.054
      both(hand([.585,-2.02+.075*double,1.94+.12*double],[-.27,.96,0],.26,
        {palm:[1,0],shape:'heart',pole:[1,-.44,.08]}))
      break
    case '求抱抱':
      p.lean=.163+.025*beat;p.load=.23*sway
      both(hand([1.76+.35*sway,-1.79+.12*beat,2.52],[.15,.35,1],.07,
        {palm:[1,0],pole:[.89,-.51,.37],shape:'spread'}))
      break
    case '害羞扭动':
      p.shrug=1;p.turn=.25*sway;p.roll=.058*beat;p.dip=.075;p.load=.46*sway
      both(hand([.74,-2.41,1.76],[-.49,.86,.05],.42,{palm:[.93,.25]}))
      break
    case '闭眼享受':
      p.load=.33*sway;p.lean=-.057+.02*beat;p.roll=.087*sway;p.shrug=.29+.28*beat
      break
    case '向前扑':{
      const push=smooth((t-.46)/.38)*smooth((2.17-t)/.94)
      p.dip=.21*wave((t-.42)/.4)+.12*push;p.lean=-.05+.31*push;p.roll=.037*s
      both(hand([1.26,-2.08+.73*push,1.42+1.39*push],[0,.5,.92],.42-.3*push,
        {...open,pole:[.8,-1,.3]}))
      break
    }
    case '轻拍屏幕':
      p.turn=-s*.19*double;p.lean=.087*double;p.load=s*.46
      active(hand([1.04,-1.1+.16*beat,1.56+1.27*double],[.04,.96,.36],.04,open))
      break
    case '做鬼脸':
      p.turn=s*.12;p.lean=.13;p.roll=s*.106
      active(hand([.95,-1.03+.08*beat,1.16],[-.59,.76,-.42],.86,{...head,shape:'point'}))
      break
    case '叉腰挺胸':
      p.turn=s*.12;p.load=s*.4;p.lean=-.102;p.shrug=.26
      both(hand([1.09,-3.04,.65],[-.45,-.78,.35],.2,
        {palm:[1,.22],pole:[1,.04,-.26]}))
      break
    case '背手探头':
      p.lean=.16;p.roll=s*(.14+.04*sway);p.load=-.56*s;p.turn=s*.23
      p.left=hand([.91,-3.08,-1.18],[-.93,-.19,.08],.22,
        {pole:[1,-.64,-.56],palm:[.17,.97]})
      p.right={...p.left,wrist:[.91,-3.38,-1.14]}
      break
    case '开心小跳':
    case '横跳躲避':{
      const dodge=kind==='横跳躲避',width=dodge?.135:.145
      const out=hop(p,t,.84,width),back=hop(p,t,1.66,width)
      if(dodge){
        p.travel=-s*.87*(out-back)
        p.roll=s*.106*(wave((t-.79)/.45)-wave((t-1.6)/.45))
        p.load=-s*.48*(1-2*out+back)
        both(hand([2.56,-2.4+.5*p.air,1.11],[.89,-.42,.25],.17,open))
      }else{
        const lift=wave((t-.92)/.43)+wave((t-1.74)/.43)
        both(hand([2,-1.53+2.02*lift,1.04],[.46,.96,.04],.04,open))
      }
      break
    }
    case '捂嘴偷笑':
      p.lean=.095+.026*sin(16*t);p.shrug=.38+.2*beat;p.turn=s*.17
      active(hand([.61,-1.08+.035*sin(16*t),1.38],[-.84,.81,-.33],.19,head))
      break
    case '抱胸扭头':
      p.turn=.32*s;p.lean=-.052;p.load=s*.57
      p.left=fold(s>0);p.right=fold(s<0)
      break
    case '跺脚':
      p.load=-s*.85;p.turn=.12*s
      for(const peak of [.78,1.53,2.19]){
        p.step+=.39*smooth((t-peak+.31)/.31)*smooth((peak+.139-t)/.139)
        p.dip+=.112*wave((t-peak-.24)/.165)
      }
      both(hand([1.17,-2.92+.38*p.step,.97],[-.18,-.96,.13],.93,{pole:[1,-.21,-.23]}))
      break
    case '护耳':
      p.shrug=1;p.dip=.154;p.lean=.11;p.roll=s*.046
      both(hand([1.49,.42+.063*beat,.86],[-.54,.88,-.48],.1,
        {...head,palm:[1,.44]}))
      break
    case '护尾':
      p.turn=-.54;p.lean=.102;p.dip=.12;p.load=-.53
      p.right=hand([1.53,-3.23,-1.05],[-.53,-.77,-.48],.16,
        {anchor:'Hips',pole:[.93,-.48,-.33],palm:[.31,1]})
      p.left=hand([1.09,-2.32,1.87],[.16,.83,.43],.04,open)
      break
    case '捂脸颊':
      p.shrug=.72;p.dip=.092;p.lean=.087;p.turn=.13*sway
      both(cheeks(.7,-1.12,1.12))
      break
    case '后仰躲避':
      p.load=-.63*s;p.lean=-.21;p.turn=.16*s;p.roll=.084*s;p.dip=.165
      both(hand([1.14,-1.66+.06*beat,2.06],[.13,.92,.34],.06,open))
      break
    case '猫爪威吓':
      p.dip=.19;p.lean=.151;p.turn=.13*beat
      p.left=paw(-.84+.22*beat,1.89+.48*beat,.48)
      p.right=paw(-.84-.22*beat,1.89-.48*beat,.48)
      break
    case '生闷气':{
      const out=hop(p,t,.66,.154),back=hop(p,t,2.4,.154)
      const peek=smooth((t-1.47)/.45)*(1-back)
      p.spin=s*2.29*(out-back);p.turn=-s*.58*peek;p.roll=s*.09*peek;p.glance=-s*.7*peek
      p.shrug=.56;p.left=fold(true);p.right=fold(false)
      break
    }
    case '打喷嚏':{
      const sneeze=wave((t-1.24)/.29)
      p.lean=.33*sneeze-.106*wave((t-.82)/.51);p.dip=.22*sneeze;p.shrug=.76*sneeze
      both(hand([.53,-1.24,1.43],[-.43,.84,-.34],.37,
        {...head,weight:smooth((t-.57)/.45)*smooth((2.31-t)/.78)}))
      break
    }
    case '揉鼻子':
      p.turn=-s*.095;p.lean=.079
      active(hand([.48+.116*beat,-.86+.045*cos(t*5.6),1.42],[-.69,.73,-.32],.66,head))
      break
    case '检查衣服':
      p.lean=.134;p.turn=.17*sway;p.roll=.05*sway
      both(hand([1.38+.19*double,-3.39,1.38],[-.13,-.86,.33],.22,{palm:[1,.27]}))
      break
    case '抱尾巴':
      p.load=-.5;p.turn=-.43;p.dip=.25;p.lean=.21;p.roll=.105
      p.right=hand([2.18,-3.33+.07*beat,1.86],[-.48,-.89,-.23],.36,
        {anchor:'Hips',pole:[.54,-.63,-.55],palm:[1,.1]})
      p.left=hand([-1.04,-3.61,1.78],[-.91,-.46,-.14],.24,
        {anchor:'Hips',pole:[.64,-.37,.87],palm:[.05,.83]})
      break
    case '猫咪洗脸':
      p.shrug=.36;p.turn=-s*.088;p.lean=.069
      active(hand([.64+.58*double,-1.16+1.19*double,1.54-.18*double],
        [-.37,.86,-.38],.58,{...head,palm:[.54,.84]}))
      break
    case '摇摆哼哼':
      p.load=.67*sway;p.roll=-.098*sway;p.turn=.16*beat;p.dip=.068*double
      p.left=hand([1.85,-3.36+.32*sway,1+.52*sway],[.48,-.88,.2],.33)
      p.right=hand([1.85,-3.36-.32*sway,1-.52*sway],[.48,-.88,.2],.33)
      break
    case '蹲下发呆':
      p.dip=1.41+.026*sway;p.lean=.295;p.shrug=.59
      both(hand([.84,-2.81,1.98],[-.24,-.78,.62],.24,{pole:[.7,-1,.22]}))
      break
    case '竖耳转头':
      p.turn=s*(.38+.064*beat);p.load=.53*s;p.lean=.058;p.shrug=.67
      active(hand([1.63,-.54,1.15],[-.32,.91,-.3],.18,{...head,palm:[1,.04]}))
      break
    case '击掌':
      p.turn=-s*.22;p.lean=.125*double;p.shrug=.51
      active(hand([1.48,.16+.09*beat,1.64+.59*double],[.08,.98,.13],.018,open))
      break
    case '展示衣袖':
      p.turn=-s*.19;p.load=s*.37
      active(hand([3.04,-1.58+.35*beat,1.05+.17*sway],[.87,.45,.33],.06,open))
      break
    case '护发':
      p.turn=-s*.19;p.load=s*.41;p.shrug=.32
      active(hand([1.52,-.87+.46*sway,.9],[-.43,.91,-.4],.14,{...head,palm:[1,.24]}))
      break
    case '揉额头':
      p.lean=.094;p.dip=.056
      active(hand([.6+.15*beat,-.16+.066*cos(5.6*t),1.66],[-.69,.79,-.4],.18,head))
      break
    case '缩脚':
      p.load=-.8*s;p.lean=.083;p.turn=-.15*s;p.roll=.09*s
      p.step=(.92+.09*beat)*smooth((t-.46)/.42)*smooth((2.49-t)/.5)
      both(hand([2.25,-2.66,1.32],[.58,-.63,.35],.26))
      break
    default:return
  }
  // On interruption the viewer freezes the gesture clock and fades gain.
  // A displaced stance needs a short return hop during that fade, otherwise
  // both planted soles skid across the ground. Root motion multiplies gain.
  if(!p.air&&(p.travel||p.spin)&&b.gain<1)p.air=1.24*(1-b.gain)
  return p
}
