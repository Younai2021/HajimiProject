import * as T from 'three'
import { MToonMaterial } from '@pixiv/three-vrm-materials-mtoon'
import { colors,decode } from './buffers'
import type {RenderStyle} from './renderStyle'
import { fringeLight } from './fringeLight'
import { clamp } from './geometry'
import {eyebrow,expressionKeys,irisEffects,canine,lowerLid,browKeys} from './expressionRig'
import { FACE,type OcularPose } from './face'

type Surface={
  id:string,position:string,index:string,color:string,
  uv?:string,coverage?:string,scales?:Partial<Record<string,number>>,shapes?:Partial<Record<string,string>>
}

function geometry(p:Surface){
  const g=new T.BufferGeometry()
  const xyz=new Float32Array(decode(p.position))
  g.setAttribute('position',new T.BufferAttribute(xyz,3))
  g.setIndex(new T.BufferAttribute(new Uint32Array(decode(p.index)),1))
  g.setAttribute('color',colors(p.color,xyz.length/3))
  if(p.coverage){
    const alpha=new Uint8Array(decode(p.coverage))
    if(p.id.startsWith('Spark.')){
      const rgba=new Float32Array(alpha.length*4)
      const rgb=g.getAttribute('color').array
      for(let i=0;i<alpha.length;i++){
        for(let j=0;j<3;j++)rgba[4*i+j]=rgb[3*i+j]
        rgba[4*i+3]=alpha[i]/255
      }
      g.setAttribute('color',new T.BufferAttribute(rgba,4))
    }else g.setAttribute('coverage',new T.BufferAttribute(alpha,1,true))
  }
  if(p.uv)g.setAttribute('uv',new T.BufferAttribute(new Float32Array(decode(p.uv)),2))
  if(p.shapes){
    g.morphTargetsRelative=true
    g.morphAttributes.position=Object.entries(p.shapes).map(([key,bytes])=>{
      if(!bytes)throw new Error('Missing shape key '+key)
      const raw=new Int16Array(decode(bytes))
      if(xyz.length!==raw.length)throw new Error('Corrupt shape key in '+p.id)
      const units=p.scales?.[key]??8192
      const morph=new T.BufferAttribute(Float32Array.from(raw,v=>v/units),3)
      morph.name=key
      return morph
    })
  }
  g.computeVertexNormals()
  // Smooth the shared tangent across the rear UV seam.
  if(p.id==='Face'){
    const seam=new Map<string,number>(),normals=g.getAttribute('normal')
    const n=new T.Vector3(),other=new T.Vector3()
    for(let i=0;i<xyz.length;i+=3){
      if(Math.abs(xyz[i])>.035||xyz[i+1]>-.67)continue
      const key=xyz[i]+','+xyz[i+1]+','+xyz[i+2],first=seam.get(key)
      if(first===undefined){seam.set(key,i/3);continue}
      n.fromBufferAttribute(normals,i/3).add(other.fromBufferAttribute(normals,first)).normalize()
      normals.setXYZ(first,n.x,n.y,n.z)
      normals.setXYZ(i/3,n.x,n.y,n.z)
    }
  }
  return g
}

