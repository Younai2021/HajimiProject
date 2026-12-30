// Render small, offline PCM effects from the character's recorded interjections
// and deterministic foley. Run after regenerating the voice bank.
import {mkdir,readFile,writeFile} from 'node:fs/promises'
const root='哈基米配音/',folder='触摸音效'
const read=async name=>JSON.parse(await readFile(root+name+'.json','utf8'))
const bank=await read('互动'),newLines=await read('交互升级')
const lines=[...(await read('manifest')).lines,...bank.lines,...newLines.lines]
const rate=24000,effects=[]
await mkdir(root+folder,{recursive:true})
const {sin,cos,PI,exp,pow,round,min,max}=Math
const tau=2*PI
let seed=37
function noise(){seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/2147483648-1}
function render(ms,fn){return Float32Array.from({length:round(ms*rate/1000)},(_,i)=>fn(i/rate,i/(ms*rate/1000)))}
async function sample(id,style,from,to,speed=1,bend=0){
  const clip=lines.find(l=>l.id===id)?.clips[style]??bank.effects.find(c=>c.id===id)
  const bytes=await readFile(root+clip.file)
  if(bytes.readUInt32LE(24)!==rate)throw Error(clip.file)
  const src=new Int16Array(bytes.buffer,bytes.byteOffset+44,clip.samples)
  return render((to-from)/speed,(_,u)=>{
    const x=rate*(from+(to-from)*u*(1+bend*(u-1)))/1000
    const i=Math.floor(x)
    return ((src[i]??0)*(1+i-x)+(src[i+1]??0)*(x-i))*min(1,u*24,(1-u)*10)/32768
  })
}
function mix(...parts){
  const out=new Float32Array(max(...parts.map(([ms,data])=>ms*24+data.length)))
  for(const [ms,data,gain=1] of parts)for(let i=0;i<data.length;i++)out[ms*24+i]+=data[i]*gain
  return out
}
async function save(id,name,src,style='音效',level=.10){
  const count=src.length,bytes=Buffer.alloc(44+2*count)
  let peak=0,energy=0,mean=0
  for(let i=0;i<count;i++){
    mean+=.009*(src[i]-mean)
    const v=src[i]=(src[i]-mean)*min(1,i/66,(count-i-1)/210)
    peak=max(peak,Math.abs(v));energy+=v*v
  }
  if(!(energy>.00001))throw Error(name)
  const gain=min(.81/peak,level/Math.sqrt(energy/count))
  bytes.write('RIFF');bytes.writeUInt32LE(bytes.length-8,4);bytes.write('WAVEfmt ',8);bytes.writeUInt32LE(16,16)
  bytes.writeUInt16LE(1,20);bytes.writeUInt16LE(1,22);bytes.writeUInt32LE(rate,24);bytes.writeUInt32LE(rate*2,28)
  bytes.writeUInt16LE(2,32);bytes.writeUInt16LE(16,34);bytes.write('data',36);bytes.writeUInt32LE(count*2,40)
  for(let i=0;i<count;i++)bytes.writeInt16LE(round(src[i]*gain*32767),44+2*i)
  const file=folder+'/'+name+'.wav'
  await writeFile(root+file,bytes)
  effects.push({id,file,style,samples:count,durationMs:+(count/24).toFixed(3),syllables:[]})
}
// Vary both contour and delivery. The source always ends before the next word.
for(const [id,name,line,style,from,to,speed,bend] of [
  ['mew','短喵','touch09',0,22,403,1.09,.07],['long','长喵','07',1,37,1300,1.03,-.08],
  ['question','疑问喵','touch09',1,27,445,1,.19],['sweet','撒娇喵','touch01',1,26,690,1.04,.055],
  ['startled','惊吓喵','touch01',0,35,554,1.24,.15],['protest','抗议喵','07',0,38,747,1.14,-.21],
  ['whine','委屈喵','07',1,36,1010,1.10,-.19],['proud','得意喵','touch01',0,32,558,.99,.20]
])await save(id,name,await sample(line,style,from,to,speed,bend),'猫声')
await save('giggle','偷笑',await sample('23',0,12,517,1.08,.06),'气声')
await save('hum','轻哼',await sample('17',0,20,402,1.04,-.08),'气声')
await save('sigh','叹气',await sample('44',0,16,790,.96,-.09),'气声')
// Subtractive filtered noise, with a separate envelope for each surface.
function rustle(ms,cut,rise,env){
  let slow=0,fast=0
  return render(ms,(t,u)=>{
    const x=noise()
    slow+=cut*(x-slow);fast+=rise*(x-fast)
    return (fast-slow)*env(t,u)
  })
}
const breath=rustle(430,.065,.32,(_,u)=>pow(sin(PI*u*u),1.2))
await save('inhale','吸气',breath,'气声',.055)
const sneeze=rustle(460,.13,.83,t=>exp(-8*t)*(1+.25*sin(47*t)))
await save('sneeze','打喷嚏',mix([0,breath,.28],[475,sneeze],[533,await sample('44',0,53,344,1.3,-.29),1.2]),'气声')
await save('rumble','满足呼噜',await sample('purr',0,280,1570,.88,.044),'猫声',.085)
await save('squish','脸颊啵唧',render(217,t=>sin(tau*(310*t+760*t*t))*exp(-22*t)+.31*sin(tau*165*t)*exp(-17*t)))
await save('boing','呆毛弹簧',render(482,t=>exp(-8*t)*sin(tau*(443*t-154*t*t)-16*cos(41*t)*exp(-7*t))))
function knock(base,material){
  return render(207,t=>exp(-27*t)*(sin(tau*base*t)+.48*sin(tau*base*1.69*t))+
    material*noise()*exp(-119*t))
}
await save('knock','额头轻敲',knock(329,.6))
await save('pad','肉垫拍击',mix([0,knock(207,.8)],[8,rustle(119,.12,.89,t=>exp(-44*t)),2]))
await save('chime','星星叮铃',render(772,t=>[1373,2065,3112,4400].reduce((v,f,i)=>
  v+sin(tau*f*t)*exp(-(5+2*i)*t)/(1+.9*i),0)),'音效',.062)
await save('silk','发丝沙沙',rustle(538,.46,.82,(t,u)=>sin(PI*u)**2*(.69+.21*sin(79*t)+.1*sin(143*t))),'音效',.045)
await save('cloth','衣袖摩擦',rustle(453,.035,.21,(t,u)=>sin(PI*u)**2*(.63+.37*sin(27*t))),'音效',.068)
await save('step','鞋子哒哒',mix([0,knock(158,.8)],[173,knock(192,.72),.78]))
await writeFile(root+folder+'.json',JSON.stringify({sampleRateHz:rate,lines:[],effects},null,2)+'\n')
console.log(effects.length,'effects')
