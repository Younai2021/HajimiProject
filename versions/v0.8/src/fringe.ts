import * as T from 'three'
import { mergeLocks } from './hairPaint'
import { clamp, color, mix, sample, surface, V } from './geometry'

// Each station records the two contour points in head-front.jpg pixels
// with their individual depth and the arch between them, in model units.
// An independent depth on each side lets the same sheet turn around a
// cheek in profile while keeping the frontal drawing's pointed silhouette.
type Station=[number,number,number,number,number,number,number]
type Band=[number,number,number,number][]
const violet=color('#958dd7')
const midnight=color('#40366e'),lilacInk=color('#704b86'),shade=color('#7164a6')
const pinkShade=color('#9d6eb6'),coolShade=color('#7e85c8'),recess=color('#4a417f')
const milk=color('#eae1ff'),pearl=color('#fbdbfa'),ice=color('#d2e6f9')
const {PI,cos,sin,abs,min,max}=Math
const smooth=T.MathUtils.smoothstep
const tent=(v:number,r:number)=>clamp(1-abs(v)/r)
const ramp=(...keys:[number,string][])=>{
  const colors=keys.map(([,hex])=>color(hex))
  return (c:T.Color,y:number)=>{
    const i=keys.findIndex(([k])=>y<k)
    if(i<1)return c.copy(colors[i===0?0:keys.length-1])
    return c.copy(colors[i-1]).lerp(colors[i],(y-keys[i-1][0])/(keys[i][0]-keys[i-1][0]))
  }
}
const central=ramp([237,'#9998d3'],[277,'#aeaee3'],[340,'#bcbcf0'],[397,'#b9bbee'],
  [438,'#b8b1e9'],[491,'#c8b0e6'],[548,'#dcb3dc'],[596,'#e1b2d1'],[616,'#db9fc6'])
const side=ramp([204,'#b5b6ea'],[245,'#aaace4'],[298,'#bdaee8'],[349,'#c1a7e5'],
  [435,'#b5afe7'],[495,'#a7afe6'],[550,'#b5ade4'],[610,'#c6afe3'],
  [649,'#ceaee3'],[694,'#d1aee3'],[744,'#d3a8dd'])
const templeShade=ramp([313,'#918ccd'],[473,'#99a5e7'],[592,'#8f91d3'],
  [672,'#a696e2'],[737,'#897abe'])
const arc=ramp([217,'#a7a7e3'],[267,'#b4b7ec'],[348,'#b8b7ee'],[416,'#b8afe8'],
  [467,'#b1a8e3'],[530,'#bca6da'],[603,'#c997c9'])
const crown=ramp([62,'#a1a2e1'],[85,'#b2b4ea'],[138,'#b0b1e8'],[208,'#9698d6'])

// A stroke follows a lock across its width. Its upper and lower edges
// are drawn separately, including the breaks between reflected shapes.
const blues:Band=[
  [0,404,406,0],[.056,385,416,.41],[.099,371,403,.59],[.121,351,394,.65],
  [.147,374,414,.78],[.206,384,418,.76],[.276,389,427,.86],[.297,396,416,.08],
  [.326,386,414,.79],[.372,394,421,.78],[.393,407,422,.68],[.419,391,400,.08],
  [.444,392,417,.78],[.476,396,426,.79],[.508,398,430,.88],[.534,398,431,.86],
  [.566,397,427,.91],[.596,391,421,.83],[.624,402,418,.07],[.659,413,416,.08],
  [.696,387,429,.85],[.744,393,421,.91],[.794,386,417,.88],[.853,374,406,.81],
  [.903,346,417,.71],[.926,371,391,.52],[.955,382,414,.51],[1,402,404,0]
]
const temple:Band=[
  [0,345,395,.31],[.048,327,382,.47],[.124,319,389,.63],[.198,314,361,.63],
  [.289,302,355,.56],[.334,321,354,.59],[.418,301,351,.49],[.483,315,349,.55],
  [.519,324,354,.61],[.604,329,360,.69],[.682,338,373,.65],[.749,338,377,.68],
  [.772,346,373,.17],[.819,342,367,.44],[.871,331,359,.48],[.902,351,353,.11],
  [.958,329,354,.47],[1,323,336,.08]
]
const sideBand:Band=[
  [0,383,388,.06],[.084,361,403,.28],[.135,368,388,.42],[.199,350,383,.52],
  [.285,347,374,.54],[.327,369,381,.39],[.366,337,380,.57],[.463,335,368,.56],
  [.526,355,388,.59],[.652,343,379,.63],[.704,359,397,.52],[.792,346,382,.37],
  [.844,362,383,.45],[.873,368,370,.08],[.969,351,366,.41],[1,356,361,.17]
]
const browBand:Band=[
  [0,381,383,0],[.09,369,399,.44],[.168,359,387,.47],[.242,351,383,.57],
  [.301,334,391,.69],[.373,361,386,.72],[.438,367,379,.42],[.49,346,385,.62],
  [.53,381,400,.67],[.602,368,392,.68],[.638,396,413,.55],[.704,372,397,.58],
  [.81,359,394,.63],[.887,355,383,.48],[1,363,365,0]
]
const foreBand:Band=[[0,126,128,0],[.16,113,137,.7],[.32,103,124,.68],
  [.55,107,123,.8],[.8,105,123,.63],[1,95,120,.12]]
