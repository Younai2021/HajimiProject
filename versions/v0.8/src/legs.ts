import * as T from 'three'
import { V, clamp, color, group, mesh, mix, pi, sample, surface, tau } from './geometry'
import type { Point } from './geometry'

const ink=color('#241e42'), plum=color('#594d89'), navy=color('#342953')
const sky=color('#a8edff'), pink=color('#efabeb'), iris=color('#9d96eb')
const gold=color('#f2c582'), lilac=color('#bca1ee'), white=color('#fffdfb')
const light=color('#fff2e7'), skin=color('#ffe2da'), rose=color('#dc8589')
const cream=color('#fff7f2'), violet=color('#9683b6'), bronze=color('#75444d')
const smooth=(x:number,min:number,max:number)=>T.MathUtils.smoothstep(x,min,max)
const bell=(x:number)=>Math.exp(-x*x)

function painted(parent:T.Group,pos:number[],rgb:number[],ids:number[]){
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  g.setAttribute('color',new T.Float32BufferAttribute(rgb,3))
  g.setIndex(ids)
  return mesh(parent,g)
}

// Share one point at a tapered tip, so the web mesh and the Blender
// reimport both end in a fan without zero-area triangles.
function tapered(parent:T.Group,cols:number,rows:number,end:'sides'|'top',
                 point:(u:number,v:number,c:T.Color)=>T.Vector3){
  const pos:number[]=[],rgb:number[]=[],ids:number[]=[],grid:number[]=[]
  const tint=new T.Color()
  for(let j=0;j<=rows;j++)for(let i=0;i<=cols;i++){
    const k=grid.length
    if(end==='sides'&&j>0&&(i===0||i===cols))grid.push(grid[i])
    else if(end==='top'&&j===rows&&i>0)grid.push(grid[k-1])
    else{
      grid.push(pos.length/3)
      const p=point(i/cols,j/rows,tint)
      pos.push(p.x,p.y,p.z);rgb.push(...tint.toArray())
    }
    if(i&&j){
      const a=grid[k-cols-2],b=grid[k-cols-1],c=grid[k-1],d=grid[k]
      if(a!==c)ids.push(a,b,c)
      if(b!==d&&c!==d)ids.push(c,b,d)
    }
  }
  painted(parent,pos,rgb,ids)
}

const facets={
  opal:['#82bcf0','#ab8bea','#b078d9','#745ca6','#f894cb','#a284e5','#aff4fa','#8abfec'],
  lilac:['#e9c1fb','#ae7cd9','#af85e4','#745fa8','#e88bce','#a884de','#99dafa','#b693ec'],
  blue:['#bdfaff','#a8deff','#5c6dc3','#9a79cd','#e999e6','#8266b4','#69a7db','#85cee0'],
  metal:['#ffe7b6','#ebb785','#a85d4c','#edb78a','#dfa66f','#975355','#e1ad85','#ffefbf'],
  blush:['#f8cbda','#e7bea5','#ae7769','#f9cdb3','#fccdd2','#db9baa','#ffebd7','#e5a88e']
}

// A four-point stone with a recessed back, slim metal seat and eight facets.
// The back closes against the fabric even on an oblique ankle or swinging link.
function stone(parent:T.Group,w:number,h:number,kind:keyof typeof facets='opal'){
  const pos:number[]=[],rgb:number[]=[],ids:number[]=[]
  const metal=kind==='metal', edge=kind==='blue'?plum:bronze
  const d=Math.min(w,h)
  const point=(i:number,r:number,z:number):Point=>{
    const a=i*pi/4,scale=(i%2?.45:1)*r
    return [w*scale*Math.sin(a),h*scale*Math.cos(a),d*z]
  }
  function face(points:Point[],tone:T.Color,crest=tone){
    const k=pos.length/3
    for(let i=0;i<points.length;i++){
      pos.push(...points[i]);rgb.push(...(i===0?crest:tone).toArray())
      if(i>1)ids.push(k,k+i,k+i-1)
    }
  }
  const size=metal?.912:.776
  for(let i=0;i<8;i++){
    const rim=color(facets.metal[i]),hue=color(facets[kind][i])
    const ring=(a:number,z:number,b:number,t:number,c:T.Color,highlight?:T.Color)=>
      face([point(i,a,z),point(i+1,a,z),point(i+1,b,t),point(i,b,t)],c,highlight)
    face([[0,0,-d*.19],point(i+1,1.04,-.087),point(i,1.04,-.087)],hue.clone().lerp(edge,.413))
    ring(1.04,-.087,1.04,.035,edge.clone().lerp(ink,.682))
    ring(1.04,.035,.986,.063,ink)
    if(!metal){
      const seat=kind==='blue'?plum:rim.clone().lerp(gold,.292)
      ring(.986,.063,.911,.107,seat.clone().lerp(white,.331),rim)
      ring(.911,.107,.831,.141,seat,rim.clone().lerp(white,.66))
      ring(.831,.141,size,.153,edge.clone().lerp(ink,.314))
    }else ring(.986,.063,size,.153,rim)
    const base=point(i,size,.153),next=point(i+1,size,.153)
    const center:Point=[0,0,d*(metal?.438:.334)]
    const flare=hue.clone().lerp(white,i%2?.199:.625)
    face([center,base,next],hue,flare)
    // A cut rib catches a fine streak along each principal axis.
    const ray=i%2===0?base:next
    const spread=i%2===0?next:base
    const lift:Point=[0,0,center[2]+.001]
    const line:Point=[ray[0],ray[1],ray[2]+.001]
    const end:Point=[ray[0]*.29+spread[0]*.055,ray[1]*.29+spread[1]*.055,
      mix(center[2],base[2],.345)+.001]
    face(i%2?[lift,end,line]:[lift,line,end],hue.clone().lerp(white,.469),white)
  }
  painted(parent,pos,rgb,ids)
}

