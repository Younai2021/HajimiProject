import * as T from 'three'
import type {Garment,GarmentContext} from './pcGarment'
import {colors,decode} from './buffers'
import scan from './generated/pcBodice.json'

const {smoothstep}=T.MathUtils

// Anchor fabric to small neighbourhoods on the actual PC. The weighted
// positions follow corrective folds, and the residual stands off along
// the rotating joint frame. Do not transfer any legacy spine weights.
export function pcBodice(ctx:GarmentContext):Garment{
  const {base,coords,weights,joints,count,palette,bones}=ctx
  const mesh=ctx.parts.get('Bodice')!
  const g=mesh.geometry=new T.BufferGeometry()
  const pos=new T.BufferAttribute(new Float32Array(decode(scan.position)),3)
  const inside=new Uint8Array(decode(scan.inside))
  if(inside.length*3!==base.length)throw Error('Rebuild the PC bodice for this torso')
  g.setAttribute('position',pos)
  g.setAttribute('uv',new T.BufferAttribute(new Uint16Array(decode(scan.uv)),2,true))
  g.setAttribute('color',colors(scan.color,pos.count))
  g.setIndex(new T.BufferAttribute(new Uint16Array(decode(scan.index)),1))
  const rest=new Float32Array(pos.count*3),indices=new Uint16Array(decode(scan.anchors))
  if(indices.length!==6*pos.count)throw Error('Missing PC bodice anchors')
  const seams=new Float32Array(pos.count)
  const influence=new Float32Array(indices.length)
  const candidates=Array.from(new Set(indices))
  const p=new T.Vector3()
  const nearest=new Float64Array(6)
  for(let i=0;i<pos.count;i++){
    p.fromBufferAttribute(pos,i)
    // The side seam lies directly under the arm in a relaxed posture.
    const radial=smoothstep(Math.abs(p.x),.61,.856)
    seams[i]=Math.sign(p.x)*radial*(1-smoothstep(-p.y,1.82,2.33))*(1-smoothstep(p.z,.26,.63))
    const o=i*6
    for(let k=0;k<6;k++){
      const j=indices[o+k]
      nearest[k]=(p.x-base[j])**2+(p.y-base[j+1])**2+(p.z-base[j+2])**2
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
      return !!(inside[a]&&inside[b]&&inside[c])
    }
  }
}
