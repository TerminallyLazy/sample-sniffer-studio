// For full recording catalogs only. Search in a separate local worker so older
// catalogs need no extra memory, and a stopped pass can be terminated.
async function runLandmarkPass(pcm:Float32Array,rows,signal:AbortSignal,progress,side?:Int16Array){
 const records=[],ids=[]
 for(const [id,{landmarks,seconds}] of rows.entries())if(landmarks){
  ids.push(id);records.push({landmarks,seconds})
 }
 if(!records.length)return
 signal.throwIfAborted()
 const url=URL.createObjectURL(new Blob([landmarkWorkerScript],{type:'text/javascript'}))
 let worker:Worker,cancel
 try{
  worker=new Worker(url)
  const result=await new Promise<any>((resolve,reject)=>{
   cancel=()=>reject(Error('Sound scan stopped.'))
   signal.addEventListener('abort',cancel,{once:true})
   worker.onerror=worker.onmessageerror=()=>reject(Error('Could not run sound peak search.'))
   worker.onmessage=({data})=>{
    if(data.error)return reject(Error('Could not compare sound peaks.'))
    if(data.percent!==undefined){
     progress((data.layer==='side'?'Sound peaks · Center reduced':'Sound peaks')+' · '+data.percent+'%')
     return
    }
    resolve(data.result)
   }
   worker.postMessage({pcm,records,side})
  })
  return {...result,ids}
 }finally{
  if(cancel)signal.removeEventListener('abort',cancel)
  worker?.terminate()
  URL.revokeObjectURL(url)
 }
}

