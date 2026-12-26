import * as T from 'three'
import { panel, sections, skirtShape } from './skirtPose'
import { V, clamp, color, group, mix, pi, sample, surface, tau } from './geometry'
import { chain, gem, glint, hem, outline, piping } from './costume'

const ink=color('#27204e'), indigo=color('#423e79'), blue=color('#708be2')
const plum=color('#a06de1'), mist=color('#e5dcef'), silk=color('#fffbf6')
const deep=color('#1e193c'),pink=color('#cb80f3'),sky=color('#a1c4fd')
const {sin,cos,abs,max}=Math
type Patch=(u:number,v:number)=>T.Vector3

// Every garment layer follows the same pointed waistline. Zero faces forward.
const waist=(a:number)=>-3.035-(cos(a)>0?.333:.164)*max(0,1-abs(sin(a))*1.08)
const bottom=(a:number)=>-5.185+.223*abs(sin(a))**1.55+.03*max(0,sin(a))+.015*cos(4*a)
function drape(a:number,v:number,pad=0,folds=0){
  const fold=v**1.5*folds
  const r=.693+v*(.94+.054*v)+pad+fold-.068*clamp(1-v*5.5)*sin(a)**4
  const d=.482+.681*v+pad+fold
  return new V(sin(a)*r,mix(waist(a),bottom(a),v),cos(a)*d)
}
const atHeight=(a:number,y:number,pad:number)=>
  drape(a,(waist(a)-y)/(waist(a)-bottom(a)),pad)

