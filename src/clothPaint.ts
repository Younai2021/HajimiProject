import * as T from 'three'

const smooth=T.MathUtils.smoothstep

// Hand-painted half tones along the two waist darts and the pulled
// corners of the train. A narrow valley gives way to a wider lit cheek.
// Work once in pattern space so these marks bend with the actual cloth.
export function drapeFold(x:number,d:number,z:number){
  const r=Math.abs(x),v=d-3.28
  if(v<=0)return 0
  const bell=(t:number)=>Math.exp(-t*t)
  const pleat=(t:number)=>.73*bell((t-1.54)*.6)-bell(t)
  const apron=1-smooth(r,.56,.79)
  const center=z>.24?apron*(
    pleat((x+.19+.059*v-.048*v*v)/(.032+.064*v))*bell((v-.91)/.66)
    +.83*pleat((.27+.09*v-x)/(.046+.043*v))*bell((v-.52)/.58)):0
  // Skew the side fold towards the trailing edge as the satin spreads.
  const u=r-.39*Math.abs(z)-.37*v+.105*v*v
  const wing=(1-apron)*bell((v-1.55)/1.19)*(
    pleat((u-.66)/(.054+.039*v))+.8*pleat((1.08-u)/(.11+.02*v)))
  return smooth(v,0,.36)*(center+wing)
}

// The saved panels, stitches and gems share a draw call. Preserve that
// batching and the painted colour boundaries, including gilt inset into
// the same triangles as the dark apron. Only the gems have isolated facets.
function tailor(mesh:T.Mesh){
  const g=mesh.geometry,p=g.attributes.position as T.BufferAttribute
  const rgb=g.attributes.color,faces=g.index!.array
  const sleeve=mesh.userData.garment.startsWith('Arm.')
  const corners=new Uint8Array(p.count)
  for(let i=0;i<faces.length;i++)corners[faces[i]]++
  const finish=new Float32Array(4*p.count),dart=new Float32Array(p.count)
  for(let i=0,j=0;i<p.count;i++,j+=4){
    const r=rgb.getX(i),green=rgb.getY(i),b=rgb.getZ(i)
    // Distance along the cut, in unposed units. This follows the weave
    // around the elbow even when the wrist points above the shoulder.
    const x=p.getX(i),d=-p.getY(i)
    finish[j]=d+(sleeve?.37*x:0)
    if(mesh.userData.garment==='Skirt')dart[i]=drapeFold(x,d,p.getZ(i))
    const gold=smooth(r-b,.032,.14)*smooth(r,.085,.34)
    finish[j+1]=gold
    finish[j+2]=(1-gold)*smooth(green,.21,.57)*(1-smooth(b-green,.16,.4))
    finish[j+3]=corners[i]<=2?1:0
  }
  g.setAttribute('finish',new T.BufferAttribute(finish,4))
  g.setAttribute('dart',new T.BufferAttribute(dart,1))
  const normal=new T.BufferAttribute(new Float32Array(3*p.count),3).setUsage(T.DynamicDrawUsage)
  g.setAttribute('normal',normal)
  const xyz=p.array,N=normal.array
  let last=-1
  // Accumulate area-weighted normals in place. Normalize in the vertex
  // shader so collapsed folds and zero-area seam triangles stay harmless.
  return ()=>{
    if(!mesh.visible||p.version===last)return
    last=p.version
    N.fill(0)
    for(let i=0;i<faces.length;i+=3){
      const a=3*faces[i],b=3*faces[i+1],c=3*faces[i+2]
      const x=xyz[b]-xyz[a],y=xyz[b+1]-xyz[a+1],z=xyz[b+2]-xyz[a+2]
      const u=xyz[c]-xyz[a],v=xyz[c+1]-xyz[a+1],w=xyz[c+2]-xyz[a+2]
      const nx=y*w-z*v,ny=z*u-x*w,nz=x*v-y*u
      N[a]+=nx;N[a+1]+=ny;N[a+2]+=nz
      N[b]+=nx;N[b+1]+=ny;N[b+2]+=nz
      N[c]+=nx;N[c+1]+=ny;N[c+2]+=nz
    }
    normal.needsUpdate=true
  }
}

