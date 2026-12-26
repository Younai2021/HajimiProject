import * as T from 'three'
import { V, Point, clamp, color, group, mix, polygon, surface, tau, pi } from './geometry'
import { glint, gem, hem, piping, outline } from './costume'

type Ring = [number, number, number, number]
const skin=color('#ffe4d5'),rose=color('#dc8586'),light=color('#fff9f0')
const ink=color('#201936'),navy=color('#433e70')
const velvet=color('#292545'),wash=color('#8479b2'),lining=color('#ecd4fd')
// Horizontal section of neck and bodice. The front and rear depths are independent.
const rings:Ring[]=[
  [-.43,.248,.25,.19],[-.858,.225,.236,.21],[-1.092,.27,.257,.255],
  [-1.177,.378,.303,.288],[-1.216,.537,.315,.294],[-1.291,.756,.342,.309],
  [-1.398,.856,.371,.333],[-1.515,.896,.418,.367],[-1.633,.876,.456,.392],[-1.748,.848,.51,.416],
  [-1.982,.864,.605,.449],[-2.08,.855,.599,.441],[-2.191,.823,.564,.426],
  [-2.35,.752,.468,.414],[-2.585,.662,.417,.395],[-2.78,.614,.409,.39],
  [-2.959,.625,.426,.41],[-3.06,.655,.455,.455],[-3.29,.758,.487,.509],[-3.875,.872,.57,.562]
]
function pos(y:number,a:number,pad=0):Point{
  const sn=Math.sin(a),cs=Math.cos(a)
  const i=clamp(rings.findIndex(r=>r[0]<=y),1,rings.length-1)
  const r=rings[i-1],b=rings[i]
  const t=clamp((y-r[0])/(b[0]-r[0]))
  const interp=(j:number)=>{
    const slope=(k:number)=>{
      const a=rings[k-1],v=rings[k],c=rings[k+1]
      if(!a||!c)return 0
      const prev=(v[j]-a[j])/(v[0]-a[0]),next=(c[j]-v[j])/(c[0]-v[0])
      return prev*next<=0?0:2*prev*next/(prev+next)
    }
    return mix(r[j],b[j],t*t*(3-2*t))+(b[0]-r[0])*t*(1-t)*((1-t)*slope(i-1)-t*slope(i))
  }
  return [(interp(1)+pad)*sn,y,(interp(cs>=0?2:3)+pad)*cs]
}
const satin=color('#7d79b7'),violet=color('#b875df'),lightBlue=color('#92b2f4')
const {sin,cos,abs,max}=Math
// The deltoid turns gently from the collarbone. Apply the same section
// correction to the skin, the shoulder bridge and every layer of fabric.
export function shoulderForm(p:T.Vector3){
  const x=abs(p.x)
  const y=p.y
  const t=smooth(y,-1.813,-1.528)*(1-smooth(y,-1.408,-1.238))
  const across=smooth(x,.07,.614)*(1-smooth(x,.59,1.046))
  p.z+=.072*t*across*Math.tanh(p.z*9)
  return p
}
const point=(y:number,a:number,pad=0)=>shoulderForm(new V(...pos(y,a,pad)))

const metal=color('#d6aa90'),glow=color('#fff1ce'),brass=color('#85544d')
const seamShadow=color('#bd7276')
const peak=(x:number,width:number)=>Math.exp(-((x/width)**2))

// Evaluate a flat pattern on the front or rear surface. Keeping its x positions
// independent of the shoulder radius prevents the straps from curling at the top.
function fitted(x:number,y:number,back:boolean,pad:number){
  const radius=pos(y,pi/2,pad)[0]
  const depth=pos(y,back?pi:0,pad)[2]
  return shoulderForm(new V(x,y,depth*Math.sqrt(max(0,1-(x/radius)**2))))
}

