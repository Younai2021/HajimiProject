import * as T from 'three'
import type {Garment,GarmentContext} from './pcGarment'

const {smoothstep,lerp}=T.MathUtils
// Horizontal sections of the saved dress pattern and the fitted PC. Each
// row gives pattern depth from the crown, half width, front and rear radii,
// then the new level, width, centre, front and rear radii. The fuller chest
// section bridges the two cups while keeping the embroidery on the outside.
const sections=[
  [.84,.225,.236,.21, .84,.238,.05,.25,.25],
  [1,.246,.248,.235, .98,.269,.005,.27,.27],
  [1.09,.270,.257,.255,1.05,.302,-.018,.278,.305],
  [1.147,.318,.282,.279,1.09,.366,-.033,.315,.317],
  [1.216,.537,.315,.294,1.162,.551,-.047,.355,.336],
  [1.29,.756,.342,.309,1.240,.768,-.023,.384,.364],
  [1.398,.856,.371,.333,1.36,.876,0,.481,.367],
  [1.515,.896,.418,.367,1.47,.862,.054,.507,.444],
  [1.633,.876,.456,.392,1.59,.834,.104,.546,.537],
  [1.748,.848,.510,.416,1.70,.813,.157,.615,.590],
  [1.90,.862,.586,.44,1.85,.802,.212,.695,.615],
  [1.982,.864,.605,.449,1.94,.798,.235,.71,.601],
  [2.08,.855,.599,.441,2.016,.796,.263,.686,.602],
  [2.19,.823,.564,.426,2.16,.782,.292,.666,.578],
  [2.35,.752,.468,.414,2.37,.712,.357,.535,.53],
  [2.585,.662,.417,.395,2.605,.647,.416,.482,.49],
  [2.78,.614,.409,.390,2.82,.608,.438,.462,.474],
  [2.959,.625,.426,.410,3,.627,.413,.463,.459],
  [3.06,.655,.455,.455,3.13,.663,.399,.453,.50],
  [3.29,.758,.487,.509,3.42,.774,.345,.47,.555],
  [3.40,.794,.51,.522,3.56,.835,.319,.513,.60]
]
function tailor(x:number,y:number,z:number){
  const d=-y
  let i=1
  while(i<sections.length-1&&d>sections[i][0])i++
  const a=sections[i-1],b=sections[i],u=(d-a[0])/(b[0]-a[0])
  const at=(k:number)=>lerp(a[k],b[k],u)
  const front=z>=0,rx=at(1),rz=at(front?2:3)
  const r=Math.hypot(x/rx,z/rz)||1,s=x/(rx*r),c=z/(rz*r)
  // Keep the bead and seam offsets in model units instead of inflating
  // them by the change in chest circumference.
  // Rolled collar lining, crossed back straps and tapered lower side
  // seams need extra clearance at the inner edge of the piping.
  const back=smoothstep(-c,0,.4)
  const edge=.048*(1-smoothstep(d,1.05,1.14))+
    .044*back*smoothstep(d,1.57,1.84)*(1-smoothstep(d,2.12,2.29))+
    .034*smoothstep(d,2.2,2.35)*(1-smoothstep(d,2.56,2.77))*smoothstep(Math.abs(s),.4,.88)+
    .054*smoothstep(d,3.02,3.28)*back
  const gap=(r-1)*Math.hypot(s*rx,c*rz)+edge
  const cup=smoothstep(d,1.42,1.87)*(1-smoothstep(d,2.18,2.49))
  const square=front?.265*cup+.038:.045
  const scale=1+square*4*s*s*c*c
  const X=s*(at(5)+gap)*(1+.35*(scale-1))
  const Z=at(6)+c*(at(front?7:8)*scale+gap)
  return new T.Vector3(X,-at(4),Z)
}