// Tangential travel within one gather, radial relief, hem height and
// crease tone. The edge actually rolls under the fabric for five samples
// before returning to the outside. Both ends share position and slope.
const gather=[
  [0,.045,.007,.037],[.115,.073,.023,.012],[.236,.085,.034,0],
  [.358,.084,.046,.014],[.483,.077,.057,.009],[.598,.061,.066,.007],
  [.672,.038,.066,.025],[.689,.017,.056,.161],[.641,.003,.037,.602],
  [.549,-.013,.018,.794],[.484,-.035,-.004,.733],[.476,-.073,-.029,.607],
  [.554,-.105,-.036,.516],[.692,-.114,-.033,.371],[.806,-.077,-.023,.207],
  [.895,-.004,-.009,.074],[1,.045,.007,.037]
]
function lace(g:T.Object3D){
  const dusk=color('#9986af'),inside=color('#bcb1cd'),white=color('#fffefa')
  const count=28,cols=(gather.length-1)*count
  const smooth=T.MathUtils.smoothstep
  // Wider bias-cut panels continue down to the seam. The flounce below
  // gathers twice as much cloth and curls in a softly varying rhythm.
  const rows=[0,.057,.132,.224,.332,.457,.528,.597,.65,.694,.713,.728,.724,.733,.752,.783,.828,.873,.914,.943,.966,.985,.994,.998,1]
  // Some folds turn to the left, others to the right. Join them at the
  // lit crest, where the travel direction can change without a dark seam.
  function dress(t:number,h:number,turn=0){
    const n=t*count,j=Math.floor(n),f=n-j
    const dir=cos(5*tau*(j+.5)/count-.96)<.027?-1:1
    const g=(dir>0?f:1-f)+.125,b=g%1
    const slide=(sample(gather,b,0)+Math.floor(g)-.236-(dir>0?f:1-f))*dir
    const z=sample(gather,b,1),y=sample(gather,b,2)
    const spread=smooth(h,.633,.981)
    const side=smooth(abs(sin(t*tau)),.913,1)
    const u=tau*(t+slide*spread*(1-.43*side)/count)
    const a=u-.107*sin(2*u)-.034*sin(4*u)+.016*sin(5*u+.48)+.009*cos(8*u+.135)
    const twist=.038*sin(4*u+.75)-.03*cos(3*u+.27)
    const swing=.162*sin(5*u-.4)+.126*cos(7*u+1.7)
    const fold=.5*count*u+pi*.4+.479*sin(4*u-.31)+.512*cos(3*u)-.47*(h-.4)
    const wave=cos(fold)+.206*sin(2*fold+.73)
    const seam=smooth(h,.47,.723)*(1-smooth(h,.724,.912))
    const v=h+seam*(.024*wave+.017*sin(5*u+.43))
    const amp=(.887+swing)*(1-.238*side)
    const shadow=sample(gather,b,3)
    const fullness=.025*sin(4*u-1.1)+.014*cos(5*u+1.98)
    const dart=(.054*wave-.013)*(1-.69*spread)*amp
    const p=drape(a+twist*v**2+.019*v,v,-.038+turn,dart+fullness+z*spread*amp*.818)
    // Small uneven lengths on the bias avoid an even circular ledge.
    p.y+=v**3*(.029*sin(6*u+.14)+.031*cos(4*u+.51)+y*amp*spread*1.27)
    return {p,a,shadow,spread,fold,wave}
  }
  surface(g,cols,rows.length-1,(t,q,c)=>{
    const i=Math.round(q*(rows.length-1)),h=rows[i]
    const wrap=i===10?.025:i===11?.047:i===12?-.009:i===13?-.012:0
    const {p,a,shadow,spread,fold,wave}=dress(t,h,wrap)
    const shoulder=clamp(.72+.85*sin(fold+.47))
    const valley=smooth(-wave,.274,.942)*(.27+.73*shoulder)
    const dart=smooth(-cos(fold+.344*h-.501),.77,.982)
    const bias=1.-smooth(h,.09,.556)
    const tint=clamp((.069+.431*valley+.428*dart+.202*bias)*(1-.73*spread)+.81*spread*shadow)
    c.copy(silk).lerp(white,.42*clamp(wave)).lerp(mist,clamp(1.8*tint))
      .lerp(dusk,clamp(1.26*tint-.151)).lerp(ink,.34*bias)
    if(i===11)c.lerp(white,.27)
    if(i>=12&&i<=14)c.lerp(dusk,i===12?.693:i===13?.45:.11)
    // Short cast shadow under the dark apron, following the pointed seam.
    const offset=Math.atan2(sin(a),cos(a))
    const edge=abs(offset)/mix(.732,offset<0?.455:.379,h)
    const shade=smooth(.936-.114*edge-h,-.074,-.046)*(1-smooth(edge,1.04,1.19))
    c.lerp(dusk,.331*shade)
    if(h>.99)c.lerp(inside,shadow*.39)
    if(h>.997)c.lerp(dusk,h===1?.97:.522)
    return p
  })
  // Turn up the hem. The inner lining is quieter than the shell so the
  // lifted leg exposes a lavender underside, free of stacked hard creases.
  surface(g,cols,4,(t,v,c)=>{
    const {p,a,shadow}=dress(t,1)
    const depth=.042*v
    p.x-=sin(a)*depth
    p.z-=cos(a)*depth
    p.y+=v*v*.041-.006*sin(pi*v)
    c.copy(mist).lerp(inside,.27+.57*v).lerp(dusk,.351*shadow+.114*v)
    if(!v)c.copy(dusk).lerp(ink,.092)
    return p
  })
  surface(g,cols/2,10,(t,q,c)=>{
    const a=t*tau,h=.685+.259*q
    const b=13*a+.6*cos(4*a+.79)
    const p=drape(a,h,-.208,.019*cos(b))
    p.y+=.025*q*sin(4*a-.71)+.022*q*sin(b+.84)
    c.copy(inside).lerp(dusk,.12+.22*clamp(-cos(b+.266))).lerp(mist,.17*clamp(cos(b-.352)))
    return p
  })
}

const goldShade=color('#a96758'),goldSilk=color('#f5d7a5'),glowGold=color('#fff9df')
const bluePanel=color('#8ba3ef'),mirror=color('#e2a97e')
function gild(c:T.Color,s:number,v:number){
  const stripe=cos(7.6*s+.23*cos(s*18.4))
  c.copy(goldSilk).lerp(mirror,clamp(.32-.57*stripe))
    .lerp(goldShade,.24*clamp(1-2.5*v)+.09*clamp(2*v-1))
    .lerp(glowGold,clamp((stripe-.284)*1.39))
}

