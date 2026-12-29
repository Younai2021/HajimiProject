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
  const locks=pcFrame?ids.filter(i=>front[i]&&p.getY(i)<-.57):[]
  const lateral=new Vector3(),guide=new Vector3()
  function layOverCollar(pose:number){
    for(const i of locks){
      const depth=-p.getY(i)
      const w=MathUtils.smoothstep(depth,.57,1.97)*.93
      hair.getVertexPosition(i,q).applyMatrix4(transform)
      guide.fromBufferAttribute(p,i)
      guide.z+=.31*MathUtils.smoothstep(depth,.81,1.85)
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
        if(arm&&Math.abs(q.x)>.4&&Math.abs(q.x)<1.55&&q.z<(pcFrame?1.12:.98)){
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
        block(curl,i,q.x,q.y,-q.z+(pcFrame?.075:.036))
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
    const out=spring.array
    for(let k=0;k<ids.length;k++){
      const i=ids[k]
      let d=lookup(front[i]?curl.push:back.push,i)*(front[i]?1:-1)*(pcFrame?1:1-pose)
      if(pcFrame&&front[i])d=Math.min(d,.37*MathUtils.smoothstep(-p.getY(i),.8,1.75))
      const right=p.getX(i)>0
      const slide=front[i]?lookup(inside[Number(right)].push,i):0
      const dx=(right?-1:1)*(pcFrame?Math.min(slide,.21*MathUtils.smoothstep(-p.getY(i),.91,1.82)):slide*(1-pose))
      out[3*i]+=d*axis.x+dx*lateral.x
      out[3*i+1]+=d*axis.y+dx*lateral.y
      out[3*i+2]+=d*axis.z+dx*lateral.z
    }
  }
}
