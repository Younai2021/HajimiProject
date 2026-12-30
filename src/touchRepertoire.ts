import type {Reaction} from './emotion'
import type {Gesture} from './gesturesList'
import type {Preview} from './companion'

// Numbers refer to the lines in section 4 of docs/交互模式升级清单.md,
// counted continuously across sections. Keep the movement, face and line together.
export const regions=['摸头','摸耳朵','戳脸颊','碰呆毛','碰尾巴','敲额头','点鼻尖','挠下巴','拨长发','点发夹','碰手掌','拍肩膀','拉衣袖','碰鞋子'] as const
export type Region=typeof regions[number]
export type Combo='重启'|'耳朵接力'|'晕头转向'|'摸睡着'|'超级陶醉'|'藏尾巴'|'和好'|'送星星'|'喷嚏'|'梦中抖耳'|'久别重逢'|'反击'
export type Feedback='轻触'|'短音'|'说话'|'特别'
export type TouchPlan={
  region:Region,emotion:Reaction,feedback:Feedback,combo?:Combo,
  lines:readonly number[],effect:string,cat:string
}
type Choice=readonly [Preview|Region,Reaction,...number[]]
type Pool={local:Choice,actions:Choice[],rare:Choice,sounds:string[],cats:string[]}
export const pools:Record<Region,Pool>={
  摸头:{
    local:['摸头','享受',1,2,4,5],actions:[['歪头蹭手','撒娇',2,3,5],['仰头求摸','期待',3,6],['捧脸摇晃','害羞',4,5,7],['闭眼享受','陶醉',1,2,8]],
    rare:['求抱抱','撒娇',3,7,79],sounds:['purr','rumble','sigh'],cats:['purr','rumble','sweet']},
  摸耳朵:{
    local:['摸耳朵','好奇',9,11,14],actions:[['护耳','恼羞',9,11,13],['害羞扭动','害羞',10,12],['后仰躲避','惊吓',9,13],['竖耳转头','好奇',12,14]],
    rare:['猫爪撒娇','撒娇',10,12],sounds:['mew','question','long'],cats:['mew','question','sweet']},
  戳脸颊:{
    local:['戳脸颊','恼羞',21,22,24],actions:[['捂脸颊','害羞',21,24,25],['歪头蹭手','窃喜',22,23],['做鬼脸','得意',22,26],['捂嘴偷笑','窃喜',23,24,25],['抱胸扭头','嫌弃',21,24,25]],
    rare:['轻拍屏幕','得意',26],sounds:['squish','giggle'],cats:['sweet','mew','proud']},
  碰呆毛:{
    local:['碰呆毛','懵圈',15,16,18],actions:[['竖耳转头','惊吓',15,16],['背手探头','得意',17,18,19],['叉腰挺胸','得意',17,19],['后仰躲避','懵圈',15,16,20]],
    rare:['开心小跳','窃喜',18,19],sounds:['boing','squish'],cats:['startled','question','mew']},
  碰尾巴:{
    local:['碰尾巴','惊吓',27,28,29],actions:[['护尾','恼羞',29,30,31],['观察尾巴','好奇',28,29],['抱尾巴','傲娇',28,32],['后仰躲避','惊吓',27,30]],
    rare:['猫爪威吓','炸毛',27,30],sounds:['startled','protest','whine'],cats:['startled','protest','hiss']},
  敲额头:{
    local:['敲额头','委屈',33,34],actions:[['揉额头','委屈',33,34],['后仰躲避','惊吓',33,55],['轻拍屏幕','得意',35,57],['护耳','忍耐',33,34,60]],
    rare:['向前扑','得意',35],sounds:['knock','inhale'],cats:['whine','startled','question']},
  点鼻尖:{
    local:['点鼻尖','好奇',37,38],actions:[['揉鼻子','害羞',37,38],['后仰躲避','惊吓',37,55],['背手探头','期待',38,71],['捂嘴偷笑','窃喜',37,38]],
    rare:['打喷嚏','惊吓',36],sounds:['inhale','mew'],cats:['mew','question','startled']},
  挠下巴:{
    local:['挠下巴','享受',39,40],actions:[['仰头求摸','享受',2,39],['闭眼享受','陶醉',1,39,40],['歪头蹭手','撒娇',3,39],['害羞扭动','害羞',5,40]],
    rare:['猫爪撒娇','陶醉',39,40],sounds:['rumble','purr'],cats:['rumble','purr','long']},
  拨长发:{
    local:['拨长发','好奇',41,43],actions:[['护发','傲娇',42,43],['拨头发','得意',41,42],['整理刘海','害羞',41,43],['竖耳转头','好奇',41,43]],
    rare:['摇摆哼哼','窃喜',41,42,69],sounds:['silk','hum'],cats:['proud','sweet','question']},
  点发夹:{
    local:['点发夹','期待',44,45],actions:[['调整发夹','得意',44,45],['挥手问候','期待',44,45,69],['叉腰挺胸','得意',44,45,70],['双手比心','开心',44,46]],
    rare:['开心小跳','窃喜',44,46],sounds:['chime','proud'],cats:['proud','mew','sweet']},
  碰手掌:{
    local:['碰手掌','开心',47,49],actions:[['击掌','开心',47],['猫爪撒娇','撒娇',48,49],['轻拍屏幕','得意',47,48],['挥手问候','期待',49,51]],
    rare:['向前扑','窃喜',48],sounds:['pad','proud'],cats:['proud','mew','long']},
  拍肩膀:{
    local:['拍肩膀','好奇',50,51],actions:[['竖耳转头','好奇',50,51],['背手探头','心虚',50,65],['张望','懵圈',50,51],['歪头思考','好奇',51,65]],
    rare:['开心小跳','开心',51,54],sounds:['question','inhale'],cats:['question','mew','long']},
  拉衣袖:{
    local:['拉衣袖','害羞',52,53],actions:[['展示衣袖','得意',52],['检查衣服','好奇',52,53],['害羞扭动','害羞',53,55],['猫爪撒娇','窃喜',52,53],['背手探头','心虚',52,55]],
    rare:['做鬼脸','窃喜',52,53],sounds:['cloth','giggle'],cats:['sweet','question','mew']},
  碰鞋子:{
    local:['碰鞋子','惊吓',53,54],actions:[['缩脚','害羞',53,55],['跺脚','傲娇',54,60],['横跳躲避','惊吓',53,55],['开心小跳','开心',54]],
    rare:['向前扑','开心',54],sounds:['step','giggle'],cats:['startled','protest','long']}
}
const grumpy:Choice[]=[['抱胸扭头','吃醋',56,58,60],['后仰躲避','嫌弃',55,56,60],['跺脚','生气',55,59,63],
  ['生闷气','傲娇',58,63],['猫爪威吓','炸毛',57,59,60],['叉腰挺胸','得意',61,62]]