// Follow the two chevrons with the topology itself. The unbroken gold
// border is woven into the lower edge rather than floating on a tube.
function apron(g:T.Object3D,s:number){
  const right=s>0,smooth=T.MathUtils.smoothstep
  const shape=(u:number,v:number,pad=0)=>{
    const a=s*u*(mix(right?.75:.755,right?.392:.442,v)-.064*sin(pi*v))
    const edge=.935-.109*u
    const crown=.014*cos(7*a)+.013*sin(pi*v)*sin(u*pi)
    const crease=.018*smooth(abs(v-.493+.349*u),0,.169)*(1-u)
    const p=drape(a,v*edge,.086+.055*v+pad+crease,crown)
    p.x+=(.019*smooth(v,.64,.824)-.056*smooth(v,.812,.991))*(1-u)
    return p
  }
  const columns=[...Array.from({length:33},(_,i)=>.882*i/32),.895,.908,.919,.933,.951,.979,.987,1]
  const stops=(u:number)=>{
    const a=.425-.304*u,b=.569-.4*u
    const n=right?smooth(u,0,.125):0
    const e=.628-.368*u+.132*n,f=max(e+.021,.835-.629*u)
    const azure=.863-.143*u-.017*smooth(u,0,.244)
    return [0,.041,.088,mix(.092,a,.23),mix(.092,a,.56),a-.005,a+.003,mix(a,b,.44),b-.005,b+.003,
      mix(b,e,.53),e-.004,e+.005,mix(e,f,.404),f-.005,f+.004,azure-.004,azure+.002,
      mix(azure,.947,.49),.943,.95,.962,.979,.987,.994,1]
  }
  const pattern=columns.map(stops)
  const width=columns.length-1,height=pattern[0].length-1
  const crease=color('#2d295d'),crease2=color('#322c67')
  surface(g,width,height,(t,h,c)=>{
    const j=Math.round(t*width),r=Math.round(h*height)
    const u=columns[j],v=pattern[j][r]
    const tone=clamp(1.04-.756*v+.182*sin(7.19*u))
    c.copy(indigo).lerp(ink,.124*tone).lerp(blue,.028*u*u)
    if(r>=6&&r<=8)c.lerp(crease,(r===6?.749:.94)*(1-smooth(u,.568,1)))
    if(r>=12&&r<=14)c.lerp(crease2,(r===12?.49:.846)*(1-smooth(u,.437,.79)))
    c.lerp(ink,.31*clamp((.16-v)*9.6)+.11*clamp(1-abs(u-.918)*8))
    if(right&&r>=17)c.copy(bluePanel).lerp(blue,.35*v+.263*(1-u))
    if((right&&v>.103&&u>=.919&&u<=.979)||(r>=20&&r<=23)){
      const hem=r>=20
      gild(c,hem?s*u+.47:v*1.91,hem?(v-.95)/.037:(u-.919)/.06)
    }
    if(r>=24||u>=.987)c.copy(deep)
    return shape(u,v)
  })
  // Wrap the thickness around the two exposed sides.
  for(const end of [true,false]){
    const n=end?width:height
    surface(g,n,2,(t,v,c)=>{
      const i=Math.round(t*n)
      const p=end?shape(columns[i],1):shape(1,pattern[width][i])
      p.z-=v*.024
      c.copy(ink).lerp(deep,.41+.45*v)
      return p
    })
  }
  if(!right){
    // Mitred needlework on the longer side of the pointed front panel.
    const needle=(path:[number,number][])=>{
      const scale=new T.Vector2(.661,1.688)
      const locations=path.map(([u,v])=>new T.Vector2(u,v).multiply(scale))
      const normals=locations.slice(1).map((p,i)=>{
        const d=p.clone().sub(locations[i])
        return new T.Vector2(-d.y,d.x).normalize()
      })
      const edges=locations.map((p,i)=>{
        const first=normals[i-1]??normals[0],last=normals[i]??first
        const m=first.clone().add(last).normalize()
        m.multiplyScalar(.0219/m.dot(first))
        return [p.clone().sub(m).divide(scale),p.clone().add(m).divide(scale)]
      })
      for(let i=0;i<edges.length-1;i++){
        const [l,a]=edges[i],[r,b]=edges[i+1]
        const steps=max(4,Math.ceil(locations[i].distanceTo(locations[i+1])*35))
        surface(g,steps,4,(t,h,c)=>{
          const u=mix(mix(l.x,r.x,t),mix(a.x,b.x,t),h)
          const v=mix(mix(l.y,r.y,t),mix(a.y,b.y,t),h)
          gild(c,v*2.67-.41*u,h)
          return shape(u,v,.006)
        })
      }
    }
    needle([[.922,.129],[.886,.64],[.783,.689],[.781,.871],[0,.871]])
    needle([[.985,.598],[.888,.64]])
    glint(g,shape(.627,.708,.023),.062,'#fff9ed',-.145)
  }
}

