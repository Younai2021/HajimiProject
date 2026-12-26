import { tau } from './geometry'
export type Pose={happy:number,joy:number,wink:number,shy:number,surprise:number,closed:number,oh:number,wave:number,down:number,up:number,brushed:boolean}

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
  const smile=m.happy+m.wave*.75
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
  c.restore()
}