const lightBend:Band=[[0,391,393,0],[.13,375,396,.41],[.25,381,420,.49],
  [.52,394,428,.63],[.72,400,417,.66],[.93,389,404,.47],[1,381,392,.18]]
const fringeBand:Band=[[0,357,359,.17],[.12,366,401,.34],[.23,359,394,.48],
  [.412,371,405,.52],[.58,358,389,.61],[.674,366,383,.13],[.813,341,396,.56],[1,350,376,.48]]

type Family='veil'|'wing'|'fan'|'silk'|'filament'|'root'|'bridge'|'arch'|'lining'|'curl'|'point'|'temple'|'wisp'|'brow'|'sliver'|'inside'|'back'|'main'|'cross'|'forelock'
const bands:Partial<Record<Family,Band>>={temple,wing:sideBand,brow:browBand,main:blues,inside:lightBend,
  back:lightBend,sliver:fringeBand,cross:lightBend,forelock:foreBand}

// The topology follows the highlight. Extra rows clip its edge to the
// sheet itself, retaining the same painted break in a vertex-colour export.
function reflection(path:Station[],band:Band,q:number){
  let i=1
  while(i<band.length-1&&q>band[i][0])i++
  const a=band[i-1],b=band[i],k=(q-a[0])/(b[0]-a[0])
  const y0=mix(a[1],b[1],k),y1=max(y0+2,mix(a[2],b[2],k))
  function row(y:number){
    let lo=.008,hi=band===foreBand?.648:.965
    for(let i=0;i<12;i++){
      const t=(lo+hi)*.5
      const h=mix(sample(path,t,1),sample(path,t,4),q)
      if((h<y)===(band!==foreBand))lo=t
      else hi=t
    }
    return (lo+hi)*.5
  }
  const p=row(y0),r=row(y1)
  return [min(p,r),max(p,r),mix(a[3],b[3],k)]
}
function layers(v:number,rows:number,top:number,bottom:number,gain:number){
  const i=Math.round(v*rows),a=Math.round(.34*rows),b=a+5
  const aa=min(.0017,.21*(bottom-top))
  if(i<=a)return [i/a*(top-aa),0]
  if(i<b)return [mix(top+aa,bottom-aa,(i-a-1)/(b-a-2)),gain]
  return [mix(bottom+aa,1,(i-b)/(rows-b)),0]
}

// Fixed cross sections of the central locks from the forehead to the
// nasal root. Keep the layers separate across the roll over the two brows.
// Rows are 30 guide pixels apart, starting at y=390. Columns give depth
// at the parting, the shoulder of the arc and its total falloff.
const browArc=[
  [272,91,45],[273,90,47],[270,89,50],[268,85,53],
  [262.8,76,62],[255.5,58,85.5],[248,50,79],[241,49,70]
]
function sweepDepth(x:number,y:number,level:number){
  const t=(y-390)/210
  const radius=sample(browArc,t,1)
  const returnTip=level===0?0:smooth(y,559,605)
  const bend=sample(browArc,t,2)*(1-.87*returnTip)
  const spacing=1.84+3.3*(1-smooth(y,391,496))+1.68*smooth(y,545,599)
  return sample(browArc,t,0)-bend*x*x/(radius*radius+x*x)+level*spacing
}

