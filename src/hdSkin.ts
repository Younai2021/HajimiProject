import * as T from 'three'
import { MToonMaterial } from '@pixiv/three-vrm-materials-mtoon'

// Colour and UV islands duplicate vertices on export. Accumulate triangle
// area vectors on the original surface before normalising. Keep the actual
// vertex order, UVs, weights and triangle indices intact.
function bodyNormals(g:T.BufferGeometry){
  const rest=g.getAttribute('position').array as Float32Array
  const owners=new Map<string,number>(),weld=new Uint32Array(rest.length/3)
  for(let i=0;i<rest.length;i+=3){
    const key=rest[i]+','+rest[i+1]+','+rest[i+2]
    const shared=owners.get(key)
    if(shared===undefined)owners.set(key,i)
    weld[i/3]=shared??i
  }
  const indices=Uint32Array.from(g.index!.array,i=>weld[i])
  function normals(p:Float32Array){
    const n=new Float32Array(p.length)
    for(let i=0;i<indices.length;i+=3){
      const a=indices[i],b=indices[i+1],c=indices[i+2]
      const x=p[b]-p[a],y=p[b+1]-p[a+1],z=p[b+2]-p[a+2]
      const u=p[c]-p[a],v=p[c+1]-p[a+1],w=p[c+2]-p[a+2]
      const nx=y*w-z*v,ny=z*u-x*w,nz=x*v-y*u
      n[a]+=nx;n[a+1]+=ny;n[a+2]+=nz
      n[b]+=nx;n[b+1]+=ny;n[b+2]+=nz
      n[c]+=nx;n[c+1]+=ny;n[c+2]+=nz
    }
    for(let k=0;k<weld.length;k++){
      const i=k*3,j=weld[k]
      if(i===j){
        const x=n[i],y=n[i+1],z=n[i+2]
        const inv=1/(Math.sqrt(x*x+y*y+z*z)||1)
        n[i]*=inv;n[i+1]*=inv;n[i+2]*=inv
      }else{
        n[i]=n[j];n[i+1]=n[j+1];n[i+2]=n[j+2]
      }
    }
    return n
  }

  // A small concavity mask derived from neighbouring edge directions. Bake
  // it on the released body so the grey inspection view has no cuff imprint.
  function recess(p:Float32Array,n:Float32Array){
    const sum=new Float32Array(weld.length),count=new Uint16Array(weld.length)
    for(let i=0;i<indices.length;i++){
      const a=indices[i],b=indices[i%3===2?i-2:i+1]
      const x=p[b]-p[a],y=p[b+1]-p[a+1],z=p[b+2]-p[a+2]
      sum[a/3]+=Math.max(0,x*n[a]+y*n[a+1]+z*n[a+2])/(Math.sqrt(x*x+y*y+z*z)||1)
      count[a/3]++
    }
    const mask=Uint8Array.from(weld,i=>Math.round(255*T.MathUtils.smoothstep(
      sum[i/3]/(count[i/3]||1),.012,.16)))
    g.setAttribute('recess',new T.BufferAttribute(mask,1,true))
  }

  // Compute once at load. Three applies all active relative normal offsets
  // before skinning, including those for the moving knee and hip correctives.
  const base=normals(rest),pose=new Float32Array(rest.length)
  g.setAttribute('normal',new T.BufferAttribute(base,3))
  g.morphAttributes.normal=g.morphAttributes.position.map(delta=>{
    for(let i=0;i<pose.length;i++)pose[i]=rest[i]+delta.array[i]
    const n=normals(pose)
    if(delta.name==='自然体')recess(pose,n)
    for(let i=0;i<n.length;i++)n[i]-=base[i]
    const result=new T.BufferAttribute(n,3)
    result.name=delta.name
    return result
  })
}

export function hdSkin(geometry:T.BufferGeometry){
  bodyNormals(geometry)
  return toonSkin()
}

export function toonSkin(){
  // Share the portrait's key and ambient lights. The original corner colours
  // already contain the artist's blush, nails and shadows under garments.
  const skin=new MToonMaterial({
    name:'Body · 着装',side:T.DoubleSide,vertexColors:true,ignoreVertexColor:false,
    shadeColorFactor:new T.Color(.90,.65,.666),
    shadingShiftFactor:.02,shadingToonyFactor:.57,fog:false,
    parametricRimColorFactor:new T.Color(.041,.033,.045),
    parametricRimFresnelPowerFactor:3,rimLightingMixFactor:0
  })
  skin.vertexShader='attribute float recess;\n'+skin.vertexShader.replace(
    '#include <color_vertex>','#include <color_vertex>\n vColor.rgb*=1.-vec3(.09,.16,.15)*recess;')
  skin.update(0)
  return skin
}

// A broad, fixed studio key and a cool bounce reveal the silhouette from
// every orbit. This pass intentionally ignores the dressed skin colours.
export function studioClay(){
  return new T.ShaderMaterial({
    name:'Body · 灰模',side:T.DoubleSide,
    vertexShader:'attribute float recess;\nvarying float cavity;\n'+T.ShaderLib.normal.vertexShader
      .replace('#include <normal_vertex>','#include <normal_vertex>\n cavity=recess;'),
    fragmentShader:`
      varying vec3 vNormal;
      varying float cavity;
      void main(){
        vec3 n=normalize(vNormal)*(gl_FrontFacing?1.:-1.);
        vec3 key=normalize(vec3(-.57,.73,.65));
        float diffuse=clamp(.26+.74*dot(n,key),0.,1.);
        float bounce=max(dot(n,normalize(vec3(.84,-.22,.25))),0.);
        float rim=pow(1.-clamp(n.z,0.,1.),3.);
        float sheen=pow(max(dot(n,normalize(key+vec3(0.,0.,1.))),0.),25.);
        vec3 grey=mix(vec3(.157,.157,.204),vec3(.68,.665,.719),diffuse);
        grey+=vec3(.094,.096,.119)*bounce+vec3(.092,.105,.13)*rim+.061*sheen;
        gl_FragColor=vec4(grey*(1.-.36*cavity),1.);
        #include <colorspace_fragment>
      }
    `
  })
}
