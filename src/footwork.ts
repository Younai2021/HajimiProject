import type {Behavior} from './companion'

// Ground offsets in PC units (140 mm per unit). Pitch rolls around the
// front contact patch, lift clears it. Only a lifted foot may change x/z.
export type Foot={x:number,z:number,yaw:number,pitch:number,lift:number}
export type Footwork={left:Foot,right:Foot,support:number}
const flat:Foot={x:0,z:0,yaw:0,pitch:0,lift:0}
const home:Footwork={left:flat,right:flat,support:0}
const {abs,min,max,sign,sin,PI}=Math
const mix=(a:number,b:number,t:number)=>a+(b-a)*t
function smooth(t:number){
  const u=min(1,max(0,t))
  return u*u*(3-2*u)
}
function swing(from:Foot,to:Foot,u:number,clearance:number,pitch:number,side:number):Foot{
  if(u<=0&&pitch===from.pitch)return from
  if(u>=1&&pitch===to.pitch)return to
  const t=smooth(u),arc=from===to||t===1?0:sin(PI*t)
  return {
    x:mix(from.x,to.x,t)+side*.04*arc,z:mix(from.z,to.z,t),
    yaw:mix(from.yaw,to.yaw,t),pitch,
    lift:from.lift*(1-t)+clearance*arc
  }
}

// One foot at a time. Move weight onto the other leg before toe-off,
// then keep it there until the sole has finished rolling down.
export function footwork(random:()=>number){
  let feet=home,exiting:{from:Footwork,first:boolean,time:number}|undefined
  let elapsed=0,heelRest=6+7*random(),stepRest=0
  let recent=0,committed=0
  let move:{side:number,from:Foot,to:Foot,span:number,roll:number,height:number}|undefined
  function step(dt:number,pace:number,range:number,load:number,target:number,b:Behavior|undefined,release:number,authored=false){
    if(release||exiting){
      if(!exiting){
        const first=feet.left.lift+feet.left.pitch>feet.right.lift+feet.right.pitch||(!feet.support&&load<0)
        exiting={from:feet,first,time:0}
      }
      exiting.time+=dt
      move=undefined
      // Finish an interrupted swing first, then close the stance. Do not
      // interpolate both planted boots across the ground on tab changes.
      const {from:{left,right,support},first,time}=exiting
      const close=(foot:Foot,start:number)=>{
        if(foot===flat)return flat
        const t=(time-start)/.235
        if(t<=0)return foot
        if(t>=1)return flat
        const displaced=foot.x||foot.z||foot.lift
        return swing(foot,flat,t,displaced?.064:0,foot.pitch*(1-smooth(t)),0)
      }
      feet={left:close(left,first?0:.235),right:close(right,first?.235:0),
        support:support*(1-smooth(time/.25))}
      if(time>=.47){exiting=undefined;heelRest=6;recent=committed=0}
      return feet
    }
    heelRest-=dt*pace
    stepRest-=dt
    // Compare the actual weight with its recent baseline. A held lean,
    // breathing and small oscillations cannot schedule another step.
    const direction=sign(load)
    recent+=(load-recent)*(1-Math.exp(-dt/1.7))
    if(!move){
      if(authored||b?.kind==='打瞌睡'||b?.kind==='伸懒腰'){committed=0;return feet}
      // Check travel at the start of the lean. During the brief hold the
      // baseline catches up, so only check that the same leg stays loaded.
      const loaded=abs(load)>.74&&direction*target>.73
      const transfer=direction*(load-recent)>.47||direction*committed>0
      committed=loaded&&transfer&&stepRest<=0?direction*(abs(committed)+dt):0
      const stride=abs(committed)>=.16
      // Let the light heel ease up occasionally on a settled, moderate
      // lean. Keep the toe planted throughout, including on release.
      const heel=heelRest<=0&&abs(load)>.32*range&&abs(load)<.63
        &&direction*target>0&&abs(target-load)<.075&&abs(target)<.64
      if(!stride&&!heel)return feet
      const side=-direction,from=side>0?feet.left:feet.right
      const other=side>0?feet.right:feet.left
      const back=other.z>.17||random()<.36
      const to=heel?from:from!==flat?flat:{
        x:side*range*(.12+.12*random()),
        z:range*(back?-.22-.14*random():.26+.17*random()),
        yaw:side*(.05+.085*random()),pitch:0,lift:0
      }
      move={side,from,to,span:(heel?1.56+.55*random():1.24+.24*random())/(.7+.3*pace),
        roll:(heel?.075+.045*random():.095+.04*random())*range,
        height:heel?0:range*(.117+.06*random())}
      elapsed=committed=0
    }
    const {side,from,to,span,roll,height}=move
    const t=min(1,(elapsed+=dt)/span)
    const heel=from===to
    const support=-side*smooth(t/.29)*smooth((1-t)/.414)*(heel?.16*range:1)
    // A trailing foot lands toe first. Let the heel settle as the hips
    // travel back across the stance instead of snapping the knee straight.
    const down=to.z<from.z?.77:.57
    const pitch=heel?roll*smooth((t-.08)/.33)*smooth((.92-t)/.39)
      :roll*smooth((t-.15)/.2)*smooth((down-t)/(down-.35))
    const free=t===1?to:swing(from,to,(t-.30)/.285,height,pitch,side)
    feet=side>0?{left:free,right:feet.right,support}:{left:feet.left,right:free,support}
    if(t===1){
      move=undefined
      heelRest=9+12*random()
      stepRest=heel?max(stepRest,1.5):14+8*random()
    }
    return feet
  }
  return step
}
