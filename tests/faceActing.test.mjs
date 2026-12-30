import {test} from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {readFile} from 'node:fs/promises'
import {createCanvas,Path2D} from '@napi-rs/canvas'
const paths=['blender','emotion','face','interactionAudio','articulation','tracking/pose']
const {outputFiles}=await build({stdin:{contents:paths.map(p=>"export * from './src/"+p+"'").join(';'),resolveDir:process.cwd()},format:'esm',platform:'node',bundle:true,write:false})
const api=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'))
const {dialogue,makeTake,emotionRig,voiceExpression,speechLevels,blenderCharacter}=api
function frame(line,clip,t,levels){
  const e=emotionRig(()=>.5).step(1/30,true,false)
  voiceExpression(e,clip,t,line.id,levels)
  return e
}
test('All dialogue produces finite, seekable acting and releases on the last audio sample',async t=>{
  let count=0,gaps=0,samples=0
  for(const line of dialogue)for(const i of line.clips.keys()){
    const {clip,track}=makeTake(line,i)
    const data=await readFile('哈基米配音/'+clip.file)
    const levels=speechLevels(Uint8Array.from(data).buffer)
    const sample=t=>frame(line,clip,t,levels)
    for(let ms=10;ms<clip.durationMs;ms+=10){
      const a=sample(ms).acting
      assert.ok(a&&Object.values(a).every(Number.isFinite),clip.file)
      assert.ok(a.smileEye>=0&&a.smileEye<=1&&a.blink>=0&&a.blink<=1)
      samples++
    }
    for(let j=1;j<clip.syllables.length;j++){
      const start=clip.syllables[j-1].endMs,end=clip.syllables[j].startMs
      if(end-start<150)continue
      const mid=(start+end)/2,p=track(mid,levels)
      assert.equal(p.smile+p.round+p.surprise+p.greeting,0)
      const a=sample(mid).acting
      sample(end)
      assert.deepEqual(a,sample(mid).acting)
      gaps++
    }
    assert.equal(sample(clip.durationMs).acting,undefined)
    count++
  }
  t.diagnostic(JSON.stringify({count,gaps,samples}))
})
test('Greeting reopens the eyes, denial softens, two pleading pauses are different',()=>{
  const at=(id,ms)=>{
    const l=dialogue.find(l=>l.id===id)
    return frame(l,l.clips[0],ms)
  }
  assert.ok(at('01',620).acting.blink>.9)
  assert.ok(at('01',1200).acting.smileEye<.2)
  assert.ok(at('01',1670).acting.smileEye>.95)
  assert.ok(at('17',750).acting.pout>.8&&at('17',2850).acting.pout===0)
  assert.ok(at('20',950).gazeX>at('20',2310).gazeX+.3)
  // Smile peaks on 鱼, relaxes through 干, and opens again before 我.
  assert.equal(at('22',1050).acting.smileEye,1)
  assert.ok(at('22',1210).acting.smileEye>.80&&at('22',1210).acting.smileEye<1)
  assert.ok(at('22',2440).acting.smileEye<.15)
})
test('Facial morphs keep their identity during the same audio, and release without residue',()=>{
  globalThis.document={createElement:()=>createCanvas(1,1)}
  globalThis.Path2D=Path2D
  const {model,tick,articulate}=blenderCharacter()
  const part=id=>model.getObjectByName(id),face=part(api.FACE),teeth=part('Teeth')
  const key=(mesh,name)=>mesh.morphTargetInfluences[mesh.morphTargetDictionary[name]]
  const {track}=makeTake(dialogue[0],0)
  const pose=(mood,ms)=>{
    tick(1,.5,0,0,0,mood,0,false)
    if(ms!==undefined)articulate(track(ms))
  }
  for(const [mood,shut,open] of [['猫猫嘴','猫唇','开口猫唇'],['得意','偏笑','偏笑'],['委屈','垂唇','垂唇']]){
    pose(mood,680)
    assert.ok(key(face,shut)>.45)
    pose(mood,1200)
    assert.ok(key(face,open)>.24)
    pose(mood,1470)
    assert.equal(key(face,'圆唇')+key(face,'露齿')+key(face,'招呼')+key(face,'惊讶'),0)
  }
  const canines=()=>['虎牙.L','虎牙.R'].map(k=>key(teeth,k))
  for(const mood of ['小虎牙','开心','猫猫笑']){
    pose(mood)
    const [left,right]=canines()
    assert.ok(left>.6&&left===right,mood)
  }
  for(const mood of ['得意','歪嘴']){
    pose(mood)
    const [up,down]=canines()
    assert.ok(up>.45&&down<.15,mood)
  }
  for(const mood of ['小虎牙','微笑','歪嘴','猫猫嘴']){
    pose(mood,1200)
    assert.ok(Math.max(...canines())>(mood==='小虎牙'?.9:.4),mood)
    for(const ms of [680,1470]){
      pose(mood,ms)
      assert.deepEqual(canines(),[0,0],mood+' '+ms)
    }
    articulate({weight:1,smile:0,round:1,greeting:0,surprise:0,shy:0})
    assert.deepEqual(canines(),[0,0])
  }
  for(const mood of ['猫猫嘴','微笑','抿嘴','鼓腮','咬唇']){
    pose(mood)
    assert.deepEqual(canines(),[0,0],mood)
  }
  // Check the actual edge, not just the activation channels. A missing
  // or duplicated cusp can have perfectly symmetric animation weights.
  const tips=['虎牙.L','虎牙.R'].map((k,j)=>{
    const shape=teeth.geometry.morphAttributes.position[teeth.morphTargetDictionary[k]]
    const position=teeth.geometry.attributes.position
    let peak=0
    for(let i=0;i<position.count;i++){
      if(shape.getY(i)<shape.getY(peak))peak=i
      if(position.getX(i)*(j?-1:1)<=0)assert.equal(Math.abs(shape.getY(i)),0)
    }
    return [position.getX(peak),-shape.getY(peak)]
  })
  assert.ok(tips[0][0]>.015&&Math.abs(tips[0][0]+tips[1][0])<1e-5)
  assert.ok(tips[0][1]>.025&&tips[0][1]<.033&&Math.abs(tips[0][1]-tips[1][1])<1e-5)
  pose('咬唇')
  assert.equal(key(teeth,'咬合'),1)
  pose('委屈')
  for(const name of ['Lids.L','Eyeball.L','Lashes.L'])assert.ok(key(part(name),'Lower')>.4)
  for(const [name,shape] of [['委屈','Plead'],['生气','Scowl'],['鼓腮','Puff'],['得意','Proud']]){
    pose(name)
    for(const side of ['L','R'])assert.equal(key(part('Brows.'+side),shape),1)
  }
  pose('微笑')
  for(const mesh of [face,teeth,part('Brows.L'),part('Brows.R')])assert.ok(mesh.morphTargetInfluences.every(v=>v===0))
  assert.equal(face.material.uniforms.lipFold.value.z,0)
})
