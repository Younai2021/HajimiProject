import * as T from 'three'
import type {GarmentContext,Garment} from './pcGarment'

const {smoothstep:smooth,lerp,clamp}=T.MathUtils
const {abs,max,min}=Math

function cloth(ctx:GarmentContext,id:string,g:T.BufferGeometry){
  const original=ctx.parts.get(id)!
  const mesh=new T.Mesh(g,original.material)
  mesh.name=original.name
  mesh.userData.garment=id
  mesh.frustumCulled=false
  ctx.root.add(mesh)
  return g.getAttribute('position') as T.BufferAttribute
}

// The old lining was a close-fitting cut from the old body. Recut the same
// pattern on the animated PC triangles and transfer its indigo edge colours.
function lining(ctx:GarmentContext){
  const {base,coords,faces}=ctx
  const source=ctx.parts.get('Lining')!.geometry
  const p=source.getAttribute('position'),color=source.getAttribute('color')
  const ids:number[]=[],indices:number[]=[],rgb:number[]=[]
  const map=new Map<number,number>()
  function add(i:number){
    let index=map.get(i)
    if(index!==undefined)return index
    index=ids.length
    map.set(i,index)
    ids.push(i)
    const d=-base[3*i+1],x=base[3*i]*.82,z=(base[3*i+2]-.19)*.76
    const y=-clamp(d,3.49,4.72)
    let nearest=0,best=Infinity
    for(let j=0;j<p.count;j++){
      const distance=(p.getX(j)-x)**2+4*(p.getY(j)-y)**2+(p.getZ(j)-z)**2
      if(distance<best){best=distance;nearest=j}
    }
    rgb.push(color.getX(nearest),color.getY(nearest),color.getZ(nearest))
    return index
  }
  function covered(a:number,b:number,c:number){
    const center=-(base[3*a+1]+base[3*b+1]+base[3*c+1])/3
    const front=(i:number)=>base[i*3+2]>.54&&abs(base[i*3])<.45
    const hem=front(a)&&front(b)&&front(c)?3.59:3.425
    return center>hem&&center<4.72
  }
  for(let i=0;i<faces.length;i+=3){
    const a=faces[i],b=faces[i+1],c=faces[i+2]
    if(covered(a,b,c))indices.push(add(a),add(b),add(c))
  }
  const g=new T.BufferGeometry()
  g.setIndex(indices)
  g.setAttribute('color',new T.Float32BufferAttribute(rgb,3))
  g.setAttribute('position',new T.BufferAttribute(new Float32Array(rgb.length),3).setUsage(T.DynamicDrawUsage))
  const pos=cloth(ctx,'Lining',g)
  return {covered,update(){
    for(let i=0;i<ids.length;i++){
      const j=ids[i]*3
      pos.setXYZ(i,coords[j],coords[j+1],coords[j+2])
    }
    pos.needsUpdate=true
  }}
}