type Trim = (u:number,v:number)=>T.Vector3
function gild(body:T.Object3D,n:number,edge:Trim,highlight:number){
  surface(body,n,4,(u,v,c)=>{
    const gleam=.73*peak(u-highlight,.072)+.22*cos(10*u+.7)
    c.copy(metal).lerp(brass,clamp(.24-gleam+.11*cos(pi*v)))
      .lerp(glow,clamp(gleam+.18*sin(pi*v)))
    if(!v||v===1)c.lerp(ink,.28)
    return edge(u,v)
  })
}

function backClasp(parent:T.Object3D){
  const g=group(parent,'后领四角星',0,-1.233,-.359)
  g.rotation.set(-.306,pi,0,'YXZ')
  const facets=['#e6c7ae','#f3dbbd','#c19988','#97635c','#ac786e','#a97772','#f1d9c6','#c89e89']
  const edge=(i:number,r:number,z:number):Point=>{
    const d=i%2?.397*r:r
    return [.096*d*sin(i*pi/4),.144*d*cos(i*pi/4),z]
  }
  const peak:Point=[0,.006,.053]
  const highlight=(i:number):Point=>{
    const p=edge(i,.91,.01)
    const t=i%2?.201:i%4?.642:.52
    return [p[0]*t,mix(peak[1],p[1],t),mix(peak[2],p[2],t)+.001]
  }
  for(let i=0;i<8;i++){
    const j=i+1
    polygon(g,[[0,0,-.02],edge(i,1,-.02),edge(j,1,-.02)],'#77444d')
    polygon(g,[edge(i,1,-.02),edge(j,1,-.02),edge(j,1,.004),edge(i,1,.004)],'#613443')
    polygon(g,[edge(i,1,.004),edge(j,1,.004),edge(j,.91,.01),edge(i,.91,.01)],'#301e2b')
    polygon(g,[peak,edge(i,.91,.01),edge(j,.91,.01)],facets[i])
    polygon(g,[[0,.006,.055],highlight(i),highlight(j)],'#fff9e3')
  }
}

