// Package a signed local build without launching Finder or changing its preferences.
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {mkdtemp,readFile,readlink,rename,rm,writeFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {createCanvas,loadImage} from '@napi-rs/canvas'

const {version}=JSON.parse(await readFile('package.json','utf8'))
const app=resolve('dist/Hajimi.app')
const name='Hajimi-macOS-arm64.dmg'
const run=(cmd,...args)=>execFileSync(cmd,args,{encoding:'utf8'}).trim()
if(run('plutil','-extract','CFBundleShortVersionString','raw',app+'/Contents/Info.plist')!==version)
  throw Error('Build Hajimi.app for '+version+' first')
run('lipo','-verify_arch','arm64',app+'/Contents/MacOS/Hajimi')
run('codesign','--verify','--strict',app)

const width=700,height=396
async function backdrop(dir,scale){
  const image=dir+'/art-'+scale+'.png'
  run('sips','-s','format','png','--resampleHeight',String(height*scale),'hajimi card/front.jpg','--out',image)
  const art=await loadImage(image)
  const c=createCanvas(width*scale,height*scale),g=c.getContext('2d')
  g.scale(scale,scale)
  const sky=g.createLinearGradient(0,0,width,height)
  sky.addColorStop(0,'#dbe5ff');sky.addColorStop(.5,'#f7f5ff');sky.addColorStop(1,'#f9e2ff')
  g.fillStyle=sky;g.fillRect(0,0,width,height)
  const haze=g.createRadialGradient(125,195,60,125,195,238)
  haze.addColorStop(0,'white');haze.addColorStop(1,'#ffffff00')
  g.fillStyle=haze;g.fillRect(0,0,width,height)
  g.strokeStyle='#ffffffbc'
  for(const angle of [-.32,.36]){
    g.beginPath();g.ellipse(254,211,504,198,angle,0,Math.PI*2);g.stroke()
  }
  function star(x,y,r,color){
    g.fillStyle=color;g.beginPath();g.moveTo(x,y-r)
    for(const [dx,dy] of [[r,0],[0,r],[-r,0],[0,-r]])g.quadraticCurveTo(x,y,x+dx,y+dy)
    g.fill()
  }
  for(const [x,y,r] of [[22,70,9],[234,55,12],[252,80,4],[630,63,13],[612,47,5],[665,297,9],[268,318,9],[214,352,5],[45,334,7]])
    star(x,y,r,'#fff')
  g.globalCompositeOperation='multiply'
  g.drawImage(art,17,0,art.width/scale,height)
  g.globalCompositeOperation='source-over'
  const center=462
  g.textAlign='center'
  g.font='bold 39px "Avenir Next", Helvetica, sans-serif'
  g.fillStyle='#393361';g.fillText('Hajimi',center,77)
  g.font='14px "Hiragino Sans GB", sans-serif'
  g.fillStyle='#615b85';g.fillText('将 Hajimi 拖入「应用程序」文件夹',center,109)
  g.font='13px "Helvetica Neue", sans-serif'
  g.fillText('Drag Hajimi to Applications',center,130)
  g.lineCap='round';g.lineJoin='round';g.lineWidth=5;g.strokeStyle='#8163dc'
  g.beginPath();g.moveTo(center-28,213);g.lineTo(center+28,213)
  g.moveTo(center+15,200);g.lineTo(center+28,213);g.lineTo(center+15,226);g.stroke()
  star(center-18,196,7,'#ad91ee');star(center+1,231,4,'#ad91ee')
  g.fillStyle='#676083';g.font='500 13px "Helvetica Neue", sans-serif'
  g.fillText('v'+version+'     ·     macOS 13+     ·     Apple Silicon',center,352)
  return c.toBuffer('image/png')
}

const dir=await mkdtemp(resolve('dist/.installer-'))
try{
  const background=dir+'/background.png'
  await writeFile(background,await backdrop(dir,1))
  await writeFile(dir+'/background@2x.png',await backdrop(dir,2))
  const settings={
    title:'Hajimi '+version,background,icon:app+'/Contents/Resources/Hajimi.icns',format:'UDZO','icon-size':108,
    window:{position:{x:150,y:160},size:{width,height}},
    contents:[{path:app,x:348,y:213},{path:'/Applications',type:'link',x:576,y:213}]
  }
  await writeFile(dir+'/settings.json',JSON.stringify(settings))
  const dmg=dir+'/'+name
  execFileSync('dmgbuild',['-s',dir+'/settings.json',settings.title,dmg],{stdio:'inherit'})
  run('hdiutil','verify',dmg)
  const mount=dir+'/mount'
  run('hdiutil','attach','-readonly','-nobrowse','-noautoopen','-mountpoint',mount,dmg)
  try{
    run('codesign','--verify','--strict',mount+'/Hajimi.app')
    run('cmp',app+'/Contents/Resources/Hajimi.html',mount+'/Hajimi.app/Contents/Resources/Hajimi.html')
    if(await readlink(mount+'/Applications')!=='/Applications')throw Error('Missing Applications link')
  }finally{run('hdiutil','detach',mount)}
  const checksum=createHash('sha256').update(await readFile(dmg)).digest('hex')
  await rename(dmg,'dist/'+name)
  await writeFile('dist/SHA256SUMS',checksum+'  '+name+'\n')
  console.log('Verified',name,checksum)
}finally{await rm(dir,{recursive:true,force:true})}
