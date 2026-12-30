import * as T from 'three'

export const expressions=['微笑','开心','眨眼','惊讶','害羞','闭眼','轻声哦',
  '疑惑','困倦','得意','无语','生气','委屈','大哭','吐舌','鼓腮','害怕','猫猫嘴',
  '星星眼','爱心眼','晕眩','死机','豆豆眼','金钱眼','黑化',
  '嘟嘴','抿嘴','咬唇','歪嘴','小虎牙','猫猫笑',
  '幸福脸','陶醉脸','撒娇脸','偷笑脸','软萌脸','融化脸',
  '坏笑脸','挑衅脸','装傻脸','滑稽脸','鬼脸','窃喜脸',
  '嫌弃脸','吃醋脸','恼羞脸','泪眼汪汪','强忍眼泪','炸毛脸',
  '猫咪竖瞳','蚊香眼','空洞眼','漫画震惊脸','加载中','馋嘴脸'] as const
export type Mood=typeof expressions[number]
export type Weights=Record<Mood,number>
export const symbols=['星星眼','爱心眼','晕眩','死机','金钱眼','黑化',
  '猫咪竖瞳','蚊香眼','空洞眼','漫画震惊脸','加载中','炸毛脸'] as const

// Reuse the fitted lip seam and enamel keys. Keep the preset weights for
// the independent lid angles, iris, brow, blush and wetness channels.
export function sculptPreset(w:Weights){
  w.开心+=.68*w.幸福脸+.15*w.馋嘴脸
  w.猫猫嘴+=.86*w.陶醉脸+.76*w.滑稽脸+.53*w.猫咪竖瞳
  w.嘟嘴+=.71*w.撒娇脸+.52*w.吃醋脸
  w.得意+=.73*w.偷笑脸+.51*w.坏笑脸+.72*w.挑衅脸
  w.轻声哦+=.37*w.软萌脸+.43*w.融化脸+.19*w.装傻脸+.46*w.泪眼汪汪+.52*w.蚊香眼
  w.歪嘴+=.29*w.偷笑脸+.53*w.挑衅脸+.28*w.鬼脸
  w.小虎牙+=.68*w.坏笑脸+w.炸毛脸+.22*w.馋嘴脸
  w.吐舌+=w.鬼脸
  w.抿嘴+=.31*w.窃喜脸+.65*w.嫌弃脸+.53*w.强忍眼泪+.2*w.空洞眼
  w.生气+=.64*w.恼羞脸+.61*w.炸毛脸
  w.鼓腮+=.42*w.吃醋脸+.33*w.恼羞脸
  w.委屈+=.49*w.泪眼汪汪+.37*w.强忍眼泪
  w.惊讶+=.96*w.漫画震惊脸+.5*w.馋嘴脸
}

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
  const names=['垂唇','偏笑','猫唇','鼓颊','颤唇','嘟唇','压唇','咬下唇','歪唇','开口猫唇']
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
    keys[1].setY(i,(4.2*x/41+5.6*Math.max(0,x/41)**3)*w)
    keys[2].setXYZ(i,.068*x*w,(4.1*Math.exp(-u*u/159)-2.55*Math.sin(Math.PI*r))*w,0)
    keys[4].setY(i,(1.05*Math.cos(x*.274)-1.98*Math.exp(-u*u/236))*w)
    // Move the two seam loops together, including their depth. Only the
    // bite and the open feline smile deliberately separate the two lips.
    const center=Math.exp(-u*u/520),mid=Math.exp(-((u-16)**2)/175)
    const lower=smooth(-g.morphAttributes.position![0].getY(i)*320,-3,8)
    keys[5].setXYZ(i,-.28*x*w,(-7*r*r+1.15*mid-.42*center)*w,12*center*w)
    keys[6].setXYZ(i,-.09*x*w,(-6*r*r+1.5*mid)*w,-4*center*w)
    const bite=Math.exp(-((x-6)**2)/310)
    keys[7].setXYZ(i,-.13*x*w,(3*lower*bite-4*r*r-2*mid)*w,-6*lower*bite*w)
    keys[8].setXYZ(i,6*(1-.5*r)*w,(9*x/41-4*r*r+.85*Math.sin(x*.12))*w,2*center*w)
    const notch=5.5*Math.exp(-u*u/139)-3.4*mid
    keys[9].setY(i,((1-.83*lower)*notch+5*r*r)*w)
    const puff=cheekWeight(p.getX(i),p.getY(i),z)
    keys[3].setXYZ(i,Math.sign(x)*.029*puff,0,.039*puff)
  }
  g.morphAttributes.position!.push(...keys)
}

