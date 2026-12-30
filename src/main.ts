import {giftStar} from './giftStar'
import {characterCard} from './characterCard'
import {companion,accompany,previews,originalPreviews,type CompanionMode,type Preview} from './companion'
import {characterTouch} from './characterTouch'
import {meshParts} from './parts'
import {forelock,type ForelockMode} from './forelock'
import * as T from 'three'
import {trackingPanel} from './tracking/panel'
import {type HandMode,type Side} from './handGesture'
import type { EarMode } from './earGesture'
import { tailGesture,type TailMode } from './tailGesture'
import { inkPass } from './ink'
import { settingsPanel } from './settings'
import { renderPanel } from './renderPanel'
import { renderRatio } from './renderStyle'
import { stage } from './stage'
import { icon } from './icons'
import { animateSky,paintSky } from './sky'
import { photograph } from './capture'
import type { Mood } from './face'
import {expressionMenu,moodIcon} from './expressionMenu'
import {emotionRig} from './emotion'
import { pcAvatar } from './pcAvatar'
import {fullOutfit,type Outfit} from './outfit'
import { speechPlayer,interactionVoice } from './speech'
import { voiceExpression,touchEffects } from './interactionAudio'
import { naturalIdle } from './naturalIdle'
import { interactionBody } from './interactionBody'
import { shapeweld } from './shapeweld'
import {libraryExpression} from './libraryExpression'
import { clamp,closest,wrap,turnAxis,gestures,cameraBounds,cameraLens,overhead,type Shot } from './controls'

const $=<E extends HTMLElement=HTMLElement>(s:string)=>document.querySelector<E>(s)!
const all=(s:string)=>[...document.querySelectorAll<HTMLElement>(s)]
const on=(s:string,fn:()=>void)=>$(s).addEventListener('click',fn)
const pressed=(el:HTMLElement,active:boolean)=>el.setAttribute('aria-pressed',String(active))
const dark=()=>document.documentElement.classList.contains('dark')
const motion=window.matchMedia('(prefers-reduced-motion: reduce)')
const scene=$<HTMLCanvasElement>('#scene'),range=$<HTMLInputElement>('#zoom')
const gallery=$('#gallery'),dialog=$<HTMLDialogElement>('#original'),photo=$<HTMLImageElement>('#original img')
all('[data-icon]').forEach(e=>e.insertAdjacentHTML('afterbegin',icon(e.dataset.icon!)))
let timeout=0
function notify(message:string,time=2000){
  const el=$('#notice')
  clearTimeout(timeout)
  el.textContent=message
  el.hidden=false
  timeout=window.setTimeout(()=>el.hidden=true,time)
}
function changeIcon(s:string,name:string,title:string){
  const el=$(s)
  el.innerHTML=icon(name)
  el.title=title
  el.setAttribute('aria-label',title)
}
let renderer:T.WebGLRenderer|undefined
const world=new T.Scene(),camera=new T.OrthographicCamera(-2,2,2,-2,.1,65)
const ground=stage()
const outfitMenu=$('#outfit-panel')
let render:ReturnType<typeof inkPass>
const spin=new T.Group()
const gift=giftStar()
world.add(spin,gift.root)
let closeup=false,shot:Shot='head',offsetX=0,offsetY=0,topInset=0,bottomInset=0
let zoom=100,scale=100,angle=0,pitch=0,yawTarget=0,pitchTarget=0,follow=true,rotating=false
const orbit=turnAxis(),elevation=turnAxis()
const speech=speechPlayer(notify,idleVoiceFailed)
const idle=naturalIdle(speech.idle)
const bodyMotion=interactionBody()
const feedback=interactionVoice(
  ()=>!document.hidden&&gallery.hidden&&!tracking&&!paused&&!speech.playing&&available(),
  feedbackFailed,true
)
const partner=companion(Math.random,(cue,automatic)=>{
  // In interaction mode there is one automatic speech timer. Touch, the
  // greeting and an explicit preview remain immediate.
  if(interactive&&automatic&&cue.kind!=='打瞌睡'){
    if(!feedback.enabled||settings.prefs.tone!=='自动'||!idle.claimVoice())return
  }
  void feedback.react(cue,partner.mode,settings.prefs.tone,automatic&&!interactive,liveTime)
})
const cueSelect=$<HTMLSelectElement>('#companion-cue')
const companionState=$('#companion-state')
const playCue=$<HTMLButtonElement>('#companion-play')
const fullBodyCues=new Set<string>(previews.slice(originalPreviews.length))
const groups=['原有动作','撒娇','调皮','抗议','日常','部位专属']
for(const [i,label] of groups.entries()){
  const group=document.createElement('optgroup')
  group.label=label
  const start=i===0?0:originalPreviews.length+(i-1)*8
  for(const cue of previews.slice(start,start+(i===0?originalPreviews.length:8)))group.append(new Option(cue,cue))
  cueSelect.append(group)
}
const effectChoice=$<HTMLSelectElement>('#effect-choice')
for(const take of touchEffects)effectChoice.add(new Option(take.clip.file.split('/').at(-1)!.slice(0,-4),take.id))
on('#effect-play',()=>{
  if(!settings.prefs.replies){notify('请先开启动作与触摸声音');return}
  if(!available()||paused||speech.open){notify('请先回到站立姿势并继续播放');return}
  idle.interrupt()
  void feedback.audition(touchEffects[effectChoice.selectedIndex])
})
let interactive=false
const settings=settingsPanel(key=>{
  const prefs=settings.prefs
  if(key==='replies')setFeedback(prefs.replies)
  if(key==='tone')feedback.stop()
  if(key==='volume'||key==='effects')updateVolume()
  if(!interactive)return
  if(key==='mode')partner.select(prefs.mode)
  if(key==='mode'||key==='voice'||key==='interval'||key==='tone')configureIdle(true,prefs.voice)
},setLook)
const quiet=()=>idle.enabled&&partner.mode==='完全静止'
function interrupt(){
  feedback.stop()
  partner.cancel()
  idle.interrupt()
}

function feedbackFailed(){
  notify('本次声音播放失败，下次互动时会重试')
}
function setFeedback(enabled:boolean){
  if(!enabled)feedback.disable()
  else if(!feedback.enable()){feedbackFailed();return}
}
function updateVolume(){
  const level=settings.prefs.volume/100
  feedback.volume(level,settings.prefs.effects/100)
  speech.idle.volume(level)
}
if(!settings.prefs.replies)feedback.disable()
updateVolume()

