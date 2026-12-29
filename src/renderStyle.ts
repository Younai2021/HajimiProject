import {Vector4} from 'three'

// The same look is shared by the surfaces of one avatar and its ink pass.
// Modes only edit uniform values. No texture reloading or pose changes.
export const styles={
  art:  {label:'原画',shadow:.53,softness:.068,rim:.29,gloss:.38,stars:.16,ink:.92,minDpr:1.82,maxDpr:2.5,pixels:4400000},
  anime:{label:'动画',shadow:.91,softness:.016,rim:.42,gloss:.53,stars:.28,ink:1.11,minDpr:1.65,maxDpr:2,pixels:3600000},
  fine: {label:'精致',shadow:.82,softness:.095,rim:.87,gloss:.92,stars:1,ink:.96,minDpr:2,maxDpr:2.65,pixels:5400000},
  lite: {label:'轻量',shadow:.49,softness:.048,rim:.14,gloss:.13,stars:0,ink:.86,minDpr:1.1,maxDpr:1.5,pixels:1800000}
} as const
export type RenderMode=keyof typeof styles
export function isRenderMode(value:unknown):value is RenderMode{
  return typeof value==='string'&&Object.hasOwn(styles,value)
}
export function renderRatio(mode:RenderMode,w:number,h:number,dpr:number){
  const {minDpr,maxDpr,pixels}=styles[mode]
  return Math.min(Math.max(minDpr,dpr),maxDpr,Math.sqrt(pixels/Math.max(w*h,1)))
}

export function renderStyle(){
  const uniforms={
    toon:{value:new Vector4()},
    starLight:{value:0},
    nightLight:{value:0},
    celBands:{value:false},
    economy:{value:false}
  }
  let mode:RenderMode='art',intensity=1
  function highlights(amount:number){
    intensity=Number.isFinite(amount)?Math.min(1.5,Math.max(0,amount)):1
    uniforms.toon.value.w=styles[mode].gloss*intensity
    uniforms.starLight.value=styles[mode].stars*intensity
  }
  function select(next:RenderMode){
    const s=styles[next]
    mode=next
    uniforms.toon.value.set(s.shadow,s.softness,s.rim,s.gloss)
    highlights(intensity)
    uniforms.celBands.value=next==='anime'
    uniforms.economy.value=next==='lite'
  }
  select(mode)
  return {uniforms,select,highlights,get mode(){return mode},get ink(){return styles[mode].ink},
    night(dark:boolean){uniforms.nightLight.value=Number(dark)}}
}
export type RenderStyle=ReturnType<typeof renderStyle>