function pin(target:T.Group,depth=.111){
  surface(target,12,3,(u,v,c)=>{
    const a=tau*u,r=.038+.009*Math.sin(pi*v)
    c.copy(bronze).lerp(gold,.49+.31*Math.cos(a))
    return new V(r*Math.sin(a),r*Math.cos(a),-depth*v)
  })
}

function link(parent:T.Group,p:Point,turn:number,w:number,h:number,tube:number){
  const hoop=group(parent,'金属链节',...p)
  hoop.rotation.y=turn
  surface(hoop,14,6,(u,v,c)=>{
    const a=tau*u,b=-tau*v,r=tube*Math.cos(b)
    c.copy(ink).lerp(bronze,.536).lerp(gold,.882*clamp(.19+.82*Math.sin(b)+.216*Math.cos(a)))
    c.lerp(ink,.716*(1-smooth(Math.abs(Math.sin(b)),0,.43)))
    c.lerp(white,.73*bell((Math.sin(a+.56)-.66)*4)*clamp(Math.sin(b)))
    return new V((w+r)*Math.sin(a),(h+r)*Math.cos(a),tube*Math.sin(b))
  })
}

// Height, lateral offset, depth and the two radii. The kneecap and the
// calf deliberately peak on opposite sides of the shin's bend.
const profile=[
  [-4.38,.002,-.012,.392,.436],[-4.78,.012,-.005,.408,.459],
  [-5.14,.042,.015,.412,.454],[-5.48,.053,.033,.401,.427],
  [-5.83,.036,.055,.371,.394],[-6.23,.005,.084,.340,.351],
  [-6.55,-.009,.121,.292,.305],[-6.81,-.014,.151,.278,.277],
  [-7.02,-.008,.161,.265,.263],[-7.18,.013,.149,.252,.251],
  [-7.46,.052,.074,.276,.273],[-7.72,.077,.012,.292,.301],
  [-7.99,.081,-.052,.276,.292],[-8.15,.077,-.071,.248,.267],
  [-8.31,.073,-.090,.227,.243]
]
function section(y:number,rows=profile){
  const next=rows.findIndex(row=>row[0]<=y)
  if(next<1)return next<0?1:0
  const prev=rows[next-1][0]
  return (next-1+(prev-y)/(prev-rows[next][0]))/(rows.length-1)
}
function contour(t:number,a:number,offset=0){
  const s=Math.sin(a),z=Math.cos(a),y=sample(profile,t,0)
  const knee=bell((y+6.896)/.215),calf=bell((y+7.59)/.305)
  const kneeRim=bell((y+6.845)/.241)*bell((Math.abs(s)-.606)*7)
  const tendon=bell((y+7.136)/.184)
  const w=sample(profile,t,3)+offset+.01*knee*bell((s+.68)*4)
    +.009*calf*clamp(s)-.0042*kneeRim
  // The patella projects above the flexion axis. Two soft depressions
  // flank it, and the head of the calf is fuller on the medial side.
  const front=.028*knee*clamp(z)**5-.0087*kneeRim+.005*tendon*bell(s*6)
  const back=.012*calf*(1-.69*s)-.018*tendon*bell(s*2)
  return new V(sample(profile,t,1)+s*w,y,
    sample(profile,t,2)+z*(sample(profile,t,4)+offset+(z>0?front:back)))
}

const blush=color('#e78286'), shadowSkin=color('#ca6d74')
function complexion(c:T.Color,a:number,p:T.Vector3){
  const s=Math.sin(a),z=Math.cos(a),y=p.y
  const rim=smooth(Math.abs(s),.773,.981)
  const lace=.041*Math.cos(4*a+.65)+.025*Math.cos(3*a-.228)
  const shadow=.12*smooth(y,-5.506,-5.141)+.353*smooth(y+lace-.055*s,-5.329,-5.248)
  const shade=.157*rim+.153*smooth(Math.abs(s),.973,1)+.082*clamp(-s)+.065*clamp(-z)
  const knee=bell((y+6.846)/.247),hollow=bell((y+6.932)/.144)
  const indent=bell((Math.abs(s)-.512+.47*(-y-6.87))*7.84)
  const warm=.114*knee+.087*hollow+.069*bell((y+7.058)/.172)*clamp(-z)
  const calf=.185*smooth(-y,7.817,8.083)
  c.copy(skin).lerp(light,.451*clamp(.45+.62*z+.23*s))
    .lerp(rose,clamp(shade+shadow*(1-.53*rim)+calf))
    .lerp(blush,warm+.201*indent*bell((y+6.868)/.167))
    .lerp(white,.219*bell((y+6.753)/.13)*bell((s-.035)/.393)*clamp(z))
}
function limb(leg:T.Group,side:number){
  const skin=surface(leg,52,66,(u,t,c)=>{
    const a=-tau*u,p=contour(t,a)
    // Hide the end of the shin beneath the doubled knit.
    const inset=side<0?.206*smooth(-p.y,7.938,8.105):0
    p.x-=inset*(p.x-.072)
    p.z-=inset*(p.z+.066)
    complexion(c,a,p)
    return p
  })
  // Fine tapered accents share the contour and skin weights of the knee.
  for(const back of [false,true])for(const sign of [-1,1]){
    tapered(leg,9,4,'sides',(u,v,c)=>{
      const edge=Math.sin(u*pi)**.692
      const y=back?-6.825-.244*u:-6.716-.281*u-.033*sign*(1-u)
      const axis=back?.463+.087*u:.628-.233*u+.03*sign+.067*Math.sin(pi*u)
      const depth=back?.061:sign>0?.099:.115
      const a=(back?pi:0)+sign*(axis+(v-.41)*depth*edge)
      const p=contour(section(y),a,.0016)
      complexion(c,a,p)
      c.lerp(shadowSkin,(back?.306:sign>0?.452:.378)*edge*bell((v-.317)*3.05))
      return p
    })
  }
  for(const [x,y,w,h] of [[.083,-6.718,.042,.0124],[.161,-6.743,.017,.0055]]){
    tapered(leg,7,3,'sides',(u,v,c)=>{
      c.copy(white).lerp(light,.153)
      const t=section(y+(v-.5)*2*h*Math.sin(pi*u)**.62)
      return contour(t,x+(u*2-1)*w,.0022)
    })
  }
  return skin
}

