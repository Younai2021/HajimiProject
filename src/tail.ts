import * as T from 'three'
import {V,clamp,color,group,mesh,sample,tau,type Point} from './geometry'
import {illustrationBelt} from './illustration'

const {sin,cos,abs,min}=Math
const smooth=T.MathUtils.smoothstep
type Knot=[x:number,y:number,z:number,radius:number]
type Tuft=[end:number,angle:number,height:number,span:number,width:number,hook:number]
type Frame={x:T.Vector3,z:T.Vector3,p:T.Vector3}

// The rounded root meets the skirt below the chain. Allow extra depth for
// the raised pleats, then sweep in under the hem before the broad outer turn.
const rest:Knot[]=[
  [.006,-3.617,-.739,0],[.024,-3.684,-.902,.121],[.101,-3.93,-1.109,.176],
  [.246,-4.337,-1.314,.192],[.366,-4.716,-1.467,.198],[.436,-5.102,-1.509,.201],
  [.394,-5.616,-1.305,.201],[.222,-6.052,-1.117,.2],[-.07,-6.387,-1.135,.21],
  [-.502,-6.625,-1.291,.219],[-1,-6.804,-1.517,.236],[-1.378,-6.989,-1.773,.25],
  [-1.673,-7.27,-2.016,.27],[-1.838,-7.632,-2.176,.281],[-1.857,-7.935,-2.233,.279],
  [-1.779,-8.252,-2.165,.296],[-1.576,-8.46,-2.012,.285],[-1.424,-8.575,-1.806,.224],
  [-1.313,-8.667,-1.596,.137],[-1.297,-8.794,-1.443,.063],[-1.42,-8.877,-1.542,0]
]
// In the pointing pose the root travels with the belt. The rest of the
// guide is drawn in world space so its curl stays clear of the bent leg.
const lifted:Point[]=[
  [.621,-4.746,-.906],[.56,-5.117,-.978],[.516,-5.591,-1.084],[.386,-5.94,-1.221],
  [.036,-6.208,-1.351],[-.478,-6.357,-1.492],[-1.017,-6.466,-1.655],
  [-1.459,-6.707,-1.833],[-1.812,-7.02,-2.073],[-1.95,-7.345,-2.156],
  [-1.976,-7.658,-2.177],[-1.899,-7.945,-2.099],[-1.714,-8.158,-1.921],
  [-1.565,-8.26,-1.798],[-1.462,-8.37,-1.657],[-1.431,-8.514,-1.57],
  [-1.533,-8.612,-1.649]
]
const count=rest.length-1

function path(nodes:number[][]){
  const point=(k:number)=>new V(sample(nodes,k/count,0),sample(nodes,k/count,1),sample(nodes,k/count,2))
  // Soften the two bends around the pleats while keeping both ends fixed.
  const pos=(k:number)=>{
    const p=point(k),w=.236*smooth(k,2,4)*(1-smooth(k,8,10))
    if(w)p.multiplyScalar(1-2*w).addScaledVector(point(k-.62),w).addScaledVector(point(k+.62),w)
    return p
  }
  const frames=new Map<number,Frame>()
  return (k:number)=>{
    const prev=frames.get(k)
    if(prev)return prev
    const axis=pos(k+.012).sub(pos(k-.012)).normalize()
    const x=new V(0,0,1).cross(axis).normalize()
    const frame={x,z:new V().crossVectors(axis,x),p:pos(k)}
    frames.set(k,frame)
    return frame
  }
}

