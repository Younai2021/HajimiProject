import * as T from 'three'

// Head-local signed distances to the drawn light boundary, from the chin
// to the temple. The second profile runs over the mouth, nose and brow
// under grazing light. Both lids sample the same field as the cheeks.
const front=[
  [.13,-1],[.19,-.79],[.36,-.703],[.505,-.593],[.598,-.446],
  [.67,-.27],[.651,-.08],[.625,.072],[.666,.25],[.73,.54],[.79,1]
]
const side=[
  [.018,-1],[.047,-.778],[.06,-.669],[.038,-.598],[.062,-.54],
  [.046,-.474],[.162,-.437],[.055,-.378],[.033,-.304],
  [.079,-.196],[.097,-.083],[.049,.059],[.023,.32],[.066,1]
]

function distance(line:number[][],x:number,y:number){
  let min=Infinity,sign=1
  for(let i=1;i<line.length;i++){
    const [u,v]=line[i-1],dx=line[i][0]-u,dy=line[i][1]-v
    const t=T.MathUtils.clamp(((x-u)*dx+(y-v)*dy)/(dx*dx+dy*dy),0,1)
    min=Math.min(min,(x-u-dx*t)**2+(y-v-dy*t)**2)
    if(v<=y&&y<line[i][1])sign=Math.sign((x-u)*dy-(y-v)*dx)
  }
  return Math.round(255*T.MathUtils.clamp(.5+.5*sign*Math.sqrt(min),0,1))
}

const size=192
let distances:Uint8Array<ArrayBuffer>|undefined
function generateField(){
  const bytes=new Uint8Array(2*size*size)
  for(let j=0,k=0;j<size;j++)for(let i=0;i<size;i++){
    const x=(2*i+1)/size-1,y=(2*j+1)/size-1
    bytes[k++]=distance(front,x,y)
    bytes[k++]=distance(side,x,y)
  }
  return bytes
}

export function faceField(){
  distances??=generateField()
  const field=new T.DataTexture(distances,size,size,T.RGFormat)
  field.minFilter=field.magFilter=T.LinearFilter
  field.needsUpdate=true
  return field
}

export const faceLight=/* glsl */`
  varying vec3 headPoint,headLight;
  uniform sampler2D faceField;
  uniform vec4 toon;
  uniform float nightLight;
  uniform bool economy;
  vec3 shadeFace(vec3 base){
    vec2 p=headPoint.xy;
    vec3 L=normalize(headLight);
    // Crossfade the two sides as the light passes overhead. Never flip
    // the lookup across the nose at a single sign change.
    vec2 uv=.5+.5*p;
    vec2 a=texture2D(faceField,uv).rg*2.-1.;
    vec2 b=texture2D(faceField,vec2(1.-uv.x,uv.y)).rg*2.-1.;
    float turn=1.-smoothstep(.008,.93,L.z);
    float tilt=.073*max(0.,L.y-.55);
    vec2 d=mix(b,a,1.-smoothstep(-.13,.13,L.x));
    float edge=mix(d.x,d.y,turn)+tilt+.31*smoothstep(.0,.73,-L.z);
    float blur=toon.y+max(.004,fwidth(edge));
    float shadow=smoothstep(-blur,blur,edge);
    float cheek=smoothstep(.07,.45,headPoint.z);
    float softness=.016+.59*toon.y;
    float jaw=1.-smoothstep(-.755-softness,-.755+softness,p.y-.52*p.x*p.x);
    float skin=smoothstep(.17,.53,base.g);
    // A soft under-chin plane gives the illustrated jaw a warm bounce.
    float fall=max(.73*jaw,shadow*cheek);
    vec3 tint=vec3(.116,.287,.227)+nightLight*vec3(.097,.032,-.056);
    vec3 col=base*(1.-toon.x*tint*fall);
    float glow=exp(-dot((abs(p)-vec2(.396,.368))*vec2(5.,8.),
                        (abs(p)-vec2(.396,.368))*vec2(5.,8.)));
    col=mix(col,vec3(1.,.362,.403),glow*.125*cheek*(1.-.36*fall));
    float rim=smoothstep(.39,.765,abs(p.x)-.065*L.x*sign(p.x));
    col+=vec3(.086,.071,.148)*rim*toon.z*(1.-.62*fall);
    col*=mix(vec3(1.),vec3(.877,.886,1.026),nightLight);
    return mix(base,col,skin);
  }
`
