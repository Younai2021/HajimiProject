import * as T from 'three'

export const expressions=['微笑','开心','眨眼','惊讶','害羞','闭眼','轻声哦',
  '疑惑','困倦','得意','无语','生气','委屈','大哭','吐舌','鼓腮','害怕','猫猫嘴',
  '星星眼','爱心眼','晕眩','死机','豆豆眼','金钱眼','黑化'] as const
export type Mood=typeof expressions[number]
export type Weights=Record<Mood,number>
export const symbols=['星星眼','爱心眼','晕眩','死机','金钱眼','黑化'] as const

// The facial key and the inner surface of the temple locks share this
// falloff in head-local space. Their roots and the jaw stay stationary.
export function cheekWeight(x:number,y:number,z:number){
  const a=(Math.abs(x)*320-148)/62,b=(568-y*320-709)/46
  return Math.exp(-a*a-b*b)*T.MathUtils.smoothstep(z,.22,.4)
}

// Offsets are in the head-front guide's pixel coordinates. Use the same
// falloff on neighbouring skin vertices to preserve the closed lip seam.
export function expressionKeys(g:T.BufferGeometry){
  const p=g.attributes.position
  const names=['垂唇','偏笑','猫唇','鼓颊','颤唇']
  const keys=names.map(name=>{
    const a=new T.BufferAttribute(new Float32Array(p.count*3),3)
    a.name=name
    return a
  })
  const smooth=T.MathUtils.smoothstep
  for(let i=0;i<p.count;i++){
    const x=p.getX(i)*320,y=568-p.getY(i)*320,z=p.getZ(i)
    if(z<.22||y<630||y>827)continue
    const u=Math.abs(x),r=Math.min(1,u/41)
    // The fitted oral seam, enamel and tongue have all moved back by .061.
    const w=(1-smooth(u,42,81))*(1-smooth(Math.abs(y-754),13,50))*smooth(z,.499,.609)/320
    keys[0].setY(i,(4-17*r*r)*w)
    keys[1].setY(i,8*x/41*w)
    keys[2].setY(i,(6*Math.exp(-u*u/51)-3*Math.sin(Math.PI*r))*w)
    keys[4].setY(i,2.2*Math.sin(x*.26)*w)
    const puff=cheekWeight(p.getX(i),p.getY(i),z)
    keys[3].setXYZ(i,Math.sign(x)*.029*puff,0,.039*puff)
  }
  g.morphAttributes.position!.push(...keys)
}

export function eyebrow(w:Weights,side:number){
  const inner=w.生气+.81*w.鼓腮+.55*w.黑化
  const worry=w.委屈+w.害怕+w.大哭+.52*w.晕眩
  const raised=side<0?w.疑惑:w.得意
  const low=side>0?w.疑惑:w.得意
  return {angle:side*(.32*inner-.24*worry-.1*raised+.14*low),
    height:(13*raised-5*low-7*inner+7*worry-6*w.无语-4*w.困倦)/320}
}

// Paint only the iris atlas. The native curved lens handles pitch, gaze,
// depth and eyelid occlusion, including in profile.
export function irisEffects(lens:T.MeshBasicMaterial){
  const original=lens.map
  let tex:T.CanvasTexture|undefined,last=''
  return (w:Weights,time:number)=>{
    const kind=symbols.find(k=>w[k]>.01)
    if(!kind||!original?.image?.width){
      lens.map=original;last=''
      return
    }
    const animated=kind==='晕眩'||kind==='星星眼'||kind==='爱心眼'
    const key=kind+'/'+Math.round(w[kind]*24)+'/'+(animated?Math.floor(time*24):0)
    if(key===last)return
    last=key
    if(!tex){
      const canvas=document.createElement('canvas')
      canvas.width=816;canvas.height=459
      tex=new T.CanvasTexture(canvas)
      tex.colorSpace=T.SRGBColorSpace
      tex.generateMipmaps=false
      tex.minFilter=T.LinearFilter
    }
    lens.map=tex
    const c=tex.image.getContext('2d')!
    c.drawImage(original.image,0,0,816,459)
    for(const side of [-1,1]){
      c.save()
      c.translate((side===1?1989:731)*.3,229.5)
      c.scale(1.7,1.7)
      c.globalAlpha=w[kind]
      c.lineJoin=c.lineCap='round'
      const ink=side<0?'#9d225c':'#91501b'
      if(kind==='晕眩'||kind==='死机'){
        c.fillStyle='#fff9f5';c.fillRect(-102,-102,204,204)
        c.strokeStyle=ink;c.lineWidth=12;c.beginPath()
        if(kind==='死机'){
          c.moveTo(-59,-59);c.lineTo(59,59);c.moveTo(59,-59);c.lineTo(-59,59)
        }else{
          c.rotate(time*3.9)
          for(let i=0;i<=180;i++){
            const a=i*Math.PI/36,r=3+i*.47
            c.lineTo(r*Math.cos(a),r*Math.sin(a))
          }
        }
        c.stroke()
      }else if(kind==='金钱眼'){
        c.textAlign='center';c.textBaseline='middle';c.font='bold 172px Arial'
        c.strokeStyle='#813813';c.lineWidth=14;c.strokeText('$',0,5)
        c.strokeStyle='#fff7c2';c.lineWidth=6;c.strokeText('$',0,5)
        c.fillStyle='#ffca24';c.fillText('$',0,5)
      }else if(kind==='黑化'){
        c.fillStyle='#2b0c41aa';c.fillRect(-101,-101,202,202)
        c.shadowColor=side<0?'#ff218a':'#ffb90e';c.shadowBlur=24
        c.beginPath();c.ellipse(0,0,12,52,0,0,Math.PI*2)
        c.strokeStyle=side<0?'#ff719c':'#ffde71';c.lineWidth=5;c.stroke()
        c.fillStyle='#270e33';c.fill()
      }else{
        const star=kind==='星星眼',pulse=1+.075*Math.sin(time*(star?4:7))
        c.scale(pulse,pulse)
        c.shadowBlur=20;c.shadowColor=star?'#ffeb72':'#ff4d98'
        const paint=c.createLinearGradient(0,-60,0,67)
        paint.addColorStop(0,star?'#fff6ab':'#ff98b6')
        paint.addColorStop(.52,star?'white':'#ff397c')
        paint.addColorStop(1,star?'#ffc539':'#bb1056')
        c.beginPath()
        if(star){
          c.moveTo(0,-83);c.quadraticCurveTo(10,-12,67,0);c.quadraticCurveTo(10,10,0,83)
          c.quadraticCurveTo(-10,10,-67,0);c.quadraticCurveTo(-10,-12,0,-83)
        }else{
          c.moveTo(0,65);c.bezierCurveTo(-129,-20,-45,-96,0,-42)
          c.bezierCurveTo(45,-96,129,-20,0,65)
        }
        c.closePath();c.fillStyle=paint;c.fill()
        c.lineWidth=5;c.strokeStyle='#fffadf';c.stroke()
        c.fillStyle='white'
        for(const [x,y,r] of star?[[43,-42,6],[-39,42,5]]:[[-35,-36,10],[-48,-19,4]]){
          c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.fill()
        }
      }
      c.restore()
    }
    tex.needsUpdate=true
  }
}
