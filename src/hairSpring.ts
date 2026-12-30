import {BufferAttribute,DynamicDrawUsage,Group,Matrix4,Mesh,SkinnedMesh,Vector3 as V,MathUtils} from 'three'
import {meshParts} from './parts'
import {curlGuides} from './hairLocks'
import {hairContacts} from './hairContact'
import {cheekWeight} from './expressionRig'
import {FACE} from './face'

const {clamp,smoothstep}=MathUtils

// Additional spring bones follow the drawn curves, outside the Blender skin.
// Offsets relative to the animated guide preserve both the silhouette at rest
// and the corrective keys. Integrate in character space, excluding the orbit.
function chain(points:V[],frequency:number,limit:number,carry:number,damping=1.12){
  const nodes=points.map(rest=>({
    rest,goal:new V(),last:new V(),target:new V(),position:new V(),velocity:new V(),offset:new V()
  }))
  const delta=new V(),aim=new V(),segment=new V(),inverse=new Matrix4()
  return {nodes,step(frame:Matrix4,driver:Matrix4,dt:number,reset:boolean){
    inverse.copy(frame).invert()
    for(const n of nodes)n.goal.copy(n.rest).applyMatrix4(driver)
    if(reset){
      for(const n of nodes){
        n.last.copy(n.goal)
        n.position.copy(n.goal)
        n.velocity.setScalar(0)
        n.offset.setScalar(0)
      }
      return
    }
    const count=Math.ceil(dt*120),h=dt/count
    for(let k=1;k<=count;k++){
      for(let j=0;j<nodes.length;j++){
        const n=nodes[j]
        n.target.lerpVectors(n.last,n.goal,k/count)
        if(!j){n.position.copy(n.target);continue}
        const parent=nodes[j-1],u=j/(nodes.length-1)
        const omega=frequency*(1.4-.55*u)
        const length=n.target.distanceTo(parent.target)
        // Spring toward the posed segment with some of its parent's lag.
        aim.subVectors(parent.position,parent.target).multiplyScalar(.58).add(n.target)
        delta.subVectors(n.goal,n.last).multiplyScalar((1-carry)/count)
        n.position.add(delta)
        n.velocity.addScaledVector(aim.sub(n.position),h*omega*omega)
          .multiplyScalar(Math.exp(-damping*h*omega))
        n.position.addScaledVector(n.velocity,h)
        // Redistribute stretch along the curl. Limit excursions on spins,
        // where a rigid lock would otherwise whip across the face.
        segment.subVectors(n.position,parent.position)
        if(segment.lengthSq()>1e-10)
          n.position.lerp(segment.setLength(length).add(parent.position),.52)
        delta.subVectors(n.position,n.target)
        const range=limit*u
        if(delta.lengthSq()>range*range){
          n.position.copy(n.target).add(delta.setLength(range))
          const outward=n.velocity.dot(delta)
          if(outward>0)n.velocity.addScaledVector(delta,-outward/(range*range))
        }
      }
    }
    for(const n of nodes){
      n.last.copy(n.goal)
      n.offset.copy(n.position).applyMatrix4(inverse).sub(delta.copy(n.goal).applyMatrix4(inverse))
    }
  }}
}

function guides(side:number,fitted:boolean){
  const point=(x:number,y:number,z:number)=>new V(x*side,y,z)
  const rear=(width:number,depth:number,speed:number,reach:number)=>
    chain(Array.from({length:6},(_,i)=>{
      const u=i/5
      return point(.55+(width-.55)*Math.sin(u*1.78),-.52-4.68*u,-.65-depth*Math.sin(u*1.68))
    }),speed,reach,.71)
  return [
    rear(1.45,.63,13.6,.63),
    rear(2.58,1.05,11.8,.84),
    rear(3.16,1.94,10.6,1.02),
    // Follow the contact arc through the collarbone and chest. The lighter
    // hook may swing independently without lifting the broad upper lock.
    fitted?chain([point(.71,-.52,.14),point(.48,-1.33,.49),
      point(.63,-2.14,1.03),point(.64,-2.95,.91)],22,.16,.49,1.30):
      chain([point(.7,-.52,.28),point(.64,-1.2,.62),point(.48,-1.9,.79),point(.81,-2.7,.58)],18,.27,.58),
    chain([point(.71,.48,.31),point(.78,-.06,.43),point(.74,-.61,.4)],26,.06,.45)
  ]
}

