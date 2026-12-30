// Evidence is indexed by the output occurrence. A reused slice may occur
// several times with different speeds or entirely different source material.
function linkPlacements(project:Project){
 const length=secs(project.target)
 const spans=project.clips.map(c=>({id:c.id,at:c.at,duration:Math.min(length-c.at,clipDuration(project.slices,c))}))
    .filter(c=>c.duration>=.075).sort((a,b)=>a.at-b.at)
 if(!spans.length&&!project.clips.length){
  const w=Math.min(1.6,120/(project.bpm||120))
  for(let at=project.range?.[0]||0;at<(project.range?.[1]??length)-.075;at+=w){
   spans.push({id:'probe-'+spans.length,at,duration:Math.min(w,(project.range?.[1]??length)-at)})
  }
 }
 return spans
}
function newLinkIndex(project){
 return {project,target:project?.target,pcm:project?.target.pcm,buffers:[],cache:new WeakMap(),refs:[],key:'',matches:[],edits:[],heard:[],checkedReferences:[],ignoredReferences:[],ambiguousReferences:[],scannedSeconds:0,pending:false,percent:0,checked:0,partial:false,problem:'',task:null,timer:0,done:Promise.resolve(),finish:null}
}
let linkIndex=newLinkIndex(null)
// IDs can recur in another project or another take of a recording.
function sameLinkAudio(index,project){
 return !!project&&index.project===project&&index.target===project.target&&index.pcm===project.target.pcm&&
  index.refs.length===project.refs.length&&index.refs.every((a,i)=>a===project.refs[i]&&a.pcm===index.buffers[i])
}
function stopIndex(index){
 clearTimeout(index.timer);index.task?.terminate();index.task=null
 if(index.url)URL.revokeObjectURL(index.url)
 index.url=''
 index.configureLimit=null
 index.pending=false;index.finish?.()
}
function getSourceLinks(project,contributors=new Set()){
 const index=linkIndex
 if(!sameLinkAudio(index,project))return []
 let found=[...index.matches]
 const pcm=index.heard.length?new Map(project.refs.map(a=>[a.id,a.pcm])):null
 const end=m=>m.at+m.duration
 const position=(m,t)=>m.reverse?m.sourceEnd-(t-m.at)*m.rate:m.sourceStart+(t-m.at)*m.rate
 for(const m of index.heard){
  if(index.ignoredReferences.includes(m.asset)||index.ambiguousReferences.includes(m.asset))continue
  if(found.some(k=>snifferDSP.explainedByLayer(m,k,project.target.pcm,pcm)))continue
  const same=found.filter(k=>k.asset===m.asset)
  if(same.some(k=>k.at<=m.at+.03&&end(k)>=end(m)-.03))continue
  const overlap=same.filter(k=>k.windowOnly&&Math.min(end(k),end(m))-Math.max(k.at,m.at)>.04)
  if(!overlap.length){found.push(m);contributors.add(m);continue}
  // A direct check may extend beyond a shorter phase track. Only join
  // measurements that agree at both ends of the shared interval. Keep
  // other layers, competing alignments and manual timing edits intact.
  if(!(m.correlation>=.95&&m.spectral>=.9)||project.traceEdits?.some(e=>e.asset===m.asset))continue
  if(!overlap.every(k=>!!k.reverse===!!m.reverse&&(k.polarity??1)===1&&(k.pitch||0)===(m.pitch||0)&&
    Math.abs(k.rate-m.rate)<.003&&[Math.max(k.at,m.at),Math.min(end(k),end(m))].every(t=>Math.abs(position(k,t)-position(m,t))<.01)))continue
  const left=overlap.reduce((a,b)=>a.at<=b.at?a:b,m),right=overlap.reduce((a,b)=>end(a)>=end(b)?a:b,m)
  const at=left.at,duration=end(right)-at
  const sourceStart=(m.reverse?right:left).sourceStart,sourceEnd=(m.reverse?left:right).sourceEnd
  found=found.filter(k=>!overlap.includes(k))
  found.push(left===m&&right===m?m:{...m,at,duration,sourceStart,sourceEnd,rate:(sourceEnd-sourceStart)/duration,method:'combined'})
  contributors.add(m)
 }
 return found.sort((a,b)=>a.at-b.at)
}
function linkedEvidence(index,focus=''){
 if(index!==linkIndex||index.project!==p)return
 window.dispatchEvent(new CustomEvent('studio-links',{detail:{project:p,links:getSourceLinks(p),focus}}))
}
function measuredLink(at,length,r){
 const {asset,sourceStart,sourceEnd,rate,pitch,reverse,gain,score,correlation,spectral}=r
 const ref=p.refs.find(a=>a.id===asset)
 if(r.scoreLabel!=='Aligned'||!ref||asset===p.target.id)return
 if(!Number.isFinite(sourceStart)||sourceStart<0||!(sourceEnd>sourceStart)||frame(sourceEnd)>ref.pcm.length)return
 const duration=Math.min(length,(sourceEnd-sourceStart)/rate)
 if(!Number.isFinite(at+duration)||duration<=0||at<0||frame(at+duration)>p.target.pcm.length)return
 return {clip:'heard-'+frame(at)+'-'+asset,asset,at,duration,frames:frame(length),sourceStart,sourceEnd,rate,pitch,reverse,gain,score,correlation,spectral,windowOnly:true}
}
function saveMeasuredWindow(result){
 if(!sameLinkAudio(linkIndex,p)||result.ambiguous||result.subtracted)return
 let focus=''
 for(const r of result.results??[]){
  const m=measuredLink(result.start,result.duration,r)
  if(!m)continue
  linkIndex.heard=linkIndex.heard.filter(x=>x.clip!==m.clip)
  linkIndex.heard.push(m)
  focus||=m.asset
 }
 if(focus){
  const contributors=new Set()
  getSourceLinks(p,contributors)
  if(contributors.size)dirty=true
  linkedEvidence(linkIndex,focus)
 }
}
function comparisonProbes(project:Project){
 const index=linkIndex
 if(!sameLinkAudio(index,project))return project.probes||[]
 const probes=new Map<string,SourceProbe>()
 // A save made while the full scan is still in flight must not erase the
 // previous checks. Scores, gain, confidence and waveform data never travel.
 if(index.pending||index.problem){
  for(const q of project.probes||[])if(index.refs.some(a=>a.id===q.asset))probes.set(q.from+'|'+q.asset,q)
 }
 const visible=new Set()
 getSourceLinks(project,visible)
 for(const m of index.heard){
  if(!visible.has(m))continue
  const {asset,frames,rate,pitch,reverse}=m
  const from=frame(m.at),pos=frame(m.sourceStart),size=frame(m.sourceEnd)-pos
  probes.set(from+'|'+asset,{asset,from,frames,pos,size,rate,pitch,reverse})
 }
 return [...probes.values()]
}
function syncSourceLinks(force=false){
 if(busy)return
 const old=linkIndex,changed=old.project!==p||old.target!==p.target||old.pcm!==p.target.pcm
 if(changed)resetStudioActivity()
 const same=sameLinkAudio(old,p)
 // The last Astra report describes the previous set of takes. Keep the
 // report in Evidence, but never badge a fresh local scan as Astra's work.
 if(!changed&&!same&&typeof studioRun!=='undefined'&&studioRun.mode==='complete'){
   studioRun.mode='local';studioRun.media='';studioRun.resume=null
 }
 const placements=p.refs.length?linkPlacements(p):[]
 const key=JSON.stringify(placements)
 if(!force&&same&&old.key===key)return
 stopIndex(old)
 const index=linkIndex=newLinkIndex(p)
 index.key=key;index.refs=p.refs.slice();index.buffers=p.refs.map(a=>a.pcm)
 if(!changed&&!force)index.cache=old.cache
 if(!changed)index.heard=old.heard.filter(m=>index.refs.some(r=>r.id===m.asset&&old.refs.includes(r)&&old.buffers[old.refs.indexOf(r)]===r.pcm))
 if(!p.target.pcm.length||!index.refs.length){syncActivityControls();return}
 const added=index.refs.find(a=>!old.refs.includes(a))
 index.pending=true
 index.done=new Promise<void>(resolve=>index.finish=resolve)
 updateLinkStatus(index)
 // Coalesce a drag or a batch of incoming sources into a single worker.
 index.timer=setTimeout(()=>{
  function valid(){
   if(!index.pending)return false
   if(!busy&&index===linkIndex&&sameLinkAudio(index,p))return true
   // A canceled file import can return us to this exact project. Allow
   // the next render to restart any interrupted comparison.
   index.key=''
   stopIndex(index)
   return false
  }
  if(!valid())return
  function end(data){
   if(!valid())return
   stopIndex(index)
   if(data.error){
    index.problem=data.error
   }else{
    index.matches=data.links.matches
    for(const {start,duration,result} of data.links.rechecked||[]){
     const m=measuredLink(start,duration,result)
     // A live measurement made during the scan takes precedence.
     if(m&&!index.heard.some(x=>x.clip===m.clip))index.heard.push(m)
    }
    index.edits=data.links.edits??index.matches
    index.checkedReferences=data.links.checkedReferences??index.refs.map(a=>a.id)
    index.ignoredReferences=data.links.ignoredReferences??[]
    index.ambiguousReferences=data.links.ambiguousReferences??[]
    index.scannedSeconds=data.links.scannedSeconds??0
    index.checked=data.links.checked
    index.partial=!!data.links.truncated
   }
   updateLinkStatus(index)
   const focus=added&&index.matches.some(m=>m.asset===added.id)?added.id:index.matches[0]?.asset
   linkedEvidence(index,focus)
  }
  try{
   const url=URL.createObjectURL(new Blob([workScript],{type:'text/javascript'}))
   index.url=url
   index.task=new Worker(url)
   const watchdog=index.configureLimit=()=>{
    clearTimeout(index.timer)
    const minutes=analysisDefaults.limitMinutes
    if(minutes)index.timer=setTimeout(()=>end({error:'Source comparison timed out. Change the time limit in Analysis options.'}),minutes*60000)
   }
   watchdog()
   index.task.onmessage=({data})=>{
    if(!valid())return
    if(data.take){
      const a=index.refs.find(r=>r.id===data.take.id)
      if(a)index.cache.set(a,{key,pcm:a.pcm,take:data.take})
      return
    }
    if(data.progress!==undefined){
      if(data.progress>index.percent)watchdog()
      index.percent=data.progress
      if(data.progress%4===0)updateLinkStatus(index)
    }else end(data)
   }
   index.task.onerror=()=>end({error:'Could not compare cuts'})
   const audioOnly=({id,pcm,youtube})=>({id,pcm,youtube:youtube&&{id:youtube.id}})
   const cache=[]
   for(const a of index.refs){
     const saved=index.cache.get(a)
     if(saved?.pcm!==a.pcm||saved.take.id!==a.id)continue
     cache.push(saved.key===key?saved.take:{id:a.id,tracks:saved.take.tracks})
   }
   index.task.postMessage({target:audioOnly(p.target),refs:index.refs.map(audioOnly),placements,cache,
    ...(p.probes?.length&&{probes:p.probes})})
  }catch{end({error:'Could not start audio comparison'})}
 },160)
}
function linkPlan(project,links){
 const slices=project.slices.slice(),byId=new Map()
 for(const m of links){
  if(m.windowOnly)continue
  byId.set(m.clip,byId.has(m.clip)?null:m)
 }
 const pool=new Set(slices.map(s=>s.id))
 let n=0,count=0
 const clips=project.clips.map(c=>{
  const m=byId.get(c.id),source=project.refs.find(a=>a.id===m?.asset)
  const mix=project.slices.find(s=>s.id===c.slice)?.asset===project.target.id
  if(!m||!source||!mix||c.edited||c.confirmed||c.rejected||c.status==='manual'||c.mute||c.solo||c.at!==m.at)return c
  const {sourceStart:start,sourceEnd:end,rate,pitch,reverse,gain}=m
  if(!(start>=0&&end>start&&frame(end)<=source.pcm.length&&rate>=1/16&&rate<=16&&Math.abs(pitch)<=36&&gain>=0&&gain<=16))return c
  if(Math.abs((end-start)/rate-clipDuration(project.slices,c))>.003)return c
  let slice=slices.find(s=>s.asset===source.id&&frame(s.start)===frame(start)&&frame(s.end)===frame(end))
  if(!slice){
   if(slices.length>=4096)return c
   while(pool.has('L'+(++n))){}
   slice={id:'L'+n,asset:source.id,start,end}
   slices.push(slice)
  }
  count++
  return {...c,slice:slice.id,rate,pitch,reverse:!!reverse,gain,trimStart:0,trimEnd:0,edited:true,alternatives:[],score:clamp(m.score||0,0,1)}
 })
 return {count,slices,clips}
}
function useSourceLinks(){
 if(busy||story||reviewSession||studioBridge.codexRunning||linkIndex.pending||!sameLinkAudio(linkIndex,p))return
 const plan=linkPlan(p,linkIndex.edits)
 if(!plan.count)return notify('No unedited mix cuts to replace.')
 commit(()=>{p.slices=plan.slices;p.clips=plan.clips;sourceKey='';renderCache.clear()})
 notify('Rebuilt '+plan.count+' cuts from source audio · Undo available')
 syncActivityControls()
}

