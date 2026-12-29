import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'

const {outputFiles}=await build({
  stdin:{contents:['companion','emotion','naturalIdle','controls'].map(name=>"export * from './src/"+name+"'").join(';'),resolveDir:process.cwd()},
  bundle:true,format:'esm',write:false
})
const {companion,previews,modes,accompany,emotionRig,naturalIdle,gestures}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'))
const advance=(c,n,auto=false,available=true)=>{
  let pose
  for(let i=0;i<n;i++)pose=c.tick(.05,auto,available)
  return pose
}

test('Companion styles space out distinct activities, sleep and greet only once on return',()=>{
  const nap=[150,240,180,40]
  for(const [i,mode] of modes.entries()){
    const c=companion(()=>.63)
    c.select(mode)
    let prev,last,first=0,start=0
    for(let frame=1;frame<5200;frame++){
      const b=c.tick(.05,true,true)
      if(b.gain&&!prev){
        first||=frame*.05
        assert.notEqual(last,b.kind)
        last=b.kind
        if(c.sleeping){start=frame*.05;break}
      }
      prev=b.gain
    }
    if(mode==='完全静止'){
      assert.equal(first,0)
      c.touch('摸头',1)
      assert.equal(advance(c,12,true).gain,0)
      continue
    }
    assert.ok(Math.abs(first-[15.23,5.078,7.62,8.89][i])<.1)
    assert.ok(start>=nap[i]&&start<nap[i]+6,mode+' slept at '+start)
    const asleep=advance(c,39,true)
    assert.equal(asleep.gain,1)
    assert.deepEqual(c.tick(0,true,true),asleep)
    assert.equal(c.wake(),true)
    assert.equal(c.wake(),false)
    assert.equal(advance(c,20,true).kind,'挥手问候')
    assert.equal(advance(c,60,true).gain,0)
  }
})

test('All previews use the viewer clock and yield to a manual action with no stale queue',()=>{
  const c=companion(),rig=emotionRig()
  for(const name of previews){
    c.preview(name)
    const b=advance(c,34)
    assert.equal(b.kind,name)
    assert.equal(b.gain,1)
    const e=rig.step(.05,true,false)
    accompany(e,b)
    assert.ok(e.amount>0&&e.amount<=1)
    assert.ok(Math.abs(Object.values(e.w).reduce((a,v)=>a+v,0)-e.amount)<1e-6)
    if(name==='打瞌睡')assert.ok(e.blink===1&&e.other===1)
    if(name==='打哈欠')assert.equal(e.yawn,1)
    c.preview('挥手问候')
    const end=c.tick(.05,true,false)
    assert.ok(end.gain>0&&end.gain<1)
    assert.deepEqual(end,c.tick(0,true,false))
    advance(c,10,true,false)
    assert.equal(c.active,false)
    assert.equal(advance(c,50).gain,0)
  }
})

test('The five touch regions have distinct feedback. Side, repeat window, reset and wake are preserved',()=>{
  const c=companion(),rig=emotionRig(),effects=new Set()
  function touch(region,side=-1){
    c.touch(region,side)
    const b=advance(c,14),e=rig.step(.05,true,false)
    accompany(e,b)
    return {b,e}
  }
  for(const name of ['摸头','摸耳朵','戳脸颊','碰呆毛','碰尾巴']){
    c.reset()
    const {b,e}=touch(name)
    effects.add([e.ear,e.gazeX,e.spike,e.wag].join('/'))
    assert.equal(b.count,1)
    const next=touch(name,1)
    assert.equal(next.b.count,2)
    assert.notDeepEqual(next.e.w,e.w)
    if(name==='摸耳朵')assert.ok(e.ear<0&&next.e.ear>0)
    if(name==='戳脸颊')assert.ok(touch(name).e.w.生气>.8)
    advance(c,60)
    assert.equal(touch(name).b.count,1)
  }
  assert.equal(effects.size,5)
  c.reset()
  c.preview('打瞌睡')
  advance(c,40)
  assert.equal(touch('摸头').b.kind,'挥手问候')
})

test('Voice cues fire once on motion start, never on cancellation or paused frames',()=>{
  const signals=[],rig=emotionRig()
  const c=companion(()=>.42,({kind,count},automatic)=>signals.push([kind,count,automatic]))
  c.preview('张望')
  c.tick(0,false,true)
  c.cancel()
  advance(c,5)
  assert.deepEqual(signals,[])
  for(let i=1;i<=3;i++){
    c.touch('摸头',1)
    assert.equal(signals.length,i-1)
    const b=advance(c,14),e=rig.step(.05,true,false)
    accompany(e,b)
    assert.deepEqual(signals[i-1],['摸头',i,false])
    if(i===3)assert.ok(e.w.生气>.9&&e.spike>.9)
  }
  c.preview('打瞌睡')
  advance(c,40,true)
  c.wake()
  advance(c,24,true)
  assert.deepEqual(signals.slice(3),[['打瞌睡',0,false],['挥手问候',0,false]])
  advance(c,410,true)
  assert.equal(signals.length,6)
  assert.equal(signals.at(-1)[2],true)
})

test('Reserved idle time defers the next optional voice line without dropping its timer',()=>{
  const voice={busy:false,start(){this.busy=true},stop(){this.busy=false}}
  const idle=naturalIdle(voice,()=>0)
  idle.configure(true,30)
  for(let i=0;i<700;i++)idle.tick(.05,true,false,.05,true)
  assert.equal(voice.busy,false)
  assert.equal(idle.moving,false)
  idle.tick(.05,true)
  assert.equal(voice.busy,true)
  idle.interrupt()
  assert.equal(voice.busy,false)
})

test('Orbit, pinch, cancelled pointers and release away from the press do not count as taps',()=>{
  const events={},taps=[]
  const scene={addEventListener(name,fn){events[name]=fn},setPointerCapture(){}}
  const send=(name,x,id=1)=>events['pointer'+name]({button:0,pointerId:id,clientX:x,clientY:55,preventDefault(){}})
  const down=gestures(scene,()=>{},()=>{},(x,y)=>taps.push([x,y]))
  send('down',10);send('up',11)
  send('down',10);send('up',55)
  send('down',10);send('move',30);send('up',10)
  send('down',10);send('down',98,2);send('up',98,2);send('up',10)
  send('down',10);send('cancel',10);send('up',10)
  assert.deepEqual(taps,[[11,55]])
  assert.equal(down(),false)
})
