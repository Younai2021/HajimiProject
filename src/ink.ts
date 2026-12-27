import * as T from 'three'

// A screen-space outline stays fine at full length and keeps the eye paint intact.
// Recover depth differences in model units for both straight and overhead views.
export function inkPass(renderer:T.WebGLRenderer,world:T.Scene,camera:T.OrthographicCamera,ground?:T.Scene,shadow?:(renderer:T.WebGLRenderer,scene:T.Scene)=>void){
  const target=new T.WebGLRenderTarget(1,1,{depthBuffer:true,stencilBuffer:true,samples:4})
  target.depthTexture=new T.DepthTexture(1,1,T.UnsignedInt248Type)
  target.depthTexture.format=T.DepthStencilFormat
  const quad=new T.Scene(), flat=new T.OrthographicCamera(-1,1,1,-1,0,1)
  const uniforms={
    base:{value:target.texture},zMap:{value:target.depthTexture},
    px:{value:new T.Vector2()},range:{value:camera.far-camera.near},
    stroke:{value:new T.Color('#372951')},cutoff:{value:.09},depthRatio:{value:1}
  }
  const ink=new T.ShaderMaterial({
    depthWrite:false,depthTest:false,transparent:true,premultipliedAlpha:true,uniforms,
    vertexShader:`
      varying vec2 p;
      void main(){p=uv;gl_Position=vec4(position.xy,0.,1.);}
    `,
    fragmentShader:`
      uniform sampler2D base,zMap;
      uniform float range,cutoff,depthRatio;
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
        float warm=skin(paint);
        vec4 adjacent=vec4(fold(paint,east),fold(paint,north),fold(paint,west),fold(paint,south));
        vec4 weight=1.-.998*warm*adjacent*(1.-smoothstep(vec4(.31),vec4(.61),abs(gaps)));
        // A chain, eyelash tip or rolled hem spans only a couple of
        // samples at full length. Preserve some of its lit centre.
        vec4 inked=weight*contour;
        float narrow=max(inked.x*inked.z,inked.y*inked.w);
        float outline=min(.913,dot(inked,vec4(.77)))*(1.-.52*narrow);
        float contact=dot(smoothstep(vec4(.052),vec4(.28),-gaps),weight*.127);
        float minCov=min(min(alpha4.x,alpha4.y),min(alpha4.z,alpha4.w));
        float silhouette=clamp(1.-minCov,0.,1.);
        float line=mix(clamp(outline+contact,0.,1.),1.,silhouette);
        vec3 inkColor=mix(stroke,vec3(.197,.042,.049),warm);
        vec3 tinted=mix(paint,inkColor,(.91+.046*silhouette)*line);
        float alpha=outer*.743*(1.-color.a)+color.a;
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
    const width=Math.max(1,Math.min(ratio*.908,.0104*projected/(camera.top-camera.bottom)+.096*ratio))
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