// Store the higher fastening point while the unbatched loops still have
// their angular coordinates. The stones and links move as a single piece.
type Fit=(p:T.BufferAttribute|T.InterleavedBufferAttribute,delta:Float32Array)=>void
const adjustments=new WeakMap<T.Object3D,Fit>()
function thighBand(leg:T.Group){
  const shift=.381,delta:number[]=[]
  // Two narrow satin highlights flank the clasp. Sample the four
  // stripe edges explicitly so they survive both fastening heights.
  const stripe=5.5*tau/72
  const angles=Array.from({length:73},(_,i)=>i*tau/72)
  for(const a of [stripe,tau-stripe])angles.push(a-.024,a+.024)
  angles.sort((a,b)=>a-b)
  surface(leg,angles.length-1,8,(u,v,c)=>{
    const a=-angles[Math.round(u*(angles.length-1))],s=Math.sin(a),z=Math.cos(a)
    const y=-5.344-.14*v-.031*z-.013*s
    const turn=s+.03*v*z
    const shine=1-smooth(Math.abs(Math.abs(s)-Math.sin(stripe)),.023,.037)
    c.copy(ink).lerp(plum,.268+.193*bell((turn-.565)*4)+.124*bell((turn+.62)*5))
      .lerp(iris,(s<0?.303:.241)*shine*clamp(2*z)+.041*Math.sin(pi*v))
      .lerp(ink,.54*bell((s-.126)*5.5)*clamp(z))
    if(v===0||v===1)c.copy(ink)
    const offset=.009+.009*Math.sin(pi*v)
    const p=contour(section(y),a,offset)
    delta.push(...contour(section(y+shift),a,offset+.004).sub(p).toArray())
    return p
  })
  const p=contour(section(-5.448),.13,.041)
  const clasp=group(leg,'腿环星扣',p.x,p.y,p.z)
  clasp.rotation.y=.13
  // Stop the post inside the band at both fastening heights.
  pin(clasp,.030)
  stone(clasp,.14,.193,'lilac')
  const chain=group(clasp,'双星挂坠',0,-.157,.003)
  for(const [y,h] of [[-.057,.071],[-.224,.099]]){
    link(chain,[0,y+h,.003],.3,.016,.029,.007)
    stone(group(chain,'金边吊坠',0,y,0),.058,h,'blush')
  }
  const move=contour(section(-5.448+shift),.13,.044).sub(p)
  clasp.traverse(o=>{
    if(!(o instanceof T.Mesh))return
    const n=o.geometry.getAttribute('position').count
    for(let i=0;i<n;i++)delta.push(move.x,move.y,move.z)
  })
  // The garter is assembled last, so the batch ends in these vertices.
  return delta
}

// Record the garment ranges before batching. The support sock slides up
// the calf while the raised leg bends, compressing the knit at the instep.
// Each brooch and its chain move as a single rigid attachment.
function gather(leg:T.Group,side:number,skin:T.Mesh,{upper,knit,ankle,stocking,fit}:ReturnType<typeof sock>,bow:T.Group){
  const standing=side<0
  const band=standing?thighBand(leg):null
  const pieces:{start:number,end:number,parent:T.Object3D}[]=[]
  const targets:(T.Object3D|undefined)[]=[skin,upper,knit,ankle,bow,stocking]
  let start=0
  leg.traverse(o=>{
    if(!(o instanceof T.Mesh))return
    const end=start+o.geometry.getAttribute('position').count
    for(let owner:T.Object3D|null=o;owner&&owner!==leg;owner=owner.parent){
      if(!targets.includes(owner))continue
      pieces.push({start,end,parent:owner})
      break
    }
    start=end
  })
  adjustments.set(leg,(p,d)=>{
    if(band)d.set(band,d.length-band.length)
    for(const {start,end,parent} of pieces){
      if(parent===stocking){
        d.set(fit,start*3)
        continue
      }
      for(let i=start;i<end;i++){
        const x=p.getX(i),y=p.getY(i),z=p.getZ(i)
        const top=parent===upper?1:parent===knit?1-smooth(-y,8.206,9.389):0
        if(parent===skin){
          // Tuck the hidden end of the calf inside the high support cuff.
          const covered=standing?smooth(-y,7.59,7.808):0
          d[3*i]=-.104*(x-.071)*covered
          d[3*i+2]=(.023-.176*(z+.069))*covered
        }else if(standing){
          d[3*i]=-.004*top
          d[3*i+1]=.218*top
          d[3*i+2]=top*(parent===upper?.034:.036+.055*(z+.074))
        }else if(parent===bow){
          const tip=smooth(-y,9.46,9.95),a=.632+.187*tip
          const u=Math.sin(a),v=Math.cos(a)-1
          d[3*i]=v*x+u*(z+.045)-.042*tip
          d[3*i+1]=-.188-.027*tip
          d[3*i+2]=-u*x+v*(z+.045)+.05-.015*tip
        }else if(parent===ankle){
          d[3*i]=-.022-.015*(x-.352)+.173*(z-.073)
          d[3*i+1]=-.176
          d[3*i+2]=.068-.173*(x-.352)-.015*(z-.073)
        }else{
          const inner=clamp((.337-x)/.674),outer=smooth(x,.041,.283)
          const forward=smooth(z,-.248,.362)
          const loose=parent===knit?smooth(-y,8.37,9.64):0
          d[3*i]=loose*(-.02-.083*x-.014*outer)-.017*top
          d[3*i+1]=-loose*(.013+.17*forward+.089*inner-.12*outer*forward-.028*outer)-.419*top
          d[3*i+2]=loose*(.039+.142*forward+.113*inner-.051*outer)-.052*top
        }
      }
    }
  })
}