export function fringe(parent:T.Object3D) {
  const parts:T.BufferGeometry[]=[],temp=new T.Group()
  function lock(family:Family,path:Station[],mirror=1,across=12,along=40,level=0){
    const band=bands[family],soft=family==='sliver'||family==='cross'||family==='wisp'||family==='filament'||family==='silk'
    const centralLock=family==='main'||family==='back'||family==='inside'||family==='cross'
    const sideLock=family==='temple'||family==='point'||family==='curl'||family==='wisp'||family==='filament'||family==='lining'
    const forelock=family==='forelock'
    const wing=family==='wing'||family==='fan'||family==='silk'
    const wrap=family==='veil'||wing
    const palette=forelock?crown:wing?side:family==='bridge'||wrap?templeShade:centralLock?central:sideLock?side:arc
    const shadow=family==='lining'||family==='root'||family==='arch'
    // The four pen values are the edge inset, signed distance from the
    // cel shadow, signed line width and the brush weight. Keep them intact
    // alongside the UVs through the single draw call and Blender import.
    const guide:number[]=[]
    const sections=Array.from({length:across+1},(_,i)=>.5-.5*cos(PI*i/across))
    if(band){
      for(const [q] of band){
        const j=sections.findIndex(f=>abs(f-q)<.009)
        if(j<0)sections.push(q)
        else if(j>0&&j<across)sections[j]=q
      }
      sections.sort((a,b)=>a-b)
      across=sections.length-1
    }
    const strips=sections.map(q=>{
      const [first,last,gain]=band?reflection(path,band,q):[0,1,0]
      return {q,first,last,gain}
    })
    const obj=surface(temp,2*across,along,(u,v,c,uv)=>{
      const front=u<=.5,i=Math.round(min(u,1-u)*2*across)
      const {q,first,last,gain}=strips[i]
      const [t,flash]=band?layers(v,along,first,last,gain):[v,0]
      const x0=sample(path,t,0),x1=sample(path,t,3)
      const y0=sample(path,t,1),y1=sample(path,t,4)
      const y=mix(y0,y1,q)
      // Arc around the ear in 3D. Its middle stands proud of the helix,
      // while the two edges recede into the knot and the cheek lock.
      const shell=wrap?max(0,sin(PI*q))**.53*sample(path,t,6):0
      const x=mix(x0,x1,q)-320*shell
      // The return around the helix is nearly edge-on in front. Measure
      // its arc in 3D so its outline stays fine in a side view.
      const depth=wrap?320*(sample(path,t,5)-sample(path,t,2)):0
      const width=Math.hypot(x1-x0,y1-y0,depth)
      const a=sample(path,t,6),fold=clamp(width/19)
      const fullness=fold*sin(PI*q)
      // A side lock is a folded sheet. Both the return and the arch lose
      // volume towards its point without rounding off the drawn silhouette.
      const veil=family==='point'||family==='temple'||family==='curl'
      const tail=1-.73*smooth(t,.72,1)
      // Only a thin underlayer fits in the gap between the brow and
      // the central sweep. Keep its back clear of the bridge of the nose.
      const inset=family==='inside'||family==='back'
      const thickness=inset?min(width/1060,.009):veil?min(width/1220,family==='temple'?.023:family==='point'?.013:.014)*tail
        :min(width/(forelock?674:880),soft?.007:forelock?.071:.043)
      const relief=wrap?0:fullness*a*(veil?.84+.16*tail:1)+(front?1:-1)*thickness*Math.sqrt(fullness)
      let z=mix(sample(path,t,2),sample(path,t,5),q)+relief
      if(centralLock){
        const shell=(front?1:-1)*min(.592,width*.067)*Math.sqrt(fullness)
        const depth=sweepDepth(x-640,y,level)+shell
        z=mix(z,depth/320,smooth(y,341,445))
      }
      const reach=clamp((y-209)*.011),end=clamp((t-.8)*5)
      const curve=sin(8*t+.4)+.25*sin(23*t)
      const painterly=.054*cos(t*21+5*q)+.042*sin(t*7+12*q)+.017*cos(41*t+19*q)
      palette(c,y)
      // On the outside the colour merges into the long sweep. Let the
      // separating line appear only when the split opens near the jaw.
      const inside=family==='point'&&q<.5
      const fade=inside?1-smooth(t,.575,.831):0
      const edge=min(q+fade*.34,1-q)*width
      const left=family==='temple'
        ?.099+.259*smooth(y,409,591)+.104*smooth(y,617,691)+.033*curve
        :sideLock?.22+.073*curve:.102+.043*curve
      const right=sideLock?.937-.072*sin(7*t):.905+.042*curve
      const d=min(q-left+fade*.41,right-q)
      const low=clamp(.52-d*34)
      const wash=y<350?coolShade:shade
      const body=family==='back'?.16:family==='inside'?.115:family==='curl'?.221:family==='point'?.048:0
      const under=front?0:.39
      c.lerp(wash,clamp(body+under+.033+painterly+.051*end))
      if(centralLock||family==='brow'){
        const flick=tent(y-278-23*sin(8*q)-11*cos(34*q),22)
        c.lerp(shade,.27*flick*tent(q-.751,.186))
        c.lerp(coolShade,.265*flick*tent(q-.251,.298))
      }
      c.lerp(y>518?pinkShade:shade,low*(.17+.25*reach))
      c.lerp(coolShade,.32*tent(q-.1-.037*curve,.109)*tent(y-498,173))
      if(shadow)c.lerp(recess,family==='arch'?.721:family==='root'?.614:.405)
      if(family==='temple'){
        const turn=smooth(y,481,612)
        c.lerp(coolShade,.29*turn*tent(q-.512,.324))
        c.lerp(ice,.12*tent(q-.309-.137*curve,.089)*tent(y-489,102))
        c.lerp(shade,.37*tent(q-.405-.139*curve,.038)*tent(y-565,81))
        const reflection=tent(y-667,65)
        c.lerp(pearl,.52*reflection*tent(q-.582+.032*curve,.121))
        c.lerp(shade,.42*low*turn)
        const r=abs(x-640)
        const part=tent(y-225+.46*r-.004*r*r,9)*tent(r-22,24)
        c.lerp(shade,.39*part+.16*tent(y-244+.32*r,9)*tent(r-29,32))
        const lip=tent(q-.055,.05)*tent(y-302,111)
        c.lerp(milk,.44*lip)
      }
      if(family==='bridge'||family==='veil'){
        const crest=tent(q-.305-.067*curve,.253)
        const streak=tent(q-.329-.061*curve,.041)
        const tip=smooth(y,603,733)
        c.lerp(coolShade,.17+.16*tip)
        if(wrap)c.lerp(recess,smooth(y,421,589)*.49)
        c.lerp(lilacInk,(.083+.131*tip)*tent(q-.809,.26))
        c.lerp(ice,crest*(.158+.089*cos(9*t))+.154*streak)
        c.lerp(violet,.129*tent(q-.749,.044))
        if(wrap){
          const flare=smooth(t,.17,.39)*(1-smooth(t,.74,.964))
          const u=q-.16*sin(t*5.63-.412)+.09*cos(t*7.16)
          const rib=tent(u-.322,.056)+tent(u-.649,.039)
          c.lerp(shade,.26*flare*rib)
          c.lerp(milk,.15*flare*tent(u-.499,.099))
        }
      }
      if(wing){
        const edgeShade=1-smooth(q,.036,.28)
        const flush=smooth(y,535,708)
        const glint=tent(y-653,97)*tent(q-.66-.072*curve,.206)
        c.lerp(coolShade,.21*edgeShade+.14*(1-flush)+(family==='fan'?.25:0))
        c.lerp(shade,.32*edgeShade+.13*tent(q-.282-.032*curve,.036))
        c.lerp(pearl,(family==='wing'?.43:.11)*glint)
        if(family==='silk')c.lerp(ice,.39*tent(y-483,244))
        c.lerp(ice,.13*tent(q-.393-.107*curve,.064)*tent(y-534,132))
      }
      if(forelock){
        const turn=clamp((t-.31)*4.5)
        const seam=.66-.42*turn
        const overlap=smooth(q,seam-.069,seam+.033)*smooth(t,.518,.734)
        const near=1-smooth(t-.063*q,.199,.208)
        c.lerp(shade,.74*overlap+.64*near)
        c.lerp(midnight,.773*tent(q-seam,.098)*smooth(t,.446,.552))
        if(!front)c.lerp(milk,.417*flash)
        const rim=tent(y-117+16*q,15)*clamp(1-edge/8)
        c.lerp(milk,.531*rim)
      }
      const rootLight=(1-smooth(y,285,365))*.071
      const templeLight=sideLock?smooth(y,393,577)*.069:0
      const browLight=family==='brow'?.129*tent(y-442,173):0
      if(!shadow)c.lerp(milk,rootLight+templeLight+browLight)
      if(family==='cross')c.lerp(ice,.114+.173*tent(y-398,152))
      if(front){
        const shine=sideLock||wing?pearl:family==='brow'?milk:forelock?milk:ice
        c.lerp(shine,flash)
      }
      const hairline=family==='filament'
      if(hairline){
        c.lerp(pearl,.22*tent(q-.46,.43)*tent(t-.62,.39))
        c.lerp(pinkShade,.165)
      }
      const dark=family==='cross'?.62:hairline?.49:forelock?.62:soft?.715:.87
      const line=hairline?.71:soft?1.32:family==='temple'?2.5:family==='point'?2.15:family==='curl'?2.1:2.53
      const weight=min(1,width/(hairline?5:10))*smooth(t,.015,.11)
      c.lerp(y>524?lilacInk:midnight,clamp(1-edge/line)*dark*weight)
      guide.push(edge,d*width,(front?1:-1)*line,soft?.58:shadow?.2:family==='temple'?1.68:family==='wing'?1.81:sideLock?1.32:1)
      uv.set(q*2-1,t)
      const out=wrap?(front?1:-1)*min(wing?.006:.011,width/1330)*Math.sqrt(fullness):0
      return new V(mirror*((x-640)/320-out),(568-y)/320,z)
    })
    if(wrap||centralLock){
      // Match the diagonal on each side of a thin, twisted ribbon.
      // Opposite diagonals can cross between non-coplanar corners.
      const index=obj.geometry.getIndex()!
      for(let row=0;row<along;row++)for(let j=across;j<2*across;j++){
        const k=row*(2*across+1)+j,next=k+2*across+1
        index.set([k,k+1,next+1,k,next+1,next],6*(row*2*across+j))
      }
      obj.geometry.computeVertexNormals()
    }
    if(forelock)parent.add(obj)
    else{
      obj.geometry.setAttribute('pen',new T.Float32BufferAttribute(guide,4))
      parts.push(obj.geometry)
    }
    temp.remove(obj)
  }

  // The shadow under the lifted part is visible from above and between the
  // two arches. It moves with the loose fringe, leaving a clean swept style.
  lock('root',[
    [639,217,.222,641,217,.222,0],[569,225,.31,711,225,.31,.031],
    [516,267,.512,764,267,.512,.095],[480,314,.459,800,314,.459,.129],
    [640,378,.477,640,378,.477,0]
  ],1,12,28)
  for(const s of [-1,1]){
    // The back of the temple turns past the ear. The two profiles reveal
    // different amounts of the helix and the stud below the swept layers.
    if(s<0)lock('bridge',[
      [424,312,.143,428,313,.145,.004],[363,374,.018,391,396,.347,.025],
      [331,456,-.084,365,439,.325,.03],[328,546,-.076,373,516,.171,.016],
      [329,610,-.046,366,610,.137,.013],[331,658,-.038,358,656,.129,.011],
      [340,682,-.012,365,671,.125,.008],[357,706,.061,369,694,.137,.006],
      [382,722,.147,382,722,.147,0]
    ],s,11,43)
    // A shorter outer sweep wraps the red-eye ear. Both star drops
    // remain free beneath the tips. The other side shows more of the helix.
    if(s>0){
      lock('veil',[
        [424,312,.143,424,312,.143,0],
        [369,382,-.219,386,382,.355,.041],
        [350,457,-.394,365,439,.279,.09],
        [347,516,-.479,364,505,.184,.106],
        [344,563,-.52,361,552,.16,.105],
        [341,605,-.529,363,598,.108,.108],
        [339,643,-.519,367,635,.093,.104],
        [337,668,-.457,369,655,.094,.082],
        [333,680,-.408,368,672,.043,.077],
        [331,689,-.345,367,687,.011,.064],
        [335,698,-.236,369,698,-.014,.032],
        [363,700,-.111,375,700,-.034,.013],
        [381,701,-.03,381,701,-.03,0]
      ],s,32,58)
      // A separate ribbon carries the temple around the ear. The rear
      // edge curls forward below the stud, leaving the two tips staggered.
      lock('silk',[
        [392,315,.008,392,315,.008,0],
        [332,381,-.195,338,384,-.153,.004],
        [302,456,-.376,304,455,-.329,.006],
        [297,523,-.481,296,526,-.429,.004],
        [298,580,-.566,298,574,-.517,.004],
        [303,625,-.594,305,620,-.565,.003],
        [312,663,-.587,313,659,-.568,.002],
        [322,679,-.546,324,679,-.533,.002],
        [335,689,-.483,335,689,-.483,0]
      ],s,7,46)
      lock('fan',[
        [367,371,-.143,367,371,-.143,0],
        [322,428,-.288,337,422,-.089,.016],
        [307,494,-.417,313,478,-.197,.022],
        [305,559,-.478,311,535,-.344,.013],
        [306,603,-.512,309,595,-.366,.011],
        [309,642,-.498,305,637,-.371,.012],
        [312,667,-.466,305,656,-.37,.01],
        [314,685,-.43,311,677,-.35,.008],
        [321,700,-.392,324,698,-.341,.005],
        [347,715,-.284,347,715,-.284,0]
      ],s,11,46)
      lock('fan',[
        [443,261,.192,443,261,.192,0],
        [376,316,.061,390,314,.238,.015],
        [337,373,-.118,354,364,.126,.028],
        [305,462,-.254,326,437,.053,.027],
        [301,526,-.322,315,526,-.081,.029],
        [300,585,-.343,310,581,-.103,.023],
        [305,641,-.328,310,634,-.106,.015],
        [314,676,-.305,318,670,-.112,.017],
        [328,704,-.2,331,701,-.069,.012],
        [344,724,-.091,348,720,-.022,.006],
        [367,740,.028,367,740,.028,0]
      ],s,17,51)
      lock('wing',[
        [476,246,.265,476,246,.265,0],
        [406,290,.182,431,297,.385,.012],
        [359,344,.079,388,348,.404,.049],
        [317,413,-.072,356,424,.348,.056],
        [299,478,-.138,347,479,.281,.049],
        [296,540,-.163,339,533,.21,.046],
        [295,601,-.169,337,589,.181,.045],
        [302,650,-.153,341,641,.183,.039],
        [319,690,-.091,353,682,.193,.034],
        [343,719,.025,363,712,.224,.025],
        [371,739,.172,376,736,.265,.012],
        [415,751,.386,415,751,.386,0]
      ],s,24,57)
    }else{
      lock('wing',[
        [467,251,.285,467,251,.285,0],
        [411,287,.198,436,297,.384,.012],
        [356,347,.082,388,351,.366,.051],
        [327,415,-.016,361,417,.304,.046],
        [318,479,-.051,353,489,.252,.043],
        [314,540,-.071,344,535,.211,.043],
        [314,603,-.073,339,590,.169,.042],
        [321,649,-.054,344,645,.177,.038],
        [341,692,.021,358,682,.196,.027],
        [369,724,.135,376,706,.225,.012],
        [401,741,.288,401,741,.288,0]
      ],s,21,51)
    }
    lock('arch',[
      [624,248,.601,624,248,.601,0],[603,236,.557,606,251,.581,.005],
      [580,239,.535,585,253,.595,.004],[552,257,.552,553,266,.595,.002],
      [528,278,.596,531,282,.606,.001],[506,307,.645,506,307,.645,0]
    ],s,7,22)
    // The inner violet fold bridges the shadow under the brow and the
    // sweep in profile. Keep its hidden margin outside the forehead.
    lock('lining',[
      [406,358,.244,411,358,.251,.001],[365,417,.208,436,421,.59,.039],
      [345,494,.152,422,500,.484,.033],[337,563,.107,412,567,.317,.017],
      [343,632,.113,419,641,.221,.017],[369,692,.165,428,684,.221,.019],
      [408,717,.238,427,706,.257,.01],[438,734,.295,438,734,.295,0]
    ],s,12,42)
    // Stagger the two returns below the ear instead of cutting them at
    // the same level. They run behind the pink face of the main lock.
    if(s>0)lock('curl',[
      [369,426,.218,372,426,.234,0],[344,504,.211,385,502,.256,.009],
      [340,570,.194,379,578,.237,.011],[344,626,.181,359,607,.221,.011],
      [351,664,.183,361,662,.218,.008],[364,704,.188,369,700,.216,.004],
      [383,729,.205,383,729,.205,0]
    ],s,10,39)
    lock('curl',[
      [364,554,.167,369,555,.196,.001],[357,614,.181,396,614,.23,.012],
      [365,659,.205,412,655,.28,.011],[384,696,.244,422,690,.31,.009],
      [407,729,.287,425,730,.34,.007],[427,745,.32,430,741,.344,.002],
      [447,760,.364,447,760,.364,0]
    ],s,10,36)

    // The outer bow is widest above the cheekbone. Its inner blade turns
    // under the short, eye-framing lock and ends alongside the mouth.
    lock('temple',[
      [640,224,.475,640,248,.606,.002],[571,205,.394,594,234,.522,.022],
      [495,231,.405,535,273,.611,.031],[424,298,.406,485,351,.714,.039],
      [372,394,.399,439,443,.619,.035],[352,477,.324,430,505,.511,.025],
      [348,536,.279,425,555,.395,.024],[352,597,.236,428,598,.301,.021],
      [362,637,.235,439,638,.296,.021],[379,680,.264,452,663,.312,.018],
      [400,713,.298,462,687,.35,.018],[432,737,.354,473,714,.394,.015],
      [464,748,.411,487,737,.444,.008],[495,751,.467,502,746,.48,.003],
      [518,748,.525,518,748,.525,0]
    ],s,26,80)
    // Keep one unbroken inner curve alongside the outer lashes. The two
    // ends travel at different speeds as this thin blade crosses the cheek.
    lock('point',[
      [507,298,.682,508,298,.688,0],[452,374,.676,473,374,.735,.009],
      [418,434,.598,453,440,.694,.015],[396,508,.487,441,506,.573,.014],
      [390,557,.407,439,554,.455,.009],[392,598,.337,443,595,.355,.011],
      [401,629,.327,450,630,.352,.013],[417,655,.354,461,663,.382,.011],
      [442,678,.388,478,687,.428,.009],[475,701,.443,493,698,.474,.003],
      [505,704,.51,505,704,.51,0]
    ],s,16,61)
    // Two fine tapered ends cast narrow, broken shadows at the cheek.
    // Small left/right differences avoid mirroring the illuminated forks.
    const flick=s>0?3.1:-1.2
    lock('filament',[
      [398,534,.478,398,534,.478,0],[393,570,.411,397,571,.416,.003],
      [398,617,.363,402,615,.372,.003],[416,651,.383,422,648,.395,.003],
      [442,682,.422,447,679,.435,.003],[467,701,.464,471,698,.47,.002],
      [492+flick,709,.517,492+flick,709,.517,0]
    ],s,5,36)
    lock('filament',[
      [358,550,.317,358,550,.317,0],[359,597,.284,364,595,.292,.002],
      [369,646,.284,375,646,.292,.003],[391,689,.314,396,686,.321,.002],
      [414,718,.35,418,716,.361,.002],[441,739,.397,443,736,.401,.001],
      [467-flick,759,.408,467-flick,759,.408,0]
    ],s,5,37)
    // A fine strand lifts off the outside contour. Its tip has its own
    // depth so the negative space stays visible on the three-quarter turn.
    lock('wisp',[
      [487,241,.366,488,241,.367,0],[412,294,.368,438,287,.433,.018],
      [369,356,.359,391,351,.438,.017],[336,424,.311,357,422,.393,.012],
      [313,495,.267,330,488,.33,.009],
      [302,569,.237,312,569,.262,.007],[307,628,.221,314,624,.244,.004],
      [321,653,.198,324,650,.213,.003],[343,669,.18,343,669,.18,0]
    ],s,7,36)

    // The high brow wedge, its narrow curling neighbour, and the fine
    // inside point have different lengths and plane changes at the ends.
    lock('brow',[
      [623,249,.544,640,248,.601,.001],[545,269,.561,587,294,.696,.02],
      [482,337,.634,552,373,.81,.022],[451,421,.654,537,438,.823,.023],
      [434,486,.532,508,497,.712,.019],[431,540,.441,478,541,.576,.016],
      [433,572,.365,455,571,.416,.007],[438,591,.338,438,591,.338,0]
    ],s,17,45)
    lock('sliver',[
      [608,263,.594,610,263,.596,0],[546,316,.71,571,329,.778,.008],
      [500,396,.791,535,407,.862,.013],[483,482,.756,508,471,.834,.011],
      [485,526,.624,501,524,.658,.006],[492,551,.587,498,549,.601,.003],
      [503,568,.541,503,568,.541,0]
    ],s,8,38)
    lock('inside',[
      [625,254,.565,639,252,.619,.002],[567,317,.685,605,311,.711,.011],
      [540,405,.792,596,415,.81,.004],[551,485,.773,584,478,.822,.004],
      [563,522,.729,580,513,.782,.012],[580,553,.66,588,548,.707,.009],
      [590,572,.621,596,569,.674,.004],[598,590,.627,598,590,.627,0]
    ],s,12,42)
  }
  // Three overlapping centre points sit beneath two crossing filaments.
  lock('back',[
    [627,250,.597,649,249,.605,.001],[598,302,.734,698,292,.676,.029],
    [592,385,.872,727,392,.832,.015],[621,478,.857,724,464,.801,.018],
    [645,540,.814,696,515,.779,.019],[636,565,.801,673,560,.732,.024],
    [622,587,.776,642,588,.771,.003],[604,605,.762,604,605,.762,0]
  ],1,15,45,2)
  lock('inside',[
    [616,405,.842,632,412,.845,.004],[598,510,.815,630,518,.832,.007],
    [605,552,.753,616,550,.792,.007],[616,584,.804,628,581,.804,.002],
    [645,603,.781,645,603,.781,0]
  ],1,7,22,1)
  lock('main',[
    [636,249,.602,644,249,.602,.001],[582,290,.731,687,284,.719,.027],
    [550,361,.851,715,357,.83,.041],[543,427,.868,725,430,.884,.053],
    [567,506,.786,701,495,.803,.046],[599,551,.727,676,550,.742,.046],
    [628,581,.78,672,578,.79,.024],[659,597,.789,676.5,595,.797,.004],
    [686,605,.775,686,605,.775,0]
  ],1,25,56,3)
  lock('cross',[
    [650,271,.757,651,271,.757,0],[659,319,.889,666,318,.896,.002],
    [661,387,.973,673,390,.974,.001],[646,456,.967,658,457,.965,.003],
    [625,501,.852,631,501,.854,.003],[614,526,.809,614,526,.809,0]
  ],1,7,38,4)
  lock('cross',[
    [624,266,.741,625,266,.742,.001],[601,319,.893,611,319,.892,.003],
    [596,382,.98,609,383,.982,.004],[615,443,.985,626,443,.985,.003],
    [641,486,.894,650,486,.895,.003],[662,511,.853,668,511,.853,.002],
    [676,521,.81,676,521,.81,0]
  ],1,7,40,5)
  // Curl forward at the stem, then roll back into the point. The depth
  // follows its own arc so the lock still has a hook in a full profile.
  lock('forelock',[
    [640,231,.45,640,231,.45,0],
    [606,196,.45,630,183,.452,.004],
    [589,157,.461,625,154,.474,.004],
    [589,124,.442,625,132,.46,.005],
    [606,95,.374,644,101,.395,.006],
    [641,73,.276,664,84,.286,.005],
    [691,62,.174,696,81,.18,.004],
    [729,78,.125,727,94,.131,.002],
    [748,115,.142,748,115,.142,0]
  ],1,16,55)

  mergeLocks(parent,parts)
}

