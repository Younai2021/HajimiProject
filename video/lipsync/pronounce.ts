import groups from './readings.json'

// ASCII pinyin, v = ü. A missing tone number denotes a light syllable.
// Keep one record per written character, including a non-syllabic 儿 suffix.
const readings = new Map<string,string>()
for (const [sound,chars] of Object.entries(groups)) {
  for (const char of chars) readings.set(char,sound)
}
const phrases:Record<string,string> = {
  数一数:'shu3 yi shu3', 数数:'shu3 shu', 长卷发:'chang2 juan3 fa4',
  卷发:'juan3 fa4', 长发:'chang2 fa4', 头发:'tou2 fa', 发梢:'fa4 shao1',
  重庆:'chong2 qing4', 重来:'chong2 lai2', 重新:'chong2 xin1', 重复:'chong2 fu4', 一转:'yi4 zhuan3',
  转个身:'zhuan3 ge shen1', 轻点儿:'qing1 dian3 r', 点儿:'dian3 r',
  一会儿:'yi2 hui4 r', 一下:'yi2 xia4', 一个:'yi2 ge', 一套:'yi2 tao4',
  一遍:'yi2 bian4', 一颗:'yi4 ke1', 一张:'yi4 zhang1', 一拖:'yi4 tuo1',
  一直:'yi4 zhi2', 一秒:'yi4 miao3', 一条:'yi4 tiao2', 一点:'yi4 dian3',
  得请:'dei3 qing3', 在晃:'zai4 huang4', 挨骂:'ai2 ma4', 睡着:'shui4 zhao2',
  小鱼干:'xiao3 yu2 gan1', 鱼干:'yu2 gan1', 耳朵:'er3 duo', 罐子:'guan4 zi',
  鞋子:'xie2 zi', 袜子:'wa4 zi', 尾巴:'wei3 ba', 告诉:'gao4 su',
  是不是:'shi4 bu shi4', 看看:'kan4 kan', 哪里:'na3 li', 谢谢:'xie4 xie',
  嘿嘿:'hei1 hei1', 咳:'ke2', 嗯:'ng', 诶:'ei2', 欸:'ei2', 哇:'wa1'
}
export type Reading = {char:string, pinyin:string, pause:boolean}
export function pronounce(text:string):Reading[] {
  const out:Reading[]=[]
  // Do not join words across commas or ellipses.
  for(const [run] of text.matchAll(/\p{Script=Han}+/gu)){
    let rest=run
    while(rest){
      const word=[rest.slice(0,3),rest.slice(0,2),rest[0]].find(w=>phrases[w])
      const part=word ?? String.fromCodePoint(rest.codePointAt(0)!)
      const sounds=word?phrases[word].split(' '):[readings.get(part) ?? '']
      for(const [i,char] of Array.from(part).entries()){
        out.push({char,pinyin:sounds[i],pause:false})
      }
      rest=rest.slice(part.length)
    }
    out[out.length-1].pause=true
  }
  return out
}

export type Shape='a'|'e'|'i'|'o'|'u'|'yu'|'n'|'seal'|'hiss'|'rest'
export type Gesture=[number,Shape]
const finals:Record<string,Shape[]>={
  a:['a'], ai:['a','i'], ao:['a','o'], an:['a','n'], ang:['a','n'],
  e:['e'], ei:['e','i'], en:['e','n'], eng:['e','n'], er:['e','n'],
  o:['o'], ou:['o','u'], ong:['o','n'],
  i:['i'], ia:['i','a'], ian:['i','e','n'], iang:['i','a','n'], iao:['i','a','o'],
  ie:['i','e'], in:['i','n'], ing:['i','n'], iong:['i','o','n'], iu:['i','o','u'],
  u:['u'], ua:['u','a'], uai:['u','a','i'], uan:['u','a','n'], uang:['u','a','n'],
  ui:['u','e','i'], un:['u','n'], uo:['u','o'], ueng:['u','e','n'],
  v:['yu'], ve:['yu','e'], van:['yu','e','n'], vn:['yu','n'],
}
export function gestures({char,pinyin}:Reading):Gesture[]{
  if(char==='咳') return [[0,'n'],[.40,'hiss'],[.66,'e'],[.80,'e'],[.98,'rest']]
  if(char==='嘿') return [[.02,'e'],[.32,'a'],[.58,'e'],[.82,'i']]
  if(pinyin==='r') return [[.08,'n'],[.8,'n']]
  const py=pinyin.replace(/[1-5]$/,'')
  if(/^(ng|m|n|hm|hng)$/.test(py))return [[0,'seal'],[.85,'seal']]
  if(/^(zh|ch|sh|r|z|c|s)i$/.test(py))return [[.04,'hiss'],[.4,'hiss'],[.8,'n']]
  const onset=py.match(/^(zh|ch|sh|[bpmfdtnlgkhjqxrzcs])/)?.[0] ?? ''
  let final=py.slice(onset.length)
  if(/^([jqx]|y)u/.test(py)) final='v'+py.slice(2)
  else if(py.startsWith('y')) final=py==='you'?'iu':py[1]==='i'?py.slice(1):'i'+py.slice(1)
  else if(py.startsWith('w')) final=py==='wei'?'ui':py==='wen'?'un':py==='wu'?'u':'u'+py.slice(1)
  const path=finals[final] ?? ['e']
  const g:Gesture[]=[]
  if(/^[bpm]$/.test(onset)){
    g.push([0,'seal'],[onset==='m' ? .21 : .065,'seal'])
  } else if(onset) {
    g.push([.035,/^[zcsjxrqf]/.test(onset)?'hiss':onset==='h'?'e':'n'])
  }
  if(path.length===1)g.push([onset ? .43:.14,path[0]],[.78,path[0]])
  else if(path.length===2)g.push([onset ? .39:.15,path[0]],[.85,path[1]])
  else g.push([onset ? .30:.1,path[0]],[.56,path[1]],[.88,path[2]])
  return g
}