// Keep the painted complexion continuous over the native mouth loops
// and the independent eyelids. The mouth itself is open geometry.
function complexion(map:T.Texture,lids:boolean,fold?:T.Vector3){
  const skin=new MToonMaterial({
    vertexColors:true,ignoreVertexColor:false,side:T.DoubleSide,map,shadeMultiplyTexture:map,
    shadeColorFactor:new T.Color(.972,.748,.732),shadingShiftFactor:.03,shadingToonyFactor:.62,
    parametricRimColorFactor:new T.Color(.027,.015,.016),
    parametricRimFresnelPowerFactor:3,rimLightingMixFactor:0,fog:false
  })
  const afterMorph='#include <morphtarget_vertex>'
  if(lids){
    // The solid lid is joined edge for edge to the eye socket. Project
    // skin colour after morphing so a blink never drags the blush along.
    skin.vertexShader=skin.vertexShader.replace(afterMorph,
      afterMorph+'\n vUv=.5+.5*transformed.xy;')
  }else{
    Object.assign(skin.uniforms,{lipFold:{value:fold}})
    const varying='varying vec3 facePoint; varying float screenX,vermilion;\n'
    skin.vertexShader=varying+skin.vertexShader.replace(afterMorph,afterMorph+`
      // Retain the rose seam when it falls below a pixel at full length.
      vermilion=(1.-smoothstep(.033,.119,abs(position.x)))
        *(1.-smoothstep(.028,.074,abs(position.y+.59)))
        *smoothstep(.579,.629,position.z)*smoothstep(.061,.257,1.-color.g);
      facePoint=transformed;
      screenX=(modelViewMatrix*vec4(transformed,1.)).x;
    `)
    skin.fragmentShader='uniform vec3 lipFold;'+varying+skin.fragmentShader.replace('col += totalEmissiveRadiance;',`
      col += totalEmissiveRadiance;
      float small=smoothstep(.0039,.0098,abs(dFdx(screenX)));
      col=mix(col,vec3(.149,.034,.037),.89*small*vermilion);
      // A short pressure crease at the right corner, in deformed head
      // coordinates. Never project a screen-space stroke onto the profile.
      vec2 d=320.*(facePoint.xy-lipFold.xy);
      float y=d.y/11.8;
      float edge=abs(d.x-2.9*y*y-.42*y+.18);
      float aa=clamp(.57*fwidth(d.x),.39,2.6);
      float ink=(1.-smoothstep(.24,1.,abs(y)))*(1.-smoothstep(.45,1.15+aa,edge));
      col=mix(col,vec3(.156,.044,.058),ink*lipFold.z*smoothstep(.48,.56,facePoint.z));
    `)
  }
  skin.update(0)
  return skin
}

// Use only the reverse side of the same animated surface. A fixed
// thickness in head space avoids broken strokes on the underside of the
// chin, where neighbouring triangles have very different curvatures.
function jawInk(face:T.Mesh){
  const material=new T.ShaderMaterial({
    side:T.BackSide,depthWrite:false,
    vertexShader:`
      #include <common>
      #include <morphtarget_pars_vertex>
      varying float pigment;
      void main(){
        vec3 transformed=position;
        #include <morphtarget_vertex>
        float chin=smoothstep(.648,.791,-position.y);
        float cheek=smoothstep(.265,.405,abs(position.x));
        float line=smoothstep(.318,.527,-position.y)*max(chin,cheek);
        line*=smoothstep(-.33,.158,position.z);
        pigment=line;
        transformed+=normal*line*.0081;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(transformed,1.);
      }
    `,
    fragmentShader:`
      varying float pigment;
      void main(){
        if(pigment<.012)discard;
        gl_FragColor=vec4(mix(vec3(.421,.177,.174),vec3(.166,.037,.043),pigment),1.);
        #include <colorspace_fragment>
      }
    `
  })
  const outline=new T.Mesh(face.geometry,material)
  outline.morphTargetInfluences=face.morphTargetInfluences
  outline.raycast=()=>{}
  outline.name='下颌描边'
  outline.renderOrder=2
  face.add(outline)
}

// The front drawing lets the narrow ends of the eyebrows show through
// the fringe. Mark only the visible hair samples after other solid pieces
// (including the raised hand and the gold hairpin) have written their depth.
function fringeMask(model:T.Group){
  const fringe=model.getObjectByName('交叠刘海与贴脸发束') as T.Mesh<T.BufferGeometry,T.Material>
  if(!fringe)return
  fringe.renderOrder=3
  fringe.material.stencilWrite=true
  fringe.material.stencilRef=1
  fringe.material.stencilZPass=T.ReplaceStencilOp
  return fringe
}