// Use a continuous field across neighbouring locks, including the duplicated
// edge vertices and the thin painted flyaways that branch from larger curls.
function weights(mesh:Mesh,fringe:boolean,chains:ReturnType<typeof chain>[]){
  const p=mesh.geometry.getAttribute('position'),n=p.count
  const spring=new BufferAttribute(new Float32Array(n*3),3).setUsage(DynamicDrawUsage)
  mesh.geometry.setAttribute('springOffset',spring)
  const values=chains.flatMap(chain=>chain.nodes.map(node=>node.offset))
  const first=chains.map(c=>values.indexOf(c.nodes[0].offset))
  const indices=new Uint8Array(n*2),blend=new Float32Array(n*4)
  const curlLength=mesh.geometry.userData.refitHair?2.43:2.18
  const front=new Uint8Array(n),moving:number[]=[]
  const cheek=fringe?new Float32Array(n):undefined
  for(let i=0;i<n;i++){
    const x=p.getX(i),y=p.getY(i),z=p.getZ(i),side=x<0?0:5
    const a=Math.abs(x)
    if(!fringe&&y>=-.48)continue
    if(fringe&&y>=.76)continue
    moving.push(i)
    if(cheek&&y<0)cheek[i]=cheekWeight(x,y,z)
    // Shoulder curls are the only forward locks below the earlobes.
    const curl=z>-.185
    front[i]=Number(curl)
    const depth=smoothstep(-z+.28*a,.93,3.46)*2
    const near=Math.min(1,Math.floor(depth))
    const centre=fringe&&a<.32
    const panel=x<0?11:12
    const layer=fringe?(centre?smoothstep(a,.045,.32):smoothstep(a,.32,.7)):depth-near
    const left=fringe?(centre?10:panel):side+(curl?3:near)
    const right=fringe?(centre?panel:side+4):curl?left:left+1
    const t=fringe?clamp((.76-y)/.86,0,1)*2:curl?clamp((-.52-y)/curlLength,0,1)*3:clamp((-.52-y)/4.68,0,1)*5
    const s=fringe&&!centre?clamp((.48-y)/1.09,0,1)*2:t
    const bind=(slot:number,id:number,u:number,w:number)=>{
      const j=Math.min(Math.floor(u),chains[id].nodes.length-2)
      indices[2*i+slot]=first[id]+j
      blend[4*i+2*slot]=w*(1-u+j)
      blend[4*i+2*slot+1]=w*(u-j)
    }
    bind(0,left,t,1-layer)
    bind(1,right,s,layer)
  }
  const ids=Uint32Array.from(moving)
  return {spring,ids,front,write(gain:number,puff=0){
    const out=spring.array
    for(let k=0;k<ids.length;k++){
      const i=ids[k],l=indices[i*2],r=indices[i*2+1]
      const a=values[l],b=values[l+1],c=values[r],d=values[r+1]
      const u=blend[4*i],v=blend[4*i+1],w=blend[4*i+2],z=blend[4*i+3]
      out[i*3]=gain*(a.x*u+b.x*v+c.x*w+d.x*z)
      out[i*3+1]=gain*(a.y*u+b.y*v+c.y*w+d.y*z)
      out[i*3+2]=gain*(a.z*u+b.z*v+c.z*w+d.z*z)
      if(fringe){
        // Constrain the stroke to slide around the face. An inward impulse
        // on the central lock can otherwise take its thin edge under the skin.
        const x=p.getX(i),y=p.getY(i)-.15,z=p.getZ(i)
        const dx=out[i*3],dy=out[i*3+1],dz=out[i*3+2]
        const r2=x*x+y*y+z*z
        const clearance=.35+.72*(1-smoothstep(Math.abs(x),.22,.54))
        const radial=clearance*Math.sqrt(r2*(dx*dx+dy*dy+dz*dz))
        const correction=Math.max(0,radial-x*dx-y*dy-z*dz)/Math.max(.01,r2)
        out[i*3]+=correction*x
        out[i*3+1]+=correction*y
        out[i*3+2]+=correction*z
        if(cheek&&puff){
          const contact=cheek[i]*puff
          out[i*3]+=Math.sign(x)*.029*contact
          out[i*3+2]+=.039*contact
        }
      }
    }
    spring.needsUpdate=true
  }}
}