/** Apply the pose correction before binding the track in either renderer. */
export function attachGarter(skin:T.SkinnedMesh){
  const part=skin.parent
  if(!part)return
  const fit=adjustments.get(part)
  if(!fit)return
  const g=skin.geometry,p=g.getAttribute('position')
  const d=new Float32Array(p.count*3)
  fit(p,d)
  const key=new T.BufferAttribute(d,3)
  key.name='指星'
  g.morphTargetsRelative=true
  g.morphAttributes.position=[key]
  skin.updateMorphTargets()
  adjustments.delete(part)
}

// A slightly zigzagging silhouette under the two folded cuffs.
const warmer=[
  [-8.072,.072,-.073,.259,.268],[-8.227,.068,-.080,.270,.284],
  [-8.362,.065,-.092,.286,.307],[-8.568,.047,-.100,.260,.279],
  [-8.695,.022,-.105,.257,.288],[-8.789,.004,-.106,.278,.293],
  [-8.936,.044,-.105,.298,.292],[-9.058,.052,-.101,.288,.276],
  [-9.173,.006,-.087,.292,.308],[-9.256,.013,-.081,.307,.304],
  [-9.366,.035,-.066,.313,.326],[-9.452,.025,-.052,.331,.344],
  [-9.551,.012,-.027,.312,.329],[-9.708,.007,.003,.274,.313]
]

// Wrinkles are ruled strips around the shin. Each strip has a projecting
// lip, a narrow return into shadow and a broad plane catching the light.
// Adjacent pleats pinch on opposite sides of the tube.
const openings=[.19,.17,.308,.257,.173,.188,.213]
const shadows=[.39,.31,.56,.529,.722,.634,.614]
const crease=[.15,.28,.52,.19,.39,.34,.3]
const pleatDepth=[.16,-.11,-.52,-.66,-.62,-.41,-.06,.09,.52,.48,.16]
const softReturn=[0,1,.32,.14,.076,.08,.03,0,0,0,0]
const shadowWeight=[0,0,.04,.06,.87,1,.96,.044,.005,0,0]

function drape(leg:T.Group,side:number){
  const tall=side<0
  const first=tall?0:.098
  surface(leg,72,70,(u,t,c)=>{
    const a=-tau*u,s=Math.sin(a),z=Math.cos(a)
    const outer=smooth(Math.abs(s),.65,.985)
    const slant=.943*s-.709*z+.309*z**3
    const cross=.927*s-.522*z+.295*z**3
    // The lower cuff on the stocking side creates a curved first
    // fold. The hanging chain pulls the opposite cuff diagonally.
    const fall=tall?-.217*slant-.017*s*s:.063*z-.097*s*s-.029*s
    const breakAt=[8.089+first,8.23+first,8.48+first+fall,
      8.859+(tall?.136:.086)*cross+.023*z,9.059-.148*slant-.011*z,9.323+.153*cross+.008*z,
      9.469-.134*slant,9.691]
    for(let i=2;i<breakAt.length;i++)breakAt[i]=Math.max(breakAt[i],breakAt[i-1]+.056)
    const k=Math.min(6,Math.floor(t*7)),row=Math.round(t*70)-k*10
    const gap=breakAt[k+1]-breakAt[k]
    // Hand-shaped planes. A short gusset folds in from the outside
    // shin while the long folds interlock below it.
    const r=.86*s+(tall?-.25:-.162)*z
    const span=clamp([0,.14-.65*r,tall?1.93*r-.542:.829+1.62*r,
      .426-1.124*r,1.13+1.67*r,.57-1.24*r,.68+1.12*r][k])
    const peak=clamp(1-Math.abs(r-[0,-.6,.71,-.46,.42,-.514,.27][k])*.973)
    const start=clamp(openings[k]+.047*r-.06*peak+.054*side*z,.098,.41)
    const wrap=smooth(Math.abs(r),.31,.986)
    const end=start+.069+(shadows[k]-.134*(1-peak))*span*(1-start)*(1-.43*wrap)
    const f=[0,.033,.068,start-.011,start+.014,mix(start,end,.35),end-.015,end+.015,
      mix(end,1,.662),mix(end,1,.879),1][row]
    const d=breakAt[k]+gap*f
    const along=section(-d,warmer),low=smooth(d,9.33,9.62)
    const gather=smooth(d-first,8.253,8.58)*(1-low)
    const shape=pleatDepth[row]
    const pleat=gather*shape*(.023+.015*peak)*clamp(gap*5.1)
    const tuck=gather*outer*clamp(.5+.5*Math.cos(tau*f))
    const radius=.005*Math.cos(4*a+.9*d)+pleat*(1-.85*outer)+.016*tuck-.022*low
      +.027*(1-smooth(d,8.139,8.34))
    const cut=clamp(4.42*span)*clamp(gap*5.7)*smooth(d-first,8.239,8.517)
    const seam=k===2&&tall?.859:crease[k]*clamp(.19+outer+.82*bell((s-.54)*3))
    const under=clamp(gap*6)*softReturn[row]
    const plunge=bell((s-.4)*2.713)
    const narrow=k===2&&tall?.12+.88*plunge:1
    const valley=k>=2?bell((s-.861)*5.41)*.492:0
    const creaseTip=k===2&&tall?clamp(1-Math.abs(s-.164)*1.514):.52*bell((s-.72)*3.351)
    const insert=k>1&&k<6?.72*creaseTip*clamp(gap*5):0
    const plane=shadowWeight[row]*cut*(.43+.53*peak)*narrow
    const shadow=k===2&&tall?1.06:k===4?.867:k===5?.936:.92
    const shade=shadow*plane+(seam+valley)*under+insert*(row===9?1:row===8?.472:0)
    const ambient=clamp(.418-.37*z-.31*s)
    const gatherShade=bell((s-.739)*6.7)*smooth(d-first,8.219,8.414)*(1-smooth(d,8.58,8.79))
    c.copy(cream).lerp(violet,clamp(.228*ambient+.094*outer+.54*shade+.23*gatherShade+
        .173*(1-smooth(d-first,8.25,8.357))+.083*low))
      .lerp(white,.209*clamp((.3+shape)-shade))
    return new V(sample(warmer,along,1)+(sample(warmer,along,3)+radius)*s,
      -d+.009*Math.sin(3*a+2.45*(d-8.09))+low*(.051*z+.141*(z*z-.53)),
      sample(warmer,along,2)+(sample(warmer,along,4)+radius)*z)
  })
}

