// From the project root, after publishing the new Blender mesh:
// node tests/check-stars.cjs
// Add --source to screen changes before export.
// Inspects the saved, indexed geometry. Each clasp is intended to overlap one
// stone and seat on specific hair meshes. All other crossings are errors.
const assert=require('node:assert/strict')
const local=require('node:module').createRequire(process.cwd()+'/package.json')
const {buildSync}=local('esbuild')
const raw=process.argv.includes('--source')
const source=`
 ${raw?"export {character as blenderCharacter} from './src/model'":"export {blenderCharacter} from './src/blender'"}
 export {meshParts} from './src/parts'
 export {hairpin,rearStars} from './src/headDetails'
`
const output=buildSync({stdin:{resolveDir:process.cwd(),loader:'ts',contents:source},
  bundle:true,platform:'node',format:'cjs',write:false})
const mod={exports:{}}
new Function('module','exports','require',output.outputFiles[0].text)(mod,mod.exports,local)
const {createCanvas,Path2D}=local('@napi-rs/canvas')
globalThis.Path2D=Path2D
globalThis.document={createElement:()=>createCanvas(1,1)}
const T=local('three')
const {blenderCharacter,meshParts,hairpin,rearStars}=mod.exports
const {model,tick}=blenderCharacter(),parts=meshParts(model)
const vector=()=>new T.Vector3()
const mean=p=>p.reduce((v,a)=>v.add(a),vector()).divideScalar(p.length)
function components(id,make){
  // Match exported solids to names by count and centroid. Asset export can
  // change vertex order, so do not assume an index range per part.
  const parent=new T.Group()
  make(parent)
  parent.updateMatrixWorld(true)
  const source=[],numbers=[0,0]
  for(const item of parent.children[0].children){
    const stone=item.name==='四角星',n=numbers[+stone]++
    const pts=[]
    item.traverse(m=>{
      if(!m.isMesh)return
      const p=m.geometry.attributes.position
      for(let i=0;i<p.count;i++)pts.push(vector().fromBufferAttribute(p,i).applyMatrix4(m.matrixWorld))
    })
    const key=s=>id+(s?'-stone':'-seat')+n
    source.push({id,name:key(stone),count:pts.length,center:mean(pts),mate:key(!stone),
      expected:stone?'':id==='Clip'?'Fringe,Swept':'Crown'})
  }
  const g=parts.get(id).geometry,p=g.attributes.position,ix=g.index.array
  const groups=new Map(),owner=Array.from({length:p.count},(_,i)=>i)
  function root(i){
    while(owner[i]!==i){owner[i]=owner[owner[i]];i=owner[i]}
    return i
  }
  for(let j=0;j<ix.length;j+=3){
    const a=root(ix[j])
    owner[root(ix[j+1])]=a
    owner[root(ix[j+2])]=a
  }
  for(let i=0;i<p.count;i++){
    const k=root(i)
    if(!groups.has(k))groups.set(k,{pts:[],indices:[],idx:new Map()})
    const group=groups.get(k)
    group.idx.set(i,group.pts.length)
    group.pts.push(vector().fromBufferAttribute(p,i))
  }
  for(const i of ix){
    const group=groups.get(root(i))
    group.indices.push(group.idx.get(i))
  }
  return Array.from(groups.values(),group=>{
    const center=mean(group.pts)
    const names=source.filter(item=>item.count===group.pts.length&&item.center.distanceTo(center)<1e-4)
    assert.equal(names.length,1,id+' unexpected geometry. Publish the saved mesh before testing.')
    return {...names[0],...group}
  })
}
const pieces=[...components('Clip',hairpin),...components('Pins',rearStars)]
assert.equal(pieces.length,10)
assert.equal(new Set(pieces.map(p=>p.name)).size,10)

// In the gold-eye profile the old top and bottom tips both bent back,
// turning the four-point star into an arrow. Check the actual exported rim.
const gem=pieces.find(piece=>piece.name==='Clip-stone0').pts
const top=gem.reduce((a,b)=>a.y>b.y?a:b),bottom=gem.reduce((a,b)=>a.y<b.y?a:b)
for(let deg=0;deg<=90;deg++){
  const yaw=deg*Math.PI/180
  const horizontal=p=>Math.cos(yaw)*(p.x-.89)-Math.sin(yaw)*(p.z-.532)
  const span=gem.map(horizontal)
  assert.ok(horizontal(top)<-.06&&horizontal(bottom)>.045,'vertical tips at '+deg)
  assert.ok(Math.min(...span)<-.30&&Math.max(...span)>.26,'lateral tips at '+deg)
}

