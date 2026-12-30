import * as T from 'three'
import {footPaint} from './footPaint'
import {colors,decode} from './buffers'
import reference from './generated/refShoes.json'
import {ConvexHull} from 'three/examples/jsm/math/ConvexHull.js'
import type {GarmentContext,Garment} from './pcGarment'
import type {Outfit} from './outfit'

const {smoothstep}=T.MathUtils
type Fit=(x:number,y:number,z:number,id:number)=>number[]
type Anchor={a:number,b:number,c:number,w:T.Vector3,at:T.Vector3}

// Intersect a horizontal ray with one leg of the fitted PC. Store the
// triangle, not just the nearest bone: the thigh moves under corrective keys.
function stockings(ctx:GarmentContext,sign:number){
  const {base,faces}=ctx,triangles:number[]=[]
  for(let j=0;j<faces.length;j+=3){
    const i=faces[j]*3
    if(base[i]*sign>0&&base[i+1]<-4.9&&base[i+1]>-8.9)triangles.push(j)
  }
  const ray=new T.Ray(),p=new T.Vector3(),q=p.clone(),r=p.clone(),hit=p.clone()
  return (y:number,x:number,z:number):Anchor=>{
    const thigh=y>-7
    ray.origin.set(sign*(thigh?.546:.574),y,thigh?.18:-.186)
    ray.direction.set(sign*x,0,z).normalize()
    for(const j of triangles){
      const a=3*faces[j],b=3*faces[j+1],c=3*faces[j+2]
      if(y<Math.min(base[a+1],base[b+1],base[c+1])||y>Math.max(base[a+1],base[b+1],base[c+1]))continue
      p.fromArray(base,a);q.fromArray(base,b);r.fromArray(base,c)
      if(!ray.intersectTriangle(p,q,r,false,hit))continue
      const w=T.Triangle.getBarycoord(hit,p,q,r,new T.Vector3())
      if(w)return {a,b,c,w,at:hit.clone()}
    }
    throw Error('No PC leg section at '+y)
  }
}

// A section of the authored Leg batch. Keep its own ordered triangles and
// colours, but replace both the old bind frame and its three-joint skin.
function panel(ctx:GarmentContext,source:T.BufferGeometry,start:number,end:number,name:string){
  const old=source.index!.array.slice(start,end),p=source.attributes.position
  let lo=Infinity,hi=-1
  for(const i of old){lo=Math.min(lo,i);hi=Math.max(hi,i)}
  for(let i=0;i<old.length;i++)old[i]-=lo
  const n=hi-lo+1,g=new T.BufferGeometry()
  const rgb=source.attributes.color
  g.setAttribute('color',new T.BufferAttribute(rgb.array.slice(lo*3,(hi+1)*3),3,rgb.normalized))
  const position=new T.BufferAttribute(new Float32Array(3*n),3).setUsage(T.DynamicDrawUsage)
  g.setAttribute('position',position)
  g.setIndex(new T.BufferAttribute(old,1))
  const mesh=add(ctx.root,g,name)
  const paint=source.attributes.uv
  if(paint){
    g.setAttribute('uv',new T.BufferAttribute(paint.array.slice(lo*2,(hi+1)*2),2))
    mesh.material.dispose()
    ;(mesh as T.Mesh).material=footPaint(name.startsWith('针织'))
  }
  const variants:Float32Array[]=[]
  const pins:Anchor[]=[]
  function fit(fn:Fit){
    const data=new Float32Array(n*6)
    for(let i=0;i<n;i++){
      const j=i+lo
      data.set(fn(p.getX(j),p.getY(j),p.getZ(j),j),i*6)
    }
    variants.push(data)
  }
  function pose(visible:boolean,variant=0){
    mesh.visible=visible
    let low=Infinity
    if(!visible)return low
    const rest=variants[variant],m=ctx.palette,out=position.array
    for(let i=0,j=0;i<n;i++,j+=6){
      const x=rest[j],y=rest[j+1],z=rest[j+2],a=rest[j+3],b=rest[j+4],t=rest[j+5]
      const pin=pins[i]
      for(let d=0;d<3;d++){
        const k=a+d*4
        let v=m[k]*x+m[k+1]*y+m[k+2]*z
        if(pin){
          const {a,b,c,w}=pin,s=ctx.coords
          v+=w.x*s[a+d]+w.y*s[b+d]+w.z*s[c+d]
        }else{
          v+=m[k+3]
          if(t){
            const h=b+d*4
            v+=t*(m[h]*x+m[h+1]*y+m[h+2]*z+m[h+3]-v)
          }
        }
        out[3*i+d]=v
        if(d===1)low=Math.min(low,v)
      }
    }
    position.needsUpdate=true
    if(paint)g.computeVertexNormals()
    return low
  }
  return {fit,pose,pins}
}

