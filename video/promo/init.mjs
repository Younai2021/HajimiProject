import { mkdirSync,readFileSync,writeFileSync } from 'node:fs'
import { dirname,join,relative,resolve } from 'node:path'

export function init(template,filename){
  if(!['update','feature','explain'].includes(template))throw Error('请选择 update、feature 或 explain')
  const path=resolve(filename??join('video/projects',template+'.json'))
  const dir=dirname(path),examples=resolve('video/promo/examples')
  const project=JSON.parse(readFileSync(join(examples,template+'.json')))
  for(const s of project.scenes){
    if(s.source&&!s.source.startsWith('@'))s.source=relative(dir,resolve(examples,s.source))
  }
  mkdirSync(dir,{recursive:true})
  writeFileSync(path,JSON.stringify(project,null,2)+'\n',{flag:'wx'})
  console.log('已新建',path)
}