function collar(body:T.Object3D){
  const collar=group(body,'立领与双尖披肩')
  const root=-1.147
  const neck=(a:number,v:number,pad=.02)=>{
    const f=max(0,cos(a)),b=max(0,-cos(a))
    // The low curved front clears the lower jaw throughout the chin tuck.
    const top=-.873+.011*b*b-.139*f**3-.09*f**34-.021*peak(f-.765,.239)
    return point(mix(top,root,v),a,pad)
  }
  surface(collar,112,15,(u,v,c)=>{
    const a=tau*u
    c.copy(navy).lerp(ink,.38+.19*cos(5*a+.4*v))
      .lerp(satin,.061*peak(v-.819+.071*cos(6*a),.084))
      .lerp(ink,.39*peak(v-.056,.061))
    c.lerp(velvet,.31*peak(v-.92,.097))
    return neck(a,v)
  })
  // Rolled upper lip with a narrow inner lining.
  surface(collar,112,2,(u,v,c)=>{
    c.copy(ink).lerp(navy,.19*v)
    return neck(tau*u,v*.066,.021-.029*v)
  })
  hem(collar,t=>neck(tau*t,0,.021),.008,outline,112)
  // Match both sides of the V at the shoulder seam, turned over the
  // clavicle. All four panels share the last edge loop of the collar.
  const edgeY=(u:number,back:boolean)=>back?
    -1.322-.159*clamp(5*u)+.233*clamp((u-.2)/.8):-1.371-.398*u
  const wingPad=(v:number)=>.02+.017*sin(v*pi/2)
  // Raise both faces of the collar over the rounded VRoid shoulder.
  const drape=(p:T.Vector3)=>{
    const turn=smooth(abs(p.x),.432,.568)*(1-smooth(abs(p.z),.118,.256))
    p.y+=.030*turn*(1-smooth(-p.y,1.254,1.348))
    return p
  }
  for(const s of [-1,1]){
    const bridge=(u:number,v:number,d=0)=>{
      const y=mix(root,-1.248+.031*sin(pi*u),v)
      const side=(back:boolean)=>{
        const q=(y-root)/(edgeY(1,back)-root)
        const x=mix(neck(pi*.5,1).x,back?.561:.618,q)
        const a=Math.asin(clamp(x/pos(y,pi/2,wingPad(q))[0]))
        return [back?pi-a:a,wingPad(q)]
      }
      const a=side(false),b=side(true)
      return drape(point(y,s*mix(a[0],b[0],u),mix(a[1],b[1],u)+d))
    }
    surface(collar,30,10,(u,v,c)=>{
      c.copy(velvet).lerp(navy,.53+.27*sin(pi*u)).lerp(ink,.18*peak(v-.1,.12))
      return bridge(u,v)
    })
    hem(collar,t=>bridge(t,1),.008,outline,30)
    gild(collar,30,(u,v)=>bridge(u,.709-.122*v,.003),.39)
  }
  for(const s of [-1,1])for(const back of [false,true]){
    const angle=(u:number)=>back?pi-s*pi*u/2:s*pi*u/2
    gild(collar,32,(u,v)=>{
      const a=angle(u)
      const h=neck(a,0).y-root
      const d=mix(.022+.016*v,.016+.019*v,back?clamp((1-u)*3):0)
      return neck(a,clamp(d/h),.025)
    },back?.025:.46)
    const wing=(u:number,v:number,d=0)=>{
      const p=neck(angle(u),1)
      const edge=edgeY(u,back)
      const y=mix(root,edge,v)
      const x=mix(p.x,s*u*(back?.561:.618),v)
      return drape(fitted(x,y,back,wingPad(v)+d))
    }
    surface(collar,36,20,(u,v,c)=>{
      const light=clamp((v-.52+.25*u+.07*sin(pi*u))*19)
      const fold=clamp(.42+.39*cos(u*5-.54)+.2*cos(u*11+.61*v))
      c.copy(velvet).lerp(navy,.25+.37*fold)
        .lerp(wash,light*(.058+.046*fold)).lerp(ink,.32*clamp(4*(u-.7)))
        .lerp(ink,.33*peak(.096-v-.061*cos(11*u),.115))
        .lerp(satin,.086*peak(v-.49+.07*cos(8*u),.043)*clamp(.83-u))
      return wing(u,v)
    })
    hem(collar,u=>wing(u,1,.001),.009,outline,30)
    if(!back)hem(collar,t=>wing(1,.161+.839*t),.008,outline,20)
    // A constant-width woven stripe on both lower edges. The V remains sharp
    // even though the underside of the collar sits on the shoulder curve.
    gild(collar,30,(u,v)=>{
      const height=abs(wing(u,1).y-root)
      return wing(u,1-(.026+.02*v)/height,.007)
    },.41)
    if(!back)gild(collar,25,(v,u)=>wing(.91+.031*u,.124+.876*v,.006),.31)
  }
  backClasp(collar)
  const throat=gem(collar,new V(0,-1.196,.353),.096,'gold')
  throat.rotation.x=-.319
  for(const s of [-1,1]){
    const p=fitted(s*.17,-1.358,false,.049)
    const light=gem(collar,p,.047,'gold',s*.12)
    light.rotation.x=-.316
  }
  hem(collar,t=>new V(0,-1.15-.784*t,.334+.294*t-.014*sin(t*pi)),.011,'#b88a6e',22)
  const clasp=gem(collar,new V(0,-1.468,.45),.196)
  clasp.scale.x*=1.23
  clasp.rotation.x=-.399
  const drop=gem(collar,new V(0,-1.842,.597),.211,'lilac')
  drop.scale.x*=1.12
  drop.rotation.x=-.288
}

