import {parseArgs} from 'node:util'
import {resolve} from 'node:path'
import {pipeline,runProject} from './pipeline.mjs'
import {init} from './project.mjs'
import * as audio from './audio.mjs'

const usage = [
  'npm run sing -- init 歌曲目录',
  'npm run sing -- convert 项目.json  仅分轨与换声',
  'npm run sing -- pack 项目.json    生成 GPU 输入包和 resume.json',
  'npm run sing -- build 项目.json   本地制作或从已有干声继续',
  'npm run sing -- inspect 歌曲目录',
  'npm run sing -- run 歌曲目录 [--audio 完整歌曲 | --vocal 干声 [--bed 伴奏]] [--steps 30]',
  'npm run sing -- finish 歌曲目录 --vocal 原干声 --converted 已转换干声 [--bed 伴奏]',
  'npm run sing -- render 输出目录',
  'npm run sing -- doctor',
  '可选参数 --lyrics 歌词文件 --out 输出父目录。每次新建一个子目录。'
].join('\n')
const options=Object.fromEntries(['audio','vocal','bed','converted','lyrics','steps','out'].map(k=>[k,{type:'string'}]))
async function main(){
  const {positionals:[mode,folder,...extra],values:opt}=parseArgs({allowPositionals:true,options:{...options,help:{type:'boolean'}}})
  if(!mode||opt.help)return console.log(usage)
  if(mode==='doctor')return console.log({reference:audio.probe(audio.reference),runtime:audio.status(),mirror:audio.endpoint})
  if(!folder||extra.length)throw Error(usage)
  const dir=resolve(folder)
  if(mode==='render')return (await import('./studio.mjs')).render(dir)
  if(['init','convert','pack','build'].includes(mode)){
    if(Object.keys(opt).length)throw Error('请在项目 JSON 中指定参数')
    if(mode==='init')return console.log(init(dir))
    return runProject(dir,mode)
  }
  if(!['inspect','run','finish'].includes(mode))throw Error(usage)
  return pipeline(mode,dir,opt,async (...args)=>{
    const {makeStudio}=await import('./studio.mjs')
    const alignment=await makeStudio(...args)
    console.log('口型轨已检查，行数',alignment.lines,'采用逐字标注',alignment.timedLines,'按能量估计',alignment.estimatedLines)
  })
}
main().catch(e=>{console.error('演唱任务失败',e.message.slice(0,1200));process.exitCode=1})
