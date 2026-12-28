// Input paths are normalized takes, never the background or music mix.
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

export function align(takes,{python=process.env.ALIGN_PYTHON,model=process.env.SENSEVOICE_DIR}={}){
  if(!model)throw Error('缺少逐字标注。请提供 syllables，设置 SENSEVOICE_DIR，或选择已安装听写模型的 aligner。')
  const script=fileURLToPath(new URL('../../lipsync/align.py',import.meta.url))
  return JSON.parse(execFileSync(python||'python3',['-B',script],{
    input:JSON.stringify({model,takes}),maxBuffer:16*1024*1024
  }))
}
