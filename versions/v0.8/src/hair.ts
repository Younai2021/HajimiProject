import * as T from 'three'
import { catEar, bun, earring, hairpin, rearStars } from './headDetails'
import { brushedFringe, fringe } from './fringe'
import { mergeLocks } from './hairPaint'
import { V, Lock, Point, clamp, color, group, pi, sample, surface, tau } from './geometry'

const shine=color('#d5e8ff'),pink=color('#f299ee'),low=color('#372e66'),cool=color('#91d8ff')
const root=color('#8995e1'), mid=color('#a5b5f4'), dusk=color('#af96ef'), shadow=color('#675499')
const amethyst=color('#895ccf'),blossom=color('#ffb0fa'),ocean=color('#6fb9fe')
const iris=color('#838bd8'), mist=color('#a5b2f1'), lilac=color('#b690ec')
const violet=color('#61519e'), depth=color('#433a85')
const {abs,cos,sin,max,min,pow}=Math
const band=(x:number,r:number)=>clamp(1-abs(x)/r)

// The light ribbons widen and taper along a lock instead of crossing all
// strands at one height. Bake their broad colour fields into the mesh too.
function gloss(c:T.Color,y:number,w:number,t:number,phase:number,light:number){
  const offset=.286*sin(t*7.3+phase)+.091*sin(t*15.1+.7*phase)
  const flare=clamp((-y+.43)*.96)
  const coolSide=band(w-.34-offset,.33)*(.54+.44*cos(2.56*y+phase))
  const warmSide=band(w+.32+offset,.255)*(.69+.31*sin(3.22*y+.97*phase))
  const rim=band(w+.57+offset,.095)
  const wave=.49+.46*cos(2.7*w+2.2*y+phase)
  c.lerp(amethyst,.22*flare*wave*(1-light*.45))
  c.lerp(ocean,flare*light*(.38*coolSide+.139*wave))
  c.lerp(blossom,flare*light*(.55*warmSide+.24*rim))
  c.lerp(shine,.227*light*band(w-.21+.41*offset,.129)*(.58+.41*sin(y*4.5+phase)))
}

// Swept, tapered elliptical cross sections give the locks real side and rear volume.
function strand(parent:T.Object3D,s:number,label:string,pts:Lock[],phase=0,thickness=.48,normal:Point=[0,0,1],steps=42){
  const nodes=pts as number[][],hint=new V(...normal).normalize()
  const center=(t:number)=>new V(sample(nodes,t,0),sample(nodes,t,1),sample(nodes,t,2))
  const p=new V(),axis=new V(),side=new V(),n=new V()
  let r=0
  const thin=pts.every(p=>p[3]<.09)
  const lock=surface(parent,thin?12:18,steps,(u,t,c,uv)=>{
    if(u===0){
      p.copy(center(t))
      axis.copy(center(t+.001)).sub(center(t-.001)).normalize()
      side.crossVectors(hint,axis).normalize().applyAxisAngle(axis,sample(nodes,t,4))
      n.crossVectors(axis,side)
      r=Math.max(.0005,sample(nodes,t,3))
    }
    const co=Math.cos(tau*u),si=Math.sin(tau*u)
    const pos=p.clone().addScaledVector(side,si*r).addScaledVector(n,co*r*thickness)
    const y=pos.y,edge=Math.abs(si),light=clamp(.7+.28*Math.abs(co)-.24*si)
    const crest=Math.sin(y*2.2+phase*2.6+si*.9)
    c.copy(root).lerp(mid,clamp((1.18-y)*.91)).lerp(dusk,clamp((-y-.2)*.7))
    c.lerp(pink,clamp((-y-.41)*.47)*(.61+.27*crest))
    c.lerp(cool,clamp(1-Math.abs(y+1.48+.55*Math.cos(phase)+.27*si)/.63)*.45*light)
    c.lerp(shine,clamp((.165-Math.abs(si+.47))/.15)*(.08+.06*crest)*Math.abs(co))
    c.lerp(shadow,clamp(.12+.16*Math.cos(phase)+.39*(1-light)+.13*clamp(-co)+.24*clamp((edge-.6)*4)))
    if(parent.name==='发冠'){
      const ribbon=clamp(.36+co)*clamp(1-3.8*Math.abs(si-.22*Math.cos(t*8+phase)))
      const glint=clamp(1-9*Math.abs(y-.4-.164*si-.065*Math.cos(phase*7)))
      c.lerp(shine,.18*ribbon+.24*glint*light)
      c.lerp(pink,.24*light*clamp((.32-y)*1.4))
    }
    gloss(c,y,si,t,phase,Math.abs(co))
    c.lerp(low,.73*clamp((edge-.92)*14))
    uv.set(si,t)
    return pos
  })
  lock.geometry.name=lockName(label,s)
}

function lockName(label:string,s:number){
  return label+(s>0?'.L':'.R')
}

// A combed saddle over the skull joins the two front ridges to the roots of
// the long locks. The part curves independently of the moving hair joint.
// Rows give depth, crest, two falloff coefficients and the tucked half-width.
function crown(parent:T.Object3D){
  const profile=[
    [.634,.931,.67,.42,.32],[.55,1.011,.367,.263,.47],[.45,1.089,.34,.318,.614],
    [.31,1.154,.361,.298,.746],[.13,1.193,.377,.302,.873],[-.045,1.218,.402,.305,.922],
    [-.21,1.23,.39,.257,.973],[-.377,1.219,.308,.296,.966],[-.522,1.205,.287,.257,.918],
    [-.683,1.158,.204,.374,.861],[-.813,1.068,.161,.52,.781],[-.9,.961,.142,.716,.633],
    [-1.038,.708,.163,.76,.52]
  ]
  // Trace the part with rows of the cap itself. Variable row spacing lets
  // each groove and its reflected edge taper without floating above the hair
  // or blurring into a grid when the view moves from the brow to the crown.
  // Each stroke has two endpoints, curvature, width, and the number of
  // subdivisions leading up to it. The first stroke resumes at each ear.
  const cuts=[
    [.019,.231,.322,.282,.028,.02,13],[.009,.282,.186,.35,.013,.012,3],
    [.012,.373,.319,.45,.012,.018,5],[.014,.488,.631,.486,.061,.015,5],
    [.011,.682,.467,.715,.044,.018,9],[.017,.766,.266,.831,.012,.012,4]
  ]
  const templeCut=[.322,.282,.897,.207,.01,.013]
  const columns=76
  const courses=Array.from({length:columns+1},(_,i)=>{
    const w=2*i/columns-1,x=abs(w)
    const rows=[[0,0]]
    function to(end:number,n:number){
      const from=rows[rows.length-1][0]
      for(let k=1;k<=n;k++)rows.push([from+(end-from)*k/n,0])
    }
    for(const cut of cuts){
      const ear=cut===cuts[0]&&x>templeCut[0]
      const [w0,t0,w1,t1,bow,width]=ear?templeCut:cut
      const v=clamp((x-w0)/(w1-w0)),f=sin(pi*v)
      const t=t0+(t1-t0)*v+f*bow+.009*w
      const d=.002+width*f,ink=clamp(f*3.5)*(ear?.73:1)
      to(t-d,cut[6])
      rows.push([t-.58*d,.21*ink],[t-.13*d,.58*ink],
        [t,.88*ink],[t+.22*d,.34*ink],[t+d,0])
    }
    to(1,10)
    return rows
  })
  surface(parent,columns,courses[0].length-1,(u,v,c)=>{
    const course=courses[Math.round(u*columns)]
    const [t,cut]=course[Math.round(v*(course.length-1))]
    const w=u*2-1,x=w*sample(profile,t,4),z=sample(profile,t,0),r=abs(x)
    const stroke=t-.108*sin(pi*1.52*r)+.018*r
    const edge=T.MathUtils.smoothstep(abs(w),.812,1)
    const part=.022*band(r,.101)*(.82+.18*cos(23*t))
    const wave=.008*sin(34*stroke+.74*cos(17*t))+.004*cos(71*stroke)
    const glints=w<0
      ?band(w+.295,.061)*band(t-.567,.029)+band(w+.247,.052)*band(t-.652,.017)
      :band(w-.225,.066)*band(t-.364,.026)+band(w-.253,.044)*band(t-.392,.012)
    const y=sample(profile,t,1)-sample(profile,t,2)*r*r-sample(profile,t,3)*r**4
      -.137*edge-part+wave*band(w,.92)-.005*cut
      -.051*band(r-.557,.224)*band(z-.399,.179)
    const crest=band(r,.115)*(.59+.25*cos(31*t))
    const ridge=.071*sin(31*stroke+.72*cos(17*t))+.046*cos(69*stroke)
    const glint=band(r-.254+.052*sin(14*t),.123)
    const temple=band(t-.303+.129*abs(w),.026)*band(abs(w)-.56,.29)
    c.copy(mist).lerp(iris,.158+.42*abs(w)+.19*clamp((t-.54)*4.1))
    c.lerp(violet,clamp(.094+.396*crest-.83*ridge+.19*abs(w)**3))
    c.lerp(shine,.19*glint+.078*band(r-.089,.035)*band(t-.283,.22)+.63*glints+.24*temple)
    c.lerp(lilac,.19*band(t-.343,.183))
    c.lerp(depth,.72*cut)
    return new V(x,y,z)
  })
}

