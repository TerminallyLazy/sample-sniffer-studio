// A collision only takes height away from its neighbours. A dense run of
// hats at one end of a song should never flatten the rest of the recording.
function intervalRows(items,start,end){
 const slots=new Map(),ends=[]
 let group=[],last=-1
 const finish=()=>{for(const slot of group)slot.depth=ends.length}
 for(const item of [...items].sort((a,b)=>start(a)-start(b)||end(a)-end(b))){
  const left=frame(start(item)),right=frame(end(item))
  if(last<=left){finish();group=[];ends.length=0}
  let level=ends.findIndex(edge=>edge<=left)
  if(level<0)level=ends.length
  ends[level]=right;last=Math.max(last,right)
  const slot={level,depth:1}
  group.push(slot);slots.set(item,slot)
 }
 finish()
 return slots
}

// Match a correction only to the same measured occurrence, down to the
// sample. Scores and claimed links are never imported from this layer.
function passageBounds(m){return [frame(m.sourceStart),frame(m.sourceEnd),frame(m.at),frame(m.at+m.duration)]}
function passageId(asset,bounds){return asset+'|'+bounds.join('|')}
function sourceKeyFor(m){return m.origin||passageId(m.asset,passageBounds(m))}
function passageData(project,links,index){
 const base=traceData(project,links,index)
 const edits=new Map((project.traceEdits||[]).map(e=>[passageId(e.asset,e.from),e.to]))
 const swatches=new Map()
 const painted=base.links.map(m=>{
  const from=passageBounds(m),origin=passageId(m.asset,from)
  const sample=passageId(m.asset,from.slice(0,2))
  if(!swatches.has(sample))swatches.set(sample,traceColor(swatches.size,palette))
  // With more than one recording, keep a stable source colour across every
  // rail, target stripe and connector. A single take can colour each cut.
  const color=base.sources>1?base.rows[m.row].color:swatches.get(sample)
  const to=edits.get(origin)
  if(!to)return {...m,origin,from,color}
  const [s,e,a,b]=to
  return {...m,origin,from,color,adjusted:true,sourceStart:s/44100,sourceEnd:e/44100,at:a/44100,duration:(b-a)/44100,rate:(e-s)/(b-a)}
 })
 return traceData(project,painted,index)
}
function passageMove(bounds,side,part,delta,limit){
 const out=bounds.slice(),i=side==='source'?0:2
 const minimum=Math.min(bounds[i+1]-bounds[i],frame(.01))
 if(part==='start')out[i]=clamp(bounds[i]+delta,0,bounds[i+1]-minimum)
 else if(part==='end')out[i+1]=clamp(bounds[i+1]+delta,bounds[i]+minimum,limit)
 else{
  const shift=clamp(delta,-bounds[i],limit-bounds[i+1])
  out[i]+=shift;out[i+1]+=shift
 }
 return out
}
function revisedPassages(edits,m,to){
 const next=edits.filter(e=>passageId(e.asset,e.from)!==m.origin)
 if(!m.from.every((n,i)=>n===to[i]))next.push({asset:m.asset,from:m.from.slice(),to:to.slice()})
 return next
}

// Split only at actual overlap boundaries. A source from the lower bank
// stays on the lower side of the target, even when it enters first.
function targetStripes(links){
 const result=new Map(),events=[],active=new Set()
 for(const m of links){
  result.set(m,[])
  events.push({t:frame(m.at),on:true,m},{t:frame(m.at+m.duration),on:false,m})
 }
 let previous=0
 for(const {t,on,m} of events.sort((a,b)=>a.t-b.t)){
  if(t>previous&&active.size){
   const ordered=[...new Map([...active].map(hit=>[hit.row??hit,hit])).values()].sort((a,b)=>a.row-b.row||a.number-b.number)
   ordered.forEach((hit,level)=>{
    const spans=result.get(hit),last=spans.at(-1),depth=ordered.length
    if(last&&last.level===level&&last.depth===depth)last.end=t
    else spans.push({start:previous,end:t,level,depth})
   })
  }
  if(on)active.add(m);else active.delete(m)
  previous=t
 }
 return result
}

// A long sample can cross several cuts from the same recording. Compare
// the takes at one common target sample, keeping that group for a full turn.
function passageLayers(links,m,time=m.at){
 const start=frame(m.at),end=frame(m.at+m.duration)
 const wanted=clamp(frame(time),start,end-1)
 let anchor=null,distance=Infinity
 const spans=[]
 for(const hit of links){
  if(hit.row===m.row)continue
  const lo=Math.max(start,frame(hit.at)),hi=Math.min(end,frame(hit.at+hit.duration))
  if(lo>=hi)continue
  const sample=clamp(wanted,lo,hi-1),delta=Math.abs(sample-wanted)
  if(delta<distance){anchor=sample;distance=delta}
  spans.push({lo,hi,hit})
 }
 const rows=new Map([[m.row,m]])
 for(const {lo,hi,hit} of spans){
  if(lo<=anchor&&anchor<hi&&!rows.has(hit.row))rows.set(hit.row,hit)
 }
 return [...rows.values()].sort((a,b)=>a.row-b.row)
}
function mapHitTime(hit,source,time){
 if(!source)return time
 const ratio=clamp((time-hit.sourceStart)/(hit.sourceEnd-hit.sourceStart),0,1)
 return hit.at+hit.duration*(hit.reverse?1-ratio:ratio)
}
