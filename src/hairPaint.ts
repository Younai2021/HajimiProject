import * as T from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { mesh } from './geometry'
import {renderStyle,type RenderStyle} from './renderStyle'

// Highlights follow the surface rather than the camera. A very thin edge
// survives at portrait scale, and fades when a lock is only a few pixels wide.
export function paint(flow:boolean,veiled=false,style:RenderStyle=renderStyle()) {
  return new T.ShaderMaterial({
    side:veiled?T.FrontSide:T.DoubleSide, vertexColors:true,
    // Draw the closed fringe once after the face. Local alpha must not
    // move the entire head of hair into the transparent render queue.
    blending:veiled?T.CustomBlending:T.NormalBlending,
    blendSrc:T.SrcAlphaFactor,blendDst:T.OneMinusSrcAlphaFactor,
    blendSrcAlpha:T.OneFactor,blendDstAlpha:T.OneMinusSrcAlphaFactor,
    defines: flow ? { LONG_LOCKS: 1 } : veiled ? { LASH_VEIL: 1 } : {},
    uniforms: {...style.uniforms,swing:{value:new T.Vector4()},idle:{value:0}},
    vertexShader:`
      attribute vec3 springOffset;
      varying vec3 base, local,axis;
      varying vec2 lock;
      #ifdef LASH_VEIL
      attribute float coverage;
      varying float opacity;
      #endif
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
        axis=normalize(vec3(normalMatrix[0].z,normalMatrix[1].z,normalMatrix[2].z));
        #ifdef LASH_VEIL
        // Turn off the see-through effect when the side of the head
        // faces us and the lash no longer lines up with this patch.
        float facing=axis.z;
        opacity=mix(1.,coverage,smoothstep(.798,.973,facing));
        #endif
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
      varying vec3 base, local,axis;
      uniform vec4 toon;
      uniform float nightLight,starLight;
      uniform bool economy,celBands;
      varying vec2 lock;
      #ifdef LASH_VEIL
      varying float opacity;
      #endif
      #ifndef LONG_LOCKS
      varying vec4 marks;
      #endif
      float stroke(float d,float width) {
        float feather=max(fwidth(d),.0005);
        return 1.-smoothstep(width-.5*feather,width+.5*feather,d);
      }
      #ifdef LONG_LOCKS
      // Keep the star centres on the unbent strand. Only their intensity
      // varies with the head angle. Fade the rays below their sampling size.
      float dust(vec2 coord,float width){
        vec2 id=floor(coord);
        vec3 h=fract(vec3(id.xyx)*vec3(.1031,.1030,.0973));
        h+=dot(h,h.yzx+33.33);
        vec3 seed=fract((h.xxy+h.yzz)*h.zyx);
        vec2 delta=abs(fract(coord)-.18-.64*seed.xy);
        float r=length(delta);
        float thin=min(delta.x,delta.y),farEnd=max(delta.x,delta.y);
        float aa=max(.004,width*.49);
        float crossStar=(1.-smoothstep(.011-aa,.018+aa,thin))*
                        (1.-smoothstep(.0,.147,farEnd))*smoothstep(.81,.95,seed.z);
        float point=1.-smoothstep(.018-aa,.038+aa,r);
        float glimmer=.69+.31*cos(17.*seed.y+5.*axis.x+2.*axis.z);
        return max(crossStar,point)*smoothstep(.24,.52,seed.z)*glimmer*
               (1.-smoothstep(.044,.132,width));
      }
      #endif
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
        // Split the wide ribbons into a few finer fibres. They converge
        // with the tip of each lock and fade out at subpixel scale.
        float taper=sin(9.1*t+phase);
        float fibre=w+.119*taper+.057*cos(14.*t+phase);
        float splitLight=stroke(abs(fibre+.59-.091*wave),.024)*(.5+.44*taper)
                        +stroke(abs(fibre-.17+.11*wave),.016)*catchLight;
        float splitShade=stroke(abs(fibre+.15-.136*sweep),.012+.032*turn)
                        +stroke(abs(fibre-.663),.027)*point;
        c=mix(c,shadow,.26*splitShade*weight*(1.-cap));
        c=mix(c,mix(vec3(.73,.814,1.),reflection,warm),.27*splitLight*weight*(1.-cap));
        // From the side the UV seam may face the camera. Pull the line
        // back there so a fine contour cannot turn into a black stripe.
        float width=fwidth(w);
        float rim=clamp(width*1.13,mix(.016,.003,freeLock),.24);
        float ink=stroke(edge,rim)*smoothstep(.045,.25,t);
        float line=mix(.86,.296+.446*smoothstep(.004,.057,width),freeLock);
        c=mix(c,vec3(.038,.023,.105),line*ink);
        if(!economy){
          // A broad reflected plane and a finer broken edge travel at
          // different speeds, following the existing curls and partings.
          float strand=flow+.21*wave-.16*axis.x;
          float arc=y+1.47+.245*strand-.51*cos(2.61*x+.41*local.z)+.28*axis.y;
          float flash=(1.-smoothstep(.012,.24,abs(arc)))*smoothstep(.27,.80,turn);
          float silk=stroke(abs(strand-.37),.038+.068*point)*catchLight;
          vec3 low=mix(vec3(.214,.242,.764),vec3(.758,.236,.904),tips);
          c=mix(c,low,.19*freeLock*toon.w*weight);
          c=mix(c,vec3(.575,.869,1.),min(1.,(.48*flash+.45*silk)*weight*toon.w*freeLock));
          // A broken, view-dependent glint tracks the bend of the front
          // locks. Keep the face-framing roots and the back layers quiet.
          float front=smoothstep(.22,.59,local.z)*smoothstep(.74,1.31,-y);
          float bendLight=y+1.85-.15*flow+.11*axis.y+.055*cos(6.*w);
          float ribbon=stroke(abs(bendLight),.163)*(.4+.6*catchLight);
          float thread=stroke(abs(strand+.385),.044)*smoothstep(.44,.97,turn);
          float bright=front*weight*toon.w*(.31*ribbon+.33*thread);
          c=mix(c,mix(vec3(.59,.85,1.),vec3(1.,.71,1.),smoothstep(1.89,2.92,-y)),bright);
          vec2 coord=vec2(local.x+.35*local.z+.109*y,y-.106*local.x)*3.46;
          float stars=dust(coord,length(fwidth(coord)));
          float sky=freeLock*smoothstep(.44,1.69,-y)*(1.-.64*cover);
          c=mix(c,vec3(1.,.963,1.),min(1.,stars*sky*starLight*weight));
        }
        #elif defined(LASH_VEIL)
        // Signed distances on the recovered temple, in head space. Let
        // each line taper independently as the two locks peel apart.
        float outer=stroke(abs(marks.x),abs(marks.z))*marks.w;
        float inner=stroke(abs(marks.y),.00265)*smoothstep(.035,.33,y)
          *(1.-smoothstep(.854,1.032,y));
        vec3 ink=mix(vec3(.069,.049,.178),vec3(.032,.03,.102),smoothstep(.13,.97,y));
        c=mix(c,ink,.72*outer+.60*inner);
        float shine=stroke(abs(marks.x+.043),.005)*marks.w
          *smoothstep(.28,.67,y)*(1.-smoothstep(.71,.951,y));
        c=mix(c,vec3(.68,.729,.998),.186*shine);
        // A broken, cool reflection follows the arc across the fringe.
        // The wide middle scallop narrows towards the temples.
        float u=abs(x);
        float mask=smoothstep(.28,.59,local.z)*(1.-smoothstep(.62,.874,u));
        float valley=y-.521-.152*smoothstep(.04,.59,u);
        float comb=u-(.19+u*.58)*valley+.012*sin(13.*x-5.*y);
        float fork=abs(fract(comb*7.81+.5+.095*sin(27.*comb))-.5);
        float notch=abs(fract(comb*19.3+.21)-.5);
        float scallop=valley+.022*cos(24.*comb)-.046*fork+.035*notch;
        float taper=1.-smoothstep(.08,.44,fork);
        float glint=stroke(abs(scallop),.009+.067*taper)*smoothstep(.04,.66,taper);
        float feather=stroke(abs(scallop-.024),.031)*smoothstep(.14,.46,notch)*taper;
        vec3 frost=mix(vec3(.584,.834,1.),vec3(.933,.749,1.),smoothstep(.316,.724,u));
        c=mix(c,frost,mask*(.49*glint+.22*feather));
        // Keep the fine ends in object space. The underlying fringe owns
        // the silhouette and the lash coverage at every viewing angle.
        float strand=u+.29*(y-.45)*(y-.45)+.021*x;
        float ends=smoothstep(-.18,.24,y)*(1.-smoothstep(.62,1.03,y));
        float fine=stroke(abs(strand-.244+.046*y),.0023)
                   +stroke(abs(strand-.37-.015*sin(y*6.)),.0039);
        float temple=u+.431*(y-.066)*(y-.066)+.021*sin(5.*y);
        float fall=smoothstep(-.565,-.282,y)*(1.-smoothstep(.29,.68,y))
                   *smoothstep(.17,.42,local.z);
        float side=stroke(abs(temple-.696),.0036)+stroke(abs(temple-.77),.0021);
        c=mix(c,ink,.36*fine*ends*mask+.34*side*fall);
        c=mix(c,vec3(.723,.682,1.),.18*stroke(abs(temple-.714),.009)*fall);
        float arc=valley+.052*axis.y-.068*x*axis.x+.025*cos(19.*comb);
        float band=stroke(abs(arc-.019),.013+.012*taper);
        float streak=stroke(abs(strand-.197+.047*axis.x),.012)*ends;
        c=mix(c,vec3(.798,.923,1.),toon.w*mask*(.35*band*taper+.23*streak));
        c=mix(c,vec3(.477,.331,.813),.12*toon.w*fall*(1.-side));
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
        // Compute a local geometric normal from the continuous rest
        // surface. It also works on the duplicated UV edges of the locks.
        vec3 n=cross(dFdx(local),dFdy(local));
        n*=inversesqrt(max(dot(n,n),1e-21));
        float slope=abs(dot(n,axis));
        float halo=pow(max(0.,1.-slope),2.)*smoothstep(.083,.44,c.b);
        vec3 edgeLight=mix(vec3(.922,.761,1.),vec3(.518,.825,1.),smoothstep(-.28,.22,x));
        if(celBands){
          // Group the original painted values into shadow, midtone and
          // light. Keep the transitions at least a screen pixel wide.
          float value=dot(c,vec3(.25,.55,.20));
          float aa=.012+.67*fwidth(value);
          float mid=smoothstep(.293-aa,.293+aa,value);
          float high=smoothstep(.497-aa,.497+aa,value);
          c*=.716+.242*mid+.138*high;
        }
        c*=mix(vec3(1.),vec3(.749,.798,1.034),nightLight);
        c=mix(c,edgeLight,halo*toon.z*(.49+.28*nightLight));
        gl_FragColor=vec4(c,1.);
        #ifdef LASH_VEIL
        gl_FragColor.a=opacity;
        #endif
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
