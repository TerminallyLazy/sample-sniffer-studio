// The map, evidence totals and Astra's tool share the same clock. Never add
// durations across references to compute coverage of a layered mix.
const sourceColors=['#75e7c1','#f6bd66','#b5a4ff','#78c5ff','#fa94b0','#aacf6e','#ff9770','#94ecf3',
 '#e8a47d','#6ad883','#df91f2','#e0da69','#668ff2','#ff7885','#46d4ce','#cfae8d']
function traceColor(index,colors=sourceColors){
 // Preserve the original swatches. Further rows and distinct cuts should
 // not wrap back to the same eight colours on a crowded target.
 return colors[index]??'hsl('+Math.round((index*137.508)%360)+' 78% '+(65+index%3*6)+'%)'
}
function timelineCoverage(links,end,onLayers=null){
 let until=0,seconds=0,overlap=0,previous=0
 const gaps=[],events=[],active=new Map()
 for(const m of links){
  const lo=Math.max(0,frame(m.at)/44100),hi=Math.min(frame(m.at+m.duration)/44100,end)
  if(hi<=lo)continue
  // A targeted check can straddle a cut already measured in this take.
  // The layer button counts other recordings, so use the same rule here.
  const key=m.asset??m
  events.push([lo,1,key],[hi,-1,key])
 }
 for(const [at,delta,key] of events.sort((a,b)=>a[0]-b[0])){
  if(active.size){
   seconds+=at-previous
   if(active.size>1&&at>previous){
    overlap+=at-previous
    onLayers?.(previous,at,active.keys())
   }
   until=at
  }else if(at-until>1/44100)gaps.push([until,at])
  previous=at
  const depth=(active.get(key)||0)+delta
  if(depth)active.set(key,depth)
  else active.delete(key)
 }
 if(end-until>1/44100)gaps.push([until,end])
 return {seconds:Math.min(seconds,end),overlap,gaps}
}
function traceData(project,links,index){
 const {target,refs}=project,length=secs(target)
 const rows=refs.map((a,i)=>({asset:a,index:i,color:traceColor(i),links:[],state:'',seconds:0,layeredSeconds:0}))
 const byId=new Map(rows.map(r=>[r.asset.id,r]))
 const ordered=[]
 for(const m of links){
  const row=byId.get(m.asset)
  if(!row||row.asset===target||row.asset.id===target.id||row.asset.pcm===target.pcm||
    index.ignoredReferences?.includes(m.asset)||index.ambiguousReferences?.includes(m.asset))continue
  if(![m.at,m.duration,m.sourceStart,m.sourceEnd].every(Number.isFinite)||m.at<0||m.duration<=0||
    m.sourceStart<0||frame(m.sourceEnd)<=frame(m.sourceStart)||frame(m.at+m.duration)<=frame(m.at)||frame(m.sourceEnd)>row.asset.pcm.length||frame(m.at+m.duration)>target.pcm.length)continue
  if(!m.windowOnly&&project.clips?.find(c=>c.id===m.clip)?.rejected)continue
  ordered.push({...m,row:row.index,rate:m.rate??(m.sourceEnd-m.sourceStart)/m.duration})
 }
 ordered.sort((a,b)=>a.at-b.at||a.row-b.row)
 const schedule=ordered.map((m,n)=>{
  const row=rows[m.row]
  const link={...m,number:n+1,local:row.links.length+1}
  row.links.push(link)
  return link
 })
 for(const row of rows){
  const id=row.asset.id
  row.state=row.links.length?'linked':index.ignoredReferences?.includes(id)?'duplicate of target':
    index.ambiguousReferences?.includes(id)?'duplicate reference':
    index.checkedReferences?.includes(id)?'no verified passage':
    index.pending?'checking':index.problem?'scan failed':'unchecked'
  row.seconds=timelineCoverage(row.links,length).seconds
 }
 // Merge adjacent intervals when a new cut starts in the same take.
 // Each row counts once, even if two measurements cross the same cut.
 const layers=[]
 let peak=null
 const coverage=timelineCoverage(schedule,length,(start,end,assets)=>{
  const ids=Array.from(assets,id=>{
   const row=byId.get(id)
   row.layeredSeconds+=end-start
   return row.index+1
  }).sort((a,b)=>a-b)
  let span=layers.at(-1)
  if(span?.end===start&&span.rows.length===ids.length&&ids.every((id,i)=>id===span.rows[i]))span.end=end
  else layers.push(span={start,end,rows:ids})
  if(!peak||ids.length>peak.rows.length||ids.length===peak.rows.length&&span.end-span.start>peak.end-peak.start)peak=span
 })
 return {rows,links:schedule,length,...coverage,layers,peak,
  sources:rows.filter(r=>r.links.length).length,checked:index.checkedReferences?.length??0,
  pending:!!index.pending,percent:index.percent,partial:!!index.partial,problem:index.problem}
}

