import * as T from 'three'
import { V, Point, Lock, clamp, color, group, jewel, line, mesh, mix, sample, surface, tau } from './geometry'

const ink=color('#39305f'), shade=color('#6b61a2'), lavender=color('#b8b8f3')
const blue=color('#a6aceb'), gleam=color('#d5e8ff'), lilac=color('#dda7f0')
const porcelain=color('#fffaf6'), furShade=color('#cbbad1'), furEdge=color('#875b80')

function curl(parent:T.Object3D,path:Lock[],depth:number,face:Point,under=0){
  const eye=new V(...face).normalize()
  const nodes=path as number[][]
  const center=(t:number)=>new V(sample(nodes,t,0),sample(nodes,t,1),sample(nodes,t,2))
  const p=new V(),tangent=new V(),across=new V(),normal=new V()
  let r=0
  surface(parent,20,(path.length-1)*6,(u,t,c)=>{
    if(u===0){
      p.copy(center(t))
      tangent.copy(center(t+.001)).sub(center(t-.001)).normalize()
      across.crossVectors(eye,tangent).normalize().applyAxisAngle(tangent,sample(nodes,t,4))
      normal.crossVectors(tangent,across)
      r=Math.max(.0001,sample(nodes,t,3))
    }
    const x=Math.sin(tau*u),z=Math.cos(tau*u)
    const v=p.clone().addScaledVector(across,x*r).addScaledVector(normal,z*r*depth)
    const rim=clamp((Math.abs(x)-.937)*21)
    const light=clamp(.371+.414*z+.264*Math.sin(3.9*t+.65)-under*.298)
    const flash=clamp((.113-Math.abs(t-.425+.035*x+.024*Math.cos(x*9)))*21)
    c.copy(shade).lerp(blue,light*.82).lerp(lilac,.29*clamp(-x)*light)
    c.lerp(gleam,light*(flash*.48+clamp((.23-Math.abs(x-.42))*6)*.24))
    c.lerp(lilac,clamp(.09+.156*under+.205*t)*light)
    c.lerp(ink,rim*.79+.13*under)
    return v
  })
}

