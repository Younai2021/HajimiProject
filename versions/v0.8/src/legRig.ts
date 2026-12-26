import * as T from 'three'
import { V, clamp } from './geometry'
import { attachGarter, legs } from './legs'

const hip=new V(0,-4.28,0),knee=new V(0,-7.12,.161),ankle=new V(0,-9.54,-.045)
const thigh=knee.clone().sub(hip),shin=ankle.clone().sub(knee)
const smooth=(x:number)=>{const t=clamp(x);return t*t*(3-2*t)}

function joint(name:string,offset:T.Vector3){
  const bone=new T.Bone()
  bone.name=name
  bone.position.copy(offset)
  return bone
}

function bind(part:T.Group){
  const source=part.children.find((o):o is T.Mesh=>o instanceof T.Mesh)!
  const g=source.geometry,p=g.getAttribute('position')
  const indices=new Uint16Array(4*p.count),weights=new Float32Array(4*p.count)
  for(let i=0;i<p.count;++i){
    const y=p.getY(i),z=p.getZ(i)
    // Keep all vertices in a platform shoe rigid. Only blend across the
    // kneecap and the knitted lower part of the leg warmer.
    const k=smooth((-y-6.73-.33*(z-.16))/.77)
    const foot=smooth((-y-9.11)/.50)
    indices.set([0,1,2,0],4*i)
    weights.set([1-k,k-foot,foot,0],4*i)
  }
  g.setAttribute('skinIndex',new T.BufferAttribute(indices,4))
  g.setAttribute('skinWeight',new T.BufferAttribute(weights,4))
  const h=joint('髋',hip),k=joint('膝',thigh),f=joint('踝',shin)
  const skin=new T.SkinnedMesh(g,source.material)
  skin.name=part.name
  source.removeFromParent()
  part.add(skin)
  skin.add(h);h.add(k);k.add(f)
  skin.updateWorldMatrix(true,true)
  skin.bind(new T.Skeleton([h,k,f]))
  attachGarter(skin)
}
export function legRig(parent:T.Group,batch:(part:T.Group)=>void){
  legs(parent)
  parent.children.forEach(o=>{
    batch(o as T.Group)
    bind(o as T.Group)
  })
}
