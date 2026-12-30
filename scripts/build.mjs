import {trackingAssets} from './tracking-assets.mjs'
import { build } from 'esbuild'
import {pcScene} from './pc-scene.mjs'
import { readFile } from 'node:fs/promises'
import { dirname,join } from 'node:path'
import { pathToFileURL } from 'node:url'

const read=file=>readFile(file,'utf8')
const libraries=['three','fflate','@pixiv/three-vrm-materials-mtoon']
// Bundle the existing voice bank with the web viewer.
const voices={
  name:'offline-voices',
  setup(builder){
    builder.onLoad({filter:/哈基米配音[\\/](?:manifest|互动|动作库|交互升级|触摸音效)\.json$/},async({path})=>{
      const bank=JSON.parse(await read(path))
      const clips=bank.lines.flatMap(line=>line.clips).concat(bank.effects??[])
      for(const clip of clips){
        const wav=await readFile(join(dirname(path),clip.file))
        if(wav.toString('ascii',36,40)!=='data'||wav.length!==44+clip.samples*2||
           wav.readUInt32LE(24)!==bank.sampleRateHz||Math.abs(1000*clip.samples/bank.sampleRateHz-clip.durationMs)>.01)
          throw new Error('Recording and timing manifest disagree: '+clip.file)
        clip.url='data:audio/wav;base64,'+wav.toString('base64')
      }
      return {contents:JSON.stringify(bank),loader:'json'}
    })
  }
}
const [{outputFiles,metafile},source,style,licenses]=await Promise.all([
  build({entryPoints:['src/main.ts'],plugins:[voices,pcScene],loader:{'.md':'text'},platform:'browser',write:false,bundle:true,metafile:true,target:'es2021',minify:true,legalComments:'inline'}),
  read('index.html'),read('src/style.css'),
  Promise.all(libraries.map(async name=>name+'\n'+await read('node_modules/'+name+'/LICENSE')))
])
for(const id of Object.keys(metafile.inputs)){
  if(/^src\/(model|arms|torso|hair|skirt|skirtPose|sleevePose|armRig|legRig|fringe|legs|tail|illustrationHair)\.ts$/.test(id))
    throw new Error('The web preview must use the saved Blender model. Found authoring module: '+id)
}
const tracking=await trackingAssets(source)
licenses.push(await read('assets/mediapipe/NOTICE.txt'))
licenses.push(await read('node_modules/marked/LICENSE.md'))
const script='/*! '+licenses.join('\n')+'*/\n'+outputFiles[0].text
const illustrations=new Set(source.match(/\.\/hajimi card\/[^"]+\.jpg/g))
export const viewer={source:tracking.site,tracking:tracking.files,style,script,illustrations}
// The macOS build reuses the bundle without writing the website or dist/Hajimi.html.
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  const {publishViewer}=await import('./publish-viewer.mjs')
  await publishViewer(viewer)
  if(!process.argv.includes('--publish')){
    const {localViewer}=await import('./local-viewer.mjs')
    await localViewer(viewer)
  }
}
