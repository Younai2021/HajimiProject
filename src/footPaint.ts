import * as T from 'three'

// Work in the fitted shoe's rest space. The highlights follow the actual ankle
// rotation while the ribbing, folds and edge paint stay attached to the scan.
export function footPaint(knitted:boolean){
  return new T.ShaderMaterial({
    name:knitted?'月白罗纹与星链':'星辉漆皮与珠光鞋底',side:T.DoubleSide,vertexColors:true,
    uniforms:{knitted:{value:knitted}},
    vertexShader:`
      varying vec3 n,base;
      varying vec2 stitch;
      void main(){
        n=normalMatrix*normal;
        base=color;
        stitch=uv;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }
    `,
    fragmentShader:`
      varying vec3 n,base;
      varying vec2 stitch;
      uniform bool knitted;
      void main(){
        vec3 N=n*inversesqrt(max(dot(n,n),1e-10));
        // The left and right donor pieces use opposite winding.
        if(N.z<0.)N=-N;
        vec3 sun=normalize(vec3(-.41,.78,.62));
        float incidence=dot(N,sun);
        float gloss=dot(N,normalize(sun+vec3(0.,0.,1.)));
        float edge=pow(1.-clamp(N.z,0.,1.),3.);
        float gold=smoothstep(.04,.21,base.r-base.b);
        float fabric=knitted?smoothstep(.38,.69,base.g)*(1.-gold):0.;
        float leather=(1.-gold)*(1.-smoothstep(.23,.49,base.b));
        float opal=knitted?0.:1.-smoothstep(.127,.157,stitch.y);
        float halfshade=.56*(1.-smoothstep(-.22,.14,incidence))+.44*(1.-smoothstep(-.04,.90,incidence));
        vec3 c=base*(1.-halfshade*vec3(.27,.30,.19));
        c=mix(c,vec3(.99,.924,1.),fabric*.31*smoothstep(.56,.97,gloss));
        float rib=stitch.x*201.06193+stitch.y*7.;
        float thread=sin(rib)*smoothstep(.71,.87,stitch.y)*(1.-smoothstep(1.2,3.0,fwidth(rib)));
        c+=fabric*(.024*thread+.031*edge);
        float point=smoothstep(.978,.999,gloss);
        float strip=smoothstep(.872,.99,gloss);
        float flank=smoothstep(.974,.999,dot(N,normalize(vec3(.72,.36,.6))));
        c+=leather*(knitted?.45:1.)*(vec3(.045,.032,.086)*strip
          +vec3(.19,.17,.285)*point+vec3(.13,.095,.17)*flank+vec3(.065,.041,.118)*edge);
        c+=vec3(.22,.15,.076)*gold*strip;
        c+=opal*(vec3(.16,.21,.24)*pow(max(0.,dot(N,normalize(vec3(-.38,.09,.96)))),28.)
                 +vec3(.125,.065,.14)*edge);
        gl_FragColor=vec4(c,1.);
        #include <colorspace_fragment>
      }
    `
  })
}
