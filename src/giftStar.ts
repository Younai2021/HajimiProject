import {Group,MathUtils,Mesh,MeshBasicMaterial,Shape,ShapeGeometry,Vector3,type Camera} from 'three'
import type {Behavior} from './companion'
import type {GarmentContext} from './pcGarment'

// A small outlined star leaves the animated palm at the first high-five.
// Both its arc and its trail use the pose clock, including pauses and cuts.
export function giftStar(){
  const root=new Group(),shape=new Shape(),origin=new Vector3(),offset=new Vector3()
  for(let i=0;i<10;i++){
    const angle=i*Math.PI/5,r=i%2?.5:1
    const x=r*Math.sin(angle),y=r*Math.cos(angle)
    if(!i)shape.moveTo(x,y)
    else shape.lineTo(x,y)
  }
  shape.closePath()
  const geometry=new ShapeGeometry(shape)
  function layer(color:string,scale:number,order:number,parent=root){
    const mesh=new Mesh(geometry,new MeshBasicMaterial({color,transparent:true,depthWrite:false,depthTest:false}))
    mesh.renderOrder=100+order
    mesh.scale.setScalar(scale)
    parent.add(mesh)
    return mesh
  }
  const star=new Group()
  root.add(star)
  const layers=[layer('#ad628b',1.09,1,star),layer('#fff9df',1,2,star),layer('#ffca53',.83,3,star)]
  const trail=[layer('#fff9b3',1,0),layer('#ffdd8b',1,0),layer('#fff8ed',1,0)]
  root.visible=false
  let launched=false
  function update(b:Behavior,rig:Pick<GarmentContext,'bones'|'palette'>,model:Group,camera:Camera){
    root.visible=b.combo==='送星星'&&b.t>.43&&b.t<2.64&&b.gain>0
    if(!root.visible){launched=false;return}
    const m=rig.palette,s=b.side
    if(!launched){
      const k=rig.bones.indexOf('Hand_'+(s>0?'L':'R'))*12
      const d=(j:number)=>m[j]*s*4.02-1.46*m[j+1]-.06*m[j+2]+m[j+3]
      model.localToWorld(origin.set(d(k),d(k+4),d(k+8)))
      launched=b.t>=.88
    }
    root.quaternion.copy(camera.quaternion)
    root.position.copy(origin)
    const scale=Math.min(1,model.getWorldScale(offset).x)
    root.scale.setScalar(scale)
    const ease=MathUtils.smoothstep
    const u=ease(b.t,.88,2.48)
    const opacity=b.gain*ease(b.t,.43,.8)*(1-ease(b.t,2.03,2.64))
    star.scale.setScalar(.24+.35*u)
    star.rotation.z=s*(u*2.19-.26)
    star.position.set(-s*.78*u,.42*Math.sin(Math.PI*u)-2.65*u,0)
    for(const m of layers)m.material.opacity=opacity
    trail.forEach((spark,i)=>{
      const v=Math.max(0,u-.076*(i+1))
      spark.position.set(-s*.78*v+.29*Math.sin(10*v+2*i),.42*Math.sin(Math.PI*v)-2.65*v,0)
      spark.rotation.z=i+v*6
      spark.scale.setScalar(.1-.018*i)
      spark.material.opacity=opacity*ease(u,0,.24)
    })
  }
  return {root,update}
}
