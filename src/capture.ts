import { Matrix4, Vector2, type OrthographicCamera, type WebGLRenderer } from 'three'
import type { inkPass } from './ink'
import { paintSky } from './sky'

// Preserve the exact live pose, glints and view, including the long-lens
// to overhead transition. The projection only changes in its first two rows.
// Bound the MSAA colour, depth and stencil buffers independently of print size.
export function photograph(renderer:WebGLRenderer,camera:OrthographicCamera,render:ReturnType<typeof inkPass>,night:boolean,cutout:boolean){
  const {x:w,y:h}=renderer.getSize(new Vector2()),ratio=renderer.getPixelRatio()
  const scale=Math.min(3840/Math.max(w,h),Math.sqrt(12000000/(w*h)))
  const W=Math.round(w*scale),H=Math.round(h*scale)
  const out=document.createElement('canvas')
  if(cutout){out.width=W;out.height=H}
  else paintSky(w,h,scale,night,out)
  const ctx=out.getContext('2d')!
  ctx.setTransform(1,0,0,1,0,0)
  const original=camera.projectionMatrix.clone(),tile=new Matrix4()
  // Neighbouring depth and colour samples are needed beyond each edge
  // for the ink shader. Discard these extra pixels when composing the PNG.
  const pad=2+Math.ceil(scale)
  const sx=Math.ceil(W/Math.ceil(W/1500)),sy=Math.ceil(H/Math.ceil(H/1500))
  const tw=sx+pad*2,th=sy+pad*2
  try{
    renderer.setDrawingBufferSize(tw,th,1)
    for(let y=0;y<H;y+=sy)for(let x=0;x<W;x+=sx){
      tile.set(W/tw,0,0,(W-2*(x-pad)-tw)/tw,
        0,H/th,0,(2*(y-pad)+th-H)/th,
        0,0,1,0,
        0,0,0,1)
      camera.projectionMatrix.multiplyMatrices(tile,original)
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
      render(!cutout,{height:H,ratio:scale})
      const sw=Math.min(sx,W-x),sh=Math.min(sy,H-y)
      ctx.drawImage(renderer.domElement,pad,pad,sw,sh,x,y,sw,sh)
    }
  }finally{
    camera.projectionMatrix.copy(original)
    camera.projectionMatrixInverse.copy(original).invert()
    renderer.setDrawingBufferSize(w,h,ratio)
    render()
  }
  return new Promise<void>((resolve,reject)=>out.toBlob(blob=>{
    out.width=out.height=1
    if(!blob){reject(new Error('PNG unavailable'));return}
    const a=document.createElement('a')
    a.download='Hajimi-'+(cutout?'transparent-':'')+Date.now()+'.png'
    a.href=URL.createObjectURL(blob)
    a.click()
    window.setTimeout(()=>URL.revokeObjectURL(a.href),20000)
    resolve()
  }))
}
