import { socket,shoulderForm } from './torso'
import * as T from 'three'
import { V, clamp, color, group, mix, pi, polygon, sample, surface, tau } from './geometry'
import type { Point } from './geometry'

const flesh = color('#ffe4d5'), blush = color('#e8978e'), cream = color('#fff7e2')
const pearl = color('#fff9f1'), lilac = color('#b1a0d5')
const navy = color('#474378'), dark = color('#241e4b'), satin = color('#766bad')
const bronze = color('#bc845c')
const ribbon=color('#dabaf5'), piping=color('#302140')

const rose=color('#d47e83')
const peak=(x:number,r:number)=>Math.exp(-((x/r)**2))

export const wrist = new V(1.908,-4.108,-.13)

// Flatten the inside of the upper arm and its gathers against the bodice.
const fitted=(d:number)=>clamp((.297-d)*4)
const underarm=(d:number,sin:number)=>.191*fitted(d)*clamp(-sin)**1.23

// Clear the raised piping at the side of the dress. Shape the inside of
// the sleeve and the arm guide together to preserve the lining clearance.
function sideSeam(p:T.Vector3){
  const ease=T.MathUtils.smoothstep
  const belt=ease(-p.y,1.789,1.926)*(1-ease(-p.y,2.133,2.378))
  p.x+=.047*belt*(1-ease(p.x,.88,1.057))
  return p
}

function skin(c:T.Color,sin:number,cos:number,shadow:number){
  c.copy(flesh).lerp(blush,shadow+.26*Math.abs(sin)**3).lerp(cream,.47*cos*cos)
}

// This fitting guide supplies the sleeve clearances and animated armhole.
// Blender removes the guide when it fits the two VRoid arm islands.
function anatomy(parent:T.Object3D,rings:number[][],palm:T.Group) {
  const orientation=new T.Quaternion(),axis=new V(0,0,1)
  const {sin,cos}=Math
  function tube(a:number,v:number,c:T.Color){
    const ca=cos(a),sa=sin(a)
    orientation.setFromAxisAngle(axis,.44*clamp((v-.21)*1.7)).slerp(palm.quaternion,clamp((v-.794)/.206))
    skin(c,sa,ca,.064+.046*sin(v*tau*2))
    c.lerp(rose,.254*peak(v-.981,.022)*clamp(-ca))
    c.lerp(blush,.36*clamp(-sa)**2*clamp((v-.153)*6)*clamp((.471-v)*9))
    const fit=underarm((v*11-4)/6,sa)*clamp((v-.298)*14)
    return sideSeam(new V(sample(rings,v,3)*sa,0,sample(rings,v,4)*ca).applyQuaternion(orientation)
      .add(new V(sample(rings,v,0)+fit,sample(rings,v,1),sample(rings,v,2))))
  }
  // x and y of the front, deltoid and armpit, then the two depths.
  // Unlike a capped cylinder, each oblique loop spans the turn from the
  // collarbone over the shoulder and descends continuously to the sleeve.
  const levels=[
    [.739,.757,.823,-1.464,-1.241,-1.735,.283,.242],
    [.835,.933,.805,-1.481,-1.268,-1.732,.300,.266],
    [.911,1.079,.807,-1.536,-1.327,-1.757,.31,.285],
    [.978,1.167,.845,-1.622,-1.457,-1.790,.311,.263],
    [1.03,1.239,.920,-1.764,-1.666,-1.859,.296,.233]
  ]
  const shoulderTone=new T.Color(),armTone=new T.Color(),under=color('#c47879')
  const weights:number[]=[]
  const loops=30,rows=loops+22
  const join=15/36
  const geom=surface(parent,32,rows,(u,v,c)=>{
    // The loop runs clockwise down the arm so the connected palm and
    // fingers keep the donor's outward winding.
    const a=-tau*u, ca=cos(a), sa=sin(a)
    const j=Math.round(rows*v)
    if(j>=loops){
      weights.push(-1)
      return tube(a,mix(join,1,(j-loops)/(rows-loops)),c)
    }
    const start=socket(a,shoulderTone)
    const end=tube(a,join,armTone)
    const path=levels.map(([x,xt,xb,y,yt,yb,f,b])=>[
      x+(sa>0?xt-x:x-xb)*sa,
      y+(sa>0?yt-y:y-yb)*sa,ca*(ca>=0?f:b)
    ])
    path.unshift(start.toArray())
    path.push(end.toArray())
    const t=j/loops
    const p=new V(sample(path,t,0),sample(path,t,1),sample(path,t,2))
    const armpit=peak(sa+1,.332),upper=peak(sa-.58,.38)
    const apron=peak(t-.44,.235)
    c.copy(shoulderTone).lerp(armTone,T.MathUtils.smoothstep(t,0,1))
    const light=.39*upper*apron+.26*peak(t-.208,.163)*(1-armpit)
    c.lerp(cream,light).lerp(blush,.21*peak(t-.6,.199)*clamp(sa))
      .lerp(under,.37*apron*armpit+.21*peak(t-.315,.078)*peak(sa+.707,.21))
    const gleam=peak(t-.488,.046)*peak(sa-.773,.088)
    c.lerp(cream,.98*gleam)
    weights.push(T.MathUtils.smoothstep(t,0,.955))
    return shoulderForm(p)
  }).geometry
  geom.setAttribute('deltoid',new T.Float32BufferAttribute(weights,1))
}

