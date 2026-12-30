import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'

const {outputFiles}=await build({
  stdin:{contents:['companion','emotion','naturalIdle','interactionBody','controls','touchRepertoire','expressionRig'].map(name=>"export * from './src/"+name+"'").join(';'),resolveDir:process.cwd()},
  bundle:true,format:'esm',write:false
})
const {regions,pools,expressions,blendFace,companion,previews,modes,accompany,emotionRig,naturalIdle,interactionBody,gestures}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'))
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
    const face=Object.fromEntries(expressions.map(k=>[k,Number(k==='微笑')]))
    blendFace(face,e)
    assert.ok(Math.abs(Object.values(face).reduce((a,v)=>a+v,0)-1)<1e-6,name)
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

test('Each touch region has local, spoken, sound and special responses on both sides',()=>{
  assert.equal(regions.length,14)
  const rig=emotionRig(),c=companion(()=>.33)
  assert.equal(previews.length,50)
  for(const region of regions){
    assert.ok(pools[region].actions.length>=4)
    for(const side of [-1,1]){
      c.reset()
      const seen=[]
      for(let i=0;i<7;i++){
        c.touch(region,side)
        const b=advance(c,14),e=rig.step(.05,true,false)
        accompany(e,b)
        assert.equal(b.region,region)
        assert.equal(b.side,side)
        assert.equal(b.count,1)
        assert.ok(!seen.slice(-3).includes(b.kind),[region,b.kind,seen])
        seen.push(b.kind)
        if(region==='摸耳朵')assert.ok(side*e.ear>0)
        assert.ok(e.amount>0&&e.amount<=1)
        advance(c,65)
      }
    }
  }
})

test('A cheek press puffs the cheeks, and a palm press closes only the tapped paw',()=>{
  const e=emotionRig().step(.05,true,false)
  accompany(e,{kind:'戳脸颊',region:'戳脸颊',t:.58,gain:1,count:1,side:-1,emotion:'恼羞'})
  assert.ok(e.accents.鼓腮>.95)
  for(const side of [-1,1]){
    const pose=region=>interactionBody(()=>.4).step(1/60,'活泼好动',{shift:0,tilt:0,arm:0,wrist:0},
      {kind:'猫爪撒娇',region,side,t:.88,gain:1,count:1}).gesture
    const normal=pose('摸头'),punch=pose('碰手掌')
    const near=side>0?'left':'right',far=side>0?'right':'left'
    assert.ok(punch[near].curl>1&&punch[near].wrist[2]>normal[near].wrist[2])
    assert.deepEqual(punch[far],normal[far])
  }
})

test('Twelve combinations use release side, short-term mood, inactivity and the sleep state',()=>{
  const c=companion(()=>.42)
  const tap=(name,s=1,frames=11)=>{c.touch(name,s);return advance(c,frames)}
  function combo(sequence,expected){
    c.reset()
    let b
    sequence.forEach((name,i)=>b=tap(name,i%2?1:-1))
    assert.equal(b.combo,expected)
    return b
  }
  combo(Array(5).fill('碰呆毛'),'重启')
  combo(Array(4).fill('摸耳朵'),'耳朵接力')
  combo(Array(4).fill('戳脸颊'),'晕头转向')
  combo(Array(4).fill('摸头'),'摸睡着')
  assert.equal(tap('摸耳朵').combo,'梦中抖耳')
  assert.ok(c.sleeping)
  assert.equal(tap('摸头').kind,'挥手问候')
  combo(['摸头','挠下巴'],'超级陶醉')
  combo(Array(3).fill('碰尾巴'),'藏尾巴')
  assert.equal(tap('摸头').combo,'和好')
  combo(['点发夹','碰手掌'],'送星星')
  combo(Array(3).fill('点鼻尖'),'喷嚏')
  advance(c,1201)
  assert.equal(tap('拉衣袖').combo,'久别重逢')
  c.reset()
  for(const k of ['拉衣袖','拍肩膀','戳脸颊','摸耳朵','点发夹','摸头'])tap(k,1,1)
  assert.equal(advance(c,15).combo,'反击')
  advance(c,300)
  assert.equal(tap('摸头').combo,undefined)
  c.reset()
  for(let i=0;i<4;i++)assert.notEqual(tap('摸耳朵').combo,'耳朵接力')
  c.reset()
  tap('点发夹');advance(c,80)
  assert.equal(tap('碰手掌').combo,'送星星')
  c.reset()
  tap('点发夹');advance(c,120)
  assert.equal(tap('碰手掌').combo,undefined)
})

