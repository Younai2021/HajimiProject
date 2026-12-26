import * as T from 'three'
const V=T.Vector3

// Blender adds the final finger curls to this key when fitting the hand.
export function pointingSleeve(mesh:T.SkinnedMesh,touch:boolean){
  const {position,skinIndex}=mesh.geometry.attributes
  const offsets=new T.BufferAttribute(new Float32Array(position.count*3),3)
  offsets.name='指星'
  const [liningStart,liningEnd]=mesh.parent!.userData.sleeveLining as [number,number]
  type Patch={start:number,coords:[number,number,number][]}
  type Back={first:number,start:number,depths:number[],cols:number,rows:number,turned:boolean}
  const data=mesh.parent!.userData as {
    sleevePanel:Patch&{edge:number,spans:number,end:number},sleeveClasp:Patch,sleeveTurn:Patch,sleeveBacks:Back[]
  }
  const weights=mesh.geometry.attributes.skinWeight
  const wrist=mesh.skeleton.bones[3].position.clone()
  for(let i=0;i<3;i++)wrist.add(mesh.skeleton.bones[i].position)
  wrist.add(mesh.skeleton.bones[0].parent!.position)
  const axis=mesh.skeleton.bones[3].position.clone().normalize()
  const side=new V(-axis.y,axis.x,0).normalize()
  const front=axis.clone().cross(side)
  // Hems in the bind pose. The vectors are gravity and transverse drift
  // expressed in each posed forearm's frame, before skinning.
  const down=touch?new V(-.295,.813,-.501):new V(.012,.358,-.934)
  const left=touch?new V(.120,.552,.825):new V(-.941,.321,.111)
  const near=left.clone().cross(down).multiplyScalar(touch?-1:1)
  const smooth=T.MathUtils.smoothstep
  const p=new V(),q=new V()
  for(let i=0;i<data.sleeveBacks[0].start;i++){
    const driver=skinIndex.getW(i)
    if(driver!==4&&!(touch&&driver===3))continue
    p.fromBufferAttribute(position,i).sub(wrist)
    const d=p.dot(axis)
    if(driver===3&&d< -1.254){
      const press=smooth(d,-2.219,-1.846)*(1-smooth(d,-1.404,-1.254))
      const tuck=.079*(1-smooth(p.x+wrist.x,1.065,1.321))*smooth(d,-2.376,-2.153)*(1-smooth(d,-2.075,-1.817))
      q.set(tuck,.161*tuck,0)
      q.addScaledVector(side,-.245*press*p.dot(side))
      q.addScaledVector(front,-.427*press*Math.max(0,p.dot(front)))
      offsets.setXYZ(i,q.x,q.y,q.z)
      continue
    }
    // Draw the inner gather away from the raised shoulder seam.
    if(d< -2.1){
      if(touch&&driver===4){
        const tuck=.092*(1-smooth(p.x+wrist.x,.906,1.23))*(1-smooth(d,-2.281,-2.1))
        offsets.setXYZ(i,tuck,.164*tuck,0)
      }
      continue
    }
    p.addScaledVector(axis,-d)
    const a=(Math.atan2(p.dot(side),p.dot(front))*180/Math.PI+360)%360
    const peak=(angle:number,span:number)=>{
      const delta=Math.abs(a-angle)
      return Math.max(0,1-Math.min(delta,360-delta)/span)
    }
    // The elbow folds back sharply under the hand at the cheek. Compress
    // its two facing surfaces and keep the skin off the raised gold trim.
    if(driver===4&&touch&&d< -1.1){
      const gather=smooth(d,-2.04,-1.711)*(1-smooth(d,-1.501,-1.1))*peak(331,81)
      q.copy(side).multiplyScalar(.096*gather).addScaledVector(front,-.098*gather)
      q.addScaledVector(near,.129*peak(267,39)*smooth(d,-1.358,-1.103))
      offsets.setXYZ(i,q.x,q.y,q.z)
      continue
    }
    if(driver===3){
      if(d>-.377)continue
      const fold=peak(258,112)*Math.exp(-(((d+.907)/.197)**2))
      q.copy(side).multiplyScalar(.074*fold).addScaledVector(front,.052*fold)
      offsets.setXYZ(i,q.x,q.y,q.z)
      continue
    }
    // A pair of angular peaks draws down the two hanging corners. Ease
    // their fall out at the gathered lining so it turns back at the wrist.
    const inside=(i>=liningStart&&i<liningEnd)||i>=data.sleeveTurn.start
    const open=smooth(d,-1.04,-.11)
    const ruffle=smooth(d,-.183,.075)
    q.copy(p).multiplyScalar(-open*(inside ? .183:.065))
    if(touch){
      const lower=peak(70,59)**.971,upper=peak(142,45)
      const hang=open*(inside ? .903-.643*ruffle:1)
      q.addScaledVector(left,hang*((inside ? .425:.361)*lower+.213*upper))
      q.addScaledVector(down,hang*(1.265*lower+.686*upper))
      q.addScaledVector(near,hang*((inside ? .453:.56)*lower+.354*upper))
      const bend=peak(267,39)*(1-smooth(d,-.581,-.287))
      q.addScaledVector(near,(inside?.034:.129)*bend)
      if(i>=data.sleeveBacks[1].first&&i<data.sleevePanel.end){
        q.addScaledVector(down,.219*peak(0,48)*open)
        q.addScaledVector(p,.062*peak(57,19)*open)
      }
      if(inside){
        const seat=peak(95,99)**.62*(1-smooth(d,-.24,.032))
        const back=peak(282,91)*(1-smooth(d,-.648,-.305))
        const root=1-smooth(d,-.846,-.611)
        q.addScaledVector(down,-(.259+.082*peak(67,29))*seat-.073*root*peak(262,106))
        if(i<data.sleeveBacks[0].first){
          const press=.459*peak(74,33)+.265*peak(109,43)
          q.addScaledVector(p,-press*smooth(d,-.247,.025))
        }
        q.addScaledVector(near,.051*seat+(.087+.004*smooth(d,-1,-.734))*back-.064*root*peak(322,29))
        q.addScaledVector(down,-ruffle*(.26*peak(106,75)+.16*peak(156,136)))
        q.addScaledVector(down,ruffle*.128*peak(244,66))
        q.addScaledVector(left,ruffle*(.174*peak(181,104)-.072*peak(308,63)))
      }
    }else{
      const lower=peak(145,43),upper=peak(202,54)
      const hang=open*(inside ? .838-.644*ruffle:1)
      q.addScaledVector(left,hang*(.132*lower+(inside ? .589:.755)*upper))
      q.addScaledVector(down,hang*(1.50*lower+.748*upper))
      q.addScaledVector(near,hang*(-.064*lower+(inside ? .147:.354)*upper))
      const crest=peak(283,97)*open
      if(i>=data.sleeveBacks[1].first&&i<data.sleevePanel.end)q.addScaledVector(p,.047*peak(0,26)*open)
      q.addScaledVector(left,-crest*(inside ? .055:.415))
      if(inside){
        const mouth=smooth(d,-.38,.035)*peak(257,53)
        q.addScaledVector(left,.018*open*peak(151,43)-.147*mouth-.114*peak(303,42)*smooth(d,-.317,.032))
        if(i>=data.sleeveBacks[0].first)q.addScaledVector(p,.071*open)
        q.addScaledVector(near,-.068*mouth-.085*peak(276,32)*smooth(d,-.337,.003)*(1-ruffle*.61))
      }else q.addScaledVector(left,-.226*peak(119,43)*smooth(d,-.593,-.142))
      q.addScaledVector(near,crest*(inside ? .042:.335))
      q.addScaledVector(down,peak(330,114)*open*.132)
    }
    offsets.setXYZ(i,q.x,q.y,q.z)
  }
  const [white,navy,turn]=data.sleeveBacks
  const panel=data.sleevePanel
  if(!touch){
    for(let k=0;k<panel.coords.length;k++){
      const [u,v]=panel.coords[k]
      if(v>.612)continue
      const i=panel.start+k,j=panel.edge+Math.round(3+u*(panel.spans-6))
      q.fromBufferAttribute(offsets,j).lerp(p.fromBufferAttribute(offsets,i),smooth(v,0,.612))
      offsets.setXYZ(i,q.x,q.y,q.z)
    }
  }
  if(touch){
    // Fold out the existing panel at full reach. The target points follow
    // the cuff's 3D profile. Cancel the cuff slide at each vertex so the
    // gold trim and stone move with the fabric even at the edge of the slit.
    const arrange=(patch:Patch,map:(u:number,v:number,h:number)=>[number,number,number])=>{
      for(let k=0;k<patch.coords.length;k++){
        const i=patch.start+k
        const [x,y,z]=map(...patch.coords[k])
        p.fromBufferAttribute(position,i).sub(wrist)
        q.copy(left).multiplyScalar((246.6-x)/90)
          .addScaledVector(down,(y-294.8)/90)
          .addScaledVector(near,z-.13)
          .addScaledVector(axis,.5*weights.getW(i))
          .sub(p)
        offsets.setXYZ(i,q.x,q.y,q.z)
      }
    }
    arrange(data.sleevePanel,(u,v,h)=>{
      const arch=Math.sin(u*Math.PI)
      v+=.576*v*(1-v)
      return [
        169.5+49.2*v-1.26*arch*(1-v)-4.11*u+1.74*Math.sin(2*u*Math.PI)*Math.sin(v*Math.PI)-7.66*(1-smooth(v,.196,.487)),
        347+109*u-27*v-18*u*v+(4.76*Math.cos(u*Math.PI)+8.2*smooth(u,.57,1))*Math.sin(v*Math.PI),
        .448+.617*u+(.142-.461*u)*v+(.082+.039*Math.sin(3*u*Math.PI))*Math.sin(Math.PI*v)+.033*arch*Math.sin(2*v*Math.PI)+.033*smooth(u,.68,1)*(1-smooth(v,.15,.422))+2*h
      ]
    })
    // Sew the long edge back onto the dark outer lapel.
    for(let k=0;k<panel.coords.length;k++){
      const [u,v]=panel.coords[k]
      if(v!==0)continue
      const i=panel.start+k
      const j=panel.edge+Math.round(3+u*(panel.spans-6))
      q.fromBufferAttribute(position,j).add(p.fromBufferAttribute(offsets,j))
      q.sub(p.fromBufferAttribute(position,i))
      q.addScaledVector(axis,.5*(weights.getW(i)-weights.getW(j)))
      offsets.setXYZ(i,q.x,q.y,q.z)
    }
    arrange(data.sleeveTurn,(u,v)=>{
      const fold=Math.sin(Math.PI*u)
      return [
        218.7-4.11*u+(7.6+18.2*fold+3.3*u)*v,
        320+91*u+(9-24*u)*v,
        .59+.156*u-(.024+.038*fold)*v+.027*Math.sin(Math.PI*v)
      ]
    })
    arrange(data.sleeveClasp,(u,v,h)=>[
      222.3+(15.07*u+8.3*v)*(h<.012?1.075:1),
      330+(6.2*u-14.6*v)*(h<.012?1.075:1),
      .609+2.09*h-.012*u-.038*v
    ])
  }
  // Offset each facing along the posed cloth normal after the cuff has
  // slipped back. Matching the slide keeps the bevel's lip sewn to the edge.
  const slide=touch ? .5 : .216
  const posed=(i:number)=>new V().fromBufferAttribute(position,i)
    .add(p.fromBufferAttribute(offsets,i)).addScaledVector(axis,-slide*weights.getW(i))
  for(const patch of data.sleeveBacks){
    const {start,depths}=patch
    for(let k=0;k<depths.length;k+=2){
      const i=start+k/2,d=depths[k+1]
      let j=depths[k],page=patch
      if(patch===white&&j<=white.first+white.cols){
        page=navy
        j=panel.edge+3+j-white.first
      }else if(patch===turn&&j<=turn.first+turn.cols){
        page=white
        j=white.first+white.rows*(white.cols+1)+j-turn.first
      }
      const {first,cols,rows,turned}=page,width=cols+1
      const u=(j-first)%width,v=Math.floor((j-first)/width)
      const du=posed(u===cols?j:j+1).sub(posed(u?j-1:j))
      const dv=posed(v===rows?j:j+width).sub(posed(v?j-width:j))
      const normal=dv.cross(du).normalize()
      const out=touch&&turned?near:
        new V().fromBufferAttribute(position,j).sub(p.fromBufferAttribute(position,i)).normalize()
      if(normal.dot(out)<0)normal.negate()
      normal.lerp(out,.179).normalize()
      q.copy(posed(j)).addScaledVector(normal,-d).addScaledVector(axis,slide*weights.getW(i))
      q.sub(p.fromBufferAttribute(position,i))
      offsets.setXYZ(i,q.x,q.y,q.z)
    }
  }
  return offsets
}