const gentle:Choice[]=[['猫爪撒娇','撒娇',3,6],['闭眼享受','陶醉',1,8],['仰头求摸','享受',2,5],['歪头蹭手','撒娇',4,7]]
export const idleLines:Partial<Record<Preview,number[]>>={
  挥手问候:[67,77,78,80],歪头思考:[65,72,73],张望:[65,74,75],整理刘海:[41,42],拨头发:[41,42],
  摸猫耳:[10,14],调整发夹:[44,45],观察尾巴:[28,29],玩尾巴:[28],伸懒腰:[67,68],揉眼睛:[68,78],打哈欠:[68,75],
  歪头蹭手:[5,7],仰头求摸:[3,6],猫爪撒娇:[48,70],捧脸摇晃:[69,70],双手比心:[67,76,79],求抱抱:[7,79],害羞扭动:[69,70],闭眼享受:[1,8],
  向前扑:[48,80],轻拍屏幕:[48,74],做鬼脸:[69,80],叉腰挺胸:[69,70,77],背手探头:[65,66,80],开心小跳:[54,67],横跳躲避:[53],捂嘴偷笑:[66,71],
  抱胸扭头:[56,58],跺脚:[63],护耳:[9,10],护尾:[30,31],捂脸颊:[21,24],后仰躲避:[55],猫爪威吓:[57],生闷气:[58,63],
  打喷嚏:[36],揉鼻子:[37,38],检查衣服:[52],抱尾巴:[28],猫咪洗脸:[69,77],摇摆哼哼:[67,71,76],蹲下发呆:[68,73,75],竖耳转头:[50,72],
  击掌:[47],展示衣袖:[52],护发:[42,43],揉额头:[33,34],缩脚:[53]
}
export const gestureMood:Record<Gesture,Reaction>={
  歪头蹭手:'撒娇',仰头求摸:'期待',猫爪撒娇:'撒娇',捧脸摇晃:'害羞',双手比心:'开心',求抱抱:'撒娇',害羞扭动:'害羞',闭眼享受:'享受',
  向前扑:'得意',轻拍屏幕:'窃喜',做鬼脸:'得意',叉腰挺胸:'得意',背手探头:'心虚',开心小跳:'开心',横跳躲避:'惊吓',捂嘴偷笑:'窃喜',
  抱胸扭头:'吃醋',跺脚:'生气',护耳:'恼羞',护尾:'炸毛',捂脸颊:'害羞',后仰躲避:'惊吓',猫爪威吓:'炸毛',生闷气:'傲娇',
  打喷嚏:'惊吓',揉鼻子:'好奇',检查衣服:'好奇',抱尾巴:'陶醉',猫咪洗脸:'享受',摇摆哼哼:'开心',蹲下发呆:'懵圈',竖耳转头:'好奇',
  击掌:'开心',展示衣袖:'窃喜',护发:'傲娇',揉额头:'委屈',缩脚:'害羞'
}

