import {faceField,faceLight} from './faceShade'
import type {RenderStyle} from './renderStyle'
import * as T from 'three'
import type {MToonMaterial} from '@pixiv/three-vrm-materials-mtoon'

// Project the rest fringe along the portrait key light into a head-local
// depth map. The camera, eyelids and facial expressions can move freely.
// Use the leading surface, including narrow overhangs over the temples.
function fringeDepth(geo:T.BufferGeometry){
  const size=448,depth=new Uint8Array(size*size)
  const pos=geo.getAttribute('position'),index=geo.index!.array
  const xy=new Float32Array(pos.count*2)
  for(let i=0;i<pos.count;i++){
    const z=pos.getZ(i)
    xy[i*2]=size*(.5+.5*(pos.getX(i)+.064*z))-.5
    xy[i*2+1]=size*(.5+.5*(pos.getY(i)-.36*z))-.5
  }
  for(let i=0;i<index.length;i+=3){
    const a=index[i],b=index[i+1],c=index[i+2]
    const az=pos.getZ(a),bz=pos.getZ(b),cz=pos.getZ(c)
    if(Math.max(az,bz,cz)<.16)continue
    const ax=xy[2*a],ay=xy[2*a+1],bx=xy[2*b],by=xy[2*b+1],cx=xy[2*c],cy=xy[2*c+1]
    const det=(bx-ax)*(cy-ay)-(by-ay)*(cx-ax)
    if(Math.abs(det)<1e-7)continue
    const left=Math.max(0,Math.ceil(Math.min(ax,bx,cx))),right=Math.min(size-1,Math.max(ax,bx,cx))
    const bottom=Math.max(0,Math.ceil(Math.min(ay,by,cy))),top=Math.min(size-1,Math.max(ay,by,cy))
    for(let y=bottom;y<=top;y++)for(let x=left;x<=right;x++){
      const u=((x-ax)*(cy-ay)-(y-ay)*(cx-ax))/det
      const v=((y-ay)*(bx-ax)-(x-ax)*(by-ay))/det
      if(u<0||v<0||u+v>1)continue
      const k=y*size+x
      depth[k]=Math.max(depth[k],Math.round(240*(az+u*(bz-az)+v*(cz-az))))
    }
  }
  const map=new T.DataTexture(depth,size,size,T.RedFormat)
  map.magFilter=map.minFilter=T.LinearFilter
  map.needsUpdate=true
  return map
}

export function fringeLight(fringe:T.Mesh,materials:MToonMaterial[],style:RenderStyle){
  const field=faceField()
  const map=fringeDepth(fringe.geometry)
  const strength={value:1}
  for(const material of materials){
    Object.assign(material.uniforms,style.uniforms,{faceField:{value:field},fringeDepth:{value:map},fringeStrength:strength})
    const varying='varying vec3 headPoint,headLight;\n'
    const morph='#include <morphtarget_vertex>'
    material.vertexShader=varying+material.vertexShader.replace(morph,morph+`
      headPoint=transformed;
      vec3 keyDir=normalize(vec3(-.34,.54,1.));
      headLight=vec3(dot(normalize(normalMatrix[0]),keyDir),
                     dot(normalize(normalMatrix[1]),keyDir),
                     dot(normalize(normalMatrix[2]),keyDir));
    `)
    const light='col += totalEmissiveRadiance;'
    material.fragmentShader=faceLight+`
      uniform sampler2D fringeDepth;
      uniform float fringeStrength;
      float covered(vec2 st, float z){
        return smoothstep(.007,.044,texture2D(fringeDepth,st).r*(255./240.)-z);
      }
    `+material.fragmentShader.replace(light,light+`
      col=shadeFace(col);
      if(fringeStrength>.0 && headPoint.z>.14 && headPoint.y>-.75){
        vec2 st=.5+.5*(headPoint.xy+vec2(.064,-.36)*headPoint.z);
        float contact=(economy?1.:.26)*covered(st,headPoint.z);
        if(!economy){
          for(int k=0;k<8;++k){
            float phi=float(k)*2.39996;
            vec2 delta=vec2(cos(phi),sin(phi))*(.002+.00138*float(k));
            contact+=.0925*covered(st+delta,headPoint.z);
          }
        }
        float tint=(.83+.53*toon.x)*fringeStrength*contact*smoothstep(.14,.37,headPoint.z);
        float forehead=smoothstep(-.36,.025,headPoint.y);
        col*=1.-mix(vec3(.055,.092,.071),vec3(.186,.278,.228),forehead)*tint;
      }
    `)
    material.needsUpdate=true
  }
  // The swept style clears the forehead entirely.
  const update=()=>{strength.value=fringe.visible&&fringe.parent!.visible?1:0}
  for(const material of materials)material.onBeforeRender=update

  // A narrow reverse shell follows the spring offsets even on a head turn.
  const geo=fringe.geometry
  geo.computeVertexNormals()
  const line=new T.ShaderMaterial({
    side:T.BackSide,depthWrite:false,
    vertexShader:`
      attribute vec3 springOffset;
      varying float tip;
      void main(){
        tip=1.-smoothstep(-.36,.16,position.y);
        float width=mix(.0044,.0032,tip)*(1.-smoothstep(.53,1.03,position.y));
        vec3 p=position+springOffset+normal*width;
        // Keep the line behind the facing surface at very shallow folds.
        vec4 viewPoint=modelViewMatrix*vec4(p,1.);
        viewPoint.z-=1.45*width*length(modelViewMatrix[0].xyz);
        gl_Position=projectionMatrix*viewPoint;
      }
    `,
    fragmentShader:`
      varying float tip;
      void main(){
        gl_FragColor=vec4(mix(vec3(.058,.043,.153),vec3(.12,.049,.156),tip),1.);
        #include <colorspace_fragment>
      }
    `
  })
  const outline=new T.Mesh(geo,line)
  outline.name='前发轮廓'
  outline.renderOrder=4
  outline.raycast=()=>{}
  fringe.add(outline)
  line.addEventListener('dispose',()=>{map.dispose();field.dispose()})
}