function panels(g:T.Object3D){
  for(const s of [-1,1]){
    apron(g,s)
    const shape=(u:number,v:number,d=0)=>{
      const a=s*mix(mix(.694,s<0?1.31:1.59,v),pi,u)
      const fold=.036*cos(14*a)+.019*cos(7*a)
      return drape(a,v*(.87+.026*cos(a*7)),.086+.055*v+d,fold)
    }
    surface(g,56,18,(u,v,c)=>{
      const a=s*mix(mix(.694,s<0?1.31:1.59,v),pi,u)
      c.copy(ink).lerp(indigo,.42+.42*cos(a*14+.91)).lerp(blue,.18*clamp(cos(a*14))**4*v)
      return shape(u,v)
    })
    hem(g,t=>shape(t,1),.011,outline,56)
    hem(g,t=>shape(t,.975,.012),.019,piping,56)
    hem(g,t=>shape(0,t),.01,outline)
    hem(g,t=>shape(.027,.06+t*.913,.012),.012,piping)
    hem(g,t=>shape(t,.897,.012),.017,'#e6c4b7',56)
    glint(g,shape(.741,.791,.03),.06,'#f9ddb5',s*2.76)
  }
}

// A row gives the two selvedges in 3-D and the crown of the fold between them.
function cut(s:number,rows:number[][]):Patch{
  return (u,v)=>{
    const col=(j:number)=>sample(rows,v,j)
    return new V(s*mix(col(0),col(3),u),mix(col(1),col(4),u),
      mix(col(2),col(5),u)+sin(pi*u)*col(6))
  }
}
function hook(g:T.Object3D,p:T.Vector3,r:number,yaw=0,wire=.011){
  const edge=new V(cos(yaw),0,-sin(yaw)),normal=new V(sin(yaw),0,cos(yaw))
  surface(g,28,8,(u,v,c)=>{
    const a=u*tau,b=v*tau
    const nx=cos(a),ny=sin(a),h=cos(b),z=sin(b)
    gild(c,.553*nx+.412*ny,.5+.5*h)
    c.lerp(goldShade,.34*clamp(1-ny*h-z)).lerp(deep,.41*clamp(.21-z))
    return p.clone().addScaledVector(edge,(r+h*wire)*nx)
      .addScaledVector(normal,z*wire).add(new V(0,(r+h*wire)*ny,0))
  })
}

// The small oval sits across the jump ring, linking the top point of
// a crystal to its pivot. The stone and eyelet swing as a rigid pair.
function hanging(g:T.Object3D,p:T.Vector3,r:number,kind:'lilac'|'azure',yaw:number,roll:number,tilt:number,direction:number){
  const drop=group(g,'挂坠轴',p.x,p.y,p.z)
  drop.userData.suspension=direction
  const stone=gem(drop,new V(),r,kind,yaw,roll,true)
  stone.rotation.x=tilt
  const offset=new V(0,-r*1.04-.065,0).applyEuler(stone.rotation)
  stone.position.copy(offset)
  const loop=group(drop,'横环')
  loop.rotation.copy(stone.rotation)
  hook(loop,new V(0,-.053,0),.022,1.31,.008)
}

