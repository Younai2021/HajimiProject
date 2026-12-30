import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {build} from 'esbuild'
import {Matrix4} from 'three'
const mod=await build({stdin:{contents:['articulation','interactionAudio','emotion','tracking/pose','tracking/body','siroino'].map(f=>"export * from './src/"+f+"'").join(';'),resolveDir:process.cwd()},platform:'node',bundle:true,write:false,format:'esm'})
const {pcSurface,bodyTracker,trackingPose,disabled,replyPicker,dialogue,voiceExpression,makeTake,speechLevels,emotionRig}=await import('data:text/javascript;base64,'+Buffer.from(mod.outputFiles[0].text).toString('base64'))

test('New performance tracks preserve closures, audible vowels, rest, and directed microgestures',async t=>{
  let total=0,seals=0,internal=0,frames=0
  const rig=emotionRig()
  for(const line of dialogue)for(const index of line.clips.keys()){
    const {clip,track}=makeTake(line,index)
    const wav=await readFile('哈基米配音/'+clip.file)
    const levels=speechLevels(wav.buffer.slice(wav.byteOffset,wav.byteOffset+wav.byteLength))
    const posture=ms=>{
      const frame=rig.step(0,true,false)
      voiceExpression(frame,clip,ms,line.id,levels)
      return frame
    }
    for(const s of clip.syllables){
      const before=posture(s.endMs-.001),after=posture(s.endMs)
      for(const key of ['pitch','lean','sway']){
        assert.ok(Math.abs(after[key]-before[key])<.000005,clip.file+' '+s.char+' '+key)
      }
      const p=track(s.startMs,levels)
      if('不米没吗边么明喵毛别陪摸变巴怕'.includes(s.char)){
        assert.equal(p.smile+p.round,0,line.id+' '+s.char)
        seals++
      }
    }
    for(let ms=0;ms<=clip.durationMs;ms+=10){
      const p=track(ms,levels)
      if(p.tongue||p.enamel)internal++
      assert.ok(Object.values(p).every(x=>Number.isFinite(x)&&x>=0&&x<=1),line.id)
      const frame=rig.step(.01,true,false)
      voiceExpression(frame,clip,ms,line.id,levels)
      assert.ok([frame.gazeX,frame.brow,frame.ear,frame.spring,frame.wag,frame.lean].every(Number.isFinite))
      if(frame.wag&&frame.spring&&frame.ear&&frame.lean)frames++
      total++
    }
    assert.equal(track(clip.durationMs,levels).weight,0)
  }
  assert.ok(internal>100&&seals>30&&frames>1000)
  t.diagnostic(JSON.stringify({total,seals,internal,frames}))
})

test('Random choices respect repeated touches, avoid adjacent repeats and preserve cat-only mode',()=>{
  const choose=replyPicker(()=>.31)
  for(const kind of ['戳脸颊','碰呆毛','摸耳朵','碰尾巴','挥手问候','歪头思考','张望','打哈欠']){
    let last
    for(let i=0;i<18;i++){
      const t=choose({kind,count:1,side:1},'活泼好动','自动')
      assert.notEqual(t.id,last)
      last=t.id
    }
  }
  assert.equal(choose({kind:'摸头',count:1},'活泼好动','仅猫声').id,'purr')
  assert.notEqual(choose({kind:'摸头',count:3},'活泼好动','自动').id,'hiss')
  assert.equal(choose({kind:'戳脸颊',count:1},'完全静止','自动'),undefined)
})

