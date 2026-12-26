import * as T from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { mesh } from './geometry'

// Highlights follow the surface rather than the camera. A very thin edge
// survives at portrait scale, and fades when a lock is only a few pixels wide.
export function paint(flow:boolean) {
  return new T.ShaderMaterial({
    side:T.DoubleSide, vertexColors:true,
    defines: flow ? { LONG_LOCKS: 1 } : {},
    uniforms: {swing:{value:new T.Vector4()},idle:{value:0}},
    vertexShader:`
      attribute vec3 springOffset;
      varying vec3 base, local;
      varying vec2 lock;
      #ifdef LONG_LOCKS
      #include <skinning_pars_vertex>
      uniform vec4 swing;
      uniform float idle;
      #else
      attribute vec4 pen;
      varying vec4 marks;
      #endif
      void main(){
        base=color; local=position; lock=uv;
        vec3 p=position;
        #ifdef LONG_LOCKS
        // A travelling bend follows a step from the shoulder to the tips.
        // Apply the same displacement to adjacent lock edges. Keep roots,
        // the ornaments and the eye-framing sections on their rigid joint.
        float fall=max(0.,-p.y-.48);
        float back=1.-smoothstep(-.34,.24,p.z);
        float freeEnd=max(smoothstep(0.,4.46,fall),.67*smoothstep(1.65,3.72,abs(p.x)));
        float w=back*freeEnd;
        float phase=swing.y-.53*fall-.18*abs(p.x);
        float breeze=1.64*swing.x-.87*fall+.47*p.x+.39*p.z;
        float trail=swing.z*sin(phase);
        float lift=swing.z*(.55+.45*cos(2.*phase));
        p.x+=w*(.052*idle*sin(breeze)+.091*trail+.13*swing.w);
        p.y+=w*(.023*idle*cos(breeze*1.5)+.068*lift-.018*p.x*trail);
        // Forward motion trails the loose ends behind the returning cuffs.
        p.z-=w*(.041*idle*cos(breeze)+.262*swing.z+.093*lift+.026*p.x*trail);
        float curl=(1.-back)*smoothstep(.59,2.15,fall);
        p.x+=curl*(.014*idle*sin(breeze)+.026*trail);
        p.z+=curl*(.019*lift+.013*idle*(1.+cos(breeze)));
        // The free back curls follow the step later than the shoulder,
        // with opposite sides rising at different points of the stride.
        float ends=swing.z*smoothstep(1.48,2.38,-p.z)*smoothstep(1.35,4.32,fall);
        float ripple=phase-.62+.26*p.x;
        p.x+=.162*ends*sin(ripple);
        p.y+=.084*ends*sin(2.*ripple-.66);
        p.z+=.082*ends*cos(ripple);
        // The Blender head and hair groups share one continuous weight ramp.
        // Apply it after the local bends, before transforming to view space.
        vec3 transformed=p;
        #include <skinbase_vertex>
        #include <skinning_vertex>
        p=transformed;
        #else
        // Keep the ink attached to the moving fringe.
        marks=pen;
        #endif
        p+=springOffset;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
      }
    `,
    fragmentShader:`
      varying vec3 base, local;
      varying vec2 lock;
      #ifndef LONG_LOCKS
      varying vec4 marks;
      #endif
      float stroke(float d,float width) {
        float feather=max(fwidth(d),.0005);
        return 1.-smoothstep(width-.5*feather,width+.5*feather,d);
      }
      void main(){
        float x=local.x, y=local.y, t=mod(lock.y,2.);
        float w=lock.x, edge=1.-abs(w);
        vec3 c=base;
        #ifdef LONG_LOCKS
        float light=clamp(.38+.55*edge+.12*w,0.,1.);
        float brush=w+.103*sin(7.*t+2.5*x);
        float streak=stroke(abs(brush-.58),.022)*.121
                    +stroke(abs(brush+.44),.071)*.097;
        float cap=step(1.5,lock.y);
        float tooth=abs(fract(1.91*w+2.6*abs(x))-.5);
        float spine=.437+.383*x*x+.061*abs(w)+.085*tooth;
        float crest=stroke(abs(y-spine+.041*cos(25.*x)),.098*(1.-1.17*tooth));
        crest*=smoothstep(.025,.15,abs(x))*smoothstep(.006,.19,edge);
        float blade=brush+.171*sin(5.*t+.41*x);
        float gleam=stroke(abs(blade-.285),.018)*.24
                   +stroke(abs(blade-.13),.091)*.132
                   +stroke(abs(blade+.33),.18)*.115;
        float spark=stroke(abs(y+1.055-.44*sin(abs(x)*4.)+.24*w+.082*tooth),
          .163*edge*edge);
        float stream=stroke(abs(y+2.918-.566*cos(x*3.8)-.71*w+.11*tooth),
          .156*edge*edge);
        float gloss=gleam*smoothstep(-.2,1.4,-y);
        // Retain the crest above the nape and the recessed cap underneath it.
        float warmth=.5+.48*cos(abs(x)*5.7-.76*y+1.2*w);
        vec3 sheen=mix(vec3(.486,.715,1.),vec3(.989,.573,.967),warmth);
        sheen=mix(sheen,vec3(.632,.733,1.),smoothstep(-.13,.44,y));
        float spec=light*(.56*streak+.637*crest+.273*spark+.31*stream+.804*gloss);
        spec*=1.-.8*cap*smoothstep(.09,.23,-y);
        float shade=stroke(abs(blade+.682),.032)*.34+stroke(abs(blade-.735),.051)*.23;
        shade*=smoothstep(-.15,1.28,-y);
        vec3 scalp=mix(c,vec3(.157,.122,.48),shade*(1.-cap));
        scalp=mix(scalp,sheen,min(.86,spec));

        // A tapered shadow marks a second, finer lock within the broad wave.
        // Its parting and the two groups of highlights split at different
        // points. Keep the stroke profile independent of the camera angle.
        float phase=.55*abs(x)-.88*local.z+1.37*smoothstep(-.28,.28,x);
        float wave=sin(7.3*t+.75*phase);
        float flow=w+.177*wave+.122*cos(10.7*t-.67*phase);
        float part=flow+.264+.208*sin(5.27*t+1.6*phase);
        float swing=sin(12.6*t+.975*phase);
        float turn=smoothstep(-.49,.79,swing);
        float catchLight=smoothstep(-.71,.95,cos(13.31*t+1.7*phase));
        float weight=smoothstep(.021,.195,edge)*(1.-smoothstep(.17,.62,fwidth(w)));
        float gap=stroke(abs(part),.023+.138*turn)*(.11+.31*turn);
        gap+=stroke(abs(flow-.581+.241*wave),.015+.078*catchLight)*(.11+.22*catchLight);
        gap+=stroke(abs(part+.394+.097*wave),.016)*.36*catchLight;
        vec3 shadow=mix(vec3(.039,.038,.179),vec3(.326,.095,.542),smoothstep(1.94,4.45,-y));
        vec3 lengths=mix(c,shadow,gap*weight*.819);

        // The tip of a brush stroke crosses the curl on a diagonal. Fork it
        // once, leaving a narrow sliver of the undertone between the points.
        float sweep=cos(7.43*t+.863*phase);
        float bend=w+.55*sweep+.127*wave;
        float point=max(0.,1.-abs(sin(9.56*t-1.5*phase)));
        float rose=stroke(abs(bend),.021+.354*point)*smoothstep(.005,.235,point);
        float split=stroke(abs(bend+.132+.421*point+.1*wave),.084*point)*smoothstep(.05,.42,point);
        float ray=stroke(abs(part+.108+.077*catchLight),.021+.152*catchLight)*catchLight;
        float ref=stroke(abs(flow+.627-.266*turn),.009+.075*turn)*turn;
        float trace=stroke(abs(part+.062),.006+.012*turn)*.38*turn
                   +stroke(abs(flow-.428+.024*wave),.013+.012*point)*.376*catchLight;
        float tips=smoothstep(2.76,4.2,-y+.286*w);
        float warm=smoothstep(.54,1.48,-y);
        float shoulder=smoothstep(.19,.96,-y)*(1.-smoothstep(1.59,2.58,-y));
        float flush=smoothstep(-1.,1.,x);
        float blush=(.298+.191*shoulder*flush+.139*tips)*rose+.31*split;
        lengths=mix(lengths,vec3(.921,.366,.991),blush*weight*warm);
        vec3 blue=mix(vec3(.327,.559,.982),vec3(.561,.372,.986),tips);
        lengths=mix(lengths,blue,(.483*ray+.312*ref)*weight);
        float nick=stroke(abs(y+1.35-.68*wave+.093*w+.109*tooth),.068*edge);
        float glow=stroke(abs(y+2.84+.49*cos(3.2*t+phase)+.18*w+.11*tooth),.126*edge);
        vec3 reflection=mix(vec3(.341,.68,1.),vec3(.956,.532,.985),
          smoothstep(-.64,.78,sin(6.26*t+1.44*phase)));
        lengths=mix(lengths,reflection,trace*weight);
        lengths=mix(lengths,vec3(.514,.736,1.),(.273*nick*catchLight+.31*glow*turn)*light);
        // Behind the clavicle only the outermost filaments catch light.
        // Quiet the broad veil where it meets the darker sleeve lining.
        float cover=smoothstep(.23,.57,-local.z)*(1.-smoothstep(.92,1.45,abs(x)));
        lengths=mix(lengths,c,.667*cover*smoothstep(.86,1.478,-y));
        float freeLock=(1.-cap)*smoothstep(.035,.455,-y);
        c=mix(scalp,lengths,freeLock);
        // From the side the UV seam may face the camera. Pull the line
        // back there so a fine contour cannot turn into a black stripe.
        float width=fwidth(w);
        float rim=clamp(width*1.13,mix(.016,.003,freeLock),.24);
        float ink=stroke(edge,rim)*smoothstep(.045,.25,t);
        float line=mix(.86,.296+.446*smoothstep(.004,.057,width),freeLock);
        c=mix(c,vec3(.038,.023,.105),line*ink);
        #else
        // Distance to the drawn edge and the shadow break are measured on
        // the lock, independent of perspective and of the magnification.
        float front=smoothstep(-.13,.25,marks.z);
        float temple=smoothstep(1.36,1.59,marks.w);
        float fine=1.-smoothstep(.61,.9,marks.w);
        float py=568.-320.*y;
        float phase=3.87*marks.w+1.26*smoothstep(-.21,.18,x);
        float bend=w+.132*sin(8.*t+phase)+.048*sin(11.*t+3.2*w);
        float shade=(1.-smoothstep(-.7,.4,marks.y))*.209;
        float facet=stroke(abs(bend+.428),.053+.043*sin(12.*t+phase))
          *smoothstep(416.,536.,py)*(1.-smoothstep(605.,708.,py));
        float tint=smoothstep(418.,614.,py);
        float nick=stroke(abs(bend+.262),max(.002,.013+.021*sin(14.*t)))
          *(1.-smoothstep(0.,105.,abs(py-584.)));
        float lifted=stroke(abs(w+.46+.171*cos(9.*t+phase)),.025)
          *(1.-smoothstep(3.,65.,abs(py-295.)));
        float radius=320.*abs(x);
        float direction=radius/max(6.,py-248.);
        float sprig=py-294.-11.3*sin(radius*.081)-5.1*cos(radius*.26+1.7);
        float fan=stroke(abs(sprig),13.+5.*cos(11.*direction))*smoothstep(259.,279.,py)
          *(1.-smoothstep(55.,92.,radius));
        vec3 shadow=mix(vec3(.094,.076,.306),vec3(.283,.107,.342),tint);
        c=mix(c,shadow,front*(shade+.162*facet+.183*nick+.115*lifted+.113*fan)*(1.-.66*fine));
        float lobe=.5+.5*cos(7.3*t+phase);
        float glaze=.116*stroke(abs(bend-.46+.059*sin(9.*t)),.026+.051*lobe)
          *smoothstep(.16,.38,t)*(1.-smoothstep(.57,.76,t));
        // Short, offset strokes on the returning edges of the cheek locks.
        float cheeks=py-669.;
        float blade=w-.097+.0023*cheeks-.068*cos(9.1*t+.46);
        float shine=1.-smoothstep(4.,39.,abs(cheeks));
        float blush=.263*stroke(abs(blade),.067*shine)
                    +.339*stroke(abs(blade-.073),.018*shine)
                    +.201*stroke(abs(blade+.135),.015*shine);
        blush*=temple*shine;
        float rimLight=stroke(abs(bend+.881),.064)*.381*temple
          *smoothstep(217.,262.,py)*(1.-smoothstep(337.,413.,py));
        c=mix(c,mix(vec3(.682,.746,1.),vec3(.997,.731,.927),tint),
          (glaze+blush+rimLight)*front*(1.-.54*fine));
        float width=abs(marks.z)*(.84+.18*cos(t*14.5+phase)+.126*w);
        float ink=stroke(marks.x,max(width,.807*fwidth(marks.x)));
        ink*=smoothstep(.013,.084,t);
        vec3 line=mix(vec3(.039,.03,.118),vec3(.139,.045,.168),tint);
        c=mix(c,line,ink*(.914-.113*fine));
        #endif
        gl_FragColor=vec4(c,1.);
        #include <colorspace_fragment>
      }
    `
  })
}

// All vertices in one batch are authored in the same joint's local space.
export function mergeLocks(parent:T.Object3D,parts:T.BufferGeometry[],flow=false) {
  const geo=mergeGeometries(parts)
  const material=paint(flow)
  const locks=mesh(parent,geo,material)
  locks.name=flow?'长发与发梢':'交叠刘海与贴脸发束'
  if(flow){
    let end=0
    locks.userData.ranges=parts.map(g=>{
      const start=end
      end+=g.getAttribute('position').count
      return [start,end,g.name]
    })
  }
  parts.forEach(g=>g.dispose())
  return (time:number,cycle:number,amount:number,lag:number,live:boolean)=>{
    material.uniforms.swing.value.set(time,cycle,amount,lag)
    material.uniforms.idle.value=Number(live)
  }
}