function add(root:T.Group,g:T.BufferGeometry,name:string){
  const mesh=new T.Mesh(g,new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide}))
  mesh.frustumCulled=false
  mesh.name=name
  root.add(mesh)
  return mesh
}

function dressLeg(ctx:GarmentContext,side:'L'|'R'){
  const sign=side==='L'?1:-1
  const g=ctx.parts.get('Leg.'+side)!.geometry,p=g.attributes.position,index=g.index!
  const bone=(kind:string)=>ctx.bones.indexOf(kind+'_'+side)*12
  const thigh=bone('UpperLeg'),shin=bone('LowerLeg'),foot=bone('Foot'),toe=bone('Toe')
  const pin=stockings(ctx,sign)
  function first(start:number,test:(y:number,z:number)=>boolean){
    for(let i=start;i<index.count;i+=3){
      const id=index.getX(i)
      if(test(p.getY(id),p.getZ(id)))return i
    }
    return index.count
  }
  // Mirrored faces reverse their winding. The first corner in the index
  // buffer need not be the first vertex of a bow or its pin.
  function firstVertex(start:number,end:number){
    let first=Infinity
    for(let i=start;i<end;i++)first=Math.min(first,index.getX(i))
    return first
  }
  // The garter is one connected surface followed by a clasp.
  function afterPatch(start:number){
    let last=index.getX(start)
    for(let i=start;i<index.count;i+=3){
      const a=index.getX(i),b=index.getX(i+1),c=index.getX(i+2)
      if(Math.min(a,b,c)>last)return i
      last=Math.max(last,a,b,c)
    }
    return index.count
  }
  const shoe=first(0,y=>y< -10)
  const bow=first(shoe,(y,z)=>y> -9.52&&z<-.33)
  const band=first(bow,y=>y> -7)
  if(!shoe||bow<=shoe||band<=bow)throw Error('Unknown PC footwear source')
  const piece=(a:number,b:number,label:string)=>panel(ctx,g,a,b,label+'.'+side)
  const garter=band<index.count?piece(band,index.count,'腿环与双星坠'):null
  if(garter){
    const fastening=pin(-5.448,.13,1)
    const end=firstVertex(afterPatch(band),index.count)
    garter.fit((x,y,z,id)=>{
      if(id>=end){
        garter.pins.push(fastening)
        return [sign*(x-.107),y+5.448,z-.45,thigh]
      }
      const u=x-.052,v=z-.032
      garter.pins.push(pin(y,u,v))
      const across=smoothstep(-y-.031*v/.45-.013*u/.42,5.344,5.484)
      const h=(.016+.009*Math.sin(Math.PI*across))/Math.hypot(u,v)
      return [sign*u*h,0,v*h,thigh]
    })
  }
  // The FBX has one continuous ankle. Keep the same skin weights along
  // the split between the boot and its folded stocking so there is no
  // exposed crack during ankle flexion, including on interpolated frames.
  function referencePanel(key:'boot'|'knit',label:string){
    const data=reference[side][key],section=new T.BufferGeometry()
    const values=new Int16Array(decode(data.p)),ids=new Uint16Array(decode(data.t))
    const rest=Float32Array.from(values,(v,i)=>v/(140*64)-(i%3===1?10.96:0))
    const uv=new Float32Array(2*rest.length/3)
    for(let i=0,j=0;i<values.length;i+=3,j+=2){
      const lateral=sign*values[i]/64-(key==='knit'?72:67)
      const axial=values[i+2]/64-(key==='knit'?-24:32)
      uv[j]=.5+Math.atan2(lateral,axial)/(2*Math.PI)
      uv[j+1]=values[i+1]/(64*400)
    }
    section.setAttribute('uv',new T.BufferAttribute(uv,2))
    section.setAttribute('position',new T.BufferAttribute(rest,3))
    section.setAttribute('color',colors(data.c,rest.length/3))
    section.setIndex(new T.BufferAttribute(ids,1))
    return panel(ctx,section,0,ids.length,label+'.'+side)
  }
  function bind(x:number,y:number,z:number){
    const roll=smoothstep(z,.36,.808)
    return roll>0?[x,y,z,foot,toe,roll]:
      [x,y,z,foot,shin,smoothstep(y,-10.38,-9.87)*(1-smoothstep(z,.09,.36))]
  }
  const knit=referencePanel('knit','针织袜套与星扣')
  const boot=referencePanel('boot','星辉厚底鞋与蝴蝶结')
  // Roll the lower cuff back up the bare ankle when the platform is off.
  knit.fit((x,y,z)=>[x,y+.28*(1-smoothstep(y,-10.15,-8.74)),z,shin])
  knit.fit(bind)
  boot.fit(bind)
  return ({socks,shoes}:Outfit)=>{
    garter?.pose(true)
    knit.pose(socks,Number(shoes))
    return boot.pose(shoes)
  }
}