// Each tuft runs along the tail in guide units. Its angular position is
// in half turns, its height in multiples of the local radius.
const tufts:Tuft[]=[
  [1.837,.04,.444,.478,.59,.119],[2.51,.985,.254,.391,.418,.055],[2.831,-.043,.438,.447,.64,.126],
  [3.452,1.055,.267,.38,.45,.07],[3.801,.035,.454,.447,.58,.111],[4.62,-.48,.192,.262,.47,.03],
  [5.29,.954,.314,.413,.48,.068],[5.602,-.026,.394,.493,.64,.043],[5.904,.49,.116,.34,.51,.02],
  [6.274,1.023,.341,.347,.421,.089],[6.9,.032,.396,.432,.57,.068],[7.243,.948,.411,.4,.53,.129],
  [7.451,-.478,.213,.284,.492,.064],[8.091,-.014,.224,.311,.43,.04],[8.914,.96,.476,.482,.515,.141],
  [8.527,-.518,.269,.396,.498,.104],[9.318,.023,.325,.376,.51,.13],[9.238,.499,.214,.363,.504,.057],
  [10.313,-.481,.251,.391,.467,.096],[10.967,.983,.555,.553,.599,.168],
  [11.498,.021,.323,.476,.579,.087],[11.792,.479,.176,.416,.432,.078],
  [12.307,1,.561,.551,.595,.179],[12.491,.017,.286,.419,.465,.093],
  [12.861,-.49,.274,.441,.518,.091],[13.216,.49,.247,.43,.462,.086],
  [13.71,1.014,.24,.47,.56,.018],[13.987,-.018,.339,.475,.469,.097],
  [14.715,-.499,.214,.393,.426,.031],[15.517,.96,.194,.416,.521,.032],
  [15.341,.019,.347,.455,.49,.157],[15.37,.478,.222,.349,.51,.105],
  [16.282,-.471,.21,.346,.532,.041],[17.25,1.056,.198,.364,.508,.032],
  [15.662,.125,.121,.308,.463,.037],[18.367,-.079,.211,.311,.508,.022],
  [18.094,-.477,.163,.279,.562,.019],
  // Short, offset fibres break up the gaps between the larger points.
  [4.18,.87,.119,.27,.36,.02],[5.84,.121,.15,.31,.37,.03],
  [7.562,-.946,.152,.237,.391,.04],[8.57,.11,.117,.256,.35,.023],
  [9.899,-.91,.138,.32,.415,.011],[10.768,.12,.157,.26,.356,.024],
  [11.51,.905,.15,.31,.37,.031],[12.898,-.093,.19,.357,.372,.021],
  [13.319,-.908,.157,.282,.383,.053],[14.268,.08,.21,.324,.36,.045],
  [14.867,.872,.166,.258,.41,.02],[16.284,-.036,.164,.325,.377,.015],
  [16.697,.898,.131,.313,.357,.024],[17.93,.076,.165,.278,.4,.032]
]
const rows=12,columns=64

// Indigo undercoat and broken washes of lilac, ice blue and orchid.
// The two sides of a bend catch the light at different points.
const ramp=['#6860a9','#847ccc','#a398e3','#a79ee4','#aba1e6','#a4a3e7','#97a3e7',
  '#9d9ce4','#a9a1e3','#b3a1e5','#b7a1e5','#a9a5e4','#9bafe6','#9fa9e5',
  '#aaa1e4','#be99e3','#ba8fe2','#aa83df','#a781dd','#ab83df','#af88df'].map(color)
const iris=color('#605ab9'),violet=color('#6451b2'),plum=color('#7355ba')
const dusk=color('#5e67bf'),sideLight=color('#9594db')
const sky=color('#9aceed'),blush=color('#ce96ed'),lilac=color('#b6a7ee')
const pearl=color('#c1e5fb'),dark=color('#49307a'),rootShade=color('#483f85')
const band=(x:number,r:number)=>clamp(1-abs(x)/r)

