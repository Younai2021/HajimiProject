import {spawnSync} from 'node:child_process'
import {constants,existsSync} from 'node:fs'
import {copyFile,mkdir,mkdtemp,readFile,rename,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {dirname,join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {prepare} from './scene-data.mjs'

process.chdir(fileURLToPath(new URL('..',import.meta.url)))
const master=resolve('blender/Hajimi.blend'),asset=resolve('src/generated/hajimi.json')
const mac='/Applications/Blender.app/Contents/MacOS/Blender'
const blender=process.env.BLENDER_PATH||(existsSync(mac)?mac:'blender')
const mode=process.argv[2]??'--publish'
if(!['--create','--publish','--check','--glb'].includes(mode))throw new Error('Unknown Blender command '+mode)
if(mode==='--create'&&existsSync(master))throw new Error('Hajimi.blend already exists. Run npm run blender to publish your saved edits.')
const create=mode==='--create'||(mode==='--publish'&&!existsSync(master))
const check=mode==='--check',glb=mode==='--glb'
if(!create&&!existsSync(master))throw new Error('Run npm run blender:create first.')

const temp=await mkdtemp(join(tmpdir(),'hajimi-blender-'))
function run(load,...tasks){
  const args=['--background','--factory-startup','-t','5','--disable-autoexec','--python-exit-code','1']
  if(load)args.push(load)
  args.push('-P',resolve('blender/scene.py'),'--',temp,...tasks)
  const result=spawnSync(blender,args,{stdio:'inherit'})
  if(result.error?.code==='ENOENT')throw new Error('Blender not found. Set BLENDER_PATH to the Blender executable.')
  if(result.error)throw result.error
  if(result.status!==0)throw new Error('Blender stopped before publishing ('+(result.signal??result.status)+')')
}
async function replace(source,target){
  await mkdir(dirname(target),{recursive:true})
  const part=target+'.'+process.pid+'.tmp'
  try{
    await copyFile(source,part,constants.COPYFILE_EXCL)
    await rename(part,target)
  }finally{await rm(part,{force:true})}
}

try{
  if(create)await prepare(temp)
  const draft=join(temp,'Hajimi.blend')
  if(create)run(null,'create')
  // Always reopen the file. Drivers, packed images and poses must survive a save.
  run(create?draft:master,'verify',glb?'glb':'publish',...(check?['lips','eyes']:[]))
  if(glb){
    await replace(join(temp,'Hajimi.glb'),resolve('blender/Hajimi.glb'))
    console.log('Exported blender/Hajimi.glb')
  }else if(check){
    if(!(await readFile(asset)).equals(await readFile(join(temp,'hajimi.json'))))
      throw new Error('The Blender master and web asset differ. Run npm run blender to synchronize them.')
    console.log('Blender and WebGL assets are in sync.')
  }else{
    if(create)await copyFile(draft,master,constants.COPYFILE_EXCL)
    await replace(join(temp,'hajimi.json'),asset)
    console.log('Synced blender/Hajimi.blend → src/generated/hajimi.json')
  }
}finally{await rm(temp,{recursive:true,force:true})}