// A closed pinna with a recessed lining. The ridge, back and cavity meet
// along shared vertices, including the small second point below the tip.
export function catEar(parent:T.Object3D,s:number):T.Group {
  const joint=group(parent,'猫耳',s*.655,.769,-.08)
  const ear=group(joint,'耳廓',-s*.655,-.769,.08)
  ear.scale.x=s
  const pos:number[]=[],rgb:number[]=[],index:number[]=[]
  const soft=T.MathUtils.smoothstep
  function point(x:number,y:number,z:number,c:T.Color){
    pos.push(x,y,z)
    rgb.push(c.r,c.g,c.b)
    return pos.length/3-1
  }
  // A one-point row is a pole. Use a triangle fan instead of a collapsed ring.
  function sew(a:number[],b:number[]){
    const n=Math.max(a.length,b.length)
    for(let i=0;i<n;i++){
      const j=(i+1)%n
      if(a.length>1)index.push(a[i],a[j],b[i%b.length])
      if(b.length>1)index.push(b[i],a[j%a.length],b[j])
    }
    return b
  }
  const peach=color('#ffc7c4'),coral=color('#e899a5'),rose=color('#bd6b87'),lip=color('#653f6e')
  const cool=color('#989bdc'),plum=color('#7b6db4'),pink=color('#f6b5e3'),glint=color('#ffe2fa')
  // Height, medial/lateral extent, edges of the opening, four depths.
  const profile=[
    [.46,.491,.816,.686,.74, .062,-.234,-.066,-.149],
    [.56,.344,.926,.702,.877, .177,-.297,.071,-.127],
    [.665,.275,.956,.636,.911, .274,-.349,.188,-.205],
    [.78,.253,.971,.581,.936, .296,-.38,.209,-.22],
    [.884,.248,.995,.597,.96, .312,-.386,.211,-.226],
    [.979,.259,1.012,.647,.966, .307,-.375,.153,-.237],
    [1.071,.283,1.022,.714,.966, .292,-.356,.082,-.241],
    [1.145,.358,1.029,.772,.974, .264,-.341,.009,-.244],
    [1.203,.463,1.029,.82,.973, .211,-.326,-.051,-.242],
    [1.261,.61,1.03,.867,.968, .123,-.311,-.107,-.24],
    [1.302,.717,1.029,.909,.96, .036,-.303,-.162,-.232],
    [1.327,.776,1.032,.938,.958, -.019,-.296,-.197,-.229],
    [1.34,.804,1.01,.945,.957, -.044,-.277,-.21,-.229],
    [1.373,.881,1.007,.959,.968, -.122,-.267,-.218,-.232],
    [1.407,.948,1.004,.978,.984, -.191,-.256,-.23,-.239],
    [1.435,1,1,1,1, -.246,-.246,-.246,-.246]
  ]
  let last=[point(.672,.389,-.094,plum)]
  for(let k=0;k<4*(profile.length-2)+1;k++){
    const i=Math.floor(k/4)
    const [y,a,b,l,h,za,zb0,zl,zh0]=profile[i].map((v,j)=>
      i<10?sample(profile,k/4/(profile.length-1),j):mix(v,profile[i+1][j],k%4/4))
    const band:[number,number,number,T.Color][]=[]
    const tilt=.09*soft(y,.901,1.451)
    const zb=zb0+tilt,zh=zh0+tilt-.044*soft(y,.565,.878)*(1-soft(y,1.078,1.302))
    const tip=soft(y,1.01,1.428)
    const open=soft(h-l,.009,.045)
    const lift=.035*soft(y,1.278,1.327)*(1-soft(y,1.327,1.34))
    const root=soft(y,.548,.98)
    const base=plum.clone().lerp(lavender,root).lerp(lilac,.61*tip)
    for(const f of [0,.006,.016,.039,.068,.094,.136,.188,.255,.355,.49,.638,.77,.892,.959,.982,1]){
      const x=mix(a,l,f)
      const crest=clamp(1-Math.abs(f-.097-.08*tip)*8)*soft(y,1.084,1.266)
      const shadow=clamp((.508+.037*Math.sin(39*y)+.025*Math.sin(91*y)-x)*34)
      const tint=base.clone().lerp(cool,shadow*.72).lerp(blue,.39*clamp((1.13-y)*6))
      tint.lerp(gleam,.53*crest).lerp(glint,tip*crest*.94)
      tint.lerp(ink,.79*clamp((.021-f)*84)).lerp(lip,clamp((f-.953)*28)*open)
      const z=mix(za+tilt,zl+tilt,f)+Math.min(.119,(l-a)*.343)*(4*f*(1-f))**.72
      band.push([x,y,z,tint])
    }
    for(const f of [.021,.05,.116,.237,.289,.315,.357,.39,.441,.49,.548,.628,.733,.852,.938,.977,1]){
      const light=soft(f,.244+.226*tip,.329+.225*tip)
      const tint=rose.clone().lerp(coral,clamp(f*6.1))
      tint.lerp(peach,light*root*(1-.18*tip)).lerp(coral,clamp((f-.82)*4))
      tint.lerp(rose,.54*clamp((.812-y+.028*Math.cos(f*8))*8)).lerp(lip,.85*clamp((f-.939)*24))
      const z=mix(zl+tilt,zh,f)+(.454-.67*soft(y,.722,.941))*(h-l)*Math.sin(f*Math.PI)
      band.push([mix(l,h,f),y,z,base.clone().lerp(tint,open)])
    }
    for(const f of [.065,.195,.362,.555,.756,.932,1]){
      const tint=base.clone().lerp(gleam,.21+.25*root).lerp(cool,.74*f)
      tint.lerp(lilac,tip*.62).lerp(ink,clamp((f-.924)*16)*.49)
      const z=mix(zh,zb,f)+.17*(b-h)*Math.sin(f*Math.PI)
      band.push([mix(h,b,f),y+lift*f**3,z,tint])
    }
    const depth=.185*Math.tanh((b-a)*3.58)
    for(let j=1;j<32;j++){
      const theta=Math.PI*j/32,f=(1+Math.cos(theta))/2,x=mix(a,b,f)
      const glow=clamp(.324+1.88*(y-1.092)+1.12*(f-.755))
      const tint=cool.clone().lerp(blue,.83*root).lerp(pink,glow)
      const fold=soft(f,.542,.957)
      const fringe=.741+.335*fold+.054*Math.sin(f*33+.65)+.033*Math.sin(f*52)
      tint.lerp(plum,.74*clamp((fringe-y)*28)).lerp(cool,.76*clamp((.24-f)*6))
      tint.lerp(pink,clamp((f-.965)*35)*.42*(1-tip))
      tint.lerp(ink,.38*clamp((f-.986)*90))
      tint.lerp(ink,.73*clamp((.014-f)*95))
      band.push([x,y+lift*f**28,mix(za+tilt,zb,f)-depth*Math.sin(theta),tint])
    }
    // Reverse the section before indexing to retain editable quads on
    // both sides after baking the reflected transform into the joint.
    if(s<0)band.reverse()
    last=sew(last,band.map(v=>point(...v)))
  }
  sew(last,[point(1,1.435,-.156,lilac)])

  // A broad tuft follows the slope of the bowl. The light part is inset
  // into the front mesh, so the colour breaks stay attached in profile.
  function coat({x,y}:T.Vector2,h:number){
    const r=((x-.742)/.245)**2+((y-.878)/.294)**2
    const d=h+.008*(1-soft(x,.676,.758))*soft(y,.721,.873)+.032*(1-soft(r,.24,1.06))+.056*(1-soft(y,.655,.826))*soft(x,.676,.817)
    return new V(x+d,y+.005,.044-1.485*(x-.743)-.068*(y-.871)-.017*soft(x,.786,.891)+d)
  }
  const tuck=(p:T.Vector2,d:number,tint:T.Color)=>{
    const {x,y,z}=coat(p,d)
    return point(x,y,z,tint)
  }
  const warm=color('#e8d9e0'),milk=color('#fff9fb')
  const outline=[
    [.6,.815],[.583,.884],[.609,.926],[.584,.924],[.685,1.034],[.728,1.067],[.77,1.088],
    [.749,1.059],[.811,1.057],[.863,1.074],[.852,1.031],[.82,.991],[.857,.974],[.896,.948],
    [.861,.954],[.886,.928],[.893,.898],[.913,.881],[.898,.862],[.854,.85],[.867,.817],
    [.88,.779],[.884,.73],[.861,.741],[.836,.739],[.84,.711],[.839,.644],[.805,.677],
    [.803,.635],[.79,.597],[.772,.642],[.752,.61],[.707,.703],[.662,.699],[.616,.758]
  ].reverse().map(([x,y])=>new T.Vector2(x,y))
  const white=[
    [.842,1.055],[.824,1.025],[.802,.996],[.841,.968],[.809,.977],[.852,.941],[.874,.902],
    [.899,.881],[.882,.876],[.832,.878],[.849,.815],[.864,.758],[.845,.785],[.817,.797],
    [.827,.692],[.793,.774],[.788,.711],[.75,.78],[.71,.738],[.739,.808],[.769,.851],
    [.708,.832],[.732,.858],[.764,.886],[.705,.907],[.738,.916],[.77,.923],[.729,.944],[.713,.96],[.77,.95],[.745,.972],[.722,1.007],
    [.782,.998],[.763,1.03],[.805,1.043]
  ].map(([x,y])=>new T.Vector2(x,y))
  if(s<0){outline.reverse();white.reverse()}
  const rim=outline.map(p=>tuck(p,.002,furEdge))
  const inset=outline.map((p,i)=>{
    const n=outline.length
    const inward=(a:T.Vector2,b:T.Vector2)=>new T.Vector2(a.y-b.y,b.x-a.x).normalize()
    const v=inward(outline[(i+n-1)%n],p),w=inward(p,outline[(i+1)%n])
    return p.clone().addScaledVector(v.add(w).normalize(),s*.006)
  })
  const base=inset.map(p=>tuck(p,-.006,furShade))
  sew(base,rim)
  const front=inset.map(p=>{
    const glow=soft(p.x,.834,.89)*soft(p.y,.718,.862)
    const tint=furShade.clone().lerp(warm,.47*soft(p.x,.698,.832)).lerp(milk,glow*.82)
    return tuck(p,.003,tint)
  })
  sew(rim,front)
  const tips=white.map(p=>tuck(p,.009,furShade.clone().lerp(warm,.785*soft(p.x,.723,.84))))
  const light=white.map(p=>tuck(p,.014,milk.clone().lerp(porcelain,soft(p.x,.743,.881)).lerp(warm,.395*(1-soft(p.x,.722,.782)))))
  sew([...tips].reverse(),[...light].reverse())
  const all=[...front,...tips]
  const underside=white.map(p=>tuck(p,-.015,furShade))
  const back=[...base,...underside]
  for(const [loop,holes,face,reverse] of [[inset,[white],all,back],[white,[],light,underside]] as const){
    for(const [a,b,c] of T.ShapeUtils.triangulateShape(loop,[...holes])){
      if(s<0)index.push(face[c],face[b],face[a],reverse[a],reverse[b],reverse[c])
      else index.push(face[a],face[b],face[c],reverse[c],reverse[b],reverse[a])
    }
  }

  // The short forks around the base curl out of the back and taper to a point.
  function wisp(nodes:number[][],face:Point,kind:'rim'|'crown'|'white'|'rear'){
    const axis=new V(...face).normalize(),across=new V(),normal=new V()
    const center=(t:number)=>new V(sample(nodes,t,0),sample(nodes,t,1),sample(nodes,t,2))
    const root=center(0),end=center(1),fur=kind==='white'
    let row=[point(root.x,root.y,root.z,fur?furShade:shade)]
    for(let i=1;i<13;i++){
      const t=i/13,p=center(t),w=sample(nodes,t,3)
      const tangent=center(t+.002).sub(center(t-.002)).normalize()
      across.crossVectors(tangent,axis).normalize()
      normal.crossVectors(across,tangent)
      const ring:number[]=[]
      for(let j=0;j<10;j++){
        const x=Math.cos(tau*j/10),z=-s*Math.sin(tau*j/10)
        const v=p.clone().addScaledVector(across,w*x).addScaledVector(normal,w*z*(fur?.285:kind==='rear'?.23:.42))
        const light=clamp(.27+.65*Math.abs(z)+.13*x*across.y)
        const tint=fur?furShade.clone().lerp(porcelain,(.77+.22*light)*soft(t,0,.473)):
          shade.clone().lerp(blue,.28+.61*light).lerp(lilac,.62*t*clamp(.5-z))
        if(kind==='rear')tint.copy(plum).lerp(lilac,.4*light+.23*t)
        else if(!fur)tint.lerp(ink,.62*clamp((Math.abs(x)-.9)*11)*t)
        ring.push(point(v.x,v.y,v.z,tint))
      }
      row=sew(row,ring)
    }
    sew(row,[point(end.x,end.y,end.z,fur?porcelain:kind==='rear'?lilac:ink)])
  }
  function fleck(nodes:number[][]){
    wisp(nodes.map(([x,y,h,w])=>[...coat(new T.Vector2(x,y),h).toArray(),w]),[1.37,.094,1],'white')
  }
  fleck([[.684,.999,-.005,0],[.749,1.012,.006,.004],[.795,1.034,.015,.006],[.857,1.071,.012,0]])
  fleck([[.709,.92,-.006,0],[.766,.966,.011,.006],[.824,.973,.015,.005],[.893,.948,.008,0]])
  fleck([[.698,.891,-.004,0],[.765,.918,.009,.003],[.833,.922,.015,.005],[.914,.881,.007,0]])
  fleck([[.69,.826,-.004,0],[.731,.855,.013,.006],[.796,.868,.018,.008],[.862,.824,.006,0]])
  fleck([[.724,.757,-.003,0],[.769,.813,.009,.006],[.813,.762,.015,.006],[.839,.687,.008,0]])
  const rimAxis:Point=[.62,0,.79]
  wisp([[.792,.596,-.227,0],[.907,.663,-.337,.068],[.971,.75,-.421,.042],[1.022,.824,-.478,0]],rimAxis,'rim')
  wisp([[.789,.553,-.257,0],[.911,.609,-.367,.054],[.976,.689,-.464,.039],[1.033,.762,-.512,0]],rimAxis,'rim')
  wisp([[.812,.509,-.239,0],[.917,.568,-.359,.05],[.978,.632,-.451,.035],[1.026,.694,-.496,0]],rimAxis,'rim')
  wisp([[.762,.693,-.271,0],[.874,.777,-.41,.051],[.935,.867,-.442,.037],[.98,1.017,-.415,0]],[0,0,-1],'rear')
  wisp([[.782,.682,-.244,0],[.86,.721,-.386,.04],[.899,.802,-.431,.018],[.928,.906,-.436,0]],[0,0,-1],'rear')
  wisp([[.314,1.044,.249,0],[.371,1.134,.249,.026],[.412,1.175,.237,.017],[.451,1.206,.222,0]],rimAxis,'crown')
  wisp([[.397,1.146,.24,0],[.432,1.181,.224,.014],[.472,1.202,.2,.014],[.529,1.239,.18,0]],rimAxis,'crown')

  // Comb out a second, shorter layer. Start under the lining and lift
  // the tips above the pale inset so they separate in three-quarter view.
  fleck([[.693,.941,-.006,0],[.753,.986,.014,.021],[.798,1.036,.022,.014],[.828,1.093,.008,0]])
  fleck([[.716,.978,-.004,0],[.773,1.001,.015,.012],[.825,1.017,.018,.008],[.877,1.049,.011,0]])
  fleck([[.684,.898,-.003,0],[.755,.941,.015,.024],[.822,.952,.024,.015],[.884,.937,.016,0]])
  fleck([[.719,.898,-.007,0],[.774,.914,.019,.014],[.853,.903,.026,.012],[.906,.876,.014,0]])
  fleck([[.705,.815,-.008,0],[.777,.867,.018,.022],[.836,.861,.025,.017],[.898,.822,.011,0]])
  fleck([[.697,.804,-.005,0],[.758,.833,.017,.018],[.836,.814,.023,.016],[.881,.755,.012,0]])
  fleck([[.715,.754,-.003,0],[.774,.803,.018,.023],[.813,.767,.022,.012],[.82,.703,.016,0]])
  fleck([[.714,.708,-.006,0],[.759,.755,.013,.014],[.799,.731,.018,.013],[.804,.658,.009,0]])
  wisp([[.772,.619,-.257,0],[.883,.689,-.335,.036],[.956,.775,-.397,.021],[.987,.881,-.45,0]],rimAxis,'rim')
  wisp([[.77,.573,-.227,0],[.909,.646,-.333,.034],[.994,.692,-.421,.019],[1.049,.722,-.498,0]],rimAxis,'rim')

  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  geo.setAttribute('color',new T.Float32BufferAttribute(rgb,3))
  geo.setIndex(index)
  ear.add(new T.Mesh(geo,new T.MeshBasicMaterial({side:T.DoubleSide,vertexColors:true})))
  return joint
}