// Only the ends show through the thin edge, like the linework in the
// drawing. Use the lash's own triangles and the same blink weights.
function hairlineInk(stroke:T.Mesh,lash=false){
  const paint=new T.MeshBasicMaterial({
    color:lash?0x792f46:0x664971,side:T.DoubleSide,transparent:true,depthWrite:false,
    forceSinglePass:true,depthFunc:T.GreaterDepth,stencilWrite:true,
    stencilRef:1,stencilFunc:T.EqualStencilFunc
  })
  const tint=new T.Mesh(stroke.geometry,paint)
  tint.morphTargetInfluences=stroke.morphTargetInfluences
  tint.raycast=()=>{}
  tint.name=lash?'鬓发下的睫尾':'刘海下的眉色'
  tint.renderOrder=1
  tint.onBeforeRender=()=>{
    const m=stroke.modelViewMatrix.elements
    const facing=m[10]/(Math.hypot(m[2],m[6],m[10])||1)
    paint.opacity=lash?.58*T.MathUtils.smoothstep(facing,.736,.98):.48*T.MathUtils.smoothstep(facing,.57,.941)
  }
  stroke.add(tint)
}

// The two irises share one atlas. Compress or relax the painted pupil
// inside its own ring, keeping the rim and the physical highlights fixed.
function pupilResponse(lens:T.MeshBasicMaterial,style:RenderStyle){
  const dilation={value:0}
  const shine={value:0},moisture={value:0},matte={value:0}
  const gaze={value:new T.Vector2()}
  lens.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,style.uniforms,{pupilDilation:dilation,eyeGaze:gaze,eyeShine:shine,tearLight:moisture,matteEye:matte})
    const varying='varying vec2 irisPoint,reflection;\n'
    shader.vertexShader=varying+'uniform float pupilDilation; uniform vec2 eyeGaze;\n'+shader.vertexShader.replace(
      '#include <uv_vertex>',`#include <uv_vertex>
      #ifdef USE_MAP
        vec2 center=vec2((vMapUv.x<.5?731.:1989.)/2720.,.5);
        vec2 delta=vMapUv-center;
        irisPoint=delta*vec2(2720./566.,1530./565.);
        float r=length(irisPoint);
        reflection=vec2(-.37,.33)-.24*normalize(normalMatrix[2]).xy
                   +vec2(-.213,.14)*eyeGaze;
        vMapUv-=delta*pupilDilation*(1.-smoothstep(.29,.78,r));
      #endif`)
    shader.fragmentShader=varying+'uniform vec4 toon; uniform float nightLight,eyeShine,tearLight,matteEye;\n'+shader.fragmentShader.replace(
      '#include <color_fragment>',`#include <color_fragment>
      #ifdef USE_MAP
        // Keep the warm rim of the lower iris. A cool window reflection
        // passes over the lens as the eye turns, underneath the fixed spark.
        vec2 q=irisPoint;
        float r=length(q);
        float rim=smoothstep(.68,.99,r);
        float cavity=smoothstep(-.08,.78,q.y+.31*q.x*q.x);
        float lower=smoothstep(.13,.64,-q.y)*(1.-smoothstep(.69,.89,r));
        vec2 arc=q-reflection;
        float feather=max(.018,.6*fwidth(r));
        float pane=1.-smoothstep(.047,.082+feather,abs(arc.y+.52*arc.x*arc.x-.23*arc.x));
        pane*=1.-smoothstep(.115,.223,abs(arc.x));
        vec2 dotUV=(arc-vec2(-.164,-.158))*vec2(.94,1.18);
        float glint=1.-smoothstep(.032,.059+feather,length(dotUV));
        float crescent=(1.-smoothstep(.014,.039+feather,abs(r-.742)))*lower;
        float clarity=1.-smoothstep(.13,.4,feather);
        vec3 under=diffuseColor.rgb*(1.-.29*rim-.21*cavity+.18*lower);
        vec3 glass=mix(vec3(.707,.86,1.),vec3(.41,.66,1.),nightLight);
        float reflected=(.19*pane+.69*glint+.24*crescent)*clarity*(1.-rim);
        vec3 iris=mix(diffuseColor.rgb,under,min(1.,toon.w));
        vec3 matteColor=diffuseColor.rgb;
        diffuseColor.rgb=mix(iris,glass,min(1.,reflected*toon.w));
        vec2 flare=abs(arc-vec2(.56,-.49));
        float spark=1.-smoothstep(.008,.027+feather,flare.x*flare.y+dot(flare,flare)*.4);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(1.,.97,.84),
          eyeShine*clarity*min(1.,.95*spark+.38*crescent+.23*pane+.12*lower));
        float meniscus=(1.-smoothstep(.019,.061+feather,abs(q.y+.62-.34*q.x*q.x)))
                       *(1.-smoothstep(.33,.71,abs(q.x)));
        float bead=1.-smoothstep(.035,.081+feather,length(q-vec2(.335,-.45)));
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(1.,.959,.941),
             tearLight*clarity*min(.93,.62*meniscus+.96*bead+.38*crescent));
        diffuseColor.rgb=mix(diffuseColor.rgb,matteColor,matteEye);
      #endif`)
  }
  return {dilation,gaze,shine,moisture,matte}
}

