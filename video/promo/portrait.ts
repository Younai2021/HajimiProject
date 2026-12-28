// MITNC-1.0. Same PC meshes, springs, inks and orthographic crop as the launch film.
import * as T from 'three'
import { pcAvatar } from '../../src/pcAvatar'
import { inkPass } from '../../src/ink'
import { FACE, type Mood } from '../../src/face'
import type { SpeechPose } from '../../src/articulation'
import type { EarMode } from '../../src/earGesture'

const dt=1/60
export async function portrait(gl:WebGL2RenderingContext, iris:HTMLImageElement){
  const w=gl.drawingBufferWidth
  const canvas={width:w,height:w,addEventListener(){},removeEventListener(){}} as unknown as HTMLCanvasElement
  const renderer=new T.WebGLRenderer({context:gl,canvas,alpha:true})
  renderer.debug.onShaderError=(ctx,program,vs,fs)=>{
    throw Error([ctx.getProgramInfoLog(program),ctx.getShaderInfoLog(vs),ctx.getShaderInfoLog(fs)].join('\n'))
  }
  const eye=new T.Texture(iris)
  eye.colorSpace=T.SRGBColorSpace
  eye.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy())
  eye.needsUpdate=true
  let ready!:()=>void
  const loaded=new Promise<void>(resolve=>{ready=resolve})
  const avatar=pcAvatar(eye,ready)
  let timeout:ReturnType<typeof setTimeout>|undefined
  try {
    await Promise.race([loaded,new Promise((_,reject)=>{timeout=setTimeout(()=>reject(Error('PC normal texture timeout')),15000)})])
  } finally {clearTimeout(timeout)}
  const {pc,model}=avatar
  if(avatar.stars)avatar.stars.visible=false
  const face=model.getObjectByName(FACE) as T.Mesh
  const world=new T.Scene()
  world.add(model)
  const camera=new T.OrthographicCamera(-2,2,2,-2,.1,65)
  camera.position.z=12
  const draw=inkPass(renderer,world,camera,undefined,avatar.shadow)
  const pixels=new Uint8Array(w*w*4)
  return function step(frame:number, alpha:number, side:number, mood:Mood, ear?:EarMode, pose?:SpeechPose, direction?:{gx:number,gy:number,turn:number,nod:number,tilt:number,lean:number}){
    const t=frame*dt
    pc.restore()
    pc.hands.update(dt)
    if(ear)avatar.ears.play(ear)
    const blinkPhase=(t+1.35)%3.37
    const blink=blinkPhase>=0&&blinkPhase<.19?Math.sin(Math.PI*blinkPhase/.19)**2:0
    const glance=(1+Math.sin(t*2.1))/2
    const gazeX=direction?.gx??side*(.18+.33*glance)
    const gazeY=direction?.gy??(-.24+.09*Math.cos(3*t))
    const accent=direction?{turn:direction.turn+side*.103,nod:direction.nod-.085*Math.abs(side),tilt:direction.tilt,joy:0,wide:0,blink:0}:{turn:side*(.105+.024*Math.sin(2.1*t-.3)),nod:-.112+.032*Math.sin(4*t),
      tilt:.058*Math.sin(t*2.25),joy:0,wide:0,blink:0}
    avatar.tick(t,dt,gazeX,gazeY,blink,mood,0,true,0,0,t,0,t,0,0,false,0,0,accent)
    if(pose){
      avatar.articulate(pose)
      const cheek=face.morphTargetDictionary?.['鼓颊']
      if(cheek!==undefined)face.morphTargetInfluences![cheek]*=1-pose.weight
    }
    pc.stand()
    avatar.dress()
    avatar.updateHair(dt,true)
    if(alpha<=0)return
    const half=2.275/(.93+.07*alpha+(direction?.lean??0))
    camera.top=.06+half;camera.bottom=.06-half
    camera.right=half;camera.left=-half
    camera.updateProjectionMatrix()
    draw(false)
    gl.readPixels(0,0,w,w,gl.RGBA,gl.UNSIGNED_BYTE,pixels)
    if(gl.getError())throw Error('GL readback failed at frame '+frame)
    // Convert premultiplied ink to straight alpha, feather the shoulder crop.
    const out=new Uint8ClampedArray(pixels.length)
    for(let y=0;y<w;y++){
      let i=(w-y-1)*w*4,j=y*w*4
      for(let x=0;x<w;x++,i+=4,j+=4){
        const a=pixels[i+3]
        if(!a)continue
        const gain=255/a
        out[j]=pixels[i]*gain;out[j+1]=pixels[i+1]*gain;out[j+2]=pixels[i+2]*gain
        out[j+3]=a*alpha*T.MathUtils.smoothstep(Math.min(x,w-1-x,w-1-y),3,34)
      }
    }
    return out
  }
}
