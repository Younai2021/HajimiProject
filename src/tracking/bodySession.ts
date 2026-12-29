import {bodyTracker,disabled,type Options,type Detection} from './body'

type Assets=Record<string,string>
type Model='hand'|'pose'

// Pose and hand inference each have their own single-slot queue. Loading a
// second model never stalls face landmarks, even on a slow connection.
export function bodySession(video:HTMLVideoElement,notice:(line:string)=>void){
  const tracker=bodyTracker()
  let assets:Assets|undefined,options=disabled(),mirror=true,closed=false
  const status={hand:'',pose:''}
  const workers=new Map<Model,ReturnType<typeof detector>>()
  function detector(kind:Model,source:Assets){
    let alive=true,ready=false,busy=false,last=-Infinity,previous=-1,worker:Worker|undefined
    const label=kind==='hand'?'双手':'身体'
    function info(message:string){
      status[kind]=message?label+message:''
      notice([status.hand,status.pose].filter(Boolean).join(' · '))
    }
    function stop(){
      alive=false;worker?.terminate();clearTimeout(timer);info('')
    }
    function fail(){
      if(!alive)return
      stop();info('不可用，请重新开启')
    }
    let timer=window.setTimeout(fail,45000)
    info('加载中')
    try{
      worker=new Worker(source.worker)
      worker.onerror=fail
      worker.onmessage=({data}:{data:Detection&{ready?:boolean,error?:string}})=>{
        if(!alive)return
        clearTimeout(timer);busy=false
        if(data.error){fail();return}
        if(data.ready){ready=true;info('就绪');return}
        tracker.receive(data,options,mirror,performance.now())
        info(data.hands?.length||data.pose?.length?'跟踪中':'未入镜')
      }
      worker.postMessage({assets:{sdk:source.sdk,loader:source.loader,wasm:source.wasm,model:source[kind]},kind})
    }catch{fail()}
    async function tick(now:number){
      if(!alive||!ready||busy||now-last<49||previous===video.currentTime||video.readyState<2)return
      busy=true;last=now;previous=video.currentTime
      timer=window.setTimeout(fail,8000)
      let frame:ImageBitmap|undefined
      try{
        frame=await createImageBitmap(video)
        if(!alive){frame.close();return}
        worker!.postMessage({frame,time:now},[frame])
      }catch{frame?.close();fail()}
    }
    return {stop,tick,get alive(){return alive}}
  }
  function configure(next:Options){
    options={...next}
    if(!assets||closed)return
    for(const kind of ['hand','pose'] as const){
      const on=kind==='hand'?options.fingers||options.hands:options.hands||options.upper||options.full
      const prior=workers.get(kind)
      if(!on||!prior?.alive){
        prior?.stop();workers.delete(kind)
        if(on)workers.set(kind,detector(kind,assets))
      }
    }
    tracker.release()
  }
  return {configure,
    init(source:Assets){assets=source;configure(options)},
    stop(){closed=true;for(const d of workers.values())d.stop();workers.clear()},
    sample(now:number,dt:number,mirrored:boolean){
      if(mirror!==mirrored)tracker.release()
      mirror=mirrored
      for(const d of workers.values())void d.tick(now)
      return tracker.sample(now,dt)
    }}
}