function cuff(leg:T.Group,bottom:boolean,side:number){
  // Knit ribs roll inward to a shaded seam on each turned edge.
  const levels=[[.263,bottom?-.156:-.085],[.064,-.046],[.025,-.024],[0,-.009],[.024,0],[.078,.008],
    [.25,.01],[.5,.004],[.83,.008],[.96,.007],[1,-.009],[.937,bottom?-.124:-.073]]
  const count=18
  surface(leg,count*6,levels.length-1,(u,v,c)=>{
    const i=Math.round(u*count*6),j=i%6
    const [t,edge]=levels[Math.round(v*(levels.length-1))]
    const rib=[0,.314,.467,.5,.533,.686][j]
    const path=-tau*(Math.floor(i/6)+rib)/count
    const a=path+.018*Math.sin(3*t+path)+(bottom?.074*(t-.5)*Math.sin(path):0)
    const s=Math.sin(a),z=Math.cos(a)
    const groove=[0,.024,.136,1,.128,.002][j]
    const bulge=Math.cos(rib*tau)
    const arch=.033*z+.15*(z*z-.55)+.019*s+.026
    const w=(bottom?.346:.313)+edge+.0034*bulge-.004*groove
    const y=bottom?-9.536-.225*t+arch:-7.89-.308*t-.063*z-.031*z*z+.024*s-(side>0?.098:0)
    const seam=groove*(bottom?.828:.724)*(1-.23*smooth(t,.65,.98))
    const edgeShade=.229*bell((t-.985)*14)+.086*bell((t-.058)*13)
    const light=bell((rib-.246)*5.6)*clamp(.54+.49*z)
    c.copy(cream).lerp(violet,clamp(.232*clamp(.74-z-.34*s)+.061*clamp(-bulge)+
      seam+.641*(1-smooth(v,.139,.277))+edgeShade))
      .lerp(white,.417*light*smooth(v,.285,.44))
    if(v===0||v===1)c.lerp(ink,.36)
    if(!bottom&&v>=.18&&v<.37)c.lerp(ink,t===0?.79:.511)
    if(bottom&&t===.96)c.lerp(plum,.083)
    return new V((bottom?.012:.078)+w*s,y+.002*bulge,
      (bottom?-.029:-.067+(side<0?.038:.004)*(1-t))+(w+(bottom?.074+.052*t:.009))*z)
  })
}

function sock(leg:T.Group,side:number){
  let stocking:T.Mesh|undefined
  const fit:number[]=[]
  if(side>0){
    stocking=surface(leg,48,9,(u,v,c)=>{
      const a=-tau*u,s=Math.sin(a),z=Math.cos(a)
      const y=-7.593-v*.589-.069*z+.041*s
      const satin=bell((s-.169)*2.8)*clamp(z+.23)
      c.copy(navy).lerp(plum,.763-.578*smooth(Math.abs(s),.748,.986)+.127*satin)
        .lerp(iris,.031*satin+.052*bell((s+.637)*9))
        .lerp(ink,.39*bell((Math.abs(s)-.947)*24))
        .lerp(ink,.153*smooth(v,.56,.91))
      if(v===0)c.copy(ink)
      const p=contour(section(y),a,.013)
      const lowered=contour(section(y-.419),a,.014)
      lowered.y=p.y-.419
      // A linear morph slides across the curved belly of the calf.
      // Allow for the intermediate bulge, especially behind the shin.
      let margin=0
      for(const t of [.2,.4,.6,.8]){
        const rim=contour(section(y-.419*t),a,.009)
        const dx=rim.x-mix(p.x,lowered.x,t)
        const dz=rim.z-mix(p.z,lowered.z,t)
        margin=Math.max(margin,s*dx+z*dz)
      }
      fit.push(...lowered.sub(p).toArray())
      p.x+=margin*s
      p.z+=margin*z
      return p
    })
  }
  const upper=group(leg,'袜口'),knit=group(leg,'垂褶')
  drape(knit,side)
  cuff(upper,false,side)
  cuff(knit,true,side)
  const brooch=group(upper,'袜套星扣',side>0?.329:.344,side>0?-8.318:-8.241,side>0?.167:.156)
  brooch.rotation.set(0,side>0?.643:.833,side>0?.047:-.027)
  pin(brooch)
  stone(brooch,side<0?.184:.14,side<0?.234:.189)
  const ankle=group(leg,'踝饰',side>0?.352:.337,-9.39,side>0?.073:.115)
  ankle.rotation.set(0,side>0?1.084:1.023,side>0?-.042:.041)
  pin(ankle)
  stone(ankle,.144,.223,'lilac')
  const parts={upper,knit,ankle,stocking,fit}
  if(side>0)return parts
  const chain=group(upper,'袜套短链',.403,-8.35,.089)
  chain.rotation.z=.211
  for(let i=0;i<5;i++)link(chain,[0,-.063*i,.005*i],i%2?1.567:.304,.027,.044,.0097)
  const drop=group(chain,'蓝晶星坠',-.009,-.383,.032)
  drop.rotation.y=.693
  drop.rotation.z=-.05
  stone(drop,.091,.137,'blue')
  return parts
}

