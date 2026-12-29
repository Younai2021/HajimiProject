// Run from the project root. Pass a candidate export as the optional path.
// node tests/check-hair-contact.mjs [--full | --every-frame] [--dance | --turn | --walk] [src/generated/hajimi.json]
// This evaluates geometry in character space. There is no camera or renderer.
import { readFile } from 'node:fs/promises'
import { strict as assert } from 'node:assert'
import { build } from 'esbuild'
import { Box3, MathUtils, Ray, Vector3 } from 'three'
import { createCanvas, Path2D } from '@napi-rs/canvas'

const args=process.argv.slice(2),dense=args.includes('--every-frame'),full=dense||args.includes('--full')
const files=args.filter(x=>!['--full','--every-frame','--dance','--turn','--walk'].includes(x))
assert.ok(files.length<=1&&!files[0]?.startsWith('--'),'Usage: node tests/check-hair-contact.mjs [--full | --every-frame] [--dance | --turn | --walk] [scene.json]')
const step=dense?1:full?2:10
const path=files[0]??'src/generated/hajimi.json'
const entries=['vrmaClip','shapeweld','vrmaRig','blender','parts']
const contents=entries.map(id=>"export * from './src/"+id+"'").join(';')
const compiled=await build({stdin:{contents,resolveDir:process.cwd()},bundle:true,format:'esm',platform:'node',write:false,
  plugins:[{name:'external-scene',setup(ctx){
    ctx.onLoad({filter:/generated\/hajimi\.json$/},()=>({loader:'json',contents:'{}'}))
  }}]})
const {blenderCharacter,meshParts,decodeVrma,stageOffset,vrmaRig}=await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].contents).toString('base64'))
globalThis.document={createElement:()=>createCanvas(1,1)}
globalThis.Path2D=Path2D
const {model,tick,updateHair}=blenderCharacter(undefined,JSON.parse(await readFile(path,'utf8')))
const parts=meshParts(model)
const lock=parts.get('Hair')
assert.equal(lock.skeleton?.bones.length,2,'Expected head and long-hair weights')

// Mirror LONG_LOCKS in src/hairPaint.ts before applying the two bone weights.
function sway(q,uniforms){
  const {swing:{value:v},idle:{value:idle}}=uniforms
  const {max,sin,cos,abs}=Math,{smoothstep}=MathUtils
  const fall=max(0,-q.y-.48),back=1-smoothstep(q.z,-.34,.24)
  const w=back*max(smoothstep(fall,0,4.46),.67*smoothstep(abs(q.x),1.65,3.72))
  const phase=v.y-.53*fall-.18*abs(q.x)
  const breeze=1.64*v.x-.87*fall+.47*q.x+.39*q.z
  const trail=v.z*sin(phase),lift=v.z*(.55+.45*cos(2*phase))
  q.x+=w*(.052*idle*sin(breeze)+.091*trail+.13*v.w)
  q.y+=w*(.023*idle*cos(breeze*1.5)+.068*lift-.018*q.x*trail)
  q.z-=w*(.041*idle*cos(breeze)+.262*v.z+.093*lift+.026*q.x*trail)
  const curl=(1-back)*smoothstep(fall,.59,2.15)
  q.x+=curl*(.014*idle*sin(breeze)+.026*trail)
  q.z+=curl*(.019*lift+.013*idle*(1+cos(breeze)))
  const ends=v.z*smoothstep(-q.z,1.48,2.38)*smoothstep(fall,1.35,4.32)
  const ripple=phase-.62+.26*q.x
  q.x+=.162*ends*sin(ripple)
  q.y+=.084*ends*sin(2*ripple-.66)
  q.z+=.082*ends*cos(ripple)
  return q
}

// Adjacent faces in the export normally share a strip. Keep a hierarchy of
// small face batches and refit its bounds after each animation step.
function surface(mesh){
  const {attributes:{position,springOffset},index:{array:faces}}=mesh.geometry
  const vertices=Array.from({length:position.count},()=>new Vector3())
  function node(first,end){
    const item={first,end,bounds:new Box3()}
    if(end-first>24){
      const mid=first+3*Math.floor((end-first)/6)
      item.left=node(first,mid)
      item.right=node(mid,end)
    }
    return item
  }
  const root=node(0,faces.length)
  function refit(item){
    const {bounds,left,right}=item
    if(left)return bounds.copy(refit(left)).union(refit(right))
    bounds.makeEmpty()
    for(let i=item.first;i<item.end;i++)bounds.expandByPoint(vertices[faces[i]])
    return bounds
  }
  return {mesh,vertices,faces,root,update(){
    for(let i=0;i<vertices.length;i++){
      const q=vertices[i]
      if(mesh===lock){
        sway(q.fromBufferAttribute(position,i),mesh.material.uniforms)
        mesh.applyBoneTransform(i,q)
      }else mesh.getVertexPosition(i,q)
      if(springOffset){q.x+=springOffset.getX(i);q.y+=springOffset.getY(i);q.z+=springOffset.getZ(i)}
      q.applyMatrix4(mesh.matrixWorld)
    }
    const b=refit(root)
    assert.ok(Number.isFinite(b.min.lengthSq()+b.max.lengthSq()),mesh.name+' non-finite vertex')
  }}
}

