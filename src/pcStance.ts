import * as T from 'three'

// The clothed illustration has foreshortened, nearly edge-on palms. Fit
// the five tips, not the visible end of the cuff (it covers the wrist).
// Per finger: spread, then flexion at the three hinges in degrees.
const relaxed=[
  [-3.5,-6,1.7,1.4],
  [1,11.6,15.8,7.3],
  [5.3,17.2,17.3,8.5],
  [7.4,24,18,9],
  [-1.3,-3,5,8]
]
const rad=Math.PI/180
export function standingFinger(digit:number,segment:number,sign:number){
  const angles=relaxed[digit]
  return new T.Quaternion().setFromEuler(new T.Euler(0,segment?0:sign*rad*angles[0],-sign*rad*angles[segment+1]))
}

// Shape the upper deltoid in bind space. The cap follows the same blend as
// the standing bones, including interrupted fades into library motions.
export function shoulderCaps(base:Float32Array){
  const {smoothstep}=T.MathUtils
  const points:{i:number,rise:number,inset:number}[]=[]
  for(let i=0;i<base.length;i+=3){
    // Fitted T pose in mm, measured from the centre line and floor.
    const x=Math.abs(base[i])*140,y=1484+base[i+1]*140
    if(x<57||x>158||y<1268)continue
    const top=smoothstep(y,1268,1310)*(1-smoothstep(Math.abs(base[i+2])*140,15,53))
    const rise=8.1*smoothstep(x,57,97)*(1-smoothstep(x,101,132))
    const inset=4.5*smoothstep(x,105,132)*(1-smoothstep(x,132,158))
    if(top)points.push({i,rise:rise*top/140,inset:Math.sign(base[i])*inset*top/140})
  }
  return (out:Float32Array,amount:number)=>{
    if(!amount)return
    for(const {i,rise,inset} of points){
      out[i]-=amount*inset
      out[i+1]+=amount*rise
    }
  }
}

// Adjust the terminal mannequin pose before skinning. The shoulder rotates
// about the clavicle and each joint follows its parent without bone scaling.
// Angles are mirrored in the sagittal plane. Share the palm turn with both
// forearm bones so the wrist keeps its volume with the sleeves switched off.
export function standingArms(names:string[]){
  const arms=['L','R'].map((side,i)=>{
    const s=i?-1:1
    function link(name:string,bind:number[],pitch:number,yaw:number,roll:number,twist=0){
      const [x,y,z]=bind
      return {
        index:12*names.indexOf(name+'_'+side),
        pivot:new T.Vector3(s*x/140,(y-1484)/140,z/140),
        turn:new T.Quaternion().setFromEuler(new T.Euler(pitch*rad,s*yaw*rad,s*roll*rad)),
        twist:new T.Quaternion().setFromAxisAngle(new T.Vector3(1,0,0),twist*rad),
        world:new T.Matrix4()
      }
    }
    // Bind pivots in millimetres, measured on the fitted PC armature.
    const shoulder=[102.736,1279.491,-1.841],elbow=[313.001,1279.498,-9.658]
    // Raise the clavicle without pulling the fingertips up with it. Share
    // the reach between the elbow and shoulder, keeping the palm turn.
    const clavicle=link('Shoulder',[17.737,1279.489,-.942],0,-5.94,-6)
    const upper=link('UpperArm',shoulder,-5.07,0,2.79)
    const fore=link('LowerArm',elbow,9.38,0,-.45,-20.35)
    return [
      [clavicle,null],[upper,clavicle],
      [link('UpperArm_Twist',shoulder,-5.07,0,2.79,-6.8),clavicle],
      [fore,upper],[link('LowerArm_Twist',elbow,9.38,0,-.45,-44),upper],
      [link('Hand',[516.102,1279.498,-8.705],8.74,0,8.32,-62.32),fore]
    ] as const
  })
  const q=new T.Quaternion(),r=new T.Quaternion(),anchor=new T.Vector3(),point=new T.Vector3()
  return (m:Float32Array,amount:number)=>{
    for(const chain of arms)for(const [joint,parent] of chain){
      const {index:k,pivot,turn,twist,world}=joint
      world.set(m[k],m[k+1],m[k+2],m[k+3],m[k+4],m[k+5],m[k+6],m[k+7],
        m[k+8],m[k+9],m[k+10],m[k+11],0,0,0,1)
      anchor.copy(pivot).applyMatrix4(parent?.world??world)
      q.setFromRotationMatrix(world)
      r.copy(turn).multiply(q).multiply(twist)
      q.slerp(r,amount)
      world.makeRotationFromQuaternion(q)
      world.setPosition(point.copy(pivot).applyQuaternion(q).negate().add(anchor))
      for(let row=0;row<3;row++)for(let col=0;col<4;col++)m[k+row*4+col]=world.elements[row+4*col]
    }
  }
}
