import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile, readdir, unlink } from 'node:fs/promises'
import { join } from 'node:path'

const sha = bytes => createHash('sha256').update(bytes).digest('hex')

// Only fresh build inputs enter the public directories. Never copy a working dist/.
export async function publishViewer({source, tracking, style, script, illustrations}) {
  const site='dist/publish/site'
  await mkdir(site,{recursive:true})
  const previous=await readdir(site)
  const current=new Set(tracking.keys())
  for(const [name,bytes] of tracking)await writeFile(join(site,name),bytes)
  // Keep the initial document small and load reference pictures on demand.
  const bundle = 'viewer-'+sha(script).slice(0,16)+'.js'
  current.add(bundle)
  await writeFile(join(site,bundle),script)
  let page = source.replace('<link rel="stylesheet" href="./src/style.css">',()=>'<style>'+style+'</style>')
  for (const path of illustrations) {
    const bytes = await readFile(path)
    const name = 'art-'+sha(bytes).slice(0,16)+'.jpg'
    current.add(name)
    await writeFile(join(site,name),bytes)
    page = page.replaceAll(path,'./'+name)
  }
  const start = `<div id="boot-viewer" role="status" style="position:fixed;inset:0;z-index:9999;display:grid;place-content:center;text-align:center;background:linear-gradient(140deg,#e4edff,#f9edff);color:#353657;font:16px/1.8 system-ui">
    <strong>Hajimi · 哈基米</strong>
    <div id="boot-message">正在载入 3D 模型，首次访问需要下载约 ${Math.ceil(Buffer.byteLength(script)/1048576)} MiB 数据</div>
    <noscript>请启用 JavaScript 和 WebGL 2</noscript>
  </div>
  <script>
    const boot=document.getElementById('boot-viewer')
    function reportFailure(){
      document.getElementById('boot-message').textContent='载入失败，请检查网络和 WebGL 2 支持后刷新'
      boot.dataset.failed='1'
    }
    window.addEventListener('error',reportFailure)
    const viewer=document.createElement('script')
    viewer.src='./${bundle}'
    viewer.onerror=reportFailure
    viewer.onload=()=>{
      window.removeEventListener('error',reportFailure)
      if(!boot.dataset.failed) boot.remove()
    }
    document.body.append(viewer)
  </script>`
  page = page.replace('<script type="module" src="./src/main.ts"></script>',()=>start)
  if (!page.includes(bundle) || /\.\/src\/|\.\/hajimi card\//.test(page) ||
      !illustrations.size || page.includes('./node_modules/')) {
    throw Error('Unexpected viewer template or external dependency')
  }
  await writeFile(join(site,'index.html'),page)
  // Only retire generated, content-addressed assets from the previous build.
  for(const name of previous)if(/^(viewer|tracking|art)-[a-f0-9]{16}\.(js|wasm|task|jpg)$/.test(name)&&!current.has(name))
    await unlink(join(site,name))
  console.log('Staged',bundle,illustrations.size,'illustrations and',tracking.size,'tracking assets')
}