const soleBlue=color('#8685d6'), depth=color('#4f438d'), pearl=color('#fff1d8')
// Give the platform a broad, level contact strip and a radiused edge.
function width(z:number){
  return .264+.082*smooth(z,.015,.434)-.022*bell((z-.045)*6)
}
function roll(z:number,x:number){
  const u=clamp((Math.abs(x)-.027)/(width(z)-.027))
  return (1-Math.sqrt(1-u*u*.9775))/.85
}
function deck(z:number,x:number){
  const center=-10.312+.236*(1-smooth(z,-.101,.495))
  const shoulder=-10.072-.102*smooth(z,-.168,.618)-.013*smooth(z,.504,.742)
  return mix(center,shoulder,roll(z,x))
}
function footprint(a:number):[number,number]{
  const z=.286+.69*Math.cos(a)
  const cap=Math.max((z-.631)/.345,(-.297-z)/.107,0)
  return [Math.sign(Math.sin(a))*width(z)*Math.sqrt(clamp(1-cap*cap)),z]
}

// Both contact patches rest on the same plane. Keep a nearly vertical inner
// face on the block heel and leave daylight below the rising shank.
function underside(z:number,x:number){
  const arch=smooth(z,-.16,-.111)*(1-smooth(z,-.073,.395))
  // Flat heel and forefoot lands, with a narrow roll at the perimeter.
  // Preserve the two centreline pivots used for heel strike and toe-off.
  const u=Math.abs(x)/width(z),edge=clamp((u-.275)/.725)
  const curve=(.02+.047*smooth(z,.205,.619))*edge**2.4
  return -10.6+.367*arch+curve*(1-.82*arch)
}
function gleam(c:T.Color,a:number,z:number,v:number){
  const phase=2*a+.148+.049*(v-.5)
  const streak=Math.sin(phase)
  const beam=clamp(.744*bell(streak*3.32)+.349*bell((streak+.117)*7.613)+.288*bell((z+.272)/.074))
  const blush=.81*bell(Math.sin(phase-.714)*3.87)+.263*bell(Math.sin(phase+.904)*4.5)
  const tint=clamp(.074-.104*Math.cos(a)+.128*clamp(-Math.sin(a)))
  const heel=1-smooth(z,-.206,-.111),line=bell((z+.29-.008*v)*31)
  c.copy(soleBlue).lerp(pink,blush).lerp(sky,.956*beam).lerp(depth,tint)
    .lerp(plum,.116*bell((v-.48)*5)+.119*v*v)
    .lerp(white,.272*beam**9*bell((v-.49)*4)+.221*bell((streak+.128)*16))
    .lerp(iris,.152*bell((streak-.228)*21))
    .lerp(pink,.417*heel*bell((z+.354)*22))
    .lerp(sky,.51*heel*line).lerp(white,.196*heel*line**2)
    .lerp(depth,.33*heel*smooth(z,-.228,-.159))
}
function platform(foot:T.Group){
  const n=216
  surface(foot,n,14,(u,v,c)=>{
    const a=-tau*u,[x,z]=footprint(a),i=Math.round(v*14)
    const height=deck(z,x)-underside(z,x)
    const piping=.067,lip=.043
    const y=i<7?piping*[0,.084,.167,.802,.916,.955,1][i]:
      i<9?mix(piping,height-lip,(i-6)/3):height-lip*[1,.896,.79,.29,.11,0][i-9]
    // Broad blue-green reflections and the finer rose-gold centre of the welt.
    gleam(c,a,z,v)
    if(i<=1||i===4||i===10||i>=13)c.lerp(ink,i===10?.759:.933)
    else if(i<=3)c.copy(lilac).lerp(pink,.96*clamp(.47+.53*Math.cos(a*3)))
      .lerp(pearl,.986*bell(Math.sin(2*a+.153)*4.04))
      .lerp(white,.393*bell(Math.sin(3*a+.475)*12))
    else if(i===5)c.lerp(white,.613)
    else if(i===11)c.lerp(lilac,.28)
    const bevel=i===0?.039:i<5?.018:i===13?.009:i===14?.026:0
    const inset=bevel+y/height*(.009+.104*(1-smooth(z,-.086,.42)))
    return new V(x*(1-inset),deck(z,x)-y,z)
  })
  // Seal the top and the underside, including the inner face of the arch.
  for(const top of [false,true]){
    tapered(foot,n/2,10,'sides',(u,v,c)=>{
      const [x,z]=footprint(pi*u)
      const width=top?.961:.965-.104*(1-smooth(z,-.086,.42))
      const t=(top?-1:1)*x*Math.sin(pi*(v-.5))
      if(top)c.copy(ink)
      else{
        gleam(c,(t>0?1:-1)*pi*u,z,1)
        c.lerp(depth,.12+.57*(1-smooth(Math.abs(t),.114,.267)))
        c.lerp(ink,.88*bell((v-.50)*5.67))
      }
      return new V(t*width,top?deck(z,t):underside(z,t),z)
    })
  }
}

// Toe and heel heights above the welt, front and rear depth, half-width.
const upper=[
  [-.006,-.006,.966,-.395,.317],[.064,.052,.961,-.393,.327],
  [.137,.103,.922,-.389,.327],[.19,.159,.859,-.381,.321],
  [.237,.192,.752,-.365,.316],[.301,.228,.602,-.352,.307],
  [.378,.276,.508,-.334,.303],[.452,.348,.419,-.315,.291],
  [.544,.410,.367,-.294,.279],[.645,.483,.290,-.271,.256]
]
function shell(a:number,t:number){
  const z=Math.cos(a),s=Math.sin(a)
  const along=mix(sample(upper,t,3),sample(upper,t,2),(1+z)*.5)
  const h=mix(sample(upper,t,1),sample(upper,t,0),smooth(along,-.34,.433))
  const [rim,z0]=footprint(a)
  const low=rim*(.932+.025*bell((t-.164)*6.76))
  const high=s*sample(upper,t,4)*(1+.059*z)
  const x=mix(low,high,smooth(t,.127,.643))
  const base=mix(deck(z0,.947*rim),deck(along,0),smooth(t,.08,.771))
  return new V(x,base+h,along)
}
// Lift the leather overlays along the actual upper normal, so the strap
// keeps a constant thickness as it rounds the outside of the instep.
function raised(a:number,t:number,d:number){
  const da=shell(a+.004,t).sub(shell(a-.004,t))
  const dt=shell(a,t+.003).sub(shell(a,t-.003))
  return shell(a,t).addScaledVector(da.cross(dt).normalize(),d)
}