// Count a second method only if both clocks, pitch, rate and orientation
// agree. Keep the observed bounds of a single measurement and never fill
// a gap between two different cuts.
function mergeLandmarkPass(base,peaks,records,seconds){
 if(!peaks)return base
 if(peaks.problem)return {...base,landmarkProblem:peaks.problem}
 const groups=new Map<number,any>(base.groups.map(r=>[r.id,{...r,cues:r.cues.slice()}]))
 const overlap=(a,b)=>Math.min(a.end,b.end)-Math.max(a.start,b.start)
 const at=(c,t)=>c.reverse?c.sourceEnd-(t-c.start)*c.rate:c.sourceStart+(t-c.start)*c.rate
 function agrees(a,b){
  if(a.reverse!==b.reverse||Math.abs(a.rate/b.rate-1)>.04||Math.abs(a.pitch-b.pitch)>.65)return false
  const start=Math.max(a.start,b.start),end=Math.min(a.end,b.end)
  return end-start>=Math.max(.2,.5*Math.min(a.end-a.start,b.end-b.start))&&
    Math.abs(at(a,start)-at(b,start))<=.24&&Math.abs(at(a,end)-at(b,end))<=.24
 }

 function collapseOverlaps(row,cue){
  // Adjacent Chromaprint grids can return two short fragments for one
  // continuous event. Prefer the independently observed peak interval only
  // when the two primary intervals overlap and their source clocks coincide.
  const matching=row.cues.filter(c=>!c.landmark&&!c.alternateTiming&&agrees(c,cue))
  if(matching.length!==2)return
  const [a,b]=matching,t=(Math.max(a.start,b.start)+Math.min(a.end,b.end))/2
  if(overlap(a,b)<.2||Math.abs(at(a,t)-at(b,t))>.1||Math.abs(a.rate/b.rate-1)>.018||
     Math.abs(a.pitch-b.pitch)>.3||a.layer!==b.layer)return
  const start=Math.min(a.start,b.start),end=Math.max(a.end,b.end)
  if(Math.abs(cue.start-start)>.25||Math.abs(cue.end-end)>.25)return
  const primary=a.frames>=b.frames?a:b
  row.cues=row.cues.filter(c=>c!==a&&c!==b)
  row.cues.push({...primary,start:cue.start,end:cue.end,sourceStart:cue.sourceStart,sourceEnd:cue.sourceEnd,
   pitch:cue.pitch,rate:cue.rate,peaks:cue.peaks,landmarkSupport:true,timingMethod:'peaks',
   ...(cue.layer==='side'&&{landmarkLayer:'side'}),...(cue.maskedPeaks&&{maskedPeaks:true})})
  return true
 }
 function timing({start,end,sourceStart,sourceEnd,rate,pitch,reverse,landmark,peaks,maskedPeaks}){
  return {start,end,sourceStart,sourceEnd,rate,pitch,reverse,landmark:!!landmark,...(peaks&&{peaks}),...(maskedPeaks&&{maskedPeaks:true})}
 }
 function conflict(c,cue){
  // A short Chromaprint match can fit an adjacent tempo bin on the same
  // sound. A dense run of peaks measures a continuous rate. Prefer that
  // clock only for this narrow case and stay inside the shared interval.
  const start=Math.max(c.start,cue.start),end=Math.min(c.end,cue.end)
  const middle=(start+end)/2
  if(!c.landmark&&!c.landmarkSupport&&c.reverse===cue.reverse&&c.end-c.start<3&&
     cue.frames>=16&&cue.peaks>=cue.frames*3&&Math.abs(c.pitch-cue.pitch)<.55&&
     Math.abs(c.rate/cue.rate-1)>.04&&Math.abs(at(c,middle)-at(cue,middle))<.2&&
     end-start>.75*(c.end-c.start)){
   const clip=t=>Math.max(cue.sourceStart,Math.min(cue.sourceEnd,Math.round(at(cue,t)*1000)/1000))
   const sourceStart=clip(cue.reverse?end:start),sourceEnd=clip(cue.reverse?start:end)
   if(sourceEnd>sourceStart)return {...cue,start,end,sourceStart,sourceEnd,alternateTiming:timing(c)}
  }
  return c.alternateTiming?c:{...c,alternateTiming:timing(cue)}
 }
 for(const hit of peaks.groups){
  const id=peaks.ids[hit.id],source=records[id]
  if(!source)continue
  const row=groups.get(id)||{id,cues:[],possibleSameRecording:false}
  for(const cue of hit.cues){
   if(!cue.landmark||![cue.start,cue.end,cue.sourceStart,cue.sourceEnd,cue.pitch,cue.rate].every(Number.isFinite)||
      !(cue.start>=0&&cue.end<=seconds+.001&&cue.start<cue.end&&cue.sourceStart>=0&&
       cue.sourceEnd<=source.seconds+.001&&cue.sourceStart<cue.sourceEnd&&cue.rate>0))continue
   if(row.cues.length>1&&collapseOverlaps(row,cue))continue
   const prior=row.cues.findIndex(c=>agrees(c,cue))
   if(prior!==-1){
    const c=row.cues[prior]
    if(!c.landmark)row.cues[prior]={...c,landmarkSupport:true,peaks:Math.max(c.peaks||0,cue.peaks||0),
     ...(cue.layer==='side'&&!c.landmarkSupport&&{landmarkLayer:'side'}),
     ...(cue.maskedPeaks&&!c.landmarkSupport&&{maskedPeaks:true})}
    continue
   }
   // Keep one lead for conflicting estimates on the same recording.
   // Do not label that conflict as support. Different sources can overlap.
   const other=row.cues.findIndex(c=>overlap(c,cue)>.55*Math.min(c.end-c.start,cue.end-cue.start))
   if(other<0)row.cues.push(cue)
   else row.cues[other]=conflict(row.cues[other],cue)
  }
  if(!row.cues.length)continue
  row.cues.sort((a,b)=>a.start-b.start)
  row.possibleSameRecording=!!(row.possibleSameRecording||hit.possibleSameRecording||
    longRecordingAlignment(row.cues,seconds,source.seconds))
  groups.set(id,row)
 }
 // Transformed, noisy runs of only eight or nine Chromaprint frames can
 // coincide by chance at catalog scale. Keep brief corroborated cuts, and
 // never use a missing or interrupted second measurement as negative evidence.
 if(base.passes&&peaks.passes&&!peaks.landmarkProblem&&
    (peaks.searched??peaks.ids.length)===peaks.ids.length){
  for(const id of peaks.ids){
   const row=groups.get(id)
   if(!row)continue
   row.cues=row.cues.filter(c=>c.landmark||c.landmarkSupport||c.layer==='phrase'||
    !(c.frames<10&&c.difference>=3&&(c.reverse||Math.abs(c.rate-1)>=.01)))
   if(!row.cues.length)groups.delete(id)
  }
 }
 const ordered=[...groups.values()].sort((a,b)=>Number(a.possibleSameRecording)-Number(b.possibleSameRecording)||
  a.cues[0].start-b.cues[0].start||a.id-b.id)
 const landmarkSearched=peaks.passes?Math.min(peaks.ids.length,peaks.searched??peaks.ids.length):0
 return {...base,groups:ordered,landmarkSearched,searched:Math.max(base.searched,landmarkSearched),
  ...(peaks.landmarkProblem&&{landmarkProblem:peaks.landmarkProblem}),...(peaks.stereo&&{stereo:true}),
  passes:base.passes+peaks.passes,comparisons:base.comparisons+peaks.comparisons}
}
