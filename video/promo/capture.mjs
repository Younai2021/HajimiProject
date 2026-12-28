import { launch,viewer,controls } from '../capture/browser.mjs'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { renameSync, rmSync } from 'node:fs'
import { cached, fingerprint } from './cache.mjs'

const actions={
  tail_swing:'tail:slow',tail_flick:'tail:flick',tail_lift:'tail:lift',
  wave:'action:wave',bow:'action:bow',walk:'action:walk',idle:'action:idle',
  sleeves:'garment:sleeves',socks:'garment:socks',shoes:'garment:shoes',
  front:'view:0',side:'view:1',back:'view:2'
}
async function perform(c,action){
  const [channel,value]=(actions[action]??action).split(':')
  if(!value||!/^[\p{L}\d_-]+$/u.test(value))throw Error('未知网页动作 '+action)
  const panel={garment:'outfit',tail:'motion',action:'motion',ear:'motion',mood:'mood'}[channel]
  if(!panel && channel!=='view' && channel!=='clip')throw Error('未知网页控件 '+channel)
  const selector='[data-'+channel+'="'+value+'"]'
  if(channel==='clip'){
    if(await c.page.locator('#library-panel').isHidden())await c.key('l')
    const group=await c.page.locator(selector).getAttribute('data-group',{timeout:2000})
    const index=await c.page.locator('#clip-groups button').evaluateAll((buttons,group)=>
      buttons.findIndex(b=>b.dataset.group===group||b.textContent.trim().startsWith(group)),group)
    if(index>=0)await c.click('#clip-groups button:nth-child('+(index+1)+')')
    await c.page.locator(selector).evaluate(el=>el.scrollIntoView({block:'center'}))
  }else if(panel){
    if(await c.page.locator('#'+panel).getAttribute('aria-expanded')!=='true')await c.click('#'+panel)
    if(channel==='mood'){
      const i=await c.page.locator('[data-mood]').evaluateAll((els,v)=>els.findIndex(el=>el.dataset.mood===v),value)
      if(i<0)throw Error('未知表情 '+value)
      await c.click('.mood-groups button:nth-child('+(i<7?1:i<18?2:3)+')')
    }
  }
  await c.click(selector)
}

// Drive only the local, clothed viewer. Frames advance on the viewer clock, never wall time.
export async function capture(html,file,frames,steps,clean=false){
  const events=steps.map(s=>typeof s==='string'?{frame:0,action:s}:{...s,frame:Math.ceil((s.atMs??0)*.06)})
  for(const e of events)if(!Number.isInteger(e.frame)||e.frame<0||e.frame>=frames)throw Error('网页操作超出片段')
  await cached(file,[fingerprint(html),frames,events,clean,fingerprint(new URL(import.meta.url)),fingerprint('video/capture/browser.mjs')],async()=>{
    const browser=await launch(),temp=file+'.tmp.mp4'
    try{
      const {page,step,grab}=await viewer(browser,html)
      const c=await controls(page)
      // Some local snapshots initially open on their model inspection tab.
      // Select the clothed viewer before advancing the clock or taking a frame.
      if(await page.locator('body.inspecting').count())await c.click('#preview')
      await c.click('#look')
      await c.visible(!clean)
      for(let i=0;i<8;i++)await step()
      const ff=spawn('ffmpeg',['-v','error','-y','-f','image2pipe','-framerate','60','-c:v','mjpeg','-i','pipe:0',
        '-pix_fmt','yuv420p','-c:v','libx264','-crf','14',temp],{stdio:['pipe','inherit','inherit']})
      const end=once(ff,'close')
      let failure
      ff.stdin.on('error',e=>{failure=e})
      try{
        for(let f=0;f<frames;f++){
          for(const e of events)if(e.frame===f){
            if(clean)await c.mode('clean',false)
            await perform(c,e.action)
            if(clean)await c.mode('clean')
          }
          await step()
          const jpeg=await grab()
          if(failure)throw failure
          if(!ff.stdin.write(jpeg))await once(ff.stdin,'drain')
        }
        ff.stdin.end()
        if((await end)[0])throw Error('网页录制编码失败')
        renameSync(temp,file)
      }finally{if(ff.exitCode===null)ff.kill()}
    }finally{await browser.close();rmSync(temp,{force:true})}
  })
  return file
}
