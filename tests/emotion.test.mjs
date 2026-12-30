import assert from 'node:assert/strict'
import test from 'node:test'
import {build} from 'esbuild'

const {outputFiles}=await build({entryPoints:['src/emotion.ts'],bundle:true,format:'esm',write:false})
const {emotionRig,reactions,blendFace,touchFace}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'))
const advance=(rig,frames,live=true,micro=false)=>{
  let pose
  for(let f=0;f<frames;f++)pose=rig.step(1/60,live,micro)
  return pose
}

test('All 22 reactions rise, hold, pause and fade exactly to rest',()=>{
  assert.equal(new Set(reactions).size,22)
  const rig=emotionRig(()=>.37)
  for(const name of reactions){
    rig.play(name)
    rig.hold=true
    const onset=advance(rig,1)
    assert.ok(onset.amount>0&&onset.amount<.4)
    const held=advance(rig,400)
    assert.equal(held.w[name],1)
    assert.deepEqual(rig.step(0,true,false),held)
    rig.hold=false
    const end=advance(rig,450)
    assert.equal(rig.active,false)
    for(const key of ['amount','lean','pitch','tilt','sway','wag','lift','spike','spring','glint','yawn','startle','gazeX','gazeY'])
      assert.ok(Math.abs(end[key])<1e-8,name+' left a residual '+key)
  }
})
test('A mix keeps its requested total strength across interruptions and releases to the manual face',()=>{
  const rig=emotionRig()
  rig.level=.8;rig.mix=.25;rig.hold=true
  rig.play('开心','好奇')
  const pose=advance(rig,80)
  assert.ok(Math.abs(pose.w.开心-.6)<1e-7&&pose.w.好奇===.2)
  const names=['微笑','疑惑','开心','害羞','生气','鼓腮','委屈','困倦','害怕','惊讶','得意','无语','闭眼']
  const base=Object.fromEntries(names.map(k=>[k,Number(k==='闭眼')]))
  const face={...base}
  blendFace(face,pose)
  assert.ok(Math.abs(face.闭眼-.2)<1e-6&&Math.abs(face.疑惑-.12)<1e-6)
  assert.ok(Math.abs(Object.values(face).reduce((a,b)=>a+b)-1)<1e-7)
  rig.play('惊吓')
  assert.deepEqual(rig.step(0,true,false),pose)
  const interrupted=advance(rig,3)
  assert.ok(interrupted.w.惊吓>0&&interrupted.w.好奇>0)
  rig.play('期待','害羞')
  assert.deepEqual(rig.step(0,true,false),interrupted)
  rig.level=0
  const released=advance(rig,60)
  assert.equal(released.amount,0)
  blendFace(base,released)
  assert.equal(base.闭眼,1)
  rig.reset()
  assert.ok(!rig.first&&!rig.second&&!rig.active&&!rig.hold&&rig.level===1&&rig.mix===.5)
})
test('Blinks are staggered with a slower opening and small fixations, reduced motion is static',()=>{
  const rig=emotionRig(()=>.32)
  const samples=Array.from({length:480},()=>rig.step(1/120))
  const blink=samples.filter(p=>p.blink>0)
  const first=blink.findIndex(p=>p.blink===1),last=blink.findLastIndex(p=>p.blink===1)
  assert.ok(first>=6&&blink.length-last>first)
  assert.ok(blink.some(p=>p.other!==p.blink)&&blink.some(p=>p.other===1&&p.blink===1))
  assert.ok(samples.some(p=>p.dx!==0&&p.dy!==0&&p.brow!==0))
  assert.ok(samples.every(p=>Math.abs(p.dx)<.06&&Math.abs(p.dy)<.04))
  rig.play('无聊');rig.hold=true
  const reduced=rig.step(1/60,false)
  assert.deepEqual(advance(rig,400,false),reduced)
  assert.ok(reduced.w.无聊===1&&!reduced.blink&&!reduced.sway&&!reduced.dx&&!reduced.brow)
  const off=advance(rig,200,true,false)
  assert.ok(!off.dx&&!off.dy&&!off.blink&&!off.other&&!off.brow)
})
test('Yawn, startled recoil, alert glints and glances have separate timing',()=>{
  const rig=emotionRig()
  rig.hold=true;rig.play('困倦')
  assert.equal(advance(rig,20).yawn,0)
  assert.equal(advance(rig,75).yawn,1)
  assert.equal(advance(rig,95).yawn,0)
  rig.play('惊吓')
  const jolt=advance(rig,8),settled=advance(rig,85)
  assert.ok(jolt.lean<settled.lean&&jolt.startle>.5&&settled.spike===1)
  rig.play('无聊')
  const x=advance(rig,40).gazeX
  assert.ok(x*advance(rig,80).gazeX<0)
  rig.play('期待')
  const waiting=advance(rig,75)
  assert.ok(waiting.lean>.1&&waiting.glint>.6)
})

test('Touch and panel sample all 12 four-beat sequences and share a bounded mix with speech',()=>{
  const rig=emotionRig(()=>.5)
  const faceOf=frame=>{
    const face=Object.fromEntries(['微笑','疑惑','开心','害羞','生气','鼓腮','委屈','困倦','害怕','惊讶','得意','无语']
      .map(k=>[k,Number(k==='微笑')]))
    blendFace(face,frame)
    assert.ok(Object.values(face).every(v=>v>=0&&v<=1))
    assert.ok(Math.abs(Object.values(face).reduce((a,b)=>a+b)-1)<1e-7)
    return face
  }
  for(const name of reactions.slice(10)){
    rig.reset()
    const beats=[0,.325,.575,.825].map(progress=>{
      const frame=rig.step(0,true,false)
      touchFace(frame,name,progress,1)
      assert.equal(frame.w[name],1)
      const pose=faceOf(frame)
      const key=Object.keys(pose).find(k=>pose[k]>.999)
      assert.ok(key)
      return key
    })
    assert.ok(new Set(beats).size>=3,name)
    rig.play(name)
    const displayed=new Set()
    for(let i=0;i<330;i++){
      const frame=rig.step(1/60,true,false)
      for(const [key,w] of Object.entries(faceOf(frame)))if(w>.48)displayed.add(key)
    }
    for(const beat of beats)assert.ok(displayed.has(beat),name+' missed '+beat)
  }
  const e=rig.step(.5,true,false)
  touchFace(e,'偷笑脸',.45,.75)
  touchFace(e,'陶醉',.325,.4)
  for(const name of reactions)e.w[name]*=.5
  e.w.开心+=.5;e.amount+=(1-e.amount)*.5
  const mixed=faceOf(e)
  assert.ok(Math.abs(mixed.偷笑脸-.225)<1e-7)
  assert.ok(Math.abs(mixed.闭眼-.2)<1e-7)
  assert.ok(Math.abs(mixed.开心-.5)<1e-7)
})