function idleVoiceFailed(){
  notify('本次待机语音播放失败，下次会自动重试')
}
function configureIdle(enabled:boolean,speak:boolean){
  feedback.stop()
  if(!enabled){
    if(quiet())partner.select('安静陪伴')
    else partner.cancel()
  }
  speech.idle.configure(settings.prefs.tone,partner.mode)
  if(partner.mode==='完全静止'||settings.prefs.tone==='仅猫声')speak=false
  if(!speak)speech.idle.disable()
  idle.configure(enabled,speak?Number(settings.prefs.interval):0)
  if(speak&&!speech.idle.enable())idleVoiceFailed()
  staticView=''
  if(enabled){
    if(paused)notify('继续播放并回到站立姿势后生效')
    else if(speech.open)notify('收起配音面板后恢复自然待机')
    else if(!canIdle())notify('手动动作优先，回到站立姿势后生效')
    else if(motion.matches)notify('系统已开启减少动态效果，待机小动作已停用')
  }
}
playCue.onclick=()=>{
  if(!avatar||motion.matches||quiet())return
  if(!canIdle()||library.active||speech.playing||mood!=='微笑'){
    notify('请先结束手动动作、表情或配音，再预览待机动作')
    return
  }
  const cue=cueSelect.value as Preview
  if(inspecting)inspectBody(false)
  if(cue.includes('尾巴')||fullBodyCues.has(cue))frameModel(false)
  else if(!closeup||shot!=='upper')frameModel(true,'upper')
  if(paused)pause(false)
  feedback.stop()
  idle.interrupt()
  partner.preview(cue)
  settings.close()
  $('#settings').focus({preventScroll:true})
}
const library=shapeweld({
  selecting:interrupt,
  canSpeak:()=>!speech.open&&!speech.playing&&!tracking&&!document.hidden&&gallery.hidden,
  start(){
    if(closeup)frameModel(false)
    setAction('idle',true)
    all('[data-action]').forEach(b=>pressed(b,!library.active&&b.dataset.action==='idle'))
  },
  paused:()=>paused,pause,notify,invalidate(){staticView=''}
})
const linkButton=$('#clip-expression')
let linkExpressions=true,performExpression=libraryExpression()
linkButton.onclick=()=>{
  linkExpressions=!linkExpressions
  pressed(linkButton,linkExpressions)
  library.refit()
  staticView=''
  if(linkExpressions&&(mood!=='微笑'||emotions.active))notify('手动表情优先，选回「微笑」可恢复联动')
}
let tracking=false,trackingTime=0,restoreFrame=false
const tracker=trackingPanel(exitTracking)
let performVoice=true
on('#voice-performance',()=>{
  performVoice=!performVoice
  pressed($('#voice-performance'),performVoice)
  $('#voice-performance').textContent=performVoice?'联动':'口型'
})
function bounds(){
  if(tracking){
    const scope=tracker.scope
    const b=cameraBounds(innerWidth,innerHeight,scale*(scope==='upper'?.79:.95),scope==='full'?0:1,
      topInset,bottomInset,scope==='upper'?'upper':'head',tuft.mode==='spike')
    return {...b,shift:0}
  }
  const phone=innerWidth<=740&&(innerHeight>560||innerWidth<=innerHeight)
  const short=innerHeight<=560&&innerWidth>innerHeight
  // On narrow screens the speech player occupies the space of the camera strip.
  const linked=!popup.hidden&&popup.classList.contains('linked')
  const controls=!outfitMenu.hidden&&!phone?outfitMenu:
    !motions.hidden&&innerWidth>=1024&&!short?motions:undefined
  const beside=controls||linked&&(short||innerWidth>940)
  const extra=linked?(beside?0:Math.max(0,popup.offsetHeight-(phone?75:0))):
    !outfitMenu.hidden?(phone?Math.max(0,outfitMenu.offsetHeight-75):0):library.open&&phone?Math.min(260,innerHeight*.33)-68:
    speech.open&&!(library.open&&short)?(short?59:phone?45:116):0
  const b=cameraBounds(innerWidth,innerHeight,scale,Number(closeup),topInset,bottomInset+extra,shot,tuft.raised)
  // Reserve the platform height above the head. Keep the ground and the
  // foot close-up fixed when toggling footwear on a paused frame.
  if(!inspecting&&outfit.shoes){
    if(!closeup){
      const factor=1.047
      b.height*=factor;b.width*=factor
      b.center=-10.6+(b.center+10.6)*factor
    }else if(shot!=='shoes'){
      b.center+=.35
      b.pivot+=.35
    }
  }
  const side=beside||library.open&&!phone
  const free=beside?innerWidth-(controls??popup).offsetWidth-(short?12:Math.max(25,.033*innerWidth)):
    side?innerWidth-(short?Math.min(.45*innerWidth,285)+18:Math.max(25,.033*innerWidth)+340):innerWidth
  const margin=side&&!short?Math.min(142,innerWidth*.12):0
  // The PC clips retain flight height. Leave room above a raised hand
  // and both feet in an inverted pose, without shrinking the standing view.
  const frameId=library.playback?.id
  const framing=
    frameId==='Male_Run2Flip'?1.67:frameId==='Backflip'?1.32:
    frameId==='Dance_Disco'||frameId==='Dance_Hip_Hop'?1.2:
    frameId==='samba_dancing'||frameId==='Wave_Both_Hands'?1.15:library.framing
  const fit=(span:number)=>span*innerHeight*100/(b.height*scale*Math.max(180,free-margin))
  const factor=closeup?(controls?Math.max(1,fit(shot==='head'?3.35:6.1)):1):
    Math.max(framing,fit(action==='rest'?15.5:library.moving?10.6:7.72))
  if(factor>1){
    b.height*=factor;b.width*=factor
    if(!closeup)b.center=-4.5+(b.center+4.5)*factor+(framing>=(inspecting?1.12:1.18)?5*(framing-1):0)
  }
  return {...b,shift:(innerWidth-free-margin)*b.width/(2*innerWidth)}
}
let projection:ReturnType<typeof bounds>|undefined
let gazeX=0,gazeY=0,liveTime=0,last=performance.now()
const emotions=emotionRig()
let mood:Mood='微笑',frame=0,staticView=''
const popup=$('#expressions'),motions=$('#motions')
// Keep the original 1/2/3 shortcuts. The sign follows the nose on screen.
const views:{button:HTMLElement,yaw:number,pitch?:number}[]=[
  {button:$('[data-view="0"]'),yaw:0},
  {button:$('[data-view="1"]'),yaw:Math.PI/2},
  {button:$('[data-view="2"]'),yaw:Math.PI},
  {button:$('[data-view="left"]'),yaw:-Math.PI/4},
  {button:$('[data-view="right"]'),yaw:Math.PI/4},
  {button:$('[data-view="left90"]'),yaw:-Math.PI/2},
  {button:$('[data-view="top"]'),yaw:0,pitch:overhead}
]
// Keep only the current group in the gallery's decode queue. At full resolution
// all the drawings together would require over 250 MiB of decoded pixels.
const originals=all('#gallery img') as HTMLImageElement[]
const source=(i:number)=>originals[i].dataset.src!
characterCard(()=>source(4))
function portraits(){
  for(const holder of all('[data-thumb]')){
    if(holder.hidden||holder.parentElement!.hidden||holder.firstChild)continue
    const image=new Image()
    image.alt=''
    image.src=source(Number(holder.dataset.portrait??holder.dataset.thumb))
    holder.append(image)
  }
}
portraits()
function setMood(value:Mood,linked=false){
  mood=value
  all('[data-mood]').forEach(el=>pressed(el,el.dataset.mood===mood))
  $('#mood .ic').outerHTML=moodIcon(mood)
  if(!linked)menu.select(value)
}
let action='idle',started=0,walkTime=0,walking=0,paused=false
let resetCloth=true
let inspecting=false,pc:ReturnType<typeof pcAvatar>['pc']
let nod=0,apart=0,star=0,swept=false,wave=0,bow=0
let lastWave=0,lastBow=0,waveAt=0
let wavingOnWalk=false
let breathe=true,breathGain=Number(!motion.matches)
const inertia=$<HTMLInputElement>('#spring-gain')
const breathing=$<HTMLInputElement>('#breathing')
const breathingHint=breathing.title
let reduced=motion.matches
function markDynamics(){
  reduced=motion.matches
  breathing.checked=breathe&&!reduced
  breathing.disabled=inertia.disabled=reduced
  inertia.title=reduced?'系统已开启减少动态效果':''
  breathing.title=reduced?inertia.title:breathingHint
  $<HTMLOutputElement>('#spring-level').value=inertia.value+'%'
  staticView=''
}
on('#breathing',()=>{breathe=!breathe;markDynamics()})
inertia.oninput=markDynamics
markDynamics()
function setHair(on:boolean){
  swept=on
  pressed($('#swept'),on)
  if(paused)pause(false)
  staticView=''
}
function hairStyle(){
  if(inspecting)return
  if(closeup&&(shot==='skirt'||shot==='shoes'))frameModel(true)
  setHair(!swept)
}
on('#swept',hairStyle)
const titles:Record<string,string>={rest:'修形 T 姿',walk:'行走中',up:'抬头',down:'低头',apose:'展臂',star:'指星'}
function pause(value:boolean){
  paused=value
  library.updatePlay()
  if(paused){speech.pause();feedback.stop()}
  pressed($('#pause'),paused)
  changeIcon('#pause',paused?'play':'pause',paused?'继续动作 (P)':'暂停动作 (P)')
  $('#motion').classList.toggle('paused',paused)
  $('#motion span').textContent=paused?'已暂停':titles[action]??'动作'
}
on('#pause',()=>pause(!paused))
function motionPopup(open:boolean){
  if(open)library.show(false)
  $('#motion').setAttribute('aria-expanded',String(open))
  motions.hidden=!open
  if(open){moods(false);outfitPanel(false)}
}
function setAction(next:string,fromLibrary=false){
  interrupt()
  if(!fromLibrary)library.clear()
  lastWave=wave;lastBow=bow
  wavingOnWalk=next==='walk'&&action==='wave'
  if(next==='wave')waveAt=liveTime
  action=next
  pressed($('#body-rest'),next==='rest')
  pressed($('#body-stance'),next==='apose')
  started=liveTime
  staticView=''
  if(!walking)walkTime=0
  pause(false)
  all('[data-action]').forEach(b=>pressed(b,b.dataset.action===next||wavingOnWalk&&b.dataset.action==='wave'))
}
function perform(next:string){
  if(next==='wave'&&(action==='walk'||library.playback?.id==='Standard_Walk')){
    wavingOnWalk=true;waveAt=liveTime
    pressed($('[data-action="wave"]'),true)
    pause(false)
    notify('行走中挥手')
    return
  }
  if(next===action&&titles[next])next='idle'
  if(next==='star'){
    frameModel(false)
    view(0)
  }
  if(closeup&&next==='wave'&&shot!=='upper')frameModel(true,'upper')
  if(closeup&&(next==='walk'&&(shot==='head'||shot==='upper')||next==='apose'))frameModel(false)
  if(closeup&&next==='bow'&&shot!=='head'&&shot!=='upper')frameModel(false)
  if(closeup&&(next==='up'||next==='down')&&(shot==='skirt'||shot==='shoes'))frameModel(true)
  setAction(next)
}
function ease(time:number){
  const a=clamp(time)
  return a*a*(3-2*a)
}
all('[data-action]').forEach(b=>b.onclick=()=>perform(b.dataset.action!))
const handButtons=all('.hand-actions [data-hand]')
function handSide(b:HTMLElement){return b.parentElement!.dataset.side as Side}
function markHands(){
  for(const b of handButtons)pressed(b,pc.hands[handSide(b)].mode===b.dataset.hand)
}
for(const b of handButtons)b.onclick=()=>{
  if(!pc)return
  if(closeup)frameModel(false)
  interrupt()
  pc.hands[handSide(b)].play(b.dataset.hand as HandMode)
  markHands()
  staticView=''
  pause(false)
}
const earButtons=all('#ear-actions [data-ear]')
function markEars(){
  earButtons.forEach(b=>pressed(b,b.dataset.ear===avatar.ears.mode))
}
for(const button of earButtons)button.onclick=()=>{
  if(!avatar)return
  const next=button.dataset.ear as EarMode
  if(next!=='auto'){
    if(closeup&&shot!=='head')frameModel(true)
    if(inspecting&&$('#show-ears').getAttribute('aria-pressed')!=='true'){
      pressed($('#show-ears'),true)
      refreshBody()
    }
  }
  interrupt()
  avatar.ears.play(next)
  markEars()
  staticView=''
  pause(false)
  motionPopup(false)
  $('#motion').focus({preventScroll:true})
}
let tuft:ReturnType<typeof forelock>
const tuftButtons=all('#forelock-actions [data-forelock]')
function selectTuft(mode:ForelockMode){
  tuft.play(mode)
  tuftButtons.forEach(b=>pressed(b,b.dataset.forelock===mode))
  staticView=''
}
for(const button of tuftButtons)button.onclick=()=>{
  if(!avatar)return
  if(inspecting)inspectBody(false)
  if(closeup&&shot!=='head')frameModel(true)
  selectTuft(button.dataset.forelock as ForelockMode)
  pause(false)
  motionPopup(false)
  $('#motion').focus({preventScroll:true})
}
function resetTuft(){selectTuft(motion.matches?'still':'natural')}
let tail:ReturnType<typeof tailGesture>
const tailButtons=all('#tail-actions [data-tail]')
function markTail(mode:TailMode){
  tailButtons.forEach(b=>pressed(b,b.dataset.tail===mode))
}
for(const button of tailButtons)button.onclick=()=>{
  if(!tail)return
  const next=button.dataset.tail as TailMode
  if(next!=='natural'){
    if(closeup)frameModel(false)
    if(inspecting&&$('#show-tail').getAttribute('aria-pressed')!=='true'){
      pressed($('#show-tail'),true)
      refreshBody()
    }
  }
  interrupt()
  tail.play(next)
  markTail(next)
  pause(false)
  motionPopup(false)
  $('#motion').focus({preventScroll:true})
}
on('#motion',()=>motionPopup($('#motions').hidden))
function libraryPanel(open:boolean){
  if(open){
    motionPopup(false);moods(false);outfitPanel(false)
    if(closeup)frameModel(false)
  }
  library.show(open)
}
on('#library',()=>libraryPanel(!library.open))
function moods(open:boolean){
  if(open){motionPopup(false);outfitPanel(false);library.show(false)}
  $('#mood').setAttribute('aria-expanded',String(open))
  popup.hidden=!open
}
function prepareExpression(){
  // Clay inspection has no skin map for the painted lids, blush or tears.
  if(inspecting){
    inspectBody(false)
    frameModel(true)
    view(0)
  }else if(closeup&&(shot==='shoes'||shot==='skirt'))frameModel(true)
  if(paused)pause(false)
  interrupt()
}
const menu=expressionMenu(popup,value=>{
  prepareExpression()
  emotions.stop()
  setMood(value);moods(false);$('#mood').focus({preventScroll:true})
},emotions,()=>{
  prepareExpression()
  setMood('微笑',true)
  staticView=''
})
menu.reduced(motion.matches)
setMood('微笑')
on('#mood',()=>moods(popup.hidden))
const outfit:Outfit={...fullOutfit}
function outfitPanel(open:boolean){
  if(open){moods(false);motionPopup(false);library.show(false)}
  $('#outfit').setAttribute('aria-expanded',String(open))
  outfitMenu.hidden=!open
}
on('#outfit',()=>outfitPanel(outfitMenu.hidden))
on('#outfit-close',()=>{
  outfitPanel(false)
  $('#outfit').focus({preventScroll:true})
})
for(const b of all('[data-garment]'))b.onclick=()=>{
  if(inspecting||!avatar)return
  const item=b.dataset.garment as keyof Outfit
  outfit[item]=!outfit[item]
  b.setAttribute('aria-checked',String(outfit[item]))
  refreshBody()
}
document.addEventListener('pointerdown',e=>{
  const target=e.target as Element
  if(!target.closest('#mood,#expressions,#motion,#motions')){moods(false);motionPopup(false)}
  if(!target.closest('#outfit,#outfit-panel'))outfitPanel(false)
})
function loadGallery(collection?:string){
  for(const image of originals){
    const card=image.parentElement!
    card.hidden=card.dataset.set!==collection
    if(card.hidden)image.removeAttribute('src')
    else if(!image.hasAttribute('src'))image.src=image.dataset.src!
  }
}
function references(collection:string,focusCard?:HTMLElement){
  all('#extra button').forEach(b=>pressed(b,b.dataset.set===collection))
  loadGallery(collection)
  const first=$('#gallery button:not([hidden])')
  const card=focusCard??(collection==='head'?$('[data-original="4"]'):first)
  card.scrollIntoView({block:'nearest',inline:'center'})
}
all('#extra button').forEach(b=>b.onclick=()=>references(b.dataset.set!))
function openReferences(){
  // Use the matching original on the phone carousel, including detail cameras.
  const thumb=document.querySelector<HTMLElement>('#angles button[aria-pressed=true]:not([hidden]) [data-thumb]:not([hidden])')
  const detail=shot==='skirt'?12:shot==='shoes'?13:undefined
  const expression=mood==='闭眼'?8:mood==='开心'?9:mood==='轻声哦'?10:undefined
  const view=thumb?.dataset.thumb
  const pose=action==='star'?15:action==='up'?18:action==='down'?17:action==='apose'?24:undefined
  const rear=pitch>.94?25:Math.abs(wrap(angle+3*Math.PI/4))<.18?22:view==='16'?16:undefined
  const hair=swept?(view==='6'?20:19):undefined
  const headRef=view&&view!=='4'?view:expression??4
  const current=closeup?(detail??rear??pose??hair??(shot==='upper'?11:headRef)):(pose??view??0)
  const card=$('[data-original="'+current+'"]')
  references(card.dataset.set!,card)
}
function markView(){
  const model=gallery.hidden&&!tracking
  pressed($('#interaction-mode'),model&&interactive)
  pressed($('#body-mode'),model&&inspecting)
  pressed($('#preview'),model&&!interactive&&!closeup&&!inspecting)
  pressed($('#closeup'),model&&!interactive&&closeup)
  pressed($('#refs'),!gallery.hidden)
}
function setMode(refs:boolean){
  if(refs)library.show(false)
  if(refs){library.silence();interrupt();speech.show(false)}
  // A gesture can reframe the model without leaving the current view.
  if(refs||!gallery.hidden)motionPopup(false)
  const entering=refs&&gallery.hidden
  if(!refs&&!gallery.hidden)loadGallery()
  gallery.hidden=!refs
  $('#extra').hidden=!refs
  document.body.classList.toggle('archive',refs)
  if(entering)openReferences()
  markView()
  moods(false)
  outfitPanel(false)
  if(!refs)resume()
  else {cancelAnimationFrame(frame);frame=0}
}
function frameModel(detail:boolean,part:Shot='head'){
  if(detail)library.show(false)
  const resetAngle=shot!=='head'||part!=='head'||pitchTarget>.52
  shot=part
  closeup=detail
  document.body.classList.toggle('detail',detail)
  scene.dataset.shot=detail?part:'full'
  $('#shots').hidden=!detail
  all('[data-frame]').forEach(b=>pressed(b,b.dataset.frame===part))
  for(const v of views.slice(3))v.button.hidden=!detail
  $('#angles .front').hidden=detail
  $('#angles .side').hidden=detail
  $('#angles .back').hidden=detail
  all('#angles [data-view="0"] .head,#angles [data-view="1"] .head,#angles .rear').forEach(el=>el.hidden=!detail)
  if(!tracking)portraits()
  $('#side-label').textContent=detail?'右 90°':'侧面'
  views[1].button.setAttribute('aria-label',detail?'鼻尖朝画面右 90°':'侧面')
  views[1].button.title=detail?'鼻尖朝画面右 90° (2)':'侧面 (2)'
  if(resetAngle){
    auto(false)
    yawTarget=closest(angle,part==='shoes'?Math.PI/4:0)
    pitchTarget=part==='shoes'?.265:0
  }
  setZoom(100)
  offsetX=offsetY=0
  setMode(false)
}
function refreshBody(){
  const enabled=(key:string)=>$(key).getAttribute('aria-pressed')==='true'
  tail.restore()
  avatar.display(inspecting,{ears:enabled('#show-ears'),tail:enabled('#show-tail'),outfit})
  $('[data-frame="shoes"]').textContent=inspecting||!outfit.shoes?'足部':'鞋履'
  library.refit()
  staticView=''
}
function inspectBody(enabled:boolean){
  if(enabled)leaveInteraction()
  inspecting=enabled
  document.body.classList.toggle('inspecting',enabled)
  pressed($('#body-preview'),enabled)
  markView()
  $('#body-tools').hidden=!enabled
  $<HTMLButtonElement>('#swept').disabled=enabled
  $('[data-frame="skirt"]').textContent=enabled?'髋膝':'裙饰'
  $('#outfit').hidden=enabled
  if(enabled)outfitPanel(false)
  refreshBody()
}
// Keep the ordinary animation clock, clip cursor, expression and idle schedule
// untouched. Only the camera and inspection UI need to be switched back.
let restoreView:(()=>void)|undefined
function enterTracking(){
  if(!renderer||!avatar||tracking)return
  const saved={inspecting,closeup,shot,angle,pitch,yawTarget,pitchTarget,zoom,scale,
    offsetX,offsetY,rotating,library:library.open,refs:!gallery.hidden}
  restoreView=()=>{
    if(saved.inspecting)inspectBody(true)
    frameModel(saved.closeup,saved.shot)
    auto(saved.rotating)
    yawTarget=closest(angle,saved.yawTarget);pitchTarget=saved.pitchTarget
    setZoom(saved.zoom);offsetX=saved.offsetX;offsetY=saved.offsetY
    if(motion.matches){angle=saved.angle;pitch=saved.pitch;scale=saved.scale}
    if(saved.library)library.show(true)
    if(saved.refs)setMode(true)
  }
  library.silence()
  interrupt()
  speech.pause()
  tracking=true;trackingTime=liveTime
  document.body.classList.add('tracking')
  if(inspecting)inspectBody(false)
  frameModel(true,'head')
  pressed($('#closeup'),false);pressed($('#tracking'),true)
  auto(false);view(0)
  tracker.open()
}
function exitTracking(){
  if(!tracking)return
  tracker.close()
  tracking=false;restoreFrame=true;staticView=''
  document.body.classList.remove('tracking')
  pressed($('#tracking'),false)
  restoreView?.();restoreView=undefined
}
let previousMode:CompanionMode|undefined
function leaveInteraction(){
  if(!interactive||!previousMode)return
  interactive=false
  configureIdle(false,false)
  partner.select(previousMode)
  previousMode=undefined
  markView()
}
function enterInteraction(){
  previousMode=partner.mode
  interactive=true
  if(inspecting)inspectBody(false)
  library.show(false)
  speech.show(false)
  setAction('idle')
  frameModel(false)
  view(0)
  pc.hands.reset();markHands()
  avatar.ears.reset();markEars()
  tail.reset();markTail('natural')
  emotions.reset();setMood('微笑')
  wavingOnWalk=false
  lastWave=lastBow=nod=apart=star=walking=wave=bow=0
  const prefs=settings.prefs
  partner.reset(prefs.mode)
  configureIdle(true,prefs.voice)
  setFeedback(prefs.replies)
  if(!motion.matches&&!quiet())partner.preview('挥手问候')
}
on('#interaction-mode',()=>{
  if(interactive){leaveInteraction();frameModel(false)}
  else enterInteraction()
})
for(const b of all('nav button:not(#interaction-mode)'))b.addEventListener('click',leaveInteraction,true)
on('#tracking',()=>tracking?exitTracking():enterTracking())
for(const b of all('nav button:not(#tracking)'))b.addEventListener('click',exitTracking,true)
window.addEventListener('pagehide',tracker.stop)
on('#preview',()=>{
  if(inspecting)inspectBody(false)
  if(!gallery.hidden&&!closeup)setMode(false)
  else frameModel(false)
})
on('#body-mode',()=>{
  settings.close()
  exitTracking()
  inspectBody(!inspecting)
  frameModel(false)
  scene.focus({preventScroll:true})
})
on('#body-preview',()=>{inspectBody(!inspecting)})
for(const key of ['#show-ears','#show-tail'])on(key,()=>{
  pressed($(key),$(key).getAttribute('aria-pressed')!=='true')
  refreshBody()
})
on('#body-stance',()=>{
  frameModel(false);view(0)
  setAction(action==='apose'?'idle':'apose')
})
on('#body-rest',()=>{
  frameModel(false);view(0)
  setAction(action==='rest'?'idle':'rest')
})
on('#body-sit',()=>{
  frameModel(false);view(1)
  library.playClip('Sit_Down')
})
on('#body-star',()=>{
  frameModel(false);view(5)
  setAction('star')
})
on('#closeup',()=>!gallery.hidden&&closeup?setMode(false):frameModel(true))
on('#refs',()=>{
  settings.close()
  leaveInteraction()
  exitTracking()
  setMode(true)
})
function voicePanel(open:boolean){
  if(open)library.show(false)
  moods(false);motionPopup(false);outfitPanel(false)
  if(open&&!library.active&&action!=='walk'&&(!closeup||shot==='skirt'||shot==='shoes')){
    frameModel(true)
    view(0)
  }
  if(open){library.silence();interrupt()}
  speech.show(open)
  staticView=''
}
on('#voice',()=>voicePanel(!speech.open))
all('[data-frame]').forEach(b=>b.onclick=()=>{
  const part=b.dataset.frame as Shot
  frameModel(true,part)
  if(part==='upper'&&!inspecting&&!library.active&&action!=='star'&&action!=='up'&&action!=='down')setAction('wave')
  else if(part==='head'&&action==='wave')setAction('idle')
})