export function portrait(model:T.Group,layers:Surface[],style:RenderStyle,iris?:T.Texture){
  const face=model.getObjectByName(FACE) as T.Mesh<T.BufferGeometry,T.Material>
  const map=(face.material as T.MeshBasicMaterial).map!
  const fold=new T.Vector3()
  const skin=complexion(map,false,fold),lids=complexion(map,true)
  const fringe=fringeMask(model)
  if(fringe)fringeLight(fringe,[skin,lids],style)
  const flat=new T.MeshBasicMaterial({side:T.DoubleSide,vertexColors:true})
  const specular=new T.MeshBasicMaterial({side:T.DoubleSide,vertexColors:true,transparent:true,depthWrite:false,forceSinglePass:true})
  const lens=new T.MeshBasicMaterial({side:T.DoubleSide,vertexColors:true,map:iris??null})
  const {dilation,gaze,shine,moisture,matte}=pupilResponse(lens,style)
  const paintIris=irisEffects(lens)
  const parts:{id:string,mesh:T.Mesh,sign:number,optical:boolean,iris:boolean,apply:(mood:Record<string,number>)=>void}[]=[]
  for(const p of layers){
    const geo=geometry(p)
    if(p.id==='Face'){
      face.geometry.dispose()
      expressionKeys(geo)
      face.geometry=geo
      face.updateMorphTargets()
      face.material.dispose()
      face.material=skin
      const pos=geo.attributes.position
      let corner=0,best=Infinity
      for(let j=0;j<pos.count;j++){
        if(pos.getZ(j)<.52)continue
        const dist=(320*pos.getX(j)-41)**2+(320*pos.getY(j)+180.9)**2
        if(dist<best){best=dist;corner=j}
      }
      const point=new T.Vector3()
      face.userData.fold=(amount:number)=>{
        if(amount>0)face.getVertexPosition(corner,point)
        fold.set(point.x,point.y,amount)
      }
      jawInk(face)
      face.userData.blender=p.id
      continue
    }
    if(p.id==='Teeth'||p.id==='Tongue'){
      if(p.id==='Teeth')canine(geo)
      if(p.id==='Tongue'){
        const base=geo.attributes.position
        const tip=new T.BufferAttribute(new Float32Array(base.count*3),3)
        tip.name='吐舌'
        for(let i=0;i<base.count;i++){
          const x=base.getX(i),y=base.getY(i)
          const edge=T.MathUtils.smoothstep(-y,.596,.635)
          tip.setXYZ(i,-.18*x,-.045*edge,.076+.074*edge-.023*(x/.056)**2)
        }
        geo.morphAttributes.position!.push(tip)
      }
      const mesh=new T.Mesh(geo,flat)
      mesh.name=p.id
      mesh.userData.blender=p.id
      face.parent!.add(mesh)
      ;(face.userData.mouth??=[]).push(mesh)
      continue
    }
    const [id,side]=p.id.split('.')
    if(id==='Brows')browKeys(geo,side==='R'?-1:1)
    if(id==='Lids'||id==='Eyeball'||id==='Lashes')lowerLid(geo)
    const mesh=new T.Mesh(geo,id==='Lids'?lids:id==='Iris'?lens:id==='Spark'?specular:flat)
    if(id==='Spark')mesh.renderOrder=2
    if(id==='Brows'||id==='Lashes')hairlineInk(mesh,id==='Lashes')
    mesh.name=p.id
    mesh.userData.blender=p.id
    face.parent!.add(mesh)
    if(id==='Auricle')continue
    const sign=side==='R'?-1:1
    const values=mesh.morphTargetInfluences!
    const channels=geo.morphAttributes.position?.map(a=>a.name)??[]
    parts.push({id,mesh,sign,iris:id==='Iris'||id==='Spark',optical:id==='Eyeball'||id==='Iris'||id==='Spark',
      apply:weights=>{
        for(let i=0;i<channels.length;i++)values[i]=weights[channels[i]]??0
      }})
  }
  const move:OcularPose=(pose,blink,x,y,tracked)=>{
    const w=pose.w
    const e=pose.emotion
    const a=e?.acting
    const tremble=.5+.5*Math.sin(pose.time*19)
    matte.value=clamp(w.空洞眼+w.漫画震惊脸+w.加载中+w.蚊香眼)
    const lower=clamp(.31*w.强忍眼泪+.38*w.撒娇脸+.56*w.挑衅脸+.53*w.滑稽脸+(a?.lower??0)+.63*w.委屈+.26*w.得意+.28*w.猫猫嘴+
      .48*w.猫猫笑+.37*w.小虎牙+.35*w.咬唇+.19*w.歪嘴+.20*w.嘟嘴)
    moisture.value=clamp(.85*w.撒娇脸+.54*w.软萌脸+.55*w.泪眼汪汪+.38*w.强忍眼泪+(a?.wet??0)+.84*w.委屈+.39*w.害羞+.30*w.咬唇+.23*w.猫猫笑)
    shine.value=clamp(w.馋嘴脸+.38*w.软萌脸+(.18+.46*tremble)*w.泪眼汪汪+(e?.glint??0)+.44*w.小虎牙+.38*w.猫猫笑+.35*moisture.value)
    paintIris(w,pose.time)
    dilation.value=.048*w.微笑+.10*w.害羞+.072*w.委屈+.064*w.疑惑
      -.15*w.害怕-.106*w.惊讶-.075*w.生气-.09*(tracked?.wide??0)
    if(e)dilation.value+=.078*e.w.期待-.25*e.w.惊吓-.14*e.startle
    dilation.value=clamp(dilation.value+(a?.pupil??0)+.095*w.委屈+.07*w.猫猫笑,-.37,.39)
    dilation.value=clamp(dilation.value+.21*w.撒娇脸+.24*w.软萌脸+.12*w.馋嘴脸-.21*w.炸毛脸-.23*w.滑稽脸,-.37,.39)
    const simplified=w.晕眩+w.死机+matte.value>.5
    const dot=w.豆豆眼>.5
    // Linked reactions already steer both eyes and the neck. Keep the
    // painted presets' gaze bias only on their unlinked contribution.
    const shy=w.害羞-(e?.w.害羞??0),query=w.疑惑-.6*(e?.w.好奇??0),flat=w.无语-.62*(e?.w.无聊??0)
    const bias=shy+query+flat
    x=x*(1-.76*bias)+.39*shy-.46*query-.57*flat
    y=y*(1-.76*bias)+.56*shy-.41*query
    const aside=w.滑稽脸+w.装傻脸+w.吃醋脸+w.嫌弃脸
    x=clamp(x*(1-.86*aside)+.93*w.滑稽脸-.64*w.装傻脸-.77*w.吃醋脸+.42*w.嫌弃脸,-1,1)
    y=clamp(y*(1-.72*aside)-.37*w.装傻脸-.18*w.撒娇脸-.19*w.嫌弃脸+.26*w.融化脸,-1,1)
    gaze.value.set(x,y)
    for(const sign of [-1,1]){
      const joy=clamp(pose.joy+(sign<0?pose.wink:0))
      const half=.29*w.陶醉脸+.49*w.融化脸+.22*w.坏笑脸+.34*w.挑衅脸+.43*w.嫌弃脸+
        .25*w.吃醋脸+.19*w.偷笑脸+.1*w.窃喜脸+.13*w.空洞眼+(sign>0?.24*w.滑稽脸:.17*w.坏笑脸)+
        .49*w.困倦+.35*w.无语+.27*w.得意+.21*w.黑化+.17*w.猫猫嘴+
        .12*w.生气+.09*w.鼓腮+(sign>0?.16*query:0)+.53*(e?.yawn??0)+.045*Math.max(0,sign*(e?.brow??0))
      const lid=Math.max(blink,e?(sign>0?e.other:e.blink):0)
      const shut=clamp(tracked?(sign>0?tracked.blinkL:tracked.blinkR):pose.closed+half+(1-joy-pose.closed-half)*lid,0,1-joy)
      const open=clamp(1-joy-shut)
      const weights:Record<string,number>={
        Blink:shut,Joy:joy,Wide:pose.surprise*open,Shy:pose.shy*open,
        Down:pose.down,Up:pose.up,Out:clamp(sign*x),In:clamp(-sign*x),
        Rise:clamp(-y),Fall:clamp(y)
      }
      // Blend the lids within their sculpted range. A closing arc replaces
      // the pitched aperture, while the iris can still move underneath.
      const pitch=open*clamp(1-pose.surprise-pose.shy)
      const follow=pitch*clamp(1-pose.down-pose.up)
      const aperture={...weights,
        Proud:clamp(w.得意+.51*w.歪嘴+.35*w.小虎牙+.28*w.滑稽脸+.43*w.嫌弃脸),
        Plead:clamp(w.委屈+.43*w.咬唇+.30*w.抿嘴+.9*w.撒娇脸+.49*w.泪眼汪汪+.43*w.强忍眼泪+.38*w.装傻脸),
        Scowl:w.生气+.36*w.炸毛脸,Puff:clamp(w.鼓腮+.64*w.嘟嘴),Kitten:w.猫猫嘴+w.猫猫笑+.58*w.软萌脸,
        Lower:lower*open*(1-.57*clamp(pose.surprise)),Down:pose.down*pitch,Up:pose.up*pitch,
        FollowUp:weights.Rise*follow,FollowDown:weights.Fall*follow}
      for(const part of parts){
        if(part.sign!==sign)continue
        if(part.optical)part.mesh.visible=open>.005&&!(part.id==='Spark'&&simplified)
        if(part.id==='Lashes')part.mesh.visible=!dot
        if(part.id==='Brows'){
          const brow=eyebrow(w,sign)
          if(e){
            brow.height+=.021*sign*e.brow
            brow.angle-=.039*e.brow
          }
          if(a)brow.height+=.048*a.brow
          if(tracked){
            const lift=sign>0?tracked.browL:tracked.browR
            brow.height+=.055*lift
            brow.angle-=sign*.18*lift
          }
          part.mesh.rotation.z=brow.angle
          part.mesh.position.x=sign*.36*(1-Math.cos(brow.angle))+.11*Math.sin(brow.angle)
          part.mesh.position.y=brow.height-sign*.36*Math.sin(brow.angle)+.11*(1-Math.cos(brow.angle))
        }
        part.apply(part.iris?weights:aperture)
      }
    }
  }
  face.userData.eyes=move
  const key=new T.DirectionalLight(0xffffff,.54*Math.PI)
  key.position.set(-1.5,3.2,4.5)
  model.add(key,key.target,new T.AmbientLight(0xffffff,.46*Math.PI))
}