const ray=new T.Ray(),delta=vector(),hit=vector()
function cuts(a,b,t){
  delta.subVectors(b,a)
  const len=delta.lengthSq()
  if(len<1e-16)return false
  ray.set(a,delta.normalize())
  return ray.intersectTriangle(t.a,t.b,t.c,false,hit)&&hit.distanceToSquared(a)<=len
}
function intersect(a,b,c,q){
  const r={a,b,c}
  return cuts(a,b,q)||cuts(b,c,q)||cuts(c,a,q)||cuts(q.a,q.b,r)||cuts(q.b,q.c,r)||cuts(q.c,q.a,r)
}
const cell=16
function visit(box,fn){
  const {min,max}=box
  for(let x=Math.floor(min.x*cell);x<=Math.floor(max.x*cell);x++)
    for(let y=Math.floor(min.y*cell);y<=Math.floor(max.y*cell);y++)
      for(let z=Math.floor(min.z*cell);z<=Math.floor(max.z*cell);z++)fn(65536*x+256*y+z)
}
function gridFor(skull,audit){
  const grid=new Map(),box=new T.Box3()
  for(const piece of pieces){
    const {name,id,pts,indices:ix}=piece
    const edges=new Set(),m=parts.get(id).matrixWorld
    const p=pts.map(v=>v.clone().applyMatrix4(m).applyMatrix4(skull))
    piece.hits=new Set()
    piece.touching=new Set()
    let volume=0
    for(let i=0;i<ix.length;i+=3){
      const a=p[ix[i]],b=p[ix[i+1]],c=p[ix[i+2]]
      const bounds=new T.Box3().expandByPoint(a).expandByPoint(b).expandByPoint(c)
      box.union(bounds)
      if(audit){
        assert.ok(new T.Triangle(a,b,c).getArea()>1e-11,name+' zero area')
        volume+=a.dot(delta.crossVectors(b,c))/6
        for(let n=0;n<3;n++){
          const key=ix[i+n]*pts.length+ix[i+(n+1)%3]
          assert.ok(!edges.has(key),name+' edge repeated')
          edges.add(key)
        }
      }
      const t={a,b,c,piece,bounds,stamp:-1}
      visit(bounds,key=>{
        let bucket=grid.get(key)
        if(!bucket){bucket=[];grid.set(key,bucket)}
        if(audit)for(const q of bucket){
          if(!q.bounds.intersectsBox(bounds))continue
          if([a,b,c].some(v=>v===q.a||v===q.b||v===q.c))continue
          if(!intersect(a,b,c,q))continue
          assert.equal(q.piece.name,piece.mate,name+' intersects '+q.piece.name)
          q.piece.touching.add(name)
          piece.touching.add(q.piece.name)
        }
        bucket.push(t)
      })
    }
    if(audit){
      assert.ok(volume>0,name+' inverted volume')
      for(const key of edges)assert.ok(edges.has((key%pts.length)*pts.length+Math.floor(key/pts.length)),name+' open edge')
      console.log(name,pts.length+' points, '+ix.length/3+' triangles, volume '+volume.toFixed(8))
    }
  }
  if(audit)for(const piece of pieces)assert.ok(piece.touching.has(piece.mate),piece.name+' loose')
  return {grid,box}
}
const targets=['Ear.L','Ear.R','Fringe','Swept','Crown','Hair','Arm.L','Arm.R']
function inspect(opts,audit){
  const {star=0,down=0,up=0,bow=0,time=1.2,walk=0,wave=0,live=false,pet=0,gx=0,gy=0,mood='微笑'}=opts
  tick(time,.016,gx,gy,0,mood,pet,live,wave,bow,time,walk,time,down,up,false,0,star)
  if(opts.turn)parts.get('Hair').parent.rotation.y+=opts.turn
  model.updateMatrixWorld(true)
  const skull=parts.get('Crown').matrixWorld.clone().invert()
  const {grid,box}=gridFor(skull,audit)
  let stamp=0
  const bounds=new T.Box3()
  for(const id of targets){
    const m=parts.get(id)
    const p=Array.from({length:m.geometry.attributes.position.count},(_,i)=>
      m.getVertexPosition(i,vector()).applyMatrix4(m.matrixWorld).applyMatrix4(skull))
    const ix=m.geometry.index.array
    for(let i=0;i<ix.length;i+=3){
      const a=p[ix[i]],b=p[ix[i+1]],c=p[ix[i+2]]
      bounds.makeEmpty().expandByPoint(a).expandByPoint(b).expandByPoint(c)
      if(!box.intersectsBox(bounds))continue
      stamp++
      visit(bounds,key=>{
        const bucket=grid.get(key)
        if(!bucket)return
        for(const q of bucket){
          if(q.stamp===stamp||q.piece.hits.has(id)||!q.bounds.intersectsBox(bounds))continue
          q.stamp=stamp
          if(intersect(a,b,c,q))q.piece.hits.add(id)
        }
      })
    }
  }
  for(const piece of pieces){
    const found=Array.from(piece.hits).sort().join(',')
    assert.equal(found,piece.expected,piece.name+' '+JSON.stringify(opts)+', contacts '+found)
  }
}
const poses=[{},{turn:.195},{turn:-.195},{down:1},{up:1},{pet:1,mood:'开心'},{wave:1},{bow:1},{star:1},
  {walk:1,time:.233},{walk:1,time:.824},{turn:.14,up:.45},{turn:-.14,down:.61},{gx:1},{gx:-1},
  {gx:1,gy:1},{gx:-1,gy:-1},{mood:'害羞'},{pet:1,gx:1,mood:'开心'},
  ...Array.from({length:6},(_,i)=>({live:true,gx:Math.cos(i),walk:1,time:.139*i})),
  ...Array.from({length:7},(_,i)=>({star:(i+1)/8}))]
poses.forEach((opts,i)=>inspect(opts,i===0))
console.log(raw?'Source':'Published',poses.length+' poses and '+targets.length+' surrounding meshes passed for '+pieces.length+' closed solids.')
