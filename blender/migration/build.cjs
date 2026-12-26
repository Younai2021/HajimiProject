// Run from the project root: node blender/migration/build.cjs mesh.json dist/Hajimi-Siroino.html
const fs=require('node:fs'),path=require('node:path'),here=__dirname,root=process.cwd()
const {build}=require(root+'/node_modules/esbuild')
const {zlibSync}=require(root+'/node_modules/fflate')
const [,,src,dest]=process.argv
const migrated=JSON.parse(fs.readFileSync(src,'utf8'))
const clips=Object.fromEntries(migrated.shots.map(({id})=>[id,fs.readFileSync('assets/Shapeweld/'+id+'.vrma').toString('base64')]))
const eyes='data:image/jpeg;base64,'+fs.readFileSync('hajimi card/eyes-iris.jpg').toString('base64')
const zip=data=>Buffer.from(zlibSync(data,{level:6})).toString('base64')
const payload=zip(Buffer.from(JSON.stringify({migrated,clips,eyes,old:JSON.parse(fs.readFileSync('versions/v0.8/src/generated/hajimi.json','utf8'))})))
build({
 stdin:{loader:'ts',contents:fs.readFileSync(here+'/preview.ts','utf8'),resolveDir:root},
 platform:'browser',target:'es2022',bundle:true,minify:true,write:false,
 plugins:[{name:'load-single-source',setup(b){b.onLoad({filter:/hajimi\.json$/},()=>({contents:'{}',loader:'json'}))}}]
}).then(result=>{
 const script='const PAYLOAD="'+payload+'";'+result.outputFiles[0].text.replace(/<\/script/gi,'<\\/script')
 const html=fs.readFileSync(here+'/preview.html','utf8').replace('/*BUNDLE*/',()=>script)
 fs.writeFileSync(dest,html)
 console.log(dest,fs.statSync(dest).size)
}).catch(e=>{console.error(e);process.exitCode=1})
