import {BufferAttribute,type Material,MathUtils,Matrix4,Mesh,SkinnedMesh,Vector3} from 'three'

// The locks sit in two layers around the shoulders. Sample the posed cloth,
// including the flared cuffs, in torso space. A capsule alone undershoots
// their rim when the wrists fold. Use one point per small rest-space voxel.
function probes(mesh:Mesh,spacing:number,top:number,bottom:number){
  const p=mesh.geometry.getAttribute('position')
  const seen=new Set<number>(),indices=[]
  for(let i=0;i<p.count;i++){
    const y=p.getY(i)
    if(y>top||y<bottom)continue
    const key=Math.round(p.getX(i)/spacing)+256*Math.round(y/spacing)+65536*Math.round(p.getZ(i)/spacing)
    if(seen.has(key))continue
    seen.add(key)
    indices.push(i)
  }
  return Uint32Array.from(indices)
}

const size=80
function cell(x:number,y:number){
  const a=Math.round(x*9)+40,b=Math.round(-y*9)+8
  return a<2||b<2||a>=size-2||b>=size-2?0:b*size+a
}

// Spread a contact over nearby guide cells instead of making a dent at
// each vertex. The release is damped, but blocking an incoming cuff is instant.
const columns=18,rows=13,area=columns*rows
function surface(limit:number,decay=12){
  const depth=new Float32Array(size*size),push=new Float32Array(area),memory=push.slice()
  function spread(step:number){
    for(let i=step;i<area;i++)if(step===columns||i%columns)
      push[i]=Math.max(push[i],push[i-step]-.155)
    for(let i=area-step-1;i>=0;i--)if(step===columns||(i+1)%columns)
      push[i]=Math.max(push[i],push[i+step]-.155)
  }
  return {depth,push,clear(){depth.fill(-8);push.fill(0)},
    resolve(dt:number,reset:boolean){
      spread(1);spread(columns)
      const release=reset?0:Math.exp(-dt*decay)
      for(let i=0;i<area;i++){
        const v=Math.min(limit,Math.max(push[i],memory[i]*release))
        memory[i]=push[i]=v
      }
    }}
}

// The chest strands have a different rest clearance at each height.
// Sample the front panels separately from the sleeves. A waist ornament
// must not push an entire curl forward when only its hooked tip touches.
function frontPanels(parts:Map<string,Mesh>,hair:SkinnedMesh,front:Uint8Array){
  const cloth=['Bodice','Skirt'].map(id=>{
    const mesh=parts.get(id)!
    const points=mesh.geometry.getAttribute('position')
    const ids=probes(mesh,.032,-.93,-3.5).filter(i=>
      Math.abs(points.getX(i))<1.45&&points.getZ(i)>-.2)
    return {mesh,ids}
  })
  const p=hair.geometry.getAttribute('position')
  const strands=probes(hair,.028,-.93,-3.3).filter(i=>front[i])
  const gap=new Float32Array(64),memory=gap.slice()
  const field=new Float32Array(96*96),transform=new Matrix4(),v=new Vector3()
  function cell(x:number,y:number){
    const a=Math.round(26*x)+48,b=Math.round(-26*y)
    return a<1||b<1||a>94||b>94?0:b*96+a
  }
  return {
    sample(toChest:Matrix4){
      field.fill(-8)
      gap.fill(0)
      for(const {mesh,ids} of cloth){
        if(!mesh.visible)continue
        transform.multiplyMatrices(toChest,mesh.matrixWorld)
        for(const i of ids){
          mesh.getVertexPosition(i,v).applyMatrix4(transform)
          const c=cell(v.x,v.y)
          if(c)field[c]=Math.max(field[c],v.z)
        }
      }
    },
    strands,
    block(i:number,x:number,y:number,z:number){
      const c=cell(x,y)
      if(!c)return
      // Use the local panel first. Discount more distant samples at a
      // sloping seam rather than taking the deepest cell in a wide box.
      let depth=field[c]
      for(let j=c-96;j<=c+96;j+=96)
        depth=Math.max(depth,field[j-1]-.03,field[j]-.024,field[j+1]-.03)
      const d=depth+.024-z
      if(d<=0)return
      const k=MathUtils.clamp(Math.floor(-p.getY(i)*9),0,30)+(p.getX(i)>0?32:0)
      gap[k]=Math.max(gap[k],d)
      gap[k+1]=Math.max(gap[k+1],d)
    },
    resolve(dt:number,reset:boolean){
      const decay=reset?0:Math.exp(-18*dt)
      for(let i=1;i<64;i++)if(i!==32)gap[i]=Math.max(gap[i],gap[i-1]-.064)
      for(let i=62;i>=0;i--)if(i!==31)gap[i]=Math.max(gap[i],gap[i+1]-.064)
      for(let i=0;i<64;i++)memory[i]=Math.min(.39,Math.max(gap[i],memory[i]*decay))
    },
    offset(i:number){
      const t=MathUtils.clamp(-p.getY(i)*9,0,30)+(p.getX(i)>0?32:0),j=Math.floor(t)
      return memory[j]+(memory[j+1]-memory[j])*(t-j)
    }
  }
}