// The back is a swept cap under separate ribbons, with a high V at the
// nape. Positions, narrow parting lines and most light bands are geometry
// and vertex colours, so a still export retains the same layering.
function rearCap(parent:T.Object3D){
  // half width, centre height, depth at the part, rise towards the temples
  const rows=[
    [.032,1.045,-.024,.005],[.294,1.125,-.263,.077],[.464,1.109,-.525,.114],
    [.616,1.052,-.787,.16],[.776,.864,-1.013,.243],[.864,.609,-1.157,.289],
    [.871,.304,-1.218,.303],[.848,.019,-1.224,.293],[.752,-.253,-1.182,.265],
    [.565,-.48,-1.06,.184],[.384,-.605,-.855,.121],[.246,-.677,-.536,.089]
  ]
  function point(w:number,t:number,relief=0){
    const r=sample(rows,t,0),x=w*r,edge=abs(w)
    const root=clamp(1-3.4*t)
    const peaks=.027*band(edge-.5,.058)+.019*band(edge-.84,.046)
    const cut=clamp(8*(t-.875))*(.217*pow(edge,.77)+peaks)
    const y=sample(rows,t,1)-cut-.148*w*w*clamp(1-t*1.29)-.065*root*band(x,.142)
    const z=sample(rows,t,2)+sample(rows,t,3)*w*w
    return new V(x,y+relief*root,z-relief)
  }
  const cap=surface(parent,56,48,(u,t,c,uv)=>{
    const w=u*2-1,p=point(w,t)
    const x=abs(p.x),y=p.y
    const glint=band(y-.412+abs(x-.085)*.39,.093)
    const fade=clamp((-y+.095)*1.46),part=band(x,.019)*band(t-.176,.149)
    c.copy(iris).lerp(mist,.87*band(y-.451,.658)).lerp(lilac,.69*band(y+.217,.251))
    c.lerp(violet,clamp(.21+.38*abs(w)+.49*part+.076*sin(x*42+2*t)))
    c.lerp(shine,.53*glint*clamp(13*x))
    c.lerp(depth,.57*fade*fade+.21*clamp((t-.944)*18))
    if(t===1)c.lerp(low,.86)
    uv.set(w,t+2)
    return p
  })
  cap.geometry.name='后发盖'
  // Tapered grooves radiate from the crown, then meet again above the nape.
  const grooves=[
    [.239,.011,.25,.281,-.046,.021],
    [.275,.022,.332,.327,-.049,.019],
    [.311,.063,.369,.234,-.017,.015],
    [.358,.02,.524,.162,-.008,.009],
    [.588,.002,.739,.169,.034,.012],
    [.705,.002,.875,.213,.024,.018],
    [.814,.018,.999,.195,.018,.008]
  ]
  for(const s of [-1,1])for(const [i,[t0,x0,t1,x1,bow,width]] of grooves.entries()){
    const groove=surface(parent,2,16,(u,v,c,uv)=>{
      const arch=sin(pi*v),root=t0<.34
      const t=t0+(t1-t0)*v+arch*bow+(root?(2*u-1)*width*.65*arch:0)
      const x=x0+(x1-x0)*v+(root?0:(2*u-1)*width*arch)
      const w=s*x/sample(rows,t,0)
      c.copy(t>.675?depth:violet).lerp(iris,clamp(.16+.32*v+.17*abs(2*u-1)))
      uv.set(0,t+2)
      return point(w,t,.009+.006*arch)
    })
    groove.geometry.name=lockName('后发纹 '+(i+1),s)
  }
}

const lapis=color('#514a9b'),periwinkle=color('#828cda'),sky=color('#9fc5ff')
const rose=color('#ef96fb'),pansy=color('#b088e2'),vein=color('#493877')
const glint=color('#c2e8ff'),shadeInk=color('#453080'),lilacInk=color('#9360ce')
const orchid=color('#f4aaff'),frost=color('#9687ee'),rootLight=color('#97ddff')
const smooth=T.MathUtils.smoothstep

// A different sequence of colours for each depth plane. The short, turned
// lock catches the sky above the elbow. The long wave beneath it stays blue
// until the cuff, and the outermost curl picks up the warm rim much sooner.
const dyes={
  veil:[color('#8389ca'),color('#8783c4'),color('#bb88de')],
  indigo:[color('#7480ce'),color('#6a60ba'),color('#dd9bee')],
  iris:[color('#8791d6'),color('#7c74cb'),color('#d298eb')],
  azure:[color('#8095df'),color('#8794e0'),color('#df9bf6')],
  bloom:[color('#9a80e0'),color('#9270d1'),color('#f3a4fd')],
  cheek:[color('#8995e0'),color('#9492e5'),color('#e79ef8')],
  crest:[color('#878ddd'),color('#949dec'),color('#e99df5')]
}
type Dye=keyof typeof dyes
const under=new T.Color()

// A swept cut with a sharp point and two unequal shoulders. Use the
// coordinates of the lock itself so the brushwork turns with the curls.
function sweepCut(w:number,y:number,width:number,run:number,tilt:number){
  const t=y/run
  const opening=clamp(1-abs(t)*(t>0?1:1.43))
  const d=abs(w-tilt*t)
  return smooth(opening,.01,.19)*(1-smooth(d-width*opening,-.08,.092))
}

