const sky=document.createElement('canvas')
document.querySelector('#sky')!.append(sky)
export function paintSky(w:number,h:number,dpr:number,night:boolean,canvas=sky){
  canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr)
  const c=canvas.getContext('2d')!
  c.scale(canvas.width/w,canvas.height/h)
  let seed=53
  const random=()=> (seed=seed*16807%2147483647)/2147483647
  const g=c.createLinearGradient(0,0,w*.24,h)
  g.addColorStop(0,night?'#171938':'#c5dcff')
  g.addColorStop(.56,night?'#333263':'#dedbff')
  g.addColorStop(1,night?'#674483':'#ffebfb')
  c.fillStyle=g
  c.fillRect(0,0,w,h)
  function glow(x:number,y:number,rw:number,rh:number,col:string){
    c.save();c.translate(x,y);c.scale(rw,rh)
    const g=c.createRadialGradient(0,0,0,0,0,1)
    g.addColorStop(0,col);g.addColorStop(1,col.slice(0,7)+'00')
    c.fillStyle=g
    c.fillRect(-1,-1,2,2);c.restore()
  }
  glow(w*.75,h*.09,w*.53,h*.95,night?'#66399377':'#ebccffe3')
  glow(0,h*.66,w*.57,h*.6,night?'#4f8ccb7d':'#c6f4ffef')
  glow(w*.56,h*.58,w*.47,h*.75,night?'#a99aee77':'#fffffff6')
  glow(w*.97,h*.67,w*.45,h*.62,night?'#b059bd47':'#ffcdeaab')
  for(let i=0;i<80;i++){
    const x=random()*w,y=h*(1.05-random()*.16+.075*Math.cos(x/w*13+2)),r=h*(.05+random()*.22)
    glow(x,y,r*1.85,r,night?'#c799ed0a':'#ffffff26')
  }
  function spark(x:number,y:number,s:number,col='#ffffff'){
    c.save();c.translate(x,y);c.scale(s*.77,s)
    c.fillStyle=col
    c.beginPath();c.moveTo(0,-1)
    for(let i=0;i<4;i++){
      c.quadraticCurveTo(.07,-.06,1,0)
      c.rotate(Math.PI/2)
    }
    c.fill()
    c.restore()
  }
  for(let i=0;i<w*h/5000;i++){
    const x=random()*w,y=random()*h,r=random()
    if(r>.87)spark(x,y,2+random()*7,'#ffffffcc')
    else {c.fillStyle='#ffffffaf';c.beginPath();c.arc(x,y,.5+random()*1.8,0,2*Math.PI);c.fill()}
  }
  const r=Math.min(w*.436,h*.666)
  for(const [tilt,a,b] of [[-.41,1,.4],[.32,.95,.56],[-.28,.8,.806]]){
    c.save();c.translate(w/2,h*.565);c.rotate(tilt)
    c.lineWidth=1.25;c.strokeStyle=night?'#fff3':'#ffffff9a'
    c.beginPath();c.ellipse(0,0,r*a,r*b,0,0,2*Math.PI);c.stroke()
    for(let i=0;i<6;i++){
      const arc=random()*Math.PI*2,x=r*a*Math.cos(arc),y=r*b*Math.sin(arc)
      c.fillStyle='#fff';c.beginPath();c.arc(x,y,2+random()*2.4,0,Math.PI*2);c.fill()
    }
    c.restore()
  }
  // The three coloured gems belong to the 3D scene. Leave only a few
  // white pinpoints away from the figure, especially on narrow screens.
  if(w/h>.92)for(const [x,y,s] of [[.214,.33,.013],[.817,.29,.017],[.774,.72,.009],[.168,.642,.01]]){
    const size=s*Math.min(w,h)
    glow(w*x,h*y,size*3.7,size*3.7,'#ffffff87')
    spark(w*x,h*y,size)
    spark(w*x+size*1.25,h*y-size*1.15,size*.38)
  }
}