// Project each arm into the hip frame. A soft transverse envelope lets both
// the overskirt and its ribbons fold in under the same wrist without popping.
function pressure({base,coords}:GarmentContext){
  const wrist:number[]=[],legs:number[]=[],contact:number[]=[]
  for(let j=0;j<base.length;j+=3){
    if(abs(base[j])>2.18){
      wrist.push(j)
      if(abs(base[j])>3.89)contact.push(j)
    }else if(abs(base[j])>.48&&base[j+1]<-2.53&&base[j+1]>-7.18)legs.push(j)
  }
  // Each side uses a small height/depth grid. Turn its projection towards
  // the palm when the hand passes across the front of the skirt.
  const n=28,m=38,scale=6
  function side(){
    return {c:1,s:0,pull:0,arm:new Float32Array(n*m),leg:new Float32Array(n*m)}
  }
  const left=side(),right=side()
  const v=new T.Vector3()
  function reset(o:typeof left,z:number){
    const w=.84*smooth(z,.32,1.06)*(1-smooth(z,1.35,1.72))
    o.c=Math.cos(w)
    o.s=Math.sin(w)
    o.pull=0
    o.arm.fill(5)
    o.leg.fill(.69)
  }
  function update(local:T.Matrix4){
    let lz=0,rz=0,ln=0,rn=0
    for(const j of contact){
      v.fromArray(coords,j).applyMatrix4(local)
      if(v.x>0){lz+=v.z;ln++}
      else {rz+=v.z;rn++}
    }
    reset(left,lz/max(1,ln))
    reset(right,rz/max(1,rn))
    // Upper bound from the inside of the wrist, lower bound from the
    // outside of the leg. Quadratic falloff joins adjacent silhouettes.
    for(const j of wrist){
      v.fromArray(coords,j).applyMatrix4(local)
      const o=v.x>0?left:right,{c,s}=o
      const r=c*abs(v.x)+s*(v.z-.26),a=(-v.y-2.4)*scale,b=(c*(v.z-.26)-s*abs(v.x)+1.88)*scale
      if(r<.68||r>3.6||a< -6||a>n+6||b< -8||b>m+8)continue
      const pull=(1-smooth(r,1.58,2.66))*(1-smooth(abs(v.z+.02),.39,1.14))*smooth(-v.y,3.44,4.41)
      o.pull=max(pull,o.pull)
      const field=o.arm
      const limit=r-.121+1.7*(1-smooth(r,.52,.84))
      const front=lerp(.22,1.35,smooth(v.z,.2,1))
      const lo=max(0,Math.floor(b-8)),hi=min(m,b+14)
      for(let y=max(0,Math.floor(a-9));y<min(a+10,n);y++){
        const cap=limit+.94*((y-a)/scale)**2
        for(let z=lo;z<hi;z++){
          const h=y*m+z
          const width=cap+(z>b?front:1.6)*((z-b)/scale)**2
          if(width<field[h])field[h]=width
        }
      }
    }
    for(const j of legs){
      v.fromArray(coords,j).applyMatrix4(local)
      const o=v.x>0?left:right,{c,s}=o
      const r=c*abs(v.x)+s*(v.z-.26),a=(-v.y-2.4)*scale,b=(c*(v.z-.26)-s*abs(v.x)+1.88)*scale
      if(r<.64||r>3.6||a< -6||a>n+6||b< -8||b>m+8)continue
      const field=o.leg
      const lo=max(0,Math.floor(b-5)),hi=min(m,b+6)
      for(let y=max(0,Math.floor(a-5));y<min(a+6,n);y++){
        const cap=r+.068+.044*smooth(-v.y,4.93,5.36)-2.84*((y-a)/scale)**2
        for(let z=lo;z<hi;z++){
          const h=y*m+z,width=cap-2.84*((z-b)/scale)**2
          if(width>field[h])field[h]=width
        }
      }
    }
    for(let h=0;h<n*m;h++){
      left.arm[h]=max(left.arm[h],left.leg[h])
      right.arm[h]=max(right.arm[h],right.leg[h])
    }
  }
  function fold(o:typeof left,x:number,y:number,z:number){
    const {c,s,arm:f}=o
    const r=c*abs(x)+s*(z-.26)
    if(r<.62||y> -2.4||y< -6.9)return 0
    const u=clamp((-y-2.4)*scale,0,n-1.01),v=clamp((c*(z-.26)-s*abs(x)+1.88)*scale,0,m-1.01)
    const i=u|0,j=v|0,k=i*m+j
    const width=max(.728,lerp(lerp(f[k],f[k+1],v-j),lerp(f[k+m],f[k+m+1],v-j),u-i))
    const soft=min(.22,.19*(width-.35))
    const t=r-width+soft
    if(t<=0)return 0
    return smooth(abs(x),.22,.71)*t*t/(t+soft)
  }
  return {update,fold,left,right}
}