function tint(c:T.Color,p:T.Vector3,w:number,t:number,phase:number,lit:number,s:number,dye:Dye){
  const y=-p.y,edge=abs(w)
  // Preserve the colour under the crown. The tapered blend ends at the nape.
  const weight=smooth(y,.03,.46)
  if(weight<1){
    const sweep=sin(5.7*t+phase)+.31*cos(14.3*t+phase*.53)
    const blade=w+.29*sweep
    const shade=clamp(.24+.23*sin(5.17*t+phase)+.12*blade+.24*edge*edge)
    const depthShade=clamp(.43-.23*cos(phase-t*6.8)-.27*lit)
    c.copy(periwinkle).lerp(pansy,.24+.07*sweep).lerp(lapis,.59*shade+.24*depthShade)
    c.lerp(rootLight,.72*band(blade-.35,.46)*.07*lit)
    c.lerp(periwinkle,.326*clamp((p.z+.08)*3.6))
    const turn=clamp((edge-.489+.23*sweep)*13)
    c.lerp(lapis,clamp(.386*turn+.252*band(blade-.562,.142)+.032*(1-lit)))
    c.lerp(vein,.77*clamp((edge-.94)*17))
    if(!weight)return
    under.copy(c)
  }

  const cheek=dye==='cheek',warm=dye==='bloom',deep=dye==='indigo',crest=dye==='crest'
  const [root,body,end]=dyes[dye]
  const swing=sin(t*6.17+2.41*phase+.54*s)
  const bend=cos(t*7.46+.81*phase-.58*s)
  const spine=w+.21*swing+.093*bend
  const height=y+.162*w+.115*swing-.126*s
  const tip=cheek?smooth(height,1.632,2.68):crest?smooth(height,2.214,2.897)
    :warm?smooth(height,2.31,3.294):deep?smooth(height,2.873,4.111):smooth(height,3.186,4.294)
  const shoulder=band(height-1.38,1.24),elbow=band(height-2.383,.975)
  const bright=smooth(y,.21,.919)*(.828+.172*lit)
  c.copy(root).lerp(body,smooth(y,.26,2.28)).lerp(end,tip)

  // Seen between the bodice and the sleeves, this thin wave receives
  // only reflected light. Let the upper half stay in the dress's shadow.
  if(dye==='veil'){
    c.lerp(lapis,.244*edge*edge+.093*(1-lit))
    c.lerp(periwinkle,.483*band(spine-.126,.546))
    c.lerp(sky,.194*sweepCut(spine+.39,height-2.115,.317,1.319,.56))
    c.lerp(frost,.263*sweepCut(spine-.513,height-2.435,.421,1.133,.65))
    c.lerp(shadeInk,.167*band(spine+.475,.271))
    if(weight<1)c.lerp(under,1-weight)
    return
  }

  // A single shaded plane rolls around the fold. A thinner fork slips out
  // from it. Stagger the shadows from one depth plane to the next.
  const plane=smooth(spine+.297*bend,.254,.556)
  const fork=sweepCut(spine+.49,y-1.711-.873*swing,.212,1.498,.217)
  const tone=clamp(.415*plane+.453*fork+.083*(1-lit))
  c.lerp(shadeInk,tone*(1-.984*tip)).lerp(lilacInk,tone*tip*.816)
  const blue=sweepCut(spine+.188,y-1.897-.389*bend,.517,1.686,-.437)
  const rake=sweepCut(w+.626+.157*bend,y-2.441,.184,1.153,.443)
  c.lerp(sky,bright*(.359*blue+.411*rake)*(1-.694*tip))
  if(cheek){
    c.lerp(glint,.45*sweepCut(w-.192,y-.946,.35,.526,-.39))
    c.lerp(orchid,.487*sweepCut(spine+.128,y-2.261,.481,.982,.44))
  }else if(crest){
    const veil=sweepCut(w-.227,y-1.323,.327,1.145,-.513)
    const facet=sweepCut(w+.334,y-1.735,.326,.857,.469)
    c.lerp(rose,.721*veil+.193*facet)
    const gleam=y-2.438+.089*w-.044*s
    // Where the bend faces the light, break a cool streak into three
    // pointed glints. Their tips do not all terminate at the same height.
    const flash=sweepCut(w+.399,gleam+.018,.206,.341,.113)
    const twinkle=sweepCut(w+.087,gleam+.062,.197,.197,.252)
    const tail=sweepCut(w-.302,gleam+.161,.167,.279,.367)
    c.lerp(sky,.615*band(gleam,.56)*smooth(1-edge,0,.8))
    c.lerp(glint,.946*clamp(flash+.94*twinkle+.847*tail))
    c.lerp(orchid,.59*sweepCut(spine+.017,y-3.018,.591,.776,-.325))
  }else{
    // Echo the colour of the near shoulder on alternate locks, leaving
    // broad cool surfaces between the lilac, blue and pink brushstrokes.
    const stroke=sweepCut(spine+.169,height-1.436,.41,1.221,.637)
    const split=sweepCut(spine-.405,height-1.244,.223,.977,.624)
    const fan=sweepCut(w+.243,y-2.96+.228*bend,.431,1.064,-.496)
    const after=sweepCut(w-.426,y-3.351-.219*swing,.328,1.334,.294)
    const warmSide=s>0 ? .879 : .702
    c.lerp(orchid,clamp((deep ? .129 : warmSide)*(stroke+.524*split)*bright))
    c.lerp(rose,clamp((warm ? .581 : .272)*fan+.387*after)*bright)
    const cut=sweepCut(w-.133,y-2.245-.41*swing,.415,.663,.38)
    const flare=sweepCut(w+.299,height-1.614+.42*bend,.143,.457,.24)
    const blade=.497*elbow*cut+.45*shoulder*flare
    c.lerp(glint,clamp(blade*(deep ? .64 : 1)))
    c.lerp(frost,.189*band(height-3.168,.833)*(1-tip))
  }
  // Keep the underside of each long turn in a quiet indigo. The near
  // facing facets interrupt this plane at the shoulder, forearm and cuff.
  if(deep){
    const cut=w+.242*bend-.18*s
    const upper=sweepCut(cut+.026,y-2.36,.466,1.229,.567)
    const beam=sweepCut(cut-.254,y-2.591,.203,.909,.664)
    const lower=sweepCut(w-.218,y-3.466,.626,.679,-.538)
    c.lerp(lapis,.306*(1-tip)*smooth(y,.53,1.496))
    c.lerp(sky,.64*clamp(upper+.473*beam))
    c.lerp(orchid,.447*lower)
  }else if(warm){
    const fan=sweepCut(w-.276,y-1.681-.163*s,.294,1.257,-.416)
    const shadow=sweepCut(w+.272,y-3.682-.281*swing,.269,1.349,.232)
    const facet=sweepCut(w-.367,y-3.222+.167*bend,.264,.843,-.465)
    c.lerp(lilacInk,.427*shadow)
    c.lerp(orchid,clamp(.689*fan+.554*facet))
  }else if(dye==='azure'){
    const ice=sweepCut(w+.205,y-1.945-.39*bend,.415,.798,-.537)
    const flash=sweepCut(w+.558,y-1.511,.213,.524,.344)
    c.lerp(sky,.435*ice).lerp(glint,.472*flash)
    const mist=sweepCut(w+.43,y-3.496,.358,.994,.364)
    c.lerp(frost,.441*mist)
  }
  // Near the shoulder the pink reflection runs on only one face
  // of the lock. It fans out further under the larger left ornament.
  const wrap=sweepCut(spine-.172,height-1.452,.564,1.067,-.419)
  c.lerp(orchid,(s>0 ? .385 : .207)*wrap*bright)
  c.lerp(glint,.152*wrap*band(spine-.284,.212))
  if(s>0&&!cheek&&!crest){
    const wash=band(height-3.082,.938)*smooth(p.x,1.528,2.283)
    c.lerp(periwinkle,.536*wash)
    c.lerp(sky,.243*wash*band(spine+.219,.553))
  }
  const seam=.272+.097*cos(7.3*t+phase)+.036*tip
  c.lerp(vein,seam*clamp((edge-.971)*35))
  if(weight<1)c.lerp(under,1-weight)
}