// The partings converge on an oblique axis inside the wraps. Every row
// describes one continuous turn around it, including the shaded valleys.
function whorl(parent:T.Object3D){
  const {sin,cos,abs}=Math
  const night=color('#534985'),mid=color('#999bdd'),plum=color('#826fb5')
  const pearl=color('#f8ddff'),dust=color('#caaff2')
  const stops=[-1.649,-.938,-.405,.139,.751,1.37,2.088,2.926,3.814,-1.649+tau]
  const arc=[0,.021,.066,.129,.209,.349,.502,.626,.741,.856,.926,.971]
  const steps=stops.slice(1).flatMap((v,k)=>arc.map(f=>[mix(stops[k],v,f),f,k]))
  // Bend both convergence points around the temples.
  const direction=(a:number,b:number)=>{
    const x=cos(a)*cos(b),y=sin(a)*cos(b),z=sin(b)
    const axis=.414*z-.088*y
    return new V(x*cos(axis)+z*sin(axis),y,z*cos(axis)-x*sin(axis))
  }
  const pos:number[]=[],rgb:number[]=[],indices:number[]=[]
  function add(p:T.Vector3,c:T.Color){
    pos.push(.255*p.x,.303*p.y,.279*p.z)
    rgb.push(c.r,c.g,c.b)
    return pos.length/3-1
  }
  const band=(x:number,w:number)=>clamp((w-abs(x))/.032)
  function glisten(p:T.Vector3){
    const dx=p.x-.373
    const glow=mid.clone().lerp(lavender,.41+.37*p.y)
    const spark=band(p.y-.091-.342*dx+.025*sin(35*p.x),.089-.402*abs(dx))
    return glow.lerp(pearl,.607*spark)
  }
  const south=direction(0,-Math.PI/2),north=direction(0,Math.PI/2)
  const start=add(south,glisten(south)),count=steps.length
  let row:number[]=[]
  for(let i=1;i<57;i++){
    const b=Math.PI*(i/57-.5),r=cos(b)
    const next:number[]=[]
    for(let j=0;j<count;j++){
      const [base,f,k]=steps[parent.scale.x>0?j:count-1-j]
      const turn=.229+.715*b+.326*b*b*b+.258*sin(2.42*b-.52)
      const a=base+turn+.314*sin(base+.36)*sin(2.81*b+.135)
      const p=direction(a,b)
      const blend=T.MathUtils.smoothstep(r,.139,.403)
      const ridge=sin(Math.PI*f)
      const part=clamp(1-ridge*2.67)*(.676+.273*cos(3.12*b+.931*k))*blend
      const light=clamp(.523+.52*p.y+.118*p.x+.093*p.z)
      const tint=shade.clone().lerp(mid,.22+.77*light).lerp(lavender,light*(.26+.55*ridge))
      const strand=.5+.35*cos(23*f+k)+.13*cos(47*f-.8*k)
      const glint=band(p.y-.338+.28*p.z-.038*sin(f*7.54),.074+.146*strand)
      const fleck=band(p.y-.461+.085*p.x+.049*cos(f*14),.035+.114*strand)
      tint.lerp(dust,.22*clamp(.26-p.y-.46*p.z))
      tint.lerp(gleam,.037*ridge*light+.755*glint*light*ridge).lerp(pearl,.33*fleck*light*ridge)
      tint.lerp(night,.095*(1-ridge)*r+.97*part)
      // A narrow reflected slash and two curved partings turn with the tuft.
      const dx=p.x-.37
      if(r<.55)tint.lerp(glisten(p),1-T.MathUtils.smoothstep(r,.27,.55))
      const upper=band(p.y-.268+.18*dx+1.214*dx*dx,.072)
      const lower=band(p.y+.224+.085*dx-.991*dx*dx,.076)
      const sweep=clamp(1.84-abs(dx-.019)*4.15)*clamp((abs(p.z)-.684)*6)
      tint.lerp(night,.674*sweep*(upper+.752*lower))
      tint.lerp(plum,.34*clamp(-p.y))
      next.push(add(p.multiplyScalar(1+.017*ridge*r*blend-.012*part*r),tint))
    }
    for(let j=0;j<count;j++){
      const k=(j+1)%count
      if(!row.length)indices.push(start,next[k],next[j])
      else indices.push(row[j],row[k],next[j],next[j],row[k],next[k])
    }
    row=next
  }
  const end=add(north,glisten(north))
  for(let j=0;j<count;j++)indices.push(row[j],row[(j+1)%count],end)
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  geo.setAttribute('color',new T.Float32BufferAttribute(rgb,3))
  geo.setIndex(indices)
  parent.add(new T.Mesh(geo,new T.MeshBasicMaterial({side:T.DoubleSide,vertexColors:true})))
}

