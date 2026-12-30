import * as T from 'three'
import {decode} from './buffers'
import atlas from './generated/pcSkin.json'
import shirt from './generated/pcBodice.json'
import type {GarmentContext} from './pcGarment'
import type {RenderStyle} from './renderStyle'

const shorts=(s:string)=>new Uint16Array(decode(s))
export const skinSeams=shorts(atlas.copies)
const faces=shorts(atlas.faces),uv=shorts(atlas.uv)
const ao=new Uint8Array(decode(atlas.ao))

// Reserve a layer for the actual animated garment and lock vertices. Render
// only these casters so the skin never shadows itself through an open seam.
function castShadows(model:T.Group,root:T.Group){
  const target=new T.WebGLRenderTarget(768,1024)
  target.depthTexture=new T.DepthTexture(target.width,target.height,T.UnsignedIntType)
  const light=new T.OrthographicCamera(-5.5,5.5,7.35,-7.35,.1,30.1)
  light.position.set(-.96,2.08,13)
  light.lookAt(0,-4,0)
  light.updateMatrixWorld()
  const local=light.matrix.clone()
  const projection=new T.Matrix4().multiplyMatrices(light.projectionMatrix,light.matrixWorldInverse)
  light.layers.set(6)
  // Reuse the moving hair vertex program, including spring offsets, but
  // don't evaluate paint, glints or trim colours during the depth pass.
  const casters:{mesh:T.Mesh,depth:T.Material,original:T.Material}[]=[]
  const plain=new T.MeshDepthMaterial({colorWrite:false,side:T.DoubleSide})
  function caster(mesh:T.Object3D){
    if(!(mesh instanceof T.Mesh))return
    const original=mesh.material
    let depth:T.Material=plain
    if(original instanceof T.ShaderMaterial){
      depth=new T.ShaderMaterial({
        colorWrite:false,side:original.side,defines:original.defines,uniforms:original.uniforms,
        vertexColors:original.vertexColors,vertexShader:original.vertexShader,
        fragmentShader:'void main(){gl_FragColor=vec4(0.);}'
      })
    }
    mesh.layers.enable(6)
    casters.push({mesh,depth,original})
  }
  root.traverse(caster)
  model.traverse(m=>{
    if(['Hair','Fringe','Swept'].includes(m.userData.blender))caster(m)
  })
  light.matrixAutoUpdate=false
  const render=(renderer:T.WebGLRenderer,scene:T.Scene)=>{
    if(!root.visible)return
    model.updateWorldMatrix(true,false)
    light.matrix.multiplyMatrices(model.matrixWorld,local)
    light.matrixWorldNeedsUpdate=true
    const old=renderer.getRenderTarget()
    renderer.setRenderTarget(target)
    try{
      for(const layer of casters)layer.mesh.material=layer.depth
      renderer.render(scene,light)
    }finally{
      for(const layer of casters)layer.mesh.material=layer.original
      renderer.setRenderTarget(old)
    }
  }
  return {projection,texture:target.depthTexture,render}
}

