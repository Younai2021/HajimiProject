import * as T from 'three'
import {clamp,mix} from './geometry'
import type {makeFace,Mood} from './face'
import type {SpeechAccent} from './articulation'
import type {FacePose} from './tracking/pose'
import type {IdlePose} from './naturalIdle'
import type {EmotionFrame} from './emotion'
import {bodyCorrectives,meshParts} from './parts'
import {earGesture} from './earGesture'
import {armMotion} from './armMotion'
import {legMotion,cadence} from './legMotion'
import {illustration} from './illustration'
import {pcTail} from './pcTail'
import {pointing} from './pointing'

const {cos,sin}=Math
type Correct=(down:number,up:number,pose:number)=>void

// Double iris travel at a quarter deflection, retaining the sculpted endpoints.
const eyeTarget=(axis:number)=>3*axis/(1+2*Math.abs(axis))

function tailMotion(mesh:T.Mesh){
  const root=mesh.parent!.parent!
  const weights=mesh.morphTargetInfluences!,keys=mesh.morphTargetDictionary!
  return (t:number,cycle:number,walk:number,lag:number,live:boolean,pose=0)=>{
    const idle=Number(live)
    root.rotation.z=(.082*sin(1.56*t)+.029*sin(3.14*t))*idle+lag*.43+.096*walk*sin(cycle-1.17)
    root.rotation.x=.038*sin(t*2.21)*idle+walk*(.173+.041*cos(2*cycle))
    const curl=idle*(.191*sin(1.56*t-1.72)+.064*sin(3.14*t-.84))+.16*walk*sin(cycle-2.41)+.45*lag
    weights[keys['尾尖摆动']]=sin(curl)
    weights[keys['尾尖弯曲']]=1-cos(curl)
    weights[keys['指星']]=pose
    root.rotation.z*=mix(1,.21,pose)
    root.rotation.x*=mix(1,.32,pose)
  }
}

function skirtMotion(panel:T.Mesh){
  const weights=panel.morphTargetInfluences!,keys=panel.morphTargetDictionary!
  return (stride:number,amount:number,cycle:number,pose:number,idle:number,lag:number)=>{
    weights[keys['迈步']]=stride
    weights[keys['裙摆惯性']]=amount*sin(cycle)
    weights[keys['轻抬']]=amount*(.73-.27*cos(2*cycle))
    weights[keys['指星']]=pose
    if(keys['挂坠横摆']!==undefined){
      const turn=(idle+.129*amount*sin(cycle-.94)+.34*lag)*(1-.804*pose)
      weights[keys['挂坠横摆']]=sin(turn)
      weights[keys['挂坠回弹']]=1-cos(turn)
    }
  }
}


