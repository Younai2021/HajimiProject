import {readFile} from 'node:fs/promises'
export const site='dist/publish/site/'
export const page=()=>readFile(site+'index.html','utf8')
export async function viewerBundle(){
  const name=(await page()).match(/viewer-[a-f0-9]{16}\.js/)[0]
  return readFile(site+name,'utf8')
}