function bow(foot:T.Group){
  const tie=group(foot,'鞋后蝴蝶结',.272,-9.397,-.37)
  tie.rotation.y=2.743
  const hem=[-1,-.948,-.78,-.56,-.312,-.06,.185,.446,.699,.909,1]
  for(const s of [-1,1]){
    // Each ribbon goes out from the centre, turns the corner and returns
    // to the knot. The opening along the upper edge is visible from above.
    surface(tie,26,hem.length-1,(u,v,c)=>{
      const t=Math.sin(pi*u)**.958,f=hem[Math.round(v*(hem.length-1))]
      const turn=(u<.5?1:-1)*Math.sqrt(clamp(1-t**5))
      const pleat=bell((f-.122+.244*t)*4.91)*(1-smooth(t,.36,.956))
      const w=(s<0?.296:.251)*t
      const crest=bell((f-.49+.2*t)*7.1)*bell((t-.639)*4.1)
      const seam=clamp(smooth(Math.abs(f),.882,.99)+.633*pleat)
      c.copy(navy).lerp(plum,.39+.337*clamp(.51+f)+.135*t)
        .lerp(ink,clamp(.62*seam+.311*smooth(t,.916,1)+.42*clamp(-f)))
        .lerp(iris,.184*crest+.081*bell((f+.34)*7)*bell((t-.517)*4.3))
      const recess=smooth(f,.53,.98)*clamp(.55-.59*turn)
      const fold=bell((f-.06+.36*t)*8.6)*bell((t-.43)*4)
      c.lerp(ink,.81*recess+.36*fold)
        .lerp(iris,.14*bell((f-.358+.41*t)*6.7)*bell((t-.46)*4.6))
      return new V(s*(.035+w*(1-.057*f**6)),.069*t+f*(.062+.108*t),
        .04+.048*t*t-.013*f+turn*(.035+.085*t)*(1-.49*pleat))
    })
    surface(tie,10,11,(u,t,c)=>{
      const v=s*(1-2*u)
      const fold=bell((v+.04+.23*t)*3.4)*bell((t-.246)*3.31)
      c.copy(navy).lerp(plum,.34+.25*Math.sin(pi*t)+.146*Math.cos(v*pi))
        .lerp(ink,.477*smooth(Math.abs(v),.71,1)+.374*fold)
        .lerp(iris,.092*bell((v-.418)*6)*bell((t-.549)*4.5))
      return new V(s*(.06+.175*t+.087*v),
        -.034-(s<0?.48:.38)*t+(.061*v+.06*(1-Math.abs(v)))*t**5,
        .034+.136*t*t-.031*Math.sin(pi*t)+.012*Math.cos(v*pi)-.034*v*s-.03*fold)
    })
  }
  surface(tie,16,9,(u,t,c)=>{
    const a=-tau*u,s=Math.sin(a),z=Math.cos(a),r=.004+(.1-.022*Math.sin(t*pi))*smooth(Math.min(t,1-t),0,.11)
    c.copy(ink).lerp(plum,.216+.588*clamp(.83*z+.318*s))
      .lerp(ink,.38*bell((t-.91)*18)+.36*bell((t-.096)*18))
      .lerp(iris,.148*bell((s-.309)*6)*bell((t-.305)*5))
    return new V(r*s,.116-.232*t,.066+z*r)
  })
  return tie
}
const tongueEdge=(a:number)=>.607-.037*a*a-.161*a**4
const strapHeight=(a:number,v:number)=>.843+.137*v-.237*Math.sin(a*.94)**2
const strapEdge=(a:number,v:number)=>.014+.022*smooth(Math.min(v,1-v),0,.225)
  -.011*smooth(Math.abs(a),.788,1.30)-.014*smooth(Math.abs(a),1.36,1.62)

// Two lines of thread follow the moulded strap. Only the short dashes
// need faces; keeping them together avoids a mesh object per stitch.
function stitching(foot:T.Group){
  const pos:number[]=[],rgb:number[]=[],ids:number[]=[]
  function row(count:number,point:(u:number,v:number)=>T.Vector3){
    for(let i=0;i<count;i++){
      const k=pos.length/3
      for(let j=0;j<4;j++){
        const p=point((i+(j%2?.818:.182))/count,j<2?0:1)
        pos.push(p.x,p.y,p.z);rgb.push(...ink.toArray())
      }
      ids.push(k,k+1,k+2,k+2,k+1,k+3)
    }
  }
  for(const v of [.19,.81])row(34,(u,t)=>{
    const a=(u-.5)*2.695,h=v+.046*(t-.5)
    return raised(a,strapHeight(a,h),strapEdge(a,h)+.0043)
  })
  row(26,(u,v)=>{
    const a=(u-.5)*1.412
    return raised(a,tongueEdge(a)-.013+v*.006,.0044)
  })
  row(12,(u,v)=>raised(pi-(v-.5)*.014,.015+u*.563,.0024))
  painted(foot,pos,rgb,ids)
}

