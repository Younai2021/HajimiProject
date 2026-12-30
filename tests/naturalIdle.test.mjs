import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {build} from 'esbuild'

const code=await build({
  stdin:{contents:"export * from './src/naturalIdle';export * from './src/speech';export * from './src/articulation';export * from './src/interactionAudio';export * from './src/touchRepertoire';export * from './src/companion'",resolveDir:process.cwd()},
  platform:'node',format:'esm',write:false,bundle:true
})
const {regions,pools,replyPicker,touchEffects,naturalIdle,idleVoice,speechPlayer,speechTrack,speechLevels,speechAccent,dialogue,makeTake,response,interactionVoice,voiceExpression}=await import('data:text/javascript;base64,'+Buffer.from(code.outputFiles[0].contents).toString('base64'))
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
    assert.deepEqual(voice.sample().pose,makeTake(dialogue.find(row=>row.clips[1]?.file===clip.file),1).track(250,levels))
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

test('All added performances follow their own syllables, energy, and expression timing',async()=>{
  assert.equal(dialogue.length,124)
  for(const line of dialogue.slice(8)){
    const styles=line.clips.map(c=>c.style)
    assert.deepEqual(styles,Number(line.id)<17||line.id.startsWith('touch')?['活泼','软糯']:[line.title])
    for(const v of line.clips.keys()){
      const {track,clip}=makeTake(line,v)
      assert.equal(clip.syllables.map(c=>c.char).join(''),line.text.replace(/[^一-鿿]/g,''))
      const wav=await readFile('哈基米配音/'+clip.file)
      const levels=speechLevels(wav.buffer.slice(wav.byteOffset,wav.byteOffset+wav.byteLength))
      let opens=false,moves=false
      for(let ms=0;ms<clip.durationMs;ms+=8){
        const p=track(ms,levels)
        assert.ok(Object.values(p).every(x=>Number.isFinite(x)&&x>=0&&x<=1),clip.file)
        const accent=speechAccent(line.id,clip,ms)
        assert.ok(Object.values(accent).every(x=>Number.isFinite(x)&&Math.abs(x)<=1))
        if(Math.abs(accent.tilt)+Math.abs(accent.turn)+Math.abs(accent.nod)>.01)moves=true
        if(p.smile+p.round>.15)opens=true
      }
      assert.ok(opens&&moves,clip.file)
      assert.equal(track(clip.durationMs,levels).weight,0)
    }
  }
})

test('Context, fixed readings and cat sounds use the same touch count as the model',()=>{
  const take=(kind,count=0,tone='自动',mode='安静陪伴')=>response({kind,count,side:1},mode,tone)
  assert.equal(take('摸头',1).id,'purr')
  assert.equal(take('摸头',1).track(100).weight,0)
  assert.equal(take('摸头',2).clip.style,'撒娇')
  assert.equal(take('摸头',3,'仅猫声'),undefined)
  assert.equal(take('碰尾巴',1,'仅猫声'),undefined)
  assert.equal(take('碰尾巴',2).id,'hiss')
  assert.equal(take('打瞌睡',0,'仅猫声').id,'purr')
  assert.equal(take('打瞌睡',0,'自动','完全静止'),undefined)
  for(const [kind,style] of Object.entries({挥手问候:'吃醋嘴软',歪头思考:'心虚装忙',碰尾巴:'护尾炸毛',打哈欠:'困倦',张望:'惊喜'})){
    assert.equal(take(kind,1).clip.style,style)
    for(const fixed of ['活泼','软糯'])assert.equal(take(kind,1,fixed).clip.style,fixed)
  }
})

