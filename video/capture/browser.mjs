import {loadImage} from '@napi-rs/canvas'
import {createRequire} from 'node:module'
import {homedir} from 'node:os'
import {readdirSync,existsSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
const require=createRequire(import.meta.url)
export async function launch(){
  const cache=homedir()+'/.npm/_npx'
  const paths=[process.env.PLAYWRIGHT_CORE,'playwright-core',...(!existsSync(cache)?[]:readdirSync(cache).map(d=>cache+'/'+d+'/node_modules/playwright-core'))]
  for(const path of paths.filter(Boolean)){
    let driver
    try{driver=require(path)}catch{continue}
    if(!process.env.CHROME && !existsSync(driver.chromium.executablePath()))continue
    return driver.chromium.launch({executablePath:process.env.CHROME,headless:true,args:['--single-process','--disable-gpu','--disable-gpu-compositing','--disable-accelerated-2d-canvas','--use-angle=swiftshader-webgl','--disable-background-timer-throttling','--force-color-profile=srgb']})
  }
  throw Error('Set PLAYWRIGHT_CORE to an installed playwright-core and CHROME to a Chromium executable')
}

// Install before the viewer registers its first RAF. Each frame advances the actual page once.
function clock(){
  let now=0,serial=0,seed=1234
  const queue=new Map(),images=new Set()
  Math.random=()=> (seed=seed*16807%2147483647)/2147483647
  performance.now=()=>now
  window.requestAnimationFrame=fn=>{queue.set(++serial,fn);return serial}
  window.cancelAnimationFrame=id=>queue.delete(id)
  const prop=Object.getOwnPropertyDescriptor(HTMLImageElement.prototype,'src')
  Object.defineProperty(HTMLImageElement.prototype,'src',{...prop,set(value){images.add(this);prop.set.call(this,value)}})
  window.readyArt=async()=>{
    await document.fonts.ready
    for(const image of images)if(image.src)await image.decode()
  }
  window.step=()=>{
    now+=1000/60
    const current=[...queue]
    if(!current.length)throw Error('no RAF')
    for(const [id,callback] of current)if(queue.delete(id))callback(now)
    for(const animation of document.getAnimations()){
      if(animation.playState==='finished')continue
      if(animation.playState!=='paused'){animation.pause();animation.currentTime=0}
      animation.currentTime+=1000/60
      if(animation.currentTime>=animation.effect.getComputedTiming().endTime)animation.finish()
    }
    const $=s=>document.querySelector(s)
    const checked=(s,key='pressed')=>$(s)?.getAttribute('aria-'+key)==='true'
    if(document.body.matches('.inspecting,.archive')||!$('#body-tools').hidden||checked('#body-preview')||
       checked('#body-mode')||checked('#interaction-mode')||!$('#voice-audio').paused||
       ['#body-mode','#body-preview','#body-tools'].some(s=>$(s).getClientRects().length)||
       document.body.innerText.includes('素体')||!$('#gallery').hidden||$('#scene').getContext('webgl2').isContextLost())
      throw Error('Unsafe viewer state')
    return {
      outfit:['sleeves','socks','shoes'].map(k=>+checked('[data-garment="'+k+'"]','checked')).join(''),
      mood:$('[data-mood][aria-pressed=true]')?.dataset.mood,
      view:$('[data-view][aria-pressed=true]')?.dataset.view,
      library:!$('#library-panel').hidden,clip:$('[data-clip][aria-pressed=true]')?.dataset.clip,
      playing:$('#library-panel').matches('.playing'),seek:+$('#clip-seek').value,
      speed:$('#clip-speed').value,menu:!$('#expressions').hidden,switches:!$('#outfit-panel').hidden
    }
  }
}
export async function viewer(browser,html='dist/Hajimi.html'){
  const page=await browser.newPage({viewport:{width:1024,height:576},deviceScaleFactor:1.875,offline:true,reducedMotion:'no-preference'})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,200))})
  await page.addInitScript(clock)
  await page.goto(pathToFileURL(resolve(html)).href,{timeout:90000})
  assert.deepEqual(errors,[])
  await page.addStyleTag({content:`
    #body-mode,#body-preview,#body-tools,#notice,.hint {display:none!important}
    #library-close {margin-left:auto}
    .clean #studio > :not(#scene){visibility:hidden!important}
    .focus #angles,.focus .scale-wrap,.focus #shots{visibility:hidden!important}
  `})
  await page.evaluate(()=>window.readyArt())
  const gl=await page.evaluate(()=>{
    const canvas=document.querySelector('#scene'),gl=canvas.getContext('webgl2')
    return [canvas.width,canvas.height,gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)]
  })
  console.log('WebGL',gl)
  async function step(){
    assert.deepEqual(errors,[])
    return page.evaluate(()=>window.step())
  }
  let first=true
  async function grab(){
    const jpeg=await page.screenshot({type:'jpeg',quality:98,scale:'device',timeout:90000})
    if(first){
      const image=await loadImage(jpeg)
      assert.deepEqual([image.width,image.height],[1920,1080])
      console.log('First JPEG',image.width,image.height)
      first=false
    }
    return jpeg
  }
  return {page,step,grab,gl}
}