// Both cusps belong to the upper arch. L/R are the character's sides,
// as for the eyes. Shape the edge only, keeping the gum line fixed.
export function canine(g:T.BufferGeometry){
  const p=g.attributes.position
  const cusps=['虎牙.L','虎牙.R'].map(name=>{
    const key=new T.BufferAttribute(new Float32Array(p.count*3),3)
    key.name=name
    return key
  })
  const bite=new T.BufferAttribute(new Float32Array(p.count*3),3)
  bite.name='咬合'
  for(let i=0;i<p.count;i++){
    const u=p.getX(i)*320/13,y=(568-320*p.getY(i)-737)/2.24
    // Ease both the shoulders and the tips into the enamel. Normalise
    // for the arched section so the two tips have identical heights.
    const ridge=1-T.MathUtils.smoothstep(Math.abs(Math.abs(u)-.55),0,.265)
    const tip=ridge*T.MathUtils.smoothstep(y,-.5,Math.sqrt(Math.max(0,1-u*u)))
    cusps[u>0?0:1].setXYZ(i,0,-.030*tip,.006*tip)
    bite.setXYZ(i,(3-5*u)/320,-(15.5-4*u*u)/320,.029)
  }
  g.morphAttributes.position!.push(...cusps,bite)
}

// Use identical displacements on the socket fill, lower lash and lid.
// The upper rim, tear duct and outer corner remain pinned.
export function lowerLid(g:T.BufferGeometry){
  const p=g.attributes.position
  const joy=g.morphAttributes.position!.find(a=>a.name==='Joy')!
  const key=new T.BufferAttribute(new Float32Array(p.count*3),3)
  key.name='Lower'
  for(let i=0;i<p.count;i++){
    const x=Math.abs(p.getX(i))*320,y=568-p.getY(i)*320
    const m=.39*T.MathUtils.smoothstep(y,614,646)*(1-T.MathUtils.smoothstep(Math.abs(x-111),39,61))
    key.setXYZ(i,m*joy.getX(i),m*joy.getY(i),m*joy.getZ(i))
  }
  g.morphAttributes.position!.push(key)
}

// Cubic guides in head-front coordinates, from the bridge to the temple.
// Keep both stroke edges on the orbit, including the bend near the nose.
// Each side has its own shape keys. The hair and its stencil stay unchanged.
export function browKeys(g:T.BufferGeometry,side:number){
  const p=g.attributes.position
  const guides:Record<string,number[]>={
    Proud:side<0?[54,192,519,501,504,522]:[40,181,538,558,515,516],
    Plead:[41,181,503,525,521,544],
    Scowl:[38,177,563,582,535,518],
    Puff:[40,181,549,561,530,515],
    Kitten:[58,194,519,502,511,535]
  }
  const bezier=(a:number,b:number,c:number,d:number,t:number)=>{
    const v=1-t
    return a*v*v*v+3*b*v*v*t+3*c*v*t*t+d*t*t*t
  }
  for(const [name,[start,end,a,b,c,d]] of Object.entries(guides)){
    const key=new T.BufferAttribute(new Float32Array(p.count*3),3)
    key.name=name
    for(let i=0;i<p.count;i++){
      const x=Math.abs(p.getX(i))*320,y=568-p.getY(i)*320
      const t=T.MathUtils.clamp((x-58)/140,0,1)
      const tx=start+(end-start)*t
      const mid=bezier(521,502,503,533,t)
      const ty=bezier(a,b,c,d,t)+.72*(y-mid)
      // The temples recede more rapidly towards the outer tail.
      const dx=tx-x
      const dz=-dx*(.00048+.00365*t*t)-Math.max(0,ty-y)*(.00155+.00112*t)
      key.setXYZ(i,side*dx/320,(y-ty)/320,dz+.006)
    }
    g.morphAttributes.position!.push(key)
  }
}