export function pcSkin(model:T.Group,ctx:GarmentContext,g:T.BufferGeometry,style:RenderStyle,ready?:()=>void){
  const {base,palette,bones}=ctx,n=base.length/3
  if(ao.length!==n||uv.length!==2*(n+skinSeams.length)||ctx.faces.length!==faces.length||
     faces.some((v,i)=>(v<n?v:skinSeams[v-n])!==ctx.faces[i]))throw Error('Rebake PC skin for this topology')
  const bind=new Float32Array(base.length+skinSeams.length*3)
  const recess=new Uint8Array(n+skinSeams.length)
  // Only the dressed shader receives the pressure field. Leave rig
  // coordinates, pose contacts and the unclothed preview unchanged.
  const pressure=new Float32Array(n+skinSeams.length)
  pressure.set(new Float32Array(decode(shirt.pressure)))
  bind.set(base)
  recess.set(ao)
  for(let j=0;j<skinSeams.length;j++){
    const v=skinSeams[j]
    bind.set(base.subarray(3*v,3*v+3),3*(n+j))
    recess[n+j]=ao[v]
    pressure[n+j]=pressure[v]
  }
  g.setAttribute('uv',new T.BufferAttribute(uv,2,true))
  g.setAttribute('recess',new T.BufferAttribute(recess,1,true))
  g.setAttribute('pressure',new T.BufferAttribute(pressure,1))
  g.setAttribute('restPoint',new T.BufferAttribute(bind,3))
  const shadows=castShadows(model,ctx.root)
  const folds=new T.Vector4()
  const normal={value:null as T.Texture|null}
  const amplitude={value:0}
  if(typeof Image!=='undefined'){
    const image=new Image()
    image.onload=()=>{
      const map=new T.Texture(image)
      map.colorSpace=T.NoColorSpace
      map.needsUpdate=true
      normal.value=map
      amplitude.value=.64
      ready?.()
    }
    image.src='data:image/png;base64,'+atlas.normal
  }
  const skin=new T.ShaderMaterial({
    name:'Body · 着装皮肤',side:T.DoubleSide,
    uniforms:{
      ...style.uniforms,detail:normal,normalGain:amplitude,folds:{value:folds},
      lightSpace:{value:shadows.projection},casterDepth:{value:shadows.texture}
    },
    vertexShader:`
      attribute vec3 restPoint;
      attribute float pressure;
      attribute float recess;
      uniform mat4 lightSpace;
      varying vec3 bind,posed,N,shadowUV,eye;
      varying vec2 tex;
      varying float cavity;
      void main(){
        bind=restPoint;
        posed=position-pressure*normal;
        tex=uv;
        N=normal;
        cavity=recess;
        eye=vec3(modelViewMatrix[0].z,modelViewMatrix[1].z,modelViewMatrix[2].z);
        shadowUV=(lightSpace*vec4(posed,1.)).xyz*.5+.5;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(posed,1.);
      }
    `,
    fragmentShader:skinPaint
  })

  // Joint angles come from the current palette, even for a paused clip.
  const joint=(a:string,b:string,column:number)=>{
    const i=bones.indexOf(a)*12+column,j=bones.indexOf(b)*12+column
    return ()=>T.MathUtils.smoothstep(1-palette[i]*palette[j]-palette[i+4]*palette[j+4]-palette[i+8]*palette[j+8],.012,1.2)
  }
  const knees=['L','R'].map(s=>joint('UpperLeg_'+s,'LowerLeg_'+s,1))
  const elbows=['L','R'].map(s=>joint('UpperArm_'+s,'LowerArm_'+s,0))
  return {skin,faces,shadow:shadows.render,update(){
    folds.set(knees[0](),knees[1](),elbows[0](),elbows[1]())
  }}
}