function bodice(body:T.Object3D){
  const chest=group(body,'上衣与后背吊带')
  const upper=(a:number)=>{
    const s=abs(sin(a))
    return cos(a)>=0 ? -1.644-.521*(1-s)**2.1-.192*s**6 :
      -1.836-.325*(1-s**1.25)**.79-.051*clamp(1-s/.111)
  }
  const bodice=(a:number,v:number,pad=.044)=>{
    const s=abs(sin(a)),front=cos(a)>=0
    const base=front ? -2.215-.195*s-.086*abs(sin(2*a)) : -2.636+.226*s**7
    const lower=base-(.427*s**2.4+.033)*clamp(.61-2.21*cos(a))
    return point(mix(upper(a),lower,v),a,pad)
  }
  surface(chest,144,25,(u,v,c)=>{
    const a=tau*u,s=abs(sin(a))
    const shine=clamp(cos(6.6*s-2.71)*.28+.48-.24*v)
    const p=bodice(a,v)
    if(cos(a)>=0){
      // A broad lavender reflection, broken by the dart and the folds
      // tucked under the ribbon. Keep the lower half dark and matte.
      const gleam=p.y+1.97-.063*sin(4.4*s)+.033*cos(8.1*s)
      const rim=peak(s-.624,.053)
      const fold=peak(v-.78+.22*s,.042)*peak(s-.562,.39)
      c.copy(velvet).lerp(navy,.39+.58*shine)
        .lerp(wash,.16*shine*peak(gleam,.148))
        .lerp(ink,.56*(1-smooth(gleam,-.11,-.06)))
        .lerp(ink,.26*clamp(2.6*s-1.72)+.19*rim)
        .lerp(satin,.088*fold+.12*peak(gleam-.043,.028)*shine)
        .lerp(ink,.34*peak(v-.117,.056))
      c.lerp(lining,.21*peak(v-.088,.062)*peak(s-.394,.063))
    }else{
      const fold=smooth(v+.81*s,.693,.793)
      c.copy(navy).lerp(ink,.16+.29*fold+.33*(1-shine))
        .lerp(satin,.096*clamp(.793-abs(s-.22))*clamp(2-5*v))
        .lerp(ink,.25*peak(s-.486-.13*v,.048))
    }
    c.lerp(ink,clamp((v-.61)*3)*.26)
    return p
  })
  hem(chest,t=>bodice(t*tau,0,.046),.01,outline,112)
  hem(chest,t=>bodice(t*tau,1,.049),.009,outline,112)

  for(const s of [-1,1]){
    gild(chest,32,(u,v)=>{
      const a=pi-s*u*pi/2
      const h=.048+.079*clamp(1-abs(sin(a))/.108)
      return point(upper(a)-mix(.005+h*v,.056+.018*v,clamp(13*u-12)),a,.051)
    },.319)
    gild(chest,48,(u,v)=>bodice(s*u*pi/2,.06+.032*v,.052),.267)
    const seam=(t:number)=>bodice(pi-s*(.517+.066*t),.07+.891*t,.053)
    hem(chest,seam,.005,'#bd9fe3',18)
    const strap=(u:number,t:number,off=.014)=>{
      const x=.182+.363*t+.016*sin(pi*t)+.063*(u-.5)
      return fitted(s*x,-1.349-.813*t,true,off)
    }
    surface(chest,6,23,(u,t,c)=>{
      c.copy(ink).lerp(navy,.27+.43*sin(u*pi)*peak(t-.51,.24))
      if(u===0||u===1)c.set('#1b122f')
      return strap(u,t,.014+.006*sin(pi*u))
    })
    for(const i of [0,1])hem(chest,t=>strap(i,t),.004,outline,18)
    const dart=(t:number)=>bodice(s*(.628+.056*sin(t*pi)),t,.055)
    hem(chest,dart,.006,'#c7a07a')
    glint(chest,dart(.198),.057,'#fff9ef',s*.43)
    glint(chest,bodice(s*.323,.106,.061),.035,'#fffaee')
    gem(chest,dart(.887),.035,'gold',s*.41)
  }
}