// Install before pcSkin saves its shadow casters. Both receivers then use
// the same projection, posed depth map and frame, with no extra render pass.
export function clothPaint(root:T.Group){
  const cloth=new T.ShaderMaterial({
    name:'星纱 · 缎面与褶边',vertexColors:true,side:T.DoubleSide,
    uniforms:{lightSpace:{value:new T.Matrix4()},casterDepth:{value:null}},
    vertexShader:`
      attribute vec4 finish;
      attribute float dart;
      uniform mat4 lightSpace;
      varying vec3 base,posed,N,eye,shadowUV;
      varying vec4 fabric;
      varying float relief;
      void main(){
        base=color;
        relief=dart;
        fabric=finish;
        posed=position;
        N=normal*inversesqrt(max(dot(normal,normal),1e-20));
        eye=vec3(modelViewMatrix[0].z,modelViewMatrix[1].z,modelViewMatrix[2].z);
        shadowUV=(lightSpace*vec4(position,1.)).xyz*.5+.5;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }
    `,
    fragmentShader:silk
  })
  const refresh:(()=>void)[]=[]
  for(const mesh of root.children){
    if(!(mesh instanceof T.Mesh)||!['Bodice','Arm.L','Arm.R','Skirt'].includes(mesh.userData.garment))continue
    refresh.push(tailor(mesh))
    mesh.material=cloth
  }
  return (light:T.ShaderMaterial['uniforms'])=>{
    cloth.uniforms.lightSpace.value=light.lightSpace.value
    cloth.uniforms.casterDepth.value=light.casterDepth.value
    for(const update of refresh)update()
  }
}

const silk=/* glsl */`
  uniform sampler2D casterDepth;
  varying vec3 base,posed,N,eye,shadowUV;
  varying vec4 fabric;
  varying float relief;
  vec3 unit(vec3 p){return p*inversesqrt(max(dot(p,p),1e-20));}

  // A short, feathered cast under the outer skirt and sleeve cuffs.
  // Restrict the transfer to nearby layers and taper it off at grazing
  // angles, where a fold would otherwise pick up its own shadow.
  float contact(vec3 n){
    float facing=dot(n,normalize(vec3(-.074,.468,1.)));
    ivec2 size=textureSize(casterDepth,0);
    vec2 p=shadowUV.xy*vec2(size)-.5;
    if(facing<=.18||any(lessThan(p,vec2(1.)))||any(greaterThan(p,vec2(size)-2.)))return 0.;
    float bias=.009+.024*(1.-facing);
    ivec2 center=ivec2(p+.5);
    vec2 f=p-vec2(center);
    float total=0.;
    for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){
      vec2 delta=abs(vec2(i,j)-f),d=1.5-delta;
      vec2 w=mix(.75-delta*delta,.5*d*d,step(vec2(.5),delta));
      float dz=(shadowUV.z-texelFetch(casterDepth,center+ivec2(i,j),0).x)*30.;
      total+=w.x*w.y*smoothstep(bias,bias+.063,dz)*(1.-smoothstep(.27,.78,dz));
    }
    return total*smoothstep(.18,.66,facing);
  }
  void main(){
    vec3 n=unit(N)*(gl_FrontFacing?1.:-1.);
    vec3 view=unit(eye),key=normalize(vec3(-.37,.71,.88)),h=unit(key+view);
    float gold=fabric.y,lace=fabric.z,stone=smoothstep(.83,1.,fabric.w)*(1.-gold);
    float navy=(1.-gold)*(1.-lace)*(1.-stone)*smoothstep(.035,.125,base.b);
    float lit=dot(n,key),face=max(0.,dot(n,view));
    float crest=dot(n,h),edge=(1.-face)*(1.-face);
    vec3 crossThread=unit(dFdx(posed)*dFdy(fabric.x)-dFdy(posed)*dFdx(fabric.x));
    float across=dot(h,crossThread);
    float shade=.64*(1.-smoothstep(-.13,.43,lit))+.36*(1.-smoothstep(.05,.91,lit));
    float shadeMask=navy+.79*lace;
    vec3 c=base*(1.-vec3(.30,.34,.20)*shade*shadeMask);
    // Keep the artist's navy midtones. The wider lobe rolls along the
    // pleats, while the narrower silk reflection is cut across the grain.
    float broad=smoothstep(.55,.992,crest);
    float satin=smoothstep(.58,.98,crest-.39*across*across);
    c+=navy*(vec3(.009,.010,.023)*broad+vec3(.012,.012,.031)*satin
             +vec3(.018,.012,.042)*edge*smoothstep(-.4,.68,lit));
    float fold=navy*(1.-smoothstep(.31,.67,base.b));
    c*=1.-vec3(.38,.39,.27)*fold*max(-relief,0.);
    c+=vec3(.026,.027,.067)*fold*max(relief,0.)*(.58+.42*broad);
    // The white flounce stays opaque. Its turned edge picks up a little
    // lavender bounce instead of sharing the satin highlight.
    c=mix(c,vec3(1.,.963,1.),lace*(.12*broad+.16*edge));
    c*=1.-lace*vec3(.13,.15,.073)*smoothstep(.4,.87,shade);
    c+=gold*vec3(.26,.185,.092)*smoothstep(.898,.995,crest);
    c+=stone*vec3(.31,.32,.46)*smoothstep(.913,.992,crest);
    c*=1.-vec3(.24,.30,.19)*contact(n)*(.38+.62*shadeMask);
    gl_FragColor=vec4(c,1.);
    #include <colorspace_fragment>
  }
`
