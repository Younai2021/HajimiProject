import { createCanvas } from '@napi-rs/canvas'

const gold='#FFDC86',cream='#FFF7E4',pink='#FF98C3'
const ease=x=>{const v=Math.max(0,Math.min(1,x));return v*v*(3-2*v)}
function star(c,x,y,r,color=gold){
  c.save();c.translate(x,y);c.beginPath();c.moveTo(0,-r)
  for(const [a,b] of [[.76,0],[0,1],[-.76,0],[0,-1]])c.quadraticCurveTo(0,0,a*r,b*r)
  c.fillStyle=color;c.fill();c.restore()
}
function text(c,str,x,y,h,fill,max,align='left',weight=800){
  c.font=weight+' '+h+'px "Avenir Next", "Hiragino Sans GB", "PingFang SC", sans-serif'
  c.fillStyle=fill;c.textAlign=align;c.textBaseline='middle'
  c.fillText(str,x,y,max)
}
function pill(c,label,x,y,max){
  c.save();c.font='800 30px "Avenir Next", "Hiragino Sans GB"'
  const w=Math.min(c.measureText(label).width+86,max)
  c.beginPath();c.roundRect(x,y,w,62,31);c.fillStyle='#17102BDE';c.fill()
  c.lineWidth=2;c.strokeStyle='#E7D9FF70';c.stroke()
  star(c,x+30,y+31,15);text(c,label,x+53,y+30,30,cream,w-72)
  c.restore()
}
function cat(c,x,y,r){
  c.save();c.translate(x,y);c.scale(r,r)
  c.beginPath();c.moveTo(-1,.12);c.lineTo(-.91,-1);c.lineTo(-.4,-.6)
  c.quadraticCurveTo(0,-.71,.4,-.6);c.lineTo(.91,-1);c.lineTo(1,.12)
  c.bezierCurveTo(1,1.18,-1,1.18,-1,.12)
  c.fillStyle='#8876F5';c.fill();star(c,-.26,.02,.42,cream);star(c,.39,-.26,.18,gold)
  c.restore()
}
export function ticker(width,height){
  const k=Math.min(width,height)/1080,canvas=createCanvas(width+Math.ceil(52*k),Math.ceil(55*k))
  const c=canvas.getContext('2d')
  const g=c.createLinearGradient(0,0,width,0)
  g.addColorStop(0,'#8A79FF');g.addColorStop(.72,'#ED76B3');g.addColorStop(1,gold)
  c.fillStyle=g;c.fillRect(0,0,width,5*k)
  c.translate(width,21*k);c.scale(k,k);c.rotate(-.14)
  c.fillStyle=gold;c.beginPath();c.ellipse(0,0,24,12,0,0,Math.PI*2);c.fill()
  c.beginPath();c.moveTo(-15,0);c.lineTo(-35,-12);c.lineTo(-35,12);c.fill()
  c.fillStyle='#301A45';c.beginPath();c.arc(12,-2,3,0,Math.PI*2);c.fill()
  return canvas.toBuffer('image/png')
}

export function* artwork(plan,box){
  const {scene:s,frames,windows,side}=plan
  const {width,height,k}=box,W=width/k,H=height/k
  const canvas=createCanvas(width,height),c=canvas.getContext('2d')
  c.scale(k,k)
  const card=['片头','结尾互动'].includes(s.template),notes=['技术讲解','更新清单'].includes(s.template)
  const items=s.items??[]
  for(let f=0;f<frames;f++){
    const intro=ease(f/20),offset=35*(1-intro)
    c.clearRect(0,0,W,H)
    c.save()
    if(!plan.background){
      for(let i=0;i<24;i++){
        const t=f*.038+i*2.17
        star(c,(.5+.48*Math.sin(i*63))*W,(.5+.43*Math.cos(i*4))*H+9*Math.sin(t),
          5+4*Math.sin(t),i%3?'#E5D9FFB0':gold)
      }
    }
    c.globalAlpha=.3+.7*intro
    if(card){
      const y=H*.47+offset
      cat(c,W/2,y-192,62*(.85+.15*intro))
      text(c,s.version?'HAJIMI     /     '+s.version:'H A J I M I',W/2,y-72,34,gold,W*.75,'center')
      text(c,s.title,W/2,y+52,Math.min(128,W*.097),cream,W*.88,'center')
      if(s.subtitle)text(c,s.subtitle,W/2,y+192,44,'#E0D6FF',W*.82,'center',600)
      for(const sign of [-1,1])star(c,W/2+sign*153,y-190,21+7*Math.sin(f*.11),pink)
    }else if(notes){
      const reserved=windows.length?(box.size+box.margin)/k:0
      const left=92+(side===1?reserved:0),w=W-184-reserved
      const top=H*.45-items.length*49-90
      text(c,s.template==='技术讲解'?'H A J I M I     /     TECH':'H A J I M I     /     UPDATE',left,top,27,gold,w)
      text(c,s.title,left,top+98+offset,80,cream,w)
      items.forEach((str,i)=>{
        const u=ease((f-i*Math.min(13,frames/(items.length+2)))/14)
        c.save();c.globalAlpha*=u;c.translate(left+25*(1-u),top+220+i*98)
        c.fillStyle='#17122DBD';c.beginPath();c.roundRect(0,-39,w,78,18);c.fill()
        text(c,String(i+1).padStart(2,'0'),30,0,29,pink,52)
        text(c,str,105,0,38,cream,w-135,'left',600);c.restore()
      })
    }else if(s.template==='版本对比'){
      const tall=H>W
      pill(c,s.labels?.[0]??'更新前',38,55,W*.42)
      pill(c,s.labels?.[1]??'更新后',38+(tall?0:W/2),55+(tall?H/2:0),W*.42)
      c.fillStyle='#FFDC86C0'
      if(tall)c.fillRect(0,H/2-2,W,4)
      else c.fillRect(W/2-2,0,4,H)
    }else if(s.title){
      pill(c,s.title,42,48+offset,W*.63)
    }else if(s.template==='慢动作回放')pill(c,'回放  × '+(s.rate??.5),42,48+offset,W*.55)
    if(s.highlight){
      const [x,y,w,h]=s.highlight
      c.strokeStyle=gold;c.lineWidth=5;c.beginPath();c.roundRect(x*W,y*H,w*W,h*H,18);c.stroke()
      star(c,x*W+w*W,y*H,22+6*Math.sin(f*.21))
    }
    for(const [ms,x,y] of s.clicks??[]){
      const u=(f-ms*.06)/26
      if(u>=0&&u<1){
        c.save();c.globalAlpha=1-u;c.strokeStyle=gold;c.lineWidth=6
        c.beginPath();c.arc(x*W,y*H,12+66*u,0,Math.PI*2);c.stroke();c.restore()
      }
    }
    c.restore()
    if(s.transition!==false){
      const a=1-ease(Math.min(f,frames-1-f)/Math.min(10,frames/4))
      if(a){star(c,W/2,H/2,4*Math.max(W,H)*a,'#211942');cat(c,W/2,H/2,78*a)}
    }
    yield c.getImageData(0,0,width,height).data
  }
}
