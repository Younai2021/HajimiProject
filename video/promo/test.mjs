import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createCanvas } from '@napi-rs/canvas'
import { prepare, spans } from './prepare.mjs'
import { captions, layout, srt, typeset } from './captions.mjs'
import { opacity } from './avatar.mjs'
import { synthesize } from './plugins/hachimic.mjs'

function scratch(t){
  const dir=mkdtempSync(join(tmpdir(),'promo-tests-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  return dir
}
const demo='video/promo/examples/demo.json'
function config(dir,obj){
  const path=join(dir,'input.json')
  writeFileSync(path,JSON.stringify(obj))
  return path
}
const bank=JSON.parse(readFileSync('哈基米配音/manifest.json')).lines[0]
const take=bank.clips[0]
const wav=readFileSync(resolve('哈基米配音',take.file))

test('bank, exact sample positions, closed pauses and plugin-free timeline replay',async t=>{
  const out=scratch(t),p=await prepare(demo,out,{})
  assert.equal(p.frames,397)
  assert.equal(p.clips[1].startMs,2500)
  assert.equal(p.sample('1',500).round,0)
  assert.equal(p.sample('1',1840),undefined)
  const audio=readFileSync(join(out,'voice.wav'))
  assert.equal(audio.length,44+397*800)
  assert.deepEqual(audio.subarray(44+300*48,44+2260*48),wav.subarray(44))
  const frozen=join(out,'timeline.json')
  const copy=await prepare(frozen,join(out,'replay'),{})
  assert.deepEqual(copy.clips,p.clips)
  assert.deepEqual(readFileSync(join(out,'replay','voice.wav')),audio)
  await assert.rejects(prepare(frozen,out),/重名/)
})

test('replaceable provider caches audio until the synthesis request changes',async t=>{
  const out=scratch(t)
  let calls=0
  const plugins={local:async()=>({synthesize({text}){
    calls++
    assert.equal(text,bank.text)
    return {wav,syllables:take.syllables}
  }})}
  const project={voice:{plugin:'local'},lines:[{text:bank.text}]}
  await prepare(config(out,project),out,plugins)
  project.lines[0].style='angry'
  await prepare(config(out,project),out,{})
  assert.equal(calls,1)
  project.voice.seed=23
  await prepare(config(out,project),out,plugins)
  assert.equal(calls,2)
})

test('HachiMic CLI contract, stdin text, no playback, reject external binding',t=>{
  const dir=scratch(t),bin=join(dir,'test voice')
  const before=process.env.HACHIMIC_CLI
  t.after(()=>{if(before)process.env.HACHIMIC_CLI=before;else delete process.env.HACHIMIC_CLI})
  process.env.HACHIMIC_CLI=bin
  writeFileSync(join(dir,'take.wav'),wav)
  const script=source=>'#!/usr/bin/env node\n'+
    "const fs=require('fs'),a=process.argv.slice(2),assert=require('assert');\n"+
    "assert.equal(a.at(-1),'--json');if(a[0]==='start') console.log(JSON.stringify({tts:true,voices:[{id:'kimi'}],preset_source:'"+source+"'}));\n"+
    "else {assert.equal(a[0],'say');assert.equal(a[a.indexOf('--text-file')+1],'-');"+
    "assert.equal(fs.readFileSync(0,'utf8'),'你好 $(test)');assert.equal(a[a.indexOf('--voice')+1],'kimi');"+
    "fs.copyFileSync(__dirname+'/take.wav',a[a.indexOf('--out')+1]);console.log('{}')}"
  writeFileSync(bin,script('bundled'));chmodSync(bin,0o700)
  assert.deepEqual(synthesize({text:'你好 $(test)'}).wav,wav)
  writeFileSync(bin,script('external'))
  assert.throws(()=>synthesize({text:'你好'}),/绑定/)
})

test('portrait windows are half-open and fades stay inside each window',()=>{
  const w=spans({windowsMs:[[0,1000],[2000,3000]]},180)
  assert.deepEqual(w,[[0,60],[120,180]])
  assert.deepEqual([0,15,59,60,119,120,135,179].map(f=>opacity(f,w,15)),[0,1,0,0,0,0,1,0])
  assert.deepEqual(spans(false,60),[])
  assert.throws(()=>spans({windowsMs:[[0,300],[250,450]]},60))
})

test('Vibe Coding highlighter groups 5 measured mouth intervals into 2 words',()=>{
  const syllables=[...'发爱不扣定'].map((char,i)=>({char,startMs:100*i,endMs:100*i+100}))
  const c={id:'en',startMs:1000,syllables,caption:[{text:'Vibe ',count:3},{text:'Coding',count:2}]}
  const cues=captions({clips:[c],frames:180})
  assert.deepEqual(cues[0].tokens.map(x=>x.beat),[[60,78],[78,90]])
  assert.match(srt(cues),/00:00:01,000 --> 00:00:01,617\nVibe Coding/)
  c.caption[1].count=3
  assert.throws(()=>captions({clips:[c],frames:180}))
})

test('styles clear both sides of the portrait in landscape and vertical video',async t=>{
  const p=await prepare(demo,scratch(t))
  const ctx=createCanvas(32,32).getContext('2d')
  for(const side of [-1,1])for(const width of [1920,608]){
    p.side=side
    p.config.width=width
    const box=layout(p)
    for(const cue of captions(p)){
      const {glyphs}=typeset(ctx,cue,p,box)
      for(const g of glyphs){
        const right=g.x+g.w*g.scale
        assert.ok(g.x>=0 && right<=width)
        assert.ok(side===1?g.x>box.x+box.size:right<box.x)
      }
    }
  }
})

test('reject overlapping, truncated, incomplete and unaligned dialogue',async t=>{
  const out=scratch(t)
  for(const project of [
    {lines:[{bank:'01'},{bank:'02',startMs:333}]},
    {lines:[{bank:'01'}],durationMs:1100},
    {lines:[{bank:'01',syllables:take.syllables.slice(0,3)}]},
    {lines:[{text:'你好'}]},
    {lines:[{text:'Hello',file:'missing.wav'}]}
  ])await assert.rejects(prepare(config(out,project),out,{}))
})

import { compile,studio } from './studio.mjs'
import { direct,infer,acting } from './acting.mjs'
import { init } from './init.mjs'
import { statSync } from 'node:fs'

test('all three series templates, automatic highlight avoidance and ID validation',t=>{
  const out=scratch(t),names=new Set()
  for(const kind of ['feature','update','explain']){
    const file=join(out,kind+'.json')
    init(kind,file)
    const p=JSON.parse(readFileSync(file))
    for(const shot of compile(p))names.add(shot.scene.template)
    assert.throws(()=>init(kind,file),/EEXIST/)
    assert.throws(()=>compile({...p,scenes:[p.scenes[0],p.scenes[0]]}),/重复/)
  }
  const [shot]=compile({format:'9:16',scenes:[{template:'小窗讲解',dialogue:'好呀！',highlight:[.7,.5,.2,.2]}]})
  names.add(shot.scene.template)
  assert.equal(names.size,10)
  assert.deepEqual([shot.config.width,shot.config.height,shot.config.pip.side],[1080,1920,'left'])
})

test('all eight emotion presets produce finite, deterministic gestures',()=>{
  for(const emotion of ['正常讲解','兴奋','炸毛','害羞','委屈','得意','疑惑','认真']){
    const line=direct({emotion,levels:[.65]})
    const a=acting(line,5,-1)
    assert.ok(Object.values(a).every(Number.isFinite))
    assert.deepEqual(a,acting(line,5,-1))
    assert.notDeepEqual(a,acting({...line,variant:1},5,-1))
  }
  assert.equal(infer('咦？'),'疑惑')
  assert.equal(infer('不不不，我没偷吃！'),'炸毛')
})

test('per-take ASR cache survives style edits and can be invalidated',async t=>{
  const out=scratch(t),file=join(out,'voice-source.wav')
  writeFileSync(file,wav)
  const p={aligner:'local',lines:[{text:bank.text,file}]}
  let runs=0
  const plugins={local:async()=>({align(takes){
    runs++
    return Object.fromEntries(takes.map(({id})=>[id,{syllables:take.syllables}]))
  }})}
  await prepare(config(out,p),out,plugins)
  p.lines[0].style='soft'
  await prepare(config(out,p),out,{})
  assert.equal(runs,1)
  p.alignmentRevision=2
  await prepare(config(out,p),out,plugins)
  assert.equal(runs,2)
})

test('scene edits preserve adjacent frames, silent cuts, PCM duration and frozen projects',async t=>{
  const out=scratch(t)
  const project={width:576,height:324,scenes:[
    {id:'a',template:'片头',durationMs:250,title:'开场'},
    {id:'b',template:'功能演示',source:resolve('docs/demo/ears.gif'),durationMs:400},
    {id:'c',template:'慢动作回放',source:'@b',durationMs:300}
  ]}
  const path=config(out,project)
  await studio(path,out,'render',project)
  const stat=id=>statSync(join(out,'scenes',id,'preview.mp4')).mtimeMs
  const a=stat('a'),b=stat('b')
  project.scenes[0].title='测试'
  await studio(path,out,'render',project)
  assert.ok(stat('a')>a)
  assert.equal(stat('b'),b)
  const saved=join(out,'project.json')
  const frozen=await studio(saved,join(out,'copy'),'prepare',JSON.parse(readFileSync(saved)))
  assert.equal(frozen.frames,57)
})

test('每期封面包含三种独立画幅，ZIP 与磁盘一致',async t=>{
  const {exportCovers}=await import('./covers.mjs')
  const {loadImage}=await import('@napi-rs/canvas')
  const {unzipSync}=await import('fflate')
  const out=scratch(t)
  exportCovers(out,(ctx,w,h)=>ctx.fillRect(0,0,w,h))
  const zip=unzipSync(readFileSync(join(out,'covers.zip')))
  assert.equal(Object.keys(zip).length,3)
  for(const [ratio,w,h] of [['16x9',3840,2160],['4x3',2880,2160],['3x4',2160,2880]]){
    const name='cover-'+ratio+'.jpg',bytes=readFileSync(join(out,'covers',name))
    assert.ok(bytes.equals(zip[name]))
    const image=await loadImage(bytes)
    assert.deepEqual([image.width,image.height],[w,h])
  }
})