// Smaller locks turn sharply at the ends. Transport their transverse frame
// along the centre line to preserve the section through the hooked tip.
function curl(parent:T.Object3D,s:number,label:string,path:Lock[],phase:number,depth=.65,steps=46,dye:Dye='iris',tilt?:number){
  const rows=path as number[][],axis=new V(),n=new V(),across=new V(),a=new V()
  const old=new V(),normal=new V(),rotate=new T.Quaternion()
  const at=(t:number)=>new V(sample(rows,t,0),sample(rows,t,1),sample(rows,t,2))
  const thick=path.some(v=>v[3]>.095)
  let radius=0
  const strand=surface(parent,thick?(path.length>=10?24:20):14,steps,(u,t,c,uv)=>{
    if(!u){
      a.copy(at(t))
      axis.copy(at(t+.001)).sub(at(t-.001)).normalize()
      if(!t){
        normal.set(0,0,1)
        if(abs(axis.z)>.95)normal.set(1,0,0)
        normal.addScaledVector(axis,-axis.dot(normal)).normalize()
      }else{
        normal.applyQuaternion(rotate.setFromUnitVectors(old,axis))
      }
      old.copy(axis)
      n.copy(normal).applyAxisAngle(axis,sample(rows,t,4))
      across.crossVectors(n,axis).normalize()
      radius=max(0,sample(rows,t,3))
    }
    const w=-cos(tau*u),bulge=sin(tau*u)
    const p=a.clone().addScaledVector(across,w*radius).addScaledVector(n,bulge*depth*radius)
    tint(c,p,w,t,phase,abs(bulge),s,dye)
    p.x*=s
    uv.set(w,t)
    return p
  })
  strand.geometry.name=lockName(label,s)
  if(tilt!==undefined&&thick)fibres(parent,strand.geometry,steps,phase+.41*s,tilt)
}

// The longer waves carry a second, lifted wisp. Pairing the front and rear
// strips keeps their ring centres on the parent spline. The pose guide can
// transport both layers without another joint or a separate draw call.
function fibres(parent:T.Object3D,g:T.BufferGeometry,steps:number,phase:number,tilt:number){
  const {position:pos,color:rgb}=g.attributes
  const centre=new V(),across=new V(),normal=new V(),tone=new T.Color()
  const stride=pos.count/(steps+1),last=stride-1
  const start=.146+.066*sin(phase*4.3)
  const pair=surface(parent,6,steps,(u,t,c,uv)=>{
    const row=Math.round(t*steps)*stride,col=Math.round(u*6)
    if(col===0){
      centre.fromBufferAttribute(pos,row).lerp(across.fromBufferAttribute(pos,row+last/2),.5)
      across.sub(centre)
      normal.fromBufferAttribute(pos,row+last/4).sub(centre)
    }
    const j=(col+1)%6,edge=j%3-1,side=j<3?1:-1
    const arch=smooth(t,start,start+.156)*(1-smooth(t,.598,.866))
    const turn=tilt+.429*sin(t*9.43+phase)+.248*cos(14.4*t+phase)
    const open=.5+.5*sin(8.571*t+phase)
    const gap=abs(tilt)>.82 ? .583 : .297
    const shell=.877+arch*(.171+gap*open)
    const spread=.14+.86*smooth(t,start,start+.25)*(1-smooth(t,.588,.842))
    const angle=turn+edge*spread*(.097+.12*smooth(shell,.971,1.184))
    const radius=(shell-.057*spread*abs(edge))*side
    const p=centre.clone().addScaledVector(across,sin(angle)*radius)
      .addScaledVector(normal,cos(angle)*radius)
    // The source ring begins on its negative transverse axis.
    const colAt=last*((1.25+turn/tau+(side<0 ? .5 : 0))%1)
    const index=Math.floor(colAt)
    c.fromBufferAttribute(rgb,row+index).lerp(tone.fromBufferAttribute(rgb,row+index+1),colAt-index)
    const shine=.5+.5*cos(7.21*t+phase*1.74)
    if(edge<0)c.lerp(vein,.762)
    else c.lerp(tone.copy(rose).lerp(glint,shine),edge===0 ? .55 : .184)
    uv.set(edge*.784,t)
    return p
  })
  // The seam is at the centre of the front strip. Omit the bridges across
  // the parent, leaving only the four spans on its two faces.
  const indices:number[]=[]
  for(let k=0;k<steps;k++)for(const j of [0,2,3,5]){
    const a=k*7+j
    indices.push(a,a+1,a+7,a+7,a+1,a+8)
  }
  pair.geometry.name='细丝 · '+g.name
  pair.geometry.setIndex(indices)
  pair.geometry.computeVertexNormals()
}

// The broad ribbons have a separate spline on each side, so the turn
// below a shoulder is steeper on the outer edge than on the inner edge.
type Ribbon=[number,number,number,number,number,number,number]
function ribbon(parent:T.Object3D,s:number,label:string,path:Ribbon[],phase:number,steps=85,dye:Dye='iris',hook=false){
  const centre=(t:number)=>new V(sample(path,t,0)+sample(path,t,3),
    sample(path,t,1)+sample(path,t,4),sample(path,t,2)+sample(path,t,5))
  const a=new V(),b=new V(),axis=new V(),n=new V(),side=new V(),top=new T.Color()
  let thickness=0
  const lock=surface(parent,dye==='crest'?36:30,steps,(u,t,c,uv)=>{
    if(!u){
      a.set(sample(path,t,0),sample(path,t,1),sample(path,t,2))
      b.set(sample(path,t,3),sample(path,t,4),sample(path,t,5))
      axis.copy(centre(t+.001)).sub(centre(t-.001)).normalize()
      // Keep the transverse frame from flipping over a shoulder bend.
      axis.y-=2.34*clamp(.41-a.y)*(hook?smooth(1-t,.073,.267):1)
      side.subVectors(b,a)
      n.crossVectors(side,axis).normalize()
      thickness=min(max(0,sample(path,t,6)),.46*side.length())
    }
    const w=-.624*cos(tau*u)+.376*(1-abs(4*u-2)),bulge=sin(tau*u)
    const wave=.14*sin(7.4*t+phase)+.05*sin(21*t+phase)
    const cut=band(w-.51-wave,.139),reflect=band(w+.49+wave,.286)
    const p=a.clone().lerp(b,.5+.5*w).addScaledVector(n,bulge*thickness*(1-.079*cut+.068*reflect))
    const y=p.y,x=p.x,lit=clamp(bulge*1.45)
    const accent=band(y-.45-.43*pow(abs(x),1.8)-.16*w*w,.122)
    const swept=clamp((-y-.311)*1.92)
    tint(c,p,w,t,phase,abs(bulge),s,dye)
    if(swept<1){
      const light=clamp(.56+.29*sin(7*t+phase)-.085*w+.086*sin(5*w+phase))
      const ripple=sin(.79*phase+y*1.17+1.4*w)
      top.copy(iris).lerp(mist,clamp(.71-.41*abs(y-.29))).lerp(lilac,.51*band(y+.136+.194*ripple,.324))
      top.lerp(violet,clamp(.204*(1-light)+.43*clamp((abs(w)-.6)*2.44)+.11*cut+.39*clamp(-bulge)))
      top.lerp(shine,lit*clamp(.414*accent+.21*reflect*light+.091*band(w+.062+.093*ripple,.102)))
      top.lerp(depth,.68*clamp((abs(w)-.928)*15)*clamp(8*t))
      c.lerp(top,1-swept)
    }
    uv.set(w,t)
    p.x*=s
    return p
  })
  lock.geometry.name=lockName(label,s)
}

