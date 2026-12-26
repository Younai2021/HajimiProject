import * as T from 'three'

export const V = T.Vector3
export type Point = [number, number, number]
export type Lock = [number, number, number, number, number?]
export const pi = Math.PI, tau = pi * 2
export const clamp = (n:number,lo=0,hi=1)=>Math.min(hi,Math.max(lo,n))
export const mix = (a:number,b:number,t:number)=>a+(b-a)*t
export const color = (v:string)=>new T.Color(v)
export const group = (parent:T.Object3D,name:string,x=0,y=0,z=0)=>{
  const g=new T.Group()
  g.name=name
  g.position.set(x,y,z)
  parent.add(g)
  return g
}
export function sample(nodes:number[][], t:number, j:number) {
  const v = clamp(t)*(nodes.length-1), i=Math.floor(v), f=v-i
  const val = (n:number)=>nodes[clamp(n,0,nodes.length-1)][j] ?? 0
  const a=val(i-1),b=val(i),c=val(i+1),d=val(i+2)
  return b+0.5*f*((c-a)+f*((2*a-5*b+4*c-d)+f*(3*(b-c)+d-a)))
}

const paint=new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide})
const solids=new Map<string,T.MeshBasicMaterial>()
export function solid(c:string){
  if(!solids.has(c))solids.set(c,new T.MeshBasicMaterial({color:c,side:T.DoubleSide}))
  return solids.get(c)!
}
export function mesh(parent:T.Object3D,geo:T.BufferGeometry,material:T.Material=paint){
  const o=new T.Mesh(geo,material)
  parent.add(o)
  return o
}
export function surface(parent:T.Object3D,cols:number,rows:number,
  point:(u:number,v:number,col:T.Color,uv:T.Vector2)=>T.Vector3,mat:T.Material=paint){
  const colors:number[]=[],vertices:number[]=[],uvs:number[]=[],idx:number[]=[]
  const col=new T.Color(),uv=new T.Vector2()
  for(let j=0;j<=rows;j++)for(let i=0;i<=cols;i++){
    const u=i/cols,v=j/rows
    const p=point(u,v,col,uv.set(u,v))
    vertices.push(p.x,p.y,p.z)
    colors.push(col.r,col.g,col.b)
    uvs.push(uv.x,uv.y)
    if(j<rows&&i<cols) {
      const k=j*(cols+1)+i,m=k+cols+1
      idx.push(k,k+1,m,m,k+1,m+1)
    }
  }
  const geo=new T.BufferGeometry()
  geo.setIndex(idx)
  geo.setAttribute('position',new T.Float32BufferAttribute(vertices,3))
  geo.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  geo.setAttribute('uv',new T.Float32BufferAttribute(uvs,2))
  geo.computeVertexNormals()
  return mesh(parent,geo,mat)
}
export function ellipsoid(parent:T.Object3D,p:Point,r:Point,shade:(u:number,v:number,c:T.Color)=>void) {
  return surface(parent,64,38,(u,v,c)=>{
    const a=u*tau,b=(v-.5)*pi
    shade(a,b,c)
    return new V(p[0]+r[0]*Math.sin(a)*Math.cos(b),p[1]+r[1]*Math.sin(b),p[2]+r[2]*Math.cos(a)*Math.cos(b))
  })
}
export function line(parent:T.Object3D,p:Point[],r:number,c:string,closed=false) {
  return mesh(parent,new T.TubeGeometry(new T.CatmullRomCurve3(p.map(v=>new V(...v)),closed),Math.max(18,p.length*3),r,6,closed),solid(c))
}
export function polygon(parent:T.Object3D,p:Point[],c:string) {
  const g=new T.BufferGeometry().setFromPoints(p.map(v=>new V(...v)))
  const idx=[]
  for(let i=1;i<p.length-1;i++)idx.push(0,i,i+1)
  g.setIndex(idx)
  return mesh(parent,g,solid(c))
}
// A faceted four-point cut with two raised gold bezels, used for all jewelry.
export function jewel(parent:T.Object3D,p:Point,size:number,angle=0) {
  const g=group(parent,'四角星',...p)
  g.rotation.z=angle
  const ring=(scale:number,z:number)=>Array.from({length:8},(_,i):Point=>{
    const a=i*pi/4,r=scale*(i%2?.405:1)
    return [Math.sin(a)*.83*r,Math.cos(a)*r,z]
  })
  const levels=[[1.04,0],[.995,.045],[.89,.09],[.815,.105],[.785,.15]]
  const palette=[['#533759'],['#fff6d9','#f0bf7e','#a46963','#f9ce8d','#fff6d1','#fffdea','#fed2a2','#b87464'],
    ['#c27854','#ffeeae','#e2975a','#ffe1a7'],['#563c76']]
  for(let n=0;n<levels.length-1;n++){
    const a=ring(levels[n][0],levels[n][1]),b=ring(levels[n+1][0],levels[n+1][1])
    for(let i=0;i<8;i++){
      const j=(i+1)%8
      polygon(g,[a[i],a[j],b[j],b[i]],palette[n][i%palette[n].length])
    }
  }
  const colors=['#ffb7ed','#e589e1','#b985ec','#7163ce','#8fe8fb','#7db1ed','#fff7f8','#d4dbff']
  const stones=ring(.785,.15)
  for(let i=0;i<8;i++)polygon(g,[[0,0,.45],stones[i],stones[(i+1)%8]],colors[i])
  polygon(g,[[-.015,.12,.42],[.02,.02,.46],[.29,0,.37],[.02,-.015,.46],[0,-.25,.37],[-.028,0,.46]],'#ffffff')
  g.scale.setScalar(size)
  return g
}
