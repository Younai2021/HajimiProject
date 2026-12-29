import * as T from 'three'

const V=T.Vector3
const {smoothstep:smooth,clamp}=T.MathUtils
const {abs,sin,cos}=Math

// Material coordinates of the fitted pattern. Shared edges and embroidery
// sample the same displacement, including the underside of each flounce.
export function skirtWeights(p:T.BufferAttribute){
  const weights=new Float32Array(4*p.count)
  for(let i=0;i<p.count;i++){
    const x=p.getX(i),d=-p.getY(i),z=p.getZ(i)
    const azimuth=Math.atan2(x,z*1.23)
    const flare=smooth(d,3.54,5.26)
    const free=smooth(d,4.32,6.98)
    const outer=smooth(abs(x),1.07,2.26)
    weights[i*4]=flare*(.28+.56*free+.16*outer)
    weights[i*4+1]=free*outer
    weights[i*4+2]=flare*(.6*cos(3*azimuth+.26)+.4*sin(5*azimuth))
    weights[i*4+3]=flare*(.7*sin(azimuth)+.3*cos(4*azimuth+.81))
  }
  return weights
}

// Follow a point in model space, resetting on large pose discontinuities.
// Only their lag is added to the exact fitted pose. This retains the static
// volume without wind, a constant gravity term or an accumulating offset.
export function clothLag(rate:number,drag:number,maxJump=1.6){
  const prev=new V(),x=new V(),velocity=new V(),error=new V(),delta=new V()
  let ready=false
  return (target:T.Vector3,dt?:number)=>{
    if(!ready||dt===undefined||dt>.15||target.distanceToSquared(prev)>maxJump*maxJump){
      x.copy(target);prev.copy(target);velocity.setScalar(0);ready=true
    }else if(dt>0){
      const n=Math.ceil(dt*120),h=dt/n
      for(let i=1;i<=n;i++){
        error.lerpVectors(prev,target,i/n).sub(x)
        velocity.multiplyScalar(1-drag*rate*h).addScaledVector(error,h*rate*rate)
        x.addScaledVector(velocity,h)
      }
      prev.copy(target)
    }
    delta.subVectors(x,prev)
    if(delta.lengthSq()<1e-10&&velocity.lengthSq()<1e-6)delta.setScalar(0)
    return delta
  }
}

export function skirtSide(sign:number){
  const short=clothLag(18,1.31),long=clothLag(10.8,1.20)
  const goal=new V(),silk=new V(),train=new V()
  function update(h:Float32Array,inv:T.Matrix4,angle:number,spread:number,pull:number,dt?:number){
    const x=sign*(1.42+.74*spread),y=-4.77,z=.22+.88*clamp(angle,-.95,1.35)-.20*pull
    goal.set(h[0]*x+h[1]*y+h[2]*z+h[3],h[4]*x+h[5]*y+h[6]*z+h[7],h[8]*x+h[9]*y+h[10]*z+h[11])
    const local=(v:T.Vector3,world:T.Vector3,gain:number,cap:number)=>{
      const {x,y,z}=world,m=inv.elements
      v.set(m[0]*x+m[4]*y+m[8]*z,m[1]*x+m[5]*y+m[9]*z,m[2]*x+m[6]*y+m[10]*z)
      v.multiplyScalar(gain/Math.sqrt(1+v.lengthSq()*(gain/cap)**2))
    }
    local(silk,short(goal,dt),.49,.21)
    local(train,long(goal,dt),.73,.46)
    train.sub(silk)
  }
  return {update,silk,train}
}

// Separate ranges in the PC pattern after seam welding. A drop includes
// its small moving eyelet. The larger ring belongs to the supporting strip.
const pins=[
  [26202,26314],[26314,26426],[28316,28428],[28428,28607],
  [34657,34965],[38352,38464],[38464,38576],[40466,40578],[40578,40757],
  [41887,41999],[41999,42172],[45118,45420],[63489,63601],[63601,63779]
]
const drops=[
  [31133,31704],[35222,35789],[45678,46215],[60726,61287]
]

/** Transport rigid faceted inlays by a local orthonormal frame instead of
 * inheriting the shear of the skirt. Drops hinge at the eyelet only. */
export function skirtJewels(source:T.BufferAttribute,position:T.BufferAttribute){
  if(source.count!==63779)throw Error('Rebind skirt ornaments for this PC pattern')
  const a=new V(),b=new V(),up=new V(),right=new V(),normal=new V(),center=new V()
  const axis=new V(),rotation=new T.Matrix4(),swing=new T.Quaternion(),hips=new T.Quaternion()
  function mount([start,end]:number[],hanging:boolean){
    let top=start,bottom=start,left=start,rightmost=start
    for(let i=start;i<end;i++){
      if(source.getY(i)>source.getY(top))top=i
      if(source.getY(i)<source.getY(bottom))bottom=i
      if(source.getX(i)>source.getX(rightmost))rightmost=i
      if(source.getX(i)<source.getX(left))left=i
    }
    function basis(p:T.BufferAttribute){
      a.fromBufferAttribute(p,top);b.fromBufferAttribute(p,bottom)
      center.copy(a)
      if(!hanging)center.lerp(b,.5)
      up.subVectors(a,b).normalize()
      a.fromBufferAttribute(p,rightmost);b.fromBufferAttribute(p,left)
      right.subVectors(a,b)
      normal.crossVectors(right,up).normalize()
      right.crossVectors(up,normal)
      return rotation.makeBasis(right,up,normal)
    }
    const rest=basis(source).clone().transpose(),origin=center.clone()
    const pendulum=hanging?clothLag(13.4,1.02):undefined
    const pin=!hanging&&origin.y> -6.2
    return (dt?:number)=>{
      basis(position)
      if(pendulum){
        const lag=pendulum(center,dt)
        axis.crossVectors(up,lag)
        const arc=-.45*Math.tanh(2.7*axis.length())
        swing.setFromAxisAngle(axis.normalize(),arc)
        rotation.makeBasis(right.applyQuaternion(swing),up.applyQuaternion(swing),normal.applyQuaternion(swing))
      }
      rotation.multiply(rest)
      if(pin){
        // Let the clasp swivel on its chain rather than plunging its
        // inner point into the cloth when the side panel turns edge-on.
        const facing=origin.z>0?1:-1
        center.addScaledVector(normal,facing*(origin.y< -4.9?.032:.014))
        swing.setFromRotationMatrix(rotation).slerp(hips,.47)
        rotation.makeRotationFromQuaternion(swing)
      }
      for(let i=start;i<end;i++){
        a.fromBufferAttribute(source,i).sub(origin).applyMatrix4(rotation).add(center)
        position.setXYZ(i,a.x,a.y,a.z)
      }
    }
  }
  const items=[...pins.map(p=>mount(p,false)),...drops.map(p=>mount(p,true))]
  return (inverse:T.Matrix4,dt?:number)=>{
    hips.setFromRotationMatrix(inverse).normalize().invert()
    for(const place of items)place(dt)
  }
}
