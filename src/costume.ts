import * as T from 'three'
import { V, Point, clamp, color, group, mesh, pi, polygon, surface, tau } from './geometry'

type Curve = (t:number)=>T.Vector3
export const piping='#f1d4a8', outline='#302341'
const amber=color('#935d59'), shine=color('#fff3cc'), shadow=color('#48304e')
const {sin,cos}=Math

// Small piping follows a sampled seam with parallel-transported cross sections.
export function hem(parent:T.Object3D,path:Curve,r:number,tint:string,segments=24){
  const tangent=new V(),side=new V(),normal=new V(),p=new V()
  const gold=tint===piping,base=color(tint)
  surface(parent,5,segments,(u,t,c)=>{
    if(u===0){
      p.copy(path(t))
      tangent.copy(path(Math.min(1,t+.001))).sub(path(Math.max(0,t-.001))).normalize()
      if(t===0)normal.set(0,Math.abs(tangent.z)>.95?1:0,Math.abs(tangent.z)>.95?0:1)
      side.crossVectors(tangent,normal).normalize()
      normal.crossVectors(side,tangent).normalize()
    }
    const a=tau*u
    const ny=side.y*sin(a)+normal.y*cos(a),nz=side.z*sin(a)+normal.z*cos(a)
    c.copy(base)
    if(gold){
      c.lerp(amber,clamp(.31-.69*ny-.15*nz+.16*cos(18*t)))
      c.lerp(shine,clamp(ny*.7+.14*sin(t*31)))
    }
    return p.clone().addScaledVector(side,r*sin(a)).addScaledVector(normal,r*cos(a))
  })
}

const facetColors={
  lilac:['#e2a5ff','#fff0d0','#9e6fd6','#bf99ec','#cdbbf5','#8973cf','#ffecfa','#ffd4fc'],
  azure:['#b7bbfb','#eea9e7','#8658cb','#b282f3','#5dddf0','#5686dc','#cefbff','#fff2df'],
  gold:['#fff7d0','#fae1a7','#a76e5d','#fbd198','#9d5c54','#c08567','#fff0c5','#ffefd8']
}
const bezel=['#fff3c4','#dec190','#945b56','#d89f80','#95625e','#bc8562','#f6dab2','#fff9da']

// The raised table of the gem catches a milky reflection. Each facet
// has a distinct colour gradient, with separate edges for the gold bezel.
// Build real triangles at the tip, without collapsing a row of quads.
export function gem(parent:T.Object3D,p:T.Vector3,r:number,kind:keyof typeof facetColors='azure',yaw=0,roll=0,pendant=false){
  const frame=kind!=='gold'
  const g=group(parent,frame?'星形晶饰':'金星',p.x,p.y,p.z)
  g.rotation.set(0,yaw,roll,'YXZ')
  g.scale.setScalar(r)
  const levels=frame?[[1.04,-.047],[1.04,.033],[.961,.065],[.828,.115],[.793,.132]]:[[1,-.04],[1,.01],[.916,.04]]
  const metal=[['#573752','#684460','#603a50','#543456'],['#382744'],bezel,['#74506a']]
  const xyz:number[]=[],rgb:number[]=[],faces:number[]=[]
  function vertex(point:T.Vector3,tint:T.Color){
    xyz.push(point.x,point.y,point.z)
    rgb.push(tint.r,tint.g,tint.b)
    return xyz.length/3-1
  }
  const base=levels[0][1]
  for(const reverse of [false,true]){
    const forward=reverse?-1:1
    const depth=(z:number)=>reverse?base*2-z:z
    const rings=levels.map(([size,d])=>Array.from({length:8},(_,i)=>{
      const a=i*pi/4,rad=(i%2?.408:1)*size
      return new V(.81*rad*sin(a),rad*cos(a),depth(d))
    }))
    const sharp=new V(0,.021,depth(frame?.313:.256))
    for(let i=0;i<8;i++){
      const j=(i+forward+8)%8,k=reverse?j:i
      function triangle(a:T.Vector3,b:T.Vector3,c:T.Vector3,t:T.Color){
        faces.push(vertex(a,t),vertex(b,t),vertex(c,t))
      }
      if(reverse&&!pendant){
        triangle(new V(0,0,base),rings[0][j],rings[0][i],color('#744e61'))
        continue
      }
      for(let l=0;l<rings.length-1;l++){
        const band=metal[l],c=color(band[k%band.length])
        const light=c.clone().lerp(shine,l===2?.122:0)
        const a=vertex(rings[l][i],c),b=vertex(rings[l][j],light)
        const d=vertex(rings[l+1][i],light),e=vertex(rings[l+1][j],c)
        faces.push(a,d,b,d,e,b)
      }
      const edge=rings[rings.length-1]
      const tint=color(facetColors[kind][reverse?7-k:k])
      const lit=k===0||k===6||k===7
      const inner=tint.clone().lerp(shine,frame?(lit?.39:.216):.18)
      const side=tint.clone().lerp(shadow,lit?.024:frame?.093:.192)
      const table=tint.clone().lerp(shine,lit?.159:frame?.072:0)
      const apex=vertex(sharp,inner)
      const a=vertex(edge[i],i%2?side:table),b=vertex(edge[j],j%2?side:table)
      if(frame&&(k===1||k===5||k===6)){
        const split=edge[i].clone().lerp(edge[j],k===1?.13:.82)
        const c=vertex(split,tint.clone().lerp(shine,k===6?.33:.086))
        faces.push(apex,c,a,apex,b,c)
      }else faces.push(apex,b,a)
    }
  }
  const geometry=new T.BufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute(xyz,3))
  geometry.setAttribute('color',new T.Float32BufferAttribute(rgb,3))
  geometry.setIndex(faces)
  geometry.computeVertexNormals()
  mesh(g,geometry)
  return g
}