// Bind the controller in palm space. Blender fits one connected VRoid skin
// to these metacarpal and knuckle pivots, including the thumb saddle.
function hand(){
  const palm=new T.Group()
  palm.position.copy(wrist)
  palm.rotation.set(.172,1.379,.629,'ZXY')
  palm.updateMatrix()
  const digit=(name:string,root:Point,pip:Point,turn:number,curl:number)=>({
    name,base:new V(...root).applyMatrix4(palm.matrix),
    knuckle:new V(...pip).applyMatrix4(palm.matrix),turn,curl
  })
  const digits=[
    digit('食指',[-.166,-.425,0],[-.16854,-.69613,.00337],.094,-.023),
    digit('中指',[-.055,-.449,0],[-.01335,-.74176,.00337],-.172,.235),
    digit('无名指',[.052,-.429,0],[.10939,-.69724,.00337],-.246,.311),
    digit('小指',[.149,-.398,0],[.24803,-.60711,.00337],-.35,.373),
    digit('拇指',[-.113,-.134,-.031],[-.26668,-.3424,-.06497],.156,.195)
  ]
  return {palm,digits}
}

function sleeves(parent:T.Object3D){
  // Distance runs along the arm. The back seam aligns with the point of
  // the gold-trimmed slit so all three strips keep a continuous edge.
  const path=[
    [1.008,-1.692,-.021,.287,.296],[1.135,-2.084,-.08,.269,.282],
    [1.251,-2.487,-.166,.26,.279],[1.377,-2.89,-.21,.251,.27],
    [1.537,-3.29,-.201,.309,.319],[1.723,-3.683,-.171,.398,.41],
    [wrist.x,wrist.y,wrist.z,.466,.478]
  ]
  const {sin,cos,abs}=Math
  const ease=T.MathUtils.smoothstep
  const plum=color('#896da7'),light=color('#fff5db'),creamGold=color('#ecc799')
  function point(a:number,d:number,extra=0){
    const roll=.255+.156*clamp(d*1.81-.55)
    const x=(sample(path,d,3)+extra)*sin(a)
    const drift=Math.max(0,d-1)*2.61
    // Ease the inside edge away from the bodice under the raised arm.
    const easeSeam=.015*ease(-sin(a),.78,.982)*(1-ease(d,.095,.185))
    return sideSeam(new V(sample(path,d,0)+x*cos(roll)+drift*.399+.71*underarm(d,sin(a))+easeSeam,
      sample(path,d,1)+x*sin(roll)-drift*.915,
      sample(path,d,2)+(sample(path,d,4)+extra)*cos(a)+drift*.06+.061*fitted(d)))
  }
  const turn=(a:number)=>.067+.007*sin(3*a+.4)+.003*cos(6*a)
  const silk=(a:number)=>.13+.006*sin(4*a)+.003*cos(6*a)
  const top=(a:number)=>.263+.011*sin(2*a+.61)+.044*clamp(sin(a))**5
  const notch=22*tau/72
  const split=(a:number)=>clamp(1-abs(a-notch)/(7*tau/72))
  const edge=(a:number)=>.898-.015*cos(a)+.008*cos(2*a+.32)+
    .075*ease(a,1.05,1.82)*(1-ease(a,3.2,4.55))-.209*split(a)

  // Two turned-over folds at the shoulder, with a full return across the
  // visible gap between the flared top and the inside of the sleeve.
  for(const upper of [true,false]){
    const pinch=(a:number)=>.42+.29*cos(3*a+.33)+.044*sin(6*a)
    const fabric=(a:number,v:number,inset=0)=>{
      const crease=cos(11*a+.46*sin(4*a)+.45*v)
      const d=mix(upper?turn(a):silk(a),upper?silk(a)+.036:top(a)+.05,v)
      const flare=.82+.18*sin(a)
      const r=upper?.014+(.074+.014*crease)*flare*(1-v)**1.63-.034*ease(v,.42,1):
        .011+(.053*flare+.016*crease)*(1-v)**2+.006*crease+.016*sin(pi*v)-.007*v**4+
          .022*peak(v-.182-.061*cos(3*a),.187)-.009*peak(v-.413,.143)+.009*peak(v-pinch(a)-.072,.089)
      return point(a,d+.019*inset,r-.153*inset)
    }
    surface(parent,64,upper?7:13,(u,t,c)=>{
      const a=tau*u,k=pinch(a)
      const v=upper?t:t<.5?mix(0,k-.013,t*13/6):mix(k+.013,1,(t*13-7)/6)
      const crease=cos(11*a+.46*sin(4*a)+.45*v)
      const bend=v-k
      const shade=clamp(.19-.138*crease-.12*cos(a)+.144*v+.128*clamp((.25-crease)*4))
      if(upper){
        c.copy(ribbon).lerp(lilac,.31+.35*shade)
          .lerp(navy,.33*clamp((-crease-.357)*4)+.23*clamp(v*2-.47))
          .lerp(pearl,.31*clamp(crease-.24))
      }else{
        c.copy(pearl).lerp(lilac,.57*shade+.39*peak(v,.18))
          .lerp(plum,.43*clamp(1+6*bend)*Number(bend<0)+.19*ease(v,.68,.91))
          .lerp(pearl,.64*peak(bend-.126,.167))
      }
      if(!v)c.lerp(piping,upper?.74:.52)
      return fabric(a,v)
    })
    surface(parent,64,upper?3:1,(u,v,c)=>{
      c.copy(piping).lerp(plum,.72-.31*v)
      // A short turned hem sits against the fitted arm.
      return fabric(tau*u,0,v*(upper?.222:.161))
    })
  }

  // Asymmetric compression at the elbow. The two oblique ridges die
  // away on opposite sides while a third fold opens into the bell.
  const foldLines=(a:number)=>{
    const first=Math.max(top(a)+.071,.374-.032*sin(2*a-.56)+.011*cos(4*a))
    const second=Math.max(first+.054,.472+.033*sin(2*a+.171)-.012*cos(a))
    const third=Math.max(second+.055,.565+.038*sin(a-.56))
    return [first,second,third]
  }
  const gather=(a:number,d:number)=>{
    const [h,l,s]=foldLines(a)
    const high=d-h,low=d-l,side=d-s
    const rib=(k:number)=>peak(k,.033)-.77*peak(k+.041,.019)
    return rib(high)*(.7+.33*sin(a))+.91*rib(low)*(.78-.214*cos(a*2))+.54*rib(side)
  }
  const outside=(a:number,d:number,pad=0)=>{
    const wing=(.041+.164*clamp(sin(a))**5)*clamp(1-12.7*(d-top(a)))
    const tuck=.049*clamp(1-9*abs(d-.64))*clamp(3*(cos(a+.66)-.665))
    const flute=sin(5*a+3.4*d)+.41*sin(8*a-4*d)
    const flare=.029*ease(d,.66,.906)+.017*flute*ease(d,.442,.834)
    return point(a,d,.038+.043*gather(a,d)+wing+flare-tuck+pad)
  }
  function metal(c:T.Color,a:number,v:number){
    const flash=peak(cos(a*3+.35),.41)+.43*clamp(.42+sin(13*a))
    c.copy(creamGold).lerp(bronze,clamp(.38+.28*sin(5*a)-.26*cos(a-.13)+.31*v))
      .lerp(light,clamp(.69*flash+.18*sin(pi*v)))
    if(!v||v===1)c.lerp(piping,.29)
  }
  const sleeveRoot=parent.parent!
  const vertexCount=()=>{
    let total=0
    sleeveRoot.traverse(o=>{if(o instanceof T.Mesh)total+=o.geometry.attributes.position.count})
    return total
  }
  // From the side the unraised cuff is a mitred V. The short front edge
  // is nearly vertical, while the longer edge falls toward the back.
  const changes:[number,T.Vector3][]=[]
  const axis=new V(.399,-.915,.06).normalize()
  function pleat(a:number,d:number){
    const k=a*72/tau,top=edge(a)
    const f=ease(d,.567,top)
    const tip=k<=15?mix(0,16.55,k/15):k<=22?mix(16.55,15.39,(k-15)/7):
      k<=29?mix(15.39,24.68,(k-22)/7):k<=36?mix(24.68,36,(k-29)/7):k
    const rise=k<=15?.207*ease(k,0,10)+.023*sin(k*.628)*clamp(1-k/10)-.082*ease(k,12,15):
      k<=22?.125*(22-k)/7:k<=29?-.123*ease(k,24,29):-.123-.153*ease(k,29,36)
    const bevel=.146*ease(k,13,15)*(1-ease(k,21,24))*clamp((top-d)/.048)
    const angle=((k-tip)*tau/72+bevel)*f
    const pivot=new V(sample(path,d,0),sample(path,d,1),sample(path,d,2))
    return (id:number,p:T.Vector3)=>{
      const delta=p.clone().sub(pivot).applyAxisAngle(axis,angle).add(pivot)
        .addScaledVector(axis,rise*f*(1-ease(k,36,48))).sub(p)
      const radial=p.clone().sub(pivot).applyAxisAngle(axis,angle).normalize()
      delta.addScaledVector(radial,(.084*ease(k,6,14)*(1-ease(k,20,25))+.061*ease(k,19,24)*(1-ease(k,29,36)))*f)
      changes.push([id,delta])
      return p
    }
  }
  let shellVertex=vertexCount()
  // The gilt edges share rings with the fabric. This keeps the lining,
  // narrow fillet and raised hem together throughout the elbow bend.
  const rows=47
  surface(parent,72,rows,(u,v,c)=>{
    const a=tau*u,i=Math.round(v*rows),start=top(a),end=edge(a)
    const width=1+.47*ease(split(a),0,.345)
    let d=0,bias=0
    if(i<=4){
      d=start+[0,.002,.007,.01,.012][i]
      metal(c,a,i/4)
      bias=.004*sin(pi*i/4)
    }else if(i>=37){
      const j=i-37
      d=end-[.062,.059,.056,.054,.051,.031,.026,.019,.007,.002,0][j]*width
      if(j<4){
        metal(c,a,j/3)
        const fade=ease(split(a),0,.161)
        c.lerp(ribbon,.714*(1-fade)).lerp(navy,fade*.978)
      }
      else if(j>=6)metal(c,a,(j-6)/4)
      else c.copy(navy).lerp(dark,.45+.24*cos(5*a))
      bias=j>=6?.006*sin((j-6)*pi/4):.002*sin(j*pi/3)
    }else{
      const [h,l,s]=foldLines(a)
      const breaks=[start+.014,start+.029,mix(start,h,.54),h-.027,h-.019,h-.012,h-.009,h+.003,h+.019,
        mix(h,l,.54),l-.017,l-.011,l-.008,l+.003,l+.019,mix(l,s,.51),s-.023,s-.018,s-.01,s+.001,s+.014]
      d=i<26?breaks[i-5]:mix(s+.024,end-.067*width,(i-26)/10)
      const g=gather(a,d),ray=cos(a*3+.26)+.42*sin(a*6+1.8*d)
      const crease=clamp((-g-.125)*2.5)
      const pinch=i>=8&&i<=10?clamp(.39+.63*sin(2*a+.235)):
        i>=14&&i<=16?clamp(.43+.72*cos(2*a+.502)):
        i>=20&&i<=22?clamp(.25+.79*cos(3*a-1)):0
      const cast=clamp(1.24-abs(sin(3*a+4.31*d))*2.3)*ease(d,.506,.74)
      c.copy(navy).lerp(dark,clamp(.291-.143*ray-.29*g+.421*crease+.478*cast))
      c.lerp(satin,.16*clamp((ray+.58*g-.703)*4)+.12*clamp((g-.28)*3))
      c.lerp(dark,.864*pinch)
      if(i===5)c.lerp(dark,.73)
      const liningTurn=ease(d,.617,.794)*peak(a-2.218,.311)
      c.lerp(satin,.823*liningTurn).lerp(ribbon,.166*liningTurn*peak(a-2.125,.112))
    }
    const p=outside(a,d,bias)
    const id=shellVertex++
    if(i>=26&&a<tau*48/72)pleat(a,d)(id,p)
    return p
  })
  for(const cap of [true,false]){
    surface(parent,72,2,(u,v,c)=>{
      const a=tau*u,d=cap?top(a):edge(a)
      c.copy(piping).lerp(navy,.42*clamp(v*3)).lerp(dark,.76*v)
      const id=shellVertex++
      if(!cap){
        const p=outside(a,d,-.014*v)
        return a<tau*48/72?pleat(a,d)(id,p):p
      }
      return outside(a,d).lerp(point(a,d+.041,-.024),v)
    })
  }

  const start=vertexCount()
  // The pale lining rolls back on itself. Staggered crests give the
  // ruffles broad white facets and small lavender curls at their tips.
  const wave=(a:number)=>9*a+.54*sin(3*a)+.186*sin(5*a)
  const hem=(a:number)=>1.065+.026*sin(wave(a))+.014*cos(3*a)
  const lining=(a:number,v:number,inset=0)=>{
    const f=cos(wave(a)+.77*(1-v)),k=ease(v,.415,1)
    const hold=(peak(1-cos(a+.207),.283)+.64*peak(1-cos(a-1.09),.175))*(1-ease(v,.26,.712))
    const d=mix(.694,hem(a),v)+.016*hold
    const braid=(.011*peak(a-3.565,.063)-.009*peak(a-3.411,.073))*ease(v,.38,.73)
    const turnUnder=.085*peak(1-cos(a-.699),.342)+.042*peak(a-1.354,.206)
    const r=-.047+(.118+.07*f+.014*cos(5*a)-turnUnder)*k**2.31-.01*peak(v-.54,.142)+braid-.058*hold
    // Let a pleat open only after it clears the edge, especially at the
    // longer rear quarters where the cuff would cut through a raised fold.
    const angle=a+.056*k*sin(wave(a))
    const clearance=.004+.147*ease(d-edge(angle),-.009,.084)
    return point(angle,d,Math.min(r,clearance)-inset)
  }
  for(const inside of [false,true]){
    surface(parent,90,13,(u,v,c)=>{
      const a=tau*u,fold=sin(wave(a)+.77*(1-v))
      const recess=clamp((cos(wave(a)+.34-.82*v)+.276)*1.73)
      const crease=peak(v-.754-.064*fold,.044)
      if(inside){
        c.copy(lilac).lerp(pearl,.184+.359*v+.29*fold).lerp(dark,.398*(1-v))
          .lerp(plum,.244*recess+.21*crease)
          .lerp(pearl,.433*peak(v-.913,.104)*clamp(-fold))
      }
      else{
        const facet=clamp((fold-.36+.422*cos(5*a+4*v))*2.42)
        c.copy(pearl).lerp(lilac,clamp(.126+.152*fold+.639*(1-v)**2+.486*facet))
        c.lerp(plum,.313*peak(v-.698-.066*fold,.082)+.31*crease*recess)
        c.lerp(pearl,.44*peak(v-.854,.091)*clamp(-fold))
        // Contrast seam on the bias, visible inside the open bell.
        const j=Math.round(u*90)
        if(j>=48&&j<=54){
          const shade=c.clone()
          if(j===49||j===50)c.copy(navy).lerp(plum,j===49?.16:.74)
          else if(j===51||j===52)metal(c,a*4,j===51?.12:.79)
          else if(j===53)c.copy(ribbon).lerp(plum,.38)
          else c.copy(plum).lerp(pearl,.564)
          c.lerp(shade,1-ease(v,.412,.637)+.17*ease(v,.851,1))
        }
      }
      if(v===1)c.lerp(piping,.37)
      return lining(a,v,inside?.011:0)
    })
  }
  surface(parent,90,1,(u,v,c)=>{
    c.set('#765580')
    return lining(tau*u,1,.011*v)
  })
  surface(parent,48,3,(u,v,c)=>{
    c.copy(dark).lerp(lilac,.053+.354*v)
    const a=tau*u,hold=peak(1-cos(a+.207),.283)+.64*peak(1-cos(a-1.09),.175)
    return point(a,mix(.642,.694,v)+.016*hold,mix(-.055,-.058,v)-.058*hold)
  })

  // Two lappets share a hinge between the gold hem and the ruffle.
  // Keep local cloth and gem coordinates through batching. The right
  // panel folds out from under the cuff as the index finger lifts.
  const illustrated=sleeveRoot.scale.x<0
  const panel:Point[]=[]
  // Both leaves have a turned hem and their own lining. Keep pairs of
  // corresponding vertices so the two skins can turn together when raised.
  type Leaf={first:number,cols:number,rows:number,point:(u:number,v:number,bias:number)=>T.Vector3,pale:boolean}
  const leaves:Leaf[]=[]
  let innerPoint!:Leaf['point']
  sleeveRoot.userData.sleevePanel={start:vertexCount(),coords:panel}
  for(const inner of [true,false]){
    const cut=(u:number,v:number,bias:number)=>{
      const a=mix(-.144,1.155,u)+.174*v*(1-u)
      const d=mix(.84,.989+.04*clamp(1-u*2.55)+.009*sin(4*u),v)
      const r=-.021+(.139+.026*sin(4.71*u))*v**2.54+bias
      return {a,d,r}
    }
    const at=(u:number,v:number,bias=0)=>{
      if(!inner){
        const p=cut(u,v,bias)
        return point(p.a,p.d,p.r)
      }
      const anchor=cut(.125+.75*u,1,bias)
      return point(anchor.a+(.472-.251*u)*v,anchor.d+.061*v,anchor.r+.014*v+.037*sin(pi*v))
    }
    const flap=(u:number,v:number,bias=0)=>{
      if(inner)panel.push([u,v,bias])
      return at(u,v,bias)
    }
    const steps=inner?18:24
    if(inner)innerPoint=at
    leaves.push({first:vertexCount(),cols:steps,rows:7,point:at,pale:inner})
    if(!inner){
      const fold=sleeveRoot.userData.sleevePanel
      fold.edge=vertexCount()+(steps+1)*7
      fold.spans=steps
    }
    surface(parent,steps,7,(u,v,c)=>{
      if(inner)c.copy(pearl).lerp(lilac,clamp(.461*(1-v)+.132*cos(5*u)))
      else c.copy(navy).lerp(dark,.39+.18*cos(u*pi*2))
      if(inner&&illustrated){
        const crease=clamp((.204-u-.293*v)*10)
        const shadow=clamp((u-.667+.342*v)*5.5)
        const corner=ease(u-.24*v,.683,.982)
        const seam=peak(v-.115-.24*u,.083)
        c.lerp(pearl,.326).lerp(lilac,.42*crease+.231*shadow)
          .lerp(plum,.287*peak(v-.112+.206*u,.079)+.176*corner)
          .lerp(lilac,seam*(.24+.23*corner))
          .lerp(pearl,.58*peak(u-.335+.362*v,.146))
        if(!u||u===1||!v||v===1)c.lerp(piping,.37)
      }else if(v===1||u===0||u===1)c.lerp(dark,.72)
      return flap(u,v)
    })
    surface(parent,steps,3,(u,v,c)=>{
      metal(c,u*pi,v)
      return flap(u,inner?.749+.152*v:.802+.092*v,.005)
    })
    if(inner){
      surface(parent,steps,1,(u,v,c)=>{
        c.set('#9154be').lerp(lilac,.39*u)
        return flap(u,.902+.094*v,.004)
      })
      sleeveRoot.userData.sleeveLining=[start,vertexCount()]
    }else{
      surface(parent,3,7,(u,v,c)=>{
        metal(c,u*pi,u)
        return flap(.084+.034*u,.878*v,.004)
      })
    }
  }
  sleeveRoot.userData.sleevePanel.end=vertexCount()
  // Raised four-point clasps and the two little satellite stars follow
  // the local curvature rather than floating on a flat tangent plane.
  function star(a:number,d:number,size:number,raised=true,crystal=false){
    const facetsMap=new Map<Point,Point>()
    const coords:Point[]=[]
    if(crystal)sleeveRoot.userData.sleeveClasp={start:vertexCount(),coords}
    const fold=d>.61&&a>0?pleat(a,d):null
    let first=vertexCount()
    const emitFace=(vertices:Point[],tint:string)=>{
      if(fold)for(const v of vertices)fold(first++,new V(...v))
      if(crystal)for(const v of vertices)coords.push(facetsMap.get(v)!)
      polygon(parent,vertices,tint)
    }
    const r=sample(path,d,3)+.037
    const roll=.255+.156*clamp(d*1.81-.55)
    const plate=outside(a,d,.006)
    const side=new V(cos(a)*cos(roll),cos(a)*sin(roll),-sin(a))
    const up=new V(-sin(roll),cos(roll),0)
    const normal=side.clone().cross(up)
    const face=(x:number,y:number,h:number):Point=>{
      const ang=a+x*size/r,depth=d-y*size/2.57
      const p=outside(ang,depth,h)
      const facet=plate.clone().addScaledVector(side,x*size).addScaledVector(up,y*size).addScaledVector(normal,h)
      p.lerp(facet,h>.002?.78:.22)
      const vertex:Point=[p.x,p.y,p.z]
      if(crystal)facetsMap.set(vertex,[x,y,h])
      return vertex
    }
    const ring=(width:number,z:number)=>Array.from({length:8},(_,i)=>{
      const v=i*pi/4,f=(i%2?.354:1)*width
      return face(.79*f*sin(v),f*cos(v),z)
    })
    const points=ring(1,.014),border=ring(1.089,.009),back=ring(1.089,.001)
    const apex=face(0,0,.015+.343*size)
    const facets=crystal?
      ['#ecc0ff','#bd93f0','#8262c7','#584193','#a67bdd','#ddabff','#f8e7ff','#c7c4f6']:
      ['#fff8df','#f7d5a1','#c49374','#9a6452','#bf8362','#ffdcad','#f2c48c','#fff1cd']
    for(let i=0;i<8;i++){
      const j=(i+1)%8
      if(raised){
        emitFace([back[i],back[j],border[j],border[i]],crystal?'#432b66':'#86594c')
        emitFace([border[i],border[j],points[j],points[i]],crystal?(i<2||i>5?'#fff2c7':'#ca9477'):'#422545')
      }
      emitFace([apex,points[i],points[j]],facets[i])
    }
  }
  for(const dir of [1,-1]){
    const a=dir>0?.453:pi-.453,d=top(a)+.009
    star(a,d,.127)
    star(a+.216*dir,d+.069,.064)
    star(a-.163*dir,d+.037,.026,false)
  }
  star(-.586,.807,.052,false)
  star(.913,.805,.083,false)
  star(notch,edge(notch)-.042,.092,true,illustrated)
  star(2.63,.887,.081,false)
  star(3.47,.816,.043,false)

  // The violet silk facing opens into a gusset below the star clasp.
  // It is folded back against the white flap in the resting silhouette.
  const turnCoords:Point[]=[]
  const turnStart=vertexCount()
  const spacing=(v:number)=>[0,.18,.467,.73,.855,.921,1][Math.round(v*6)]
  const gusset=(u:number,v:number,bias=0)=>innerPoint(u,1+.091*spacing(v),bias-.022*spacing(v)**2)
  leaves.push({first:turnStart,cols:18,rows:6,point:gusset,pale:false})
  surface(parent,18,6,(u,v,c)=>{
    const t=spacing(v)
    turnCoords.push([u,t,0])
    if(v<.66){
      c.copy(ribbon).lerp(plum,.24+.42*u+.262*cos(6*u+2*t))
        .lerp(navy,.454*peak(u-.285,.124)+.28*(1-t))
        .lerp(pearl,.353*peak(u-.432-.131*t,.173))
    }else if(v<1)metal(c,pi*u,t>.9?.14:.79)
    else c.copy(piping).lerp(plum,.311)
    return gusset(u,v)
  })
  sleeveRoot.userData.sleeveTurn={start:turnStart,coords:turnCoords}

  sleeveRoot.userData.sleeveBacks=[]
  for(const {first,cols,rows,point,pale} of leaves){
    const depths:number[]=[]
    const start=vertexCount()
    const back=(u:number,v:number,t:number)=>{
      // Taper both leaves to one shared crease. A constant wall here
      // would push the white backing through the gold as the fold closes.
      const d=pale ? .026*ease(v,.044,.811) : first===turnStart ? mix(.026,.014,v) : .016*sin(pi*v)+.006*(1-v)
      depths.push(first+Math.round(v*rows)*(cols+1)+Math.round(u*cols),t*d)
      const p=point(u,v,0),normal=point(u,v,.01).sub(p).normalize()
      return p.addScaledVector(normal,-d*t)
    }
    surface(parent,cols,rows,(u,v,c)=>{
      const crest=cos(4*u+v)+.345*sin(6*u-2*v)
      if(pale)c.copy(lilac).lerp(pearl,.31+.197*crest).lerp(plum,.369*(1-v))
      else c.copy(navy).lerp(plum,.393+.164*crest).lerp(dark,.36*(1-v))
      return back(u,v,1)
    })
    // The leaves share their joined edges on both faces. Bind a return
    // only on the exposed perimeter, including the two short slit ends.
    for(const edge of [0,1]){
      const hem=(t:number,c:T.Color)=>c.copy(piping).lerp(pale?lilac:satin,t===.5?.886:.243)
      surface(parent,rows,2,(u,t,c)=>{hem(t,c);return back(edge,u,t)})
      if(pale)continue
      if(first!==turnStart){
        surface(parent,3,2,(u,t,c)=>{hem(t,c);return back((edge*(cols-3)+3*u)/cols,1,t)})
      }
      if(edge!==Number(first===turnStart))continue
      surface(parent,cols,2,(u,t,c)=>{hem(t,c);return back(u,edge,t)})
    }
    sleeveRoot.userData.sleeveBacks.push({first,start,depths,cols,rows,turned:pale||first===turnStart})
  }
  // Apply the cut to the rest pose only. The opposite offset on the raised
  // key keeps the independently draped bell intact at full reach.
  return (position:T.BufferAttribute,raised:T.BufferAttribute)=>{
    const p=new V()
    for(const [i,delta] of changes){
      p.fromBufferAttribute(position,i).add(delta)
      position.setXYZ(i,p.x,p.y,p.z)
      p.fromBufferAttribute(raised,i).sub(delta)
      raised.setXYZ(i,p.x,p.y,p.z)
    }
  }
}

export function arms(parent:T.Object3D){
  return [-1,1].map(s=>{
    const side=group(parent,s===1?'左臂':'右臂')
    side.scale.x=s
    const fingers=hand()
    anatomy(side,[
      [.845,-1.25,0,0,0],[.865,-1.294,0,.172,.182],[.891,-1.39,0,.249,.265],
      [.914,-1.523,0,.276,.292],[1.027,-1.712,.035,.245,.263],
      [1.135,-2.087,-.054,.232,.242],[1.26,-2.516,-.167,.194,.202],
      [1.377,-2.89,-.21,.175,.181],[1.469,-3.133,-.208,.182,.19],
      [1.655,-3.548,-.188,.154,.157],[1.828,-3.923,-.145,.142,.129],[wrist.x,wrist.y,wrist.z,.137,.116]
    ],fingers.palm)
    const cloth=group(side,'喇叭袖')
    const settle=sleeves(cloth)
    return {side,cloth,settle,...fingers}
  })
}