// A broad, flat crescent is wrapped around the outside of the knot.
// Its width follows an arc on the ellipsoid instead of a straight line.
function ribbon(parent:T.Object3D,path:Lock[],pink:number){
  const nodes=path as number[][]
  const direction=(t:number)=>new V(sample(nodes,t,0),sample(nodes,t,1),sample(nodes,t,2)).normalize()
  const n=new V(),side=new V(),axis=new V()
  const plum=color('#7663ad'),pearl=color('#ffd7ff')
  let width=0
  surface(parent,28,(path.length-1)*7,(u,t,c)=>{
    if(u===0){
      n.copy(direction(t))
      axis.copy(direction(t+.001)).sub(direction(t-.001)).normalize()
      side.crossVectors(n,axis).normalize()
      width=Math.max(.0001,sample(nodes,t,3))
    }
    const w=Math.sin(tau*u),z=Math.cos(tau*u),a=w*width/.261
    const p=n.clone().multiplyScalar(Math.cos(a)).addScaledVector(side,Math.sin(a))
    const r=.006+width*(.108+.274*z)-.022*clamp((.032-width)*52)
    const h=clamp(.539+.493*p.y+.153*p.x+.11*z)
    const stroke=clamp(1-Math.abs(w-.29+.22*Math.sin(t*6.1))/.24)
    const sheen=clamp(1-Math.abs(t-.416+.061*w-.015*Math.cos(w*19))/.211)*clamp(z*2.4)
    const edge=clamp((.421-z)*6.7)
    c.copy(shade).lerp(blue,h*.82).lerp(plum,.32*clamp(.18-p.y))
    c.lerp(lilac,.88*sheen*pink+.113*h)
    c.lerp(lavender,h*(.25+.324*sheen))
    c.lerp(gleam,h*(.176*stroke+.312*sheen)*clamp(z*2))
    c.lerp(pink>.4?pearl:gleam,sheen*stroke*1.03*h)
    const dash=clamp((.052-Math.abs(t-.405+.053*w-.016*Math.cos(13*w)))*23)*clamp(z*1.8)
    c.lerp(gleam,.707*dash*h).lerp(lilac,.139*pink*clamp(z))
    const furrow=clamp(1-Math.abs(w+.488-.112*Math.sin(t*6.1))/.195)
    c.lerp(plum,.641*furrow*(1-.68*sheen))
    const swirl=clamp((-w+.057+.233*Math.cos(t*7.11))*6)
    const scratch=clamp((.085-Math.abs(w-.473+.231*Math.cos(5.9*t)))*11)
    c.lerp(blue,.40*swirl*h).lerp(gleam,.63*scratch*sheen*h)
    c.lerp(shade,.42*clamp((w-.42)*3)*(1-.76*sheen))
    c.lerp(ink,clamp(.941*edge+.089*(1-h)))
    return p.set((.255+r)*p.x,(.303+r)*p.y,(.279+r)*p.z)
  })
}