function rearLocks(parent:T.Object3D,s:number){
  ribbon(parent,s,'后颈短卷',[
    [.003,1.02,-.82, .015,1.027,-.823,.002],
    [.054,.927,-.943, .247,.89,-.874,.034],
    [.108,.757,-1.103, .426,.677,-1.033,.066],
    [.157,.505,-1.202, .524,.365,-1.114,.065],
    [.181,.22,-1.224, .541,.037,-1.119,.084],
    [.199,-.172,-1.214, .572,-.337,-1.118,.11],
    [.204,-.559,-1.124, .627,-.691,-1.087,.106],
    [.225,-.895,-1.031, .741,-.969,-1.07,.109],
    [.408,-1.166,-.873, .972,-1.151,-1.121,.102],
    [.742,-1.324,-.898, 1.274,-1.311,-1.239,.124],
    [1.106,-1.482,-1.134, 1.743,-1.544,-1.457,.146],
    [1.542,-1.772,-1.402, 2.161,-1.776,-1.714,.158],
    [1.874,-2.126,-1.674, 2.357,-2.066,-1.989,.165],
    [2.008,-2.398,-1.921, 2.344,-2.368,-2.193,.146],
    [1.946,-2.713,-2.104, 2.28,-2.672,-2.324,.141],
    [1.903,-3.057,-2.244, 2.206,-2.906,-2.381,.114],
    [2.039,-3.327,-2.351, 2.208,-3.099,-2.431,.098],
    [2.329,s<0 ? -3.437 : -3.486,-2.375, 2.336,-3.224,-2.434,.082],
    [s<0 ? 2.574 : 2.561,-3.306,-2.301, 2.423,-3.206,-2.354,.057],
    [2.498,s<0 ? -3.029 : -3.081,-2.153, 2.498,s<0 ? -3.029 : -3.081,-2.153,.001]
  ],1.33,111,'crest',true)
  ribbon(parent,s,'后侧长卷',[
    [.018,1.08,-.453, .027,1.085,-.45,.004],
    [.191,1.02,-.713, .441,1.035,-.411,.069],
    [.309,.901,-.934, .752,.87,-.668,.076],
    [.455,.637,-1.054, .887,.494,-.743,.114],
    [.51,.258,-1.091, .902,.119,-.782,.113],
    [.529,-.191,-1.069, .915,-.275,-.802,.137],
    [.555,-.574,-1.022, 1.004,-.637,-.851,.121],
    [.687,-.898,-.947, 1.215,-.976,-.891,.126],
    [.911,-1.214,-.909, 1.526,-1.31,-.941,.149],
    [1.264,-1.548,-1.107, 1.88,-1.573,-1.229,.168],
    [1.731,-1.976,-1.402, s<0 ? 2.081 : 2.259,-1.945,-1.512,.182],
    [1.863,-2.396,-1.649, s<0 ? 2.118 : 2.476,-2.363,-1.821,.192],
    [2.047,-2.832,-1.903, s<0 ? 2.279 : 2.601,-2.679,-2.021,.174],
    [2.231,-3.158,-2.008, s<0 ? 2.532 : 2.684,-3.023,-2.16,.168],
    [2.318,-3.426,-2.068, 2.611,-3.368,-2.223,.153],
    [2.416,-3.687,-2.171, 2.708,-3.661,-2.291,.123],
    [2.403,-3.92,-2.152, 2.669,-3.952,-2.256,.126],
    [2.534,-4.256,-2.174, 2.772,-4.112,-2.222,.128],
    [2.678,-4.542,-2.141, 2.968,-4.382,-2.175,.142],
    [2.75,-4.69,-2.075, 3.008,-4.686,-2.129,.121],
    [2.74,-4.809,-1.973, 2.932,-4.935,-2.049,.098],
    [2.673,-4.895,-1.9, 2.705,-5.049,-1.922,.074],
    [2.567,-4.916,-1.868, 2.539,-5.006,-1.886,.046],
    [2.516,-4.841,-1.879, 2.516,-4.841,-1.879,.001]
  ],2.37,122,'azure',true)
  ribbon(parent,s,'耳后侧卷',[
    [.195,1.009,-.371, .196,1.01,-.369,.001],
    [.508,.891,-.747, .79,.77,-.295,.132],
    [.733,.618,-.87, .986,.411,-.289,.139],
    [.81,.215,-.811, 1.005,.058,-.398,.118],
    [.824,-.118,-.784, 1.049,-.303,-.456,.12],
    [.896,-.546,-.846, 1.093,-.686,-.538,.119],
    [1.053,-.964,-.928, 1.291,-1.103,-.618,.123],
    [1.344,-1.284,-1.04, 1.749,-1.423,-.862,.137],
    [1.658,-1.617,-1.296, 2.061,-1.712,-1.021,.145],
    [s<0 ? 1.896 : 2.008,-2.004,-1.59, s<0 ? 2.207 : 2.497,-2.095,-1.349,.152],
    [s<0 ? 2.085 : 2.341,-2.441,-1.978, s<0 ? 2.271 : 2.729,-2.437,-1.741,.143],
    [s<0 ? 2.437 : 2.607,-2.697,-2.178, s<0 ? 2.763 : 2.92,-2.76,-2.084,.137],
    [2.756,-2.957,-2.334, 3.097,-3.116,-2.361,.161],
    [2.863,-3.278,-2.482, 3.206,-3.468,-2.53,.176],
    [2.813,-3.659,-2.603, 3.137,-3.833,-2.647,.13],
    [2.718,-3.962,-2.684, 3.015,-4.062,-2.725,.124],
    [2.836,-4.346,-2.649, 3.067,-4.259,-2.702,.098],
    [3.143,-4.453,-2.51, 3.188,-4.339,-2.594,.054],
    [s<0 ? 3.27 : 3.396,-4.222,-2.413, s<0 ? 3.27 : 3.396,-4.222,-2.413,.001]
  ],3.17,107,'bloom',true)
}

