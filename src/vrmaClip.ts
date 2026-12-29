import { Matrix4, Quaternion, Vector3 } from 'three'

type BoneMap=Record<string,{node:number}>
type NodeTRS={
  children?:number[],translation?:number[],rotation?:number[],scale?:number[],matrix?:number[]
}
type Sampler={input:number,output:number,interpolation?:string}
type Document={
  extensions?:{VRMC_vrm_animation?:{humanoid?:{humanBones:BoneMap}}}
  nodes:NodeTRS[]
  animations:{channels:{sampler:number,target:{node:number,path:string}}[],samplers:Sampler[]}[]
  accessors:{bufferView:number,byteOffset?:number,componentType:number,type:string,count:number,sparse?:unknown}[]
  bufferViews:{buffer:number,byteOffset?:number,byteLength:number,byteStride?:number}[]
}

// VRMA uses a GLB container. Read only embedded animation accessors, never
// follow external buffer or texture references from a dropped file.
function unpack(buffer:ArrayBuffer){
  const view=new DataView(buffer)
  const u32=(i:number)=>view.getUint32(i,true)
  if(buffer.byteLength<28||u32(0)!==0x46546c67||u32(4)!==2||
     u32(8)!==buffer.byteLength||u32(16)!==0x4e4f534a)throw Error('需要二进制 VRMA 文件')
  const start=28+u32(12)
  if(start>view.byteLength||u32(start-4)!==0x004e4942||start+u32(start-8)>view.byteLength)
    throw Error('VRMA 数据块不完整')
  const doc:Document=JSON.parse(new TextDecoder().decode(new Uint8Array(buffer,20,u32(12))))
  let remaining=8_000_000
  function read(id:number,size:number){
    const a=doc.accessors[id],b=doc.bufferViews[a?.bufferView]
    if(!b||b.buffer!==0||a.sparse||a.componentType!==5126||a.type!==(size===1?'SCALAR':'VEC'+size))
      throw Error('不支持的 VRMA 动作轨道')
    const base=b.byteOffset??0,offset=a.byteOffset??0,stride=b.byteStride??size*4
    const span=(a.count-1)*stride+size*4
    if(![a.count,base,offset,stride,b.byteLength].every(Number.isSafeInteger)||
       a.count<1||base<0||offset<0||stride<size*4||stride%4||(start+base+offset)%4||
       (remaining-=a.count*size)<0||
       offset+span>b.byteLength||base+b.byteLength>u32(start-8))
      throw Error('VRMA 动作轨道越界')
    const raw=new Float32Array(buffer,start+base+offset,span/4)
    const values=stride===size*4?raw:new Float32Array(a.count*size)
    if(values!==raw)for(let i=0;i<a.count;i++){
      const index=i*stride/4
      values.set(raw.subarray(index,index+size),i*size)
    }
    if(!values.every(x=>Number.isFinite(x)&&Math.abs(x)<=1e6))throw Error('VRMA 动作数据异常')
    return values
  }
  return {doc,read}
}

// Sample by timestamp, including irregular or decimated keyframes. Rotations
// take the shortest spherical path. glTF cubic keys are [in, value, out].
function track(keys:Float32Array,values:Float32Array,size:3|4,mode='LINEAR'){
  const cubic=mode==='CUBICSPLINE',last=keys.length-1
  if(!['STEP','LINEAR','CUBICSPLINE'].includes(mode)||
     values.length!==keys.length*size*(cubic?3:1)||
     keys.some((t,i)=>t<0||i>0&&t<=keys[i-1]))throw Error('VRMA 关键帧异常')
  const out=new Float32Array(size)
  const qa=new Quaternion(),qb=new Quaternion()
  return (t:number)=>{
    let i=0,j=last
    if(t>=keys[last])i=last
    else while(j-i>1){
      const m=(i+j)>>>1
      if(keys[m]<=t)i=m
      else j=m
    }
    const a=(cubic?3*i+1:i)*size,b=(cubic?3*j+1:j)*size
    if(mode==='STEP'||i===j||t<=keys[i]){
      for(let k=0;k<size;k++)out[k]=values[a+k]
    }else{
      const dt=keys[j]-keys[i],u=(t-keys[i])/dt
      if(cubic){
        const v=1-u,h0=(1+2*u)*v*v,h1=(1+2*v)*u*u
        for(let k=0;k<size;k++)out[k]=h0*values[a+k]+h1*values[b+k]+
          dt*u*v*(v*values[a+size+k]-u*values[b-size+k])
      }else if(size===4){
        qa.fromArray(values,a).normalize().slerp(qb.fromArray(values,b).normalize(),u).toArray(out)
      }else for(let k=0;k<3;k++)out[k]=values[a+k]*(1-u)+values[b+k]*u
    }
    return out
  }
}