export function glint(parent:T.Object3D,p:T.Vector3,r:number,tint:string,yaw=0){
  const g=group(parent,'星芒',p.x,p.y,p.z)
  g.rotation.y=yaw
  const pos=(i:number):Point=>[sin(i*pi/4)*r*.71*(i%2?.237:1),cos(i*pi/4)*r*(i%2?.237:1),0]
  for(let i=0;i<8;i++)polygon(g,[[0,0,.037*r],pos(i),pos(i+1)],tint)
}

// Sample at equal arclengths. A link has two straight rails and two round
// shoulders. Its ends overlap the next link, whose plane turns a quarter turn.
export function chain(parent:T.Object3D,path:Curve,count:number,r=.009){
  const samples=8*count
  const points=Array.from({length:samples+1},(_,i)=>path(i/samples))
  const length=[0]
  for(let i=1;i<=samples;i++)length.push(length[i-1]+points[i].distanceTo(points[i-1]))
  const pitch=length[samples]/count,wire=Math.min(pitch*.122,r*.824)
  const point=(i:number)=>{
    const t=i*pitch
    let j=1
    while(j<samples&&length[j]<t)j++
    return points[j-1].clone().lerp(points[j],(t-length[j-1])/(length[j]-length[j-1]))
  }
  const width=2.37*wire,rail=pitch*.5+1.19*wire-width
  for(let i=0;i<count;i++){
    const a=point(i),b=point(i+1),p=a.clone().lerp(b,.5)
    const along=b.sub(a).normalize()
    const across=new V(.57*p.x,-.28,p.z).cross(along).normalize()
      .applyAxisAngle(along,i%2?1.204:-.367)
    const normal=new V().crossVectors(along,across)
    surface(parent,14,5,(u,v,c)=>{
      const t=14*u,side=t<7?1:-1
      const angle=(Math.min(t%7,6)/6-.5)*pi+(t>=7&&t<14?pi:0)
      const x=cos(angle),y=sin(angle),h=cos(tau*v),z=sin(tau*v)
      const spark=clamp(.33+.39*y+.14*x+.38*z-.23*h)
      const rim=clamp(.83-.44*h-.28*z)*(.28+.6*clamp(-z+.19))
      c.copy(amber).lerp(shine,spark).lerp(shadow,rim)
      if(u===1){ // Close the two rails on their shared first ring.
        return p.clone().addScaledVector(along,rail)
          .addScaledVector(across,-width-wire*h).addScaledVector(normal,wire*z)
      }
      return p.clone().addScaledVector(along,side*rail+(width+wire*h)*x)
        .addScaledVector(across,(width+wire*h)*y).addScaledVector(normal,wire*z)
    })
  }
}
