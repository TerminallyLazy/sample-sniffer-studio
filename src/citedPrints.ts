// Follow public recording leads beyond the enabled playlists. Use only
// the current session's own search results, never a project title, file
// name, or free-form query supplied by the agent. No audio leaves the tab.
// These temporary measurements do not expand the browser's saved catalogs.
function newCitedPrintSearch(project,fetchPrint,signal:AbortSignal,progress){
 const target=project.target
 const observed=new Map<string,SourceVideo>(),cited=new Map()
 const processed=new Set<string>(),checked=new Set<string>(),tested=new Set<number>()
 let running:Promise<void>|null=null,done=false,added=0
 const stats={requests:0,available:0,searched:0,matched:0,alreadyCompared:0,noPrint:0,skipped:0,errors:0,problem:''}
 const name=c=>catalogName(c.artist)+'\n'+catalogName(c.title)
 function observe(videos){
  for(const video of videos){
   if(!video.channel||!video.seconds||video.id===target.youtube?.id)continue
   observed.set(video.id,video)
  }
 }
 function cite(recording,urls){
  if(!urls?.length)return
  const links=urls.map(raw=>parseCrateLink(raw)).filter(link=>link&&!link.isPlaylist).map(link=>link.id)
  const key=creditKey(recording),seen=cited.get(key)
  cited.set(key,{artist:recording.artist,title:recording.title,links:[...new Set([...(seen?.links||[]),...links])]})
 }
 function pending(){
  const tasks=[]
  for(const [key,item] of cited){
   if(processed.has(key))continue
   const credit=project.credits?.find(c=>creditKey(c)===key)
   if(!credit)continue
   const ref=creditedAudio(credit,project)
   if(ref&&getSourceLinks(project).some(m=>m.asset===ref.id))continue
   const fits=Array.from(observed.values()).filter(v=>!checked.has(v.id)&&publicCreditSpans(v,item))
   const video=fits.find(v=>item.links.includes(v.id))||fits.find(v=>catalogKeys(v).includes(name(item)))||fits[0]
   if(video)tasks.push({video,key,item,spans:publicCreditSpans(video,item)})
  }
  return tasks
 }
 function issue(error){
  stats.errors++
  stats.problem=error?.message||'Public fingerprint lookup was unavailable.'
 }
 async function perform(tasks,valid){
  const confirm=()=>{
   signal.throwIfAborted()
   if(!valid()||project.target!==target)throw Error('The song changed during fingerprint lookup.')
  }
  const clips=trackClues.get(target.pcm),prior=clips?.catalog
  if(!prior||!['complete','empty'].includes(prior.status))return
  const scope=soundCatalog.select(titleLibrary.active(),target.youtube?.id)
  const known=(item,video)=>scope.rows.some(row=>!row.contributor&&name(row)===name(item)&&signatureDurationFits(video.seconds,row.seconds))
  const covered=new Set<PrintID>(scope.rows.map(row=>row.print))
  const records:RecordingSignature[]=[],index={videos:new Map()}
  // Keep an interrupted lookup visibly distinct from a measured non-match.
  // A later resolve_sources pass may finish the pending checks.
  const checks=(prior.publicChecks||[]).filter(r=>!r.deferred)
  stats.skipped=0
  for(const {video,key,item,spans} of tasks){
   confirm()
   if(checked.has(video.id))continue
   processed.add(key);checked.add(video.id)
   const check={id:video.id,artist:item.artist,title:item.title,page:videoPage(video),status:'Lookup unavailable',fingerprint:''}
   checks.push(check)
   if(scope.videos.has(video.id)||known(item,video)){check.status='In the enabled catalog';stats.alreadyCompared++;continue}
   progress('Checking a public fingerprint · '+video.title)
   try{
    stats.requests++
    const result=await fetchPrint(video.id,spans)
    confirm()
    if(result.status!=='found'){
     check.status=result.status==='ambiguous'?'Several possible versions':result.status==='no-recording'?'No confident recording ID':'No matching fingerprint'
     stats.noPrint++;continue
    }
    const row=readSignaturePack({...builtInSignatures,records:[result.record]}).records[0]
    if(row.videos.length!==1||row.videos[0]!==video.id||name(row)!==name(item)||
       !signatureDurationFits(video.seconds,row.seconds)){check.status='Recording details differ';stats.noPrint++;continue}
    check.fingerprint=signaturePage(row)
    if(covered.has(row.print)||tested.has(row.print)){check.status='Already checked';stats.alreadyCompared++;continue}
    // A second upload of the submitted song must not become its own source.
    const library=soundCatalog.select(titleLibrary.active())
    const self=target.youtube?.id&&(library.videos.get(target.youtube.id)||library.related.get(target.youtube.id))
    if(scope.self?.has(row.acoustid)||row.mbid&&scope.self?.has(row.mbid)||
       self&&(self.acoustid===row.acoustid||(self.mbid&&self.mbid===row.mbid))){
     check.status='Excluded for this song';continue
    }
    check.status='Comparison unavailable'
    stats.available++;tested.add(row.print)
    records.push(row)
    index.videos.set(video.id,{row:video})
   }catch(error){
    confirm();issue(error)
    // Respect a service interruption instead of retrying against each lead.
    const deferred=new Set()
    for(const next of tasks){
     const {video,item}=next
     if(checked.has(video.id)||deferred.has(video.id))continue
     deferred.add(video.id)
     checks.push({id:video.id,artist:item.artist,title:item.title,page:videoPage(video),status:'Not checked · lookup interrupted',deferred:true})
    }
    stats.skipped=deferred.size
    break
   }
  }
  confirm()
  let results,leads=[]
  if(records.length){
   try{
    results=await runSignatureWorker(target.pcm,clips.pairs,records,signal,progress)
    confirm()
    leads=recordingHits(results,records,index).map(c=>({...c,origin:'public research'}))
    if(results.searched)for(const row of records){
     const note=checks.find(entry=>entry.id===row.videos[0])
     note.status=leads.some(c=>c.print===row.print)?'Fingerprint lead':'No close alignment'
    }
    stats.searched+=results.searched
    stats.matched+=leads.length
    added+=leads.length
   }catch(error){confirm();issue(error)}
  }
  confirm()
  const compared=results?.searched||0
  const more=compared?records:[]
  if(trackClues.get(target.pcm)!==clips)return
  // New object, deliberately without the local-only scan cache stamp.
  // Later scans recalculate their own scope, including after an online run.
  clips.catalog={...prior,status:compared?'complete':prior.status,publicSearch:{...stats},publicChecks:checks,
   available:prior.available+records.length,searched:prior.searched+compared,
   partial:prior.partial+records.filter(partialSignature).length,
   passes:(prior.passes||0)+(results?.passes||0),comparisons:(prior.comparisons||0)+(results?.comparisons||0),
   signatureSeconds:prior.signatureSeconds+Math.round(more.reduce((n,r)=>n+signatureDuration(r),0)),
   candidates:[...prior.candidates,...leads]}
  rememberPublicChecks(prior,clips.catalog,more,leads)
  if(typeof mapProgress==='function')mapProgress()
 }
 async function advance(valid,deadline){
  if(!running){
   const tasks=pending()
   if(!tasks.length)return {finished:true,newMatches:0,...stats}
   added=0;done=false
   running=perform(tasks,valid).catch(error=>{if(!signal.aborted)issue(error)}).finally(()=>{done=true})
  }
  let timer
  try{
   const time=Math.min(18000,Math.max(0,deadline-Date.now()-4500))
   await Promise.race([running,new Promise(resolve=>timer=setTimeout(resolve,time))])
  }finally{clearTimeout(timer)}
  signal.throwIfAborted()
  if(!done)return {finished:false,newMatches:0,...stats}
  running=null
  return {finished:true,newMatches:added,...stats}
 }
 return {observe,cite,advance}
}
