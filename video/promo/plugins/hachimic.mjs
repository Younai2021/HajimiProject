// Local plugin. Neither the compositor nor the speech sampler imports the studio.
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { align as recognize } from './sensevoice.mjs'

export function align(takes){
  const home=process.env.VOICE_HOME || join(homedir(),'Library/Application Support/HachiMic')
  return recognize(takes,{
    python:process.env.ALIGN_PYTHON||join(home,'runtime/bin/python3'),
    model:process.env.SENSEVOICE_DIR||process.env.VOICE_ASR_DIR||join(home,'models/asr')
  })
}

export function synthesize({text,voice='kimi',speed=1,seed=13}){
  const bin=process.env.HACHIMIC_CLI||resolve('../HachiMic/voice')
  function call(args,input){
    const result=spawnSync(bin,[...args,'--json'],{input,encoding:'utf8',timeout:300000})
    if(result.error)throw Error('检查 HACHIMIC_CLI。'+result.error.message)
    let data
    try{data=JSON.parse(result.stdout)}catch{throw Error('HachiMic 未返回 JSON。'+result.stderr.slice(-300))}
    if(result.status!==0||data.error)throw Error(data.error||'HachiMic 命令失败')
    return data
  }
  const status=call(['start'])
  if(!status.tts || !status.voices?.some(v=>v.id===voice))throw Error('HachiMic 未就绪或音色不存在')
  if(voice==='kimi' && status.preset_source!=='bundled')throw Error('未找到随附的哈基米音色，请检查工作室绑定。')
  const temp=mkdtempSync(join(tmpdir(),'hajimi-voice-'))
  try{
    const file=join(temp,'speech.wav')
    const result=call(['say','--voice',voice,'--text-file','-','--speed',String(speed),
      '--seed',String(seed),'--out',file],text)
    if(result.warnings?.length)console.warn('HachiMic',result.warnings)
    return {wav:readFileSync(file)}
  }finally{rmSync(temp,{recursive:true,force:true})}
}
