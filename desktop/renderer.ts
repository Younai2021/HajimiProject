import * as T from 'three'
import {pcAvatar} from '../src/pcAvatar'
import {emotionRig,type Reaction} from '../src/emotion'
import {forelock} from '../src/forelock'
import {meshParts} from '../src/parts'
import {inkPass} from '../src/ink'
import {petPose} from './poses'

type Frame={action:string,x:number,y:number,direction:number,pace:number}
type Bridge={postMessage:(payload:string)=>void}
declare global {
  interface Window{
    webkit?:{messageHandlers:{pet:Bridge}}
    petFrame?:(input:Frame,step?:number)=>string
  }
}
const send=(payload:string)=>window.webkit?.messageHandlers.pet.postMessage(payload)
const moods:Record<string,Reaction>={wave:'开心',held:'委屈',nap:'困倦',sleep:'困倦',
  chase:'期待',dodge:'惊吓',focus:'好奇',land:'委屈',pounce:'开心'}

async function start(){
  const canvas=document.querySelector('canvas')!
  const renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:true,preserveDrawingBuffer:true})
  renderer.setSize(528,528,false)
  canvas.addEventListener('webglcontextlost',()=>send('lost'))
  const img=document.querySelector('img')!
  await img.decode()
  const eye=new T.Texture(img)
  eye.colorSpace=T.SRGBColorSpace
  eye.needsUpdate=true
  let done!:()=>void
  const ready=new Promise<void>(resolve=>{done=resolve})
  const avatar=pcAvatar(eye,done)
  await ready
  const {pc,model}=avatar
  if(avatar.stars)avatar.stars.visible=false
  avatar.style.select('lite')
  const tuft=forelock(meshParts(model).get('Crown')!.geometry.attributes.position as T.BufferAttribute)
  const world=new T.Scene(),pivot=new T.Group()
  pivot.add(model);world.add(pivot)
  const camera=new T.OrthographicCamera(-7.32,7.32,3.70,-10.94,.1,65)
  camera.position.z=18
  const draw=inkPass(renderer,world,camera,undefined,avatar.shadow,avatar.style)
  const mask=document.createElement('canvas')
  mask.width=mask.height=48
  const ctx=mask.getContext('2d',{willReadFrequently:true})!
  function silhouette(){
    ctx.clearRect(0,0,48,48)
    ctx.drawImage(canvas,0,0,48,48)
    const pixels=ctx.getImageData(0,0,48,48).data
    let bits=''
    for(let i=3;i<pixels.length;i+=4)bits+=pixels[i]>16?'1':'0'
    return bits
  }
  const emotions=emotionRig(),carried=petPose(true),rest=petPose(false)
  let time=0,age=0,restTime=0,last=0,lastMask=-1,action='',angle=0,restProgress=0,walk=0,carry=0
  const wrap=pc.duration('Standard_Walk')
  window.petFrame=(input,step)=>{
    const now=performance.now()/1000
    const dt=step??Math.min(.12,last?now-last:1/30)
    last=now
    const cut=!action,changed=action!==input.action
    if(changed){
      if(!(['nap','sleep'].includes(action)&&['nap','sleep'].includes(input.action)))age=0
      action=input.action
      const mood=moods[action]
      if(mood)emotions.play(mood)
      else emotions.stop()
      emotions.hold=true
      emotions.level=action==='focus'?.16:action==='nap'?.34:action==='held'?.96:.77
      document.body.className=action
    }
    time+=dt;age+=dt
    const lying=action==='nap'||action==='sleep',moving=input.pace>0
    const motionDt=action==='sleep'?dt*.38:dt
    if(lying)restTime+=motionDt
    const smooth=1-Math.exp(-dt*8)
    // The PC skeleton blends for 320 ms. Move the resting pose's camera
    // offset with that transition so the hair stays inside the window.
    restProgress=T.MathUtils.clamp(restProgress+(lying?1:-1)*dt/.32,0,1)
    const recline=T.MathUtils.smoothstep(restProgress,0,1)
    carry+=(Number(action==='held')-carry)*smooth
    const target=lying?.51:moving?input.direction*1.11:input.x*.12
    angle+=(target-angle)*smooth
    walk=(walk+dt*input.pace)%wrap
    pc.restore()
    pc.hands.update(dt)
    const e=emotions.step(dt,true,true)
    if(lying){e.yawn=0;e.gazeY=.04}
    if(action==='sleep'){
      e.blink=e.other=1
      e.ear=-.17
    }
    if(action==='held'){
      e.wag=.71*Math.sin(time*8)
      e.spring=.6
      e.ear=.26
      e.spike=.41
    }
    tuft.update(dt,e)
    avatar.tick(time,motionDt,lying?0:input.x,lying?0:input.y,0,'微笑',0,true,0,0,time,
      moving?1:0,walk,0,0,false,0,0,undefined,undefined,undefined,1,e)
    if(lying||action==='held')pc.animate({id:action,external:lying?rest:carried,time:lying?restTime:age,dt,cut})
    else if(action==='wave')pc.animate({id:'Wave',time:age*pc.duration('Wave')/2.7,dt,cut})
    else if(moving)pc.animate({id:'Standard_Walk',time:walk,dt,cut})
    else pc.animate({id:'Apose',time:pc.duration('Apose'),dt,cut,stance:1,emotion:e,breath:Math.sin(time*1.68)})
    avatar.dress(cut?undefined:dt)
    pivot.rotation.set(recline*.18,angle,carry*Math.sin(time*6)*.067,'XYZ')
    const hop=action==='pounce'?Math.max(0,Math.sin(Math.PI*Math.min(1,age/.58))):0
    pivot.position.set(-recline*.53,1.06*hop+carry*.04+recline*1.89,0)
    avatar.updateHair(dt,true)
    draw(false)
    if(changed||time-lastMask>.16){lastMask=time;return silhouette()}
    return ''
  }
  const first=window.petFrame({action:'idle',x:0,y:0,direction:1,pace:0})
  send('ready:'+first)
}
start().catch(e=>{send('error:'+String(e));console.error(e)})
