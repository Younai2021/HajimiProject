import * as T from 'three'
import {durations,pcGestures,type TailMode} from './tailGesture'
import {guide,links} from './tailGuides'
import {idleTail} from './tailIdle'
import {tailCoat} from './tailCoat'
import type {EmotionFrame} from './emotion'

const {sin,cos,min,max}=Math
const {smoothstep:smooth,clamp,lerp}=T.MathUtils
const sides=64,rootRing=36
const V=T.Vector3

// Each pair of opposite vertices cancels the radius. A median rejects
// longer guard hairs. Keep the full sculpt, including the returning hook.
function bindCurve(position:T.BufferAttribute){
  const rings=(position.count-2)/sides+1
  if(!Number.isInteger(rings)||rings<=rootRing)throw Error('Unexpected PC tail topology')
  const centers=[new V().fromBufferAttribute(position,0)]
  const pairs=new Float32Array(sides/2)
  for(let r=1;r<rings;r++){
    const center=new V()
    for(let k=0;k<3;k++){
      for(let i=0;i<pairs.length;i++){
        const a=1+(r-1)*sides+i
        pairs[i]=.5*(position.getComponent(a,k)+position.getComponent(a+sides/2,k))
      }
      center.setComponent(k,pairs.sort()[sides/4])
    }
    centers.push(center)
  }
  centers.push(new V().fromBufferAttribute(position,position.count-1))
  const arc=[0]
  for(let r=1;r<=rings;r++)arc.push(arc[r-1]+centers[r].distanceTo(centers[r-1]))
  const length=arc[rings]-arc[rootRing]
  const sections=centers.slice(rootRing).map((center,i)=>{
    const r=rootRing+i
    const u=(arc[r]-arc[rootRing])*links/length
    const link=min(links-1,Math.floor(u))
    const start=1+(r-1)*sides
    const edge=center.clone().sub(centers[r-1])
    const axis=edge.clone().normalize()
    const turn=new T.Quaternion().setFromUnitVectors(axis,centers[r-1].clone().sub(centers[r-2]).normalize())
    const end=min(start+sides,position.count)
    const offsets=new Float32Array(2*sides)
    // The sculpted guard tips extend both along and out of each ring.
    // Measure the exposed part relative to the median undercoat radius.
    const offset=new V(),radii=new Float32Array(sides)
    for(let j=start;j<end;j++){
      offset.fromBufferAttribute(position,j).sub(center)
      const axial=axis.dot(offset)
      offsets[2*(j-start)]=axial
      radii[j-start]=offset.addScaledVector(axis,-axial).length()
    }
    const radius=radii.slice().sort()[sides/2]
    for(let j=0;j<sides;j++)offsets[2*j+1]=radii[j]-radius
    return {center,axis,turn,length:edge.length(),link,weight:u-link,start,end,
      radius,offsets,current:axis.clone(),from:axis.clone()}
  })
  position.setUsage(T.DynamicDrawUsage)
  return {sections,rest:Float32Array.from(position.array)}
}

// Temper the middle of fast direction changes. Normalizing a linear
// blend alone accelerates sharply when two directions are far apart.
function tension(t:number){
  const x=clamp(t,0,1)
  return x-Math.sin(2*Math.PI*x)*.055
}

function spring(){
  let angle=0,speed=0
  return (goal:number,rate:number,dt:number,snap:boolean)=>{
    if(snap){angle=goal;speed=0}
    // Substep stiff proximal joints even when the page misses a frame.
    const steps=Math.ceil(dt*120)
    for(let i=0;i<steps;i++){
      const h=dt/steps
      speed+=((goal-angle)*rate*rate-1.45*rate*speed)*h
      angle+=speed*h
    }
    return angle
  }
}

