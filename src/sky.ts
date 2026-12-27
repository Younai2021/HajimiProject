const sky=document.createElement('canvas'),lights=document.createElement('canvas')
document.querySelector('#sky')!.append(sky,lights)

// Only the transparent stars move. Keep the gradient, haze and orbit lines
// cached at full resolution, and let the viewer own pause and visibility.
let elapsed=0,shown=0
let redraw:((time:number)=>void)|undefined
export function animateSky(dt:number){
  elapsed+=dt
  if(elapsed-shown<1/30-.001)return
  shown=elapsed
  redraw?.(shown)
}

function prepare(canvas:HTMLCanvasElement,w:number,h:number,dpr:number){
  canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr)
  const c=canvas.getContext('2d')!
  c.scale(canvas.width/w,canvas.height/h)
  return c
}
function glow(c:CanvasRenderingContext2D,x:number,y:number,rw:number,rh:number,col:string){
  c.save();c.translate(x,y);c.scale(rw,rh)
  const g=c.createRadialGradient(0,0,0,0,0,1)
  g.addColorStop(0,col);g.addColorStop(1,col.slice(0,7)+'00')
  c.fillStyle=g
  c.fillRect(-1,-1,2,2);c.restore()
}
const accents=[[.214,.33,.013],[.817,.29,.017],[.774,.72,.009],[.168,.642,.01]]

export function paintSky(w:number,h:number,dpr:number,night:boolean,canvas=sky){
  const base=prepare(canvas,w,h,dpr)
  let seed=53
  const random=()=> (seed=seed*16807%2147483647)/2147483647
  const g=base.createLinearGradient(0,0,w*.24,h)
  g.addColorStop(0,night?'#171938':'#c5dcff')
  g.addColorStop(.56,night?'#333263':'#dedbff')
  g.addColorStop(1,night?'#674483':'#ffebfb')
  base.fillStyle=g
  base.fillRect(0,0,w,h)
  glow(base,w*.75,h*.09,w*.53,h*.95,night?'#66399377':'#ebccffe3')
  glow(base,0,h*.66,w*.57,h*.6,night?'#4f8ccb7d':'#c6f4ffef')
  glow(base,w*.56,h*.58,w*.47,h*.75,night?'#a99aee77':'#fffffff6')
  glow(base,w*.97,h*.67,w*.45,h*.62,night?'#b059bd47':'#ffcdeaab')
  for(let i=0;i<80;i++){
    const x=random()*w,y=h*(1.05-random()*.16+.075*Math.cos(x/w*13+2)),r=h*(.05+random()*.22)
    glow(base,x,y,r*1.85,r,night?'#c799ed0a':'#ffffff26')
  }
  // Preserve the seeded layout across theme changes, resizing and PNG export.
  const stars=Array.from({length:Math.ceil(w*h/5000)},(_,i)=>({
    x:random()*w,y:random()*h,cross:random()>.87,size:random(),phase:i*2.4
  }))
  const r=Math.min(w*.436,h*.666)
  const rings=[[-.41,1,.4],[.32,.95,.56],[-.28,.8,.806]].map(([tilt,a,b])=>{
    base.save();base.translate(w/2,h*.565);base.rotate(tilt)
    base.lineWidth=1.25;base.strokeStyle=night?'#fff3':'#ffffff9a'
    base.beginPath();base.ellipse(0,0,r*a,r*b,0,0,2*Math.PI);base.stroke()
    base.restore()
    const dots=Array.from({length:6},()=>({angle:random()*2*Math.PI,size:2+random()*2.4}))
    return {tilt,rx:r*a,ry:r*b,dots}
  })

  // A photo draws both layers directly into the export canvas at the last
  // visible time, without resizing or retargeting the live overlay.
  const c=canvas===sky?prepare(lights,w,h,dpr):base
  function spark(x:number,y:number,s:number){
    c.save();c.translate(x,y);c.scale(s*.77,s)
    c.beginPath();c.moveTo(0,-1)
    c.quadraticCurveTo(.07,-.06,1,0)
    c.quadraticCurveTo(.06,.07,0,1)
    c.quadraticCurveTo(-.07,.06,-1,0)
    c.quadraticCurveTo(-.06,-.07,0,-1)
    c.fill()
    c.restore()
  }
  function dot(x:number,y:number,s:number){
    c.beginPath();c.arc(x,y,s,0,2*Math.PI);c.fill()
  }
  function draw(t:number){
    if(canvas===sky)c.clearRect(0,0,w,h)
    c.fillStyle='#fff'
    for(const star of stars){
      const {size,phase}=star
      const drift=t*(.28+.16*size)
      const x=star.x+2.5*Math.sin(drift+phase),y=star.y+4*Math.cos(drift*.82+phase)
      const pulse=Math.sin(t*(.82+.45*size)+phase)
      c.globalAlpha=(star.cross ? .8 : .68)+.14*pulse
      if(star.cross)spark(x,y,(2+size*7)*(1+.08*pulse))
      else dot(x,y,.5+size*1.8)
    }
    c.globalAlpha=1
    for(const {tilt,rx,ry,dots} of rings){
      c.save();c.translate(w/2,h*.565);c.rotate(tilt)
      const shift=Math.min(.018,8/r)*Math.sin(.32*t+tilt*8)
      for(const {angle,size} of dots)dot(rx*Math.cos(angle+shift),ry*Math.sin(angle+shift),size)
      c.restore()
    }
    // Keep the larger glints clear of the figure on narrow screens.
    if(w/h>.92)for(const [x,y,s] of accents){
      const pulse=Math.sin(t*.94+x*23)
      const size=s*Math.min(w,h)*(1+.09*pulse)
      const cy=h*y+2*Math.sin(t*.42+y*19)
      glow(c,w*x,cy,size*3.7,size*3.7,'#ffffff87')
      spark(w*x,cy,size)
      spark(w*x+size*1.25,cy-size*1.15,size*.38)
    }
  }
  if(canvas===sky)redraw=draw
  draw(shown)
}