// The output pose is Y up, +Z forward, avatar left along +X. It is a reusable
// frame for immediate playback. Clone its values before keeping a snapshot.
export function decodeVrma(buffer:ArrayBuffer){
  const {doc,read}=unpack(buffer)
  const bones=doc.extensions?.VRMC_vrm_animation?.humanoid?.humanBones
  const anim=doc.animations?.[0]
  if(!bones?.hips||!anim||!doc.nodes?.length)throw Error('文件没有 VRMA 人形动作')
  if(doc.nodes.length>16384||anim.channels.length>2048)throw Error('VRMA 节点或轨道过多')
  const names=new Map<number,string>()
  for(const [name,b] of Object.entries(bones)){
    if(!Number.isInteger(b.node)||!doc.nodes[b.node]||names.has(b.node))throw Error('VRMA 人形骨骼映射异常')
    names.set(b.node,name)
  }
  // Shapeweld labels the first two thumb joints using the legacy VRM 0.x names.
  for(const prefix of ['leftThumb','rightThumb']){
    const base=bones[prefix+'Proximal'],middle=bones[prefix+'Intermediate']
    if(base&&middle&&!bones[prefix+'Metacarpal']){
      names.set(base.node,prefix+'Metacarpal')
      names.set(middle.node,prefix+'Proximal')
    }
  }
  const parents=new Int32Array(doc.nodes.length).fill(-1)
  doc.nodes.forEach((n,i)=>{
    for(const child of n.children??[]){
      if(!Number.isInteger(child)||parents[child]!==-1)throw Error('VRMA 骨骼层级异常')
      parents[child]=i
    }
  })
  const rest=new Map<number,Matrix4>([[-1,new Matrix4()]])
  function world(index:number,depth=0):Matrix4{
    const cached=rest.get(index)
    if(cached)return cached
    const n=doc.nodes[index]
    if(!n||depth>128)throw Error('VRMA 骨骼层级异常')
    const local=new Matrix4()
    if(n.matrix)local.fromArray(n.matrix)
    else local.compose(new Vector3().fromArray(n.translation??[0,0,0]),
      new Quaternion().fromArray(n.rotation??[0,0,0,1]).normalize(),
      new Vector3().fromArray(n.scale??[1,1,1]))
    local.premultiply(world(parents[index],depth+1))
    if(!local.elements.every(x=>Number.isFinite(x)&&Math.abs(x)<1e8)||Math.abs(local.determinant())<1e-15)
      throw Error('VRMA 静止姿态异常')
    rest.set(index,local)
    return local
  }
  const hip=bones.hips.node,height=world(hip).elements[13]
  const pose:Record<string,Quaternion>=Object.create(null)
  const frame={pose,hipsDelta:new Vector3(),elevation:0}
  const apply:((time:number)=>void)[]=[]
  let duration=0,maxRise=0
  for(const {sampler,target:{node,path}} of anim.channels){
    const name=names.get(node)
    if(!name||!(path==='rotation'||node===hip&&path==='translation'))continue
    const {input,output,interpolation}=anim.samplers[sampler]
    const size=path==='rotation'?4:3
    const keys=read(input,1),sample=track(keys,read(output,size),size,interpolation)
    duration=Math.max(duration,keys[keys.length-1])
    const parent=world(parents[node])
    if(path==='rotation'){
      // VRM NormalizedLocalRotation = parentRestWorld * local(t) * inverse(restWorld).
      // Both rest matrices include any intermediate non-humanoid nodes.
      const basis=(m:Matrix4)=>new Quaternion().setFromRotationMatrix(new Matrix4().extractRotation(m)).normalize()
      const before=basis(parent),after=basis(world(node)).invert()
      const rotation=pose[name]=new Quaternion()
      apply.push(t=>rotation.fromArray(sample(t)).premultiply(before).multiply(after).normalize())
    }else{
      const start=new Vector3().fromArray(sample(0)).applyMatrix4(parent)
      const scale=height>1e-5?height:start.y
      if(!(scale>1e-5))throw Error('无法确定 VRMA 髋部高度')
      const value=new Vector3()
      for(const t of keys)maxRise=Math.max(maxRise,value.fromArray(sample(t)).applyMatrix4(parent).y/scale-1)
      apply.push(t=>{
        value.fromArray(sample(t)).applyMatrix4(parent)
        frame.elevation=value.y/scale-1
        frame.hipsDelta.copy(value).sub(start).divideScalar(scale)
      })
    }
  }
  if(!apply.length)throw Error('文件没有可播放的身体动作')
  return {duration,maxRise,channels:Object.keys(pose),sample(time:number){
    for(const update of apply)update(time)
    return frame
  }}
}
