import * as T from 'three'
// Render the ground separately, so character outlines never trace the
// translucent edges of a shadow or the white thread around the stage.
function wash(stops:[number,string][],w:number,h:number,orbit=false){
  const c=document.createElement('canvas')
  c.width=w;c.height=h
  const ctx=c.getContext('2d')!
  ctx.setTransform(w/2,0,0,h/2,w/2,h/2)
  const g=ctx.createRadialGradient(0,0,0,0,0,1)
  for(const [pos,color] of stops)g.addColorStop(pos,color)
  ctx.fillStyle=g;ctx.fillRect(-1,-1,2,2)
  if(orbit){
    ctx.setTransform(1,0,0,1,0,0)
    for(const [r,alpha] of [[.76,.42],[.937,.84]]){
      ctx.beginPath()
      ctx.ellipse(w/2,h/2,r*w/2,r*h*.485,0,0,2*Math.PI)
      ctx.lineWidth=3.7;ctx.strokeStyle='rgba(255,255,255,'+alpha+')'
      ctx.stroke()
    }
  }
  const tex=new T.CanvasTexture(c)
  tex.colorSpace=T.SRGBColorSpace
  return tex
}

export function stage(){
  const scene=new T.Scene()
  const pool=wash([[0,'#7868ba65'],[.49,'#ab95dd38'],[.84,'#c6b2ff13'],[1,'#cec2ed00']],1024,160,true)
  const soft=wash([[0,'#452578ea'],[.21,'#513376be'],[.55,'#6757a65a'],[.86,'#8672c917'],[1,'#8e8ee800']],384,108)
  const plane=new T.PlaneGeometry()
  function layer(texture:T.Texture,order:number){
    const mesh=new T.Mesh(plane,new T.MeshBasicMaterial({map:texture,transparent:true,depthWrite:false}))
    mesh.renderOrder=order
    scene.add(mesh)
    return mesh
  }
  const ring=layer(pool,0)
  ring.position.z=-6
  ring.scale.set(5.21,.772,1)
  const ground=-10.60
  const pads=Array.from({length:4},()=>{
    const mark=layer(soft,1)
    mark.position.z=-5
    return mark
  })
  const p=new T.Vector3()
  function update(pitch:number,pivot:number,pc:{mesh:T.Mesh,soles:number[]}){
    const cs=Math.cos(pitch),sn=Math.sin(pitch)
    const fade=1-T.MathUtils.smoothstep(Math.abs(pitch),.13,.507)
    scene.visible=fade>.001
    if(!scene.visible)return
    ring.position.y=pivot+(ground-pivot)*cs-.042
    ring.material.opacity=fade
    pc.mesh.updateWorldMatrix(true,false)
    for(const [i,mark] of pads.entries()){
      p.fromBufferAttribute(pc.mesh.geometry.getAttribute('position'),pc.soles[i])
      // The platform height is already included in the avatar translation.
      p.y-=pc.mesh.parent!.position.y
      p.applyMatrix4(pc.mesh.matrixWorld)
      const height=Math.max(0,(p.y-pivot)*cs+p.z*sn+pivot-ground)
      mark.position.x=p.x
      mark.position.y=p.y-height*cs-.028
      mark.scale.set(1.17+.64*height,.221+.19*height+.43*Math.abs(sn),1)
      mark.material.opacity=.61*fade*Math.exp(-6.7*height)
      mark.visible=mark.material.opacity>.004
    }
  }
  return {scene,update}
}
