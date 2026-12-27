import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {build} from 'esbuild'

const code=await build({
  stdin:{contents:"export * from './src/naturalIdle';export * from './src/speech';export * from './src/articulation'",resolveDir:process.cwd()},
  platform:'node',format:'esm',write:false,bundle:true
})
const {naturalIdle,idleVoice,speechPlayer,speechTrack,speechLevels}=await import('data:text/javascript;base64,'+Buffer.from(code.outputFiles[0].contents).toString('base64'))
const rest={shift:0,tilt:0,arm:0,wrist:0}
function seeded(){
  let n=727
  return ()=>((n=(Math.imul(1664525,n)+1013904223)>>>0)/4294967296)
}
const voiceStub=()=>({busy:false,starts:0,start(){this.busy=true;this.starts++},stop(){this.busy=false}})

test('Idle gestures vary in side, spacing and kind without repeating adjacent actions',()=>{
  const voice=voiceStub(),idle=naturalIdle(voice,seeded())
  for(let i=0;i<5000;i++)assert.deepEqual(idle.tick(.04,true),rest)
  idle.configure(true,0)
  const types=new Set(),gaps=[]
  let last='',moving=false,ended=0
  for(let i=1;i<30000;i++){
    const pose=idle.tick(.04,true)
    assert.ok(Object.values(pose).every(v=>Math.abs(v)<=1))
    const kind=pose.shift?'shift':pose.tilt?'tilt':pose.arm||pose.wrist?'arm':''
    if(!kind){
      if(moving)ended=i
      moving=false
      continue
    }
    if(!moving){
      assert.notEqual(kind,last)
      const wait=.04*(i-ended)
      assert.ok(wait>=4&&wait<10.05)
      gaps.push(wait)
      types.add(kind+Math.sign(pose[kind]))
      last=kind
      moving=true
    }
    assert.equal(kind,last)
  }
  assert.equal(types.size,6)
  assert.ok(gaps.length>100&&new Set(gaps).size>40)
  assert.equal(voice.starts,0)
})

test('Pause holds the pose, manual control releases it and resuming waits for a fresh gap',()=>{
  const idle=naturalIdle(voiceStub(),()=>0)
  idle.configure(true,0)
  let pose
  for(let i=0;i<125;i++)pose=idle.tick(.04,true)
  assert.ok(pose.shift<-.6)
  assert.equal(idle.tick(0,true,false,3600),pose)
  idle.interrupt()
  for(let i=0;i<5;i++){
    const next=idle.tick(.04,false)
    assert.ok(Math.abs(next.shift)<=Math.abs(pose.shift))
    pose=next
  }
  assert.deepEqual(pose,rest)
  for(let i=0;i<1200;i++)assert.deepEqual(idle.tick(.04,false),rest)
  for(let i=0;i<99;i++)assert.deepEqual(idle.tick(.04,true),rest)
  assert.notDeepEqual(idle.tick(.04,true),rest)
  idle.reset()
  assert.deepEqual(idle.tick(.04,true),rest)
  assert.equal(idle.enabled,false)
})

test('Speech waits in foreground idle time, never overlaps a gesture and respects each interval',()=>{
  for(const interval of [30,60,120]){
    const voice=voiceStub(),idle=naturalIdle(voice,seeded())
    idle.configure(true,interval)
    let elapsed=0
    for(let i=0;i<30000;i++){
      const pose=idle.tick(.04,true)
      elapsed+=.04
      if(!voice.busy)continue
      assert.deepEqual(pose,rest)
      assert.ok(elapsed>=interval&&elapsed<=2*interval+.05,'gap '+elapsed)
      elapsed=0
      for(let j=0;j<70;j++)assert.deepEqual(idle.tick(.04,true),rest)
      voice.stop()
    }
    assert.ok(voice.starts>=5)
  }
  const voice=voiceStub(),idle=naturalIdle(voice,()=>0)
  idle.configure(true,60)
  idle.tick(.04,true,true,59)
  idle.tick(0,true,true,600)
  assert.equal(voice.starts,0)
  idle.tick(.04,true,true,1)
  assert.equal(voice.starts,1)
  idle.tick(.04,false)
  assert.equal(voice.busy,false)
  idle.tick(.04,false,true,600)
  idle.tick(.04,true,true,59)
  assert.equal(voice.starts,1)
  idle.configure(true,30)
  assert.deepEqual(idle.tick(.04,true,true,30),rest)
  assert.equal(voice.starts,2)
  idle.configure(true,0)
  assert.equal(voice.busy,false)
  idle.tick(.04,true,true,600)
  assert.equal(voice.starts,2)
})