// Paint is evaluated in the fitted, undeformed PC frame. Narrow marks keep
// sub-vertex detail and move with the same triangles as the normal texture.
const skinPaint=/* glsl */`
  #define USE_NORMALMAP_TANGENTSPACE
  #include <normalmap_pars_fragment>
  uniform sampler2D detail,casterDepth;
  uniform float normalGain;
  uniform vec4 folds;
  uniform vec4 toon;
  uniform float nightLight;
  uniform bool economy;
  varying vec3 bind,posed,N,shadowUV,eye;
  varying vec2 tex;
  varying float cavity;
  float bell(float x){return exp(-x*x);}
  float spot(float x,float y){return exp(-x*x-y*y);}
  // Filter the depth comparisons, not the depths. A tent kernel avoids
  // stepped edges on the shoulders when a strand crosses multiple texels.
  float contact(){
    ivec2 size=textureSize(casterDepth,0);
    vec2 p=shadowUV.xy*vec2(size)-.5;
    if(any(lessThan(p,vec2(2.)))||any(greaterThan(p,vec2(size)-3.)))return 0.;
    vec2 f=fract(p);
    float total=0.;
    if(economy){
      for(int j=0;j<=1;j++)for(int i=0;i<=1;i++){
        vec2 w=1.-abs(vec2(i,j)-f);
        float dz=(shadowUV.z-texelFetch(casterDepth,ivec2(p)+ivec2(i,j),0).x)*30.;
        total+=w.x*w.y*smoothstep(.004,.060,dz)*(1.-smoothstep(.40,1.22,dz));
      }
      return total;
    }
    for(int j=-1;j<=2;j++)for(int i=-1;i<=2;i++){
      vec2 w=2.-abs(vec2(i,j)-f);
      float dz=(shadowUV.z-texelFetch(casterDepth,ivec2(p)+ivec2(i,j),0).x)*30.;
      total+=w.x*w.y*smoothstep(.004,.060,dz)*(1.-smoothstep(.40,1.22,dz));
    }
    return total*.0625;
  }
  void main(){
    vec3 n=normalize(N)*(gl_FrontFacing?1.:-1.);
    if(!economy){
      mat3 frame=getTangentFrame(posed,n,tex);
      vec3 map=texture2D(detail,tex).xyz*2.-1.;
      n=normalize(n+frame[0]*map.x*normalGain+frame[1]*map.y*normalGain);
    }
    vec3 view=normalize(eye);
    vec3 key=normalize(vec3(-.33,.72,.82));
    float lit=dot(n,key),facing=max(0.,dot(n,view));
    float shade=.59*(1.-smoothstep(-.27,.65,lit))+.41*(1.-smoothstep(.05,.98,lit));
    float roll=toon.y*2.4+.018+fwidth(lit);
    float plane=1.-smoothstep(.22-roll,.22+roll,lit);
    shade=mix(shade,plane,.48*toon.x);
    float edge=pow(1.-facing,2.);
    float occlusion=contact()*smoothstep(-.02,.58,dot(n,normalize(vec3(-.074,.468,1.))));
    float x=abs(bind.x),d=-bind.y,z=bind.z;
    float bend=bind.x>0.?folds.x:folds.y;
    float elbow=bind.x>0.?folds.z:folds.w;
    float relief=cavity;
    float warm=0.,crease=0.,wash=0.,gleam=0.,shine=0.;
    // The patella is asymmetric: a shorter inner fold, a longer outer
    // plane and a very soft transition into the tibia under the cap.
    if(d>4.38){
      float u=x-.48,v=d-6.76;
      float front=smoothstep(.15,.36,z+.23*v);
      float h=v-(u>0.?.033:-.02);
      float arc=abs(u)-(.157-(u>0.?.30:.215)*v-.12*v*v);
      float fold=bell(h/(u>0.?.175:.130))*front;
      warm+=spot(u/.33,v/.32)*.24+.085*bell(v/.48);
      wash+=front*(.19*spot(u/.162,(v-.146+.9*u*u)/.068)
             +.085*spot((u-.02)/.116,(v-.237)/.154));
      wash+=.34*fold*bell((arc-.016)/.045);
      crease+=fold*(.57+.13*bend)*bell(arc/.012);
      gleam+=front*.40*spot((u+.012)/.132,(v+.086)/.085);
      shine+=front*(.82*spot((bind.x-sign(bind.x)*.48+.026)/.022,(v+.147)/.023)
              +.34*spot((bind.x-sign(bind.x)*.48+.067)/.011,(v+.136)/.012));
      // Posterior knee crease, thigh contact, shin stripe and ankle planes.
      wash+=(1.-front)*(.17+.32*bend)*spot(u/.182,(v-.036-.24*u)/.046);
      wash+=.20*bell((x-.205)/.125)*bell((d-5.28)/.85);
      gleam+=.18*spot((u-.034)/.125,(d-5.93)/.60)*smoothstep(.29,.53,z);
      gleam+=.22*spot((u-.022)/.075,(d-8.15)/.95)*smoothstep(.01,.19,z);
      warm+=.18*bell((d-9.97)/.24)+.19*smoothstep(10.19,10.57,d);
      wash+=.15*bell((d-10.09)/.067)*smoothstep(.066,.185,abs(u));
    }
    // Lower ribcage, obliques and the actual centre of the navel pit.
    if(d>2.32&&d<4.32&&z>.43){
      float y=d-3.371;
      relief*=1.-.69*spot(x/.13,y/.22);
      warm+=.10*spot(x/.22,y/.28);
      wash+=.21*spot(x/.066,(y+.014)/.135)+.16*spot((x-.395+.17*y)/.119,(y+.14)/.46);
      crease+=1.36*spot((bind.x-.033*y)/.0125,y/.063)+.17*spot(x/.028,(y+.028)/.053);
      gleam+=.29*spot(x/.046,(y-.083)/.026)+.14*spot((x-.178)/.128,(y+.11)/.31);
    }
    if(d<2.5){
      float shoulder=spot((x-.893)/.34,(d-1.421)/.32);
      occlusion*=1.-.23*shoulder;
      float front=smoothstep(.025,.229,z);
      warm+=.27*shoulder+.20*bell((x-2.247)/.228)+.14*smoothstep(3.42,4.21,x);
      float hollow=spot((x-.879)/.24,(d-1.683)/.113);
      wash+=.46*hollow+.28*front*spot((x-.64)/.24,(d-1.364-.26*(x-.5))/.059);
      crease+=front*.36*spot((x-.931)/.153,(d-1.686+.08*(x-.93))/.022);
      gleam+=.22*shoulder*front;
      shine+=(.66*spot((x-.816)/.044,(d-1.38+.21*(x-.816))/.029)
             +.39*spot((x-.822)/.016,(d-1.383)/.016))*front;
      wash+=(.16+.36*elbow)*spot((x-2.25)/.06,(d-1.58)/.13);
      gleam+=.15*spot((x-2.83)/.42,(d-1.45)/.081)*front;
      wash+=.18*bell((x-3.67)/.065)+.16*bell((d-.988)/.167);
      if(x>3.72){
        // Shallow palm lines and knuckle folds follow the bind surface
        // through opposite wrist turns, including a closed fist.
        float palm=smoothstep(1.52,1.58,d);
        float u=x-4.013;
        float arch=z+.028+2.6*(u+.074)*(u+.074);
        wash+=palm*(.13*spot(u/.146,arch/.018)+
              .12*spot((u-.105+.31*z)/.019,(z+.11)/.133));
        if(x>4.035&&z<.148){
          // Tip, transverse centre, nail bed depth and middle joint.
          vec4 finger=z>.016?vec4(4.716,.063,1.494,4.412):
                      z>-.089?vec4(4.775,-.044,1.467,4.449):
                      z>-.188?vec4(4.708,-.137,1.479,4.399):
                                vec4(4.538,-.238,1.48,4.302);
          float v=z-finger.y;
          float knuckle=x-finger.w+2.4*v*v;
          float axis=bell(v/.036);
          warm+=axis*(.17*bell(knuckle/.048)+.18*bell((x-finger.x)/.083));
          wash+=axis*.16*(bell(knuckle/.009)+.68*bell((knuckle-.019)/.005)
                +.79*bell((x-finger.x+.155+1.72*v*v)/.008));
          gleam+=.18*spot((knuckle+.04)/.035,v/.028);
          float top=1.-smoothstep(.009,.025,d-finger.z);
          float tip=x-finger.x+.071;
          float nail=length(vec2(tip/.059,v/.032));
          float bed=top*(1.-smoothstep(.82,1.08,nail));
          warm+=.12*bed;
          crease+=.22*top*bell((nail-.99)/.114);
          gleam+=bed*(.18+.62*smoothstep(.026,.052,tip));
          shine+=.65*bed*spot((tip+.009)/.019,(v-.012)/.006);
        }else if(z>.24){
          float tip=.79*(x-4.192)+.61*(z-.335);
          float across=d-1.714-.33*tip;
          float nail=length(vec2(tip/.069,across/.042));
          float top=smoothstep(.004,.024,z-.317-.64*(x-4.192));
          crease+=.22*top*bell((nail-1.)/.126);
          gleam+=top*(1.-smoothstep(.86,1.08,nail))*(.17+.39*smoothstep(.028,.057,tip));
        }
      }
    }
    vec3 col=mix(vec3(1.,.842,.795),vec3(.896,.335,.37),min(warm,.6));
    col*=1.-vec3(.132,.305,.277)*shade;
    col*=1.-vec3(.08,.18,.133)*edge;
    col*=1.-vec3(.24,.56,.48)*min(1.,wash+.79*relief);
    col=mix(col,vec3(.42,.136,.157),min(.90,.69*crease));
    vec3 halfDir=key+view;
    float sheen=pow(max(dot(n,halfDir)/max(.001,length(halfDir)),0.),26.);
    col=mix(col,vec3(1.,.962,.888),min(.68,gleam+.105*sheen));
    col=mix(col,vec3(1.,.992,.958),shine*smoothstep(.12,.62,lit));
    col*=1.-vec3(.19,.368,.316)*occlusion*(.84+.40*toon.x);
    col*=mix(vec3(1.),vec3(.861,.879,1.013),nightLight);
    vec3 bounce=mix(vec3(1.,.805,.912),vec3(.64,.755,1.),nightLight);
    col=mix(col,bounce,edge*toon.z*(.32+.19*nightLight)*(1.-occlusion));
    gl_FragColor=vec4(col,1.);
    #include <colorspace_fragment>
  }
`