// Advance only with the viewer clock. A burst of taps replaces the pending
// gesture, but every valid hit still contributes to the shared combo history.
export function touchHistory(random:()=>number){
  let last:Region|undefined,side=0,repeat=0,alternate=0,clock=0,lastAt=0
  let calmUntil=0,angryUntil=0
  const taps:number[]=[],recent:string[]=[]
  const pick=<T>(pool:readonly T[])=>pool[Math.floor(random()*pool.length)]
  function reset(){
    last=undefined;repeat=alternate=side=clock=angryUntil=calmUntil=0
    lastAt=0;taps.length=recent.length=0
  }
  function remember(kind:string){
    recent.push(kind)
    if(recent.length>3)recent.shift()
  }
  function fresh<T>(items:readonly T[],key:(v:T)=>string){
    for(let i=0;i<recent.length;i++){
      const choices=items.filter(v=>!recent.includes(key(v),i))
      if(choices.length)return pick(choices)
    }
    return pick(items)
  }
  function next(region:Region,s:number,asleep:boolean){
    // The pin action can lift a hand for 3.2 s. Leave time to tap it
    // after it settles, without extending same-region streaks.
    const gift=last==='点发夹'&&region==='碰手掌'
    const pool=pools[region],elapsed=clock-lastAt,near=elapsed<(gift?6:3.6)
    const same=near&&region===last
    repeat=same?repeat+1:1
    alternate=same&&side!==s?alternate+1:1
    const previous=near?last:undefined
    const count=repeat
    last=region;side=s;lastAt=clock
    while(taps.length&&clock-taps[0]>1.65)taps.shift()
    taps.push(clock)
    const cat=pick(pool.cats)
    function plan(choice:Choice,feedback:Feedback,effect=pick(pool.sounds),combo?:Combo){
      const [kind,emotion,...lines]=choice
      if(['炸毛','生气','忍耐'].includes(emotion)||emotion==='恼羞'&&count>1){
        angryUntil=clock+12;calmUntil=0
      }
      if(combo&&combo!=='梦中抖耳')alternate=repeat=0
      if(combo==='反击')taps.length=0
      return {kind,region,side:s,count,emotion,feedback,effect,cat,lines,combo}
    }
    if(taps.length>=6)return plan(['猫爪威吓','炸毛',48,57],'说话','protest','反击')
    if(asleep&&region==='摸耳朵'&&count===1)return plan(['打瞌睡','困倦'],'短音','purr','梦中抖耳')
    if(asleep||elapsed>=60)
      return plan(['挥手问候','开心',77,78,80],'说话','long','久别重逢')
    if(region==='摸头'&&angryUntil>clock){
      angryUntil=0;calmUntil=clock+14
      return plan(['抱胸扭头','傲娇',64],'说话','sweet','和好')
    }
    if(region==='挠下巴'&&previous==='摸头'){
      calmUntil=clock+14
      return plan(['闭眼享受','陶醉',39,40],'短音','rumble','超级陶醉')
    }
    if(region==='碰手掌'&&previous==='点发夹')return plan(['击掌','期待',46],'说话','chime','送星星')
    if(region==='碰呆毛'&&count>=5)return plan(['蹲下发呆','懵圈',20],'说话','boing','重启')
    if(region==='摸耳朵'&&alternate>=4)return plan(['护耳','忍耐',13],'短音','protest','耳朵接力')
    if(region==='戳脸颊'&&alternate>=4)return plan(['捧脸摇晃','懵圈',25],'短音','squish','晕头转向')
    if(region==='摸头'&&count>=4){
      calmUntil=clock+15
      return plan(['打瞌睡','陶醉',8],'短音','purr','摸睡着')
    }
    if(region==='碰尾巴'&&count>=3)return plan(['护尾','炸毛',31],'短音','hiss','藏尾巴')
    if(region==='点鼻尖'&&count>=3)return plan(['打喷嚏','惊吓',36],'短音','sneeze','喷嚏')
    const affectionate=region==='摸头'||region==='挠下巴'
    const threshold=region==='碰呆毛'?5:region==='摸耳朵'||region==='戳脸颊'?4:3
    const upset=!affectionate&&(count>=threshold||angryUntil>clock&&random()<.55)
    const roll=random()
    const type:Feedback=roll<.2?'轻触':roll<.55?'短音':roll<.9?'说话':'特别'
    const choices=upset?grumpy:affectionate&&calmUntil>clock?[...pool.actions,...gentle]:pool.actions
    if(affectionate&&count>=2)calmUntil=clock+15
    if(type==='特别'&&!upset&&!recent.includes(pool.rare[0]))
      return plan(pool.rare,type,region==='点鼻尖'?'sneeze':pool.sounds[0])
    if(type==='轻触'&&!upset&&!recent.includes(region))return plan(pool.local,type)
    const choice=fresh(choices,c=>c[0])
    return plan(choice,type,upset?'protest':pick(pool.sounds))
  }
  return {next,reset,remember,fresh,breakChain(){last=undefined;lastAt=clock},advance(dt:number){clock+=dt},
    get affectionate(){return calmUntil>clock},get guarded(){return angryUntil>clock}}
}
