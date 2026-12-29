import {build} from 'esbuild'
import {execFileSync} from 'node:child_process'
import {mkdir,readFile,writeFile,cp,mkdtemp,rm,rename} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
import {createCanvas,loadImage} from '@napi-rs/canvas'
import {pcScene} from '../scripts/pc-scene.mjs'
import {standaloneHTML} from '../scripts/local-viewer.mjs'

process.chdir(fileURLToPath(new URL('..',import.meta.url)))
const standalone=process.argv.includes('--web')
const test=process.argv.includes('--test')
if(!standalone&&process.platform!=='darwin')throw Error('The desktop application requires macOS and the Swift toolchain.')
const run=(cmd,args,env=process.env)=>execFileSync(cmd,args,{stdio:'inherit',env})
const output='dist/Hajimi.app'
const clips={name:'pet-clips',setup(b){
  b.onLoad({filter:/generated[\\/]siroino\.json$/},async({path})=>{
    const data=JSON.parse(await readFile(path,'utf8'))
    data.clips=Object.fromEntries(['Apose','Standard_Walk','Wave'].map(id=>[id,data.clips[id]]))
    return {contents:JSON.stringify(data),loader:'json'}
  })
}}

async function renderer(web){
  await mkdir(web,{recursive:true})
  await build({entryPoints:['desktop/renderer.ts'],outfile:web+'/pet.js',bundle:true,
    minify:true,target:'safari16',plugins:[pcScene,clips],legalComments:'inline'})
  const iris=(await readFile('hajimi card/eyes-iris.jpg')).toString('base64')
  await writeFile(web+'/index.html',(await readFile('desktop/pet.html','utf8')).replace('IRIS','data:image/jpeg;base64,'+iris))
}
async function icon(base,web){
  const source=await readFile('index.html','utf8')
  const logo=source.match(/<div id="logo"[^>]*>\s*(<svg[\s\S]*?<\/svg>)/)[1]
  const svg=logo.replace('<svg ','<svg xmlns="http://www.w3.org/2000/svg" width="832" height="768" ')
  const mark=await loadImage(Buffer.from(svg))
  const folder=base+'/Hajimi.iconset'
  await mkdir(folder)
  for(const n of [16,32,128,256,512])for(const ratio of [1,2]){
    const size=n*ratio,c=createCanvas(size,size),g=c.getContext('2d')
    g.scale(size/1024,size/1024)
    g.fillStyle='#fbfaff'
    g.beginPath();g.roundRect(90,90,844,844,190);g.fill()
    g.drawImage(mark,167,191,690,637)
    await writeFile(folder+'/icon_'+n+'x'+n+(ratio===2?'@2x':'')+'.png',c.toBuffer('image/png'))
  }
  run('iconutil',['-c','icns',folder,'-o',web+'/Hajimi.icns'])
}
async function macApp(base){
  const app=base+'/Hajimi.app',web=app+'/Contents/Resources'
  run('node_modules/.bin/tsc',['-p','desktop'])
  await renderer(web)
  const {viewer}=await import('../scripts/build.mjs')
  await writeFile(web+'/Hajimi.html',await standaloneHTML(viewer))
  await icon(base,web)
  await mkdir(app+'/Contents/MacOS')
  await cp('desktop/mac/Info.plist',app+'/Contents/Info.plist')
  await cp('LICENSE',web+'/LICENSE.txt')
  const notices=await Promise.all(['three','fflate','@pixiv/three-vrm-materials-mtoon'].map(async name=>
    name+'\n'+await readFile('node_modules/'+name+'/LICENSE','utf8')))
  await writeFile(web+'/ThirdParty.txt',notices.join('\n'))
  const arch=process.argv.includes('--arm64')||process.arch==='arm64'?'arm64':'x86_64'
  const target=arch+'-apple-macosx13.0'
  run('swiftc',['-swift-version','5','-target',target,'-O','desktop/mac/PetState.swift','desktop/mac/Dashboard.swift',
    'desktop/mac/Viewer.swift','desktop/mac/Smoke.swift','desktop/mac/main.swift','-o',app+'/Contents/MacOS/Hajimi'])
  run('codesign',['--force','--sign','-',app])
  run('codesign',['--verify','--strict',app])
  if(test){
    const report=resolve('workspace/pet-review')
    await mkdir(report,{recursive:true})
    run('swiftc',['-parse-as-library','desktop/mac/PetState.swift','desktop/mac/StateTests.swift','-o',base+'/tests'])
    run(base+'/tests',[])
    run(app+'/Contents/MacOS/Hajimi',[],{...process.env,HAJIMI_PET_CHECK:report})
  }
  // Only replace a previous local build after compiling and checking the candidate.
  try{await rename(output,base+'/previous.app')}catch(e){if(e.code!=='ENOENT')throw e}
  try{await rename(app,output)}catch(e){
    await rename(base+'/previous.app',output).catch(()=>{})
    throw e
  }
  console.log(output)
}
if(standalone)await renderer('dist/pet-preview')
else{
  await mkdir('dist',{recursive:true})
  const base=await mkdtemp('dist/.pet-')
  try{await macApp(base)}finally{await rm(base,{recursive:true,force:true})}
  if(process.argv.includes('--open'))run('open',[output])
}