// The two torso panels and the upper arms share this 32-point armhole.
// Its top and bottom close on the lateral meridian. Adjacent arm vertices
// gradually transfer to the shoulder joint, leaving that shared loop fixed.
const armTop=-1.216,armBottom=-1.748
const warmShadow=color('#ad6068'),neckShade=color('#d48d89')
const smooth=T.MathUtils.smoothstep
function opening(y:number){
  if(y>=armTop||y<=armBottom)return pi*.5
  const t=(y-armTop)/(armBottom-armTop)
  const x=mix(.537,.848,t)-.058*sin(pi*t)
  return Math.asin(clamp(x/pos(y,pi/2)[0]))
}

function complexion(c:T.Color,p:T.Vector3,a:number) {
  const x=abs(p.x),y=p.y,f=cos(a),front=clamp(f)
  c.copy(skin).lerp(rose,.082*(1-f))
    .lerp(light,.28*clamp(-y-.87)*abs(sin(2*a)))
  c.lerp(light,front**5*.57*clamp(4*(y+2.31)))
  // Cool bounce light on the shoulder, and a narrow collar shadow.
  c.lerp(light,.27*peak(y+1.424,.165)*clamp(x*2.4))
  const edge=-.757-.225*front**2
  const shadow=smooth(y-edge,-.185,.03)
  c.lerp(neckShade,.32*smooth(y,-1.385,-.87)+.233*shadow)
    .lerp(warmShadow,.41*smooth(y-edge,-.009,.047))
  if(f<0){
    const shoulder=peak(x-(.207+.114*peak(y+1.94,.18)),.074)
    c.lerp(light,.36*clamp(1-abs(y+1.617)*1.67))
    c.lerp(rose,.31*shoulder*peak(y+1.86,.281)+.312*peak(x,.039)*peak(y+2.075,.296))
    c.lerp(seamShadow,.114*clamp((y+1.09)*4))
    c.lerp(rose,.15*peak(y+1.497,.196)*clamp(1.4-x*1.42))
  }else{
    c.lerp(rose,.128*peak(y+1.418+.12*x,.091)*clamp(1-x*1.77))
    // Reflected warmth along the high collar and around each armhole.
    c.lerp(rose,.14*peak(x-.498,.172)*peak(y+1.34,.14))
      .lerp(neckShade,.14*peak(y+1.73,.148)*peak(x-.73,.076))
  }
  if(y<-2.39)c.lerp(rose,.25*clamp((y+2.89)*2.3)+.14*clamp((-y-2.85)*4))
}
export function socket(a:number,c:T.Color){
  const y=mix(armTop,armBottom,.5-.5*sin(a))
  const side=opening(y),theta=cos(a)>0?side:pi-side
  const p=new V(...pos(y,theta))
  complexion(c,p,theta)
  return p
}