// Full-resolution reference viewer with pinch, pan and keyboard controls.
let index=0,k=1,x=0,y=0
function pan(amount:number){
  k=clamp(amount,1,5)
  const fit=Math.min(innerWidth/(photo.naturalWidth||1),innerHeight/(photo.naturalHeight||1))
  const mx=Math.max(0,(photo.naturalWidth*fit*k-innerWidth)/2)
  const my=Math.max(0,(photo.naturalHeight*fit*k-innerHeight)/2)
  x=clamp(x,-mx,mx);y=clamp(y,-my,my)
  photo.style.transform='translate('+x+'px,'+y+'px) scale('+k+')'
  $('#actual').textContent=photo.alt+' '+Math.round(k*100)+'%'
}
function show(i:number){
  index=(i+originals.length)%originals.length
  photo.src=source(index)
  photo.onload=()=>pan(k)
  photo.alt=originals[index].alt
  if(!dialog.open)dialog.showModal()
  pan(1)
}
originals.forEach((img,i)=>img.parentElement!.onclick=()=>show(i))
on('#prev',()=>show(index-1))
on('#next',()=>show(index+1))
on('#close',()=>dialog.close())
dialog.addEventListener('close',()=>{
  photo.removeAttribute('src')
  if(gallery.hidden)return
  const card=originals[index].parentElement!
  references(card.dataset.set!,card)
  card.focus({preventScroll:true})
})
on('#larger',()=>pan(k+.5));on('#smaller',()=>pan(k-.5));on('#actual',()=>pan(1))
gestures(photo,(dx,dy)=>{x+=dx;y+=dy;pan(k)},factor=>pan(k*factor),()=>pan(k===1?2:1))