type Binding={spring:BufferAttribute,ids:Uint32Array,front:Uint8Array}
export function hairContacts(parts:Map<string,Mesh>,{spring,ids,front}:Binding){
  const hair=parts.get('Hair') as SkinnedMesh
  const chest=parts.get('Bodice')!.parent!
  const pcFrame=chest.userData.chest as Matrix4|undefined
  const back=surface(1.68,pcFrame?8.5:12),curl=surface(pcFrame?1.12:.47),inside=[surface(.68),surface(.68)]
  const body=['Arm.L','Arm.R','Bodice','Skirt','Body'].map(id=>{
    const mesh=parts.get(id)!
    return {mesh,indices:probes(mesh,id.startsWith('Arm')?.083:.13,-.7,-5.9),id,arm:id.startsWith('Arm')}
  })
  const toChest=new Matrix4(),toLocal=new Matrix4(),transform=new Matrix4()
  const q=new Vector3(),axis=new Vector3(),offset=new Vector3()
  const p=hair.geometry.getAttribute('position')
  const sample=probes(hair,.116,-.49,-6)
  const tips=sample.filter(i=>front[i]&&p.getY(i)< -2)
  const base=new Uint16Array(p.count),u=new Float32Array(p.count),v=u.slice(),weight=u.slice()
  for(const i of ids){
    const x=8.5+p.getX(i)*2,y=-p.getY(i)*2
    const a=Math.floor(x),b=Math.floor(y)
    base[i]=a+b*columns
    u[i]=x-a;v[i]=y-b
    weight[i]=MathUtils.smoothstep(-p.getY(i),.48,.98)
  }
  function block(layer:ReturnType<typeof surface>,i:number,x:number,y:number,z:number){
    const c=cell(x,y)
    if(!c)return 0
    let depth=-8
    for(let j=c-size;j<=c+size;j+=size)
      depth=Math.max(depth,layer.depth[j-1],layer.depth[j],layer.depth[j+1])
    const d=depth+z
    if(d<=0)return 0
    const amount=Math.min(layer===curl?(pcFrame?1.12:.47):1.68,d/Math.max(.25,weight[i])),a=base[i],b=a+columns
    const push=layer.push
    push[a]=Math.max(push[a],amount)
    push[a+1]=Math.max(push[a+1],amount)
    push[b]=Math.max(push[b],amount)
    push[b+1]=Math.max(push[b+1],amount)
    return d
  }
  // The shoulder curls start on the head and settle over the PC collar.
  // Blend their lower lengths into the moving chest frame before measuring
  // contacts, so a raised arm cannot pull the root across the cheek.
  // The transferred locks already follow the PC chest at rest. The legacy
  // shoulder ribbons still require their extra static depth correction.
  const fitted=!!hair.geometry.userData.refitHair
  const panels=fitted?frontPanels(parts,hair,front):undefined
  const collarLift=fitted?0:.31
  const sleeveDepth=fitted?1.34:pcFrame?1.12:.98
  const crossing=[0,0]
  const locks=pcFrame?ids.filter(i=>front[i]&&p.getY(i)<-.57):[]
  const lateral=new Vector3(),guide=new Vector3()
  function layOverCollar(pose:number){
    for(const i of locks){
      const depth=-p.getY(i)
      const w=MathUtils.smoothstep(depth,.57,1.97)*.93
      hair.getVertexPosition(i,q).applyMatrix4(transform)
      guide.fromBufferAttribute(p,i)
      guide.z+=collarLift*MathUtils.smoothstep(depth,.81,1.85)
      // The right cuff rises to the cheek in Point. Give the loose tip
      // room on the inside of the elbow, leaving its root on the temple.
      if(guide.x<0)guide.x+=.37*pose*MathUtils.smoothstep(depth,1.22,2.4)
      // Transform the correction as a displacement, retaining the springs.
      guide.sub(q).multiplyScalar(w)
      const a=toLocal.elements
      const {x,y,z}=guide
      const k=3*i
      spring.array[k]+=a[0]*x+a[4]*y+a[8]*z
      spring.array[k+1]+=a[1]*x+a[5]*y+a[9]*z
      spring.array[k+2]+=a[2]*x+a[6]*y+a[10]*z
    }
  }
  function lookup(field:Float32Array,i:number){
    const a=base[i],b=a+columns,x=u[i],y=v[i]
    return ((field[a]*(1-x)+field[a+1]*x)*(1-y)+(field[b]*(1-x)+field[b+1]*x)*y)*weight[i]
  }
  return (dt:number,reset:boolean,pose:number)=>{
    toChest.copy(chest.matrixWorld)
    if(pcFrame)toChest.multiply(pcFrame)
    toChest.invert()
    curl.clear();back.clear()
    for(const side of inside)side.clear()
    const release=reset?0:Math.exp(-12*dt)
    crossing[0]*=release
    crossing[1]*=release
    for(const {mesh,indices,id,arm} of body){
      if(!mesh.visible||!(mesh.material as Material).visible)continue
      transform.multiplyMatrices(toChest,mesh.matrixWorld)
      for(let k=0;k<indices.length;k++){
        mesh.getVertexPosition(indices[k],q).applyMatrix4(transform)
        const c=cell(q.x,q.y)
        if(!c)continue
        if(-q.z>back.depth[c])back.depth[c]=-q.z
        // On the front, a passing sleeve guides the curls inwards. The
        // hand can cross the chest in front of them without pulling them.
        // When the forearm crosses the tip, the side-only field can no
        // longer pass it outside the cuff. Detect the narrow gap between
        // the sleeve and centre panel, one side at a time in chest space.
        if(fitted&&arm&&q.y< -2.05&&q.y> -3.25&&q.z>1.04&&q.z<1.68){
          const side=Number(id==='Arm.L')
          const compression=1-MathUtils.smoothstep(Math.abs(q.x),.2,.58)
          crossing[side]=Math.max(crossing[side],compression)
        }
        if(arm&&Math.abs(q.x)>.4&&Math.abs(q.x)<1.55&&q.z<sleeveDepth){
          const d=inside[Number(q.x>0)].depth,j=cell(q.z,q.y)
          d[j]=Math.max(d[j],-Math.abs(q.x))
        }
        if(q.y> (pcFrame?-3.6:-3.1)&&q.z>curl.depth[c]&&(id==='Bodice'||(id==='Skirt'&&q.y< -2.32)))curl.depth[c]=q.z
      }
    }
    transform.multiplyMatrices(toChest,hair.matrixWorld)
    toLocal.copy(transform).invert()
    if(pcFrame)layOverCollar(pose)
    lateral.set(1,0,0).transformDirection(toLocal)
    axis.set(0,0,1).transformDirection(toLocal)
    for(let k=0;k<sample.length;k++){
      const i=sample[k],forward=front[i]
      hair.getVertexPosition(i,q).add(offset.fromBufferAttribute(spring,i)).applyMatrix4(transform)
      if(forward){
        const side=inside[Number(p.getX(i)>0)]
        const inward=block(side,i,q.z,q.y,Math.abs(q.x)+.056)
        q.x-=Math.sign(q.x)*inward
        if(!panels)block(curl,i,q.x,q.y,-q.z+(pcFrame?.075:.036))
      }else block(back,i,q.x,q.y,q.z+.075)
    }
    back.resolve(dt,reset);curl.resolve(dt,reset)
    // A raised waistband can push the bottom of a curl into a crossing
    // cuff. Recheck its lateral clearance at the corrected depth.
    for(const i of tips){
      hair.getVertexPosition(i,q).add(offset.fromBufferAttribute(spring,i)).applyMatrix4(transform)
      if(q.y< -2.45)block(inside[Number(p.getX(i)>0)],i,q.z+lookup(curl.push,i),q.y,Math.abs(q.x)+.065)
    }
    for(const side of inside)side.resolve(dt,reset)
    if(panels){
      panels.sample(toChest)
      // Use the final lateral adjustment. A sleeve sweeping the hair
      // over the chest changes the panel under the strand.
      for(const i of panels.strands){
        hair.getVertexPosition(i,q).add(offset.fromBufferAttribute(spring,i)).applyMatrix4(transform)
        const side=Number(p.getX(i)>0)
        const dx=Math.min(lookup(inside[side].push,i),.36*MathUtils.smoothstep(-p.getY(i),.82,1.65))
        panels.block(i,q.x+(side?-dx:dx),q.y,q.z)
      }
      panels.resolve(dt,reset)
    }
    const out=spring.array
    for(let k=0;k<ids.length;k++){
      const i=ids[k]
      let d=lookup(front[i]?curl.push:back.push,i)*(front[i]?1:-1)*(pcFrame?1:1-pose)
      if(panels&&front[i])d=panels.offset(i)
      else if(pcFrame&&front[i])d=Math.min(d,.37*MathUtils.smoothstep(-p.getY(i),.8,1.75))
      const right=p.getX(i)>0
      const slide=front[i]?lookup(inside[Number(right)].push,i):0
      const limit=fitted?.36*MathUtils.smoothstep(-p.getY(i),.82,1.65):
        .21*MathUtils.smoothstep(-p.getY(i),.91,1.82)
      let dx=(right?-1:1)*(pcFrame?Math.min(slide,limit):slide*(1-pose))
      const crossingTip=front[i]&&crossing[Number(right)]
      if(crossingTip&&p.getY(i)< -1.26){
        const w=crossingTip*MathUtils.smoothstep(-p.getY(i),1.26,1.70)
        hair.getVertexPosition(i,q).add(offset.fromBufferAttribute(spring,i)).applyMatrix4(transform)
        const tip=MathUtils.smoothstep(-p.getY(i),2.38,2.72)
        // A single raised wrist leaves space near the shoulder. When both
        // forearms close, settle the hair behind them against the collar.
        const shoulder=1-MathUtils.smoothstep(-p.getY(i),1.78,2.08)
        const opening=shoulder*(1-crossing[Number(!right)])
        const centre=(right?1:-1)*(.123+.20*opening+(.22+.19*tip)*(Math.abs(p.getX(i))-.60))
        const depth=1.073+.22*(p.getZ(i)-.95)+.19*tip-.38*(1-MathUtils.smoothstep(-p.getY(i),1.29,1.77))
        dx+=(centre-q.x-dx)*w
        d+=(depth-q.z-d)*w
      }
      out[3*i]+=d*axis.x+dx*lateral.x
      out[3*i+1]+=d*axis.y+dx*lateral.y
      out[3*i+2]+=d*axis.z+dx*lateral.z
    }
  }
}