// The two sides have different loose ends. Each opens a gap in front
// and in profile. The shorter rear curl turns up above the cuffs.
function looseEnds(parent:T.Object3D,s:number){
  // The first plane returns behind the shoulders. It fills the profile
  // without closing the narrow V above the collar.
  const left=s<0
  curl(parent,s,'肩后里层',[[.479,-.164,-.49,0],[.638,-.722,-.352,.166],
    [.819,-1.065,-.578,.212],[1.229,-1.401,-.739,.217],
    [1.583,-1.799,-.931,.217],[left ? 1.722 : 1.854,-2.224,-1.004,.201],
    [left ? 1.976 : 2.084,-2.695,-1.079,.275,.162],
    [left ? 2.284 : 2.326,-3.047,-1.091,.258,.214],
    [left ? 2.496 : 2.631,-3.356,-1.146,.213,.11],
    [left ? 2.558 : 2.695,-3.648,-1.136,.159,-.155],
    [left ? 2.504 : 2.607,-3.932,-1.165,.121,-.267],
    [left ? 2.347 : 2.453,-4.149,-1.197,.061,-.331],
    [left ? 2.147 : 2.238,-4.151,-1.236,0,-.425]],.91,.636,78,'indigo',left ? -.626 : .439)
  curl(parent,s,'肩后中层',[[.714,.412,-.593,0],[.857,-.102,-.61,.079],
    [.946,-.587,-.67,.126],[1.11,-1.047,-.904,.141],
    [1.31,-1.549,-1.165,.148],[1.651,-1.951,-1.336,.165],
    [left ? 1.861 : 2.112,-2.322,-1.488,.21,.061],
    [left ? 2.018 : 2.427,-2.694,-1.688,.224,.127],
    [left ? 2.212 : 2.431,-3.036,-1.793,.261,.168],
    [left ? 2.417 : 2.487,-3.393,-1.804,.258,.019],
    [left ? 2.537 : 2.639,-3.675,-1.723,.216,-.23],
    [left ? 2.507 : 2.635,-3.977,-1.634,.189,-.368],
    [left ? 2.505 : 2.573,-4.278,-1.488,.171,-.33],
    [left ? 2.368 : 2.512,-4.534,-1.368,.173,-.158],
    [left ? 2.371 : 2.478,left ? -4.754 : -4.852,-1.412,.137,-.167],
    [left ? 2.423 : 2.518,left ? -4.91 : -5.064,-1.529,.106,-.274],
    [left ? 2.497 : 2.593,left ? -4.971 : -5.162,-1.692,.06,-.408],
    [left ? 2.636 : 2.713,left ? -4.884 : -5.089,-1.822,0,-.629]],1.18,.777,94,'iris',-.987)
  curl(parent,s,'肘上翘梢',[[1.53,-1.862,-1.565,0],[1.875,-2.18,-1.87,.072],
    [2.061,-2.398,-2.153,.096],[2.023,-2.692,-2.337,.082],
    [1.983,-2.931,-2.41,.065],[2.081,-3.151,-2.441,.067],
    [2.197,left ? -3.216 : -3.198,-2.422,.063],[2.337,left ? -3.178 : -3.145,-2.38,.033],
    [left ? 2.388 : 2.39,left ? -3.068 : -3.021,-2.317,0]],1.61,.623,43,'bloom')
  curl(parent,s,'肘下细卷',[[1.841,-2.063,-1.326,0],[2.041,-2.579,-1.561,.057],
    [2.302,-2.931,-1.751,.078],[2.486,-3.225,-1.849,.091],
    [2.523,-3.539,-1.909,.076],[2.464,-3.742,-1.875,.039],
    [2.281,-3.866,-1.789,0]],1.16,.67,37,'azure')
  curl(parent,s,'外层回钩',[[2.587,-3.327,-2.182,0],[2.63,-3.599,-2.331,.059],
    [2.891,-3.97,-2.514,.101],[3.008,-4.163,-2.473,.083],
    [3.166,-4.182,-2.383,.062],[3.211,-4.087,-2.316,.036],
    [3.136,-4.026,-2.291,0]],1.91,.64,38,'bloom')
  curl(parent,s,'后端垂弧',[[2.775,-3.765,-2.263,0],[2.867,-4.039,-2.321,.082],
    [2.819,-4.303,-2.377,.092],[2.715,-4.555,-2.317,.093],
    [2.628,-4.774,-2.256,.087],[2.628,-4.996,-2.279,.081],
    [left ? 2.611 : 2.548,left ? -5.073 : -5.15,-2.37,.061],
    [left ? 2.644 : 2.573,left ? -5.161 : -5.316,-2.325,.038],
    [left ? 2.739 : 2.651,left ? -5.202 : -5.367,-2.219,0]],1.69,.674,43,'bloom')

  // A turned underside gives the large ear-side wave a second point
  // in profile without crossing the wrist on the front view.
  curl(parent,s,'外卷底层',[[2.075,-2.39,-1.548,0],[left ? 2.622 : 2.643,-2.769,-1.827,.119],
    [left ? 2.938 : 2.929,-3.071,-2.094,.116],[3.043,-3.391,-2.242,.131],
    [2.986,-3.691,-2.343,.151],[2.876,-4.023,-2.306,.17],
    [2.785,-4.297,-2.259,.147],[2.872,-4.528,-2.113,.115],
    [2.912,-4.734,-1.916,.071],[2.868,-4.897,-1.751,.044],
    [2.691,-4.949,-1.659,0]],1.92,.78,48,left?'bloom':'azure')

  // Two loose arcs part at different heights behind the earrings. The
  // first sweeps back from the nape, turning upwards behind each shoulder.
  curl(parent,s,'耳后飞丝',[[.899,.091,-.627,0],[.951,-.234,-.819,.071],
    [1.073,-.519,-.958,.077],[1.29,-.764,-1.148,.052],
    [s>0 ? 1.598 : 1.512,-1.076,-1.474,.034],
    [s>0 ? 1.777 : 1.552,-1.361,-1.627,.057],
    [s>0 ? 1.769 : 1.58,-1.638,-1.691,.068],
    [s>0 ? 1.886 : 1.788,-1.909,-1.913,.039],
    [2.083,-2.176,-2.125,0]],.715,.868,49)
  if(s<0){
    curl(parent,s,'耳后垂丝',[[.916,-.059,-.594,0],[.981,-.47,-.731,.023],
      [1.157,-.944,-.934,.028],[1.385,-1.263,-1.178,.042],
      [1.704,-1.512,-1.341,.046],[2.041,-1.76,-1.547,.032],
      [2.221,-1.971,-1.754,0]],1.19,.694,38)
    curl(parent,s,'肩外蓝卷',[[.953,-.491,-.571,0],[1.032,-.981,-.519,.108,.07],
      [1.284,-1.317,-.644,.152,.131],[1.598,-1.616,-.823,.203,.01],
      [2.052,-1.821,-1.058,.167,-.131],[2.533,-1.933,-1.624,.154,-.37],
      [2.858,-2.192,-2.144,.131,-.447],[2.832,-2.51,-2.355,.114,-.632],
      [2.684,-2.715,-2.289,.079,-.81],[2.483,-2.76,-2.097,0,-1.05]],.52,.816,56,'azure',1.217)
    curl(parent,s,'肩下一绺',[[1.427,-1.442,-.77,0],[1.747,-1.748,-.811,.061],
      [2.062,-1.934,-.987,.081],[2.192,-2.162,-1.067,.076],
      [2.137,-2.396,-.937,.069],[1.946,-2.531,-.828,.057],
      [1.737,-2.482,-.784,.038],[1.648,-2.359,-.787,0]],.86,.641,43,'azure')
    curl(parent,s,'肩上翘丝',[[1.613,-1.747,-1.113,0],[2.036,-1.801,-1.34,.054],
      [2.356,-1.733,-1.569,.044],[2.511,-1.548,-1.663,.037],
      [2.433,-1.404,-1.639,0]],.71,.564,28,'azure')
    curl(parent,s,'肩外弧丝',[[1.824,-1.923,-1.291,0],[2.231,-1.981,-1.771,.042],
      [2.692,-1.866,-1.986,.029],[3.004,-2.039,-2.173,.036],
      [3.059,-2.351,-2.287,.041],[2.936,-2.556,-2.264,.028],
      [2.701,-2.691,-2.213,0]],1.56,.648,44)
    curl(parent,s,'外侧大卷',[[1.78,-2.208,-1.203,0],[2.015,-2.472,-1.584,.089],
      [2.288,-2.714,-1.971,.162],[2.805,-2.888,-2.326,.176],
      [3.052,-3.128,-2.588,.16],[3.102,-3.443,-2.688,.155],
      [3.003,-3.788,-2.647,.141],[2.909,-4.055,-2.582,.133],
      [2.923,-4.36,-2.634,.129],[3.154,-4.526,-2.829,.105],
      [3.384,-4.54,-3.036,.081],[3.532,-4.448,-3.124,.067],
      [3.563,-4.293,-3.103,.042],[3.48,-4.144,-3.017,.027],
      [3.389,-4.104,-2.944,0]],1.78,.74,72,'bloom',1.138)
    curl(parent,s,'外侧弧丝',[[2.375,-2.712,-1.817,0],[2.827,-2.778,-2.09,.035],
      [3.036,-3.079,-2.28,.036],[2.956,-3.394,-2.362,0]],1.76,.59,25,'bloom')
  }else{
    curl(parent,s,'耳后翘丝',[[.939,-.305,-.668,0],[1.014,-.538,-.876,.053],
      [1.281,-.824,-1.041,.052],[1.447,-1.072,-1.209,.037],
      [1.409,-1.293,-1.349,.046],[1.29,-1.349,-1.34,.028],
      [1.249,-1.288,-1.247,0]],2.02,.69,37)
    curl(parent,s,'肩外粉卷',[[.913,-.447,-.531,0],[1.025,-.793,-.463,.093],
      [1.297,-1.294,-.661,.142],[1.587,-1.541,-.813,.178],
      [1.94,-1.891,-.986,.134],[2.284,-1.934,-1.278,.122],
      [2.592,-1.82,-1.545,.083],[2.824,-1.838,-1.872,.049],
      [2.967,-2.116,-2.08,.042],[2.89,-2.317,-2.084,.026],
      [2.747,-2.311,-1.931,0]],1.932,.76,61,'bloom',.781)
    curl(parent,s,'肩外细丝',[[1.664,-1.621,-1.227,0],[1.976,-1.839,-1.331,.063],
      [2.281,-1.894,-1.591,.039],[2.694,-1.824,-1.739,.026],
      [2.821,-1.987,-1.856,.022],[2.782,-2.135,-1.879,0]],2.664,.71,29,'bloom')
    curl(parent,s,'肩后细丝',[[1.388,-1.218,-.967,0],[1.657,-1.345,-1.094,.042],
      [1.976,-1.459,-1.191,.032],[2.197,-1.69,-1.304,.045],
      [2.234,-2.019,-1.311,.03],[2.103,-2.214,-1.267,0]],2.161,.624,27,'bloom')
    curl(parent,s,'肩下挑梢',[[1.252,-1.327,-.641,0],[1.784,-1.874,-.843,.167],
      [2.15,-2.12,-.988,.182],[2.508,-2.464,-1.303,.189],
      [2.914,-2.798,-1.847,.105],[3.165,-2.813,-2.117,.071],
      [3.267,-2.662,-2.244,.045],[3.201,-2.541,-2.263,0]],2.179,.653,46,'iris',1.093)
  }
  // Taper the two long outer arcs on separate turns. The overlap falls
  // behind the widest part of the curl, leaving an open fork at its tip.
  curl(parent,s,'中段飞丝',[[2.18,-2.273,-1.699,0],
    [left ? 2.473 : 2.663,-2.699,-2.064,.023],
    [left ? 2.934 : 3.072,-2.94,-2.268,.029],
    [left ? 3.277 : 3.233,-3.132,-2.447,.038],
    [left ? 3.371 : 3.254,-3.386,-2.516,.036],
    [left ? 3.322 : 3.198,-3.609,-2.52,.029],
    [3.036,-3.893,-2.565,0]],2.347,.64,41,'bloom')
  curl(parent,s,'下段飞丝',[[2.813,-2.927,-2.292,0],[3.025,-3.128,-2.492,.038],
    [left ? 3.256 : 3.194,-3.379,-2.714,.053],
    [left ? 3.329 : 3.271,-3.634,-2.851,.051],
    [left ? 3.264 : 3.26,-3.874,-2.916,.042],
    [3.117,-4.019,-2.821,.044],[2.942,-4.074,-2.668,.042],
    [2.832,-4.172,-2.531,0]],2.159,.71,43,'bloom')
}