const ray=new Ray(),hit=new Vector3()
function pierces(a,b,p,q,r){
  ray.origin.copy(a)
  const distance=ray.direction.subVectors(b,a).lengthSq()
  if(distance<1e-20)return false
  ray.direction.normalize()
  return ray.intersectTriangle(p,q,r,false,hit)&&a.distanceToSquared(hit)<=distance
}
const hair=surface(lock),skirt=surface(parts.get('Skirt'))
const face=surface(model.getObjectByName('脸部 / 动态表情'))
const fringe=surface(parts.get('Fringe'))
// Reuse the refitted triangles, including the shader's spring offset.
// A ray against the rest mesh alone misses a tip crossing a pupil on reversal.
function hitsFringe(node){
  if(!ray.intersectsBox(node.bounds))return false
  if(node.left)return hitsFringe(node.left)||hitsFringe(node.right)
  const {vertices:v,faces:f}=fringe
  for(let i=node.first;i<node.end;i+=3)
    if(ray.intersectTriangle(v[f[i]],v[f[i+1]],v[f[i+2]],false,hit))return true
  return false
}
let farCovered=0,farSamples=0,nearCovered=0,nearSamples=0
function checkPupils(label){
  for(const side of ['L','R']){
    const eye=model.getObjectByName('Iris.'+side)
    eye.getVertexPosition(0,ray.origin).applyMatrix4(eye.matrixWorld)
    // Far eye to 45°, near eye all the way to profile. Beyond that the
    // nose naturally hides the far eye. Angles are relative to the head.
    for(let angle=-45;angle<=90;angle+=5){
      const yaw=MathUtils.degToRad(side==='L'?angle:-angle)
      for(const pitch of [0,15]){
        ray.direction.set(Math.sin(yaw),Math.tan(MathUtils.degToRad(pitch)),Math.cos(yaw))
          .transformDirection(fringe.mesh.matrixWorld)
        const covered=hitsFringe(fringe.root)
        // The cheek curl can pass in front of the pupil in profile.
        // Record these views separately from physical mesh intersections.
        if(angle<0){
          farSamples++
          if(covered)farCovered++
        }else if(angle>0||pitch>0){
          nearSamples++
          if(covered)nearCovered++
        }else assert.ok(!covered,label+' '+eye.name+' behind fringe at '+angle+'°/'+pitch+'°')
      }
    }
  }
}
const arms=['Arm.L','Arm.R'].map(id=>surface(parts.get(id)))
const body=[surface(parts.get('Bodice')),...arms,skirt]
// Earlier exports stored the skin inside the garments. On the continuous
// body, test all skin against hair, but only arms and hands against the skirt.
// Identify arm vertices through the shared rig, independent of vertex order.
const skin=parts.has('Body')?surface(parts.get('Body')):undefined
const armVertices=new Uint8Array(skin?.vertices.length??0)
if(skin){
  const joints=new Set(arms.flatMap(arm=>arm.mesh.skeleton.bones))
  body.push(skin)
  arms.push(skin)
  const isArm=skin.mesh.skeleton.bones.map(bone=>joints.has(bone))
  const {skinIndex,skinWeight}=skin.mesh.geometry.attributes
  for(let i=0;i<skinIndex.count;i++)for(let k=0;k<skinIndex.itemSize;k++){
    if(isArm[skinIndex.getComponent(i,k)]&&skinWeight.getComponent(i,k)>0)armVertices[i]=1
  }
  assert.ok(armVertices.some(Boolean),'No arm vertices on the body')
}
const box=new Box3(),other=new Box3()
function overlap(moving,obj,H=moving.root,B=obj.root){
  if(!H.bounds.intersectsBox(B.bounds))return false
  if(H.left&&(H.end-H.first>=B.end-B.first||!B.left))
    return overlap(moving,obj,H.left,B)||overlap(moving,obj,H.right,B)
  if(B.left)return overlap(moving,obj,H,B.left)||overlap(moving,obj,H,B.right)
  const h=moving.vertices,o=obj.vertices,f=moving.faces,g=obj.faces
  for(let i=H.first;i<H.end;i+=3){
    // Only the rear lining is embedded in the scalp. The entire fringe,
    // including the hidden shadow below the parting, must clear the face.
    if(obj===face&&moving===hair){
      const p=moving.mesh.geometry.attributes.position
      if(Math.min(p.getY(f[i]),p.getY(f[i+1]),p.getY(f[i+2]))>-.48)continue
    }
    const a=h[f[i]],b=h[f[i+1]],c=h[f[i+2]]
    box.makeEmpty().expandByPoint(a).expandByPoint(b).expandByPoint(c)
    if(!box.intersectsBox(B.bounds))continue
    for(let j=B.first;j<B.end;j+=3){
      if(moving===skirt&&obj===skin&&!armVertices[g[j]]&&!armVertices[g[j+1]]&&!armVertices[g[j+2]])continue
      const p=o[g[j]],q=o[g[j+1]],r=o[g[j+2]]
      other.makeEmpty().expandByPoint(p).expandByPoint(q).expandByPoint(r)
      if(!box.intersectsBox(other))continue
      if(pierces(a,b,p,q,r)||pierces(b,c,p,q,r)||pierces(c,a,p,q,r)||
         pierces(p,q,a,b,c)||pierces(q,r,a,b,c)||pierces(r,p,a,b,c))
        return moving.mesh.userData.blender+'#'+(i/3)+' / '+obj.mesh.userData.blender+'#'+(j/3)+' at '+hit.toArray().map(n=>n.toFixed(4)).join(', ')
    }
  }
  return false
}