export function bun(parent:T.Object3D,s:number):void {
  const roll=group(parent,'发髻',s*1.046,.412,-.847)
  roll.scale.x=s
  whorl(roll)
  ribbon(roll,[[-.23,.798,.491,.004],[.267,.746,.646,.021],[.585,.464,.692,.034],
    [.665,.117,.743,.038],[.633,-.248,.721,.042],[.465,-.467,.735,.037],
    [.112,-.576,.756,.024],[-.372,-.456,.641,.002]],.78)
  ribbon(roll,[[-.27,.846,.348,.004],[.154,.958,.244,.021],[.604,.758,-.091,.045],
    [.842,.464,-.326,.07],[.917,.108,-.371,.083],[.914,-.312,-.229,.095],
    [.746,-.625,.163,.088],[.399,-.677,.594,.063],[.011,-.556,.828,.028],
    [-.48,-.361,.733,.003]],.91)
  ribbon(roll,[[-.258,.729,-.601,.003],[-.305,.517,-.779,.031],[-.323,.259,-.909,.044],
    [-.269,-.121,-.935,.058],[-.099,-.436,-.862,.069],[.236,-.65,-.738,.057],
    [.61,-.58,-.544,.036],[.847,-.284,-.298,.002]],.47)
  // The open upper loop continues under the wrap and tucks into the temple.
  curl(roll,[[-.139,.157,.076,.001],[-.04,.271,.087,.026],[.104,.347,.029,.032],
    [.231,.319,-.059,.023],[.286,.232,-.137,.017],[.292,.169,-.182,.016],
    [.267,.11,-.225,.018],[.232,.05,-.229,.019],[.221,-.013,-.211,.018],
    [.235,-.093,-.22,.018],[.247,-.168,-.208,.017],[.216,-.228,-.109,.026],
    [.147,-.25,.036,.036],[.039,-.208,.169,.031],[-.109,-.052,.143,.002]],.679,[.68,.263,.676])
  const tip:Lock[]=s>0 ? [[.341,-.345,-.295,.023],[.391,-.301,-.369,0]]
    : [[.373,-.29,-.301,.025],[.393,-.214,-.347,0]]
  curl(roll,[[-.143,-.046,.126,.001],[-.052,-.15,.115,.044],
    [.054,-.269,.004,.051],[.172,-.341,-.121,.045],[.291,-.349,-.235,.033],...tip],.76,[.67,0,.74])
  curl(roll,[[-.098,-.114,.157,.001],[-.026,-.232,.2,.068],[.067,-.445,.086,.069],
    [.153,-.594,.011,.042],[.146,-.739,.008,.026],[.101,-.824,.04,.0001]],.7,[.67,0,.74])

  // The swept bands share a seam. Keep it welded across all turns and
  // let each end taper to a single vertex, including the fine flyaways.
  for(const m of roll.children){
    if(!(m instanceof T.Mesh))continue
    const {position,color,uv}=m.geometry.attributes
    if(!uv)continue
    let stride=1
    while(uv.getY(stride)===0)stride++
    const n=stride-1,rows=uv.count/stride
    const points:number[]=[],rgb:number[]=[],ids:number[]=[]
    function pole(a:number){
      const p=new V(),c=new V()
      for(let j=0;j<n;j++){
        p.add(new V().fromBufferAttribute(position,a+j))
        c.add(new V().fromBufferAttribute(color,a+j))
      }
      points.push(...p.divideScalar(n).toArray())
      rgb.push(...c.divideScalar(n).toArray())
    }
    pole(0)
    for(let i=1;i<rows-1;i++){
      const start=points.length/3
      for(let j=0;j<n;j++){
        const a=i*stride+(s>0?n-1-j:j)
        points.push(position.getX(a),position.getY(a),position.getZ(a))
        rgb.push(color.getX(a),color.getY(a),color.getZ(a))
        const b=start+j,c=start+(j+1)%n
        if(i===1)ids.push(0,c,b)
        else ids.push(b-n,c-n,b,b,c-n,c)
        if(i===rows-2)ids.push(b,c,start+n)
      }
    }
    pole((rows-1)*stride)
    const geo=new T.BufferGeometry()
    geo.setAttribute('position',new T.Float32BufferAttribute(points,3))
    geo.setAttribute('color',new T.Float32BufferAttribute(rgb,3))
    geo.setIndex(ids)
    m.geometry.dispose()
    m.geometry=geo
  }
}

