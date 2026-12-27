// Run node tests/check-tail.mjs for sampled clearance of the free tail below the skirt.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { build } from 'esbuild'
import { Vector3 } from 'three'
import { createCanvas,Path2D } from '@napi-rs/canvas'

// Use the saved Blender export and the live player. Keep the 16 MB scene out
// of the module URL so a failed assertion still produces readable diagnostics.
const bundle=await build({
  stdin:{contents:['blender','parts','tailGesture'].map(id=>"export * from './src/"+id+"'").join(';'),resolveDir:process.cwd()},
  bundle:true,platform:'node',format:'esm',write:false,
  plugins:[{name:'external-scene',setup(ctx){
    ctx.onLoad({filter:/generated\/hajimi\.json$/},()=>({contents:'{}',loader:'json'}))
  }}]
})
const {blenderCharacter,meshParts,tailGesture,durations}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'))
globalThis.document={createElement:()=>createCanvas(1,1)}
globalThis.Path2D=Path2D
const {model,tick}=blenderCharacter(undefined,JSON.parse(await readFile('src/generated/hajimi.json','utf8')))
const meshes=meshParts(model)
const tail=meshes.get('Tail'),controller=tailGesture(model)
const v=new Vector3(),pos=tail.geometry.attributes.position
const rest=pos.array.slice()
const targets=['Skirt','Lining','Leg.L','Leg.R','Body'].map(id=>meshes.get(id))
// Compare depth intervals on a fine XY grid. Include all cells touched by
// triangle bounds, even if only part of a cell contains the actual surface.
const N=512,grid=new Float32Array(N*N)
const X=new Int32Array(Math.max(...[tail,...targets].map(m=>m.geometry.attributes.position.count))),Y=X.slice(),Z=new Float32Array(X.length)
function bounds(mesh,write){
 const g=mesh.geometry,p=g.attributes.position,ix=g.index.array
 for(let i=0;i<p.count;i++){
   mesh.getVertexPosition(i,v).applyMatrix4(mesh.matrixWorld)
   X[i]=Math.floor(64*v.x+256)
   Y[i]=Math.floor(64*(-v.y-3))
   Z[i]=v.z
 }
 let gap=Infinity
 for(let j=0;j<ix.length;j+=3){
   const a=ix[j],b=ix[j+1],c=ix[j+2]
   if(!write&&Math.min(rest[a*3+1],rest[b*3+1],rest[c*3+1])>=-5.06)continue
   const y0=Math.max(0,Math.min(Y[a],Y[b],Y[c])),y1=Math.min(N-1,Math.max(Y[a],Y[b],Y[c]))
   const x0=Math.max(0,Math.min(X[a],X[b],X[c])),x1=Math.min(N-1,Math.max(X[a],X[b],X[c]))
   const z=write?Math.min(Z[a],Z[b],Z[c]):Math.max(Z[a],Z[b],Z[c])
   for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
     const k=y*N+x
     if(write)grid[k]=Math.min(grid[k],z)
     else gap=Math.min(gap,grid[k]-z)
   }
 }
 return gap
}
for(const posture of ['idle','walk','star']){
 for(const mode of ['slow','flick','lift']){
   let min=Infinity,worst=0
   controller.play(mode)
   const frames=Math.ceil(durations[mode]*6)+1
   for(let frame=0;frame<=frames;frame++){
     const t=frame/6,star=Number(posture==='star')
     tick(t,1/60,0,0,0,'微笑',0,true,0,0,t,Number(posture==='walk'),t,0,0,false,0,star)
     controller.update(frame?1/6:0,star)
     model.updateMatrixWorld(true)
     grid.fill(Infinity)
     for(const mesh of targets)bounds(mesh,true)
     const gap=bounds(tail,false)
     if(gap<min){min=gap;worst=t}
   }
   console.log(posture,mode,min,worst)
   assert.ok(Number.isFinite(min)&&min>0,posture+' '+mode+' lost clearance at '+worst)
   assert.equal(controller.active,false)
   assert.deepEqual(pos.array,rest)
 }
}
