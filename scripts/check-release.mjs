import {execFileSync} from 'node:child_process'
import {readFileSync, readdirSync} from 'node:fs'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'

const paths = execFileSync('./scripts/git-local',['ls-files','-z'],{encoding:'utf8'}).split('\0').filter(Boolean)
const local = /^(?:workspace|dist|versions|suggestion|docs\/reviews|generated_images|hajimi card\/(?:expressions|video_reference|tail)|Hajimi-Wave-Covers|TASKS\.md|GEMINI\.md)(?:\/|$)|\.(?:zip|mp4|pptx|blend\d*|vrm|vroid|unitypackage)$/i
const studio = /^video\/(?:promo\/(?:[\w-]+\.(?:mjs|ts)|README\.md|examples\/[\w-]+\.json|plugins\/[\w-]+\.mjs)|capture\/browser\.mjs|render\/(?:angle|encode)\.mjs|lipsync\/(?:index\.ts|pronounce\.ts|readings\.json|dictionary\.py|align\.py))$/
assert.deepEqual(paths.filter(p=>local.test(p)||(p.startsWith('video/')&&!studio.test(p))),[], 'Local production files in Git')
const root='dist/publish/'
const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const page=readFileSync(root+'site/index.html','utf8')
assert.doesNotMatch(page,/releases\/[^\s"]*download\/Hajimi\.html/i)
const assets=[...page.matchAll(/\.\/((?:viewer|art)-[a-f0-9]{16}\.(?:js|jpg))/g)].map(x=>x[1])
assert.equal(assets.filter(x=>x.endsWith('.js')).length,1)
assert.equal(assets.filter(x=>x.endsWith('.jpg')).length,(readFileSync('index.html','utf8').match(/\.\/hajimi card\/[^"]+\.jpg/g)||[]).length)
const tracker=JSON.parse(page.match(/id="tracking-assets">([^<]+)</)[1])
assert.deepEqual(Object.keys(tracker).sort(),['hand','loader','model','pose','sdk','wasm','worker'])
for(const path of Object.values(tracker)){
  assert.match(path,/^\.\/tracking-[a-f0-9]{16}\.(js|wasm|task)$/)
  assets.push(path.slice(2))
}
assert.deepEqual(readdirSync(root+'site').sort(),[...new Set(['index.html',...assets])].sort())
for(const asset of assets) assert.ok(asset.includes(sha(readFileSync(root+'site/'+asset)).slice(0,16)))
console.log('Validated source boundaries, online assets and tracking resources')

const introFiles = ['face.webp','hello.webp','index.html','logo.svg','menu.webp','pet.webp','site.css','site.js','viewer.webp']
assert.deepEqual(readdirSync('website').sort(),introFiles,'Unexpected GitHub Pages files')
const introSize = introFiles.reduce((size,name)=>size+readFileSync('website/'+name).length,0)
assert.ok(introSize < 1024*1024,'Project website exceeds 1 MiB')
const intro = readFileSync('website/index.html','utf8')
const tag = 'v'+JSON.parse(readFileSync('package.json','utf8')).version
assert.ok(intro.includes('releases/tag/'+tag+'"') && intro.includes('>'+tag+' '))
assert.ok(intro.includes('releases/latest/download/Hajimi-macOS-arm64.dmg'))
assert.doesNotMatch(intro,/<(?:canvas|video|audio|iframe)\b|boot-viewer|tracking-assets/i)
for(const [,asset] of intro.matchAll(/(?:src|href)="([^"#]+)"/g)){
  if(!asset.startsWith('https://github.com/')) assert.ok(introFiles.includes(asset),asset)
}
console.log('Validated static project website, '+introSize+' bytes')
