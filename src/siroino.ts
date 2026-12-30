import type {BodyPose} from './tracking/body'
import * as T from 'three'
import {handControls,pcFingers,referenceHands} from './handGesture'
import {elbowVolume} from './elbowVolume'
import {pcMotion,type MotionFrame} from './pcMotion'
import {kneeFold} from './kneeFold'
import {shoulderCaps,standingArms} from './pcStance'
import type {IdlePose} from './naturalIdle'
import { decode } from './buffers'
import { studioClay } from './hdSkin'
import source from './generated/siroino.json'

type TrackedBody={pitch:number,yaw:number,roll:number,breath:number,body?:BodyPose}
type Clip={label:string,ticks:number,matrices:string,offsets:number[],rows:string}
const clips:Record<string,Clip>=source.clips
const floats=(s:string)=>new Float32Array(decode(s))

/** PC skeleton animation in model space, with sparse Blender fold corrections.
 * Rest reads the fit. Original reads the untouched PC in the same units. */
export function pcSurface(seams?:Uint16Array){
  const base=floats(source.position),weights=floats(source.weight)
  const original=floats(source.original)
  const joints=new Uint8Array(decode(source.skin))
  const g=new T.BufferGeometry(),points=new Float32Array(base.length+3*(seams?.length??0))
  const coords=points.subarray(0,base.length)
  coords.set(base)
  const position=new T.BufferAttribute(points,3).setUsage(T.DynamicDrawUsage)
  g.setAttribute('position',position)
  g.setAttribute('recess',new T.BufferAttribute(new Float32Array(position.count),1))
  g.setIndex(new T.BufferAttribute(new Uint16Array(decode(source.faces)),1))
  const fullTopology=g.index!
  const restoreElbows=elbowVolume(base,fullTopology.array as Uint16Array,source.bones)
  const fold=kneeFold(base,fullTopology.array as Uint16Array,source.bones)
  const mixer=pcMotion(source.bones,base)
  // Smooth across the complete, welded PC surface. Append UV copies only
  // after deformation so the rig, collision probes and fold indices stay intact.
  function refreshSurface(){
    const drawIndex=g.index
    g.setIndex(fullTopology)
    g.computeVertexNormals()
    g.setIndex(drawIndex)
    if(seams){
      const normal=g.getAttribute('normal') as T.BufferAttribute
      for(let i=0,j=base.length/3;i<seams.length;i++,j++){
        position.copyAt(j,position,seams[i])
        normal.copyAt(j,normal,seams[i])
      }
    }
  }
  refreshSurface()
  g.computeBoundingSphere()
  const mesh=new T.Mesh(g,studioClay())
  mesh.name='SiroinoSotai_PC'
  mesh.userData.source=source.source
  mesh.userData.fit=source.fit
  mesh.frustumCulled=false
  const count=source.count
  const stride=source.bones.length*12
  const m=new Float32Array(stride)
  function identity(){
    m.fill(0)
    for(let i=0;i<stride;i+=12)m[i]=m[i+5]=m[i+10]=1
  }
  identity()
  const head=new T.Matrix4(),hips=new T.Matrix4()
  const readBone=(name:string,mat:T.Matrix4)=>{
    const k=source.bones.indexOf(name)*12
    mat.set(m[k],m[k+1],m[k+2],m[k+3],m[k+4],m[k+5],m[k+6],m[k+7],m[k+8],m[k+9],m[k+10],m[k+11],0,0,0,1)
  }
  // Apply small offsets to a fresh copy of the sampled bone palette.
  // Pivots are the fitted PC v0.12 bind joints in the exporter's Y-up units.
  const bone=new T.Matrix4(),offset=new T.Matrix4(),pivot=new T.Vector3(),v=new T.Vector3()
  const torso=source.bones.filter(name=>!/^(UpperLeg|LowerLeg|Foot|Toe)_/.test(name))
  const sides=['L','R'].map((side,i)=>({
    side,sign:i?-1:1,
    leg:['UpperLeg_'+side,'LowerLeg_'+side],
    upperArm:['UpperArm_'+side,'UpperArm_Twist_'+side],
    forearm:['LowerArm_'+side,'LowerArm_Twist_'+side],
    hand:source.bones.filter(name=>name.endsWith('_'+side)&&/^(Hand|Index|Middle|Ring|Little|Thumb)/.test(name))
  }))
  function rotateAt(name:string,x:number,y:number,z:number,roll:number,pitch=0){
    readBone(name,bone)
    pivot.set(x,y,z).applyMatrix4(bone)
    offset.makeRotationFromEuler(new T.Euler(pitch,0,roll))
    offset.setPosition(v.copy(pivot).applyMatrix4(offset).negate().add(pivot))
  }
  function adjust(names:string[]){
    for(const name of names){
      readBone(name,bone)
      bone.premultiply(offset)
      const k=source.bones.indexOf(name)*12
      for(let r=0;r<3;r++)for(let c=0;c<4;c++)m[k+r*4+c]=bone.elements[r+c*4]
    }
  }
  function applyIdle({shift,arm,wrist}:IdlePose){
    if(shift){
      // Rotate each leg about its own ankle. Leave feet and toes untouched.
      for(const {side,sign,leg} of sides){
        rotateAt('Foot_'+side,sign*.481431,-10.11262,-.069686,-.019*shift)
        adjust(leg)
      }
      rotateAt('Hips',0,-3.902651,.393404,.016*shift)
      offset.elements[12]+=.112*shift
      offset.elements[13]-=.001*shift*shift
      adjust(torso)
    }
    if(arm||wrist){
      const {side,sign,forearm,hand}=sides[arm<0||wrist<0?1:0]
      rotateAt('LowerArm_'+side,sign*2.235718,-1.460725,-.068983,.104*arm,-.21*Math.abs(arm))
      adjust(forearm);adjust(hand)
      rotateAt('Hand_'+side,sign*3.68644,-1.46073,-.062179,.14*wrist)
      adjust(hand)
    }
  }
  let last='Rest',previous=0,previousIdle:IdlePose|undefined
  const upper=torso.filter(name=>name!=='Hips'&&name!=='Spine')
  function followNeck({pitch,yaw,roll,breath}:TrackedBody){
    // The separate portrait receives full rotation once in pcCharacter.
    // Distribute only a fraction into the neck skin around the same joint.
    offset.makeTranslation(0,.014*breath,.006*breath)
    adjust(upper)
    readBone('Head',bone)
    pivot.set(0,-.65,0).applyMatrix4(bone)
    offset.makeRotationFromEuler(new T.Euler(.36*pitch,.48*yaw,.32*roll))
    offset.setPosition(v.copy(pivot).applyMatrix4(offset).negate().add(pivot))
    adjust(['Neck'])
  }
  let previousStance=0,wasTracking=false
  const mannequin=new Float32Array(stride),fitArms=standingArms(source.bones)
  const fitShoulders=shoulderCaps(base)
  let matrices:Float32Array,rows:Int16Array
  let waveMatrices:Float32Array|undefined
  const wavePose=new Float32Array(stride)
  function waveLayer(time:number){
    const clip=clips.Wave
    waveMatrices??=floats(clip.matrices)
    const f=T.MathUtils.clamp(time*source.fps,0,clip.ticks-1),i=Math.floor(f),j=Math.min(i+1,clip.ticks-1)
    for(let k=0;k<stride;k++)wavePose[k]=T.MathUtils.lerp(waveMatrices[i*stride+k],waveMatrices[j*stride+k],f-i)
    return wavePose
  }
  const hands=handControls(),applyFingers=pcFingers(hands,source.bones)
  const fitHands=referenceHands(base,source.bones.length)
  let neutralFingers:typeof applyFingers|undefined
  let handVersion=0
  // Preserve untouched bind vertices exactly, including the opposite hand.
  const fingerSide=source.bones.map(name=>/^(Index|Middle|Ring|Little|Thumb)/.test(name)?(name.endsWith('_L')?1:2):0)
  const mask=new Uint8Array(base.length/3)
  for(let j=0;j<joints.length;j++)if(weights[j])mask[Math.floor(j/count)]|=fingerSide[joints[j]]
  function deform(points=base,only=0){
    for(let i=0,j=0;i<base.length;i+=3){
      if(only&&!(mask[i/3]&only)){j+=count;continue}
      const x=points[i],y=points[i+1],z=points[i+2]
      let a=0,b=0,c=0
      for(const end=j+count;j<end;j++){
        const w=weights[j]
        if(!w)continue
        const k=joints[j]*12
        a+=w*(m[k]*x+m[k+1]*y+m[k+2]*z+m[k+3])
        b+=w*(m[k+4]*x+m[k+5]*y+m[k+6]*z+m[k+7])
        c+=w*(m[k+8]*x+m[k+9]*y+m[k+10]*z+m[k+11])
      }
      coords[i]=a;coords[i+1]=b;coords[i+2]=c
    }
  }
  function correct(offsets:number[],frame:number,w:number,out=coords){
    if(!w)return
    const gain=w/source.scale
    for(let i=offsets[frame]*4,end=offsets[frame+1]*4;i<end;i+=4){
      const k=rows[i]*3
      out[k]+=rows[i+1]*gain;out[k+1]+=rows[i+2]*gain;out[k+2]+=rows[i+3]*gain
    }
  }
  function duration(id:string){return id==='Rest'||id==='Original'?0:(clips[id].ticks-1)/source.fps}
  let wasAnimated=false
  const residual=new Float32Array(base.length),fromResidual=new Float32Array(base.length)
  let air=0,fromAir=0
  function sample(id:string,seconds:number,idle?:IdlePose,stance=0,tracked?:TrackedBody,frame?:MotionFrame){
    const time=T.MathUtils.clamp(seconds,0,duration(id))
    if(!frame&&!wasAnimated&&!tracked&&!wasTracking&&id===last&&time===previous&&handVersion===hands.version&&idle===previousIdle&&stance===previousStance)return
    if(!frame&&wasAnimated)mixer.reset()
    wasAnimated=!!frame
    wasTracking=!!tracked
    previousStance=stance
    previousIdle=idle
    handVersion=hands.version
    if(id==='Rest'||id==='Original'){
      const points=id==='Original'?original:base
      identity()
      if(hands.L.active||hands.R.active){
        applyFingers(m,id==='Original')
        coords.set(points)
        deform(points,(hands.L.active?1:0)|(hands.R.active?2:0))
      }else coords.set(points)
      head.identity();hips.identity()
    }else{
      const clip=clips[id]
      if(id!==last){
        matrices=floats(clip.matrices)
        rows=new Int16Array(decode(clip.rows))
        if(matrices.length!==clip.ticks*stride||rows.length!==clip.offsets[clip.ticks]*4)throw Error('Invalid PC clip '+id)
      }
      const f=time*source.fps,i=Math.min(Math.floor(f),clip.ticks-1),j=Math.min(i+1,clip.ticks-1)
      const a=f-i
      for(let k=0;k<stride;k++)m[k]=matrices[i*stride+k]*(1-a)+matrices[j*stride+k]*a
      if(stance){
        mannequin.set(m)
        fitArms(m,stance)
        if(tracked){
          neutralFingers??=pcFingers(handControls(),source.bones)
          neutralFingers(m,false,stance,mannequin)
          followNeck(tracked)
          if(tracked.body)mixer.capture(m,tracked.body)
        }else{
          applyFingers(m,false,stance,mannequin)
          if(idle)applyIdle(idle)
        }
      }else{
        if(id==='Male_Idle'&&idle)applyIdle(idle)
        if(!frame)applyFingers(m,false)
        // The walk was captured with bare arms swinging through the wide
        // side panels. Open the shoulder a little, carrying the entire chain
        // so the palm still follows the original forearm and finger pose.
        if(id==='Standard_Walk'||id==='Laugh')for(const {side,sign,upperArm,forearm,hand} of sides){
          let lift=0,open=.205
          if(id==='Laugh'){
            // The left palm brushes the suspended waist jewel at the low
            // point of the laugh. Ease it in front, leaving high poses alone.
            if(side!=='L')continue
            readBone('Hand_L',bone)
            v.set(4.1,-1.46,-.062).applyMatrix4(bone)
            lift=-.217*T.MathUtils.smoothstep(-v.y,2.74,3.53)
            open=-.25*lift
          }
          rotateAt('UpperArm_'+side,sign*.733831,-1.460775,-.013149,sign*open,lift)
          adjust(upperArm);adjust(forearm);adjust(hand)
        }
      }
      const mix=frame?mixer.update(m,frame,frame.waveTime===undefined?undefined:waveLayer(frame.waveTime)):1
      if(frame&&!stance)applyFingers(m,false)
      // Bone transitions also carry the baked fold deltas. A second switch
      // during a fade starts at the visible surface, including airborne poses.
      if(frame){
        if(mixer.changed){fromResidual.set(residual);fromAir=air}
        residual.fill(0)
        if(!frame.external){
          correct(clip.offsets,i,(1-a)*mix,residual);correct(clip.offsets,j,a*mix,residual)
          fitShoulders(residual,stance*mix)
        }
        if(mix<1)for(let k=0;k<residual.length;k++)residual[k]+=(1-mix)*fromResidual[k]
      }
      const skin=()=>{
        deform()
        fitHands(coords,m)
        if(frame)for(let k=0;k<coords.length;k++)coords[k]+=residual[k]
        else{
          correct(clip.offsets,i,1-a);correct(clip.offsets,j,a)
          fitShoulders(coords,stance)
        }
      }
      skin()
      if(frame&&!hands.L.active&&!hands.R.active&&mixer.finishHands(m,coords))skin()
      fold(coords,m)
      restoreElbows(coords,m)
      readBone('Head',head);readBone('Hips',hips)
      // A heel-to-toe change can leave both interpolated soles briefly in
      // the air. Translate the whole pose, preserving the head attachment.
      const jump=id==='Backflip'||id==='Male_Run2Flip'||!!frame?.body?.gesture?.air
      if(frame||tracked?.body?.size||a>0&&!jump){
        let floor=Infinity
        for(let k=1;k<coords.length;k+=3)floor=Math.min(floor,coords[k])
        const height=Math.max(0,floor+10.6)*(frame?.external?mixer.lift:Number(jump))
        air=(1-mix)*fromAir+mix*height
        const shift=air-10.6-floor
        for(let k=1;k<coords.length;k+=3)coords[k]+=shift
        for(let k=7;k<stride;k+=12)m[k]+=shift
        head.elements[13]+=shift
        hips.elements[13]+=shift
      }
    }
    last=id;previous=time
    position.needsUpdate=true
    refreshSurface()
  }
  // Heel and forefoot points are sampled from the native sole, in pad order.
  const soles:number[]=[]
  for(const sign of [-1,1]){
    const foot=Array.from({length:base.length/3},(_,i)=>i)
      .filter(i=>sign*base[3*i]>0&&base[3*i+1]<-10.55)
    const z=foot.map(i=>base[i*3+2]),x=foot.map(i=>base[i*3])
    for(const f of [.12,.724]){
      const cx=(Math.min(...x)+Math.max(...x))/2,cz=T.MathUtils.lerp(Math.min(...z),Math.max(...z),f)
      const cost=(i:number)=>Math.hypot(base[i*3]-cx,base[i*3+2]-cz,3*(base[i*3+1]+10.6))
      soles.push(foot.reduce((a,b)=>cost(a)<cost(b)?a:b))
    }
  }
  const binding={base,coords,bones:source.bones,palette:m,weights,joints,count,faces:g.index!.array as Uint16Array}
  return {mesh,head,hips,sample,duration,soles,hands,binding}
}

