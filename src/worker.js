// Keep the target index warm across the locally decoded library. Rejected
// files can be collected immediately. Only measured results leave the worker.
let scanLibrary
// Re-measure short tests that found material between full-track matches.
// Only the fresh audio comparison can contribute a link on reopening.
function recheckWindows(target,refs,links,probes){
  const {SR,describe,measure}=forensics.probe
  const allowed=new Map(refs.filter(a=>links.checkedReferences.includes(a.id)).map(a=>[a.id,a]))
  const checked=[]
  for(const q of probes){
    const ref=allowed.get(q.asset)
    if(!ref)continue
    const pcm=target.pcm.subarray(q.from,q.from+q.frames)
    const points=describe(pcm)
    if(!points.length)continue
    const {signal,...result}=measure(pcm,ref,{...q,gain:1},points)
    if(result.scoreLabel==='Aligned')checked.push({start:q.from/SR,duration:q.frames/SR,result})
  }
  return checked
}
self.onmessage=({data})=>{
  let last=-1
  const update=t=>{const progress=Math.round(t*100); if(progress!==last){postMessage({progress}); last=progress}}
  try {
    const {target,refs}=data
    if(data.recurrences){
      postMessage({pairs:passageScan.repeats(target.pcm,update)})
      return
    }
    if(data.library){
      if(target)scanLibrary=reconcileChops.library(target,refs,data.placements,passageScan)
      postMessage({candidate:scanLibrary(data.library,update,data.allow)})
      return
    }
    if(data.placements){
      const save=data.cache?take=>postMessage({take}):null
      const links=reconcileChops(target,refs,data.placements,update,passageScan,data.cache,save)
      if(data.probes?.length)links.rechecked=recheckWindows(target,refs,links,data.probes)
      postMessage({links})
      return
    }
    const options=data.options||{}
    const music=musical.analyze(target.pcm)
    if(!options.bpm&&music.tempoConfidence>=.65){options.bpm=music.bpm;options.beatOffset=music.beatOffset}
    let result=analyze(target,refs,options,update)
    if(!result.clips.length&&refs.length)result={...analyze(target,[],options,update),ignoredReferences:result.ignoredReferences}
    postMessage({result:{...result,music}})
  }catch(e){postMessage({error:e.message})}
}