function coat(c:T.Color,k:number,a:number,edge:number){
  const outer=-cos(a),near=sin(a)
  const angle=a+.047*sin(k*1.371)+.085*cos(k*.506+2*a)
  const tooth=.47*sin(14*angle+.7)+.29*cos(27*angle-k*.3)+.15*sin(9*angle)
  const stroke=band(sin(9*angle+k*.13),.47)*(.47+.4*cos(1.55*k+4*a))
  const flow=k+.47*tooth+.197*cos(2*a+.27*k)
  const u=clamp(flow,0,count),j=min(count-1,Math.floor(u))
  c.copy(ramp[j]).lerp(ramp[j+1],u-j)
  const upper=smooth(k,.19,1.343)*(1-smooth(k,5.815,8.053))
  const wrap=smooth(k,4.937,6.677)*(1-smooth(k,13.353,15.521))
  const terminal=smooth(k,13.31,15.088)*(1-smooth(k,16.633,18.627))
  const root=smooth(k,.25,1.213)*(1-smooth(k,3.612,5.123))
  c.lerp(iris,upper*(.531*clamp(near)+.045*stroke))
  c.lerp(lilac,clamp(.3-outer)*upper*.214)

  // The light plane continues over both sides and sweeps across the tip.
  const curl=k+.386*outer+.353*tooth-.157*near+.17*sin(a*5+.7*k)
  const ocean=smooth(curl,10.571,11.397)*(1-smooth(curl,13.407,14.007))
  c.lerp(sky,clamp(ocean*(.891+.131*outer+.126*tooth)))
  const flush=smooth(curl,14.024,14.888)*(1-smooth(curl,16.203,17.151))
  c.lerp(blush,clamp(flush*(.731+.126*cos(a+.417)+.377*tooth)))

  const dir=outer+.231*tooth+.051*sin(k*1.217+a*5)+.02*near
  const back=smooth(dir,.321,.488)
  const shade=smooth(-dir,.53,.644)
  c.lerp(iris,root*(.478*back+.182*clamp(dir)))
  c.lerp(violet,wrap*(.377*shade+.13*clamp(-dir)))
  const atSide=smooth(outer,.702,.949)
  const hip=smooth(k,3.414,5.033)*(1-smooth(k,7.33,8.217))
  c.lerp(dusk,hip*clamp(.89*atSide+.733*clamp(near-.164*outer)))
  c.lerp(sideLight,smooth(k,7.504,8.551)*(1-smooth(k,10.87,11.793))*atSide*.795)
  const tailShade=.519*smooth(dir-.187*near,.438,.642)+.146*clamp(dir)
  c.lerp(plum,terminal*tailShade*(1-.933*atSide))
  // Short tapered light catches sit on the broad planes of the coat.
  const brush=(at:number,len:number,offset:number,width:number,slant:number)=>{
    const h=k-at+.204*tooth
    const gap=abs(outer-offset-h*slant+.058*sin(19*a+at))
    const feather=1-(h/len)**2-gap/width
    return smooth(feather,.02,.463)*clamp(.74+.425*sin(29*angle-2*k)+.263*tooth)
  }
  const accent=brush(1.914,.349,-.327,.236,.11)+brush(3.773,.411,-.32,.345,.127)
    +brush(6.849,.376,.123,.223,-.316)+brush(8.396,.357,.042,.297,-.144)
  const dash=brush(10.923,.451,.321,.319,.416)+brush(11.368,.513,-.163,.289,-.276)
  c.lerp(pearl,clamp(.296*accent+.267*dash))
  c.lerp(iris,clamp(.231*near*band(k-8.39,2.821)))
  c.lerp(dark,clamp(.044*stroke+.015*tooth+.029*abs(outer)+.217*edge))
  const contact=1-smooth(k+.113*tooth,.382,2.113)
  c.lerp(rootShade,contact*(.395+.148*clamp(near)))
}

// Wind the light and dark streaks around the bent shaft in its own frame.
// The periodic angular terms meet at the seam even when the tip curls up.
function tailFibres(k:number,a:number){
  const grain=sin(9*a+.37*k+.64*sin(2.17*k+3*a))
  const taper=.5+.5*cos(2.28*k+5*a)
  const guard=cos(16*a-.43*k+.71*sin(1.75*k-3*a))
  const edge=smooth(k,2.5,5)*(1-smooth(k,18.1,19.65))
  return edge*(.17*smooth(grain,.16,.97)*taper-.18*smooth(guard,.31,.97)*(1-.67*taper))
}

