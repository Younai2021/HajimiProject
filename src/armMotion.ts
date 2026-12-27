import * as T from 'three'
import { clamp } from './geometry'

export type HandRest={palm:number[],joints:[number,number][]}
const smooth=(t:number)=>{const n=clamp(t);return n*n*(3-2*n)}
const rotation=(x:number,y:number,z:number)=>new T.Quaternion().setFromEuler(new T.Euler(x,y,z,'ZXY'))
const raisedPitch=-.768,raisedRoll=.044
const unbindShoulder=new T.Quaternion().setFromEuler(new T.Euler(raisedPitch,0,raisedRoll)).invert()

// The shoulders settle back while the forearms fan out in the A pose.
// Sharing the bend between both elbow joints keeps the bell sleeves rounded.
const openShoulder=new T.Quaternion().setFromEuler(new T.Euler(.009,0,.1))

// Controller constants live in the local bind frame of each hand.
// Use the actual rest transforms from Blender when the asset is loaded.
function constraints(skin:T.SkinnedMesh){
  const [a,b,c,d,cuff,...rest]=skin.skeleton.bones
  const {palm,joints}=skin.userData.grip as HandRest
  const direction=d.position.clone().normalize()
  const lateral=new T.Vector3(-direction.y,direction.x,0).normalize()
  const unbindForearm=rotation(-Math.asin(direction.z),0,Math.atan2(direction.x,-direction.y)).invert()
  const openForearm=rotation(.016,0,.63).multiply(unbindForearm)
  const openElbow=new T.Quaternion().slerp(openShoulder.clone().invert().multiply(openForearm),.5)
  const grip=new T.Quaternion().fromArray(palm),unbindPalm=grip.clone().invert()
  const openWrist=openForearm.clone().invert().multiply(rotation(.178,1.359,.828)).multiply(unbindPalm)
  // The open hand in detail-wave has a short, softly folded little
  // finger and a slight gap between the ring and middle fingers.
  const fan=[
    [.011,-.031,-.026],[-.023,.004,.022],[.048,-.067,.09],
    [.209,.033,.259],[.019,-.064,.077]
  ]
  const fingers=joints.map(([curl,turn],i)=>{
    const relaxed=grip.clone().multiply(rotation(curl,0,turn)).multiply(unbindPalm)
    const bent=grip.clone().multiply(rotation(curl*.98,0,0)).multiply(unbindPalm)
    const [flex,spread,hook]=fan[i]
    const openBase=grip.clone().multiply(rotation(flex,0,spread)).multiply(unbindPalm)
    const openTip=grip.clone().multiply(rotation(hook,0,0)).multiply(unbindPalm)
    return {bone:rest[i],relaxed,tip:rest[i+joints.length],bent,openBase,openTip}
  })
  const pressure=skin.morphTargetDictionary!['收袖']
  return {a,b,c,d,cuff,fingers,unbindPalm,openWrist,skin,pressure,direction,lateral,unbindForearm,openElbow}
}

export function armMotion(armatures:T.SkinnedMesh[]){
  const rigs=armatures.map(constraints)
  const forearm=new T.Quaternion(),flex=new T.Quaternion(),hand=new T.Quaternion(),euler=new T.Euler()
  return (wave:number,phase:number,breathe:number,stride=0,aPose=0,pose=0,bow=0,arm=0,wrist=0)=>{
    const open=clamp(aPose)
    const sway=Math.sin(phase*8.8)
    const flick=Math.sin(phase*8.8-.82)
    for(let i=0;i<rigs.length;i++){
      const {a,b,c,d,cuff,fingers,unbindPalm,openWrist,skin,pressure,direction,lateral,unbindForearm,openElbow}=rigs[i]
      const w=i===1?clamp(wave):0,lift=1-(1-w)**1.32
      const swing=(i===1?1:-1)*clamp(stride,-1,1)*(1-w)
      skin.morphTargetInfluences![pressure]=(1-open)*(1-smooth(w*3.8))*(1-pose)
      // Clear the diagonal sash while the bowed torso releases a lifted arm.
      const turn=Math.max(w,pose)
      const clearance=.078*bow*smooth(turn/.146)*(1-smooth((turn-.146)/.314))
      a.rotation.set(raisedPitch*lift-.053*(1-lift)+.107*swing,0,raisedRoll+(.001+.062*Math.abs(swing))*(1-lift)+.066*Math.sin(w*Math.PI)+.011*breathe+clearance)
      // Build the forearm and open hand frames in shoulder space. Splitting
      // the elbow bend keeps both layers of fabric rounded through the turn.
      forearm.setFromEuler(euler.set(-Math.PI+.373,-.12,-.267+.055*sway,'ZXY')).multiply(unbindForearm)
      flex.copy(unbindShoulder).multiply(forearm)
      b.quaternion.identity().slerp(flex,w*.5)
      if(swing<0)b.rotateX(.047*swing)
      // Both arms have mirrored local frames. Split the small outward
      // sweep and elbow lift across the sleeve's two bending joints.
      const side=i===1?1:-1
      const liftHand=Math.max(0,arm*side)
      if(liftHand){
        b.rotateX(-.105*liftHand)
        b.rotateZ(.052*liftHand)
      }
      if(open){
        a.quaternion.slerp(openShoulder,open)
        b.quaternion.slerp(openElbow,open)
      }
      c.quaternion.copy(b.quaternion)
      hand.setFromEuler(euler.set(-Math.PI+.025,.042*sway,-.3+.202*flick,'ZXY'))
      hand.multiply(unbindPalm).premultiply(forearm.invert())
      // The wrist uncurls slightly ahead of the elbow. The fingers are
      // already spread when the palm rotates into view.
      const lead=Math.sin(w*Math.PI)
      d.quaternion.identity().slerp(hand,w+.089*lead)
      if(lead)d.quaternion.premultiply(flex.setFromAxisAngle(lateral,-.268*lead))
      if(open)d.quaternion.slerp(openWrist,open)
      if(wrist*side>0)d.rotateZ(.14*wrist*side)
      // At equal weights a wrist twist contracts the radius by cos(angle/2).
      // A full corrective key restores 40%. Taper off before pointing.
      const roll=skin.morphTargetDictionary!['舒腕']
      if(roll!==undefined)skin.morphTargetInfluences![roll]=(1-pose)*clamp((1/Math.abs(d.quaternion.w)-1)/.4)
      cuff.position.copy(direction).multiplyScalar(-.79*w*(1-open)-.029*open)
      cuff.position.y-=.043*open
      const close=1-smooth(w/.702)
      const unfurl=smooth((w-.192)/.698)
      for(const {bone,relaxed,tip,bent,openBase,openTip} of fingers){
        bone.quaternion.identity().slerp(relaxed,close*(1-open)+.94*open)
        tip.quaternion.identity().slerp(bent,close*(1-open)+.91*open)
        if(unfurl){
          bone.quaternion.slerp(openBase,unfurl)
          tip.quaternion.slerp(openTip,unfurl)
        }
      }
    }
  }
}
