import * as T from 'three'
import { MToonMaterial } from '@pixiv/three-vrm-materials-mtoon'
import { colors,decode } from './buffers'
import { clamp } from './geometry'
import {eyebrow,expressionKeys,irisEffects} from './expressionRig'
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
function complexion(map:T.Texture,lids:boolean){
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
    const varying='varying float screenX,vermilion;\n'
    skin.vertexShader=varying+skin.vertexShader.replace(afterMorph,afterMorph+`
      // Retain the rose seam when it falls below a pixel at full length.
      vermilion=(1.-smoothstep(.033,.119,abs(position.x)))
        *(1.-smoothstep(.028,.074,abs(position.y+.59)))
        *smoothstep(.64,.69,position.z)*smoothstep(.061,.257,1.-color.g);
      screenX=(modelViewMatrix*vec4(transformed,1.)).x;
    `)
    skin.fragmentShader=varying+skin.fragmentShader.replace('col += totalEmissiveRadiance;',`
      col += totalEmissiveRadiance;
      float small=smoothstep(.0039,.0098,abs(dFdx(screenX)));
      col=mix(col,vec3(.149,.034,.037),.89*small*vermilion);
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
        float cheek=smoothstep(.218,.384,abs(position.x));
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
    paint.opacity=lash?.72*T.MathUtils.smoothstep(facing,.736,.98):.48*T.MathUtils.smoothstep(facing,.57,.941)
  }
  stroke.add(tint)
}

export function portrait(model:T.Group,layers:Surface[],iris?:T.Texture){
  const face=model.getObjectByName(FACE) as T.Mesh<T.BufferGeometry,T.Material>
  const map=(face.material as T.MeshBasicMaterial).map!
  const skin=complexion(map,false),lids=complexion(map,true)
  fringeMask(model)
  const flat=new T.MeshBasicMaterial({side:T.DoubleSide,vertexColors:true})
  const specular=new T.MeshBasicMaterial({side:T.DoubleSide,vertexColors:true,transparent:true,depthWrite:false,forceSinglePass:true})
  const lens=new T.MeshBasicMaterial({side:T.DoubleSide,vertexColors:true,map:iris??null})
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
      jawInk(face)
      face.userData.blender=p.id
      continue
    }
    if(p.id==='Teeth'||p.id==='Tongue'){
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
    const mesh=new T.Mesh(geo,id==='Lids'?lids:id==='Iris'?lens:id==='Spark'?specular:flat)
    if(id==='Spark')mesh.renderOrder=2
    if(id==='Brows'||id==='Lashes')hairlineInk(mesh,id==='Lashes')
    mesh.name=p.id
    mesh.userData.blender=p.id
    face.parent!.add(mesh)
    if(id==='Auricle')continue
    const sign=side==='R'?-1:1
    const values=mesh.morphTargetInfluences!
    const channels=Object.keys(p.shapes??{})
    parts.push({id,mesh,sign,iris:id==='Iris'||id==='Spark',optical:id==='Eyeball'||id==='Iris'||id==='Spark',
      apply:weights=>{
        for(let i=0;i<channels.length;i++)values[i]=weights[channels[i]]??0
      }})
  }
  const move:OcularPose=(pose,blink,x,y)=>{
    const w=pose.w
    paintIris(w,pose.time)
    const simplified=w.晕眩+w.死机>.5
    const dot=w.豆豆眼>.5
    const bias=w.害羞+w.疑惑+w.无语
    x=x*(1-.76*bias)+.39*w.害羞-.46*w.疑惑-.57*w.无语
    y=y*(1-.76*bias)+.56*w.害羞-.41*w.疑惑
    for(const sign of [-1,1]){
      const joy=clamp(pose.joy+(sign<0?pose.wink:0))
      const half=.49*w.困倦+.35*w.无语+.27*w.得意+.21*w.黑化+.17*w.猫猫嘴+
        .12*w.生气+.09*w.鼓腮+(sign>0?.16*w.疑惑:0)
      const shut=pose.closed+half+(1-joy-pose.closed-half)*blink
      const open=clamp(1-joy-shut)
      const weights:Record<string,number>={
        Blink:shut,Joy:joy,Wide:pose.surprise*open,Shy:pose.shy*open,
        Down:pose.down,Up:pose.up,Out:clamp(sign*x),In:clamp(-sign*x),
        Rise:clamp(-y),Fall:clamp(y)
      }
      // Blend the lids within their sculpted range. A closing arc replaces
      // the pitched aperture, while the iris can still move underneath.
      const pitch=open*clamp(1-pose.surprise-pose.shy)
      const aperture={...weights,Down:pose.down*pitch,Up:pose.up*pitch}
      for(const part of parts){
        if(part.sign!==sign)continue
        if(part.optical)part.mesh.visible=open>.005&&!(part.id==='Spark'&&simplified)
        if(part.id==='Lashes')part.mesh.visible=!dot
        if(part.id==='Brows'){
          const brow=eyebrow(w,sign)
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