// Projected extents of the top, right, bottom and left points are deliberately
// unequal. The longer lower point follows the temple rather than jutting out.
const points=[
  [-.102,.389],[.048,.111],[.288,.035],[.095,-.097],
  [.063,-.474],[-.109,-.147],[-.365,-.054],[-.15,.076]
]
const metals=['#aa6a47','#fff5c5','#9d6553','#ffe8ae','#e5bb83','#9d6859','#ffefc9','#cd9665'].map(color)
const glints=['#ffedc2','#fffde0','#e2b888','#f7ce8b','#fff4cc','#e6b086','#fffde3','#fff4c2'].map(color)
const crystal=[
  ['#db94ed','#f5aceb','#f8caf7'],['#fff5f2','#fff9d8','#ffdfed'],
  ['#a15bbc','#bd6cd6','#c589db'],['#ac6fce','#bc80db','#edb3f0'],
  ['#8ca5de','#84ebea','#94f2eb'],['#565891','#5a65a6','#89a8db'],
  ['#a2dbf1','#bdffdb','#e4f7f0'],['#bdb8e3','#fefbdd','#ebf1fd']
]
const pearl=color('#fffbf5')
// Give each point its own seat on the temple. A uniform slope across the
// clip projects the entire star into a thin bar from above.
const frontSeat=[.116,-.058,-.313,-.121,-.086,.102,.321,.143]

// Back-facing crystals wrap along the curved rear locks. The last component
// is the offset of each bezel point from its mount, along the rear normal.
const backLarge=[
  [.084,.385,-.134],[.128,.084,-.019],[.343,-.062,-.069],[.086,-.14,-.021],
  [-.057,-.442,-.221],[-.117,-.099,.007],[-.304,.045,-.019],[-.074,.12,.011]
]
const backSmall=[
  [.008,.247,-.168],[.081,.063,-.027],[.208,-.003,-.107],[.077,-.068,-.024],
  [-.012,-.239,-.019],[-.066,-.078,.026],[-.204,-.003,.081],[-.061,.062,.005]
]