// Leave the helix visible above the moving stud. Ease the inset across
// both the underlying crown and the swept lock above it.
function earSeat(y:number,z:number){
  return smooth(y,-.221,-.101)*(1-smooth(y,.018,.154))*
    smooth(-z,.066,.227)*(1-smooth(-z,.431,.612))
}

// The temple sweeps behind the earlobe, narrowing to a single tie under
// the bun. Rolled edges and a common cross-section keep the partings joined
// as the camera moves between a side view and a portrait.
function temple(parent:T.Object3D,s:number){
  // Lower edge (x,y,z), upper edge, outward bow and strand curvature.
  const path=[
    [.621,-.132,.162, .578,.786,.142,.115,.031],
    [.782,-.177,.04, .764,.718,.073,.134,.034],
    [.837,-.123,-.11, .883,.59,-.091,.136,.021],
    [.867,-.173,-.201, .927,.567,-.246,.134,-.005],
    [.873,-.191,-.326, .926,.617,-.367,.135,-.015],
    [.922,-.137,-.459, .934,.644,-.475,.116,-.029],
    [.943,.026,-.563, .941,.612,-.564,.105,-.036],
    [.976,.222,-.627, .955,.533,-.671,.081,-.031],
    [1.008,.358,-.742, .97,.43,-.756,.01,-.006]
  ]
  const cuts=[0,.147,.423,.561,.643,.826,1]
  const profile=cuts.slice(1).flatMap((h,k)=>[0,.025,.104,.27,.479,.624,.809,.918,.983]
    .map(t=>[cuts[k]+(h-cuts[k])*t,k,t]))
  profile.push([1,cuts.length-2,1])
  const n=profile.length-1
  const interior=color('#544988'),dark=color('#392f67'),high=color('#c6cbff')
  surface(parent,2*n,58,(u,t,c)=>{
    const [q,k,f]=profile[Math.round(2*n*min(u,1-u))]
    const wave=sin(pi*q),crest=sin(pi*f),front=u<=.5
    const at=(j:number)=>sample(path,t,j)*(1-q)+sample(path,t,j+3)*q
    const end=smooth(t,.708,.972),open=smooth(t,.118,.513)
    const light=smooth(q,.015,.58)*(.74+.26*crest)
    const fork=clamp(1-crest*4.67)*(.114+.731*sin(6.2*t+.77*k)**2)
    const y=at(1)+wave*sample(path,t,7)
    const z=at(2)-.026*wave*sin(5.2*t)+.021*sin(2.4*q)*wave
    const bow=sample(path,t,6)*wave**.634
    const helix=.129*band(z+.281,.227)*(1-smooth(y,-.01,.245))
    const x=at(0)+(front?bow:-.061*wave)+.006*crest*sin(pi*t)-helix-.116*earSeat(y,z)
    const flare=band(f-.62,.18)*band(t-.55-.032*sin(q*11.7),.198)
    const shine=band(f-.42,.39)*band(t-.63+.19*q,.21)
    c.copy(interior).lerp(mist,clamp(.182+.528*light+.13*wave+.125*q))
    c.lerp(lilac,.141*light+.123*end)
    c.lerp(high,.42*flare+.244*shine)
    c.lerp(depth,clamp(.086+.123*end+.163*(1-open)+.133*(1-crest)**2))
    c.lerp(dark,(front?.65:.88)*clamp(fork+band(q,.024)+band(q-1,.028)))
    return new V(s*x,y,z)
  })
}

// Shape the occipital plane before binding the moving lengths. The same
// falloff reaches across the cap and the lifted strips, stopping short of
// the fastening and of the low locks just above the collar.
function shapeNape(layer:T.Group,loose=false){
  for(const child of layer.children){
    const g=(child as T.Mesh).geometry,p=g.getAttribute('position')
    for(let i=0;i<p.count;i++){
      const y=p.getY(i),z=p.getZ(i)
      const root=smooth(y,-1.048,-.15)*(1-smooth(y,.472,1.21))
      const inset=smooth(-z,.465,1.313)*root*(.291-.031*smooth(y,.26,.63))
      if(loose){
        const temple=smooth(-z,.178,.431)*smooth(y,-.762,-.203)*(1-smooth(y,.41,.792))
        const x=p.getX(i)
        const seat=.072*earSeat(y,z)*smooth(-z,.267,.433)
        p.setX(i,x-Math.sign(x)*(.124*temple+seat)*smooth(abs(x),.758,1.049))
      }
      p.setZ(i,z+inset)
    }
    g.computeVertexNormals()
  }
}

