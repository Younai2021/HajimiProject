// Classic worker: MediaPipe loads its WASM glue with importScripts.
// A worker owns one detector. Only numeric landmarks or face coefficients leave it.
let detector,kind
self.onmessage=async ({data})=>{
  const {assets,frame,time}=data
  try{
    if(assets){
      const {FaceLandmarker,PoseLandmarker,HandLandmarker}=await import(assets.sdk)
      kind=data.kind
      if(kind){
        const detectorType=kind==='pose'?PoseLandmarker:HandLandmarker
        detector=await detectorType.createFromOptions({
          wasmLoaderPath:assets.loader,wasmBinaryPath:assets.wasm
        },{
          baseOptions:{modelAssetPath:assets.model},runningMode:'VIDEO',
          ...(kind==='pose'?{numPoses:1,outputSegmentationMasks:false}:{numHands:2})
        })
        self.postMessage({ready:true})
        return
      }
      detector=await FaceLandmarker.createFromOptions({
        wasmLoaderPath:assets.loader,wasmBinaryPath:assets.wasm
      },{
        baseOptions:{modelAssetPath:assets.model},runningMode:'VIDEO',numFaces:1,
        outputFaceBlendshapes:true,outputFacialTransformationMatrixes:true
      })
      self.postMessage({ready:true})
      return
    }
    const result=detector.detectForVideo(frame,time)
    if(kind==='pose'){
      self.postMessage({pose:result.worldLandmarks[0]??[]})
      return
    }
    if(kind==='hand'){
      const hands=result.worldLandmarks.map((points,i)=>{
        const side=result.handedness[i][0]
        return {points,left:side.categoryName==='Left',score:side.score}
      })
      self.postMessage({hands})
      return
    }
    const matrix=result.facialTransformationMatrixes[0]?.data
    const shapes=result.faceBlendshapes[0]?.categories
    const face=matrix&&shapes?{matrix,scores:Object.fromEntries(shapes.map(v=>[v.categoryName,v.score]))}:null
    self.postMessage({face})
  }catch(error){
    self.postMessage({error:String(error)})
  }finally{frame?.close()}
}