function webAudio(t){
  const nodes=[],files=[]
  let context
  class AudioContext {
    constructor(){context=this;this.state='running';this.currentTime=0}
    createGain(){return this.output={gain:{},connect(){}}}
    resume(){return Promise.resolve()}
    close(){this.state='closed'}
    decodeAudioData(bytes){return Promise.resolve(bytes)}
    createBufferSource(){
      const node={connect(){},disconnect(){},start(){this.playing=true},stop(){this.playing=false}}
      nodes.push(node)
      return node
    }
  }
  const original=globalThis.fetch
  globalThis.AudioContext=AudioContext
  globalThis.fetch=async url=>{
    files.push(url)
    const data=await readFile(url)
    return {arrayBuffer:async()=>data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength)}
  }
  t.after(()=>{delete globalThis.AudioContext;globalThis.fetch=original})
  return {nodes,files,get ctx(){return context}}
}

test('Soft idle takes follow the audio clock and do not repeat or start after cancellation',async t=>{
  const audio=webAudio(t)
  let allowed=true,failed=false
  const voice=idleVoice(()=>allowed,()=>{failed=true},seeded())
  assert.ok(voice.enable())
  assert.equal(audio.ctx.output.gain.value,.35)
  const pending=voice.start()
  assert.equal(voice.busy,true)
  voice.stop()
  await pending
  assert.equal(audio.nodes.length,0)
  const bank=JSON.parse(await readFile('哈基米配音/manifest.json','utf8'))
  let last
  for(let i=0;i<20;i++){
    await voice.start()
    const node=audio.nodes.at(-1)
    assert.equal(node.playing,true)
    assert.notEqual(node.buffer,last)
    last=node.buffer
    const levels=speechLevels(node.buffer)
    const clip=bank.lines.flatMap(row=>row.clips).find(c=>c.samples*2+44===node.buffer.byteLength)
    assert.equal(clip.style,'软糯')
    audio.ctx.currentTime+=.25
    assert.deepEqual(voice.sample().pose,speechTrack(clip)(250,levels))
    await voice.start()
    assert.equal(audio.nodes.length,i+1)
    node.onended()
    assert.equal(voice.sample(),undefined)
  }
  assert.equal(new Set(audio.files).size,4)
  allowed=false
  await voice.start()
  assert.equal(audio.nodes.length,20)
  assert.equal(failed,false)
  voice.disable()
})

test('Manual panel, pause and hidden page preempt idle audio without changing manual settings',async t=>{
  const audio=webAudio(t)
  const elements=new Map()
  const el=id=>{
    if(!elements.has(id))elements.set(id,{hidden:true,paused:true,currentTime:0,style:{setProperty(){}},
      pause(){this.paused=true},play(){this.paused=false;return Promise.resolve()},
      add(){},append(){},replaceChildren(){},setAttribute(){},querySelectorAll(){return []}})
    return elements.get(id)
  }
  globalThis.document={getElementById:el,createElement:()=>({}),hidden:false}
  globalThis.Option=class{}
  t.after(()=>{delete globalThis.document;delete globalThis.Option})
  el('voice-rate').value='1.25'
  el('voice-mode').value='loop'
  const speech=speechPlayer(assert.fail,assert.fail)
  speech.idle.enable()
  await speech.idle.start()
  speech.pause()
  assert.equal(audio.nodes.at(-1).playing,false)
  assert.equal(speech.sample(),undefined)
  await speech.idle.start()
  speech.show(true)
  assert.equal(audio.nodes.at(-1).playing,false)
  speech.toggle()
  await speech.idle.start()
  assert.equal(audio.nodes.length,2)
  assert.equal(el('voice-audio').playbackRate,1.25)
  assert.equal(el('voice-mode').value,'loop')
  assert.match(el('voice-audio').src,/活泼\/01-/)
  speech.show(false)
  const pending=speech.idle.start()
  speech.show(true)
  await pending
  assert.equal(speech.idle.busy,false)
  speech.show(false)
  document.hidden=true
  await speech.idle.start()
  assert.equal(speech.idle.busy,false)
  speech.idle.disable()
})