export function pcSkirt(ctx:GarmentContext):Garment{
  const {bones,palette}=ctx
  const slip=lining(ctx),arms=pressure(ctx)
  const skirt=ctx.parts.get('Skirt')!.geometry
  const g=new T.BufferGeometry()
  g.setIndex(skirt.index)
  for(const [key,value] of Object.entries(skirt.attributes))g.setAttribute(key,value)
  const source=g.getAttribute('position') as T.BufferAttribute
  g.setAttribute('position',source.clone().setUsage(T.DynamicDrawUsage))
  const p=cloth(ctx,'Skirt',g)
  const rest=new Float32Array(p.count*3)
  const bind=new Float32Array(p.count*7)

  // One continuous map for the pleats, piping, belt and jewels. Maintain
  // their relative offsets, including where two pieces share an edge.
  for(let i=0,j=0,k=0;i<p.count;i++,j+=3,k+=7){
    const x=source.getX(i),y=source.getY(i),z=source.getZ(i),d=-y,r=abs(x)
    const waist=1-smooth(d,3.25,4.54)
    const tab=smooth(d,5.22,5.89)*smooth(z,.01,.20)*(1-smooth(r,1.55,1.90))
    rest[j]=x*(1+.067*(1-smooth(d,3.91,5.2)))
    // Ease the front V below the fitted navel. Carry the centre jewel
    // and both edges of the gold piping together, fading before the pleats.
    const ease=.185*(1-smooth(r,.08,.59))*smooth(z,.155,.30)
      *smooth(d,2.74,3.02)*(1-smooth(d,3.60,4.38))
    rest[j+1]=y-ease
    rest[j+2]=.198
      +.036*smooth(z,.13,.47)*smooth(d,3.91,4.39)*(1-smooth(d,4.67,5.12))
      +.045*smooth(z,.1,.35)*(1-smooth(d,2.85,3.13))
      +.19*waist+z*(1+.175*waist)
      -.185*smooth(-z,.04,.41)*smooth(d,3,3.54)*(1-smooth(d,4.25,5.17))
    // Side, forward and backward lift, abduction, pivot, spine influence,
    // and train recoil. Give each tab's star the same bend as its tip.
    bind[k]=smooth(x,-.73,.73)
    bind[k+1]=lerp(smooth(z,.065,.39)*(1-smooth(r,1.18,1.82))*smooth(d,3.32,3.78),.26,tab)
    bind[k+2]=smooth(-z,.08,.46)*(1-smooth(r,1.23,1.85))*smooth(d,3.42,4.22)
    bind[k+3]=smooth(r,.42,.97)*smooth(d,3.3,4.01)*clamp(d-2.99,0,1.82+.76*tab)*Math.sign(x)
    bind[k+4]=1.085-.31*smooth(r,.46,1.31)
    bind[k+5]=1-smooth(d,2.97,3.66+.2*smooth(z,.13,.46))
    bind[k+6]=lerp(1.34*smooth(r,1.09,2.28),.10,tab)
  }

  const hips=bones.indexOf('Hips')*12,spine=bones.indexOf('Spine')*12
  const thigh=['UpperLeg_L','UpperLeg_R'].map(name=>{
    const j=bones.indexOf(name)*12
    return {j,v:new T.Vector3(),angle:0,spread:0}
  })
  const local=new T.Matrix4()
  function update(){
    slip.update()
    const h=palette.subarray(hips,hips+12),s=palette.subarray(spine,spine+12)
    local.set(h[0],h[1],h[2],h[3],h[4],h[5],h[6],h[7],h[8],h[9],h[10],h[11],0,0,0,1).invert()
    arms.update(local)
    for(const t of thigh){
      const j=t.j
      const dir=t.v.set(-palette[j+1],-palette[j+5],-palette[j+9]).transformDirection(local)
      t.angle=Math.atan2(dir.z,-dir.y)
      t.spread=max(0,(t===thigh[0]?dir.x:-dir.x)-.065)+.12*smooth(t.angle,.61,1.55)
    }

    const [l,r]=thigh
    const dest=p.array
    for(let i=0,j=0,k=0;i<p.count;i++,j+=3,k+=7){
      const side=bind[k],front=bind[k+1],back=bind[k+2]
      let x=rest[j]+bind[k+3]*(side>.5?l.spread:r.spread)
      let y=rest[j+1],z=rest[j+2]
      const angle=lerp(r.angle,l.angle,side)
      const turn=front*max(0,angle-.06)*.86+back*min(0,angle+.06)*.8
      if(turn){
        const pivot=turn>0?bind[k+4]:-.36
        const u=y+3.37,v=z-pivot,sn=Math.sin(turn),cs=Math.cos(turn)
        y=-3.37+u*cs+v*sn
        z=pivot-u*sn+v*cs
      }
      // Let the free train slip behind the hand before compressing any
      // cloth. Its lower ribbon and suspended star remain full width.
      const arm=x>0?arms.left:arms.right
      z-=arm.pull*bind[k+6]
      const indent=arms.fold(arm,x,y,z)
      if(indent){
        x-=Math.sign(x)*arm.c*indent
        z-=arm.s*indent
      }
      const w=bind[k+5]
      const a=h[0]*x+h[1]*y+h[2]*z+h[3]
      const b=h[4]*x+h[5]*y+h[6]*z+h[7]
      const c=h[8]*x+h[9]*y+h[10]*z+h[11]
      dest[j]=w?lerp(a,s[0]*x+s[1]*y+s[2]*z+s[3],w):a
      dest[j+1]=w?lerp(b,s[4]*x+s[5]*y+s[6]*z+s[7],w):b
      dest[j+2]=w?lerp(c,s[8]*x+s[9]*y+s[10]*z+s[11],w):c
    }
    p.needsUpdate=true
  }
  return {update,covered:slip.covered}
}
