import { readFileSync } from 'node:fs'
import { init } from './init.mjs'
import { studio } from './studio.mjs'
import { makeCovers } from './covers.mjs'
import { dirname, basename, extname, resolve } from 'node:path'
import { prepare } from './prepare.mjs'
import { compose } from './compose.mjs'

const [mode='render',path='video/promo/examples/demo.json',target,...more]=process.argv.slice(2)
if(mode==='init'&&!more.length){
  try{init(path,target)}catch(e){console.error(e.message);process.exitCode=1}
}else if(!['prepare','subtitles','render','covers'].includes(mode)||more.length){
  console.log('npm run studio -- init update|feature|explain [新项目.json]')
  console.log('npm run studio -- [prepare|subtitles|render|covers] [项目.json] [输出目录]')
  process.exitCode=mode==='--help'?0:1
}else{
  try{
    const out=resolve(target??'video/output/promo/'+basename(path,extname(path)))
    const project=JSON.parse(readFileSync(path))
    if(project.cover?.image)project.cover.image=resolve(dirname(resolve(path)),project.cover.image)
    if(mode!=='covers'){
      const plan=project.scenes?await studio(path,out,mode,project):await prepare(path,out)
      if(!project.scenes)await compose(plan,out,mode)
      console.log(mode,plan.frames+' 帧',out)
    }
    if(mode==='render'||mode==='covers'){
      await makeCovers(project,out,dirname(resolve(path)))
      console.log('封面 16:9、4:3、3:4',resolve(out,'covers.zip'))
    }
  }catch(error){
    console.error('制作失败',error.message)
    process.exitCode=1
  }
}
