import * as T from 'three'

const {sin,cos}=Math
const {smoothstep:smooth}=T.MathUtils

// Three lengths of tapered guard hair lie inside the painted coat at
// rest. The hinge turns a fixed-length blade out of the original surface.
// Neither the shaft radius nor the length of a hair is animated.
export function tailCoat(mesh:T.Mesh,sides:number){
  const count=144
  const geometry=new T.BufferGeometry()
  const position=new T.BufferAttribute(new Float32Array(count*6*3),3).setUsage(T.DynamicDrawUsage)
  const colors=new T.BufferAttribute(new Float32Array(count*6*3),3)
  const index:number[]=[],rgb=mesh.geometry.attributes.color
  const hairs=Array.from({length:count},(_,i)=>{
    const group=i%3
    const ring=47+Math.floor((i+.35)*164/count)
    const column=Math.floor((i*.381966+group*.031)%1*sides)
    const anchor=1+(ring-1)*sides+column
    const length=(.102+.045*group)*(1+.12*sin(12.7*i))
    const width=length*(.43+.08*cos(3.1*i))
    const k=6*i
    for(let j=0;j<6;j++){
      const shade=[.83,.94,.88,1.08,.98,1.14][j]
      colors.setXYZ(k+j,rgb.getX(anchor)*shade,rgb.getY(anchor)*shade,rgb.getZ(anchor)*shade)
    }
    for(const n of [0,1,3,0,3,2,0,2,4,0,4,1,5,3,1,5,2,3,5,4,2,5,1,4])index.push(k+n)
    return {anchor,length,width,k,phase:.04*sin(i*15.7),s:ring/240}
  })
  geometry.setAttribute('position',position)
  geometry.setAttribute('color',colors)
  geometry.setIndex(index)
  const painted=new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide})
  const coat=new T.Mesh<T.BufferGeometry,T.Material>(geometry,painted)
  coat.name='尾巴短毛'
  coat.frustumCulled=false
  coat.visible=false
  mesh.add(coat)
  const root=new T.Vector3(),axis=root.clone(),out=root.clone(),side=root.clone()
  const along=root.clone(),point=root.clone()
  const write=(i:number,u:number,w:number,h:number)=>{
    point.copy(root).addScaledVector(along,u).addScaledVector(side,w).addScaledVector(out,h)
    position.setXYZ(i,point.x,point.y,point.z)
  }
  return (amount:number)=>{
    coat.visible=amount>0
    if(!coat.visible)return
    const p=mesh.geometry.attributes.position
    for(const {anchor,length,width,k,phase,s} of hairs){
      const gain=smooth(amount,.06+.16*s+phase,.92+phase)
      root.fromBufferAttribute(p,anchor)
      const column=(anchor-1)%sides
      const opposite=column<sides/2?anchor+sides/2:anchor-sides/2
      out.subVectors(root,point.fromBufferAttribute(p,opposite)).normalize()
      axis.fromBufferAttribute(p,anchor+2*sides).sub(point.fromBufferAttribute(p,anchor-2*sides)).normalize()
      side.crossVectors(axis,out).normalize()
      axis.crossVectors(out,side)
      const angle=(1.17+phase*4)*gain
      along.copy(axis).multiplyScalar(cos(angle)).addScaledVector(out,sin(angle))
      root.addScaledVector(out,-.022)
      write(k,0,0,0)
      write(k+1,length*.27,width,-.003)
      write(k+2,length*.27,-width,-.003)
      write(k+3,length*.41,0,width*.34)
      write(k+4,length*.66,0,-width*.31)
      write(k+5,length,0,0)
    }
    coat.material=mesh.material instanceof T.ShaderMaterial?mesh.material:painted
    if(coat.material!==painted)geometry.computeVertexNormals()
    position.needsUpdate=true
  }
}
