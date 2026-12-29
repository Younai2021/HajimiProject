import bank from '../哈基米配音/动作库.json'
import {makeTake} from './interactionAudio'
import type {Recording} from './articulation'

// The WAV starts at frame zero, including any lead-in and effects. Only
// the dry voice has syllable and energy data, relative to offsetMs.
const cues=new Map(bank.lines.map(line=>{
  const {id,offsetMs,voiceMs}=line,clip:Recording=line.clips[0]
  const voice={...line,clips:[{...line.clips[0],durationMs:voiceMs}]}
  const {track}=makeTake(voice,0)
  return [id,{clip,offsetMs,voiceMs,track,levels:Float32Array.from(line.levels)}]
}))

export function libraryMouth(id:string,time:number){
  const cue=cues.get(id)
  if(!cue)return
  const ms=time*1000-cue.offsetMs
  if(ms>=0&&ms<cue.voiceMs)return cue.track(ms,cue.levels)
}

export function libraryAudio(audio:HTMLAudioElement,onFailure:()=>void){
  let id='',duration=0,serial=0,stall=0
  audio.preservesPitch=true
  audio.volume=.72
  function pause(){
    serial++
    audio.pause()
  }
  function stop(){
    pause()
    id='';duration=stall=0
  }
  function failed(token:number){
    if(token!==serial||!id)return
    stop()
    onFailure()
  }
  function select(key:string){
    stop()
    const clip=cues.get(key)?.clip
    if(!clip)return
    id=key
    duration=clip.durationMs/1000
    audio.src=clip.url??'./哈基米配音/'+clip.file
  }
  function sync(time:number,playing:boolean,rate:number,seek=false){
    if(!id)return
    if(audio.defaultPlaybackRate!==rate)audio.defaultPlaybackRate=rate
    if(audio.playbackRate!==rate)audio.playbackRate=rate
    if(time>=duration){
      if(!audio.paused)pause()
      return
    }
    if(seek||audio.paused){
      stall=0
      audio.currentTime=time
    }
    if(!playing){pause();return}
    if(!audio.paused)return
    const token=++serial
    audio.play().catch(()=>failed(token))
  }
  function advance(time:number,delta:number){
    if(!id||!delta||time>=duration)return time+delta
    if(audio.ended)return Math.max(duration,time+delta)
    // Keep the skeleton, expression and lips on the same media clock.
    // A stalled decoder must not freeze a gesture indefinitely.
    if(audio.currentTime>time){
      stall=0
      return audio.currentTime
    }
    stall+=delta/audio.playbackRate
    // Device startup and explicit seeks can take longer than a frame,
    // especially the first time an offline page opens an audio output.
    const starting=audio.currentTime===0||audio.readyState<3||audio.seeking
    if(stall<(starting?1.5:.65))return time
    failed(serial)
    return time+delta
  }
  return {select,sync,stop,advance,pose:(time:number)=>id?libraryMouth(id,time):undefined}
}
