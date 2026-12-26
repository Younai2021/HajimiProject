// Software depth buffer for one neutral, frozen avatar. Use the viewer's
// projection matrix, including its perspective blend above the forehead.
// No GPU, screenshots, drawing colours or external model are required.
import {Euler,Matrix4,OrthographicCamera,Vector3} from 'three'

function snapshot(object,name){
  const points=new Float64Array(object.geometry.attributes.position.count*3)
  const p=new Vector3()
  for(let i=0;i<points.length;i+=3){
    object.getVertexPosition(i/3,p).applyMatrix4(object.matrixWorld).toArray(points,i)
  }
  return {name,points,projected:new Float64Array(points.length),index:object.geometry.index.array}
}

function project({points,projected},m){
  for(let i=0;i<points.length;i+=3){
    const x=points[i],y=points[i+1],z=points[i+2]
    const w=1/(x*m[3]+y*m[7]+z*m[11]+m[15])
    projected[i]=(x*m[0]+y*m[4]+z*m[8]+m[12])*w
    projected[i+1]=(x*m[1]+y*m[5]+z*m[9]+m[13])*w
    projected[i+2]=(x*m[2]+y*m[6]+z*m[10]+m[14])*w
  }
}

// Rasterise the two-sided triangles in the local square around a pupil.
// Interpolate NDC depth in screen space, as in WebGL. The middle sample
// coincides with the actual iris centre, even for a foreshortened ellipse.
function draw({index,projected:p},id,window){
  const {size,depth,owner,x0,y0,x1,y1,scale}=window
  for(let i=0;i<index.length;i+=3){
    const a=index[i]*3,b=index[i+1]*3,c=index[i+2]*3
    const ax=p[a],bx=p[b],cx=p[c]
    if((ax<x0&&bx<x0&&cx<x0)||(ax>x1&&bx>x1&&cx>x1))continue
    const ay=p[a+1],by=p[b+1],cy=p[c+1]
    if((ay<y0&&by<y0&&cy<y0)||(ay>y1&&by>y1&&cy>y1))continue
    const x=Math.max(0,Math.ceil((Math.min(ax,bx,cx)-x0)*scale))
    const right=Math.min(size-1,Math.floor((Math.max(ax,bx,cx)-x0)*scale))
    const y=Math.max(0,Math.ceil((Math.min(ay,by,cy)-y0)*scale))
    const top=Math.min(size-1,Math.floor((Math.max(ay,by,cy)-y0)*scale))
    if(x>right||y>top)continue
    const u=bx-ax,v=by-ay,s=cx-ax,t=cy-ay,det=u*t-v*s
    if(Math.abs(det)<1.e-17)continue
    const az=p[a+2],bz=p[b+2]-az,cz=p[c+2]-az
    for(let j=y;j<=top;j++){
      const dy=y0+j/scale-ay
      for(let k=x;k<=right;k++){
        const dx=x0+k/scale-ax
        const q=(dx*t-dy*s)/det,r=(dy*u-dx*v)/det
        if(q< -1.e-9||r< -1.e-9||q+r>1+1.e-9)continue
        const z=az+bz*q+cz*r,slot=j*size+k
        if(z<depth[slot]){
          depth[slot]=z
          owner[slot]=id
        }
      }
    }
  }
}

export function irisViews(model,cameraLens,size=99){
  if(size%2!==1)throw new Error('A central sample is required')
  model.updateMatrixWorld(true)
  const eyes=[],others=[]
  let fringe
  model.getObjectByName('头部').traverseVisible(object=>{
    if(!object.isMesh||object.material.transparent||!object.material.depthWrite)return
    const name=object.userData.blender??object.name
    const row=snapshot(object,name)
    if(name.startsWith('Iris.'))eyes.push(row)
    else if(name==='交叠刘海与贴脸发束'||name==='Fringe')fringe=row
    else others.push(row)
  })
  if(eyes.length!==2||!fringe)throw new Error('Expected two open eyes and visible bangs')
  const camera=new OrthographicCamera(-2,2,2,-2,.1,65)
  const size2=size*size,centre=(size2-1)/2
  const depth=new Float64Array(size2),owner=new Uint16Array(size2)
  function read(eye){
    const p=eye.projected
    let radius=0
    for(let i=3;i<p.length;i+=3){
      radius=Math.max(radius,Math.abs(p[i]-p[0]),Math.abs(p[i+1]-p[1]))
    }
    const scale=(size-1)/(2*radius)
    const window={size,depth,owner,x0:p[0]-radius,x1:p[0]+radius,y0:p[1]-radius,y1:p[1]+radius,scale}
    depth.fill(Infinity)
    owner.fill(0)
    draw(eye,1,window)
    const count=()=>{
      let n=0
      for(const id of owner)if(id===1)n++
      return n
    }
    const total=count()
    if(!total||owner[centre]!==1)throw new Error('Missing projected iris '+eye.name)
    others.forEach((mesh,index)=>draw(mesh,index+2,window))
    const clear=count()/total
    draw(fringe,others.length+2,window)
    const hit=owner[centre]
    return {ratio:count()/total,clear,centre:hit===1?eye.name:others[hit-2]?.name??'Fringe'}
  }
  return (yaw,pitch)=>{
    const a=pitch*Math.PI/180,b=yaw*Math.PI/180
    cameraLens(camera,a)
    camera.updateMatrixWorld(true)
    const m=camera.projectionMatrix.clone().multiply(camera.matrixWorldInverse)
      .multiply(new Matrix4().makeRotationFromEuler(new Euler(a,b,0,'XYZ')))
    for(const part of [...eyes,...others,fringe])project(part,m.elements)
    return Object.fromEntries(eyes.map(eye=>[eye.name.slice(-1),read(eye)]))
  }
}
