// Mood, ear accent, subtitle style, gaze height, nod amplitude, tilt, sideways shake.
const presets={
  正常讲解:['微笑','right','normal',-.22,.030,.036,.01],
  兴奋:['惊讶','perk','impact',-.29,.072,.060,.04],
  炸毛:['生气','back','angry',-.14,.036,.043,.11],
  害羞:['害羞','left','soft',.28,.021,.072,.024],
  委屈:['委屈','back','soft',.19,.025,.065,.018],
  得意:['得意','perk','normal',-.38,.033,.049,.012],
  疑惑:['疑惑','right','normal',-.08,.026,.119,.019],
  认真:['微笑','auto','normal',-.12,.014,.012,.003]
}
export function infer(text=''){
  if(/不不不|炸毛|生气|不许/.test(text))return '炸毛'
  if(/不好意思|害羞|别盯/.test(text))return '害羞'
  if(/委屈|难过|挨骂/.test(text))return '委屈'
  if(/厉害吧|当然|我可是/.test(text))return '得意'
  if(/咦|[？?]/.test(text))return '疑惑'
  if(/哇|太好|[！!]/.test(text))return '兴奋'
  return '正常讲解'
}
export function direct(line,index=0){
  if(!line.emotion)return line
  if(!Object.hasOwn(presets,line.emotion))throw Error('未知情绪 '+line.emotion)
  const [mood,ear,style]=presets[line.emotion]
  return {mood,ear,style,variant:index%3,...line}
}
export function acting(c,t,side){
  if(!c.emotion)return
  const [,,,eye,nod,tilt,turn]=presets[c.emotion]
  const phase=(c.variant??0)*2.14
  const time=Math.max(0,t)/1000
  const swing=Math.sin(time*2.8+phase)
  // Follow the measured vowel envelope without jittering on every phoneme.
  const energy=c.levels[Math.floor(t/10)]??0
  const beat=Math.sin(5*time+phase)*(.5+.5*energy)
  const shy=c.emotion==='害羞'
  return {gx:side*(.33+.10*swing)+(shy?.23:.05)*Math.cos(3*time+phase),gy:eye+.04*swing,
    tilt:tilt*Math.sin(2.5*time+phase+.5),turn:turn*Math.sin((c.emotion==='炸毛'?13:3)*time+phase),
    nod:nod*beat,lean:c.emotion==='兴奋'?.038*(.5+.5*swing):0}
}