function rivet(g:T.Object3D,center:T.Vector3,yaw:number,length:number,radius:number){
  const face=new V(sin(yaw),.316,cos(yaw)).normalize()
  const side=new V(cos(yaw),0,-sin(yaw)),vertical=new V().crossVectors(face,side)
  surface(g,18,5,(u,t,c)=>{
    const r=radius*([.863,1,.926,.721,.646,.517][Math.round(5*t)])
    gild(c,.58*u+.443*t,t)
    c.lerp(deep,.31+.28*clamp(1-3*t))
    return center.clone().addScaledVector(face,-length*(1-t))
      .addScaledVector(side,r*cos(tau*u)).addScaledVector(vertical,r*sin(tau*u))
  })
}

// Sew a motif in the ribbon's own coordinates so it follows the turn at its tip.
function embroidery(g:T.Object3D,ribbon:Patch,u:number,v:number,w:number,h:number,tint:string){
  const offset=(i:number)=>i%2?.245:1
  const x=(i:number)=>w*sin(i*pi/4)*offset(i)
  const y=(i:number)=>h*cos(i*pi/4)*offset(i)
  for(const side of [-1,1])for(let i=0;i<8;i++){
    surface(g,1,2,(a,b,c)=>{
      c.set(tint)
      const p=ribbon(u+b*mix(x(i),x(i+1),a),v+b*mix(y(i),y(i+1),a))
      p.z+=side*.008
      return p
    })
  }
}

// The sash flares away from the waist and narrows to a point above each train.
function sash(g:T.Object3D,s:number){
  for(const facing of [1,-1]){
    const panel=cut(s,[
      [.436,-2.721,.334,.566,-2.764,.212,.021],
      [.622,-3.046,.467,.787,-3.102,.308,.047],
      [.861,-3.406,.673,1.052,-3.458,.412,.044],
      [1.108,-3.759,.755,1.326,-3.796,.446,.039],
      [1.357,-4.113,.706,1.586,-4.126,.433,.037],
      [1.603,-4.47,.609,1.731,-4.48,.473,.022],
      [1.811,-4.799,.428,1.815,-4.806,.421,.002]
    ])
    const cloth:Patch=(u,v)=>{
      const p=panel(u,v)
      if(facing<0){
        p.z=-p.z-.243*clamp(v*1.82)
        p.y+=.103*v
      }
      return p
    }
    surface(g,8,25,(u,v,c)=>{
      const shine=clamp((u-.68+.13*cos(v*5))*6)
      const fold=clamp(10*(v-.34-.255*(1-u)))
      c.copy(ink).lerp(indigo,.56+.38*clamp(u+.21*cos(v*7)))
        .lerp(blue,.13*shine).lerp(plum,fold*clamp(u*1.25+.24))
        .lerp(pink,.43*fold*shine).lerp(plum,.28*clamp(1-5*v))
      return cloth(u,v)
    })
    for(const i of [0,1])hem(g,t=>cloth(i,t),.009,outline,25)
    hem(g,t=>cloth(.069,t*.916),.005,'#b697d5',23)
    const light=cloth(.592,.335).add(new V(0,0,facing*.023))
    glint(g,light,.046,'#f9deb7',facing>0?s*.49:s*2.62)
  }
}

