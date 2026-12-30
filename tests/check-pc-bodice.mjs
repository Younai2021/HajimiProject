// Run from the project root with node tests/check-pc-bodice.mjs.
// Test the rendered skin subset after pressure, in the same local coordinates
// as the dynamic garment. No screenshots or source asset files are required.
import assert from 'node:assert/strict'
import {mkdtemp,rm,writeFile} from 'node:fs/promises'
import {existsSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {createRequire} from 'node:module'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {build} from 'esbuild'
import {createCanvas,Path2D} from '@napi-rs/canvas'
import {pcScene} from '../scripts/pc-scene.mjs'

const require=createRequire(import.meta.url)
const {outputFiles}=await build({
  entryPoints:['src/pcAvatar.ts'],bundle:true,write:false,platform:'node',format:'cjs',
  plugins:[pcScene],external:['three','@pixiv/three-vrm-materials-mtoon']
})
const mod={exports:{}}
globalThis.document={createElement:()=>createCanvas(1,1)}
globalThis.Path2D=Path2D
new Function('module','exports','require',outputFiles[0].text)(mod,mod.exports,require)
const {pc,tick,dress,root,display}=mod.exports.pcAvatar()
const shirt=root.children.find(m=>m.userData.garment==='Bodice').geometry
const skin=pc.mesh.geometry
const {pressure,normal,position}=skin.attributes
assert.equal(pressure.count,position.count)
assert.ok(Math.max(...pressure.array)<.017&&Math.max(...pressure.array)>.01)
assert.equal(shirt.attributes.uv.count,shirt.attributes.position.count)
const poses=['Apose','inhale','exhale','Wave','Wave_Both_Hands','Bow','Arms_Crossed_Idle',
  'Sitting_Idle','Shrug','Dance_Hip_Hop','Standard_Walk','Bashful','Point','Laugh']
const temp=await mkdtemp(join(tmpdir(),'hajimi-shirt-'))
const save=(key,data)=>writeFile(join(temp,key),Buffer.from(data.buffer,data.byteOffset,data.byteLength))
try{
  display(false,{outfit:{sleeves:true,socks:true,shoes:true}})
  await save('skin.f',Uint32Array.from(skin.index.array))
  await save('shirt.f',Uint32Array.from(shirt.index.array))
  for(const id of poses){
    pc.restore()
    tick(0,0,0,0,0,'微笑',0,false)
    if(id==='Apose'||id==='inhale'||id==='exhale'){
      pc.animate({id:'Apose',time:pc.duration('Apose'),stance:1,dt:0,cut:true,
        breath:id==='inhale'?1:id==='exhale'?-1:0})
    }else pc.apply(id,.49*pc.duration(id))
    dress()
    const p=position.array.slice()
    for(let i=0;i<p.length;i++)p[i]-=pressure.array[Math.floor(i/3)]*normal.array[i]
    const cloth=shirt.attributes.position.array
    assert.ok(p.every(Number.isFinite)&&cloth.every(Number.isFinite),id)
    await save(id+'.skin',p)
    await save(id+'.shirt',cloth)
  }
  const mac='/Applications/Blender.app/Contents/MacOS/Blender'
  const binary=process.env.BLENDER_PATH||(existsSync(mac)?mac:'blender')
  const result=spawnSync(binary,['-b','--factory-startup','--disable-autoexec','-t','2',
    '--python-exit-code','1','-P',resolve('tests/check_pc_bodice.py'),'--',temp,...poses],{stdio:'inherit'})
  if(result.error)throw result.error
  assert.equal(result.status,0,'Bodice check failed')
}finally{
  await rm(temp,{recursive:true,force:true})
}
