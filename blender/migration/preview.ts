import * as T from 'three'
import {unzlibSync} from 'fflate'
import {blenderCharacter,bodyPreview} from './src/blender'
import {vrmaRig} from './src/vrmaRig'
import {decodeVrma} from './src/vrmaClip'
import {stageOffset} from './src/shapeweld'
import {studioClay} from './src/hdSkin'
import {inkPass} from './src/ink'
const $=s=>document.querySelector(s)
const raw=s=>{const t=atob(s),u=new Uint8Array(t.length);for(let i=0;i<t.length;i++)u[i]=t.charCodeAt(i);return u}
const floats=s=>new Float32Array(raw(s).buffer)
async function init(){
 const {migrated:pc,clips,eyes,old}=JSON.parse(new TextDecoder().decode(unzlibSync(raw(PAYLOAD))))
 const shots=pc.shots,seq=shots.map(({id})=>decodeVrma(raw(clips[id]).buffer))
 const iris=await new T.TextureLoader().loadAsync(eyes)
 iris.colorSpace=T.SRGBColorSpace;iris.anisotropy=8
 const a=blenderCharacter(iris,old),model=a.model
 const applyOld=vrmaRig(model),show=bodyPreview(model)
 const legacy=model.getObjectByName('素体'),head=model.getObjectByName('头部'),tail=model.getObjectByName('尾巴根部')
 model.updateMatrixWorld(true)
 const followers=[[head,'Head'],[tail,'Hips']].map(([b,n])=>[b,pc.bones.indexOf(n),b.matrixWorld.clone()])
 const defaults=[]
 model.traverse(b=>{
   if(b.isBone||['星坠.R','星坠.L'].includes(b.name)){
    const p=b.position.clone(),q=b.quaternion.clone(),s=b.scale.clone()
    defaults.push(()=>{b.matrixAutoUpdate=true;b.position.copy(p);b.quaternion.copy(q);b.scale.copy(s)})
   }
 })
 const changes=pc.corrections
 const edits=changes&&new Int16Array(raw(changes.rows).buffer)
 const bind=floats(pc.position),palette=floats(pc.matrices),w=floats(pc.weight),idx=raw(pc.skin)
 const g=new T.BufferGeometry(),coords=bind.slice()
 g.setAttribute('position',new T.BufferAttribute(coords,3).setUsage(T.DynamicDrawUsage))
 g.setIndex(new T.BufferAttribute(new Uint16Array(raw(pc.faces).buffer),1))
 g.setAttribute('recess',new T.BufferAttribute(new Float32Array(g.attributes.position.count),1))
 const clay=studioClay(),migration=new T.Mesh(g,clay)
 migration.frustumCulled=false
 model.add(migration)
 const scene=new T.Scene()
 scene.add(model)
 const cam=new T.OrthographicCamera(-1,1,1,-1,.1,65)
 cam.position.z=18
 const renderer=new T.WebGLRenderer({alpha:true,antialias:true,preserveDrawingBuffer:true})
 renderer.debug.onShaderError=(gl,p,v,f)=>{throw Error(gl.getShaderInfoLog(v)+' / '+gl.getShaderInfoLog(f))}
 const draw=inkPass(renderer,scene,cam)
 const ctx=Array.from(document.querySelectorAll('canvas'),canvas=>canvas.getContext('2d'))
 const pin=new T.Matrix4()
 function posed(f){
   const basis=f*pc.bones.length*16
   for(let i=0,k=0;i<bind.length;i+=3){
     const x=bind[i],y=bind[i+1],z=bind[i+2]
     let xx=0,yy=0,zz=0
     for(let j=0;j<pc.count;j++,k++){
       if(w[k]===0)continue
       const o=basis+idx[k]*16
       xx+=w[k]*(palette[o]*x+palette[o+4]*y+palette[o+8]*z+palette[o+12])
       yy+=w[k]*(palette[o+1]*x+palette[o+5]*y+palette[o+9]*z+palette[o+13])
       zz+=w[k]*(palette[o+2]*x+palette[o+6]*y+palette[o+10]*z+palette[o+14])
     }
     coords[i]=xx;coords[i+1]=yy;coords[i+2]=zz
   }
   if(edits){
     for(let i=changes.start[f]*4;i<changes.start[f+1]*4;i+=4){
       const j=edits[i]*3
       coords[j]+=edits[i+1]/changes.scale
       coords[j+1]+=edits[i+2]/changes.scale
       coords[j+2]+=edits[i+3]/changes.scale
     }
   }
   g.attributes.position.needsUpdate=true;g.computeVertexNormals()
   for(const [b,i,rest] of followers){
     pin.fromArray(palette,basis+i*16)
     b.matrixAutoUpdate=false
     b.matrix.copy(b.parent.matrixWorld).invert().multiply(pin).multiply(rest)
     b.matrixWorldNeedsUpdate=true
   }
 }
 show(true)
 const seek=$('#progress'),play=$('#play'),legacySection=$('#legacy')
 let selected=0,position=0,playing=!matchMedia('(prefers-reduced-motion: reduce)').matches,dirty=true,zoom=1,yaw=0,tx=0,ty=-4.38
 let ratio=1,width=0,height=0,span=14
 function resize(){
    const r=$('#pc canvas').getBoundingClientRect()
    ratio=Math.min(2,window.devicePixelRatio||1,1460/Math.max(r.width,r.height))
    const w=Math.max(1,Math.round(r.width*ratio)),h=Math.max(1,Math.round(r.height*ratio))
    if(width!==w||height!==h){
     width=w;height=h
     for(const c of ctx){c.canvas.width=w;c.canvas.height=h}
     renderer.setSize(w,h,false)
    }
    dirty=true
 }
 function paint(){
   const shot=shots[selected],frame=Math.min(shot.end-shot.start,Math.floor(position))
   const f=shot.start-1+frame,t=frame/24
   const clip=seq[selected],sample=clip.sample(selected===2?t%clip.duration:Math.min(t,clip.duration))
   span=Math.max(14.25,6.75*height/width)/zoom
   cam.top=ty+span/2;cam.bottom=ty-span/2;cam.left=tx-span*width/height/2;cam.right=2*tx-cam.left
   cam.updateProjectionMatrix()
   model.rotation.set(0,0,0)
   defaults.forEach(fn=>fn())
   a.tick(t,1/24,0,0,Math.max(0,1-Math.abs(t%3.68-3.39)/.122),'微笑',0,true)
   if(a.stars)a.stars.visible=false
   applyOld(sample.pose,stageOffset(new T.Vector3(),sample.hipsDelta),1)
   legacy.material=clay
   for(let v=legacySection.hidden?1:0;v<=1;v++){
     legacy.visible=!v;migration.visible=!!v
     model.rotation.y=0;model.updateMatrixWorld(true)
     if(v)posed(f)
     model.rotation.y=yaw;model.updateMatrixWorld(true)
     draw(false,{height,ratio})
     ctx[v].clearRect(0,0,width,height)
     ctx[v].drawImage(renderer.domElement,0,0)
   }
   seek.value=frame
   $('#frame').textContent=(f+1)+' / '+shot.end+' 帧'
   dirty=false
 }
 function start(b){playing=b;play.textContent=b?'暂停':'播放';play.setAttribute('aria-pressed',String(b))}
 function setClip(i){
   selected=i;position=0;dirty=true
   seek.max=shots[i].end-shots[i].start
   Array.from($('#clips').children).forEach((b,j)=>b.setAttribute('aria-pressed',String(i===j)))
 }
 shots.forEach((shot,i)=>{const b=document.createElement('button');b.textContent=shot.name;b.onclick=()=>{setClip(i);start(true)};$('#clips').append(b)})
 play.onclick=()=>start(!playing)
 seek.oninput=()=>{start(false);position=Number(seek.value);dirty=true}
 const area=$('#orbit')
 let drag
 area.onpointerdown=e=>{area.setPointerCapture(e.pointerId);drag={x:e.clientX,y:e.clientY,tx,ty,yaw,pan:e.shiftKey||e.button===2}}
 area.onpointermove=e=>{if(!drag)return
   const dx=e.clientX-drag.x,dy=e.clientY-drag.y,s=span*ratio/height
   if(drag.pan)tx=drag.tx-dx*s;else yaw=drag.yaw+dx*.011
   ty=drag.ty+dy*s;dirty=true
 }
 area.onlostpointercapture=()=>{drag=null}
 area.oncontextmenu=e=>e.preventDefault()
 area.addEventListener('wheel',e=>{
   e.preventDefault()
   const r=e.target.closest('section')?.getBoundingClientRect()
   const z=T.MathUtils.clamp(zoom*Math.exp(-e.deltaY*.0015),.64,5)
   if(r){const k=span*(1-zoom/z)/r.height;tx+=(e.clientX-r.left-r.width/2)*k;ty-=(e.clientY-r.top-r.height/2)*k}
   zoom=z;dirty=true
 },{passive:false})
 const modes=Array.from(document.querySelectorAll('[data-mode]'))
 function layout(solo){
  legacySection.hidden=solo
  modes.forEach((b,i)=>b.setAttribute('aria-pressed',String(i===Number(solo))))
  resize()
 }
 modes.forEach((b,i)=>b.onclick=()=>layout(i===1))
 document.querySelectorAll('[data-yaw]').forEach(b=>b.onclick=()=>{yaw=Number(b.dataset.yaw)*Math.PI/180;dirty=true})
 $('#reset').onclick=()=>{yaw=0;zoom=1;tx=0;ty=-4.38;dirty=true}
 window.addEventListener('keydown',e=>{
   if(e.target.tagName==='SELECT')return
   if(e.code==='Space'){e.preventDefault();start(!playing)}
   if(['ArrowLeft','ArrowRight'].includes(e.code)){
     e.preventDefault();start(false);position=T.MathUtils.clamp(Math.floor(position)+(e.code==='ArrowRight'?1:-1),0,Number(seek.max));dirty=true
   }
 })
 new ResizeObserver(resize).observe($('#pc'))
 layout(innerWidth<610);setClip(0);start(playing)
 const message=$('#status')
 paint();message.hidden=true
 let last=performance.now()
 function tick(now){
    if(playing){
      const p=Math.floor(position)
      position=(position+Math.min(200,now-last)*.024*Number($('#speed').value))%(Number(seek.max)+1)
      if(Math.floor(position)!==p)dirty=true
    }
    last=now
    if(dirty)paint()
    requestAnimationFrame(tick)
 }
 requestAnimationFrame(tick)
}
init().catch(e=>{$('#status').textContent='预览加载失败 · '+e.message;console.error(e)})