export function eyebrow(w:Weights,side:number){
  const inner=.55*w.黑化
  const worry=.16*w.抿嘴+.27*w.咬唇+w.害怕+w.大哭+.52*w.晕眩
  const raised=side<0?w.疑惑:.66*w.歪嘴+.44*w.小虎牙
  const low=side>0?w.疑惑:.55*w.歪嘴
  return {angle:side*(.32*inner-.24*worry-.1*raised+.14*low),
    height:(13*raised-5*low-7*inner+7*worry-6*w.无语-4*w.困倦)/320}
}

// Paint only the iris atlas. The native curved lens handles pitch, gaze,
// depth and eyelid occlusion, including in profile.
export function irisEffects(lens:T.MeshBasicMaterial){
  const original=lens.map
  let tex:T.CanvasTexture|undefined,last=''
  return (w:Weights,time:number)=>{
    // Cat-eye and bristle beats have one continuously narrowing pupil.
    // During a dissolve, a fading effect must not mask the stronger one.
    const slit=w.猫咪竖瞳+w.炸毛脸
    let kind:typeof symbols[number]|undefined,alpha=.01
    for(const key of symbols){
      const value=key==='猫咪竖瞳'?slit:w[key]
      if(value>alpha){kind=key;alpha=value}
    }
    if(!kind||!original?.image?.width){
      lens.map=original;last=''
      return
    }
    const animated=kind==='晕眩'||kind==='星星眼'||kind==='爱心眼'||kind==='蚊香眼'||kind==='加载中'
    const width=slit>0?24-10*w.炸毛脸/slit:0
    const key=kind+'/'+Math.round(alpha*24)+'/'+(animated?Math.floor(time*24):Math.round(width))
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
      c.globalAlpha=alpha
      c.lineJoin=c.lineCap='round'
      const ink=side<0?'#9d225c':'#91501b'
      if(kind==='猫咪竖瞳'){
        // Cover the round pupil only. The outer ring and corneal reflection
        // retain the character's two different iris pigments.
        const glow=c.createLinearGradient(0,-76,0,76)
        glow.addColorStop(0,side<0?'#802358':'#833815')
        glow.addColorStop(.6,side<0?'#e53068':'#ffa416')
        glow.addColorStop(1,side<0?'#ffada5':'#ffeda7')
        c.fillStyle=glow;c.beginPath();c.ellipse(0,0,53,69,0,0,Math.PI*2);c.fill()
        c.fillStyle='#350e30';c.beginPath();c.moveTo(0,-72)
        c.quadraticCurveTo(width,0,0,72);c.quadraticCurveTo(-width,0,0,-72);c.fill()
      }else if(kind==='蚊香眼'){
        c.fillStyle='#fff0d8';c.fillRect(-102,-102,204,204)
        c.rotate(time*side*4.6);c.strokeStyle='#642240';c.lineWidth=8;c.beginPath()
        for(let i=0;i<=320;i++){
          const a=i*Math.PI/40,r=4+i*.29
          c.lineTo(r*Math.cos(a),r*Math.sin(a))
        }
        c.stroke()
      }else if(kind==='加载中'){
        c.fillStyle='#512147';c.fillRect(-102,-102,204,204)
        for(let j=-1;j<=1;j++){
          const pulse=.5+.5*Math.cos(time*6-j*2.09)
          c.fillStyle=pulse>.65?'#fff7df':'#d28eab'
          c.beginPath();c.arc(45*j,-7*pulse,10+5*pulse,0,Math.PI*2);c.fill()
        }
      }else if(kind==='漫画震惊脸'||kind==='空洞眼'){
        c.fillStyle=kind==='漫画震惊脸'?'#fffdfa':side<0?'#762344':'#805027'
        c.fillRect(-102,-102,204,204)
      }else if(kind==='晕眩'||kind==='死机'){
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
