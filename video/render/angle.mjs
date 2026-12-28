// MITNC-1.0. Minimal WebGL2 subset for the pinned Three.js viewer.
// A private EGL pbuffer needs neither a window server nor a listening port.
import {createRequire} from 'node:module'
import {homedir} from 'node:os'
import {readFileSync,existsSync,readdirSync} from 'node:fs'
import {createCanvas} from '@napi-rs/canvas'
const require=createRequire(import.meta.url)
function findKoffi(){
  if(process.env.KOFFI_PATH)return process.env.KOFFI_PATH
  try{return require.resolve('koffi')}catch{
    const previous='/opt/homebrew/lib/node_modules/openclaw/node_modules/koffi'
    if(existsSync(previous))return previous
    throw Error('3D 头像需要 Koffi 2.15.1，设置 KOFFI_PATH 指向已安装的模块目录')
  }
}
function findAngle(){
  if(process.env.ANGLE_DIR)return process.env.ANGLE_DIR
  const root=homedir()+'/Library/Caches/ms-playwright'
  const candidates=existsSync(root)?readdirSync(root).filter(n=>n.startsWith('chromium_headless_shell-')).sort().reverse():[]
  for(const name of ['chromium_headless_shell-1194',...candidates]){
    const path=root+'/'+name+'/chrome-mac'
    if(['libEGL','libGLESv2','libvk_swiftshader'].every(n=>existsSync(path+'/'+n+'.dylib')))return path
  }
  throw Error('3D 头像需要 macOS ANGLE 和 SwiftShader，请设置 ANGLE_DIR')
}
const koffi=require(findKoffi()),dir=findAngle()
const egl=koffi.load(dir+'/libEGL.dylib'),gles=koffi.load(dir+'/libGLESv2.dylib')
const types={i:'int',u:'uint32_t',b:'bool',f:'float',p:'void *',s:'str',l:'intptr_t',v:'void'}
function bind(lib,name,args='',result='v'){
  return lib.func(name,types[result],Array.from(args,c=>types[c]))
}
const E=(name,args,result='i')=>bind(egl,'egl'+name,args,result)
const G=(name,args,result)=>bind(gles,'gl'+name,args,result)
function surface(w,h){
  const backend=process.env.HAJIMI_EGL==='opengl'?[0x320dn]:[0x3450n,0x3209n,0x3487n]
  const d=E('GetPlatformDisplay','upp','p')(0x3202,null,new BigInt64Array([0x3203n,...backend,0x3038n]))
  const ok=v=>{if(!v)throw Error('EGL error '+E('GetError','')().toString(16));return v}
  ok(E('Initialize','ppp')(d,null,null))
  const config=Buffer.alloc(8),count=new Int32Array(1)
  ok(E('ChooseConfig','pppip')(d,new Int32Array([0x3033,1,0x3040,64,0x3021,8,0x3024,8,0x3023,8,0x3022,8,0x3038]),config,1,count))
  ok(count[0])
  const cfg=koffi.decode(config,'void *')
  const ctx=ok(E('CreateContext','pppp','p')(d,cfg,null,new Int32Array([0x3098,3,0x3038])))
  const s=ok(E('CreatePbufferSurface','ppp','p')(d,cfg,new Int32Array([0x3057,w,0x3056,h,0x3038])))
  const current=E('MakeCurrent','pppp')
  ok(current(d,s,s,ctx))
  return ()=>{current(d,null,null,null);E('DestroySurface','pp')(d,s);E('DestroyContext','pp')(d,ctx);E('Terminate','p')(d)}
}
export function context(w,h){
  const close=surface(w,h)
  const gl={drawingBufferWidth:w,drawingBufferHeight:h,close}
  const defs=readFileSync(require.resolve('typescript/lib/lib.dom.d.ts'),'utf8')
  for(const [,name,v] of defs.matchAll(/readonly ([A-Z][A-Z0-9_]*): (0x[A-Fa-f0-9]+|[0-9]+);/g))gl[name]=Number(v)
  const string=G('GetString','u','s'),ints=G('GetIntegerv','up')
  gl.backend=string(gl.RENDERER)
  gl.getContextAttributes=()=>({alpha:true,antialias:false,premultipliedAlpha:true})
  gl.getParameter=p=>{
    if(p===gl.VERSION)return 'WebGL 2.0 '+string(p)
    const out=new Int32Array(4)
    ints(p,out)
    return p===gl.SCISSOR_BOX||p===gl.VIEWPORT?out:out[0]
  }
  const exts=string(0x1f03).split(' ')
  gl.getExtension=name=>{
    if(!exts.includes('GL_'+name))return null
    if(name==='EXT_texture_filter_anisotropic')return {MAX_TEXTURE_MAX_ANISOTROPY_EXT:0x84ff,TEXTURE_MAX_ANISOTROPY_EXT:0x84fe}
    return ['EXT_color_buffer_float','OES_texture_float_linear','EXT_color_buffer_half_float'].includes(name)?{}:null
  }
  gl.getShaderPrecisionFormat=(s,p)=>{
    const range=new Int32Array(2),n=new Int32Array(1)
    G('GetShaderPrecisionFormat','uupp')(s,p,range,n)
    return {precision:n[0],rangeMin:range[0],rangeMax:range[1]}
  }
  const signatures={
    activeTexture:'u',attachShader:'uu',bindAttribLocation:'uus',bindBuffer:'uu',bindFramebuffer:'uu',
    bindRenderbuffer:'uu',bindTexture:'uu',bindVertexArray:'u',blendColor:'ffff',blendEquation:'u',
    blendEquationSeparate:'uu',blendFunc:'uu',blendFuncSeparate:'uuuu',blitFramebuffer:'iiiiiiiiuu',
    clear:'u',clearColor:'ffff',clearDepthf:'f',clearStencil:'i',colorMask:'bbbb',compileShader:'u',
    cullFace:'u',deleteProgram:'u',deleteShader:'u',depthFunc:'u',depthMask:'b',detachShader:'uu',
    disable:'u',disableVertexAttribArray:'u',drawArrays:'uii',drawElements:'uiul',enable:'u',
    enableVertexAttribArray:'u',finish:'',flush:'',framebufferRenderbuffer:'uuuu',
    framebufferTexture2D:'uuuui',framebufferTextureLayer:'uuuii',frontFace:'u',generateMipmap:'u',
    lineWidth:'f',linkProgram:'u',polygonOffset:'ff',readPixels:'iiiiuup',renderbufferStorage:'uuii',
    renderbufferStorageMultisample:'uiuii',scissor:'iiii',stencilFunc:'uiu',stencilMask:'u',
    stencilOp:'uuu',texImage2D:'uiiiiiuup',texImage3D:'uiiiiiiuup',texParameterf:'uuf',
    texParameteri:'uui',texStorage2D:'uiuii',texStorage3D:'uiuiii',texSubImage3D:'uiiiiiiiuup',
    useProgram:'u',vertexAttribDivisor:'uu',vertexAttribIPointer:'uiuil',vertexAttribPointer:'uiubil',viewport:'iiii'
  }
  for(const [name,sig] of Object.entries(signatures))gl[name]=G(name[0].toUpperCase()+name.slice(1),sig)
  gl.clearDepth=gl.clearDepthf
  gl.getError=G('GetError','','u')
  for(const kind of ['Buffer','Framebuffer','Renderbuffer','Texture','VertexArray']){
    const gen=G('Gen'+kind+'s','ip'),del=G('Delete'+kind+'s','ip')
    gl['create'+kind]=()=>{const out=new Uint32Array(1);gen(1,out);return kind==='Framebuffer'?{id:out[0]}:out[0]}
    gl['delete'+kind]=id=>del(1,Uint32Array.of(id?.id??id))
  }
  // GL name 0 is the unbound object, represented by null in WebGL.
  for(const name of ['bindBuffer','bindFramebuffer','bindRenderbuffer','bindTexture','bindVertexArray','useProgram']){
    const fn=gl[name]
    gl[name]=(...args)=>{args[args.length-1]=args.at(-1)?.id??args.at(-1)??0;fn(...args)}
  }
  const data=G('BufferData','ulpu'),sub=G('BufferSubData','ullp')
  gl.bufferData=(target,src,usage)=>data(target,src.byteLength,src,usage)
  gl.bufferSubData=(target,start,src,offset=0,len=src.length-offset)=>{
    const part=src.subarray(offset,offset+len)
    sub(target,start,part.byteLength,part)
  }
  const draw=G('DrawBuffers','ip'),invalidate=G('InvalidateFramebuffer','uip')
  gl.drawBuffers=a=>draw(a.length,Uint32Array.from(a))
  gl.invalidateFramebuffer=(t,a)=>invalidate(t,a.length,Uint32Array.from(a))
  gl.createProgram=G('CreateProgram','','u')
  gl.createShader=G('CreateShader','u','u')
  const source=gles.func('glShaderSource','void',['uint32_t','int','const char **','void *'])
  gl.shaderSource=(id,src)=>source(id,1,[src],null)
  for(const key of ['Program','Shader']){
    const get=G('Get'+key+'iv','uup'),log=G('Get'+key+'InfoLog','uipp')
    gl['get'+key+'Parameter']=(id,k)=>{
      const out=new Int32Array(1);get(id,k,out)
      return k===gl.COMPILE_STATUS||k===gl.LINK_STATUS?!!out[0]:out[0]
    }
    gl['get'+key+'InfoLog']=id=>{
      const buf=Buffer.alloc(16384),n=new Int32Array(1)
      log(id,buf.length,n,buf);return buf.toString('utf8',0,n[0])
    }
  }
  for(const kind of ['Attrib','Uniform']){
    const active=G('GetActive'+kind,'uuipppp')
    gl['getActive'+kind]=(id,k)=>{
      const buf=Buffer.alloc(512),n=new Int32Array(1),size=new Int32Array(1),type=new Uint32Array(1)
      active(id,k,buf.length,n,size,type,buf)
      return {name:buf.toString('utf8',0,n[0]),size:size[0],type:type[0]}
    }
    gl['get'+kind+'Location']=G('Get'+kind+'Location','us','i')
  }
  for(let n=1;n<=4;n++){
    for(const [suffix,t,ArrayType] of [['f','f',Float32Array],['i','i',Int32Array],['ui','u',Uint32Array]]){
      const name=n+suffix,fn=G('Uniform'+name+'v','iip')
      gl['uniform'+name]=G('Uniform'+name,'i'+t.repeat(n))
      gl['uniform'+name+'v']=(loc,a)=>fn(loc,a.length/n,a instanceof ArrayType?a:new ArrayType(a))
    }
    const vertex=G('VertexAttrib'+n+'fv','up')
    gl['vertexAttrib'+n+'fv']=(i,a)=>vertex(i,Float32Array.from(a))
    if(n>1){
      const fn=G('UniformMatrix'+n+'fv','iibp')
      gl['uniformMatrix'+n+'fv']=(loc,transpose,a)=>fn(loc,a.length/(n*n),transpose,a instanceof Float32Array?a:new Float32Array(a))
    }
  }
  const uniformInt=gl.uniform1i
  gl.uniform1i=(loc,v)=>uniformInt(loc,Number(v))
  const pixel=G('PixelStorei','ui'),upload=G('TexSubImage2D','uiiiiiuup')
  let flip=false
  gl.pixelStorei=(k,v)=>{
    if(k===gl.UNPACK_FLIP_Y_WEBGL)flip=v
    else if(k!==gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL&&k!==gl.UNPACK_COLORSPACE_CONVERSION_WEBGL)pixel(k,Number(v))
  }
  gl.texSubImage2D=(...args)=>{
    if(args.length===9)return upload(...args)
    const [target,level,x,y,format,type,img]=args,{width,height}=img
    if(format!==gl.RGBA||type!==gl.UNSIGNED_BYTE)throw Error('Unexpected image format')
    const c=createCanvas(width,height).getContext('2d')
    if(flip)c.setTransform(1,0,0,-1,0,height)
    c.drawImage(img,0,0)
    upload(target,level,x,y,width,height,format,type,c.getImageData(0,0,width,height).data)
  }
  return gl
}