const failures=new Map()
let frames=0
const ease=t=>MathUtils.smoothstep(t,0,1)
function pose(label,{t=0,live=false,gx=0,gy=0,mood='微笑',wave=0,phase=t,bow=0,walk=0,walkTime=t,down=0,up=0,open=0,star=0}) {
  tick(t,1/60,gx,gy,0,mood,0,live,wave,bow,phase,walk,walkTime,down,up,false,open,star)
  updateHair(1/60,live,star)
  check(label)
}
function check(label,dancing=false){
  if(!label)return
  frames++
  model.updateMatrixWorld(true)
  hair.update()
  for(const obj of body)obj.update()
  // The cuffs sweep past both the loose locks and the outer skirt panels.
  // Reuse the posed surfaces for both checks to avoid a second skinning pass.
  for(const obj of body){
    const contact=overlap(hair,obj)
    if(contact&&!failures.has(label))failures.set(label,contact)
  }
  if(fringe.mesh.visible){
    fringe.update()
    if(args.includes('--turn'))checkPupils(label)
    face.update()
    // A raised wrist can clear the shoulder locks but cross the bangs.
    for(const obj of arms){
      const contact=overlap(fringe,obj)
      if(contact&&!failures.has(label))failures.set(label,contact)
    }
    for(const h of [hair,fringe]){
      const contact=overlap(h,face)
      if(contact&&!failures.has(label))failures.set(label,contact)
    }
  }
  if(dancing)return
  for(const arm of arms){
    const contact=overlap(skirt,arm)
    if(contact&&!failures.has(label))failures.set(label,contact)
  }
}

if(args.includes('--walk')){
  // Start walking, change gaze mid-stride, then let the curls settle.
  let walkTime=0
  for(let f=0;f<=300;f++){
    const t=f/60,walk=ease(t*2.28)*ease((4.25-t)*2.9)
    if(walk)walkTime+=1/60
    const gx=Math.tanh(Math.sin(t*2.6)*4)
    pose(f%step?null:'step '+f,{t,gx,live:true,walk,walkTime})
  }
}else if(args.includes('--turn')){
  for(let f=0;f<=180;f++){
    const t=f/60,gx=f>140?0:Math.tanh(6*Math.sin(4.3*t))
    tick(t,1/60,gx,.6*Math.sin(t*3),0,'微笑',0,true)
    updateHair(1/60,true)
    if(f%(full?1:5))continue
    check('turn '+f,true)
  }
}else if(args.includes('--dance')){
  const apply=vrmaRig(model),rest=[]
  model.traverse(b=>{
    if(!b.isBone&&!b.name.startsWith('星坠.'))return
    const p=b.position.clone(),q=b.quaternion.clone()
    rest.push(()=>{b.position.copy(p);b.quaternion.copy(q)})
  })
  const catalog=JSON.parse(await readFile('assets/Shapeweld/catalog.json','utf8'))
  for(const {id,group} of catalog){
    if(group!=='舞蹈'&&id!=='Standard_Walk')continue
    const buf=await readFile('assets/Shapeweld/'+id+'.vrma')
    const clip=decodeVrma(buf.buffer.slice(buf.byteOffset,buf.byteOffset+buf.byteLength))
    const start=failures.size
    for(let f=0;f/60<clip.duration;f++){
      for(const reset of rest)reset()
      const t=f/60,sample=clip.sample(t)
      tick(t,1/60,0,0,0,'微笑',0,true)
      apply(sample.pose,stageOffset(new Vector3(),sample.hipsDelta),1)
      updateHair(f?1/60:0,true)
      if(f%step===0)check(id+' '+f,true)
    }
    console.log(id,failures.size-start,[...failures].slice(start))
  }
}else checkNative()

