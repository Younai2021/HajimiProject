import {BackSide,DoubleSide,Matrix4,Mesh,Ray,Raycaster,Vector3,type Intersection} from 'three'

// A pointer needs only the closest hit. Evaluate each shared vertex once,
// rejecting faces wholly on one side of either plane through the ray. This
// avoids resampling the face morphs and skin for every adjacent triangle.
export function touchRay(){
  const ray=new Ray(),inverse=new Matrix4()
  const a=new Vector3(),b=new Vector3(),c=new Vector3(),p=new Vector3()
  const x=new Vector3(),y=new Vector3(),normal=new Vector3()
  let vertices=new Float32Array(),masks=new Uint8Array()
  const fallback:Intersection[]=[]
  return (raycaster:Raycaster,meshes:Mesh[])=>{
    let distance=Infinity,hit:{object:Mesh,face?:{a:number},point:Vector3}|undefined
    for(const mesh of meshes){
      const g=mesh.geometry,index=g.index,position=g.attributes.position
      if(!index||!position||position.count<1500||Array.isArray(mesh.material)){
        fallback.length=0
        mesh.raycast(raycaster,fallback)
        for(const h of fallback)if(h.distance<distance){
          distance=h.distance;hit={object:mesh,point:h.point,face:h.face??undefined}
        }
        continue
      }
      ray.copy(raycaster.ray).applyMatrix4(inverse.copy(mesh.matrixWorld).invert())
      const n=position.count
      if(n>masks.length){vertices=new Float32Array(n*3);masks=new Uint8Array(n)}
      const spring=g.attributes.springOffset
      const plain=!mesh.morphTargetInfluences?.length&&!g.attributes.skinIndex
      const src=position.array
      normal.set(0,1,0)
      if(Math.abs(ray.direction.y)>.9)normal.set(1,0,0)
      x.crossVectors(ray.direction,normal);y.crossVectors(ray.direction,x)
      const ox=x.dot(ray.origin),oy=y.dot(ray.origin)
      for(let i=0,j=0;i<n;i++,j+=3){
        if(plain)p.fromArray(src,j)
        else mesh.getVertexPosition(i,p)
        if(spring)p.add(a.fromBufferAttribute(spring,i))
        p.toArray(vertices,j)
        const u=x.dot(p)-ox,v=y.dot(p)-oy
        masks[i]=(u< -1e-6?1:u>1e-6?2:0)|(v< -1e-6?4:v>1e-6?8:0)
      }
      const ids=index.array,side=mesh.material.side
      const end=Math.min(ids.length,g.drawRange.start+g.drawRange.count)
      for(let i=g.drawRange.start;i<end;i+=3){
        const ia=ids[i],ib=ids[i+1],ic=ids[i+2]
        if(masks[ia]&masks[ib]&masks[ic])continue
        a.fromArray(vertices,3*ia);b.fromArray(vertices,3*ib);c.fromArray(vertices,3*ic)
        const pt=side===BackSide?ray.intersectTriangle(c,b,a,true,p):ray.intersectTriangle(a,b,c,side!==DoubleSide,p)
        if(!pt)continue
        p.applyMatrix4(mesh.matrixWorld)
        const d=raycaster.ray.origin.distanceTo(p)
        if(d<distance&&d>=raycaster.near&&d<=raycaster.far){
          distance=d;hit={object:mesh,face:{a:ia},point:p.clone()}
        }
      }
    }
    return hit
  }
}