// Each ribbon has its own response time. Preserve the shared motion of
// the roots and the close-fitting underlayer, even on a fast change of pose.
function looseCurls(hair:Mesh,spring:BufferAttribute){
  const {locks,weights,along}=curlGuides(hair.geometry)
  const curls=locks.map(({points,length,ids})=>{
    const depth=smoothstep(-points[points.length-1].z,1,2.8)
    const long=smoothstep(length,1,7)
    const width=smoothstep(Math.abs(points[points.length-1].x),.8,3.6)
    const speed=20-6.9*long-2.1*depth-1.6*width
    const reach=.55+.39*long+.24*depth
    const spread=.31+.36*long
    return {ids:Uint32Array.from(ids),guide:chain(points,speed,reach,.84+.07*width,1.10-.15*width),spread}
  })
  const out=spring.array
  return (frame:Matrix4,driver:Matrix4,dt:number,reset:boolean,gain:number)=>{
    for(const {ids,guide,spread} of curls){
      guide.step(frame,driver,dt,reset)
      if(reset)continue
      const nodes=guide.nodes
      for(let k=0;k<ids.length;k++){
        const i=ids[k],t=along[i],j=Math.min(Math.floor(t),nodes.length-2)
        const a=nodes[j].offset,b=nodes[j+1].offset
        const u=gain*(1-t+j),v=gain*(t-j)
        const x=a.x*u+b.x*v-out[3*i],y=a.y*u+b.y*v-out[3*i+1],z=a.z*u+b.z*v-out[3*i+2]
        // Keep a hooked tip near its neighbours under fast spins, without
        // clamping ordinary walking motion or snapping at a hard limit.
        const w=weights[i]/Math.sqrt(1+(x*x+y*y+z*z)/(spread*spread))
        out[3*i]+=w*x
        out[3*i+1]+=w*y
        out[3*i+2]+=w*z
      }
    }
  }
}

export function hairSpring(model:Group){
  const parts=meshParts(model),hair=parts.get('Hair') as SkinnedMesh,fringe=parts.get('Fringe')!
  // One shared centre guide keeps the seam on the forehead closed.
  const centre=chain([new V(0,.76,.69),new V(0,.38,.82),new V(0,-.1,.84)],30,.032,.38)
  const panels=[-1,1].map(s=>chain([new V(.23*s,.76,.67),new V(.33*s,.36,.72),
    new V(.39*s,-.1,.71)],24,.047,.51,1.26))
  const fitted=!!hair.geometry.userData.refitHair
  const chains=[...guides(-1,fitted),...guides(1,fitted),centre,...panels]
  const long=weights(hair,false,chains),bangs=weights(fringe,true,chains)
  const face=model.getObjectByName(FACE) as Mesh|undefined
  const cheek=face?.morphTargetDictionary?.['鼓颊']
  const curls=looseCurls(hair,long.spring)
  const pelvis=model.getObjectByName('骨盆')!
  const swing=(hair.material as import('three').ShaderMaterial).uniforms.swing
  const native=model.getObjectByName('SiroinoSotai_PC') as Mesh|undefined
  if(native){
    parts.set('Body',native)
    model.traverse(o=>{
      if(o instanceof Mesh&&o.userData.garment)parts.set(o.userData.garment,o)
    })
  }
  const contact=hairContacts(parts,long)
  const root=new Matrix4(),frame=new Matrix4(),head=new Matrix4(),driver=new Matrix4()
  let ready=false
  return (dt:number,live:boolean,pose=0,inertia=1)=>{
    const gain=clamp(inertia,0,1.4)
    model.updateWorldMatrix(true,false)
    model.updateMatrixWorld(true)
    root.copy(model.matrixWorld).invert()
    frame.multiplyMatrices(root,hair.matrixWorld)
    head.multiplyMatrices(root,fringe.matrixWorld)
    // Include some real head motion even when the neck corrective counter-
    // rotates the heavy lengths during a dance.
    driver.copy(frame)
    for(let i=0;i<16;i++)driver.elements[i]+=.48*(head.elements[i]-frame.elements[i])
    const reset=!ready||!live||dt<=0||dt>.1
    for(let i=0;i<chains.length;i++){
      const short=i%5===4||i>=10
      chains[i].step(short?head:frame,short?head:driver,dt,reset)
    }
    ready=live
    bangs.write(gain,cheek===undefined?0:face?.morphTargetInfluences?.[cheek])
    long.write(gain*(1-pose))
    // The curls respond more strongly to the head than the dense underlayer.
    // During the in-place walk, add the actual lateral transfer of weight
    // and heel drop. Feeding the spring lets the stride die out after a stop.
    for(let i=0;i<16;i++)driver.elements[i]+=.33*(head.elements[i]-frame.elements[i])
    const walk=swing.value.z
    driver.elements[12]+=1.65*walk*pelvis.position.x
    driver.elements[13]+=1.28*walk*pelvis.position.y
    curls(frame,driver,dt,reset,gain*(1-pose))
    contact(dt,reset,pose)
  }
}