function checkNative(){
  for(const [name,state] of Object.entries({idle:{},point:{star:1},bow:{bow:1},wave:{wave:1},
    left:{gx:1},right:{gx:-1},down:{down:1},up:{up:1},open:{open:1},shy:{mood:'害羞'}}))
    pose(name,state)
  for(const gx of [-1,1])for(const gy of [-1,1]){
    pose('down '+gx+' '+gy,{gx,gy,down:1})
    pose('up '+gx+' '+gy,{gx,gy,up:1})
    pose(null,{gx,gy})
    for(let f=1;f<=75;f++)
      pose(f%(full?3:25)===0?'walk '+gx+' '+gy+' '+f:null,{gx,gy,live:true,t:f/60,walk:1})
    for(let f=1;f<=84;f++)
      pose(f%(full?2:14)===0?'point '+gx+' '+gy+' '+f:null,{gx,gy,live:true,t:1.25+f/60,star:ease(.86*f/60)})
  }

  // The cuff passes its nearest point between the coarse 25-frame samples.
  // The walk clip restarts independently of the idle breath and head sway.
  for(const start of full?[0,1.13,2.302,4.1,7.8,40.3]:[0,4.1]){
    for(const gx of [-1,1]){
      const look={gx,gy:-1,mood:start===0?'微笑':'害羞'}
      pose(null,{...look,t:start})
      for(let f=1;f<=76;f++){
        const near=gx>0?f>=29&&f<=48:f<=11||f>=66
        const test=full?near:gx>0?f===39:f===3
        pose(test?'cuff '+start+' '+gx+' '+f:null,{...look,live:true,t:start+f/60,walk:1,walkTime:f/60})
      }
    }
  }

  // The shy tilt and a rising chin bring the inner layer across the high collar.
  // Let the look controller ease out of the old lateral gaze as the chin rises.
  for(const start of [.75,1.5]){
    const look={gx:-1,gy:-1,mood:'害羞'}
    pose(null,{...look,t:start})
    for(let f=1;f<=54;f++){
      const test=full?f>=27:[34,40,46,52].includes(f)
      pose(test?'collar '+start+' '+f:null,{...look,live:true,t:start+f/60,up:ease(1.57*f/60)})
    }
  }

  // The three time scales differ: the gaze eases at 60 Hz, the arm wave starts
  // at a button press, and the free ends retain the character's global phase.
  for(const start of full?[2.86,3.57,3.93,4.64,11.54,19.08]:[3.57,3.93]){
    pose(null,{t:start,gx:1,gy:1})
    for(let f=1;f<=180;f++){
      const phase=f/60,wave=ease(phase/.62)*ease((3.3-phase)/.66)
      const test=full?f>=25:[48,72,96,108,120,132,144,156,168].includes(f)
      pose(test?'wave '+start+' '+f:null,{gx:1,gy:1,live:true,t:start+phase,wave,phase})
    }
  }
  if(full)for(const to of ['down','up','star','walk','bow']){
    const start=24.5
    pose(null,{t:start,gx:1,gy:1,wave:1})
    for(let f=1;f<=26;f++){
      const dt=f/60,amount=ease(dt*({down:1.57,up:1.57,walk:2.28,star:.86,bow:1/.87})[to])
      pose('wave to '+to+' '+f,{gx:1,gy:1,live:true,t:start+dt,wave:1-ease(dt/.44),phase:1.4+dt,walkTime:dt,[to]:amount})
    }
  }
}
if(farSamples)console.log(farCovered+'/'+farSamples+' oblique rays covered the far pupil.')
if(nearSamples)console.log(nearCovered+'/'+nearSamples+' angled rays covered the near pupil.')
console.log(frames+' poses checked, '+failures.size+' with an intersection.')
for(const [pose,contact] of [...failures].slice(0,10))console.error(pose,contact)
if(failures.size)process.exitCode=1
