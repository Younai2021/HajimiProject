// Run node scripts/pc-dressed.mjs to regenerate the independent dressing file.
// Use --output /path/to/new.blend for a separate copy. Never write the source.
import {spawnSync} from 'node:child_process'
import {existsSync} from 'node:fs'
import {mkdtemp,writeFile,rename,rm} from 'node:fs/promises'
import {createRequire} from 'node:module'
import {dirname,join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {build} from 'esbuild'
import {createCanvas,Path2D} from '@napi-rs/canvas'

const project=fileURLToPath(new URL('..',import.meta.url))
const source=join(project,'blender/Hajimi-Base.blend')
const defaultDest=join(project,'blender/Hajimi-Dressed.blend')
const args=process.argv.slice(2)
if(args.length&&(args.length!==2||args[0]!=='--output'))
  throw Error('Usage: node scripts/pc-dressed.mjs [--output new.blend]')
const dest=args.length?resolve(args[1]):defaultDest
if(!dest.endsWith('.blend')||dest===source||(dest!==defaultDest&&existsSync(dest)))
  throw Error('Provide a new .blend filename or use the default dressing file')
const mac='/Applications/Blender.app/Contents/MacOS/Blender'
const blender=process.env.BLENDER_PATH||(existsSync(mac)?mac:'blender')

// Blender's solid vertex-colour view has no fragment shader. Keep the
// small-scale folds, warm joints and baked occlusion on the original cage.
function previewColors(base,{normal,recess}){
  const rgb=new Float32Array(base.length)
  const bell=t=>Math.exp(-t*t)
  for(let j=0,i=0;j<base.length;j+=3,i++){
    const x=Math.abs(base[j]),d=-base[j+1],z=base[j+2]
    const front=Math.min(1,Math.max(0,(z-.15)/.20))
    const v=d-6.76,arc=Math.abs(x-.48)-(.157-.255*v-.12*v*v)
    const knee=front*bell(arc/.032)*bell(v/.17)
    const pit=z>.55?bell(x/.023)*bell((d-3.371)/.072):0
    const tint=.24*bell(v/.32)+.22*bell((x-2.24)/.23)+.16*bell((x-.89)/.34)*bell((d-1.42)/.32)
      +.17*Number(x>3.62||d>9.95)
    const key=-.29*normal.getX(i)+.63*normal.getY(i)+.716*normal.getZ(i)
    const shade=Math.min(1,.77*recess.getX(i)+.47*knee+.94*pit+.48*Math.max(0,.66-key))
    rgb[j]=(1-.104*tint)*(1-.31*shade)
    rgb[j+1]=(.842-.507*tint)*(1-.69*shade)
    rgb[j+2]=(.795-.425*tint)*(1-.61*shade)
  }
  return rgb
}

async function capture(dir){
  const bundle=await build({
    stdin:{contents:"export {pcAvatar} from './src/pcAvatar';export {skinSeams} from './src/pcSkin'",resolveDir:project},
    platform:'node',bundle:true,write:false,format:'cjs'
  })
  const mod={exports:{}}
  globalThis.document={createElement:()=>createCanvas(1,1)}
  globalThis.Path2D=Path2D
  new Function('module','exports','require',bundle.outputFiles[0].text)(mod,mod.exports,createRequire(import.meta.url))
  const {model,root,pc,display,dress,tick}=mod.exports.pcAvatar()
  pc.restore()
  tick(0,0,0,0,0,'微笑',0,false)
  pc.apply('Rest',0)
  const {base,faces,bones}=pc.binding
  const files=[]
  function save(name,data){
    files.push(writeFile(join(dir,name),Buffer.from(data.buffer,data.byteOffset,data.byteLength)))
    return name
  }
  // Take the same draw subsets the runtime used, including the hidden
  // triangles of the ankle lining. The PC topology itself remains intact.
  function show(bits){
    display(false,{outfit:{sleeves:!!(bits&4),socks:!!(bits&2),shoes:!!(bits&1)}})
    dress()
    model.updateMatrixWorld(true)
    // Collapse render-only UV copies to the matching Blender point.
    const visible=pc.mesh.geometry.index.array.map(i=>i<base.length/3?i:mod.exports.skinSeams[i-base.length/3])
    const mask=new Uint8Array(faces.length/3)
    let k=0
    for(let j=0;j<faces.length;j+=3){
      if(visible[k]===faces[j]&&visible[k+1]===faces[j+1]&&visible[k+2]===faces[j+2])k+=3
      else mask[j/3]=1
    }
    if(k!==visible.length)throw Error('PC face subset changed order')
    return mask
  }
  const masks=[0,1,2,4].map(show)
  const sock=root.children.find(m=>m.name==='袜足')
  show(2)
  const complete=sock.geometry.index.array
  const all=show(7)
  const cuts=all.map((hidden,i)=>{
    const y=(base[faces[3*i]*3+1]+base[faces[3*i+1]*3+1]+base[faces[3*i+2]*3+1])/3
    const bits=masks[0][i]?(y> -3.425?1:2):
      4*masks[1][i]+8*masks[2][i]+16*masks[3][i]
    if(!!bits!==!!hidden)throw Error('Inconsistent dressed body visibility')
    return bits
  })
  const parts=[]
  function piece(mesh,indices,id){
    const {position,color,uv}=mesh.geometry.attributes
    if(!position||color?.itemSize!==3||!indices.length||indices.length%3)throw Error('Invalid garment: '+id)
    const stem='piece'+parts.length
    // Do not put invisible/unused toe vertices into the exposed ankle object.
    const remap=new Int32Array(position.count).fill(-1)
    const xyz=[],rgb=[],tex=[]
    const triangles=Uint32Array.from(indices,i=>{
      if(remap[i]===-1){
        remap[i]=xyz.length/3
        xyz.push(position.getX(i),position.getY(i),position.getZ(i))
        rgb.push(color.getX(i),color.getY(i),color.getZ(i))
        if(uv)tex.push(uv.getX(i),uv.getY(i))
      }
      return remap[i]
    })
    if(!xyz.every(Number.isFinite)||!rgb.every(Number.isFinite))throw Error('Non-finite '+id)
    let hardware
    if(id==='Skirt'){
      // Keep component IDs through corner remapping, even if an exporter
      // drops unused vertices or changes the order of triangle traversal.
      const {counts,mounts,chains}=createRequire(import.meta.url)('../src/generated/skirt.json')
      const start=counts.length-2-mounts
      const labels=new Int32Array(xyz.length/3)
      let i=counts.slice(0,start).reduce((a,b)=>a+b,0)
      for(let k=0;k<mounts;k++){
        const end=i+counts[start+k]
        for(;i<end;i++)if(remap[i]>=0)labels[remap[i]]=k+1
      }
      if(i+counts.at(-1)+counts.at(-2)!==position.count)throw Error('Invalid hardware layout')
      hardware={ids:save(stem+'.mount',labels),mounts,chains}
    }
    parts.push({id,hardware,p:save(stem+'.p',Float32Array.from(xyz)),c:save(stem+'.c',Float32Array.from(rgb)),
      uv:uv?save(stem+'.uv',Float32Array.from(tex)):undefined,f:save(stem+'.f',triangles)})
  }
  for(const mesh of root.children){
    if(!mesh.visible||!mesh.isMesh)continue
    if(!mesh.matrixWorld.equals(model.matrixWorld))
      throw Error('Expected PC-local garment coordinates: '+mesh.name)
    const g=mesh.geometry,{start,count}=g.drawRange
    const indices=g.index.array.subarray(start,start+count)
    piece(mesh,indices,mesh.userData.garment||mesh.name)
    if(mesh===sock){
      if(!indices.every((n,i)=>n===complete[i]))throw Error('Unexpected sock lining order')
      // The sole is retained for editing with the shoe controls switched off.
      piece(mesh,complete.subarray(indices.length),'袜底')
    }
  }
  const data={parts,bones,lift:model.position.y*.14,base:save('base.p',base),
    pressure:save('body.pressure',pc.mesh.geometry.attributes.pressure.array.subarray(0,base.length/3)),
    mask:save('body.mask',cuts),rgb:save('body.c',previewColors(base,pc.mesh.geometry.attributes))}
  await Promise.all(files)
  await writeFile(join(dir,'manifest.json'),JSON.stringify(data))
}

const dir=await mkdtemp(join(dirname(dest),'.pc-dressed-'))
try{
  await capture(dir)
  const output=join(dir,'template.blend')
  const result=spawnSync(blender,['-b','--factory-startup','--disable-autoexec','-t','2',
    '--python-exit-code','1',source,'-P',join(project,'blender/migration/dressed.py'),'--',dir,output],
    {stdio:'inherit'})
  if(result.error)throw result.error
  if(result.status!==0)throw Error('Blender dressing export failed')
  await rename(output,dest)
  console.log('Saved '+dest)
}finally{
  await rm(dir,{recursive:true,force:true})
}
