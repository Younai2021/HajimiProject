import * as T from 'three'

// The clasp rides on the local tangent plane of its panel. The three axes
// are reconstructed after leg motion, hand pressure and train lag, so the
// metal can swivel but it cannot stretch or buckle with the surrounding silk.
export function skirtInlays(rest:T.BufferAttribute,posed:T.BufferAttribute,
    pattern:{counts:number[],mounts:number,chains:number[]}){
  const start=pattern.counts.length-pattern.mounts-2
  let offset=pattern.counts.slice(0,start).reduce((a,b)=>a+b,0)
  const v=new T.Vector3()
  const u=new T.Vector3(),up=new T.Vector3(),normal=new T.Vector3()
  const stars=pattern.mounts-pattern.chains.reduce((total,n)=>total+n,0)
  const mounts=pattern.counts.slice(start,-2).map((count,id)=>{
    const first=offset,end=offset+=count
    const anchor=new T.Vector3(),rotation=new T.Matrix4()
    let left=first,right=first,top=first,bottom=first
    if(id>=stars){
      // Use diametrically opposed samples of the two oval axes. Projected
      // X and Y extrema can coincide on a narrow diagonal link.
      top=first
      bottom=first+count/2
      right=first+count/4
      left=first+3*count/4
    }else for(let i=first+1;i<end;i++){
      if(rest.getX(i)<rest.getX(left))left=i
      if(rest.getX(i)>rest.getX(right))right=i
      if(rest.getY(i)<rest.getY(bottom))bottom=i
      if(rest.getY(i)>rest.getY(top))top=i
    }
    function frame(p:T.BufferAttribute){
      anchor.fromBufferAttribute(p,top)
      up.subVectors(anchor,v.fromBufferAttribute(p,bottom)).normalize()
      anchor.lerp(v,.5)
      u.fromBufferAttribute(p,right).sub(v.fromBufferAttribute(p,left))
      normal.crossVectors(u,up).normalize()
      u.crossVectors(up,normal)
      rotation.makeBasis(u,up,normal)
    }
    frame(rest)
    const inverse=rotation.clone().transpose(),origin=anchor.clone()
    const side=u.clone(),width=new T.Vector3()
    function fit(){
      frame(posed)
      width.copy(u)
      rotation.multiply(inverse)
    }
    function place(){
      for(let i=first;i<end;i++){
        v.fromBufferAttribute(rest,i).sub(origin).applyMatrix4(rotation).add(anchor)
        posed.setXYZ(i,v.x,v.y,v.z)
      }
    }
    const size=origin.distanceTo(v.fromBufferAttribute(rest,top))
    return {origin,anchor,rotation,side,width,size,fit,place}
  })
  const clasps=mounts.slice(0,stars)
  // The small guide star joining the two diagonal strands can slide over
  // the satin. A seated fold stretches the lower rail and shortens the
  // upper one. Share that travel continuously through the guide.
  const guide=clasps[13],pendant=clasps[4]
  const reach=guide.origin.distanceTo(pendant.origin)*1.24
  const travel=new T.Vector3()
  let next=stars
  const chains=pattern.chains.map(n=>{
    const links=mounts.slice(next,next+n),last=n-1
    next+=n
    // The rear strands start on the silk itself. For a strand sewn to a
    // clasp, move the terminal ring in its local frame. Taper the correction
    // over the neighbouring links.
    function pin(index:number){
      const link=links[index],shift=new T.Vector3()
      const star=clasps.reduce((a,b)=>a.origin.distanceToSquared(link.origin)<
        b.origin.distanceToSquared(link.origin)?a:b)
      if(star.origin.distanceTo(link.origin)>.22)return {size:0,guide:false,move:()=>shift}
      const local=link.origin.clone().sub(star.origin)
      const relay=star===guide
      return {size:star.size,guide:relay,move(){
        shift.copy(local).applyMatrix4(star.rotation).add(star.anchor).sub(link.anchor)
        if(relay)shift.sub(travel)
        return shift
      }}
    }
    const from=pin(0),to=pin(last)
    // The diagonal strands pass over the strongest hip folds.
    const passes=to.guide||from.guide?24:5
    const path=links.map(()=>new T.Vector3())
    const distance=new Float64Array(n),bind=new Float64Array(n)
    const tangent=links.map(({origin},i)=>{
      if(i)bind[i]=bind[i-1]+origin.distanceTo(links[i-1].origin)
      return links[Math.min(i+1,last)].origin.clone().sub(links[Math.max(i-1,0)].origin).normalize()
    })
    const undo=tangent.map((t,i)=>new T.Quaternion().setFromUnitVectors(t,tangent[Math.max(0,i-1)]))
    const axis=links.map(()=>new T.Vector3()),turn=links.map(()=>new T.Quaternion())
    const q=new T.Quaternion(),ease=(i:number)=>1-T.MathUtils.smoothstep(i,0,Math.min(last,6))
    const falloff=links.map((_,i)=>ease(i))
    return ()=>{
      const head=from.move(),tail=to.move()
      let strain=0
      for(let i=0;i<n;i++){
        path[i].copy(links[i].anchor).addScaledVector(head,falloff[i]).addScaledVector(tail,falloff[last-i])
        if(from.guide)path[i].addScaledVector(travel,1-i/last)
        if(to.guide)path[i].addScaledVector(travel,i/last)
        if(i)strain=Math.max(strain,Math.abs(path[i].distanceTo(path[i-1])/(bind[i]-bind[i-1])-1))
      }
      // Rounded bends keep the wire clear on the inside of a fold. The
      // undeformed path and both attachments stay exactly where modelled.
      const amount=.56*T.MathUtils.smoothstep(strain,.03,.27)
      for(let pass=0;pass<passes&&amount>0;pass++){
        v.copy(path[0])
        for(let i=1;i<last;i++){
          normal.addVectors(v,path[i+1]).multiplyScalar(.5)
          v.copy(path[i])
          path[i].lerp(normal,amount)
        }
      }
      for(let i=1;i<n;i++){
        distance[i]=distance[i-1]+path[i].distanceTo(path[i-1])
      }
      // Re-space by arc length. Let the chain slide a little beneath both
      // settings on a deep fold instead of pulling a pair of rings apart.
      const pitch=T.MathUtils.clamp(distance[last]/bind[last],.91,1.065)
      const trim=(distance[last]-bind[last]*pitch)*from.size/(from.size+to.size)
      for(let i=0,j=1;i<n;i++){
        const s=trim+bind[i]*pitch
        while(j<last&&distance[j]<s)j++
        const t=(s-distance[j-1])/Math.max(1e-8,distance[j]-distance[j-1])
        links[i].anchor.lerpVectors(path[j-1],path[j],t)
      }
      // Parallel transport along the fitted curve, retaining the original
      // alternating planes of the ovals. One common twist fits the fabric's
      // local roll without letting neighbouring rings turn into each other.
      let sin=0,cos=0
      for(let i=0;i<n;i++){
        const t=axis[i].subVectors(links[Math.min(last,i+1)].anchor,links[Math.max(0,i-1)].anchor).normalize()
        if(i)turn[i].setFromUnitVectors(axis[i-1],t).multiply(turn[i-1]).multiply(undo[i])
        else turn[i].setFromUnitVectors(tangent[i],t)
        const {side,width}=links[i]
        v.copy(side).applyQuaternion(turn[i])
        cos+=v.dot(width)
        sin+=normal.crossVectors(v,width).dot(t)
      }
      const twist=Math.atan2(sin,cos)
      for(let i=0;i<n;i++){
        q.setFromAxisAngle(axis[i],twist).multiply(turn[i])
        links[i].rotation.makeRotationFromQuaternion(q)
      }
    }
  })
  return ()=>{
    for(const mount of mounts)mount.fit()
    travel.subVectors(pendant.anchor,guide.anchor)
    const d=travel.length()
    travel.multiplyScalar(T.MathUtils.smoothstep(d,reach,reach+.05)*Math.max(0,d-reach)/Math.max(d,1e-8))
    guide.anchor.add(travel)
    for(const solve of chains)solve()
    for(const mount of mounts)mount.place()
  }
}
