// The body is published from the PC assembly. The historic clothing scene
// supplies the head on first import only. It never supplies body vertices.
import {spawnSync} from 'node:child_process'
import {existsSync} from 'node:fs'
import {mkdtemp,rm,mkdir,rename} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import {tmpdir} from 'node:os'
import {fileURLToPath} from 'node:url'

process.chdir(fileURLToPath(new URL('..',import.meta.url)))
const mac='/Applications/Blender.app/Contents/MacOS/Blender'
const blender=process.env.BLENDER_PATH||(existsSync(mac)?mac:'blender')
function run(file,script,...args){
  const result=spawnSync(blender,['-b','--factory-startup','-t','4','--disable-autoexec',
    '--python-exit-code','1',file,'-P',resolve(script),'--',...args],{stdio:'inherit'})
  if(result.error)throw result.error
  if(result.status!==0)throw Error(script+' failed')
}
const mode=process.argv[2]??'publish'
const main=resolve('blender/Hajimi-Base.blend')
if(mode==='skin'){
  const target=resolve('src/generated/pcSkin.json')
  const draft=target+'.'+process.pid+'.tmp'
  try{
    run(main,'blender/migration/skin_maps.py',draft)
    await rename(draft,target)
  }finally{await rm(draft,{force:true})}
}else if(mode==='publish'){
  const target=resolve('src/generated/siroino.json')
  const draft=target+'.'+process.pid+'.tmp'
  try{
    run(main,'blender/migration/native_export.py',draft)
    await rename(draft,target)
  }finally{await rm(draft,{force:true})}
}else if(mode==='create'){
  if(!process.argv[3])throw Error('Provide a new directory to hold both .blend files')
  const folder=resolve(process.argv[3])
  await mkdir(folder)
  const temp=await mkdtemp(join(tmpdir(),'hajimi-pc-'))
  try{
    const source=join(temp,'original.blend'),head=join(temp,'head.blend')
    const pc=join(folder,'Hajimi-Siroino.blend')
    const unzip=spawnSync('python3',['-c',
      'import sys,zipfile,pathlib;pathlib.Path(sys.argv[1]).write_bytes(zipfile.ZipFile("assets/SiroinoSotai_1.0.zip").read("SiroinoSotai_1.0/SiroinoSotai.blend"))',
      source],{stdio:'inherit'})
    if(unzip.status!==0)throw Error('Cannot read the original SiroinoSotai archive')
    run(source,'blender/migration/native_rig.py',pc)
    run(resolve('blender/Hajimi.blend'),'blender/base_only.py',head)
    const fitted=join(folder,'Hajimi-Mannequin.blend')
    run(pc,'blender/migration/native_mannequin.py',fitted)
    run(head,'blender/migration/join.py',fitted,join(folder,'Hajimi-Base.blend'))
  }finally{await rm(temp,{recursive:true,force:true})}
}else if(mode==='check'){
  run(main,'tests/check_siroino_neck.py')
  run(main,'blender/migration/check_contacts.py','--strict')
}else throw Error('Unknown body command '+mode)
