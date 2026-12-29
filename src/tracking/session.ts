import {bodySession} from './bodySession'
import {trackingPose,type Sample,type Gains} from './pose'

type Reply={ready?:boolean,face?:Sample|null,error?:string}
export function cameraSession(video:HTMLVideoElement,status:(message:string)=>void,ended:()=>void,notice:(s:string)=>void=()=>{}){
  const body=bodySession(video,notice)
  const pose=trackingPose()
  let stream:MediaStream|undefined,worker:Worker|undefined
  let closed=false,ready=false,busy=false,previous=-1,sent=-Infinity,timeout=0
  // A file:// worker has an opaque origin. Start it from one local Blob
  // and pass data URLs directly for its imports, WASM and model.
  let workerURL:string|undefined
  let callback=0
  function stop(){
    if(closed)return
    closed=true
    clearTimeout(timeout)
    if(callback)video.cancelVideoFrameCallback(callback)
    body.stop()
    worker?.terminate()
    if(workerURL)URL.revokeObjectURL(workerURL)
    stream?.getTracks().forEach(track=>track.stop())
    video.pause()
    video.srcObject=null
    ended()
  }
  function fail(message:string){
    if(closed)return
    stop()
    status(message)
  }
  function watchdog(){
    clearTimeout(timeout)
    timeout=window.setTimeout(()=>fail(ready?'摄像头或跟踪无响应，请重试':'模型加载超时，请重试'),ready?8000:45000)
  }
  async function start(){
    if(!navigator.mediaDevices?.getUserMedia||!window.isSecureContext){
      fail(location.protocol==='file:'?'请用新版 Chrome 打开本地文件并允许摄像头':'请通过 HTTPS 或 localhost 打开')
      return
    }
    if(!window.Worker||!window.OffscreenCanvas||!window.createImageBitmap){
      fail('浏览器不支持面捕，请使用新版 Chrome')
      return
    }
    status('请允许摄像头访问')
    try{
      const media=await navigator.mediaDevices.getUserMedia({
        audio:false,video:{facingMode:'user',width:{ideal:640},height:{ideal:480},frameRate:{ideal:30}}
      })
      if(closed){media.getTracks().forEach(track=>track.stop());return}
      stream=media
      for(const track of stream.getVideoTracks())track.onended=()=>fail('摄像头已断开')
      video.srcObject=stream
      status('正在加载面捕模型')
      watchdog()
      await video.play()
      if(closed)return
      const assets=JSON.parse(document.getElementById('tracking-assets')!.textContent!)
      const embedded=assets.worker.startsWith('data:')
      if(embedded){
        const code=atob(assets.worker.split(',')[1])
        workerURL=URL.createObjectURL(new Blob([Uint8Array.from(code,c=>c.charCodeAt(0))],{type:'text/javascript'}))
      }else{
        for(const key in assets)assets[key]=new URL(assets[key],document.baseURI).href
      }
      worker=new Worker(workerURL??assets.worker)
      worker.onerror=()=>fail('识别模块无法运行，请刷新重试')
      worker.onmessage=({data}:MessageEvent<Reply>)=>{
        if(closed)return
        if(data.error){
          console.warn('Face tracking',data.error)
          fail(embedded?'面捕启动失败，请检查 WebGL 2 或重新构建本地文件':'面捕加载或识别失败，请检查 WebGL 2 和网络')
          return
        }
        if(data.ready&&video.requestVideoFrameCallback){
          const next=(now:number)=>{
            if(closed)return
            callback=video.requestVideoFrameCallback(next)
            void pump(now)
          }
          callback=video.requestVideoFrameCallback(next)
        }
        ready=true
        busy=false
        watchdog()
        if(data.face)pose.receive(data.face,performance.now())
      }
      const {sdk,loader,wasm,model}=assets
      worker.postMessage({assets:{sdk,loader,wasm,model}})
      body.init({...assets,worker:workerURL??assets.worker})
    }catch(error){
      const name=(error as Error).name
      fail(name==='NotAllowedError'?'摄像头权限已关闭，请在网站设置中允许':
        name==='NotFoundError'?'未找到摄像头':stream?'面捕启动失败，请重试':'摄像头不可用，请检查是否被占用')
    }
  }
  // One transferable frame at a time. A slow worker drops frames, never queues them.
  async function pump(now:number){
    if(closed||!ready||busy||now-sent<25||video.readyState<2||previous===video.currentTime)return
    busy=true;previous=video.currentTime;sent=now
    let frame:ImageBitmap|undefined
    try{
      frame=await createImageBitmap(video)
      if(closed){frame.close();return}
      worker!.postMessage({frame,time:now},[frame])
    }catch{
      frame?.close()
      fail('无法读取摄像头画面')
    }
  }
  function tick(now:number,dt:number,mirror:boolean,gain:number,smooth:number,z?:Gains){
    if(ready&&!closed){
      if(!callback||now-sent>150)void pump(now)
      status(!pose.calibrated?'请正视镜头，放松表情':pose.seen(now)?'正在跟踪':'未检测到人脸')
    }
    return pose.sample(now,dt,mirror,gain,smooth,z)
  }
  return {start,stop,tick,body,calibrate:pose.calibrate}
}