// The dark, asymmetric tab is in front of the lining only on the chain side.
const tab=cut(-1,[
  [.584,-3.183,.427,.731,-3.207,.326,.012],
  [.793,-3.692,.731,1.18,-3.827,.33,.061],
  [.831,-4.245,.941,1.665,-4.341,.291,.112],
  [.984,-4.785,1.087,2.012,-4.851,.211,.122],
  [1.101,-5.214,.941,2.091,-5.088,.18,.069],
  [1.207,-5.647,.62,2.101,-5.169,.136,.062],
  [1.349,-6.008,.187,2.114,-5.281,.074,.029]
])
function frontTab(g:T.Object3D){
  surface(g,16,40,(u,v,c)=>{
    const fold=clamp(1-abs(.685-.175*v-u)*5)
    c.copy(ink).lerp(indigo,.58+.35*fold).lerp(blue,.13*u**3)
      .lerp(plum,clamp((v-.42)*1.2)*(.22+.17*fold)).lerp(deep,.5*clamp((u-.8)*5))
    return tab(u,v)
  })
  for(const i of [0,1])hem(g,t=>tab(i,t),.012,outline,44)
  hem(g,t=>tab(t,1),.012,outline,18)
  hem(g,t=>tab(.036,.98*t),.018,piping,42)
  hem(g,t=>tab(.036+.906*t,.975),.02,piping,21)
  hem(g,t=>tab(.107,.942*t),.009,'#dfa4fa',42)
  hem(g,t=>tab(.107+.772*t,.942),.009,'#d8a0ef',21)
  glint(g,tab(.241,.908).add(new V(0,0,.025)),.061,'#deaafa',-.25)
  const hanger=tab(.013,.927).add(new V(0,0,.036))
  hook(g,hanger,.041,-.38)
  hanging(g,hanger,.257,'azure',-.33,.102,0,-1)
}

// The shorter reverse side is lined in violet satin. The inner fold returns
// under the panel instead of ending as a flat strip at the lower edge.
function lining(g:T.Object3D,s:number){
  const panel=cut(s,[
    [.528,-3.136,-.417,.703,-3.167,-.277,.012],
    [.734,-3.872,-.917,1.315,-3.936,-.498,.047],
    [.917,-4.628,-1.112,1.787,-4.565,-.691,.102],
    [1.055,-5.192,-1.139,2.135,-5.129,-.791,.114],
    [1.118,-5.884,-.984,2.265,-5.503,-.667,.115],
    [1.155,-6.498,-.86,2.201,-5.723,-.487,.072]
  ])
  const cloth:Patch=(u,v)=>{
    const p=panel(u,v)
    p.y+=.114*sin(pi*u)*v**5
    p.z+=v**2*(.05*sin(tau*u)-.064*cos(5*pi*u))
    return p
  }
  surface(g,22,30,(u,v,c)=>{
    const roll=clamp(7*(u-.819)),gleam=clamp(1-abs(.34-u)*7)
    c.copy(ink).lerp(blue,clamp(.37+.26*gleam+.47*v))
      .lerp(plum,.71*clamp((v-.49)*2.6)).lerp(pink,.69*clamp((v-.67)*3.1)*u)
      .lerp(sky,.37*roll+.36*clamp(1-6*u)).lerp(deep,.28*clamp(-cos(5*pi*u)))
      .lerp(blue,.56*clamp(1-abs(v-.923)*19))
    return cloth(u,v)
  })
  surface(g,18,7,(u,v,c)=>{
    const p=cloth(.526+.474*u,1)
    const fold=Math.sqrt(sin(pi*u))
    p.z-=.169*v*fold
    p.x-=s*.091*fold*sin(.74*pi*v)
    p.y-=.16*fold*sin(.667*pi*v)
    c.copy(ink).lerp(plum,.54-.42*v).lerp(blue,.28*u**3)
    return p
  })
  for(const i of [0,1])hem(g,t=>cloth(i,t),.011,outline,35)
  hem(g,t=>cloth(t,1),.012,outline,22)
  for(const facing of [-1,1]){
    const front=facing>0
    if(front&&s<0){
      // Sky-blue facing peeking out from behind the longer embroidered tab.
      surface(g,20,5,(u,v,c)=>{
        c.copy(blue).lerp(sky,.36+.23*cos(u*tau)).lerp(ink,.44*clamp(1-5*u))
        const p=cloth(.032+.93*u,.855+.067*v+.049*sin(pi*u))
        p.z+=.029
        return p
      })
      continue
    }
    const tile:Patch=(u,v)=>{
      const p=cloth(.082+.763*u,v*(.864+.092*(1-abs(u*2-1))))
      p.z+=facing*.026
      return p
    }
    surface(g,18,25,(u,v,c)=>{
      c.copy(ink).lerp(indigo,.61+.28*cos(7*u)).lerp(plum,.827*clamp((v-.46)*2.4))
        .lerp(pink,.61*clamp((v-.71)*3.1)*(.36+.64*u))
      return tile(u,v)
    })
    for(const i of [0,1])hem(g,t=>tile(i,t),.016,piping,32)
    hem(g,t=>tile(t,1),.019,piping,20)
    hem(g,t=>tile(.5,.534+.466*t),.008,piping,18)
    const anchor=tile(.5,1),yaw=front?.11:s*2.84
    gem(g,tile(.5,.889).add(new V(0,0,facing*.021)),.045,'gold',yaw)
    gem(g,anchor.add(new V(0,0,.042*facing)),front?.216:.113,front?'lilac':'gold',yaw)
    if(!front){
      const fall=(t:number)=>{
        const p=tile(.05+.63*t,.068+.643*t).add(new V(0,0,-.056))
        return p
      }
      chain(g,fall,21,.011)
      gem(g,fall(.579),.129,'gold',s*2.63,.231*s)
      gem(g,fall(1),.192,'lilac',s*2.63,.33*s)
    }
  }
}