function traceExample(row){
 const weight=m=>m.duration*(m.score??1)
 return row.links.reduce((best,m)=>!best||weight(m)>weight(best)?m:best,null)
}
// A page ends before the fifth NEW source. Repeated occurrences still
// appear in chronological order but never demand another listening pass.
function traceBatch(data,offset){
 const rows=[]
 let end=offset
 for(;end<Math.min(offset+192,data.links.length);end++){
  const m=data.links[end]
  if(m.local!==1)continue
  if(rows.length===4)break
  rows.push(data.rows[m.row])
 }
 return {rows,limit:end-offset}
}
function tracePair(row){
 const m=traceExample(row)
 // Use identical portions of each passage. Keep the original source
 // direction, pitch and sample rate so that differences remain audible.
 const span=m.sourceEnd-m.sourceStart
 const trim=Math.max(0,(1-1.6/Math.max(m.duration,span))/2)
 const bounds=(start,duration)=>[frame(start+duration*trim)/44100,frame(start+duration*(1-trim))/44100]
 return {row:row.index+1,asset:m.asset,passage:m.number,target:bounds(m.at,m.duration),source:bounds(m.sourceStart,span),
   speed:m.reverse?-m.rate:m.rate,pitch:m.pitch||0,polarity:m.polarity??1,...(m.method==='spectral'&&{method:'spectral',timing:'Approximate, 200 ms blocks. Polarity unknown.'})}
}
function traceReport(data,offset=0,limit=192){
 const time=t=>Number(t.toFixed(5))
 const passage=m=>[m.row+1,time(m.at),time(m.at+m.duration),time(m.sourceStart),time(m.sourceEnd),
  time(m.reverse?-m.rate:m.rate),m.pitch||0,m.polarity??1,m.method||'waveform']
 const page=data.links.slice(offset,offset+limit)
 return {
  ready:!data.pending&&!data.problem&&!data.partial,
  status:data.problem||(data.pending?'Comparing full recordings. Call trace_sources again.':data.partial?'Incomplete comparison':'Scan complete'),
  progress:data.pending?data.percent:undefined,targetSeconds:time(data.length),checkedReferences:data.checked,
  matchedReferences:data.sources,passageCount:data.links.length,mappedSeconds:time(data.seconds),
  layeredSeconds:time(data.overlap),unmappedSeconds:time(data.length-data.seconds),
  peakLayers:data.peak?.rows.length??(data.sources?1:0),layerIntervals:data.layers.length,
  peakOverlap:data.peak?{targetStart:time(data.peak.start),targetEnd:time(data.peak.end),rows:data.peak.rows}:null,
  gapCount:data.gaps.length,longestGaps:[...data.gaps].sort((a,b)=>(b[1]-b[0])-(a[1]-a[0])).slice(0,12).map(g=>g.map(time)),
  sources:data.rows.map(r=>{
   const best=traceExample(r)
   return {row:r.index+1,asset:r.asset.id,title:r.asset.name.slice(0,180),state:r.state,passages:r.links.length,
    ...(r.asset.source&&{catalogSource:{page:r.asset.source.page,license:r.asset.source.license}}),
    seconds:time(r.seconds),layeredSeconds:time(r.layeredSeconds),example:best?passage(best):null}
  }),
  columns:['row','targetStart','targetEnd','sourceStart','sourceEnd','speed (negative = reverse)','pitchSemitones','polarity','method'],
  offset,passages:page.map(passage),nextOffset:offset+page.length<data.links.length?offset+page.length:null,
  evidence:'Measured alignments in loaded takes. Phase uses 20 ms steps and average speed. Spectral checks use frequency changes in 200 ms blocks near a phase match. Their boundaries are approximate and polarity 0 means unknown. Joint checks confirm overlapping waveforms on independent samples. Combined joins consistent phase and direct checks. A negative speed indicates reversal. Polarity is independent. A match cannot establish authorship. Unmapped intervals may include masked samples.'
 }
}
