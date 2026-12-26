import type { OrthographicCamera } from 'three'

export const clamp=(n:number,a=0,b=1)=>Math.min(b,Math.max(a,n))
export const wrap=(a:number)=>Math.atan2(Math.sin(a),Math.cos(a))
export const closest=(current:number,to:number)=>current+wrap(to-current)
// Limit the initial sweep of a preset. Even a half turn starts gradually,
// and a change of direction restarts at the current pose without overshoot.
export function turnAxis(){
  let speed=0
  return (from:number,to:number,seconds:number,direct=false)=>{
    const delta=to-from
    if(direct||Math.abs(delta)<1e-6){
      speed=0
      return to
    }
    if(speed*delta<0)speed=0
    const dt=clamp(seconds,0,1/38)
    const acceleration=22
    const stop=Math.sqrt(2*acceleration*Math.abs(delta))
    const target=Math.sign(delta)*Math.min(3.08,stop)
    speed+=clamp(target-speed,-acceleration*dt,acceleration*dt)
    const increment=dt*speed
    if(Math.abs(increment)<Math.abs(delta))return from+increment
    speed=0
    return to
  }
}

// Fit each close-up between the controls at 100%, and rotate around the
// selected part, so a tilt does not move the shoes off screen.
const shots={
  head:{top:1.67,base:-1.03,span:3.19,min:4.5,pivot:0},
  upper:{top:1.72,base:-3.58,span:5.37,min:6.56,pivot:-.91},
  skirt:{top:-2.22,base:-8.05,span:6.56,min:7.67,pivot:-5.11},
  shoes:{top:-7.25,base:-10.96,span:3.79,min:4.82,pivot:-9.10}
}
export type Shot=keyof typeof shots
export function cameraBounds(w:number,h:number,zoom:number,focus=0,topInset=0,bottomInset=0,shot:Shot='head',pitch=0){
  const portrait=w<=740&&(h>560||w<=h)
  const short=h<=560&&w>h
  const base=topInset+(short ? 53 : portrait ? 113 : clamp(h*.039,20,48)+62)
  const foot=bottomInset+(short ? 65 : portrait ? 176 : h*.044+88)
  const span=Math.max(130,h-base-foot)
  const fullHeight=Math.max(12.36*h/span,7.72*h/w)
  const top=base+(short?33:portrait?46:49),bottom=foot+(portrait?12:0)
  const target=shots[shot]
  const clearWidth=portrait?w:Math.max(.61*w,w-(short?125:Math.min(w*.066,128)+165))
  const tilt=shot==='head'?lensWeight(pitch):0
  const high=target.top+.24*tilt,low=target.base-.09*tilt
  const closeHeight=Math.max(target.min,(target.span+.32*tilt)*h/clearWidth,(high-low)*h/Math.max(74,h-top-bottom))
  const height=(fullHeight*(1-focus)+closeHeight*focus)*100/zoom
  const fullCenter=-4.5+(base-foot)/2*fullHeight/h
  const preferred=shot==='head'?(portrait?.14:-.072):target.pivot
  const closeCenter=clamp(preferred,
    high+closeHeight*(top/h-.5),low+closeHeight*(.5-bottom/h))
  const center=fullCenter*(1-focus)+closeCenter*focus
  return {height,width:height*w/h,center,pivot:-4.5*(1-focus)+focus*target.pivot}
}

// Gradually bring the eye in from infinity. The plane at the head pivot
// retains its apparent size while the shoulders and long locks foreshorten.
// Keep the near and far planes fixed so depth-based outlines stay continuous.
export const overhead=Math.PI/3
function lensWeight(pitch:number){
  const u=clamp((pitch-.52)/(overhead-.52))
  return u*u*(3-2*u)
}
export function cameraLens(camera:OrthographicCamera,pitch:number){
  camera.updateProjectionMatrix()
  const amount=lensWeight(pitch)
  camera.position.z=12+(5.65-12)*amount
  if(!amount)return
  const {near,far}=camera,m=camera.projectionMatrix.elements
  // Clip w = s * distance + t. Map the near and far depths to -1 and +1.
  const s=amount/camera.position.z,t=1-amount
  m[10]=-(s*(far+near)+2*t)/(far-near)
  m[14]=(m[10]-s)*near-t
  m[11]=-s
  m[15]=t
  m[9]=-s*m[13]
  m[13]*=t
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
}
type P={x:number,y:number}
export function gestures(element:Element,drag:(x:number,y:number)=>void,zoom:(factor:number)=>void,tap:()=>void){
  const pointers=new Map<number,P>()
  let dragged=0
  const gap=()=>{
    const [a,b]=pointers.values()
    return a&&b?Math.hypot(b.x-a.x,b.y-a.y):0
  }
  element.addEventListener('pointerdown',event=>{
    const e=event as PointerEvent
    if(e.button!==0)return
    e.preventDefault()
    if(!pointers.size)dragged=0
    else dragged=8
    pointers.set(e.pointerId,{x:e.clientX,y:e.clientY})
    element.setPointerCapture(e.pointerId)
  })
  element.addEventListener('pointermove',event=>{
    const e=event as PointerEvent,p=pointers.get(e.pointerId)
    if(!p)return
    const before=gap(),dx=e.clientX-p.x,dy=e.clientY-p.y
    p.x=e.clientX;p.y=e.clientY
    dragged+=Math.hypot(dx,dy)
    if(before>2)zoom(gap()/before)
    else if(pointers.size===1&&dragged>3)drag(dx,dy)
  })
  element.addEventListener('pointerup',e=>{
    if(pointers.delete((e as PointerEvent).pointerId)&&dragged<=4)tap()
  })
  for(const type of ['pointercancel','lostpointercapture'])element.addEventListener(type,e=>pointers.delete((e as PointerEvent).pointerId))
  element.addEventListener('wheel',event=>{
    event.preventDefault()
    const e=event as WheelEvent
    zoom(Math.exp(-e.deltaY*(e.ctrlKey?.012:e.deltaMode===1?.045:.0016)))
  },{passive:false})
  return ()=>pointers.size>0
}