test('Voice cues fire once on motion start, never on cancellation or paused frames',()=>{
  const signals=[],rig=emotionRig()
  const c=companion(()=>.42,({kind,region,count},automatic)=>signals.push([region??kind,count,automatic]))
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
    if(i===3)assert.ok(!e.w.生气&&e.spike<.9)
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

test('Interaction can stay on one side while moving, follows the mode, pauses and fades on exit',()=>{
  const rest={arm:0,wrist:0,shift:0,tilt:0}
  function sample(mode){
    const body=interactionBody(()=>.45)
    assert.equal(body.step(.04,undefined,rest),undefined)
    const loads=[]
    for(let i=0;i<720;i++){
      const pose=body.step(1/60,mode,rest)
      assert.equal(body.step(0,mode,rest),pose)
      loads.push(pose.load)
    }
    assert.ok(Math.min(...loads)<-.18&&Math.max(...loads)<=0)
    assert.ok(Math.abs(body.step(.016,undefined,rest).load-loads.at(-1))<.1)
    for(let i=0;i<13;i++)body.step(.04,undefined,rest)
    assert.equal(body.step(.04,undefined,rest),undefined)
    body.step(.04,mode,rest)
    assert.equal(body.step(.04,'完全静止',rest),undefined)
    return Math.max(...loads)-Math.min(...loads)
  }
  const ranges=['活泼好动','好奇探索','安静陪伴','困倦'].map(sample)
  for(let i=1;i<ranges.length;i++)assert.ok(ranges[i]<ranges[i-1])
})

test('Touch redirects weight and a phrase raises a free arm even without a scheduled gesture',()=>{
  const idle={arm:0,wrist:0,shift:0,tilt:0}
  const clip={syllables:[{startMs:140,endMs:370},{startMs:390,endMs:580}]}
  function sample(kind,side=1,speaking=false){
    const body=interactionBody(()=>.42)
    let pose
    for(let i=0;i<30;i++){
      const cue=kind?{kind,side,t:i/60,gain:1,count:1}:undefined
      pose=body.step(1/60,'活泼好动',idle,cue,0,speaking?{clip,ms:i*1000/60}:undefined)
    }
    return pose
  }
  for(const sign of [1,-1]){
    const pet=sample('摸头',sign),startle=sample('戳脸颊',sign)
    assert.ok(sign*pet.load>0&&sign*startle.load<0)
    assert.ok(pet.dip>.04&&pet.lean>0&&startle.lean<0)
  }
  const silent=sample(),talk=sample(undefined,1,true)
  assert.ok(talk.left.elbow+talk.right.elbow>silent.left.elbow+silent.right.elbow+.2)
})

test('Ordinary standing and repeated greetings allow occasional heel rolls without moving the feet',()=>{
  const body=interactionBody(()=>.45)
  const idle={arm:0,wrist:0,shift:0,tilt:0}
  let rolls=0,previous=0
  for(let i=0;i<1800;i++){
    const t=i%450/30
    const cue=t<2?{kind:'挥手问候',side:-1,gain:Math.sin(t*Math.PI/2),count:0,t}:undefined
    const pose=body.step(1/30,'活泼好动',idle,cue)
    assert.equal(body.step(0,'活泼好动',idle),pose)
    const {left,right}=pose.feet
    for(const foot of [left,right]){
      assert.equal(foot.lift,0)
      assert.equal(foot.x,0)
      assert.equal(foot.z,0)
      assert.equal(foot.yaw,0)
    }
    const pitch=left.pitch+right.pitch
    if(pitch&&!previous)rolls++
    assert.ok(pitch<=.12)
    previous=pitch
  }
  assert.ok(rolls>=1&&rolls<=4)
})

test('Small sways followed by one deep shift give the same single step across frame rates',()=>{
  const times=[]
  for(const fps of [24,30,60,120]){
    const body=interactionBody(()=>.51)
    const idle={arm:0,wrist:0,shift:0,tilt:0}
    let lifted=false
    const starts=[]
    for(let i=0;i<35*fps;i++){
      const t=i/fps
      idle.shift=t<30?.33*Math.sin(t*1.23):1
      const {left,right}=body.step(1/fps,'活泼好动',idle).feet
      const lifting=left.lift+right.lift>0
      if(lifting&&!lifted)starts.push(t)
      lifted=lifting
    }
    assert.equal(starts.length,1)
    assert.ok(starts[0]>30)
    times.push(starts[0])
  }
  assert.ok(Math.max(...times)-Math.min(...times)<.08)
})

test('A large transfer gets one step, with no repeat on a sustained lean or during sleep',()=>{
  const body=interactionBody(()=>.51)
  const idle={arm:0,wrist:0,shift:0,tilt:0}
  const step=(dt,b)=>body.step(dt,'活泼好动',idle,b)
  let swings=0,previous=step(.01)
  for(let i=1;i<1050;i++){
    idle.shift=1
    const p=step(1/30)
    assert.equal(step(0),p)
    const {left,right}=p.feet
    assert.ok(!(left.lift&&right.lift))
    for(const side of ['left','right']){
      const old=previous.feet[side],now=p.feet[side]
      if(now.lift&&!old.lift)swings++
      if(!now.lift&&!old.lift)for(const key of ['x','z','yaw'])assert.ok(Math.abs(now[key]-old[key])<1e-7)
      assert.ok(Math.abs(now.z)<.55&&Math.abs(now.x)<.35)
    }
    previous=p
  }
  assert.equal(swings,1)
  assert.ok(previous.feet.right.z>.2)
  idle.shift=0
  for(let i=0;i<300;i++){
    const p=step(.04,{kind:'打瞌睡',side:1,t:i*.04,gain:1,count:0})
    if(i>60)assert.deepEqual(p.feet,previous.feet)
    previous=p
  }
})