// A turned leather keeper joins the ankle strap to the star buckle.
// Its wire frame sits on the last, so it turns with the instep in profile.
function keeper(foot:T.Group){
  surface(foot,17,7,(u,v,c)=>{
    const a=.775+.656*u
    const edge=.096*(1-Math.sqrt(1-(2*u-1)**2))
    const t=mix(.536+edge,.821,v)
    c.copy(navy).lerp(plum,.54*Math.sin(pi*v)*(.53+.47*Math.sin(pi*u)))
    if(u===0||v===0||u===1)c.lerp(ink,.68)
    return raised(a,t,.016+.007*Math.sin(pi*v))
  })
  const bend=(k:number)=>Math.sign(k)*Math.abs(k)**.496
  surface(foot,32,6,(u,v,c)=>{
    const a=tau*u,r=tau*v
    const b=1.218+(.141+.022*Math.cos(r))*bend(Math.cos(a))
    const y=.665+(.061+.01*Math.cos(r))*bend(Math.sin(a))+.047*(1.18-b)
    c.copy(ink).lerp(bronze,.383).lerp(gold,.48+.418*Math.sin(r))
      .lerp(white,.61*bell((Math.sin(a+.65)-.826)*5)*clamp(Math.sin(r)))
    return raised(b,y,.029+.01*Math.sin(r))
  })
}

function shoe(leg:T.Group){
  const foot=group(leg,'星辉厚底鞋',.007,0,-.045)
  foot.rotation.y=-.016
  platform(foot)
  surface(foot,72,32,(u,t,c)=>{
    const a=tau*u,s=Math.sin(a),z=Math.cos(a)
    const top=smooth(z,.128,.82),heel=smooth(-z,.436,.851)
    const patch=t-.294-.182*s*s
    const cap=bell(patch*6.42)*top
    const edge=smooth(Math.abs(patch),.064,.117)*top
    const light=.228+.194*bell((s-.48)*3)+.156*bell((s+.623)*4)
    c.copy(ink).lerp(plum,light+.271*cap)
      .lerp(ink,.659*bell((t-.008)*35)+.569*smooth(t,.86,.974)+.422*bell((t-.62)*12))
      .lerp(navy,.343*edge+.266*smooth(Math.abs(s),.64,.95))
    const streak=clamp(.124*bell((s-.573)*8)+.158*bell((s+.441)*7.3))
    c.lerp(iris,cap*streak)
    c.lerp(ink,.317*bell((t-.571)*23)*top)
    // Catch the back seam and two broken reflections in the heel counter.
    const bevel=bell((t-.38)*8)*heel
    c.lerp(ink,.685*bell(s*27)*heel)
      .lerp(iris,.313*bell((Math.abs(s)-.324)*13)*bevel)
      .lerp(iris,.18*bell((s+.116)*16)*bevel)
    return shell(a,t)
  })
  // Two interrupted reflections on the actual curved patent surface.
  for(const [mid,w,h,shine] of [[.057,.219,.037,.395],[-.283,.058,.021,.161],
                               [.36,.076,.018,.191],[.526,.053,.013,.081]]){
    tapered(foot,14,4,'sides',(u,v,c)=>{
      const a=mid+(2*u-1)*w
      const arc=.321+.139*(a-.021)**2-.021*a+.004*Math.sin(11*a)
      c.copy(plum).lerp(iris,.297).lerp(white,shine*clamp(1.14-.536*Math.abs(u-.46)-.438*v))
      const width=Math.sin(pi*u)**.54*(.93+.132*Math.sin(4*u))
      return raised(a,arc+(v-.5)*2*h*width,.004)
    })
  }
  // Piped tongue, turned edges and a separate buckled strap.
  const tongue=[0,.029,.074,.112,.194,.282,.372,.53,.56,.66,.736,.89,.96,1]
  surface(foot,42,tongue.length-1,(u,t,c)=>{
    const a=(u-.5)*1.398,v=tongue[Math.round(t*(tongue.length-1))]
    const rim=Math.min(u,1-u)
    const peak=clamp(.63+.312*Math.sin(2.1*a+.69*v))
    c.copy(lilac).lerp(plum,.047+.097*clamp(-Math.sin(a))+.282*smooth(v,.62,.79))
      .lerp(white,.054*peak*bell((v-.37)*4.68))
      .lerp(navy,.26*bell((v-.085)*31))
    if(rim<.083)c.copy(gold).lerp(white,.33*peak+.18*Math.cos(v*4))
    if(rim===0||v===0||v===1)c.copy(ink)
    else if(v<.1||Math.abs(rim-.095)<.01)c.lerp(navy,v<.06?.49:.238)
    return raised(a,mix(tongueEdge(a),.936-.117*a*a,v),.013-.006*Number(v===0))
  })
  surface(foot,64,14,(u,v,c)=>{
    const a=(u-.5)*3.24
    const rim=Math.min(v,1-v)
    const lit=smooth(rim,.065,.236)
    c.copy(navy).lerp(plum,lit*(.49+.208*Math.sin(a*4)))
      .lerp(iris,.185*bell((v-.55)*5)*bell((a-.234)*5))
      .lerp(iris,.112*bell((v-.49)*8)*bell((a+.66)*7))
    if(rim<.13)c.lerp(ink,rim===0?.96:.623)
    return raised(a,strapHeight(a,v),strapEdge(a,v))
  })
  keeper(foot)
  stitching(foot)
  const buckle=group(foot,'金星鞋扣')
  buckle.position.copy(raised(.828,.651,.039))
  buckle.rotation.set(-.519,.846,.201,'YXZ')
  const seat=group(buckle,'托座')
  seat.scale.set(.644,.644,.664)
  pin(seat)
  stone(buckle,.114,.113,'metal')
  const stud=group(foot,'小星钉')
  stud.position.copy(raised(1.098,.721,.052))
  stud.rotation.set(-.41,1.046,.143,'YXZ')
  stone(stud,.029,.037,'metal')
  return bow(foot)
}

/** Mirrored around the hips, with toe and heel contact at y = -10.60. */
export function legs(parent:T.Object3D){
  for(const s of [-1,1]){
    const leg=group(parent,s<0?'右腿':'左腿',s*.47,0,0)
    leg.scale.x=s
    const skin=limb(leg,s)
    const folded=sock(leg,s),ribbon=shoe(leg)
    gather(leg,s,skin,folded,ribbon)
  }
}


