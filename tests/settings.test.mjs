import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {build} from 'esbuild'

const {outputFiles}=await build({entryPoints:['src/settings.ts'],bundle:true,format:'esm',write:false})
const {compareRelease,checkRelease}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'))
const {version}=JSON.parse(await readFile('package.json','utf8'))

test('Interaction is a primary view and body inspection lives in settings',async()=>{
  const html=await readFile('index.html','utf8')
  const nav=html.match(/<nav [\s\S]*?<\/nav>/)[0]
  assert.match(nav,/id="interaction-mode".*交互模式/)
  assert.doesNotMatch(nav,/素体|body-mode|id="refs"/)
  const settings=html.match(/<section id="settings-panel"[^]*?<\/section>/)[0]
  for(const id of ['refs','character-card','render-panel','breathing','spring-gain','companion-cue','pref-interval','interaction-tone','pref-volume','pref-replies'])
    assert.ok(settings.includes('id="'+id+'"'),id)
  assert.doesNotMatch(html,/id="(rendering|natural-idle|idle-voice|idle-actions|companion-mode|motion-settings|interaction-audio|interaction-sound|interaction-volume)"/)
  const actions=html.slice(html.indexOf('<div id="motions"'),html.indexOf('<div id="outfit-panel"'))
  assert.match(actions,/data-action="idle"[^>]*>站立<\/button>/)
  assert.match(actions,/id="pause"[^>]*><\/button>\s*<div class="hand-actions"/)
  assert.match(html,/<section id="settings-panel"[^]*?id="body-mode"[^>]*aria-keyshortcuts="T"/)
  assert.doesNotMatch(actions,/interaction-tone|互动声音/)
  assert.match(settings,/id="character-card"[^>]*aria-controls="profile"/)
  assert.match(html,/<dialog id="profile"[^]*?<article[^]*?<\/dialog>/)
  const ids=[...html.matchAll(/\sid="([^"]+)"/g)].map(m=>m[1])
  assert.equal(ids.length,new Set(ids).size)
})

test('Compare release numbers numerically, ignoring the optional v',()=>{
  assert.equal(compareRelease('v'+version),0)
  assert.equal(compareRelease('0.20.10','0.20.9'),1)
  assert.equal(compareRelease('v0.9.12','0.20.1'),-1)
  assert.equal(compareRelease('1.0.0','0.99.99'),1)
  for(const tag of ['v3','v1.0.1-beta',null,'v1.2.x'])assert.throws(()=>compareRelease(tag))
})

test('Manual update treats malformed, blocked and offline responses as failures',async t=>{
  const mock=t.mock.method(globalThis,'fetch',async (url,opts)=>{
    assert.equal(url,'https://api.github.com/repos/Younai2021/HajimiProject/releases/latest')
    assert.equal(opts.credentials,'omit')
    return Response.json({tag_name:'v'+version})
  })
  assert.equal(await checkRelease(),'已是最新版本')
  mock.mock.mockImplementation(async()=>Response.json({tag_name:'v999.0.1'}))
  assert.equal(await checkRelease(),'发现新版本 v999.0.1')
  mock.mock.mockImplementation(async()=>new Response(null,{status:429}))
  assert.match(await checkRelease(),/受限/)
  mock.mock.mockImplementation(async()=>Response.json({}))
  assert.match(await checkRelease(),/无法/)
  mock.mock.mockImplementation(async()=>{throw Error('offline')})
  assert.match(await checkRelease(),/无法/)
})