function setZoom(n:number){
  zoom=clamp(n,70,180)
  range.value=String(Math.round(zoom))
  range.style.setProperty('--progress',(zoom-70)/1.1+'%')
  $('#percent').textContent=range.value+'%'
  if(motion.matches)scale=zoom
}
function auto(value:boolean){
  rotating=value
  pressed($('#turn'),value)
}
function view(i:number){
  moods(false)
  auto(false)
  if((i>=3&&!closeup&&(!inspecting||views[i].pitch))||(views[i].pitch&&shot!=='head'))frameModel(true)
  yawTarget=closest(angle,views[i].yaw)
  pitchTarget=views[i].pitch??0
  if(motion.matches){angle=yawTarget;pitch=pitchTarget}
}
function home(){
  leaveInteraction()
  bodyMotion.reset()
  resetCloth=true
  performExpression=libraryExpression()
  linkExpressions=true;pressed(linkButton,true)
  feedback.stop()
  partner.reset();cueSelect.selectedIndex=0
  idle.reset();speech.idle.disable();staticView=''
  library.show(false);library.clear();library.resetSound()
  speech.show(false)
  view(0);frameModel(false)
  gazeX=gazeY=0
  pc.hands.reset();markHands()
  resetTuft()
  breathe=true;breathGain=Number(!motion.matches);inertia.value='100';markDynamics()
  avatar.ears.reset();markEars()
  tail.reset();markTail('natural')
  emotions.reset();menu.reset()
  nod=apart=star=walking=wave=bow=0
  setAction('idle');setHair(false);setMood('微笑')
}
function move(dx:number,dy:number){
  auto(false)
  yawTarget+=dx
  pitchTarget=clamp(pitchTarget+dy,-.52,closeup&&shot==='head'?1.35:.52)
}
function setLook(toggle:boolean){
  follow=settings.look.checked=toggle;gazeX=gazeY=0
  pressed($('#look'),follow)
}
views.forEach(({button},i)=>button.onclick=()=>view(i))
range.oninput=()=>setZoom(Number(range.value))
on('#zoom-in',()=>setZoom(zoom+10));on('#zoom-out',()=>setZoom(zoom-10))
on('#home',home)
on('#turn',()=>auto(!rotating))
on('#look',()=>setLook(!follow))
on('#night',()=>{
  const toNight=!dark()
  document.documentElement.classList.toggle('dark',toNight)
  avatar?.style.night(toNight)
  changeIcon('#night',toNight?'sun':'moon',toNight?'切换日景':'切换夜景')
  resize()
})
on('#screen',async()=>{
  try{
    if(document.fullscreenElement)await document.exitFullscreen()
    else await document.documentElement.requestFullscreen()
  }catch{notify('请使用浏览器的全屏功能')}
})
if(!document.fullscreenEnabled)$('#screen').hidden=true
document.addEventListener('fullscreenchange',()=>changeIcon('#screen',document.fullscreenElement?'shrink':'expand',document.fullscreenElement?'退出全屏':'全屏'))
let saving=false
async function savePhoto(cutout:boolean){
  if(!renderer||saving||!gallery.hidden)return
  saving=true
  try{
    await photograph(renderer,camera,render,dark(),cutout)
  }catch(error){
    console.error(error)
    notify('截图未保存，请稍后重试')
  }finally{saving=false}
}
$('#shot').addEventListener('click',e=>savePhoto(e.shiftKey))
let shifting=false,firstDrag=false
scene.addEventListener('pointerdown',e=>{
  feedback.unlock()
  speech.idle.unlock()
  shifting=e.shiftKey
  firstDrag=true
})
let pick:ReturnType<typeof characterTouch>
const sight=new T.Vector3()
function available(ready=canIdle()){
  return ready&&!inspecting&&mood==='微笑'&&!motion.matches&&!quiet()
}
function tap(x:number,y:number){
  if(tracking||paused||shifting||!available()||(interactive&&!settings.prefs.touch))return
  const hit=pick(camera,x/innerWidth*2-1,1-y/innerHeight*2,interactive)
  if(!hit)return
  feedback.stop()
  idle.interrupt()
  if(hit.region==='其他部位')partner.other(hit.side)
  else partner.touch(hit.region,hit.side)
}
const dragging=gestures(scene,(dx,dy)=>{
  if(shifting){
    const {height}=projection??bounds()
    offsetX=clamp(offsetX-dx*height/innerHeight,-3,3)
    offsetY=clamp(offsetY+dy*height/innerHeight,-10,6)
    return
  }
  if(firstDrag){
    yawTarget=angle
    pitchTarget=pitch
    firstDrag=false
  }
  const size=Math.min(innerWidth,innerHeight)
  move(dx*4.9/size,dy*2.5/size)
},factor=>setZoom(zoom*factor),tap)
scene.addEventListener('pointermove',e=>{
  if(tracking||dragging()||rotating||paused||e.pointerType==='touch')return
  if(!interactive&&available()&&(e.movementX||e.movementY))partner.wake()
  if(!follow||quiet())return
  // The face can be off centre after panning or opening a side panel.
  // Project a point on the head pivot axis, independent of the eye turn.
  if(!pc)return
  sight.set(0,-.14,.08).applyMatrix4(pc.head).applyMatrix4(avatar.model.matrixWorld).project(camera)
  gazeX=clamp(e.clientX/innerWidth*2-1-sight.x,-1,1)
  gazeY=clamp(e.clientY/innerHeight*2-1+sight.y,-1,1)
})
scene.addEventListener('pointerleave',()=>{if(!tracking&&!dragging())gazeX=gazeY=0})
document.addEventListener('keydown',e=>{
  if(e.metaKey||e.ctrlKey||e.altKey||(e.target instanceof HTMLInputElement&&e.key.startsWith('Arrow')))return
  if(e.target instanceof HTMLSelectElement&&!['v','V','l','L','p','P','Escape'].includes(e.key))return
  if(dialog.open){
    switch(e.key){
      case 'ArrowLeft':show(index-1);break
      case 'ArrowRight':show(index+1);break
      case '+':case '=':pan(k+.5);break
      case '-':pan(k-.5);break
      case '0':pan(1);break
      default:return
    }
    e.preventDefault()
    return
  }
  if(!gallery.hidden)return
  if(tracking){
    if(e.key==='Escape'){exitTracking();e.preventDefault();return}
    if(!['ArrowLeft','ArrowRight','ArrowDown','ArrowUp','+','=','-','s','S'].includes(e.key))return
  }
  switch(e.key){
    case 'ArrowLeft':move(-.24,0);break
    case 'ArrowRight':move(.24,0);break
    case 'ArrowUp':move(0,-.12);break
    case 'ArrowDown':move(0,.12);break
    case '1':case '2':case '3':case '4':case '5':case '6':view(+e.key-1);break
    case '9':view(6);break
    case '7':case '8':
      if(!closeup||shot!=='head')frameModel(true)
      auto(false)
      yawTarget=closest(angle,(e.key==='7'?-1:1)*Math.PI*.75)
      pitchTarget=0
      if(motion.matches){angle=yawTarget;pitch=0}
      break
    case 'r':case 'R':case '0':home();break
    case '+':case '=':setZoom(zoom+10);break
    case '-':setZoom(zoom-10);break
    case 's':case 'S':if(!e.repeat)savePhoto(e.shiftKey);break
    case 'w':case 'W':perform('wave');break
    case 'b':case 'B':perform('bow');break
    case 'g':case 'G':if(!e.repeat)perform('walk');break
    case 'u':case 'U':if(!e.repeat)perform('up');break
    case 'd':case 'D':if(!e.repeat)perform('down');break
    case 'i':case 'I':if(!e.repeat)perform('star');break
    case 'a':case 'A':if(!e.repeat)perform('apose');break
    case 'h':case 'H':if(!e.repeat)hairStyle();break
    case 'p':case 'P':
      if(!e.repeat){
        if(library.active)library.togglePlay()
        else pause(!paused)
      }
      break
    case 't':case 'T':if(!e.repeat)$('#body-preview').click();break
    case 'l':case 'L':if(!e.repeat)libraryPanel(!library.open);break
    case 'v':case 'V':
      if(!e.repeat){
        if(!speech.open)voicePanel(true)
        speech.toggle()
      }
      break
    case 'f':case 'F':leaveInteraction();frameModel(!closeup);break
    case 'Escape':
      if(!outfitMenu.hidden){outfitPanel(false);$('#outfit').focus({preventScroll:true})}
      else if(!popup.hidden||!$('#motions').hidden){moods(false);motionPopup(false)}
      else if(library.open){libraryPanel(false);$('#library').focus({preventScroll:true})}
      else if(speech.open){voicePanel(false);$('#voice').focus({preventScroll:true})}
      break
    default:return
  }
  e.preventDefault()
})
const picture=renderPanel(resized=>{
  staticView=''
  if(resized)resizeBuffers()
  resume()
})
function resizeBuffers(){
  const ratio=renderRatio(avatar?.style.mode??'art',innerWidth,innerHeight,devicePixelRatio)
  paintSky(innerWidth,innerHeight,ratio,dark())
  renderer?.setPixelRatio(ratio)
  renderer?.setSize(innerWidth,innerHeight,false)
}
function resize(){
  const root=getComputedStyle(document.documentElement)
  topInset=parseFloat(root.getPropertyValue('--safe-top'))||0
  bottomInset=parseFloat(root.getPropertyValue('--safe-bottom'))||0
  projection=undefined
  staticView=''
  resizeBuffers()
  if(dialog.open)pan(k)
}
window.addEventListener('resize',resize)