test('Region gains isolate eyes, lips and cheeks. Blinks hold gaze and stale frames are ignored',()=>{
  const t=trackingPose()
  const give=(time,scores)=>t.receive({scores,matrix:new Matrix4().toArray()},time)
  for(let i=0;i<8;i++)give(i*33,{})
  give(264,{eyeLookOutLeft:.7,eyeLookInRight:.7,cheekPuff:.8,mouthSmileLeft:.75,jawOpen:.6})
  const a={...t.sample(270,.2,false,1,.3,{corner:0,cheek:0})}
  assert.ok(a.x>.85&&a.jaw>.9&&a.puff===0&&a.smile===0&&a.smirk===0)
  give(297,{eyeBlinkLeft:1,eyeBlinkRight:1,cheekPuff:.8})
  give(260,{})
  const b=t.sample(300,.1,false,1,.3)
  assert.equal(b.x,a.x)
  assert.ok(b.blinkL>.95&&b.puff>.9)
})
const point=(x,y,z=0)=>({x,y,z,visibility:1})
function skeleton(){
  const pose=Array.from({length:33},()=>point(0,0))
  for(const i of [0,1]){
    const s=i?-1:1
    pose[11+i]=point(.18*s,-.5,-.07);pose[13+i]=point(.38*s,-.65)
    pose[15+i]=point(.43*s,-.92,-.15);pose[23+i]=point(.11*s,0)
    pose[25+i]=point(.12*s,.37,-.18);pose[27+i]=point(.14*s,.76)
    pose[31+i]=point(.14*s,.83,-.12)
  }
  return pose
}
function hand(left){
  const points=[point(0,0)]
  for(let i=0;i<5;i++)for(let j=0;j<4;j++)
    points.push(point(.018*(i-2),-.06-.02*Math.min(1,j),j<2?0:.02*(j-1)))
  return {points,left,score:.96}
}
test('Body scopes, two hands, finger curls, mirrored loss and return drive finite PC vertices',()=>{
  const track=bodyTracker(),pc=pcSurface()
  const input={pose:skeleton(),hands:[hand(true),hand(false)]}
  const opts=disabled()
  track.receive(input,opts,false,0)
  assert.equal(track.sample(0,.05).size,0)
  opts.fingers=true
  track.receive(input,opts,false,10)
  assert.equal(track.sample(12,.1).size,30)
  opts.upper=opts.hands=true
  track.receive(input,opts,false,40)
  const body=track.sample(45,.15)
  assert.ok(body.has('Chest')&&body.has('Hand_R')&&body.has('Hand_L')&&!body.has('LowerLeg_R'))
  assert.ok(body.get('IndexIntermediate_R').rotation.angleTo(body.get('IndexDistal_R').rotation)>.5)
  opts.full=true
  track.receive(input,opts,false,100)
  track.sample(110,.15)
  assert.ok(body.has('LowerLeg_L')&&body.has('Foot_R'))
  const draw=()=>pc.sample('Apose',pc.duration('Apose'),undefined,1,{pitch:0,yaw:0,roll:0,breath:0,body})
  draw()
  const {palette,coords}=pc.binding
  const active=palette.slice()
  assert.ok(coords.every(Number.isFinite))
  assert.ok(Math.abs(Math.min(...coords.filter((_,i)=>i%3===1))+10.6)<.001)
  track.receive({hands:[],pose:[]},opts,false,130)
  assert.ok(track.sample(220,.1).get('Hand_R').weight>.8)
  assert.equal(track.sample(1200,1).size,0)
  draw()
  assert.ok(active.some((v,i)=>Math.abs(v-palette[i])>.25))
  track.receive({hands:[hand(true)]},opts,true,1300)
  assert.ok(track.sample(1301,.016).has('Hand_L')&&!body.has('Hand_R'))
  assert.ok(body.get('Hand_L').weight<.3)
})

test('Wrist tracking alone follows both arms without seizing the spine, feet or fingers',()=>{
  const track=bodyTracker(),opts={...disabled(),hands:true},left=hand(true),right=hand(false)
  for(const p of [...left.points,...right.points])p.visibility=0
  track.receive({pose:skeleton(),hands:[left,right]},opts,false,12)
  const body=track.sample(14,.033)
  for(const name of ['Hand_L','Hand_R','LowerArm_L','UpperArm_R'])assert.ok(body.has(name),name)
  for(const name of ['Chest','Hips','Foot_R','IndexProximal_R'])assert.ok(!body.has(name),name)
})
