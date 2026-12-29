import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync,spawnSync} from 'node:child_process'
import {copyFileSync,mkdtempSync,writeFileSync,readFileSync,readdirSync,rmSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {parseLrc,estimate,reading,applyTiming} from './lyrics.mjs'
import {compare,probe,reference,seedArgs} from './audio.mjs'
import {unzipSync} from 'fflate'
import {edit} from './master.mjs'
import {init,project,validateRanges} from './project.mjs'

const clip=resolve('哈基米配音/活泼/01-打招呼.wav')
const json=path=>JSON.parse(readFileSync(path,'utf8'))
function work(t) {
  const dir=mkdtempSync(join(tmpdir(),'演唱检查 '))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  return dir
}
test('mixed JSON, repeated LRC stamps, offset, break and end credits',()=>{
  const data=parseLrc('\ufeff{"t":0,"c":[]}\n[offset:+50]\n[00:01.52][00:10.010]你好\n[00:05.2]\n[00:14.321]吉他 : 人名\n[00:14.910]SP：出版')
  assert.deepEqual(data.lines,[{startMs:1470,endMs:5150,text:'你好'},{startMs:9960,endMs:14271,text:'你好'}])
  assert.deepEqual([data.credits,data.gaps,data.metadata],[2,1,1])
  assert.throws(()=>parseLrc('[00:01]你好\n[00:01]重复'))
})
test('bilingual captions keep original text with mapped mouth cues',()=>{
  const r=reading('嗨, Hello!',{Hello:'哈喽'})
  assert.equal(r.spoken,'嗨哈喽')
  assert.equal(r.caption.map(c=>c.text).join(''),'嗨, Hello!')
  assert.equal(r.caption.reduce((n,c)=>n+c.count,0),3)
  assert.deepEqual(reading('Hi').missing,['Hi'])
})
test('silence closes mouth, sustained vowels and gaps remain',()=>{
  const pcm=new Int16Array(24000*5)
  assert.deepEqual(estimate(pcm,'你'),[])
  pcm.fill(3000,2400,48000);pcm.fill(2000,72000,110400)
  assert.deepEqual(estimate(pcm,'你好'),[{char:'你',startMs:100,endMs:2000},{char:'好',startMs:3000,endMs:4600}])
})
test('F0 diagnostics distinguish a shifted test tone and a level change',()=>{
  const tone=(f,a)=>Int16Array.from({length:24000},(_,i)=>a*Math.sin(Math.PI*2*f*i/24000))
  const x=tone(300,5000)
  assert.ok(compare(x,tone(300,3500)).medianAbsCents<2)
  assert.ok(Math.abs(compare(x,tone(300*2**(1/12),5000)).medianAbsCents-100)<3)
  assert.throws(()=>compare(x,new Int16Array(x.length)),/静音/)
})
test('explicit pitch lock and local target',()=>{
  const args=seedArgs('dry.wav','out',30)
  const option=key=>args[args.indexOf('--'+key)+1]
  assert.equal(option('target'),reference)
  assert.equal(option('f0-condition'),'True')
  assert.equal(option('auto-f0-adjust'),'False')
  assert.equal(option('semi-tone-shift'),'0')
  assert.equal(option('length-adjust'),'1.0')
  assert.equal(probe(reference).seconds,4)
})
test('finish actual 24 kHz speech with stereo bed, check studio timeline and master sample count',t=>{
  const dir=work(t)
  const bed=join(dir,'bed.wav')
  execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','anullsrc=r=48000:cl=stereo','-t','1.96',bed])
  writeFileSync(join(dir,'test.lrc'),'[00:00.00]嗨，我是哈基米！\n[00:01.960]混音：测试')
  execFileSync(process.execPath,['singing/cli.mjs','finish',dir,'--vocal',clip,'--bed',bed,'--converted',clip,'--out',dir],
    {env:{...process.env,SENSEVOICE_DIR:''}})
  const out=join(dir,readdirSync(dir).find(f=>f.startsWith('finish-')))
  const master=probe(join(out,'mix.wav'))
  assert.equal(master.channels,2)
  assert.equal(master.samples,86436)
  assert.equal(master.codec,'pcm_s24le')
  const report=json(join(out,'report.json'))
  assert.equal(report.score.medianAbsCents,0)
  assert.equal(report.score.gain,1)
  const plan=json(join(out,'studio/timeline.json'))
  assert.equal(plan.lines.length,1)
  assert.equal(plan.lines[0].syllables.length,6)
  assert.match(readFileSync(join(out,'captions.srt'),'utf8'),/哈基米/)
})
test('no audio and mismatched versions stop safely',t=>{
  const dir=work(t)
  const fail=(...args)=>spawnSync(process.execPath,['singing/cli.mjs',...args,'--out',dir],{encoding:'utf8'})
  assert.match(fail('run',dir).stderr,/未找到/)
  assert.match(fail('finish',dir,'--vocal',clip,'--converted',reference).stderr,/120 ms/)
})
test('model process contract only, using a local test double for both CLIs',t=>{
  const dir=work(t)
  const fake=join(dir,'test-model')
  writeFileSync(join(dir,'inference.py'),'')
  writeFileSync(fake,[
    '#!/usr/bin/env node',
    "const fs=require('node:fs'),p=require('node:path'),a=process.argv.slice(2)",
    "if(process.env.HF_ENDPOINT!=='https://hf-mirror.com'||process.env.HF_HUB_DISABLE_XET!=='1'||process.env.HF_HUB_DISABLE_IMPLICIT_TOKEN!=='1'||process.env.HF_TOKEN||process.env.HF_TOKEN_PATH||process.env.HUGGING_FACE_HUB_TOKEN)process.exit(3)",
    "const val=k=>a[a.indexOf(k)+1]",
    "if(a[0]==='-c')console.log(JSON.stringify({torch:'test',mps:false}))",
    "else if(a[0]==='-m' && a[1]==='demucs' && val('--two-stems')==='vocals'){",
    "  const d=p.join(val('-o'),val('-n'),p.parse(a.at(-1)).name);fs.mkdirSync(d,{recursive:true})",
    "  for(const f of ['vocals.wav','no_vocals.wav'])fs.copyFileSync(a.at(-1),p.join(d,f))",
    "}else if(a[0]==='inference.py' && val('--f0-condition')==='True' && val('--auto-f0-adjust')==='False'){",
    "  fs.mkdirSync(val('--output'));fs.copyFileSync(val('--source'),p.join(val('--output'),'vc_test.wav'))",
    "}else process.exit(2)"
  ].join('\n'),{mode:0o755})
  execFileSync(process.execPath,['singing/cli.mjs','run',dir,'--audio',clip,'--out',dir],
    {env:{...process.env,SEED_VC_DIR:dir,SING_PYTHON:fake,SING_HF_ENDPOINT:'',HF_ENDPOINT:'https://example.invalid',
      HF_TOKEN:'test-only',HF_TOKEN_PATH:'/dummy',HUGGING_FACE_HUB_TOKEN:'test-only'}})
  const out=join(dir,readdirSync(dir).find(f=>f.startsWith('run-')))
  assert.equal(json(join(out,'report.json')).conversion.semitones,0)
  assert.equal(probe(join(out,'mix.wav')).samples,86436)
  const config=join(dir,'cover.json')
  writeFileSync(config,JSON.stringify({vocal:clip,reference:clip,out:'.',lyrics:'not-needed.lrc'}))
  execFileSync(process.execPath,[resolve('singing/cli.mjs'),'convert',config],
    {cwd:dir,env:{...process.env,SEED_VC_DIR:dir,SING_PYTHON:fake,SING_HF_ENDPOINT:''}})
  const converted=join(dir,readdirSync(dir).find(f=>f.startsWith('convert-')))
  assert.equal(probe(join(converted,'aligned.wav')).samples,86436)
  assert.equal(json(join(converted,'remix.json')).converted,join(converted,'aligned.wav'))
  assert.ok(!readdirSync(converted).some(f=>/studio|mix\.wav|timeline|mp4/.test(f)))

})
test('time-coded song keeps per-syllable marks and rejects edits to text, duration or order',()=>{
  const lyrics=parseLrc('[00:01.50]你好\n[00:04.000]')
  const a={char:'你',startMs:0,endMs:1500}
  const b={char:'好',startMs:1600,endMs:2400}
  const item={startMs:1500,endMs:4000,syllables:[a,b]}
  const apply=patch=>applyTiming(lyrics,{},{lines:[{...item,...patch}]})
  assert.deepEqual(apply({}).lines[0].syllables,[a,b])
  for(const patch of [{startMs:1400},{endMs:4500},{syllables:[b,a]},
    {syllables:[a,{...b,startMs:1400}]},{syllables:[a,{...b,endMs:2600}]},
    {syllables:[a,{...b,char:'啊'}]}])assert.throws(()=>apply(patch),/逐字标注/)
})

test('project paths, reference choice, invalid configuration and range guards',t=>{
  const dir=work(t),file=init(dir)
  assert.throws(()=>init(dir),/EEXIST/)
  assert.equal(project(file).audio,join(dir,'song.wav'))
  const load=opts=>{
    writeFileSync(file,JSON.stringify({vocal:'dry.wav',reference:'custom.wav',...opts}))
    return project(file)
  }
  const p=load({steps:17})
  assert.ok(seedArgs('x','y',p.steps,p.reference).includes(join(dir,'custom.wav')))
  for(const bad of [{audio:clip},{steps:0},{edit:[]},{render:true},{edits:[{}]},{advanceMs:200}]){
    assert.throws(()=>load(bad))
  }
  assert.throws(()=>validateRanges(load({preview:[[0,1001]]}),44100),/越界/)
  assert.throws(()=>validateRanges(load({edits:[{range:[5,9],mute:true}]}),44100),/淡化/)
})
test('local edits preserve all samples outside their windows',()=>{
  const y=new Float32Array(44100).fill(.5)
  edit(y,[{range:[100,200],mute:true},{range:[500,600],file:clip,offsetMs:300,fadeMs:5}])
  assert.equal(y[4410],.5)
  assert.equal(y[6500],0)
  assert.ok(y.slice(22050,26460).some(x=>x!==.5))
  for(const part of [y.slice(0,4410),y.slice(8820,22050),y.slice(26460)])assert.ok(part.every(x=>x===.5))
})
test('GPU handoff excludes backing and metadata, resume and remix preserve audio',t=>{
  const dir=work(t),file=join(dir,'test.json')
  const run=(mode,path)=>{
    execFileSync(process.execPath,['singing/cli.mjs',mode,path],{env:{...process.env,SING_PYTHON:'missing'}})
  }
  writeFileSync(file,JSON.stringify({vocal:clip,bed:clip,reference:clip,out:'.',advanceMs:8,
    edits:[{range:[300,450],gainDb:-3}],preview:[[100,450],[800,1000]]}))
  run('pack',file)
  const pack=join(dir,readdirSync(dir).find(s=>s.startsWith('pack-')))
  const zip=unzipSync(readFileSync(join(pack,'Hajimi-Input.zip')))
  assert.deepEqual(Object.keys(zip).sort(),['kimi.wav','vocals.flac'])
  copyFileSync(clip,join(pack,'Hajimi-Vocal.wav'))
  run('build',join(pack,'resume.json'))
  const first=readdirSync(dir).find(s=>s.startsWith('build-'))
  const out=join(dir,first)
  for(const name of ['mix.wav','mix.flac','vocal.flac'])assert.equal(probe(join(out,name)).samples,86436)
  assert.equal(probe(join(out,'mix.mp3')).codec,'mp3')
  assert.ok(Math.abs(probe(join(out,'preview.mp3')).seconds-.55)<.08)
  assert.equal(json(join(out,'report.json')).mastering.advanceSamples,353)
  run('build',join(out,'remix.json'))
  const second=readdirSync(dir).find(s=>s.startsWith('build-')&&s!==first)
  assert.ok(readFileSync(join(out,'mix.wav')).equals(readFileSync(join(dir,second,'mix.wav'))))
})
test('independent audio project retains unmapped lyrics without a video project',t=>{
  const dir=work(t),file=join(dir,'project.json')
  writeFileSync(join(dir,'test.lrc'),'[00:00.00]Hello\n[00:00.70]哈基米')
  writeFileSync(file,JSON.stringify({vocal:clip,converted:clip,out:'.',balance:false,lyrics:'test.lrc'}))
  execFileSync(process.execPath,[resolve('singing/cli.mjs'),'build',file],{cwd:dir,env:{...process.env,SING_PYTHON:'missing'}})
  const out=join(dir,readdirSync(dir).find(s=>s.startsWith('build-')))
  assert.equal(probe(join(out,'mix.wav')).channels,2)
  assert.equal(probe(join(out,'vocal.wav')).channels,1)
  assert.equal(json(join(out,'timeline.json')).lines[0].timing,'none')
  assert.match(readFileSync(join(out,'captions.srt'),'utf8'),/Hello/)
  assert.ok(!readdirSync(out).some(name=>/studio|cover|mp4/.test(name)))
})