export function hair(head:T.Object3D,flow:T.Object3D) {
  const shell=group(head,'发冠')
  const brushed=new T.Group()
  brushed.name='挽起刘海'
  brushed.visible=false
  brushedFringe(brushed)
  // A shallow part lets the forelock grow out between the two rounded
  // ridges. Cartesian marks avoid a pinwheel at the pole when looking down.
  surface(shell,64,38,(u,v,c)=>{
    const a=u*tau,b=(v-.5)*pi
    const taper=clamp((-sin(b)-.34)/.66)
    const x=.998*sin(a)*cos(b)*(1-.195*taper),z=.925*cos(a)*cos(b)-.226
    const top=clamp((sin(b)-.747)*4.62)
    const part=top*band(x,.167)
    // Tuck the lower cap into the skull, clear of the jaw when looking up.
    const y=.258+.94*sin(b)-.057*part+.487*taper
    const stroke=band(abs(x)-.272+.096*cos(5.8*z),.194)
    c.copy(mid).lerp(shadow,.228+.29*part+.39*clamp(.61-sin(b)))
    c.lerp(depth,.39*taper)
    c.lerp(shine,top*(.17*stroke+.056*band(x,.076)))
    const cheek=smooth(.54-y,.04,.58)*smooth(z,-.17,.31)
    // Carry the lining behind the open sockets of the fitted VRoid head.
    // A full shell here used to cut through the new sclera and upper lid.
    const orbit=1-smooth(y,.062,.407)
    const inset=Math.max(0,z+.12)*.681*orbit
    return new V(x*(1-.213*cheek-.149*earSeat(y,z)),y,z-inset)
  })
  crown(shell)
  shapeNape(shell)
  const ears = [-1,1].map(s=>catEar(head,s))
  const locks=new T.Group()
  rearCap(locks)
  for(const s of [-1,1]){
    bun(shell,s)
    // Tuck the front locks behind the ears, travelling over the shoulders
    // near the collarbone. Roll the strand outwards at each sweeping turn.
    curl(locks,s,'肩前卷',[[.574,.831,.016,0],[.697,.432,-.083,.069,-.09],
      [.704,.064,-.152,.094,-.29],[.679,-.304,-.174,.102,-.493],
      [.649,-.633,-.01,.103,-.527],[.596,-.974,.328,.091,-.345],
      [.534,-1.323,.686,.086,-.064],[.522,-1.611,.79,.099,.137],
      [s>0 ? .634 : .653,-1.881,.794,.101,.206],
      [s>0 ? .732 : .826,-2.146,.72,.09,.211],
      [s>0 ? .782 : .888,-2.375,.61,.082,.127],
      [s>0 ? .776 : .867,-2.552,.553,.068,.004],
      [s>0 ? .728 : .789,-2.661,.568,.044,-.106],
      [s>0 ? .64 : .709,-2.645,.627,0,-.227]],1.808,.703,89,'cheek')
    curl(locks,s,'肩前外丝',[[.719,.224,.003,0],[.736,-.228,-.178,.033],
      [.756,-.619,-.058,.027],[.732,-.927,.279,.022],
      [.673,-1.228,.637,.018],[.531,-1.592,.784,0]],1.65,.615,35,'cheek')
    curl(locks,s,'肩前内丝',[[.661,-.269,-.142,0],[.613,-.621,.083,.032],
      [.554,-.926,.369,.025],[.439,-1.275,.693,.021],
      [.412,-1.602,.791,.017],[.473,-1.837,.812,.016],
      [.648,-2.019,.786,.021],[s>0 ? .804 : .867,-2.213,.711,0]],1.82,.622,43,'cheek')
    curl(locks,s,'肩前尾丝',[[.577,-1.573,.781,0],[.637,-1.763,.775,.021],
      [s>0 ? .819 : .893,-2.034,s>0 ? .667 : .719,.028],
      [s>0 ? .858 : .972,-2.294,s>0 ? .518 : .591,.021],
      [s>0 ? .846 : .958,-2.516,s>0 ? .5 : .535,.016],
      [s>0 ? .792 : .884,-2.688,.57,0]],1.54,.644,36,'cheek')
    temple(shell,s)
    earring(head,s)
    strand(brushed,s,'挽起发束',[[s*.705,.739,.323,.013],[s*.847,.453,.33,.072],
      [s*.886,.118,.272,.137],[s*.821,-.213,.189,.138],[s*.775,-.507,.222,.116],
      [s*.754,-.819,.385,.085],[s*.68,-1.101,.513,.002]],1.42,.71,[s*.71,0,.704])
    rearLocks(locks,s)
    // Underlayers between the ears and collar hide the scalp's underside
    // at an upward pitch and keep the V open when viewed from behind.
    strand(locks,s,'后颈内衬',[[s*.439,-.054,-.51,.087],[s*.514,-.342,-.408,.244],
      [s*.503,-.65,-.397,.249],[s*.492,-.954,-.444,.216],
      [s*.593,-1.19,-.587,.226],[s*.878,-1.336,-.718,.159],
      [s*1.184,-1.445,-.739,.011]],.734,.602,[s*.24,0,1],36)
    looseEnds(locks,s)
    // A pair of slender ends sit just over the rear collar.
    strand(locks,s,'颈侧弧',[[s*.311,-.158,-1.142,.009],[s*.233,-.55,-1.15,.037],[s*.224,-.939,-1.061,.029],
      [s*.339,-1.299,-.927,.028],[s*.526,-1.387,-.914,.026],[s*.719,-1.314,-.876,.022],
      [s*.997,-1.357,-.82,.002]],1.63,.77,[0,0,-1],40)
  }
  // The darker, inner wave falls along the back, inside each elbow.
  // Bend its upper edge around the shoulder blade to leave the strap clear.
  for(const s of [-1,1]){
    ribbon(locks,s,'背侧内浪',[
      [.49,-.186,-.474, .49,-.186,-.474,0],
      [.648,-.714,-.512, .751,-.747,-.448,.052],
      [.867,-1.098,-.353, 1.085,-1.167,-.874,.057],
      [1.113,-1.461,-.46, 1.354,-1.499,-.986,.061],
      [.922,-1.836,-.587, 1.339,-1.862,-1.127,.076],
      [.801,-2.147,-.471, 1.226,-2.151,-1.171,.074],
      [.799,-2.389,-.431, 1.132,-2.351,-1.101,.071],
      [.824,-2.599,-.385, 1.071,-2.575,-.998,.062],
      [.862,-2.756,-.459, 1.018,-2.738,-.939,.049],
      [.903,-2.871,-.615, 1.018,-2.81,-.963,.038],
      [.942,-2.963,-.866, 1.039,-2.925,-1.082,.031],
      [s>0 ? 1.032 : 1.051,-3.045,-1.168, s>0 ? 1.032 : 1.051,-3.045,-1.168,0]
    ],3.111,54,'veil')
    // Fill the hollow that opens between the inside and outside waves in
    // profile. The ribbon turns from the nape into the space behind the cuff.
    ribbon(locks,s,'肩胛垂卷',[
      [1.12,-1.32,-.737, 1.12,-1.32,-.737,0],
      [1.215,-1.69,-.889, 1.272,-1.66,-1.163,.057],
      [1.348,-2.103,-1.029, 1.434,-2.082,-1.391,.095],
      [1.306,-2.538,-.966, 1.588,-2.499,-1.634,.147],
      [1.276,-2.952,-.814, 1.782,-2.921,-1.763,.173],
      [1.445,-3.335,-.86, 1.884,-3.297,-1.736,.137],
      [1.668,-3.677,-1.014, 1.972,-3.689,-1.699,.115],
      [1.803,-3.975,-1.208, 2.014,-4.079,-1.726,.082],
      [1.834,-4.192,-1.414, 1.951,-4.239,-1.694,.054],
      [1.771,-4.402,-1.644, 1.771,-4.402,-1.644,0]
    ],2.681,62,'azure')
  }
  // A secondary point lifts out of the wave behind each wrist. Hold
  // the two ends at different heights, leaving the fingertips visible.
  for(const s of [-1,1]){
    const left=s<0
    curl(locks,s,'腕侧飞丝',[[2.547,-3.763,-1.68,0],
      [left ? 2.715 : 2.849,-3.977,-1.682,.041],
      [left ? 2.864 : 3.021,-4.211,-1.702,.058],
      [left ? 2.888 : 3.079,-4.482,-1.749,.061],
      [left ? 2.782 : 3.007,-4.723,-1.854,.047],
      [left ? 2.762 : 2.878,-4.935,-1.978,.032],
      [left ? 2.801 : 2.926,left ? -5.035 : -5.081,-2.102,.024],
      [left ? 2.91 : 3.025,left ? -5.039 : -5.041,-2.175,0]],1.342,.618,39,'bloom')
  }
  shapeNape(locks,true)
  fringe(shell)
  const moveHair=mergeLocks(flow,locks.children.map(o=>(o as T.Mesh).geometry),true)
  hairpin(head)
  rearStars(flow)
  return {ears,moveHair,brushed}
}