export async function controls(page){
  await page.evaluate(()=>{
    // Cursor is just a recording aid, driven solely by real pointer events.
    const cursor=document.createElement('div')
    cursor.id='capture-pointer'
    cursor.style.cssText='position:fixed;pointer-events:none;z-index:500;top:0;left:0;visibility:hidden;filter:drop-shadow(0 2px 3px #17113390)'
    cursor.innerHTML='<svg width="26" height="32" viewBox="0 0 26 32"><path d="M2 2L23 17L14 18L19 27L14 30L9 20L2 26Z" fill="#fff" stroke="#352B5B" stroke-width="1.7" stroke-linejoin="round"/></svg>'
    document.body.append(cursor)
    for(const type of ['pointermove','pointerdown','pointerup'])window.addEventListener(type,e=>{
      cursor.style.transform='translate('+(e.clientX-2)+'px,'+(e.clientY-2)+'px)'
      cursor.querySelector('path').setAttribute('fill',e.buttons?'#F5D06B':'white')
    },true)
  })
  await page.addStyleTag({content:`
    .focus header,.focus #shots,.focus #angles,.focus .scale-wrap,.focus #dock {display:none!important}
    .focus .bottom{bottom:23px}
    .focus.detail .bottom{left:auto;right:25px;bottom:50%;transform:translateY(50%)}
    .focus.detail #expressions{width:350px}
    .focus.detail #dock{display:flex!important;padding:5px}
    .focus.detail #dock > :not(#mood){display:none!important}
    .focus.detail #dock #mood{height:36px}
    .focus.detail #expressions[hidden] ~ #dock {position:relative;top:124px}
  `})
  const point=async selector=>page.evaluate(selector=>{
    const el=document.querySelector(selector)
    if(!el||!el.offsetWidth||el.disabled)throw Error('Unavailable: '+selector)
    const {x,y,width,height}=el.getBoundingClientRect()
    const p=[x+width/2,y+height/2]
    if(!el.contains(document.elementFromPoint(...p)))throw Error('Occluded: '+selector)
    return p
  },selector)
  const click=async selector=>page.mouse.click(...await point(selector))
  const visible=on=>page.evaluate(on=>document.querySelector('#capture-pointer').style.visibility=on?'visible':'hidden',on)
  const mode=(name,on=true)=>page.evaluate(([name,on])=>document.body.classList.toggle(name,on),[name,on])
  const key=name=>page.keyboard.press(name)
  const mouse=page.mouse
  const glide=async(a,b,t)=>{
    const u=t*t*(3-2*t)
    await mouse.move(...a.map((v,i)=>v+(b[i]-v)*u))
  }
  await click('#night')
  return {mouse,point,click,visible,mode,key,glide,page}
}