// Anchor fabric to small neighbourhoods on the actual PC. The weighted
// positions follow corrective folds, and the residual stands off along
// the rotating joint frame. Do not transfer any legacy spine weights.
export function pcBodice(ctx:GarmentContext):Garment{
  const {base,coords,weights,joints,count,palette,bones}=ctx
  const mesh=ctx.parts.get('Bodice')!,g=mesh.geometry
  const pos=g.attributes.position as T.BufferAttribute
  const rest=new Float32Array(pos.count*3),indices=new Uint16Array(pos.count*6)
  const seams=new Float32Array(pos.count)
  const influence=new Float32Array(indices.length)
  const candidates:number[]=[]
  for(let i=0;i<base.length;i+=3){
    if(Math.abs(base[i])>.83||base[i+1]>-.7||base[i+1]<-3.7)continue
    let k=i/3*count
    for(let j=k+1;j<i/3*count+count;j++)if(weights[j]>weights[k])k=j
    const joint=bones[joints[k]]
    if(!joint.includes('Arm'))candidates.push(i)
  }
  const nearest=new Float64Array(6)
  for(let i=0;i<pos.count;i++){
    const p=tailor(pos.getX(i),pos.getY(i),pos.getZ(i))
    // The side seam lies directly under the arm in a relaxed posture.
    const radial=smoothstep(Math.abs(p.x),.61,.856)
    seams[i]=Math.sign(p.x)*radial*(1-smoothstep(-p.y,1.82,2.33))*(1-smoothstep(p.z,.26,.63))
    const o=i*6
    nearest.fill(Infinity)
    for(const j of candidates){
      const dy=p.y-base[j+1]
      if(dy*dy>=nearest[5])continue
      const d=(p.x-base[j])**2+dy*dy+(p.z-base[j+2])**2
      if(d>=nearest[5])continue
      let k=5
      for(;k>0&&d<nearest[k-1];k--){
        nearest[k]=nearest[k-1];indices[o+k]=indices[o+k-1]
      }
      nearest[k]=d;indices[o+k]=j
    }
    let sum=0
    const radius=nearest[5]+.006
    for(let k=0;k<6;k++)sum+=influence[o+k]=(1-nearest[k]/radius)**2
    for(let k=0;k<6;k++){
      const w=influence[o+k]/=sum,j=indices[o+k]
      p.x-=w*base[j];p.y-=w*base[j+1];p.z-=w*base[j+2]
    }
    p.toArray(rest,3*i)
  }
  const chest=bones.indexOf('Chest')*12
  const arm=bones.indexOf('UpperArm_L')*12,other=bones.indexOf('UpperArm_R')*12
  const rotation=new Float32Array(base.length*3)
  mesh.name='PC 上衣与领饰'
  mesh.userData.garment='Bodice'
  mesh.frustumCulled=false
  ctx.root.add(mesh)
  pos.setUsage(T.DynamicDrawUsage)
  return {
    update(){
      const x0=palette[chest],x1=palette[chest+4],x2=palette[chest+8]
      const pressure=(k:number,sign:number)=>.034*smoothstep(-sign*(
        palette[k]*palette[chest+1]+palette[k+4]*palette[chest+5]+palette[k+8]*palette[chest+9]),.64,.96)
      const left=pressure(arm,1),right=pressure(other,-1)
      for(const i of candidates){
        const j=i*3,begin=i/3*count
        rotation.fill(0,j,j+9)
        for(let k=begin;k<begin+count;k++){
          if(!weights[k])continue
          const b=joints[k]*12,w=weights[k]
          for(let row=0;row<3;row++)for(let col=0;col<3;col++)
            rotation[j+row*3+col]+=w*palette[b+row*4+col]
        }
      }
      for(let i=0;i<pos.count;i++){
        const x=rest[3*i],y=rest[3*i+1],z=rest[3*i+2]
        let X=0,Y=0,Z=0
        for(let k=6*i;k<6*i+6;k++){
          const j=indices[k],s=j*3,w=influence[k]
          X+=w*(coords[j]+rotation[s]*x+rotation[s+1]*y+rotation[s+2]*z)
          Y+=w*(coords[j+1]+rotation[s+3]*x+rotation[s+4]*y+rotation[s+5]*z)
          Z+=w*(coords[j+2]+rotation[s+6]*x+rotation[s+7]*y+rotation[s+8]*z)
        }
        const tuck=seams[i]*(seams[i]>0?left:right)
        pos.setXYZ(i,X-tuck*x0,Y-tuck*x1,Z-tuck*x2)
      }
      pos.needsUpdate=true
    },
    covered(a,b,c){
      const under=(i:number)=>{
        const x=Math.abs(base[3*i]),d=-base[3*i+1],z=base[3*i+2]
        return d>2.26&&d<2.52&&x<.69&&z>.27
      }
      return under(a)&&under(b)&&under(c)
    }
  }
}
