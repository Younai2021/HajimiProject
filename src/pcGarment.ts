import type * as T from 'three'
import type {Outfit} from './outfit'

/** All distances use the same Y-up model frame as the PC clip palette.
 * The bind arrays are immutable. coords includes Blender's corrective keys. */
export interface GarmentContext {
  root:T.Group
  parts:Map<string,T.Mesh>
  base:Float32Array
  coords:Float32Array
  bones:string[]
  palette:Float32Array
  weights:Float32Array
  joints:Uint8Array
  count:number
  faces:Uint16Array
}
export interface Garment {
  update:(outfit:Outfit)=>void
  covered?:(a:number,b:number,c:number,outfit:Outfit)=>boolean
  lift?:()=>number
}