// Shared indexed geometry for each cast socket and stone.
function casting(parent:T.Object3D){
  const vertices:number[]=[],rgb:number[]=[],indices:number[]=[]
  const size=()=>vertices.length/3
  function put(p:T.Vector3,c:T.Color){
    vertices.push(p.x,p.y,p.z)
    rgb.push(c.r,c.g,c.b)
    return size()-1
  }
  function finish(){
    const g=new T.BufferGeometry()
    g.setAttribute('position',new T.Float32BufferAttribute(vertices,3))
    g.setAttribute('color',new T.Float32BufferAttribute(rgb,3))
    g.setIndex(indices)
    mesh(parent,g)
  }
  return {put,indices,size,finish}
}

// Keep all of the original outline coordinates in their portrait plane.
// The rear points sit on the outside of the knot, clear of the loop.
// Front satellites take a tilt and a depth slope in each lateral direction.
function star(parent:T.Object3D,x:number,y:number,z:number,scale:number,angle:Point|'back'=[0,0,0]){
  const mount=group(parent,'四角星',x,y,z)
  const big=scale===1,back=angle==='back'
  const corners=points.map(([a,b],i)=>{
    if(back)return new V(...(big?backLarge:backSmall)[i])
    const [tilt,pitchX,pitchY]=angle
    const dx=a-b*tilt,dy=b+a*tilt
    const seat=big?frontSeat[i]:pitchX*dx+pitchY*dy
    return new V(dx,dy,seat).multiplyScalar(scale)
  })

  // Each radial cut crosses the backing, rolled lip, inner setting and stone.
  // Neighbouring facets share all their vertices. No offset decals or caps.
  const steps=big?[0,.025,.077,.196,.308,.36,.4,.44,.517,.606,.77,.947,.978]:[0,.08,.29,.62,.92]
  const fine=[0,.031,.129,.356,.53,.737,.932,.969]
  const cuts=corners.flatMap((p,i)=>(big&&i!==0&&i!==2&&i!==5?fine:steps).map(t=>{
    const u=i%2===0?t:1-t,edge=Math.min(t,1-t)
    const flash=.65*Math.exp(-(((u-.41-.12*Math.sin(i*3.1))/.286)**2))
    const gold=metals[i].clone().lerp(glints[i],.227+flash)
    const ridge=clamp(1-edge*18)
    const ray=p.clone().lerp(corners[(i+1)%8],t)
    return {i,t,u,ray,gold,ridge}
  }))
  const night=color('#513452'),plum=color('#735077'),rose=color('#c99089')
  const sand=color('#ffd693'),ivory=color('#fff8d5'),deep=color('#9e6862')
  const {put,indices,finish}=casting(mount)
  const facets=crystal.map(f=>f.map(color))
  let row=[put(new V(0,0,-.065*scale),plum)]
  function ring(r:number,d:number,paint:(cut:typeof cuts[number])=>T.Color){
    const next=cuts.map(t=>{
      const v=t.ray.clone().multiplyScalar(r)
      v.z+=scale*d
      return put(v,paint(t))
    })
    for(let i=0;i<next.length;i++){
      const j=(i+1)%next.length
      if(row.length===1)indices.push(row[0],next[i],next[j])
      else indices.push(row[i],next[i],row[j],next[i],next[j],row[j])
    }
    row=next
  }

  // A shallow enamel recess and a turned metal border are visible edge-on.
  ring(.182,-.064,()=>plum)
  ring(.212,-.063,({gold})=>gold)
  ring(.27,-.059,({gold})=>rose.clone().lerp(gold,.49))
  ring(.298,-.053,()=>night)
  ring(.338,-.05,({i})=>facets[i][0].clone().lerp(plum,.62))
  ring(.59,-.043,({i,u})=>facets[i][0].clone().lerp(blue,.26).lerp(plum,.24+.21*u))
  ring(.736,-.04,({i,ridge})=>facets[i][2].clone().lerp(rose,.38).lerp(gleam,.29*ridge))
  ring(.755,-.039,()=>plum)
  ring(.798,-.043,({gold})=>gold)
  ring(.898,-.046,({gold,u})=>gold.clone().lerp(ivory,.53*u))
  ring(.955,-.041,({gold})=>gold.clone().lerp(rose,.5))
  ring(.986,-.033,()=>deep)
  ring(.998,-.027,()=>night)
  ring(1,-.019,()=>plum)
  ring(.984,-.015,()=>night)
  ring(.963,-.011,({gold})=>gold.clone().lerp(deep,.32))
  ring(.922,-.006,({gold})=>gold)
  ring(.884,-.002,({gold,u})=>gold.clone().lerp(sand,.17).lerp(ivory,.31*u))
  ring(.835,.005,({gold,i})=>gold.clone().lerp(ivory,i===5||i===2?.11:.56))
  ring(.816,.002,()=>deep)
  ring(.798,-.001,()=>plum)
  ring(.786,-.002,()=>night)

  const bands=big?[1,.976,.86,.716,.591,.552,.51,.49,.474,.441,.392,.298,.187,.097]:[1,.88,.61,.38,.157]
  const rise=big&&!back?.034:.052
  for(const r of bands){
    ring(.779*r,.005*r+rise*(1-r),({i,t,ridge})=>{
      const [base,tip,fold]=facets[i]
      const c=base.clone().lerp(tip,r).lerp(fold,r*(i%2?t:1-t)*.59)
      c.lerp(pearl,clamp(.81*clamp(1-r*3.4)+.96*ridge*(1-r*.54)))
      if(big){
        const streak=clamp(1-Math.abs(.55-r+.13*t)/.168)
        c.lerp(gleam,.261*streak*(i%2===0?.56:1))
        if(i===5||i===4)c.lerp(blue,.15*clamp(1-r*2.35))
        const run=clamp(1-Math.abs(t-.81+.054*r)*6)*clamp(1-Math.abs(.56-r)*1.97)
        if(i===4||i===1)c.lerp(pearl,.4*run)
        else c.lerp(gleam,.24*run*(1-ridge))
        if(i===5)c.lerp(shade,.34*r*t*(1-ridge))
        if(i===3)c.lerp(lilac,.27*clamp(1-Math.abs(.37-t)*3))
        if(i===2||i===5||i===0){
          const dx=Math.abs(.4-t),dy=Math.abs(.49-r)
          const spark=clamp(1-dx*11-dy*27)+clamp(1-dx*4.7-dy*45)+clamp(1-dx*31-dy*11)
          c.lerp(pearl,clamp(spark))
        }
      }
      if(!big&&!back)c.lerp(lavender,.395).lerp(porcelain,i<2||i===7?.54:.087)
      if(back)c.lerp(lavender,big?.108:.315).lerp(pearl,(!big&&i<2)?.38:.083)
      return c
    })
  }
  const apex=put(new V(0,0,rise*scale),pearl)
  for(let j=0;j<row.length;j++)indices.push(row[j],apex,row[(j+1)%row.length])
  finish()
}