// Each row is a measured point on the exposed hairline, from the widow's
// peak to the temple. The initial coordinate is its column along the sweep.
// Adjacent teeth deliberately double back in screen space.
const hairline=[
  [0,0,.591,.747],[6,.094,.643,.711],[8,.081,.607,.734],
  [14,.216,.648,.691],[16,.173,.615,.721],[21,.309,.631,.681],
  [23,.269,.6,.712],[32,.465,.556,.668],[34,.413,.548,.696],
  [40,.531,.489,.671],[42,.504,.493,.684],[53,.618,.322,.644],
  [55,.587,.341,.669],[64,.676,.166,.558],[66,.646,.187,.593],
  [70,.687,.078,.529],[72,.665,.106,.556],[75,.69,.017,.505],
  [78,.708,-.075,.418],[80,.705,-.157,.361]
]
const rim=color('#765991'),mist=color('#adadf3'),bright=color('#e4efff')
const stroke=color('#7968b5'),blush=color('#d8afe8'),indigo=color('#564881')
const raised=(n:number)=>clamp(1-Math.abs(n))

// The exposed forehead is a real fan of swept hair with the short roots
// tucked into the face and the far ends beneath the crown. A single surface
// carries the ridges, their shadows and the broken blue reflection.
export function brushedFringe(parent:T.Group){
  const {sin,cos,abs,max,PI,pow}=Math
  function spine(q:number){
    const column=q*80,i=Math.max(1,hairline.findIndex(p=>p[0]>=column))
    const a=hairline[i-1],b=hairline[i],u=(column-a[0])/(b[0]-a[0])
    const angle=q*PI*.5,f=sin(angle),up=cos(angle),side=1-up
    const dx=mix(a[1],b[1],u),dy=mix(a[2],b[2],u),dz=mix(a[3],b[3],u)
    const tucked=T.MathUtils.smoothstep(q,.805,1)
    return [
      [dx,dy,dz],[.907*f-.054*tucked,.817-.941*pow(side,1.15)-.136*tucked,.826*up+.207*side-.148*tucked],
      [.993*f-.049*tucked,1.034-.961*side-.204*tucked,.734*up+.078*side-.144*tucked],
      [1.005*f,1.142-.926*side,.431*up-.139*side],
      [.943*f,1.163-.834*side,.014*up-.436*side],
      [.844*f,1.072-.751*side,-.359*up-.624*side]
    ]
  }
  const columns=Array.from({length:81},(_,i)=>spine(i/80))
  const norm=new V()
  function point(q:number,t:number,s:number,extra=0){
    const v=Math.round(q*80),path=Math.abs(v-q*80)<1e-5?columns[v]:spine(q)
    const p=new V(sample(path,t,0),sample(path,t,1),sample(path,t,2))
    norm.set(p.x,p.y-.18,p.z+.086).normalize()
    const edge=.008+.145*pow(max(0,sin(PI*clamp(t/.618))),.694)
    const crest=raised(q/edge)
    const part=raised((q-edge)/.017)*sin(PI*clamp(t/.64))
    const arcs=sin((q-.178*sin(3.3*t))*PI*8+.42*sin(5*q))
    const relief=.041*crest*sin(PI*clamp(t/.69))-.01*part+.013*arcs*clamp(8*t)
    p.addScaledVector(norm,relief+extra)
    p.x*=s
    return p
  }
  for(const s of [-1,1]){
    surface(parent,80,52,(q,t,c)=>{
      const p=point(q,t,s)
      const edge=.008+.145*pow(max(0,sin(PI*clamp(t/.618))),.694)
      const part=raised((q-edge)/.024)*sin(PI*clamp(t/.64))
      const arc=q-.178*sin(3.3*t)
      const shade=.12+.082*sin(arc*PI*8+.42*sin(5*q))+.34*part+.24*q*q
      c.copy(mist).lerp(blush,.68*clamp(1-2.61*t)).lerp(violet,.22*t)
      c.lerp(stroke,clamp(shade))
      const tooth=abs((q*14+.17)%1-.5)
      const glint=.273+.077*q-.063*raised((q-.29)/.134)+.058*tooth
      const width=(.036+.064*tooth)*(.71+.28*cos(18*q))
      const flash=clamp((width-abs(t-glint))*38)*clamp(1.02-.74*q)
      c.lerp(bright,.68*flash+.096*raised((arc+.049)/.048))
      c.lerp(indigo,.21*clamp((.051-t)*19)+.27*clamp(q*2-1))
      if(t===0)c.lerp(rim,.79)
      return p
    })
    // A dark return along the edge gives the fine teeth thickness in profile.
    surface(parent,80,2,(q,v,c)=>{
      c.copy(rim).lerp(indigo,v*.71)
      return point(q,0,s,-.049*v)
    })
    // Slightly lifted, tapered strands frame the centre ridge and sweep
    // above the ear to the knot. Their silhouettes are visible from above.
    function accent(q0:number,t0:number,q1:number,t1:number,bow:number,width:number,light=false){
      surface(parent,2,24,(u,v,c)=>{
        const f=sin(PI*v),w=(u*2-1)*width*f
        const q=clamp(mix(q0,q1,v)+bow*f+w)
        const t=mix(t0,t1,v)
        c.copy(light?bright:indigo).lerp(mist,(light?.48:.17)+.31*abs(2*u-1)+.19*v)
        return point(q,t,s,.004+.003*f)
      })
    }
    accent(.031,.016,.028,.614,.124,.008)
    accent(.047,.027,.016,.525,.061,.006)
    accent(.095,.04,.445,.331,.073,.013)
    accent(.232,.053,.521,.374,.069,.009,true)
    accent(.421,.018,.771,.518,.113,.014)
    accent(.676,.011,.926,.614,.065,.017)
    accent(.848,.017,.994,.462,.032,.018)
  }
}
