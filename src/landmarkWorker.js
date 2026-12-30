// A centered voice can obscure an off-center cut. Search the stereo
// difference on its own clock, after searching the original unmodified mix.
// Both methods count a recording once even if multiple layers line up.
function compareLandmarkChannels(pcm,records,side,notify){
 function scan(samples,layer){
  let last=-1
  return searchLandmarks(samples,44100,records,fraction=>{
   const percent=Math.min(100,Math.round(100*fraction))
   if(percent>last){last=percent;notify({percent,layer})}
  })
 }
 const result=scan(pcm,'mix')
 if(!side||side.length!==pcm.length)return result
 try{
  const extra=scan(stereoListeningLane(pcm,side,'side'),'side')
  result.passes+=extra.passes
  result.comparisons+=extra.comparisons
  for(const group of extra.groups){
   const cues=group.cues.map(c=>({...c,layer:'side'}))
   result.groups.push({...group,cues,possibleSameRecording:false})
  }
  result.stereo=true
 }catch{result.landmarkProblem='Could not check center-reduced sound peaks. Rescan to retry.'}
 return result
}
if(typeof self!=='undefined')self.onmessage=({data:{pcm,records,side}})=>{
 try{
  const result=compareLandmarkChannels(pcm,records,side,value=>self.postMessage(value))
  self.postMessage({result})
 }catch{self.postMessage({error:true})}
}
