import {readFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'

// Vite serves these files directly. Published pages load them on demand.
export async function trackingAssets(source){
  const match=source.match(/<script type="application\/json" id="tracking-assets">([^<]+)<\/script>/)
  if(!match)throw Error('Missing tracking assets')
  const files=new Map(),online={}
  for(const [key,path] of Object.entries(JSON.parse(match[1]))){
    const bytes=await readFile(key==='worker'?'public/'+path:path)
    const hash=createHash('sha256').update(bytes).digest('hex')
    if(key==='model'&&hash!=='64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff')
      throw Error('Unexpected face landmarker model')
    if(key==='hand'&&hash!=='fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1')
      throw Error('Unexpected hand landmarker model')
    if(key==='pose'&&hash!=='59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a')
      throw Error('Unexpected pose landmarker model')
    const ext=path.split('.').pop().replace('mjs','js')
    const name='tracking-'+hash.slice(0,16)+'.'+ext
    files.set(name,bytes)
    online[key]='./'+name
  }
  return {files,site:source.replace(match[1],()=>JSON.stringify(online))}
}
