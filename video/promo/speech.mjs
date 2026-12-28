import { build } from 'esbuild'
const {outputFiles}=await build({stdin:{contents:`
  export * from './video/lipsync/index.ts'
  export {speechLevels} from './src/articulation.ts'
  export {expressions} from './src/expressionRig.ts'
`,resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',write:false})
export const speech=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'))