test('Spoken reactions follow phrase boundaries and do not add weight to a full facial blend',()=>{
  const frame=()=>({amount:1,gazeX:0,spike:0,glint:0,
    w:{开心:.64,期待:.36,惊吓:0,害羞:0,生气:0,困倦:0,得意:0,好奇:0,委屈:0,无聊:0}})
  for(const line of dialogue.slice(16,22)){
    const clip=line.clips[0]
    for(let ms=0;ms<clip.durationMs;ms+=10){
      const e=frame()
      voiceExpression(e,clip,ms)
      assert.ok(Math.abs(Object.values(e.w).reduce((a,b)=>a+b,0)-1)<1e-6)
      assert.ok(Object.values(e.w).every(x=>x>=0&&x<=1))
    }
    const end=frame()
    voiceExpression(end,clip,clip.durationMs)
    assert.deepEqual(end,frame())
  }
  const {clip}=response({kind:'挥手问候',side:1,count:0},'好奇探索','自动')
  const before=frame(),after=frame()
  voiceExpression(before,clip,clip.syllables[3].startMs)
  voiceExpression(after,clip,clip.syllables[9].startMs)
  assert.ok(before.w.生气>.8&&before.gazeX<-.5)
  assert.ok(after.w.生气===0&&after.w.开心>.8)
})

test('User reactions interrupt each other, stay out of manual playback and throttle idle chatter',async t=>{
  const audio=webAudio(t)
  let active=true
  const player=interactionVoice(()=>active,assert.fail)
  const play=(tone='自动',automatic=false,time=1)=>player.react({kind:'挥手问候',side:-1,count:0},'困倦',tone,automatic,time)
  await play()
  assert.equal(audio.files.length,0)
  player.volume(.25)
  assert.ok(player.enable())
  assert.equal(audio.ctx.output.gain.value,.25)
  const pending=play()
  player.stop()
  await pending
  assert.equal(audio.nodes.length,0)
  await play('活泼')
  audio.ctx.currentTime=.37
  assert.ok(player.sample().pose.weight>0)
  await play('软糯')
  assert.ok(!audio.nodes[0].playing)
  assert.notEqual(audio.nodes[0].buffer,audio.nodes[1].buffer)
  player.stop()
  await play('自动',true,24)
  assert.equal(player.busy,false)
  await play('自动',true,25)
  assert.equal(player.busy,true)
  player.stop()
  active=false
  await play()
  assert.equal(audio.nodes.length,3)
  player.disable()
  assert.equal(player.enabled,false)
  assert.equal(audio.ctx.state,'closed')
})

test('First interaction waits for resume and does not mute or replay a cancelled greeting',async t=>{
  const audio=webAudio(t)
  let wake
  class Waking extends AudioContext {
    constructor(){super();this.state='suspended'}
    resume(){return new Promise(done=>{wake=()=>{this.state='running';done()}})}
  }
  globalThis.AudioContext=Waking
  const player=interactionVoice(()=>true,assert.fail,true)
  const greet=()=>player.react({kind:'挥手问候',side:-1,count:0},'活泼好动','活泼',false,0)
  assert.ok(player.enabled)
  const first=greet()
  await new Promise(resolve=>setTimeout(resolve,40))
  assert.equal(audio.nodes.length,0)
  player.stop()
  wake()
  await first
  assert.equal(audio.nodes.length,0)
  await greet()
  assert.equal(audio.nodes.length,1)
  assert.ok(player.busy)
  player.disable()
})

test('A failed Web Audio resume uses a media element and keeps the next reaction enabled',async t=>{
  webAudio(t)
  let clip,failures=0
  globalThis.AudioContext=class extends AudioContext {
    constructor(){super();this.state='suspended'}
    resume(){return Promise.reject(Error('interrupted'))}
  }
  globalThis.Audio=class {
    constructor(){clip=this;this.currentTime=.1}
    async play(){this.playing=true}
    pause(){this.playing=false}
  }
  t.after(()=>{delete globalThis.Audio})
  const player=interactionVoice(()=>true,()=>failures++,true)
  const touch=()=>player.react({kind:'摸头',side:1,count:1},'活泼好动','自动',false,1)
  await touch()
  assert.ok(clip.playing)
  assert.equal(player.sample().ms,100)
  player.stop()
  assert.equal(clip.playing,false)
  assert.equal(failures,0)
  delete globalThis.Audio
  await touch()
  assert.equal(failures,1)
  assert.ok(player.enabled)
  assert.ok(!player.busy)
  player.disable()
})

