import * as T from 'three'
import {renderStyle,type RenderStyle} from './renderStyle'

// A screen-space outline stays fine at full length and keeps the eye paint intact.
// Recover depth differences in model units for both straight and overhead views.
export function inkPass(renderer:T.WebGLRenderer,world:T.Scene,camera:T.OrthographicCamera,ground?:T.Scene,
  shadow?:(renderer:T.WebGLRenderer,scene:T.Scene)=>void,style:RenderStyle=renderStyle()){
  const target=new T.WebGLRenderTarget(1,1,{depthBuffer:true,stencilBuffer:true,samples:4})
  target.depthTexture=new T.DepthTexture(1,1,T.UnsignedInt248Type)
  target.depthTexture.format=T.DepthStencilFormat
  const quad=new T.Scene(), flat=new T.OrthographicCamera(-1,1,1,-1,0,1)
  const uniforms={
    base:{value:target.texture},zMap:{value:target.depthTexture},
    px:{value:new T.Vector2()},range:{value:camera.far-camera.near},
    stroke:{value:new T.Color('#372951')},cutoff:{value:.09},depthRatio:{value:1},
    inkGain:{value:1},distant:{value:0},economy:style.uniforms.economy,nightLight:style.uniforms.nightLight
  }
  const ink=new T.ShaderMaterial({
    depthWrite:false,depthTest:false,transparent:true,premultipliedAlpha:true,uniforms,
    vertexShader:`
      varying vec2 p;
      void main(){p=uv;gl_Position=vec4(position.xy,0.,1.);}
    `,
    fragmentShader:`
      uniform sampler2D base,zMap;
      uniform float range,cutoff,depthRatio,inkGain,distant,nightLight;
      uniform bool economy;
      uniform vec2 px;
      uniform vec3 stroke;
      varying vec2 p;
      float z(vec2 off){
        float d=texture2D(zMap,p+px*off).x;
        return d/mix(depthRatio,1.,d);
      }
      float skin(vec3 c){
        return smoothstep(.49,.83,c.r)*smoothstep(.04,.179,c.r-c.g)
          *smoothstep(-.056,.039,c.g-c.b);
      }
      float fold(vec3 rgb,vec4 sampleColor){
        vec3 other=sampleColor.rgb/max(sampleColor.a,.001);
        float near=skin(other)*smoothstep(.86,.99,sampleColor.a);
        return near*(1.-smoothstep(.08,.36,length(rgb-other)));
      }
      void main(){
        vec4 color=texture2D(base,p);
        // Multisample depth resolves to one sample per pixel. Use the resolved
        // coverage, rather than a binary depth edge, for the outer ink stroke.
        vec4 east=texture2D(base,p+vec2(px.x,0.)),north=texture2D(base,p+vec2(0.,px.y));
        vec4 west=texture2D(base,p-vec2(px.x,0.)),south=texture2D(base,p-vec2(0.,px.y));
        vec4 alpha4=vec4(east.a,north.a,west.a,south.a);
        float outer=max(max(alpha4.x,alpha4.y),max(alpha4.z,alpha4.w));
        if(color.a<.001 && outer<.001)discard;
        float d=z(vec2(0.));
        vec4 sampleZ=vec4(z(vec2(1.,0.)),z(vec2(0.,1.)),z(vec2(-1.,0.)),z(vec2(0.,-1.)));
        vec4 gaps=(sampleZ-d)*range;
        vec4 contour=smoothstep(vec4(cutoff*.54),vec4(cutoff*1.52),gaps);
        vec3 paint=color.rgb/max(color.a,.001);
        // A crease on a continuous skin surface needs a warm half-tone.
        // Retain the opaque edge against hair, clothing or the sky.
        vec4 around=east+north+west+south;
        vec3 local=mix(around.rgb/max(around.a,.001),paint,smoothstep(.0,.58,color.a));
        float warm=skin(local);
        float hair=smoothstep(.07,.29,local.b-local.g)*smoothstep(.09,.33,local.b);
        float gilt=smoothstep(.14,.52,local.r-local.b)*smoothstep(.05,.31,local.g-local.b);
        vec4 adjacent=vec4(fold(paint,east),fold(paint,north),fold(paint,west),fold(paint,south));
        vec4 weight=1.-.998*warm*adjacent*(1.-smoothstep(vec4(.31),vec4(.61),abs(gaps)));
        // A chain, eyelash tip or rolled hem spans only a couple of
        // samples at full length. Preserve some of its lit centre.
        vec4 inked=weight*contour;
        float narrow=max(inked.x*inked.z,inked.y*inked.w);
        float outline=dot(inked,vec4(.71));
        if(!economy){
          // Give oblique steps fractional coverage without blurring the
          // painted face. Suppress diagonal ink across smooth skin folds.
          vec4 corners=vec4(z(vec2(1.,1.)),z(vec2(-1.,1.)),z(vec2(-1.,-1.)),z(vec2(1.,-1.)));
          vec4 diagonal=smoothstep(vec4(.87*cutoff),vec4(2.03*cutoff),(corners-d)*range);
          vec4 gate=min(weight,weight.yzwx);
          outline=.58*outline+dot(diagonal*gate,vec4(.184));
        }
        outline=min(.948,outline)*(1.-(.49+.23*distant)*narrow);
        float contact=dot(smoothstep(vec4(.052),vec4(.28),-gaps),weight*.106);
        float minCov=min(min(alpha4.x,alpha4.y),min(alpha4.z,alpha4.w));
        float silhouette=clamp(1.-minCov,0.,1.);
        float line=mix(clamp(outline+contact,0.,1.),1.,silhouette);
        vec3 inkColor=mix(stroke,vec3(.177,.039,.049),warm);
        inkColor=mix(inkColor,local*vec3(.143,.101,.23),.63*hair);
        inkColor=mix(inkColor,vec3(.244,.112,.073),gilt*.68);
        inkColor+=nightLight*vec3(.012,.013,.04);
        float fine=clamp(.29*gilt+.083*hair+.09*warm,.0,.32);
        float density=inkGain*(1.-fine)*(1.-distant*(.16+.17*narrow));
        vec3 tinted=mix(paint,inkColor,min(.976,(.894+.058*silhouette)*line*density));
        float coverage=mix(outer,.25*dot(alpha4,vec4(1.)),.22+.21*distant);
        float alpha=coverage*min(.92,.723*density)*(1.-color.a)+color.a;
        tinted=mix(inkColor,tinted,color.a/max(alpha,.001));
        gl_FragColor=vec4(tinted,alpha);
        #include <colorspace_fragment>
        gl_FragColor.rgb*=gl_FragColor.a;
      }
    `
  })
  quad.add(new T.Mesh(new T.PlaneGeometry(2,2),ink))
  return (showGround=true,sheet?:{height:number,ratio:number})=>{
    const w=renderer.domElement.width,h=renderer.domElement.height
    if(w!==target.width||h!==target.height)target.setSize(w,h)
    const ratio=sheet?.ratio??renderer.getPixelRatio(),projected=sheet?.height??h
    const span=camera.top-camera.bottom
    const distant=T.MathUtils.smoothstep(span,4.5,16)
    const width=Math.max(1,Math.min(ratio*.908,.0104*projected/span+.096*ratio)*style.ink)
    uniforms.inkGain.value=style.ink
    uniforms.distant.value=distant
    uniforms.px.value.set(width/w,width/h)
    uniforms.cutoff.value=Math.max(.05,(camera.top-camera.bottom)*width/projected*5.4)
    const m=camera.projectionMatrix.elements
    uniforms.depthRatio.value=(m[15]-m[11]*camera.far)/(m[15]-m[11]*camera.near)
    shadow?.(renderer,world)
    renderer.setRenderTarget(target)
    renderer.render(world,camera)
    renderer.setRenderTarget(null)
    const clear=renderer.autoClear
    if(ground&&showGround&&ground.visible){
      renderer.render(ground,camera)
      renderer.autoClear=false
    }
    renderer.render(quad,flat)
    renderer.autoClear=clear
  }
}
