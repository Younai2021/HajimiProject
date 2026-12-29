import {readFile,rename,writeFile,rm} from 'node:fs/promises'

// Package the exact same application and tracking resources as the web build.
// This file lives outside dist/publish and is never part of a Pages upload.
export async function standaloneHTML({source,tracking,script,style,illustrations}){
  let html=source.replace('<link rel="stylesheet" href="./src/style.css">',()=>'<style>'+style+'</style>')
  for(const path of illustrations){
    const data=await readFile(path,'base64')
    html=html.replaceAll(path,'data:image/jpeg;base64,'+data)
  }
  for(const [name,bytes] of tracking){
    const type=name.endsWith('.js')?'text/javascript':name.endsWith('.wasm')?'application/wasm':'application/octet-stream'
    html=html.replace('"./'+name+'"','"data:'+type+';base64,'+bytes.toString('base64')+'"')
  }
  const entry='<script type="module" src="./src/main.ts"></script>'
  if(!html.includes(entry)||/\.\/(?:tracking-|hajimi card\/|node_modules\/)|<link[^>]+stylesheet/.test(html))
    throw Error('Unresolved standalone resources')
  return html.replace(entry,()=>'<script>'+script.replaceAll(/<\/script/gi,'<\\/script')+'</script>')
}

export async function localViewer(viewer){
  const start=performance.now()
  const html=await standaloneHTML(viewer)
  const file='dist/Hajimi.html',temp=file+'.'+process.pid+'.tmp'
  try{
    await writeFile(temp,html)
    await rename(temp,file)
  }finally{await rm(temp,{force:true})}
  console.log('Local viewer',file,(Buffer.byteLength(html)/1048576).toFixed(2),'MiB, packaging',
    ((performance.now()-start)/1000).toFixed(2),'s')
}