test('An automatic reply and a standalone idle line share the 30–60 second clock',()=>{
  const voice=voiceStub(),idle=naturalIdle(voice,()=>.1)
  idle.configure(true,30)
  idle.tick(.04,true,true,29)
  assert.equal(idle.claimVoice(),false)
  idle.tick(.04,true,true,1)
  assert.equal(idle.claimVoice(),true)
  idle.tick(.04,true,true,29)
  assert.equal(voice.starts,0)
  idle.tick(.04,true,true,4)
  assert.equal(voice.starts,1)
  idle.configure(true,0)
  assert.equal(idle.claimVoice(),false)
})

test('All 14 touch pools use authored timings, region sounds and the selected voice',async()=>{
  const script=(await readFile('docs/交互模式升级清单.md','utf8')).split('## 四、')[1].split('## 五、')[0]
  const texts=Array.from(script.matchAll(/^\d+\. (.+)$/gm),m=>m[1])
  assert.deepEqual(dialogue.slice(44).map(line=>line.text),texts)
  const choose=replyPicker(seeded())
  const soundIds=new Set(touchEffects.map(t=>t.id))
  assert.equal(soundIds.size,22)
  soundIds.add('purr');soundIds.add('hiss')
  for(const region of regions){
    const pool=pools[region]
    for(const effect of [...pool.sounds,...pool.cats])assert.ok(soundIds.has(effect),effect)
    for(const [kind,emotion,...lines] of [...pool.actions,pool.local,pool.rare]){
      const cue={kind,region,side:1,count:1,emotion,lines,effect:pool.sounds[0],cat:pool.cats[0]}
      for(const style of ['活泼','软糯']){
        const t=replyPicker(seeded())({...cue,feedback:'说话'},'好奇探索',style)
        assert.equal(t.clip.style,style)
        assert.ok(lines.includes(Number(t.id.slice(5))))
      }
      assert.equal(choose({...cue,feedback:'说话'},'活泼好动','仅猫声').clip.style,'猫声')
      assert.ok(pool.sounds.includes(choose({...cue,feedback:'短音'},'困倦','软糯').id))
      assert.equal(choose({...cue,feedback:'轻触'},'安静陪伴','自动'),undefined)
      assert.equal(choose({...cue,feedback:'说话'},'完全静止','自动'),undefined)
    }
  }
  const history=[]
  for(let i=0;i<28;i++){
    const choice=choose({kind:'摸头',region:'摸头',feedback:'说话',lines:[1,2,3,4,5,6,7,8]},'安静陪伴','自动')
    assert.ok(!history.slice(-5).includes(choice.id))
    history.push(choice.id)
  }
})

test('Impact sounds use a separate gain and cancel when the pose is interrupted',async t=>{
  const audio=webAudio(t)
  const player=interactionVoice(()=>true,assert.fail,true)
  player.volume(.64,.21)
  const cue={kind:'打喷嚏',region:'点鼻尖',count:3,side:1,effect:'sneeze',feedback:'短音'}
  await player.react(cue,'活泼好动','自动',false,0)
  player.advance(.5)
  assert.equal(audio.nodes.length,0)
  player.stop();player.advance(1)
  assert.equal(audio.nodes.length,0)
  await player.react(cue,'活泼好动','自动',false,0)
  await player.advance(.78)
  assert.equal(player.sample()?.id,'sneeze')
  assert.equal(audio.ctx.output.gain.value,.21)
  await player.react({...cue,feedback:'说话',lines:[36]},'活泼好动','自动',false,0)
  assert.equal(player.sample().id,'touch36')
  assert.equal(audio.ctx.output.gain.value,.64)
  player.disable()
})
