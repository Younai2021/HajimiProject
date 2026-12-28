import { build } from 'esbuild'
import {pcScene} from './pc-scene.mjs'
import { readFile,writeFile,mkdir } from 'node:fs/promises'
import { dirname,join } from 'node:path'

const read=file=>readFile(file,'utf8')
const libraries=['three','fflate','@pixiv/three-vrm-materials-mtoon']
// Vite serves the original recordings. The standalone viewer must also work
// when opened via file://, without a local server or access to HachiMic.
const voices={
  name:'offline-voices',
  setup(builder){
    builder.onLoad({filter:/哈基米配音[\\/]manifest\.json$/},async({path})=>{
      const bank=JSON.parse(await read(path))
      for(const line of bank.lines)for(const clip of line.clips){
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
  build({entryPoints:['src/main.ts'],plugins:[voices,pcScene],platform:'browser',write:false,bundle:true,metafile:true,target:'es2021',minify:true,legalComments:'inline'}),
  read('index.html'),read('src/style.css'),
  Promise.all(libraries.map(async name=>name+'\n'+await read('node_modules/'+name+'/LICENSE')))
])
for(const id of Object.keys(metafile.inputs)){
  if(/^src\/(model|arms|torso|hair|skirt|skirtPose|sleevePose|armRig|legRig|fringe|legs|tail|illustrationHair)\.ts$/.test(id))
    throw new Error('The web preview must use the saved Blender model. Found authoring module: '+id)
}
const script='/*! '+licenses.join('\n')+'*/\n'+outputFiles[0].text
let html=source.replace('<link rel="stylesheet" href="./src/style.css">',()=>'<style>'+style+'</style>')
  .replace('<script type="module" src="./src/main.ts"></script>',()=>'<script>'+script.replaceAll(/<\/script/gi,'<\\/script')+'</script>')
const illustrations=new Set(source.match(/\.\/hajimi card\/[^"]+\.jpg/g))
for(const match of illustrations){
  const data=(await readFile(match)).toString('base64')
  html=html.replaceAll(match,'data:image/jpeg;base64,'+data)
}
await mkdir('dist',{recursive:true})
await writeFile('dist/Hajimi.html',html)
await writeFile('dist/Hajimi-Body.html',html.replace('<body>', '<body data-start="body">'))
await writeFile('dist/Hajimi-Expressions.html',html.replace('<body>', '<body data-start="expressions">'))
await writeFile('dist/Hajimi-Temples.html',html.replace('<body>', '<body data-start="temples">'))
console.log('dist/Hajimi.html', (Buffer.byteLength(html)/1024/1024).toFixed(2),'MiB')

// The PC inspection page has no dependency on the old outfit or its skeleton.
const [native,template]=await Promise.all([
  build({entryPoints:['blender/migration/native_view.ts'],platform:'browser',write:false,
    bundle:true,metafile:true,target:'es2021',minify:true,legalComments:'inline'}),
  read('blender/migration/native_view.html')
])
if('src/generated/hajimi.json' in native.metafile.inputs||!('src/generated/siroino.json' in native.metafile.inputs))
  throw Error('PC inspection requires only the native SiroinoSotai asset')
const standalone=template.replace('<!--SCRIPT-->',()=>'<script>/*! '+licenses.join('\n')+'*/\n'+native.outputFiles[0].text.replaceAll(/<\/script/gi,'<\\/script')+'</script>')
if(standalone===template)throw Error('Missing PC script placeholder')
await writeFile('dist/Hajimi-Siroino.html',standalone)
console.log('dist/Hajimi-Siroino.html',(Buffer.byteLength(standalone)/1024/1024).toFixed(2),'MiB')


if(process.argv.includes('--publish')){
  const {publishViewer}=await import('./publish-viewer.mjs')
  await publishViewer({source,style,script,illustrations,offline:html})
}