export function torso(parent:T.Object3D) {
  const body=group(parent,'肩颈与衣装')
  const rows=[
    ...Array.from({length:24},(_,i)=>mix(-.435,armTop,i/24)),
    ...Array.from({length:16},(_,i)=>mix(armTop,armBottom,.5-.5*cos(pi*i/16))),
    ...Array.from({length:51},(_,i)=>mix(armBottom,-3.815,i/50))]
  for(const back of [false,true]){
    surface(body,56,rows.length-1,(u,v,c)=>{
      const y=rows[Math.round(v*(rows.length-1))]
      const a=(back?pi:0)+(u*2-1)*opening(y)
      const p=point(y,a)
      // Tuck the unseen hem beneath the V-shaped waist, including the
      // steep side cuts. It should stay below the belt when bowing.
      const tuck=smooth(-y,3.056-.096*sin(a)**2,3.466)
      p.x*=1-.146*tuck
      p.z*=1-.11*tuck
      complexion(c,p,a)
      return p
    })
  }
  surface(body,10,6,(u,v,c)=>{
    const w=sin(pi*v),a=(u-.5)*.071*w
    c.copy(skin).lerp(rose,clamp((.46-abs(.48-u))*2)*w)
      .lerp(color('#9e544e'),.37*clamp((.19-abs(.42-u))*8)*w)
    return point(-3.022-.12*(v-.5),a,.003)
  })

  collar(body)
  bodice(body)

  for(const s of [-1,1]){
    // Panels meet in a chevron on the front and overlap into a cross on the back.
    const wrap=(u:number,v:number,d=0)=>{
      const a=s*u*(pi+1.15)
      const back=clamp((abs(a)-1.54)/.75)
      const y=mix(-2.19-.34*sin(abs(a)),-2.526+.194*sin(abs(a)-pi),back)
      const pointY=y-(.302-.076*back)*v-.069*clamp((.26-u)*7)*v+.093*clamp((u-.902)*10)
      const height=.078+d+(s>0?.025:-.003)*back-.073*clamp((u-.925)*13.4)
      return point(pointY,a,height-.014*clamp(abs(sin(a))**4))
    }
    surface(body,104,14,(u,v,c)=>{
      const shine=clamp(.377+.29*cos(8*u-.66)+.182*sin(19*u+.53*v)+.052*s)
      const cut=sin(7.5*u+.14*v+.01*s)
      const folded=clamp((cut-.703)*7)
      const dark=peak(11.1*u-.089*v-.812,.092)*sin(pi*v)
      c.copy(violet).lerp(satin,.159+.114*cos(12*u)).lerp(ink,.495*clamp(.97-1.33*shine))
        .lerp(lightBlue,.42*clamp((.146-v)*9)*shine)
        .lerp(lining,.108*(1-folded)*shine+.043*peak(cut-.4,.11))
        .lerp(velvet,.14*dark+.145*folded*(1-shine)+.12*peak(u,.053))
      c.lerp(light,.081*clamp(8*(v-.8))).lerp(ink,.15*peak(v-.112,.032))
      return wrap(u,v)
    })
    hem(body,t=>wrap(t,0,.005),.009,outline,104)
    hem(body,t=>wrap(t,1,.005),.01,outline,104)
    hem(body,t=>wrap(t,.936,.009),.005,'#e0b3fb',104)
    hem(body,t=>wrap(t,.117,.007),.004,'#9463b8',104)
    // Triangular linings continue into the longer side sashes below the waist.
    for(const back of [false,true]){
      const wing=(u:number,v:number,d=0)=>{
        const angle=mix(.079+.923*v,1.53+.096*v,u)
        const a=back?pi-s*angle:s*angle
        const y=back?-2.536-.081*u-.749*v:-2.424-.146*u-.785*v
        return point(y,a,(back?.031:.037)+d)
      }
      surface(body,17,15,(u,v,c)=>{
        const panel=back?0:clamp(18*(1.058-u-1.32*v))
        c.copy(navy).lerp(ink,.53*v).lerp(violet,.51*clamp(u*1.42-.49))
          .lerp(lightBlue,.98*panel).lerp(violet,.32*panel)
        return wing(u,v)
      })
      hem(body,t=>wing(0,t,.008),.011,outline)
      hem(body,t=>wing(.054,t,.009),.009,piping)
    }
    hem(body,t=>wrap(.006+.022*(1-abs(2*t-1)),.153+.387*t,.005),.005,'#915eae',10)
    const tab=wrap(.21,.84,.012)
    gem(body,tab,.105,'gold',s*.7)
    const charm=tab.clone().add(new V(.048*s,-.141,-.065))
    gem(body,charm,.056,'gold',s*.76)
    hem(body,t=>tab.clone().lerp(charm,t),.006,piping,4)
  }

  hem(body,t=>new V(0,-2.13-.49*t,.657-.163*t),.015,'#936f82',10)
  gem(body,new V(0,-2.212,.648),.136,'gold').rotation.x=.337
  gem(body,new V(0,-2.535,.533),.229).rotation.x=.313
  gem(body,new V(0,-2.641,-.514),.203,'azure',pi)
}