// Both the initial Blender action and the interactive player evaluate the
// same controller against an assembled rig. No surface is meshed per frame.
export function playback(model:T.Group,face:ReturnType<typeof makeFace>,correct?:Correct){
  const parts=meshParts(model)
  const syncBody=bodyCorrectives(parts)
  const limb=(id:string)=>['.R','.L'].map(side=>parts.get(id+side) as T.SkinnedMesh)
  // Only the Blender authoring scene has a procedural limb rig. The
  // viewer applies its native PC palette after the facial controls tick.
  const procedural=parts.has('Leg.L')
  const moveLegs=procedural?legMotion(limb('Leg'),parts.get('Body') as T.SkinnedMesh):undefined
  const moveArms=procedural?armMotion(limb('Arm')):undefined
  const moveSkirt=procedural?skirtMotion(parts.get('Skirt')!):undefined
  const tail=parts.get('Tail')!
  const spring=procedural?undefined:pcTail(model,tail)
  const moveTail=procedural?tailMotion(tail):undefined
  const stars=parts.get('Stars')
  const pelvis=model.getObjectByName('骨盆')!
  const waist=model.getObjectByName('腰部')!,head=model.getObjectByName('头部')!
  const flow=parts.get('Hair')!.parent!,bangs=parts.get('Fringe')!,brushed=parts.get('Swept')!.parent!
  const hair=(parts.get('Hair')!.material as T.ShaderMaterial).uniforms
  const ears=earGesture(parts.get('Ear.R')!.parent!,parts.get('Ear.L')!.parent!)
  const drops=['星坠.R','星坠.L'].map(name=>model.getObjectByName(name)!)
  const illustrate=procedural?illustration(model):undefined,point=procedural?pointing(model):undefined
  let lx=0,ly=0,eyeX=0,eyeY=0,lag=0,v=0,lastAngle=0,bounce=0
  face(0,0,0,'微笑')
  return { model,stars,ears,fitTail:spring?.fit,articulate:face.articulate, tick(t:number,dt:number,gx:number,gy:number,blink:number,mood:Mood,pet:number,live:boolean,wave=0,bow=0,phase=0,walk=0,walkTime=phase,lookDown=0,lookUp=0,openBrow=false,aPose=0,pose=0,accent?:SpeechAccent,idle?:IdlePose,tracked?:FacePose,breathing=1,emotion?:EmotionFrame){
    pose=clamp(pose)
    // Pitch from the upper neck. The shoulders and the camera stay level.
    const down=clamp(lookDown)*(1-bow),up=clamp(lookUp)*(1-bow)*(1-down)
    // The head interpolates away from the look controls as it reaches
    // the illustration. Fade the pitch correctives with the same weight.
    // The old pointing key was sculpted in the illustration rig's chest
    // space. The PC hands use the live contact field on the fitted dress.
    correct?.(down*(1-pose),up*(1-pose),procedural?pose:0)
    if(stars){
      stars.morphTargetInfluences![stars.morphTargetDictionary!['指星']]=pose
      stars.position.y=.049*Math.sin(t*1.42)*Number(live)
    }
    const free=(1-down-up)*(1-pose)
    // Eyes acquire the target before the head turns. Fade after shaping
    // so the gaze does not fight the authored pitch and pointing poses.
    const focus=live&&!emotion?.snap?1-Math.exp(-dt*23):1
    if(emotion){
      gx=gx*(1-.81*emotion.amount)+emotion.gazeX
      gy=gy*(1-.81*emotion.amount)+emotion.gazeY
    }
    eyeX+=(eyeTarget(clamp(gx+(emotion?.dx??0),-1,1))*free-eyeX)*focus
    eyeY+=(eyeTarget(clamp(gy+(emotion?.dy??0),-1,1))*free-eyeY)*focus
    gx*=free
    gy*=free
    bangs.visible=!openBrow
    brushed.visible=openBrow
    const smooth=live?1-Math.exp(-dt*7):1
    lx+=(gx-lx)*smooth
    ly+=(gy-ly)*smooth
    const breath=Math.sin(t*1.68)*Number(live)*breathing
    const cycle=walkTime*cadence,stride=walk*Math.cos(cycle)
    const shift=idle?.shift??0,tilt=idle?.tilt??0
    moveLegs?.(cycle,walk,pelvis,shift)
    moveArms?.(wave,phase,breath,stride,aPose,pose,bow,idle?.arm,idle?.wrist)
    moveSkirt?.(stride,walk,cycle,pose,live?.047*sin(2.79*t)+.012*sin(4.162*t):0,lag)
    waist.rotation.x=.448*bow+.006*breath+.025*walk
    waist.rotation.z=.029*wave+.011*Number(live)*Math.sin(t*1.2)+.014*walk*Math.sin(cycle-.5)+.016*shift
    waist.rotation.y=-.065*wave+.015*Number(live)*Math.sin(t*1.09)+.08*stride
    waist.scale.y=1+.004*breath
    head.rotation.y=lx*.21-.066*stride-.032*tilt
    head.rotation.x=.158*bow+(30*down-25*up)*Math.PI/180+(ly*.116+breath*.013)*free
    head.rotation.z=.099*wave-lx*.048+pet*.09+(mood==='害羞'?.103:0)+.092*tilt-.011*shift
    if(emotion){
      const weight=free*(1-bow)
      head.rotation.x+=weight*emotion.pitch
      head.rotation.z+=weight*emotion.tilt
    }
    if(accent){
      head.rotation.x+=accent.nod
      head.rotation.y+=accent.turn
      head.rotation.z+=accent.tilt
    }
    if(tracked)head.rotation.set(tracked.pitch,tracked.yaw,tracked.roll)
    // Only skeletal yaw can put inertia into the locks, drops or tail.
    // The viewer's orbit is outside this controller, even during a drag.
    const target=head.rotation.y+waist.rotation.y
    if(live){
      v=clamp(v-(target-lastAngle)*.64,-1.5,1.5)
      v+=(-lag*66-12*v)*dt
      lag=clamp(lag+v*dt,-.195,.195)
    }else{v=lag=0}
    lastAngle=target
    // The collar and raised hand restrict how far the roots can turn.
    // Keep the independent motion of the free ends.
    const trail=1-Math.max(.52*wave,.69*down,.47*up,.31*walk)
    flow.rotation.y=(lag*trail-.15*lx+.018*Math.sin(t*1.3)*Number(live))*(1-pose)
    flow.rotation.z=-head.rotation.z*(.62+.276*wave)*(1-pose)
    flow.rotation.x=(-head.rotation.x*.62+.025*bow+.21*down-.12*up)*(1-pose)
    bounce+=(pet-bounce)*(live?1-Math.exp(-dt*18):1)
    if(tracked)ears.track(live?t:0,tracked.smile,tracked.wide,tracked.frown)
    else ears.update(t,dt,mood,bounce,live,emotion)
    hair.swing.value.set(t,cycle,walk,lag)
    hair.idle.value=Number(live)*(1-.83*pose)
    moveTail?.(t,cycle,walk,lag,live,pose)
    spring?.tick(t,dt,cycle,walk,live,pose,emotion)
    drops.forEach((drop,i)=>{
      const s=i?1:-1
      drop.rotation.x=-.94*head.rotation.x-.91*waist.rotation.x-.12*walk*Math.sin(cycle-.75)
        +s*(.25*lag+.035*breath)
      drop.rotation.z=-.95*(head.rotation.z+waist.rotation.z)+.074*walk*Math.cos(cycle-.64)
        +.55*lag+.027*breath*s
      drop.rotation.z=T.MathUtils.lerp(drop.rotation.z,-.323,pose)
      drop.rotation.x=T.MathUtils.lerp(drop.rotation.x,.157,pose)
    })
    head.position.y=-.65+.103*down-.080*up+.013*breath+.026*bounce
    illustrate?.(pose)
    point?.(pose)
    syncBody()
    if(tracked)face(tracked.x,tracked.y,0,'微笑',1,0,0,0,false,undefined,t,tracked)
    else face(eyeX,eyeY,Math.max(blink,clamp(bow*2.1-.9)),mood,live?dt:1,wave,down,up,openBrow,accent,live?t:0,undefined,emotion)
  }}
}