// The lining follows the actual ankle and foot vertices, including contact
// corrections. Span the toe clefts with the same animated surface points.
const hem=-8.5,opening=-9.93
function lining(ctx:GarmentContext){
  const {base,faces,coords}=ctx,ids:number[]=[],rgb:number[]=[],triangles:number[]=[]
  const remap=new Map<number,number>()
  const cream=new T.Color('#fff7f2'),shade=new T.Color('#c6b6de')
  function vertex(id:number){
    const previous=remap.get(id)
    if(previous!==undefined)return previous
    const ix=ids.length,z=base[3*id+2],y=base[3*id+1]
    const heel=smoothstep(-z,.195,.426)*smoothstep(-y,10.16,10.5)
    const seam=.18*Math.exp(-((z-.48)**2)*1500)
    rgb.push(...cream.clone().lerp(shade,.07+.42*heel+.40*smoothstep(z,.38,.69)+seam).toArray())
    remap.set(id,ix);ids.push(id)
    return ix
  }
  const foot:number[]=[]
  for(let k=0;k<faces.length;k+=3){
    const a=faces[k],b=faces[k+1],c=faces[k+2]
    const high=Math.max(base[a*3+1],base[b*3+1],base[c*3+1])
    if(high<hem)(high<opening?foot:triangles).push(vertex(a),vertex(b),vertex(c))
  }
  const ankle=new T.Uint16BufferAttribute(triangles,1)
  triangles.push(...foot)
  for(const sign of [-1,1]){
    const points=new Map<T.Vector3,number>()
    ids.forEach((id,i)=>{
      const v=new T.Vector3().fromArray(base,id*3)
      if(v.x*sign>0&&v.z>.27&&v.y< -10.22)points.set(v,i)
    })
    const hull=new ConvexHull().setFromPoints([...points.keys()])
    for(const face of hull.faces)if(face.normal.z>-.75)
      for(let i=0;i<3;i++)triangles.push(points.get(face.getEdge(i).head().point)!)
  }
  const g=new T.BufferGeometry(),position=new T.BufferAttribute(new Float32Array(3*ids.length),3).setUsage(T.DynamicDrawUsage)
  g.setAttribute('position',position)
  g.setAttribute('color',new T.Float32BufferAttribute(rgb,3))
  g.setIndex(triangles)
  const full=g.index!
  // Gather the hidden lining so it cannot show through a deep fold.
  // The ankle and sole use the exact contact-corrected PC coordinates.
  const tuck: {i:number,k:number,x:number,z:number}[]=[]
  ids.forEach((id,i)=>{
    const j=id*3,x=base[j],y=base[j+1]
    if(y< -9.35)return
    const k=ctx.bones.indexOf(x>0?'LowerLeg_L':'LowerLeg_R')*12
    const scale=.19*smoothstep(y,-9.35,-8.86)
    tuck.push({i,k,x:scale*(Math.sign(x)*.56-x),z:scale*(-.194-base[j+2])})
  })
  const mesh=add(ctx.root,g,'袜足')
  return (outfit:Outfit)=>{
    mesh.visible=outfit.socks
    if(!mesh.visible)return
    g.setIndex(outfit.shoes?ankle:full)
    for(let i=0;i<ids.length;i++){
      const j=ids[i]*3
      position.setXYZ(i,coords[j],coords[j+1],coords[j+2])
    }
    const m=ctx.palette
    for(const {i,k,x,z} of tuck){
      for(let d=0;d<3;d++)position.array[i*3+d]+=m[k+d*4]*x+m[k+d*4+2]*z
    }
    position.needsUpdate=true
  }
}

export function pcFootwear(ctx:GarmentContext):Garment{
  const left=dressLeg(ctx,'L'),right=dressLeg(ctx,'R'),socks=lining(ctx)
  let lift=0
  return {
    update(outfit){
      socks(outfit)
      const bottom=Math.min(left(outfit),right(outfit))
      lift=0
      if(!outfit.shoes)return
      // Preserve actual flight height and hand-supported poses. Only add
      // the portion of the sole extending below the current support plane.
      let plane=Infinity
      for(let i=1;i<ctx.coords.length;i+=3)plane=Math.min(plane,ctx.coords[i])
      lift=Math.max(0,plane-bottom)
    },
    covered(a,b,c,outfit){
      if(!outfit.socks&&!outfit.shoes)return false
      const p=ctx.base
      return Math.max(p[a*3+1],p[b*3+1],p[c*3+1])<(outfit.socks?hem:opening)
    },
    lift:()=>lift
  }
}
