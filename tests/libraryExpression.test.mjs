import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {build} from 'esbuild'

const {outputFiles}=await build({
  stdin:{contents:"export * from './src/libraryExpression';export * from './src/emotion'",resolveDir:process.cwd()},
  bundle:true,format:'esm',write:false
})
const {libraryExpression,emotionRig}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'))
const catalog=JSON.parse(await readFile('assets/Shapeweld/catalog.json','utf8'))
const base=emotionRig()
const still=()=>base.step(0,true,false)
function read(id,time,apply=libraryExpression(),dt=1/60,seek=false){
  const pose=still()
  apply(pose,id?{id,time}:undefined,dt,seek)
  return pose
}

test('Only the four greetings and ten reactions have accents and each releases before the loop',()=>{
  let count=0
  for(const {id,group,seconds} of [...catalog,{id:'local',group:'问候',seconds:3}]){
    const apply=libraryExpression()
    let peak=0
    assert.deepEqual(read(id,0,apply),still(),id)
    for(let f=0;f<60*seconds;f++){
      const p=read(id,f/60,apply)
      peak=Math.max(peak,p.amount)
      const weights=Object.values(p.w)
      assert.ok(Math.abs(weights.reduce((a,b)=>a+b)-p.amount)<1e-9)
      assert.ok([p.amount,...weights,p.blink,p.other,p.glint,p.spike,p.spring].every(x=>x>=0&&x<=1))
      assert.ok([p.ear,p.wag,p.lift,p.gazeX,p.gazeY].every(v=>Math.abs(v)<=1))
      assert.equal(p.lean,0);assert.equal(p.tilt,0);assert.equal(p.pitch,0)
    }
    if(id!=='local'&&['问候','反应'].includes(group)){assert.ok(peak>.6,id);count++}
    else assert.equal(peak,0,id)
    assert.deepEqual(read(id,seconds,apply),still(),id)
  }
  assert.equal(count,14)
})

test('Gaze, eyelids, ear flicks and tail follow the actual gesture beats',()=>{
  const wave=read('Wave',1.35),salute=read('Salute',1.4)
  assert.ok(wave.blink===1&&wave.other===0&&wave.w.期待>.5)
  assert.ok(salute.other===1&&salute.blink===0&&salute.w.得意>.6)
  assert.ok(read('Wave_Both_Hands',3.43).w.开心>.99)
  assert.equal(read('Bow',2.35).blink,1)
  assert.equal(read('Nod_Yes',.58).spring,.32)
  assert.ok(read('Shake_No',1.62).w.生气>.6)
  assert.ok(read('Laugh',1).w.开心>.8)
  const hits=[]
  for(let i=1;i<496;i++){
    const t=i*.01
    if(read('Clap',t).spring>.45&&read('Clap',t-.01).spring<=.45)hits.push(t)
  }
  assert.equal(hits.length,4)
  for(const [i,t] of [.71,2.42,3.08,3.83].entries())assert.ok(Math.abs(hits[i]-t)<.04)
  assert.ok(read('Surprised',1.02).spike===1&&read('Surprised',3).spike===0)
  assert.ok(read('Facepalm',1.6).blink===1&&read('Facepalm',1.6).lift<0)
  assert.ok(read('Shrug',2.08).ear<-.2)
  assert.ok(read('Thinking',1).gazeX<0&&read('Thinking',3).gazeX>0)
  assert.ok(read('Happy',8.34).lift>.5)
  assert.ok(read('Bashful',4).w.害羞>.9&&read('Bashful',6.43).gazeY<0)
})

test('Clip interruptions fade from the visible face and a paused seek resamples immediately',()=>{
  const apply=libraryExpression(),a=read('Surprised',1,apply)
  assert.deepEqual(read('Surprised',1,apply,0),a)
  assert.deepEqual(read('Bow',0,apply,0),a)
  const transition=read('Bow',.14,apply,.14)
  assert.ok(transition.spike>0&&transition.spike<1)
  assert.deepEqual(read('Bow',2.5,apply,0,true),read('Bow',2.5))
  assert.deepEqual(read('Surprised',1,apply,0,true),a)
  assert.deepEqual(read(null,0,apply,0),a)
  assert.deepEqual(read(null,0,apply,.3),still())
})