export function pcTail(model:T.Group,mesh:T.Mesh){
  let curve:ReturnType<typeof bindCurve>|undefined
  mesh.frustumCulled=false
  let mode:TailMode|'idle'='idle',elapsed=0
  let dt=0,cycle=0,walk=0,live=false,pose=0,initialized=false
  let air=0,coatAtStart=0
  const coat=tailCoat(mesh,sides),idle=idleTail()
  function settle(afterGesture=false){
    mode='idle';elapsed=0;initialized=false;idle.reset(afterGesture)
    air=coatAtStart=0
    coat(0)
  }
  pcGestures.set(model,{
    get active(){return mode!=='idle'},
    play(next){
      // Crossfade from the displayed curve even when a cue is interrupted.
      if(curve)for(const section of curve.sections)section.from.copy(section.current)
      initialized=false
      coatAtStart=air;mode=next;elapsed=0
    },
    update(delta){
      if(mode==='idle')return
      elapsed+=delta
      if(elapsed+1e-8>=durations[mode])settle(true)
    },
    reset:settle,
    // The mannequin and dressed PC use the same released tail buffer.
    restore(){}
  })
  // The free tip loops round the outside of the skirt to the right
  // hand. Follow arc tangents so each segment keeps its sculpted length.
  const loop=new T.CatmullRomCurve3([new V(.27,-4.42,-1.3),new V(-.16,-5.36,-2),
    new V(-1.54,-5.92,-2.31),new V(-2.99,-5.45,-1.52),new V(-3.18,-4.76,-.42),
    new V(-2.91,-4.05,.36),new V(-2.67,-4.16,.48)])
  const playGuide=Array.from({length:links+1},(_,i)=>loop.getTangentAt(i/links))
  const hug=new T.CatmullRomCurve3([new V(.27,-4.42,-1.3),new V(-.36,-5.22,-1.96),
    new V(-1.89,-5.21,-1.54),new V(-2.78,-4.94,-.41),new V(-2.39,-4.55,1.06),
    new V(-1.8,-4.13,1.54),new V(-1.55,-3.71,1.61)])
  const hugGuide=Array.from({length:links+1},(_,i)=>hug.getTangentAt(i/links))
  // Shield the hook behind the apron, with a free arc behind both heels.
  const hidden=new T.CatmullRomCurve3([new V(.27,-4.42,-1.3),new V(-.12,-5.54,-2.17),
    new V(-.76,-6.75,-2.31),new V(-.74,-7.54,-1.83),new V(.33,-7.88,-1.63),
    new V(.99,-7.12,-1.76),new V(.74,-6.38,-2.11)])
  const hideGuide=Array.from({length:links+1},(_,i)=>hidden.getTangentAt(i/links))
  const chain=Array.from({length:links+1},()=>({
    vector:new V(),x:spring(),y:spring(),z:spring(),weight:spring(),amount:0
  }))
  const up=new V(),dir=new V(),previous=new V(),probe=new V(),velocity=new V()
  const v=new V(),x=new V(),center=new V(),goal=new V(),lastDir=new V()
  const euler=new T.Euler(),rotation=new T.Quaternion(),transport=new T.Quaternion()
  const local=new T.Matrix4(),swayLag=spring(),riseLag=spring()
  let emotion:EmotionFrame|undefined
  function tick(_time:number,delta:number,phase:number,amount:number,animate:boolean,star:number,frame?:EmotionFrame){
    emotion=frame
    dt=min(delta,.1);cycle=phase;walk=amount;live=animate;pose=star
    if(mode==='idle'&&live)idle.advance(dt)
  }
  function fit(hips:T.Matrix4,coords:Float32Array,soles:number[]){
    if(!mesh.visible){initialized=false;dt=0;return}
    const g=mesh.geometry,pos=g.attributes.position as T.BufferAttribute
    // Bind after the PC skirt fitting. All subsequent poses use these
    // immutable offsets, never the previous frame's deformed vertices.
    curve??=bindCurve(pos)
    const {sections,rest}=curve
    // Work in the hip frame. Only skeleton motion drives inertia, never
    // camera orbit. Ignore teleports and consume the clock once per tick.
    const m=hips.elements
    up.set(m[1],m[5],m[9]).normalize()
    probe.set(0,-5.8,-2).applyMatrix4(hips)
    velocity.subVectors(probe,previous)
    const snap=!initialized||(mode==='idle'&&(!live||!!emotion?.snap))||(!dt&&velocity.lengthSq()>.01)
    if(snap||!dt||velocity.lengthSq()>4)velocity.setScalar(0)
    else velocity.multiplyScalar(1/dt)
    const side=swayLag(clamp(velocity.dot(x.set(m[0],m[1],m[2]))*-.064,-.36,.36),18,dt,snap)
    const rise=riseLag(clamp(-velocity.y*.036,-.18,.18),18,dt,snap)
    previous.copy(probe)
    const t=elapsed
    const manual=mode!=='idle'
    const remaining=mode==='idle'?0:durations[mode]-t
    const fade=manual?tension(t/(mode==='natural'?durations.natural:.45)):1
    const clip=mode==='idle'?undefined:guide(mode,t)
    const puff=mode==='puff'
    const fur=puff?smooth(t,.86,1.26)*(1-smooth(t,2.63,3.86)):0
    const cue=emotion?.behavior
    const shield=cue?.kind==='护尾'||cue?.combo==='藏尾巴'
    const startle=shield||cue?.emotion==='炸毛'
    const raised=!manual&&cue&&startle?cue.gain*(shield?1-smooth(cue.t,.55,1.55):1):0
    air=max(fur,raised,coatAtStart*(1-smooth(t,0,.35)))
    // Anchor just beyond the skirt opening on the fitted PC mesh.
    const origin=sections[0].center
    const height=origin.dot(up)+m[13]
    // A backward roll of the hips precedes the heel tuck in both flips.
    // Lift before the foot sweeps past, including between clip samples.
    const clearance=max(.57*smooth(-height,4.45,6.35),.73*smooth(up.z,.24,.65))
    // A dance kick can enter the tail from below with the hips still
    // upright. Bound its downward angle by the two live heel positions.
    local.copy(hips).invert()
    let guard=0
    for(let i=0;i<soles.length;i+=2){
      v.fromArray(coords,3*soles[i]).applyMatrix4(local).sub(origin)
      const raised=smooth(v.y,-6.25,-4.6)*smooth(-v.z,.65,1.6)
      guard=max(guard,raised*min(1.42,Math.atan2(-v.z,-v.y)+.225))
    }
    const linked=emotion&&(emotion.lift||emotion.wag)?emotion:undefined
    const play=shield||cue?.kind==='玩尾巴'||cue?.kind==='抱尾巴'?cue:undefined
    if(!manual&&!linked&&!play&&!air&&(!live||(idle.atOrigin&&!side&&!rise))&&!walk&&!pose&&!guard&&!clearance){
      for(const section of sections)section.current.copy(section.axis)
      pos.array.set(rest)
      coat(0)
      pos.needsUpdate=true
      if(mesh.material instanceof T.ShaderMaterial)g.computeVertexNormals()
      initialized=false;dt=0
      return
    }
    // Fit directions instead of Cartesian points. The authored length is
    // invariant even during a rapid reversal or a cut to a different cue.
    if(clip)for(let i=0;i<=links;i++){
      const joint=chain[i],s=i/links
      const rate=mode==='flick'?48-10*s:puff?44-7*s:29-11*s
      goal.lerpVectors(clip.a[i],clip.b[i],clip.w).normalize()
      let weight=clip.weight
      if(puff){
        // Straighten from the base. The tip curls back first on release.
        weight=tension((t-.715-.11*s)/.39)*(1-smooth(t,2.64-.29*s,3.77-.18*s))
        goal.set(-.76,.18+.004*sin(46*t),-.63).normalize()
      }
      // Preserve the first few rings inside the skirt and let the motion
      // propagate all the way to the hook. No autonomous sway while tense.
      const root=smooth(s,0,puff?.08:.14)
      // Let the free hook finish after its base, still reaching the
      // exact sculpt on the final tick of the authored cue.
      const release=smooth(remaining,0,.39-.13*s)
      joint.amount=release*root*clamp(joint.weight(weight,rate,dt,snap),0,1)
      joint.vector.set(joint.x(goal.x,rate,dt,snap),joint.y(goal.y,rate,dt,snap),
        joint.z(goal.z,rate,dt,snap)).normalize()
    }
    initialized=true;dt=0
    center.copy(origin)
    rotation.identity()
    lastDir.copy(sections[0].axis)
    for(let i=1;i<sections.length;i++){
      const {center:base,start,end,link,weight,axis,length,turn,current,from,offsets,radius}=sections[i]
      const s=(link+weight)/links
      if(!manual){
        dir.copy(axis)
        if(live)idle.bend(dir,s)
      }else{
        const a=chain[link],b=chain[link+1]
        const blend=lerp(a.amount,b.amount,weight)
        goal.lerpVectors(a.vector,b.vector,weight).normalize()
        dir.lerpVectors(axis,goal,blend)
        // A reversing tangent travels behind the body instead of folding
        // through zero length. This also keeps the tip off the stockings.
        dir.z-=blend*(1-blend)*max(0,.35-axis.dot(goal))*1.35
        dir.normalize()
      }
      // Keep the automatic bend inside the manual cue's crossfade so
      // interrupting a wag picks up the actual displayed curve.
      if(linked){
        const gain=smooth(s,.035,.44)*(1-.64*walk)*(1-pose)*
          (manual&&mode!=='natural'?1-smooth(remaining,0,.46):1)
        dir.applyEuler(euler.set(linked.lift*gain*(1-.37*s),0,linked.wag*gain,'XYZ'))
      }
      if(play&&!manual){
        const w=play.gain*smooth(s,0,.095)*(shield?smooth(play.t,.32,1.16):1)
        const path=shield?hideGuide:play.kind==='抱尾巴'?hugGuide:playGuide
        goal.lerpVectors(path[link],path[link+1],weight).normalize()
        goal.y+=(play.kind==='玩尾巴'?.18:.043)*sin(5.6*play.t-.65)*smooth(s,.54,.93)
        dir.lerp(goal,w)
        dir.z-=1.8*w*(1-w)
        dir.normalize()
      }
      if(fade<1){
        const follow=mode==='natural'?fade+fade*(1-fade)*(.13-.25*s):fade
        const bend=max(0,.35-dir.dot(from))
        dir.lerp(from,1-follow)
        dir.z-=1.35*bend*follow*(1-follow)
        dir.normalize()
      }
      current.copy(dir)
      const loose=smooth(s,0,.28),step=cycle-2.95*s
      const sideMotion=loose*(.15*walk*sin(step)+side*(.35+.72*s))
      const pitch=loose*(.19*walk+.035*walk*sin(2*step)+.15*pose+clearance+rise*s)
      const heel=guard*smooth(s,0,.18)*(1-smooth(s,.54,.94))
      dir.applyEuler(euler.set(guard?max(heel,pitch):pitch,0,sideMotion,'XYZ'))
      const y=center.dot(up)+m[13]
      if(y< -9.25&&dir.dot(up)<0){
        const drop=-dir.dot(up)*smooth(-y,9.25,10.05)
        v.copy(dir).addScaledVector(up,drop)
        if(v.lengthSq()>1e-8)dir.copy(v).normalize()
      }
      // Parallel-transport the painted sections using the difference
      // between the two curves. This avoids roll flips at vertical turns.
      transport.setFromUnitVectors(lastDir,dir)
      rotation.premultiply(transport).multiply(turn).normalize()
      lastDir.copy(dir)
      center.addScaledVector(dir,length)
      for(let j=start;j<end;j++){
        v.fromArray(rest,j*3).sub(base)
        if(air>0){
          // Pivot only the combed-out portion. Keep the underlying ring
          // fixed and preserve the root-to-tip length of each raised tuft.
          const k=2*(j-start),along=offsets[k],out=offsets[k+1]
          const angle=.56*air*smooth(along,.018,.094)*smooth(out,.004,.039)
          if(angle>0){
            const c=cos(angle),h=sin(angle)
            v.addScaledVector(axis,-along).multiplyScalar((radius+c*out+h*along)/(radius+out))
              .addScaledVector(axis,c*along-h*out)
          }
        }
        v.applyQuaternion(rotation).add(center)
        pos.setXYZ(j,v.x,v.y,v.z)
      }
    }
    coat(air)
    pos.needsUpdate=true
    if(mesh.material instanceof T.ShaderMaterial)g.computeVertexNormals()
  }
  return {tick,fit}
}
