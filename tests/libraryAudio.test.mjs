import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {build} from 'esbuild'

const {outputFiles}=await build({entryPoints:['src/libraryAudio.ts'],bundle:true,format:'esm',write:false})
const {libraryMouth,libraryAudio}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'))
const catalog=JSON.parse(await readFile('assets/Shapeweld/catalog.json','utf8'))
const bank=JSON.parse(await readFile('哈基米配音/动作库.json','utf8'))

test('All and only the 14 greetings and reactions have fixed, bounded vocal cues',async()=>{
  const actions=catalog.filter(c=>['问候','反应'].includes(c.group))
  assert.equal(actions.length,14)
  assert.deepEqual(bank.lines.map(l=>l.id),actions.map(c=>c.id))
  for(const [i,line] of bank.lines.entries()){
    const {id,offsetMs,voiceMs,levels,clips}=line,clip=clips[0]
    assert.equal(clips.length,1)
    assert.equal(line.title,actions[i].name)
    assert.ok(offsetMs+voiceMs<=clip.durationMs&&clip.durationMs<actions[i].seconds*1000,id)
    assert.equal(levels.length,Math.ceil(voiceMs/10))
    assert.equal(clip.syllables.map(s=>s.char).join(''),line.text.replace(/[^一-鿿]/g,''))
    const wav=await readFile('哈基米配音/'+clip.file)
    assert.equal(wav.readUInt32LE(24),24000)
    assert.equal(wav.length,44+clip.samples*2)
    assert.ok(Math.abs(clip.samples/24-clip.durationMs)<.01)
    assert.ok(wav.subarray(44,44+48*Math.min(offsetMs,710)).every(b=>b===0))
    assert.equal(libraryMouth(id,(offsetMs-1)/1000),undefined)
    assert.equal(libraryMouth(id,(offsetMs+voiceMs+1)/1000),undefined)
    let active=0
    for(let ms=0;ms<voiceMs;ms+=5){
      const p=libraryMouth(id,(ms+offsetMs)/1000)
      assert.ok(Object.values(p).every(v=>v>=0&&v<=1),id)
      if(p.weight>.65)active++
    }
    assert.ok(active>=10,id)
  }
  assert.equal(libraryMouth('local',1),undefined)
  assert.equal(libraryMouth('Male_Idle',1),undefined)
})

test('The four palm contacts are audible but do not move the mouth',async()=>{
  const line=bank.lines.find(l=>l.id==='Clap')
  const wav=await readFile('哈基米配音/'+line.clips[0].file)
  for(const at of [710,2420,3080,3830]){
    const k=44+at*48
    assert.ok(wav.subarray(k-48*25,k).every(b=>b===0))
    let peak=0
    for(let j=k;j<k+48*18;j+=2)peak=Math.max(peak,Math.abs(wav.readInt16LE(j)))
    assert.ok(peak>11000)
    assert.equal(libraryMouth('Clap',(at+10)/1000),undefined)
  }
  assert.ok(libraryMouth('Clap',1.12).weight>.9)
})

function player(){
  const el={paused:true,readyState:4,currentTime:0,ended:false,plays:0,
    play(){this.paused=false;this.plays++;return Promise.resolve()},
    pause(){this.paused=true}}
  let failures=0
  return {el,track:libraryAudio(el,()=>failures++),failures:()=>failures}
}
test('The media clock drives the first pass, supports rate, pause and seek, and releases silently',()=>{
  const {el,track,failures}=player()
  track.sync(0,true,1)
  assert.equal(el.plays,0)
  track.select('Wave')
  track.sync(0,true,1.5)
  assert.equal(el.playbackRate,1.5)
  assert.equal(el.preservesPitch,true)
  el.currentTime=.74
  assert.equal(track.advance(0,.05),.74)
  track.sync(.74,false,1.5)
  assert.ok(el.paused)
  track.sync(1.41,false,.5,true)
  assert.equal(el.currentTime,1.41)
  assert.deepEqual(track.pose(1.41),libraryMouth('Wave',1.41))
  track.sync(1.41,true,.5)
  assert.equal(el.playbackRate,.5)
  assert.equal(el.plays,2)
  track.sync(3.4,true,1,true)
  assert.ok(el.paused)
  assert.equal(track.advance(3.4,.1),3.5)
  track.sync(.66,true,1,true)
  assert.equal(el.currentTime,.66)
  assert.equal(el.plays,3)
  track.stop()
  track.sync(0,true,1)
  assert.equal(track.pose(.74),undefined)
  assert.ok(el.paused)
  track.select('local')
  track.sync(0,true,1)
  assert.equal(el.plays,3)
  assert.equal(failures(),0)
})
test('Interrupted play promises cannot mute the next take, and decoder failure releases the clock',async()=>{
  const {el,track,failures}=player()
  const play=el.play
  el.play=()=>Promise.reject(Error('interrupted'))
  track.select('Wave')
  track.sync(0,true,1)
  track.select('Clap')
  el.play=play
  track.sync(0,true,1)
  await Promise.resolve()
  assert.equal(failures(),0)
  assert.ok(track.pose(1.12))
  el.readyState=0
  for(let i=0;i<11;i++)assert.equal(track.advance(0,.05),0)
  assert.equal(failures(),0)
  el.readyState=4
  // Decoded audio may be ready before the first output device tick.
  for(let i=0;i<10;i++)assert.equal(track.advance(0,.05),0)
  assert.equal(failures(),0)
  el.currentTime=.02
  assert.equal(track.advance(0,.05),.02)
  for(let i=0;i<16;i++)track.advance(.02,.05)
  assert.equal(failures(),1)
  assert.equal(track.advance(0,.05),.05)
  assert.equal(track.pose(1.12),undefined)
  el.play=()=>Promise.reject(Error('blocked'))
  track.select('Nod_Yes')
  track.sync(0,true,1)
  await Promise.resolve()
  assert.equal(failures(),2)
  assert.equal(track.advance(0,.05),.05)
})
