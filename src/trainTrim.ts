import * as T from 'three'

// The saved ribbons are 11 by 39 vertices. Each gilt tube has 39 pentagonal
// rings, with a duplicate vertex at the colour seam. In the cut, the tube
// stops 1.3% above the tip. Sampling every ring at .987 of its row leaves
// the tube bridging a crease when the cloth bends under the hand.
const trains=[
  {panel:33132,inner:33795,outer:34263},
  {panel:43594,inner:44256,outer:44724}
]
const rows=39,cols=11
const vec=()=>new T.Vector3()

function rail(p:T.BufferAttribute,panel:number,tube:number,u:number){
  const column=Math.floor(u),s=u-column
  const points=Array.from({length:rows},vec)
  const tangent=vec(),radial=vec(),turn=new T.Quaternion()
  const rest=Array.from({length:rows},(_,j)=>{
    const start=tube+6*j,center=vec()
    for(let k=1;k<6;k++)center.add(radial.fromBufferAttribute(p,start+k))
    center.multiplyScalar(.2)
    const ring=Array.from({length:6},(_,k)=>vec().fromBufferAttribute(p,start+k).sub(center))
    const axis=vec().crossVectors(ring[1],ring[2]).normalize()
    if(axis.y>0)axis.negate()
    return {ring,axis}
  })
  return ()=>{
    // Seat each ring directly on a cross-seam. Only the last ring sits
    // inside a triangle: retain the original gap above the star there.
    for(let j=0;j<rows-1;j++){
      const i=panel+cols*j+column
      points[j].fromBufferAttribute(p,i).lerp(radial.fromBufferAttribute(p,i+1),s)
    }
    const i=panel+cols*(rows-2)+column,t=1-.013*(rows-1)
    points[rows-1].fromBufferAttribute(p,i).multiplyScalar(1-Math.max(s,t))
      .addScaledVector(radial.fromBufferAttribute(p,i+(s>t?1:cols)),Math.abs(s-t))
      .addScaledVector(radial.fromBufferAttribute(p,i+cols+1),Math.min(s,t))
    for(let j=0;j<rows;j++){
      const {ring,axis}=rest[j]
      tangent.subVectors(points[Math.min(rows-1,j+1)],points[Math.max(0,j-1)]).normalize()
      turn.setFromUnitVectors(axis,tangent)
      for(let k=0;k<6;k++){
        radial.copy(ring[k]).applyQuaternion(turn).add(points[j])
        p.setXYZ(tube+6*j+k,radial.x,radial.y,radial.z)
      }
    }
  }
}

export function trainTrim(g:T.BufferGeometry){
  const p=g.getAttribute('position') as T.BufferAttribute
  // Move the seam by at most 1.5% of the ribbon width towards the
  // nearest grid line. A twisted quad then stays inside the wire radius
  // between rings, even as the hips turn sharply during a flip.
  const fit=trains.flatMap(({panel,inner,outer})=>[
    rail(p,panel,inner,1.14),rail(p,panel,outer,8.86)
  ])
  return ()=>{for(const stitch of fit)stitch()}
}
