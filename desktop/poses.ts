import {Euler,Quaternion,Vector3} from 'three'
import type {MotionFrame} from '../src/pcMotion'

// Local rotations relative to the PC T-pose. Both poses run through the
// character's usual retargeting, skinning and joint limits.
export function petPose(carried:boolean): NonNullable<MotionFrame['external']>{
  const pose:Record<string,Quaternion>={}
  const frame={pose,hipsDelta:new Vector3(),elevation:0}
  const euler=new Euler()
  function joint(name:string,x:number,y=0,z=0){
    const q=pose[name]??=new Quaternion()
    q.setFromEuler(euler.set(x,y,z,'YXZ'))
  }
  return {duration:Infinity,maxRise:0,channels:[],sample(t){
    const swing=Math.sin(8*t),breath=Math.sin(t*1.7)
    if(carried){
      joint('hips',.05,0,.085*swing)
      joint('chest',-.08,0,-.11*swing)
      joint('neck',.11+.04*Math.sin(7*t),0,.09*Math.sin(6*t))
      joint('head',-.12,0,-.09*swing)
    }else{
      // Lie facing the camera, propped on the elbows. The neck and head
      // share the counter-rotation while the knees fold behind the skirt.
      joint('hips',1.48)
      joint('spine',-.13)
      joint('chest',-.28+.021*breath)
      joint('neck',-.55)
      joint('head',-.57+.035*breath,-.13,.12)
    }
    for(const [side,s] of [['left',1],['right',-1]] as const){
      const kick=Math.sin(10*t+s*1.4)
      if(carried){
        joint(side+'UpperLeg',-.26+.28*kick,0,s*.11)
        joint(side+'LowerLeg',.56+.42*kick)
        joint(side+'Foot',.21)
        joint(side+'UpperArm',-.3,s*(-.22+.12*kick),s*(-.87+.36*kick))
        joint(side+'LowerArm',0,-s*(.67+.42*Math.cos(10*t+s*1.4)))
        joint(side+'Hand',0,s*.08,s*.16*kick)
      }else{
        joint(side+'UpperLeg',.02,0,s*.065)
        joint(side+'LowerLeg',1.15+.25*s+.09*Math.sin(t*2.2+s))
        joint(side+'Foot',.42)
        joint(side+'UpperArm',-.71,-s*1.24,-s*.4)
        joint(side+'LowerArm',0,-s*1.39)
        joint(side+'Hand',0,0,-s*.14)
      }
    }
    return frame
  }}
}