/** The head and tail follow the same fitted PC joints in both display modes. */
export function pcCharacter(model:T.Group,seams?:Uint16Array,fitTail?:(hips:T.Matrix4,coords:Float32Array,soles:number[])=>void){
  const surface=pcSurface(seams)
  model.add(surface.mesh)
  model.updateWorldMatrix(true,true)
  const inverse=model.matrixWorld.clone().invert()
  const links=([['头部',surface.head],['尾巴根部',surface.hips]] as const).map(([name,motion])=>{
    const node=model.getObjectByName(name)!
    const rest=inverse.clone().multiply(node.matrixWorld)
    return {node,rest,motion}
  })
  const extra=new T.Matrix4()
  // The portrait rotates on its own neck pivot after the PC pose is
  // sampled. Share that local rotation with face-directed hand targets.
  const portrait={pivot:new T.Vector3().setFromMatrixPosition(links[0].rest),rotation:links[0].node.quaternion}
  function restore(){
    for(const {node} of links){
      if(node.matrixAutoUpdate)continue
      node.matrixAutoUpdate=true
      node.updateMatrix()
    }
  }
  function apply(id:string,seconds:number,track=false,idle?:IdlePose,stance=0,tracked?:TrackedBody,frame?:MotionFrame){
    surface.sample(id,seconds,idle,stance,tracked,track&&frame?.body?.gesture?{...frame,portrait}:frame)
    model.updateWorldMatrix(true,false)
    for(const {node,motion,rest} of links){
      const parent=node.parent!
      parent.updateWorldMatrix(true,false)
      node.matrixAutoUpdate=false
      node.matrix.copy(parent.matrixWorld).invert().multiply(model.matrixWorld).multiply(motion).multiply(rest)
      if(track||motion===surface.hips)node.matrix.multiply(extra.makeRotationFromQuaternion(node.quaternion))
      node.matrixWorldNeedsUpdate=true
    }
    fitTail?.(surface.hips,surface.binding.coords,surface.soles)
  }
  // The first Apose frame has the broad library stance. Blend just the
  // upper limbs on its final frame so inspecting the mannequin keeps feet planted.
  function stand(mannequinWeight=0,idle?:IdlePose,tracked?:TrackedBody){
    apply('Apose',surface.duration('Apose'),mannequinWeight<1,idle,1-mannequinWeight,tracked)
  }
  function animate(frame:MotionFrame){
    const id=frame.external?'Apose':frame.id
    apply(id,frame.time,!frame.external&&((frame.stance??0)>0||id==='Standard_Walk'||id==='Wave'),
      frame.idle,frame.external?0:frame.stance,undefined,frame)
  }
  return {...surface,restore,apply,stand,animate}
}
