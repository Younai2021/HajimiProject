import { tau } from './geometry'
import type {Weights} from './expressionRig'
import type {EmotionFrame} from './emotion'
export type Pose={w:Weights,time:number,happy:number,joy:number,wink:number,shy:number,surprise:number,closed:number,oh:number,wave:number,down:number,up:number,brushed:boolean,emotion?:EmotionFrame}

type Ctx = CanvasRenderingContext2D
type Pigment = string|CanvasGradient

function oval(c:Ctx,x:number,y:number,w:number,h:number,paint:Pigment,angle=0){
  c.fillStyle=paint
  c.beginPath()
  c.ellipse(x,y,w,h,angle,0,tau)
  c.fill()
}
function wash(c:Ctx,x:number,y:number,w:number,h:number,color:string){
  c.save()
  c.translate(x,y)
  c.scale(w,h)
  const g=c.createRadialGradient(0,0,0,0,0,1)
  g.addColorStop(0,color)
  g.addColorStop(1,color.slice(0,7)+'00')
  oval(c,0,0,1,1,g)
  c.restore()
}
function gradient(c:Ctx,from:number,to:number,stops:string[]){
  const g=c.createLinearGradient(0,from,0,to)
  stops.forEach((color,i)=>g.addColorStop(i/(stops.length-1),color))
  return g
}

