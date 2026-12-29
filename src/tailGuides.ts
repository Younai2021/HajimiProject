import {CatmullRomCurve3,MathUtils,Vector3} from 'three'
import type {TailMode} from './tailGesture'

// Traced from the supplied 10 Hz GIFs in hajimi card/tail. Coordinates
// are right/down offsets from the free root in a rear view. In each row
// the first number is the reference frame, then pairs along the silhouette.
type Stroke=[number,...number[]]
const idle:Stroke[]=[
  [0,-6,26,3,52,42,72,51,93,37,114],
  [7,-7,25,2,52,43,66,55,87,47,111],
  [13,-11,24,-4,50,22,64,49,75,59,102],
  [17,-14,26,-9,50,12,70,44,78,55,94],
  [20,-17,28,-20,52,-8,79,12,92,29,91],
  [22,-12,28,-28,58,-27,85,-14,100,8,98],
  [24,-6,26,-31,59,-36,81,-28,97,-12,106],
  [26,1,25,-12,48,-42,70,-44,95,-30,111],
  [29,13,24,8,49,-18,66,-46,79,-51,107]
]
const flick:Stroke[]=[
  idle[0], [4,...idle[1].slice(1)],
  [5,-12,23,-14,45,1,64,31,81,47,113],
  [6,-22,21,-39,48,-33,75,-12,96,12,95],
  [7,-21,18,-53,39,-69,65,-63,88,-34,95],
  [8,-9,17,-32,33,-89,35,-110,50,-105,81],
  [9,-7,20,-28,42,-56,47,-93,36,-119,55],
  [10,-1,24,-15,48,-52,60,-94,36,-113,33],
  [11,7,34,-2,62,-30,78,-61,73,-71,55,-66,32],
  [12,11,31,8,65,-11,85,-42,88,-57,76,-51,50],
  [13,13,21,40,61,40,87,13,109,-9,106,-20,96],
  [14,18,23,58,68,63,87,49,108,19,112],
  [15,15,24,43,44,78,65,87,92,63,116],
  [16,10,25,32,45,82,59,111,71,123,94],
  [17,9,27,34,49,75,55,117,46,139,54],
  [18,4,31,25,54,65,62,90,47,102,15],
  [20,4,29,20,51,60,66,86,52,88,27,81,13],
  [22,5,28,24,50,64,68,95,55,96,25],
  [24,7,32,29,51,74,66,98,65,119,54],
  [26,5,25,21,46,62,64,100,80],
  [28,1,25,16,51,54,71,68,89,68,111],
  [29,-2,26,10,51,46,70,57,94,52,113]
]
const lift:Stroke[]=[
  idle[0],[5,...idle[1].slice(1)],
  [8,-5,24,7,42,48,51,69,72,58,101],
  [10,-1,20,13,38,60,44,81,59,73,88],
  [12,-3,17,7,39,32,43,64,38,86,50,91,72],
  [14,-9,15,0,43,25,49,65,36,88,54],
  [16,-12,16,-21,38,-12,55,9,58,43,42,64,43],
  [18,-13,11,-45,35,-41,58,-19,70,15,53],
  [20,-18,15,-57,31,-73,53,-63,77,-33,81],
  [22,-11,13,-29,24,-78,23,-99,47,-93,70],
  [24,-8,12,-31,30,-70,18,-99,12,-118,24,-120,42],
  [26,-4,12,-25,33,-51,36,-85,10,-110,5,-125,17],
  [28,-4,15,-19,35,-51,39,-71,23,-82,-8,-107,-17],
  [29,-3,16,-17,39,-45,44,-70,26,-75,-11,-97,-19],
  // The GIF stops at the apex. Unwind the hook before descending.
  [32,-6,17,-27,33,-64,32,-104,12,-123,26],
  [35,-15,20,-49,42,-71,64,-63,89,-40,100],
  [38,-5,28,-18,60,-10,87,16,98,39,92],
  [41,...idle[1].slice(1)]
]

// The separate slow control makes one low sweep, with a trailing tip.
// Unlike the idle loop it spends most of its time crossing the middle.
const slow:Stroke[]=[
  idle[0],[8,...idle[2].slice(1)],[14,...idle[4].slice(1)],
  [22,...idle[6].slice(1)],[28,...idle[8].slice(1)],
  [34,8,28,2,52,-31,77,-46,101,-42,119],
  [40,-4,27,-14,50,-20,79,-10,103,13,116],
  [48,...idle[1].slice(1)],[56,...idle[0].slice(1)]
]
export const links=24
const {smoothstep:smooth,clamp}=MathUtils
function bake(rows:Stroke[]){
  return rows.map(([frame,...xy])=>{
    const points=[new Vector3()]
    for(let i=0;i<xy.length;i+=2)points.push(new Vector3(-xy[i],-xy[i+1],0))
    const curve=new CatmullRomCurve3(points)
    // Estimate foreshortening from the arc in the image. Keep the first
    // section behind the skirt, with more depth on the compact poses.
    const depth=clamp(Math.sqrt(Math.max(0,1-(curve.getLength()/171)**2)),.16,.74)
    const directions=Array.from({length:links+1},(_,j)=>{
      const s=j/links,d=curve.getTangentAt(s)
      const back=clamp(depth*(1.14-.28*s)+.27*(1-smooth(s,0,.19)),.12,.91)
      d.multiplyScalar(Math.sqrt(1-back*back))
      d.z=-back
      return d
    })
    return {frame,directions}
  })
}
const guides={idle:bake(idle),slow:bake(slow),flick:bake(flick),lift:bake(lift)}
export const idlePeriod=6.8
export function guide(mode:TailMode|'idle',t:number){
  const looping=mode==='idle'
  // Replay the unfinished idle stroke in reverse with a softer turnaround.
  const half=looping?Math.min(t,idlePeriod-t):t
  // Decelerate through the last half-second of the traced stroke.
  const stroke=looping&&half>2.4?2.9-.5*(idlePeriod/2-half)**2:half
  const frame=10*stroke
  const path=guides[mode==='puff'||mode==='natural'?'idle':mode]
  let j=0
  while(j<path.length-2&&frame>path[j+1].frame)j++
  const a=path[j],b=path[j+1]
  const w=clamp((frame-a.frame)/(b.frame-a.frame),0,1)
  const weight=mode==='natural'||mode==='puff'?0:looping?smooth(stroke,.43,1.35):
    mode==='slow'?smooth(t,0,1.15)*(1-smooth(t,4.45,5.6)):
    mode==='lift'?smooth(t,.4,.93)*(1-smooth(t,4,4.5)):smooth(t,.3,.55)*(1-smooth(t,2.78,3.14))
  return {a:a.directions,b:b.directions,w,weight}
}
