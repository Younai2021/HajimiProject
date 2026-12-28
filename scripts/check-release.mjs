import {execFileSync} from 'node:child_process'
import {readFileSync, readdirSync} from 'node:fs'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'

const paths = execFileSync('./scripts/git-local',['ls-files','-z'],{encoding:'utf8'}).split('\0').filter(Boolean)
const local = /^(?:workspace|dist|versions|suggestion|docs\/reviews|generated_images|hajimi card\/(?:expressions|video_reference|tail)|Hajimi-Wave-Covers|TASKS\.md|GEMINI\.md)(?:\/|$)|\.(?:zip|mp4|pptx|blend\d*|vrm|vroid|unitypackage)$/i
const studio = /^video\/(?:promo\/(?:[\w-]+\.(?:mjs|ts)|README\.md|examples\/[\w-]+\.json|plugins\/[\w-]+\.mjs)|capture\/browser\.mjs|render\/(?:angle|encode)\.mjs|lipsync\/(?:index\.ts|pronounce\.ts|readings\.json|dictionary\.py|align\.py))$/
assert.deepEqual(paths.filter(p=>local.test(p)||(p.startsWith('video/')&&!studio.test(p))),[], 'Local production files in Git')
const root='dist/publish/'
assert.deepEqual(readdirSync(root+'offline').sort(),['Hajimi.html','SHA256SUMS'])
const data=readFileSync(root+'offline/Hajimi.html')
assert.ok(readFileSync('dist/Hajimi.html').equals(data))
const sha = bytes => createHash('sha256').update(bytes).digest('hex')
assert.equal(readFileSync(root+'offline/SHA256SUMS','utf8'),sha(data)+'  Hajimi.html\n')
const page=readFileSync(root+'site/index.html','utf8')
const assets=[...page.matchAll(/\.\/((?:viewer|art)-[a-f0-9]{16}\.(?:js|jpg))/g)].map(x=>x[1])
assert.equal(assets.filter(x=>x.endsWith('.js')).length,1)
assert.equal(assets.filter(x=>x.endsWith('.jpg')).length,(readFileSync('index.html','utf8').match(/\.\/hajimi card\/[^"]+\.jpg/g)||[]).length)
assert.deepEqual(readdirSync(root+'site').sort(),[...new Set(['index.html',...assets])].sort())
for(const asset of assets) assert.ok(asset.includes(sha(readFileSync(root+'site/'+asset)).slice(0,16)))
console.log('Validated source boundaries, online assets and offline checksum')