export function paintFace(c:Ctx,m:Pose,fringe?:Path2D){
  // Work in head-front.jpg landmarks. The mapped square spans two model units.
  c.save()
  c.scale(c.canvas.width/640,c.canvas.height/640)
  c.translate(-320,-248)
  c.fillStyle=gradient(c,310,890,m.brushed
    ?['#f6cabd','#ffe5d4','#ffedde','#ffeddf','#ffecdf']
    :['#df9e98','#fbe0ce','#ffedde','#ffeddf','#ffecdf'])
  c.fillRect(320,248,640,640)
  // Tint the skin under each actual lock. The lids, lashes, eyebrows and
  // two curved irises are separate Blender surfaces with their own motion.
  if(fringe){
    c.save()
    // Let the shadow dissipate toward the detached ends. Otherwise a
    // projected edge continues as a horizontal stripe behind the jaw.
    c.fillStyle=gradient(c,662,753,['#963c5510','#963c550a','#963c5500'])
    c.translate(.9,4.2+m.down*3.5-m.up*9)
    c.fill(fringe)
    c.translate(-1.8,2.1)
    c.fill(fringe)
    c.fillStyle=gradient(c,671,754,['#90475f0a','#90475f06','#90475f00'])
    c.translate(2.9,2.4)
    c.fill(fringe)
    c.restore()
  }
  const glow=Math.min(1,.8*m.w.幸福脸+.47*m.w.软萌脸+.6*m.w.陶醉脸+.51*m.w.融化脸+.7*m.w.恼羞脸+(m.emotion?.acting?.blush??0)+.52*m.w.猫猫笑+.4*m.w.小虎牙+
    .39*m.w.嘟嘴+.51*m.w.咬唇+.26*m.w.抿嘴+.3*m.w.猫猫嘴+.38*m.w.委屈+.27*m.w.得意)
  const smile=Math.min(1,m.happy+m.wave*.75+.7*glow)
  for(const sign of [-1,1]){
    wash(c,640+sign*257,602,126,259,'#d6767273')
    wash(c,640+sign*125,682-smile*15-m.down*5,82,61,'#eb888436')
    if(m.down>0){
      c.save()
      c.globalAlpha=m.down
      wash(c,640+sign*135,668,74,47,'#f5829120')
      c.restore()
    }
    c.save()
    c.globalAlpha=glow
    wash(c,640+sign*133,676,76,44,'#fc6079a5')
    for(let j=-2;j<=2;j++)oval(c,640+sign*133+j*8,674-j*sign,1.03,4.2,'#db4366a0',.44)
    c.globalAlpha=m.shy
    wash(c,640+sign*131,681,87,60,'#fe697875')
    for(let j=-2;j<=2;j++)oval(c,640+sign*130+j*9,680-j*sign,1,5,'#df486790',.4)
    c.globalAlpha=smile
    wash(c,640+sign*131,666,76,49,'#ff777628')
    if(m.brushed)c.globalAlpha=.4+.6*smile
    oval(c,640+sign*151,658,4,1.4,'#fff6ecb8',sign*.22)
    oval(c,640+sign*158,657.5,1.2,1.2,'#fff8eed6')
    c.restore()
    wash(c,640+sign*112,589,89,51,'#ca797d19')
    wash(c,640+sign*98,650,48,15,'#f4838215')
    wash(c,640+sign*156,689,94,87,'#f0b09f11')
  }
  const nose=698-smile*6-m.down*32-m.up*5
  wash(c,640,nose-34,25,46,'#fffcf656')
  wash(c,640,nose-17,14,13,'#fffffa92')
  wash(c,640,nose,10,7,'#f5977f12')
  oval(c,639.65,nose-.5,.88,4.15,'#6b453ae3',-.027)
  // Only a wash at the lip margin belongs on the skin. The actual
  // opening, tooth arch and tongue follow the sculpted Blender loops.
  wash(c,640,758,48,10,'#ec8f8624')
  oval(c,638.5,762.7,5.1,.83,'#fff9ee92')
  const w=m.w
  c.save()
  c.globalAlpha=w.黑化
  c.fillStyle=gradient(c,490,684,['#341448a8','#301144a1','#431d57aa','#431d5700'])
  c.fillRect(380,430,520,254)
  c.globalAlpha=w.漫画震惊脸
  c.fillStyle=gradient(c,500,675,['#46315cd9','#615072ad','#6e679600'])
  c.fillRect(380,430,520,248)
  for(let j=-6;j<=6;j++)oval(c,640+j*22,540,1.6,55-12*(j%2),'#4d3669a0',.03)
  c.globalAlpha=Math.min(1,w.害羞+.65*w.大哭+.79*w.恼羞脸+.44*w.撒娇脸)
  wash(c,640,682,239,55,'#fa566988')
  for(const side of [-1,1]){
    const x=640+side*129
    c.globalAlpha=w.爱心眼+.8*w.星星眼+.64*w.鼓腮+.45*w.生气+.68*w.大哭
    wash(c,x,683,86,54,'#ff627285')
    c.globalAlpha=w.豆豆眼
    oval(c,640+side*110,620,13,13,side<0?'#762040':'#8c5818')
    c.globalAlpha=w.委屈+w.大哭
    const y=656-33*w.大哭-9*w.委屈
    oval(c,x,y,22,4.6,'#bbdfffb3',-.12*side)
    oval(c,x,y-1,19,1.4,'#fffefd',-.12*side)
    oval(c,x+side*14,y+7,6,10,'#9bd9ff99')
    oval(c,x+side*13,y+6,2,3,'#ffffff')
    c.globalAlpha=w.泪眼汪汪
    const shake=Math.sin(m.time*19+side)*1.35
    oval(c,x,y+shake,34,8,'#9acef7b0',-.12*side)
    oval(c,x,y-2+shake,29,2.7,'#fffaff',-.12*side)
    oval(c,x+side*19,y+9+shake,6.8,12,'#9ed3ffcf')
    oval(c,x+side*17,y+5+shake,2.8,4.4,'white')
    c.globalAlpha=w.大哭
    for(let j=0;j<26;j++){
      const dx=side*(12-15*(j/25)**2)
      oval(c,x+dx,y+9+j*3,4.5,3.4,'#b4e6ff81')
      oval(c,x+dx+2,y+9+j*3,1,2.3,'#ffffffb3')
    }
    oval(c,x-side*3,y+87,5,8,'#97cff1cf')
    oval(c,x-side*2,y+90,2,2,'white')
  }
  c.globalAlpha=w.馋嘴脸
  const drip=3*Math.sin(m.time*3.75)
  oval(c,671,763+drip/2,4,12+drip/2,'#a4d3e4ce',-.12)
  oval(c,672,777+drip,6,8,'#9acbe4d9')
  oval(c,670,776+drip,2,3,'white')
  c.globalAlpha=w.害怕+w.晕眩
  oval(c,790,684,4.6,8,'#8fc0d7ac')
  oval(c,791,682,1.6,4,'white')
  c.restore()
  c.restore()
}