function train(root:T.Object3D,s:number){
  lining(panel(root,'lining'),s)
  if(s<0)frontTab(panel(root,'tab'))
  sash(panel(root,'sash'),s)
  const g=panel(root,'train')
  const ribbon=cut(s,[
    [.592,-3.165,.35,.695,-3.146,.239,.013],
    [.963,-3.709,.542,1.194,-3.743,.062,.026],
    [1.355,-4.404,.577,1.512,-4.309,-.155,.043],
    [1.862,-5.025,.279,2.125,-4.985,-.278,.079],
    [2.275,-5.761,-.216,2.657,-5.764,-.635,.032],
    [2.518,-6.496,-.519,2.904,-6.496,-.503,.043],
    [2.65,-7.164,-.561,2.66,-7.164,-.564,.002]
  ])
  surface(g,10,38,(u,v,c)=>{
    const glimmer=clamp(1-abs(u-.34)*2.52)
    c.copy(ink).lerp(indigo,.37+.6*glimmer).lerp(blue,.31*v*glimmer)
      .lerp(plum,.104*clamp((v-.71)*3))
    return ribbon(u,v)
  })
  for(const i of [0,1]){
    hem(g,t=>ribbon(i,t),.012,outline,38)
    hem(g,t=>ribbon(i?.873:.129,.987*t),.012,piping,38)
  }
  embroidery(g,ribbon,.472,.753,.24,.032,'#cf9f97')
  embroidery(g,ribbon,.472,.799,.063,.007,'#f7cfb1')
  const end=ribbon(.5,1)
  gem(g,end,.151,'azure',s*.121,s*.068,true)
  const joint=end.clone().add(new V(0,-.184,0))
  hook(g,joint,.052,s*.124)
  hanging(g,joint,.258,'lilac',s*.231,-s*.139,0,s)
}

