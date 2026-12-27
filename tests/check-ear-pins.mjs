// Run from the project root after publishing. Optional arguments are the
// number of camera angles per pose and the path of a freshly built scene.
// node tests/check-ear-pins.mjs 360 src/generated/hajimi.json
import { readFile } from 'node:fs/promises'
import { build } from 'esbuild'
import { Box3, Matrix4, OrthographicCamera, Ray, Vector3 } from 'three'
import { createCanvas, Path2D } from '@napi-rs/canvas'

const count=Number(process.argv[2]||360)
if(!Number.isSafeInteger(count)||count<=0)throw new Error('Expected a positive number of camera angles')
const scene=JSON.parse(await readFile(process.argv[3]||'src/generated/hajimi.json','utf8'))
const compiled=await build({stdin:{contents:"export {blenderCharacter} from './src/blender'; export {meshParts} from './src/parts';export {expressions} from './src/face'",resolveDir:process.cwd()},bundle:true,format:'esm',platform:'node',write:false,
  plugins:[{name:'external-scene',setup(ctx){
    ctx.onLoad({filter:/generated\/hajimi\.json$/},()=>({loader:'json',contents:'{}'}))
  }}]})
const {blenderCharacter,meshParts,expressions}=await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].contents).toString('base64'))
globalThis.document={createElement:()=>createCanvas(1,1)}
globalThis.Path2D=Path2D
const {model,tick,ears:control}=blenderCharacter(undefined,scene)
const parts=meshParts(model)
const camera=new OrthographicCamera(-2,2,2,-2,.1,65)
camera.position.z=12
camera.updateMatrixWorld()
const vector=()=>new Vector3()
const points=m=>Array.from({length:m.geometry.attributes.position.count},vector)
const ray=new Ray(),hit=vector(),direction=vector()
function cuts(a,b,p,q,r){
  direction.subVectors(b,a)
  const distance=direction.lengthSq()
  if(distance<1e-16)return false
  ray.set(a,direction.normalize())
  return ray.intersectTriangle(p,q,r,false,hit)&&hit.distanceToSquared(a)<=distance
}
const scale=28
function cells(bounds,cb){
  const {min,max}=bounds
  for(let x=Math.floor(scale*min.x);x<=Math.floor(scale*max.x);x++)
    for(let y=Math.floor(scale*min.y);y<=Math.floor(scale*max.y);y++)
      for(let z=Math.floor(scale*min.z);z<=Math.floor(scale*max.z);z++)cb(x*65536+y*256+z)
}

// Both ears move rigidly. Cache their triangle grids in local space and
// transform the pins into each ear's space as the parent joints move.
const ears=['Ear.R','Ear.L'].map(id=>{
  const m=parts.get(id),grid=new Map(),p=points(m)
  p.forEach((v,i)=>m.getVertexPosition(i,v))
  const ix=m.geometry.index.array
  for(let j=0;j<ix.length;j+=3){
    const a=p[ix[j]],b=p[ix[j+1]],c=p[ix[j+2]],bounds=new Box3().setFromPoints([a,b,c])
    const tri={a,b,c,bounds,stamp:0}
    cells(bounds,k=>{
      if(!grid.has(k))grid.set(k,[])
      grid.get(k).push(tri)
    })
  }
  return {id,m,grid,bounds:new Box3().setFromPoints(p),home:m.parent.rotation.z}
})
const pins=['Clip','Pins'].map(id=>({id,m:parts.get(id),v:points(parts.get(id))}))
const matrix=new Matrix4(),box=new Box3()
let stamp=0
function overlap(ear,pin){
  const {m,v}=pin
  matrix.copy(ear.m.matrixWorld).invert().multiply(m.matrixWorld)
  for(let i=0;i<v.length;i++)m.getVertexPosition(i,v[i]).applyMatrix4(matrix)
  if(!box.setFromPoints(v).intersectsBox(ear.bounds))return
  const ix=m.geometry.index.array
  const contact=new Box3()
  for(let k=0;k<ix.length;k+=3){
    const a=v[ix[k]],b=v[ix[k+1]],c=v[ix[k+2]]
    box.makeEmpty().expandByPoint(a).expandByPoint(b).expandByPoint(c)
    if(!box.intersectsBox(ear.bounds))continue
    stamp++
    cells(box.intersect(ear.bounds),key=>{
      const candidates=ear.grid.get(key)
      if(!candidates)return
      for(const t of candidates){
        if(t.stamp===stamp||!box.intersectsBox(t.bounds))continue
        t.stamp=stamp
        if(cuts(a,b,t.a,t.b,t.c)||cuts(b,c,t.a,t.b,t.c)||cuts(c,a,t.a,t.b,t.c)||
           cuts(t.a,t.b,a,b,c)||cuts(t.b,t.c,a,b,c)||cuts(t.c,t.a,a,b,c))contact.expandByPoint(hit)
      }
    })
  }
  if(!contact.isEmpty())return contact
}

const poses=[
  ...expressions.map(mood=>({name:mood,mood})),
  ...['left','right','perk','back'].flatMap(mode=>{
    const times=mode==='left'||mode==='right'?[.09,.205,.34,.56,.665]:[.12,.24,.4,.65,1.65,2.08,2.3]
    return times.flatMap(time=>[-.195,.195].map(turn=>({name:mode+' '+time+' '+turn,mode,time,turn})))
  }),
  ...[-.038,0,.105,.22,.308].map(t=>({name:'ear '+t,ear:t})),
  {name:'pet',pet:1},{name:'up',up:1},{name:'down',down:1},
  {name:'wave',wave:1},{name:'bow',bow:1},{name:'star',star:1},
  {name:'turn R',turn:-.195},{name:'turn L',turn:.195}
]
const failures=new Map()
for(const {name,mode,time,mood,ear:angle,pet=0,up=0,down=0,wave=0,bow=0,star=0,turn=0} of poses){
  control.reset()
  if(mode)control.play(mode)
  tick(1.2,time??1/60,0,0,0,mood??(pet?'开心':'微笑'),pet,false,wave,bow,1.2,0,0,down,up,false,0,star)
  if(angle!==undefined)ears.forEach(({m,home},k)=>m.parent.rotation.z=home+(k?1:-1)*angle)
  if(turn)parts.get('Hair').parent.rotation.y+=turn
  for(let j=0;j<count;j++){
    const yaw=j*360/count
    model.rotation.set(0,yaw*Math.PI/180,0,'XYZ')
    model.updateMatrixWorld(true)
    for(const pin of pins){
      pin.m.onBeforeRender(null,null,camera)
      for(const ear of ears){
        const region=overlap(ear,pin)
        if(!region)continue
        const label=[name,ear.id,pin.id].join(' / ')
        if(!failures.has(label))failures.set(label,{angles:[],box:new Box3()})
        const f=failures.get(label)
        f.angles.push(+yaw.toFixed(3))
        f.box.union(region)
      }
    }
  }
}
const format=p=>p.toArray().map(x=>+x.toFixed(4))
for(const [label,f] of failures){
  console.error(label,'yaw (deg)',f.angles.join(','),'ear-local min/max',format(f.box.min),format(f.box.max))
}
console.log(poses.length*count,'camera/pose samples,',failures.size,'intersecting ear/pin pose groups')
if(failures.size)process.exitCode=1