// A flared socket seats the stone. Its arched shank disappears into a lock.
function clasp(parent:T.Object3D,path:Point[],radius:number){
  const at=(t:number)=>new V(sample(path,t,0),sample(path,t,1),sample(path,t,2))
  const {put,indices,size,finish}=casting(parent)
  const low=color('#654670'),gold=color('#bc8b87'),shine=color('#ffdb9e')
  const ref=new V(0,1,0),cols=12
  put(at(0),low)
  const profile=[[.045,1.17],[.146,1.3],[.192,1.28],[.236,1],[.291,.72],[.398,.69],
    [.511,.67],[.625,.69],[.747,.76],[.86,.78],[.942,.78],[.98,.54]]
  for(const [t,w] of profile){
    const p=at(t)
    const along=at(t+.001).sub(at(t-.001)).normalize()
    const side=new V().crossVectors(ref,along).normalize()
    const high=new V().crossVectors(along,side)
    const first=size()
    for(let i=0;i<cols;i++){
      const a=tau*i/cols,y=Math.sin(a)
      const n=side.clone().multiplyScalar(Math.cos(a)).addScaledVector(high,y)
      const c=low.clone().lerp(gold,clamp(.46+.59*y+.24*n.x))
      c.lerp(shine,.341*clamp((y-.52)*3)+.12*clamp(1-4*t))
      c.lerp(low,t>.7?.28:.52*clamp(1-Math.abs(t-.236)/.03))
      const j=put(p.clone().addScaledVector(n,w*radius),c),k=first+(i+1)%cols
      if(first===1)indices.push(0,k,j)
      else indices.push(j-cols,k-cols,j,j,k-cols,k)
    }
  }
  const end=put(at(1),low)
  for(let i=0;i<cols;i++)indices.push(end-cols+i,end-cols+(i+1)%cols,end)
  finish()
}

// Blender supplies the ear. Keep the stud and wire on the head while
// the crystal below swings on its own joint.
export function earring(parent:T.Object3D,s:number){
  const ear=group(parent,'耳坠',s*.886,-.196,-.277)
  ear.scale.x=s
  // A small metal seat around the existing attachment. The articulated
  // drop still hangs from the same wire and joint.
  const gold=color('#ffd98c'),rim=color('#754648')
  surface(ear,18,12,(u,v,c)=>{
    const a=tau*u,b=Math.PI*v,w=Math.sin(b)
    const y=w*Math.cos(a),z=-w*Math.sin(a)
    c.copy(gold).lerp(pearl,clamp(.28+.91*y+.31*z))
      .lerp(rim,clamp((w-.78)*5.25))
    return new V(.092+.011*Math.cos(b),-.139+.016*y,.04+.016*z)
  })
  line(ear,[[.078,-.138,.04],[.102,-.142,.038],[.113,-.18,.039],[.12,-.208,.048],
    [.119,-.241,.048],[.119,-.282,.046]],.009,'#9f6735')
  jewel(ear,[.119,-.234,.047],.026)
}

export function hairpin(parent:T.Object3D):void {
  const pin=group(parent,'星芒发夹',.89,.456,.532)
  // Recessed clips hold the three stones against the curved lock.
  clasp(pin,[[0,0,-.031],[-.024,-.031,-.074],[-.07,-.061,-.093],[-.097,-.051,-.154]],.019)
  clasp(pin,[[-.196,-.289,.08],[-.206,-.271,.054],[-.219,-.251,.026],[-.236,-.236,-.011]],.008)
  clasp(pin,[[.149,-.219,-.235],[.11,-.222,-.232],[.085,-.227,-.241],[.061,-.233,-.259]],.008)
  star(pin,0,0,0,1)
  star(pin,-.196,-.289,.09,.308,[-.04,-.564,.134])
  star(pin,.149,-.219,-.225,.222,[.012,-.571,-.162])
}

// Both rear stems turn into the knot, just inside the rolled edges.
export function rearStars(flow:T.Object3D) {
  const pin=group(flow,'发髻背饰',.803,.087,-1.105)
  pin.rotation.y=Math.PI
  clasp(pin,[[0,0,-.03],[-.034,.027,-.089],[-.078,.059,-.128],[-.139,.102,-.172]],.018)
  clasp(pin,[[-.024,.45,-.004],[-.038,.445,-.045],[-.06,.441,-.073],[-.102,.446,-.108]],.013)
  star(pin,0,0,0,1,'back')
  star(pin,-.024,.45,.015,.612,'back')
}