function belt(g:T.Object3D){
  // The upper lip spans the gap between the skirt and the articulated torso.
  surface(g,112,5,(u,v,c)=>{
    c.copy(indigo).lerp(ink,v*.62)
    const p=drape(u*tau,0,.11-v*.39)
    p.y-=.088*v
    return p
  })
  surface(g,112,5,(u,v,c)=>{
    c.copy(ink).lerp(indigo,.31+.28*sin(u*tau*9)).lerp(deep,.38*v)
    return drape(u*tau,.089*v,.112)
  })
  hem(g,t=>drape(t*tau,0,.114),.026,outline,112)
  hem(g,t=>drape(t*tau,.014,.129),.019,piping,112)
  hem(g,t=>drape(t*tau,.066,.129),.008,'#deb690',112)
  const hip=(s:number)=>atHeight(s*.652,-3.329,.244)
  const loop=(t:number)=>atHeight(mix(-.652,.652,t),-3.329-.541*sin(pi*t)**.874,.198+.043*abs(1-2*t)**4)
  chain(g,loop,23,.014)
  for(const s of [-1,1]){
    const side=(t:number)=>atHeight(s*mix(.652,2.537,t),-3.329-.319*sin(pi*t),.242-.062*sin(pi*t))
    chain(g,side,21,.009)
    const pin=hip(s)
    rivet(g,pin,.612*s,.157,.071)
    rivet(g,side(1),s*2.534,.162,.063)
    gem(g,pin,.178,'azure',s*.475,s*.381).rotation.x=-.291
    gem(g,side(1),.153,'azure',s*2.595,-s*.276).rotation.x=-.39
    const end=side(.787)
    chain(g,t=>{
      const p=atHeight(pi,-3.326,.203).lerp(end,t)
      p.y-=.219*sin(pi*t)
      p.z-=.353*sin(pi*t)
      return p
    },14)
  }
  gem(g,atHeight(pi,-3.326,.203),.119,'azure',pi)
  chain(g,t=>atHeight(mix(-.652,0,t),-3.329-.092*t-.056*sin(pi*t),.187+.041*(1-t)),9)
  const center=drape(0,.073,.183)
  rivet(g,center,0,.101,.043)
  gem(g,center,.159).rotation.x=-.34

  const ring=atHeight(.717,-3.553,.251)
  hem(g,t=>hip(1).lerp(ring,.81*t),.012,piping,8)
  hook(g,ring,.054,.347)
  hanging(g,ring,.321,'azure',.16,.307,-.394,1)

  const fall=(t:number)=>{
    const p=tab(.072+.594*t+.023*sin(pi*t),.077+.648*t)
    p.z+=.068+.026*clamp(1-8*t)
    return p
  }
  const tail=panel(g,'tab')
  hem(tail,t=>hip(-1).lerp(fall(0),t),.012,piping,6)
  chain(tail,fall,24,.013)
  gem(tail,fall(.532),.139,'gold',-.47,-.093)
  gem(tail,fall(1),.218,'lilac',-.49,-.238)
}

// Keep the gait and the illustration on separate relative shape keys.
function hemMotion(panel:T.Mesh,ranges:ReturnType<typeof sections>){
  const geo=panel.geometry,position=geo.getAttribute('position')
  const shapes=['迈步','裙摆惯性','轻抬','挂坠横摆','挂坠回弹'].map(name=>{
    const attr=new T.BufferAttribute(new Float32Array(3*position.count),3)
    attr.name=name
    return attr
  })
  const p=new V()
  let section=0
  for(let i=0;i<position.count;i++){
    if(i===ranges[section].end)section++
    const {stone,suspension}=ranges[section]
    p.fromBufferAttribute(position,i)
    const {x,y,z}=stone??p
    if(stone&&suspension){
      p.sub(stone)
      shapes[3].setXYZ(i,-p.y*suspension,p.x*suspension,0)
      shapes[4].setXYZ(i,-p.x,-p.y,0)
    }
    const freedom=clamp((-y-3.3)/1.93)**2
    const train=clamp((-y-4.8)/2.72)
    const side=Math.tanh(x*2.2)
    const forward=clamp(z+.21)*Math.exp(-(((abs(x)-.49)/.81)**2))
    const arch=freedom*forward
    shapes[0].setXYZ(i,.026*freedom,.094*side*arch,side*(.143*arch-.195*train))
    shapes[1].setXYZ(i,-.065*freedom-.083*train,.061*side*freedom,.27*side*train)
    shapes[2].setXYZ(i,.022*side*freedom,.076*arch+.046*train,.157*arch-.076*train)
  }
  shapes.splice(3,0,skirtShape(position,ranges))
  geo.morphAttributes.position=shapes
  geo.morphTargetsRelative=true
  panel.updateMorphTargets()
}

export function skirt(parent:T.Group,batch?:(g:T.Group)=>void) {
  const g=group(parent,'星纱裙与垂带')
  lace(panel(g,'lace'))
  panels(panel(g,'panels'))
  for(const side of [-1,1])train(g,side)
  belt(panel(g,'belt'))
  if(batch){
    const ranges=sections(parent)
    batch(parent)
    const dress=parent.children.find(o=>o instanceof T.Mesh)
    if(dress instanceof T.Mesh){
      dress.userData.ranges=ranges.map((r,i)=>[i?ranges[i-1].end:0,r.end,r.piece])
      hemMotion(dress,ranges)
    }
  }
}