let avatar:ReturnType<typeof pcAvatar>,active=-1
function canIdle(){
  return action==='idle'&&!emotions.active&&!library.moving&&!speech.open&&
    !wave&&!bow&&!walking&&!nod&&!apart&&!star&&!avatar.ears.active&&!tail.active&&
    !pc.hands.moving&&pc.hands.L.mode==='natural'&&pc.hands.R.mode==='natural'
}
function display(t:number){
  frame=0
  if(!renderer||!gallery.hidden||document.hidden)return
  // Read the same preference for the controls and the pose, including
  // changes made while the offline viewer was in a background tab.
  if(reduced!==motion.matches){markDynamics();menu.reduced(reduced)}
  const clock=Math.max(0,(t-last)/1000),dt=Math.min(clock,.045)
  last=t
  if(!tracking&&!paused)liveTime+=dt
  if(!paused&&!motion.matches&&!quiet())animateSky(dt)
  if(rotating)yawTarget+=dt*.525
  const rate=motion.matches?1:1-Math.exp(-dt*(dragging()?26:8.6))
  const drag=dragging()&&!shifting&&!firstDrag
  const direct=motion.matches||drag
  angle=orbit(angle,drag?angle+(yawTarget-angle)*rate:yawTarget,dt,direct)
  pitch=elevation(pitch,drag?pitch+(pitchTarget-pitch)*rate:pitchTarget,dt,direct)
  scale+=(zoom-scale)*rate
  const target=bounds()
  projection??=target
  for(const key of ['height','width','center','pivot','shift'] as const)
    projection[key]+=(target[key]-projection[key])*rate
  const {height,width,center,pivot}=projection
  camera.position.x=offsetX+projection.shift
  camera.position.y=offsetY
  spin.position.y=pivot*(1-Math.cos(pitch))
  spin.position.z=-pivot*Math.sin(pitch)
  camera.top=center+height/2;camera.bottom=center-height/2
  camera.left=-width/2;camera.right=width/2
  cameraLens(camera)
  const current=views.findIndex(({yaw,pitch:elevation})=>Math.abs(wrap(angle-yaw))<.16&&
    (elevation?Math.abs(elevation-pitch)<.24:pitch<=.88))
  if(active!==current){
    active=current
    views.forEach(({button},i)=>pressed(button,i===active))
  }
  spin.rotation.set(pitch,angle,0,'XYZ')
  if(tracking){
    gift.root.visible=false
    tuft.update(dt)
    frame=requestAnimationFrame(display)
    trackingTime+=dt
    const input=tracker.sample(performance.now(),dt)
    avatar.track(input,trackingTime,dt,!motion.matches,tracker.body(performance.now(),dt))
    ground.update(pitch,pivot,pc)
    render()
    return
  }
  const dtPose=paused?0:dt
  // Read a single time for both the expression and the baked skeleton.
  // The library consumes its seek/dirty flags when advancing the clock.
  const seek=library.seeking,dirty=library.dirty,advance=!paused||dirty||restoreFrame
  if(advance)library.after(dtPose)
  const selected=library.playback
  const automatic=idle.enabled&&!quiet()
  const ready=canIdle()
  if(feedback.busy&&(!available(ready)||paused||speech.playing))feedback.stop()
  const behavior=partner.tick(dtPose,automatic,available(ready),!idle.moving&&!speech.idle.busy&&!feedback.busy)
  const manual=!ready||speech.playing||mood!=='微笑'
  const frozen=quiet()&&ready&&!speech.playing&&!partner.active
  const live=!motion.matches&&!frozen
  const state=paused?'已暂停':motion.matches?'系统已减少动态效果':manual?'手动控制中':
    behavior.gain?(behavior.combo??behavior.kind)+(behavior.count>1?' × '+behavior.count:''):quiet()?'已静止':
    automatic?'自然待机中':'轻触头发、耳朵或脸颊'
  if(companionState.textContent!==state)companionState.textContent=state
  const blocked=motion.matches||quiet()
  if(playCue.disabled!==blocked)playCue.disabled=blocked
  const linked=emotions.first
  const emotion=emotions.step(dtPose,live,menu.micro)
  const manualFace=mood!=='微笑'||emotions.active
  emotion.snap=!!selected&&(seek||paused&&(dirty||restoreFrame))
  performExpression(emotion,linkExpressions&&!manualFace?selected:undefined,dtPose,emotion.snap||manualFace||!live)
  if(selected&&!manualFace&&!live){
    emotion.ear=emotion.spring=emotion.spike=emotion.wag=emotion.lift=0
  }
  if(behavior.gain&&live){
    const gain=behavior.gain*(1-emotion.amount)
    if(gain>0)accompany(emotion,{...behavior,gain})
  }
  if(linked&&!emotions.first){
    setMood('微笑',true)
    menu.refresh()
    staticView=''
  }
  void feedback.advance(behavior.t)
  const utterance=speech.sample()??feedback.sample()
  if(utterance&&performVoice&&live&&!manualFace&&!library.active&&['idle','walk','wave'].includes(action))
    voiceExpression(emotion,utterance.clip,utterance.ms,utterance.id,utterance.levels)
  tuft.update(frozen?0:dtPose,emotion)
  const followNow=Number(follow&&!quiet())*(1-behavior.gain)
  const phase=liveTime-started
  const release=1-ease(phase/.44)
  const wavePhase=liveTime-waveAt
  if(wavingOnWalk&&wavePhase>=3.3){
    wavingOnWalk=false
    pressed($('[data-action="wave"]'),false)
  }
  wave=wavingOnWalk?ease(wavePhase/.52)*ease((3.3-wavePhase)/.66):
    action==='wave'?(lastWave+(1-lastWave)*ease(phase/.62))*ease((3.3-phase)/.66):lastWave*release
  bow=action==='bow'?(lastBow+(1-lastBow)*ease(phase/.87))*ease((2.4-phase)/1.04):lastBow*release
  if((action==='wave'&&phase>3.3)||(action==='bow'&&phase>2.4))setAction('idle')
  // Reuse the composited WebGL frame when motion has stopped. Keep polling
  // the camera so drag, zoom and screenshots work on a paused pose.
  const idlePose=idle.tick(dtPose,ready&&!quiet()&&!inspecting&&mood==='微笑',motion.matches,clock,partner.active||feedback.busy)
  // Head controls and the A pose still use the standing clip. Give a
  // free foot time to land before returning the stance to that clip.
  if(!live||inspecting||selected||!['idle','up','down','apose'].includes(action))bodyMotion.reset()
  const body=bodyMotion.step(dtPose,(interactive||!!emotion.behavior&&fullBodyCues.has(emotion.behavior.kind))&&available(ready)&&!selected?partner.mode:undefined,
    idlePose,emotion.behavior,gazeX*followNow,performVoice?utterance:undefined)
  const still=!speech.playing&&!feedback.busy&&!dirty&&(paused||frozen||(motion.matches&&!emotions.active&&!tuft.moving&&!pc.hands.moving&&!avatar.ears.active&&!tail.active&&!library.moving&&action!=='walk'&&action!=='wave'&&action!=='bow'&&!wave&&!bow&&!walking))
  let viewKey=''
  if(still){
    const coords=[angle,pitch,height,width,center,pivot,projection.shift,offsetX,offsetY]
    if(!paused)coords.push(gazeX*followNow,gazeY*followNow)
    viewKey=(paused?'pause':mood+action+swept)+coords.map(n=>n.toFixed(5)).join(',')+'|'+(utterance?.key??'')
  }
  frame=requestAnimationFrame(display)
  if(still&&staticView===viewKey)return
  staticView=viewKey
  if(avatar.stars)avatar.stars.visible=!closeup&&!inspecting
  if(advance){
    pc.restore()
    pc.hands.update(paused?0:motion.matches?1:dt)
    // Refit a paused frame without advancing a stride or pose transition.
    if(!paused){
      breathGain=!live?0:T.MathUtils.damp(breathGain,Number(breathe),7,dt)
      walking=clamp(walking+(action==='walk'?dt*2.28:-dt*2.9))
      if(walking)walkTime+=dt
      const pitchIntent=action==='down'?1:action==='up'?-1:0
      const step=motion.matches?2:dt*1.57
      nod+=clamp(pitchIntent-nod,-step,step)
      apart=clamp(apart+(action==='apose'?step:-step))
      const pace=motion.matches?1:dt*(action==='star'?.86:1.14)
      star=clamp(star+(action==='star'?pace:-pace))
    }
    const accent=performVoice&&!manualFace&&!library.active&&!motion.matches&&mood==='微笑'&&(action==='idle'||action==='walk')?utterance?.accent:undefined
    const priorEarMode=avatar.ears.mode
    avatar.tick(liveTime,paused?0:dt,gazeX*followNow,gazeY*followNow,0,mood,0,live&&!(restoreFrame&&paused),
      wave,bow,liveTime-waveAt,ease(walking),walkTime,ease(nod),ease(-nod),swept,ease(apart),ease(star),accent,idlePose,undefined,breathGain,emotion)
    if(avatar.ears.mode!==priorEarMode)markEars()
    if(tail.active){
      tail.update(paused?0:dt,ease(star))
      if(!tail.active)markTail('natural')
    }
  }
  restoreFrame=false
  const mouth=utterance?.pose??library.soundPose
  if(mouth||paused)avatar.articulate(mouth)
  if(advance){
    const step={dt:paused?0:dt,cut:seek||motion.matches||resetCloth,
      waveTime:wavingOnWalk?wavePhase/3.3*pc.duration('Wave'):undefined}
    if(selected)pc.animate({...selected,...step})
    else if(action==='rest')pc.apply('Rest',0)
    else if(action==='star'||star>0)pc.animate({...step,id:'Point',time:ease(star)*pc.duration('Point')})
    else if(action==='walk')pc.animate({...step,id:'Standard_Walk',time:walkTime%pc.duration('Standard_Walk')})
    else if(action==='wave')pc.animate({...step,id:'Wave',time:phase/3.3*pc.duration('Wave')})
    else if(action==='bow')pc.animate({...step,id:'Bow',time:phase/2.4*pc.duration('Bow')})
    else pc.animate({...step,id:'Apose',time:pc.duration('Apose'),stance:1-ease(apart),idle:body?undefined:idlePose,body,shoes:outfit.shoes,emotion,
      breath:!live||inspecting?0:breathGain*Math.sin(liveTime*1.68)*(1-apart)})
  }
  // Clearing a clip to return to idle also marks the library dirty. Keep
  // the cloth's momentum on that transition, but never on an explicit seek.
  avatar.dress(resetCloth||!live||(seek&&library.active)?undefined:paused?0:dt)
  gift.update(behavior,pc.binding,avatar.model,camera)
  resetCloth=false
  if(!inspecting&&advance)avatar.updateHair(paused||seek?0:dt,live,ease(star),inertia.valueAsNumber/100)
  ground.update(pitch,pivot,pc)
  render()
}
function resume(){
  if(!frame&&gallery.hidden&&renderer&&!document.hidden){staticView='';last=performance.now();frame=requestAnimationFrame(display)}
}
document.addEventListener('visibilitychange',()=>{
  if(document.hidden){
    tracker.stop()
    library.silence()
    speech.pause()
    feedback.stop()
    cancelAnimationFrame(frame);frame=0
  }else resume()
})
function fallback(message:string){
  exitTracking()
  $<HTMLButtonElement>('#tracking').disabled=true
  setMode(true)
  $<HTMLButtonElement>('#interaction-mode').disabled=$<HTMLButtonElement>('#body-mode').disabled=$<HTMLButtonElement>('#preview').disabled=$<HTMLButtonElement>('#closeup').disabled=true
  notify(message,8000)
}
try{
  renderer=new T.WebGLRenderer({canvas:scene,alpha:true,antialias:true})
  const eyeArt=new T.TextureLoader().load(source(21),()=>{staticView='';resume()})
  eyeArt.colorSpace=T.SRGBColorSpace
  eyeArt.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy())
  avatar=pcAvatar(eyeArt,()=>{staticView='';resume()})
  picture.attach(avatar.style)
  avatar.style.night(dark())
  render=inkPass(renderer,world,camera,ground.scene,avatar.shadow,avatar.style)
  const crown=meshParts(avatar.model).get('Crown')!
  tuft=forelock(crown.geometry.getAttribute('position') as T.BufferAttribute)
  pick=characterTouch(avatar.model,tuft.contains,avatar.pc.binding)
  resetTuft()
  tail=tailGesture(avatar.model)
  pc=avatar.pc
  spin.add(avatar.model)
  // The three free gems belong to the stage, off the character's turntable.
  if(avatar.stars)world.add(avatar.stars)
  if(document.body.dataset.start==='expressions'||location.hash==='#expressions'){
    inspectBody(false)
    frameModel(true)
    moods(true)
  }else if(document.body.dataset.start==='temples'){
    inspectBody(false)
    frameModel(true)
    view(1)
    angle=yawTarget
  }else{
    inspectBody(document.body.dataset.start==='body'||location.hash==='#body')
    if(document.body.dataset.start==='body'){
      apart=1
      setAction('apose')
    }
  }
  resize()
  scene.addEventListener('webglcontextlost',e=>{e.preventDefault();fallback('3D 画面暂时不可用，已切换到原画。')})
  scene.addEventListener('webglcontextrestored',()=>{$<HTMLButtonElement>('#tracking').disabled=$<HTMLButtonElement>('#preview').disabled=$<HTMLButtonElement>('#closeup').disabled=false;setMode(false)})
  resume()
}catch(error){
  console.error(error)
  resize()
  fallback('当前浏览器未能启动 3D 预览，已切换到原画。')
}
