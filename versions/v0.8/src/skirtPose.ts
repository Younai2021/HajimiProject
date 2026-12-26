import * as T from 'three'
import {group,V} from './geometry'
import {illustrationBelt} from './illustration'

type Piece='lace'|'panels'|'sash'|'train'|'lining'|'tab'|'belt'
type Region={end:number,piece:Piece,stone?:T.Vector3,suspension?:number}
const {abs,sin}=Math
const smooth=T.MathUtils.smoothstep
const labels:Record<Piece,string>={
  lace:'双层褶边',panels:'前后裙片',sash:'交叉腰带',train:'镶边长飘带',
  lining:'双色衬缎',tab:'垂链裙片',belt:'腰链与吊坠'
}

export function panel(parent:T.Object3D,piece:Piece){
  const p=group(parent,labels[piece])
  p.userData.piece=piece
  return p
}

// Preserve the cut of each panel while the meshes are batched together.
// A crystal and its raised bezel translate as one rigid element.
export function sections(root:T.Object3D){
  const ranges:Region[]=[]
  let n=0
  root.updateWorldMatrix(true,true)
  const local=root.matrixWorld.clone().invert()
  function visit(node:T.Object3D,piece:Piece,stone?:T.Vector3,suspension?:number){
    if(node.userData.piece)piece=node.userData.piece
    if(node.userData.suspension)suspension=node.userData.suspension
    if(!stone&&(suspension||node.name==='星形晶饰'||node.name==='金星'||node.name==='星芒'))
      stone=new V().setFromMatrixPosition(node.matrixWorld).applyMatrix4(local)
    if(node instanceof T.Mesh){
      n+=node.geometry.attributes.position.count
      const last=ranges.at(-1)
      if(last&&last.piece===piece&&last.stone===stone)last.end=n
      else ranges.push({end:n,piece,stone,suspension})
    }
    for(const child of node.children)visit(child,piece,stone,suspension)
  }
  visit(root,'belt')
  return ranges
}

export function skirtShape(p:T.BufferAttribute|T.InterleavedBufferAttribute,ranges:Region[]){
  const key=new T.BufferAttribute(new Float32Array(p.count*3),3)
  key.name='指星'
  const frame=illustrationBelt()
  const basis=new T.Matrix3().setFromMatrix4(frame),inv=basis.clone().invert()
  const shift=new V(),v=new V(),up=new V(0,1,0)
  let j=0
  for(let i=0;i<p.count;i++){
    if(i===ranges[j].end)++j
    const {piece,stone}=ranges[j]
    const {x,y,z}=stone??v.fromBufferAttribute(p,i)
    const side=Math.sign(x),d=-y
    const swing=smooth(d,3.21,5.13),front=smooth(z,-.22,.78)
    const raised=smooth(x,.197,1.322)
    const pleat=smooth(d,3.65,5.09)
    // The belt follows the spine. Bias the apron to the supporting side and
    // tuck the excess length of the lace over the lifted thigh.
    const bias=smooth(d,3.074,3.96)*front
    shift.set(.082*bias,-.047*bias,.041*bias)
    if(piece==='panels'||piece==='lace'||piece==='belt'){
      const fold=pleat*front
      shift.x+=.127*fold+.019*raised
      shift.y+=-.098*fold+(.504+.019*sin(6.4*x))*raised*pleat*(.421+.579*front)
      shift.z+=.07*fold+.167*raised*pleat*front
      if(piece==='lace'){
        const inset=pleat*smooth(z,.32,.789)*(1-smooth(abs(x),.598,.893))
        shift.z-=.124*inset
        shift.y+=.054*pleat*front+.036*pleat*sin(x*3.14)-.018*inset
        shift.x+=.037*pleat*sin(z*3)
      }
    }else if(piece==='train'){
      const open=smooth(d,3.58,7.023)
      const crest=smooth(d,3.24,5.72)
      shift.x+=side*open*(side>0?.437:.358)
      shift.y+=open*(side>0?-.119:.372)+crest*(1-open)*.213
      shift.z+=.177*crest-.147*side*open
      // Leave room for the flounce to lift under the outer ribbon.
      if(side>0){
        const fan=smooth(d,3.7,4.53)*(1-smooth(d,4.88,5.72))
        shift.x+=.135*fan
        shift.z+=.153*fan
      }
    }else if(piece==='lining'){
      const t=smooth(d,3.476,5.96)
      const spread=smooth(abs(x),1.11,2.267)
      shift.x+=t*(side>0?-.174+.526*spread:-.157-.337*spread)
      shift.y+=t*(side>0?.174+.105*spread:.231+.127*spread)
      shift.z+=side*t*(.174-.184*spread)
      if(side>0)shift.z-=.167*smooth(d,4.06,4.85)*(1-smooth(d,4.98,5.98))*(1-spread)
    }else if(piece==='tab'){
      const t=smooth(d,3.44,5.397)
      shift.x-=.194*t
      shift.y+=.351*t+.076*t*smooth(-x,1.46,2.1)
      shift.z+=.112*t
    }else{
      shift.x+=side*swing*.048
      shift.y+=swing*(.228+.142*raised)
      shift.z-=swing*.093
    }
    if(stone&&d>4.18){
      v.fromBufferAttribute(p,i).sub(stone).applyMatrix3(basis)
      shift.sub(v)
      v.applyAxisAngle(up,.421)
      shift.add(v)
    }
    shift.applyMatrix3(inv)
    key.setXYZ(i,shift.x,shift.y,shift.z)
  }
  return key
}