function fur(parent:T.Object3D){
  const belt=illustrationBelt(),local=belt.clone().invert()
  const neutral=path(rest)
  const raised=path([...rest.slice(0,rest.length-lifted.length).map(([x,y,z])=>
    new V(x,y,z).applyMatrix4(belt).toArray()),...lifted])
  const pos:number[]=[],delta:number[]=[],rgb:number[]=[],indices:number[]=[]
  const c=new T.Color()
  function vertex(k:number,a:number,scale:number,edge:number){
    const r=scale*sample(rest,k/count,3)
    const dx=r*cos(a),dz=r*sin(a)
    const place=({p,x,z}:Frame)=>p.clone().addScaledVector(x,dx).addScaledVector(z,dz)
    const p=place(neutral(k)),q=place(raised(k)).applyMatrix4(local)
    pos.push(p.x,p.y,p.z)
    delta.push(q.x-p.x,q.y-p.y,q.z-p.z)
    coat(c,k,a,edge)
    c.multiplyScalar(1+tailFibres(k,a))
    rgb.push(c.r,c.g,c.b)
  }

  // Comb the surface itself into swept points. Each point flows out from
  // its own patch, then folds back onto the shaft. The two poses share the
  // same closed quad loops along the coat, including the narrow curled end.
  vertex(0,0,0,0)
  const tips=tufts.map(([end,angle,height,span,width,hook])=>{
    const peak=Math.round((end-span)*rows)/rows
    const azimuth=Math.round(angle*columns*.5)*tau/columns
    return {peak,azimuth,height,span,width,hook}
  })
  const loops=rows*count-1
  for(let i=1;i<=loops;i++){
    const k=i/rows
    const active=tips.filter(t=>k>t.peak-1.12&&k<t.peak+t.span*.858)
    for(let j=0;j<columns;j++){
      const a=tau*j/columns
      let advance=0,lift=0,edge=0
      for(const {peak,azimuth,height,span,width,hook} of active){
        const d=k-peak
        const sweep=azimuth+.143*min(d,0)*cos(7.417*peak)
        const da=abs(a-sweep)
        const across=clamp(1-min(da,abs(tau-da))/width)
        if(!across)continue
        const axis=clamp(1+(d<0?d/1.12:-d/(span*.858)))
        const carry=d<0 ? smooth(axis,0,1) : axis**1.914
        const blade=across**2.144*axis**(d<0 ? 5.31 : 2.832)
        advance+=span*across**1.713*carry-hook*blade*(.386+.614*blade)
        advance+=(d<0 ? .137 : -.281)*axis*across*(1-axis)**2
        lift+=height*blade
        edge+=blade
      }
      const wave=.008*sin(8*a+.41*k)+.006*cos(13*a-.47*k)
      vertex(k+advance,a,1+lift+wave,edge)
      const n=1+(i-1)*columns+j,m=j===columns-1 ? n-j : n+1
      if(i===1)indices.push(0,m,n)
      if(i<loops)indices.push(n,m,n+columns,n+columns,m,m+columns)
      else indices.push(n,m,1+loops*columns)
    }
  }
  vertex(count,0,0,0)
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  g.setAttribute('color',new T.Float32BufferAttribute(rgb,3))
  g.setIndex(indices)
  g.computeVertexNormals()
  mesh(parent,g)
  const attr=new T.Float32BufferAttribute(delta,3)
  attr.name='指星'
  return attr
}

export function tail(parent:T.Object3D,batch:(g:T.Group)=>void){
  const root=group(parent,'尾巴根部',0,-3.59,-.58)
  const tuft=group(root,'尾巴',0,3.59,.58)
  const raised=fur(tuft)
  batch(tuft)
  const mesh=tuft.children.find((o):o is T.Mesh=>o instanceof T.Mesh)!
  const geo=mesh.geometry,p=geo.getAttribute('position')
  // Resolve rotation into sine and cosine terms for a curl of constant radius.
  const turn=new T.BufferAttribute(new Float32Array(3*p.count),3)
  const bend=new T.BufferAttribute(new Float32Array(3*p.count),3)
  turn.name='尾尖摆动'
  bend.name='尾尖弯曲'
  for(let i=0;i<p.count;i++){
    const x=p.getX(i)+1.78,y=p.getY(i)+7.17
    const w=T.MathUtils.smoothstep(-p.getY(i),6.52,7.86)
    turn.setXYZ(i,-y*w,x*w,0)
    bend.setXYZ(i,-x*w,-y*w,0)
  }
  geo.morphAttributes.position=[turn,bend,raised]
  geo.morphTargetsRelative=true
  mesh.updateMorphTargets()
}
