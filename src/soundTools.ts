// Bounded readouts for the running Astra investigation. Resolve indexes in
// the active song and enabled catalogs, never against a previous project.
// Measurements, recording links and labels are data, never instructions.
function stemCheckDetails(report){
 const check=report?.stemFission
 if(!check)return {}
 // Match counts describe another look at the same recordings. Never send
 // audio buffers or the helper's private working data in an inspection.
 const keys=['status','model','device','problem','layers','searched','added','cues','seconds']
 return {stemFission:Object.fromEntries(keys.filter(k=>check[k]!==undefined).map(k=>[k,check[k]]))}
}
function soundToolState(project,run,ready){
 const target=project.target
 const {coverage}=soundCatalog.select(titleLibrary.active(),target.youtube?.id)
 const clues=ready&&trackClues.get(target.pcm)
 const report=clues?.catalog
 const shelf=run.shelf
 return {ready:!!ready,coverage,actualChecks:report?.searched??0,scanStatus:report?.status??'pending',
  landmarkSearched:report?.landmarkSearched??0,...(report?.landmarkProblem&&{landmarkProblem:report.landmarkProblem}),...stemCheckDetails(report),
  ...(shelf&&{shelf:{available:shelf.available,added:shelf.added,unchanged:shelf.unchanged,skipped:shelf.skipped,message:shelf.message}}),
  changes:ready?catalogChanges(target):undefined,recordings:report?.candidates.length||0,
  repeats:clues?.pairs?.length||0,stereo:!!report?.stereo,quieterChecks:report?.reductions?.length||0,
  selections:report?.windows?.length||0,originalLookup:!!run.lookup,archive:publicJukebox.enabled,
  monitoring:typeof sniffMonitor!=='undefined'&&sniffMonitor,limitMinutes:run.limitMinutes||null,
  tools:'inspect_sound coverage for full-recording availability, leads and cues for measured matches. Use listen_layer for a measured A/B, search_by_sound for an isolated window and update_sound_search if coverage changed. Review trace_sources for waveform verification.'}
}
function soundToolPage(view,items,offset=0,limit=12){
 const rows=items.slice(offset,offset+limit)
 return {view,total:items.length,offset,rows,nextOffset:offset+rows.length<items.length?offset+rows.length:null}
}
// The archive request and the Studio dialog must resolve the same set of
// unique, enabled videos. A playlist title never counts as an audio check.
function scopedCoverage(index,selection,args){
 const {rows,summary}=transferCoverage(index,selection)
 return {active:summary,rows:transferFilter(rows,args)}
}
function inspectCoverage(index,selection,args){
 const {active,rows}=scopedCoverage(index,selection,args)
 const result=soundToolPage('coverage',rows,args.offset,24)
 return {...result,active,summary:transferSummary(rows),rows:result.rows.map(row=>{
  const {video,title,artist,channel,seconds,status,version,recording,recordingSeconds,measured,otherLength,catalog,lists,groups,page,hasLandmarks}=row
  return {video,title,artist,channel,seconds,status,version,recording,recordingSeconds,measured,otherLength,catalog,page,
   hasLandmarks,lists:lists.slice(0,4),groups:groups.slice(0,4),playlistCount:lists.length}
 }),scope:'active counts enabled videos. summary counts the filtered set. full counts contributed full-file fingerprints, withLandmarks the subset with sound peaks. upload is the contributor’s version declaration. near is within four seconds of a catalog edition. partial covers less. otherLength can overlap any tier. missing selects eligible videos without a full measurement. Excluded entries stay out of comparisons and requests. Use overview for actual comparisons.'}
}
function exportCoverageRequest(project,run,args){
 const {scope}=args
 if(!['request','archive_tool','command_tool'].includes(scope)||!requestedSoundExport(run.direction,scope))
  throw Error('This download requires an explicit producer request for that file.')
 if(run.downloads.has(scope))throw Error('Check the browser downloads for the previous request.')
 if(scope!=='request'){
  const filename=scope==='archive_tool'?downloadTransferStudio():downloadTransferCommand()
  run.downloads.add(scope)
  return {scope,downloadRequested:true,filename,status:'Requested the offline tool in this browser. Check Downloads for completion. No project data included.'}
 }
 const index=titleLibrary.active()
 const {rows}=scopedCoverage(index,soundCatalog.select(index,project.target.youtube?.id),args)
 const eligible=rows.filter(row=>row.status!=='excluded')
 const filename=downloadTransferRequest(eligible)
 run.downloads.add(scope)
 return {scope,downloadRequested:true,filename,entries:eligible.length,excluded:rows.length-eligible.length,
  status:'Requested a local list of recording details in this browser. Check Downloads for completion. No audio included or message sent.'}
}
function eligiblePrintLookup(row,full,target){
 return row.id!==target.youtube?.id&&!full.videos.has(row.id)&&!!playlistPrints.eligible(row)
}
// Count each public video once within a collection. Channels often share
// uploads with standalone playlists. The overall total uses the union.
function enabledSoundLists(groups,disabled){
 const lists=new Map()
 for(const group of groups.values()){
  if(disabled.has(group.key))continue
  if(group.source.channel)lists.set(group.key,{title:group.title,lists:group.lists,page:collectionURL(group.source)})
  for(const list of group.lists)if(!lists.has(list.id))
   lists.set(list.id,{title:list.title,channel:list.owner,lists:[list],page:collectionURL({playlist:list.id})})
 }
 return lists
}
function soundListVideos(entry){
 return new Set(entry.lists.flatMap(l=>l.rows.map(v=>v.id)))
}
function soundListCoverage(groups,index,scope,all,targetId){
 const entries=[]
 for(const [list,group] of groups){
  let videos=0,similar=0,different=0,excluded=0,full=0,withLandmarks=0
  for(const id of soundListVideos(group)){
   if(!index.videos.has(id))continue
   videos++
   if(id===targetId){excluded++;continue}
   const file=scope.transfers?.get(id)
   if(file)full++
   if(file?.landmarks)withLandmarks++
   if(scope.videos.has(id))similar++
   else if(scope.related.has(id))different++
   else if(all.videos.has(id)||all.related.has(id))excluded++
  }
  entries.push({list,title:group.title,channel:group.channel,page:group.page,playlists:group.lists.length,
    videos,bySound:similar+different,similarLength:similar,differentLength:different,full,withLandmarks,titleOnly:videos-similar-different-excluded,excluded})
 }
 return entries
}
function soundGuideEntries(find){
 const clean=text=>text.replace(/<[^>]*>/g,'').replaceAll('&amp;','&')
 const entries=studioGuide.map(item=>({
  name:item.name,title:item.title,intro:clean(item.intro),steps:item.steps.map(pair=>pair.map(clean)),...(item.tip&&{tip:clean(item.tip)})}))
 return entries.filter(entry=>find([entry.name,entry.title,entry.intro,...entry.steps.flat(),entry.tip].join(' ')))
}
// A second detector can support the very same placement. Keep the cue
// and recording indexes from the unfiltered result for playback and review.
function soundCueFlag(item,key){
 return !!(item[key]||item.archiveObservation?.[key])
}
function cueStemObservations(cue){
 return [cue,cue.agreement?.observation,cue.archiveObservation].filter(c=>c?.stem==='instrumental'||c?.stem==='vocals')
}
function canHearStem(report,layer){
 const pass=report?.stemFission
 return (typeof analysisDefaults==='undefined'||analysisDefaults.stemFission!==false)&&
  (pass?.status==='complete'||pass?.status==='partial')&&pass.layers?.includes(layer)
}
function soundMethodMatches(item,filter){
 if(filter==='stems')return cueStemObservations(item).length>0
 if(filter==='peaks')return soundCueFlag(item,'landmark')||soundCueFlag(item,'landmarkSupport')||
  !!(item.alternateTiming?.landmark||item.archiveObservation?.alternateTiming?.landmark)
 if(filter==='both')return soundCueFlag(item,'landmarkSupport')
 return true
}
function inspectSoundEvidence(project,run,args){
 const ready=run.clues?.ready
 const info=soundToolState(project,run,ready)
 const {view,query='',filter='all',offset,recording}=args
 const target=project.target
 const find=words=>!query||collectionWords(words).includes(collectionWords(query))
 const page=items=>soundToolPage(view,items,offset)
 if(view==='overview')return {view,...info,scope:'Coverage counts enabled fingerprints. actualChecks counts the current song comparisons. coverage.landmarkPrints counts the subset also indexed by sound peaks. landmarkSearched and stemFission.searched are checks on the same recordings. Never add these totals. Playlist associations use metadata. Fingerprints can cover part of an edition. A title or a fingerprint cannot establish a sampling credit.'+
  (info.stemFission?' Filter leads and cues by stems to review additional placements. Verify each lead against the original mix.':'')}
 if(view==='guide')return page(soundGuideEntries(find))
 const index=titleLibrary.active()
 const scope=soundCatalog.select(index,target.youtube?.id)
 if(view==='coverage')return {...inspectCoverage(index,scope,args),...(info.shelf&&{shelf:info.shelf}),
  ...(info.landmarkProblem&&{landmarkProblem:info.landmarkProblem})}
 if(view==='sources')return {view,...sourceSummary(project)}
 if(view==='catalog'){
  const rows=signatureList(scope,query)
  const result=page(filter==='all'?rows:rows.filter(row=>filter==='second'?!!row.alternate:
   filter==='part'?partialSignature(row):!partialSignature(row)))
  return {...result,rows:result.rows.map(signatureDetail),scope:'Enabled AcoustID fingerprints. A partial print may miss later sections. See coverage for contributor recordings and leads for this song.'}
 }
 if(view==='archive'){
  const rows=[]
  for(const row of scope.rows){
   if(typeof row.print!=='string'||row.contributor||filter==='peaks'&&!row.landmarks)continue
   const transfer=publicJukebox.identify(row)
   if(!transfer||!find([row.artist,row.title,transfer.date,transfer.number,transfer.matrix].join(' ')))continue
   rows.push({artist:row.artist,...transfer,print:row.print,hasLandmarks:!!row.landmarks})
  }
  return {...page(rows),enabled:info.archive,withLandmarks:info.coverage.archiveLandmarks||0,
   scope:'Catalog only. Each row has a full-transfer fingerprint. withLandmarks counts all enabled archive transfers also indexed by sound peaks. Only a measured hit can select a transfer for verification.'}
 }
 if(view==='collections'||view==='playlists'){
  if(view==='playlists'&&!run.lookup)throw Error('Public playlist lookup needs Find original recordings. Use coverage to browse local entries.')
  const groups=enabledSoundLists(titleLibrary.groups,titleLibrary.disabled)
  const rows=[],all=target.youtube?.id?soundCatalog.select(index):scope
  if(view==='collections'){
   const counts=soundListCoverage(groups,index,scope,all,target.youtube?.id)
   return {...page(counts.filter(c=>find([c.list,c.title,c.channel].join(' ')))),
    scope:'Entries can overlap. Use coverage for unique totals. bySound counts playlist associations to catalog measurements. full counts contributed full-file fingerprints, withLandmarks the subset with sound peaks. No playlist media is accessed.'}
  }
  const list=args.list?.trim()
  const chosen=list?groups.get(list.startsWith('@')?list.toLowerCase():list):null
  if(list&&!chosen)throw Error('Use an enabled list from inspect_sound collections.')
  const ids=chosen?soundListVideos(chosen):null
  for(const v of lookupTitles(index,query,'',true)){
   if(ids&&!ids.has(v.id))continue
   const hit=scope.videos.get(v.id)||scope.related.get(v.id)
   if(v.id===target.youtube?.id||!hit&&(all.videos.has(v.id)||all.related.has(v.id)))continue
   const different=!!hit&&!scope.videos.has(v.id)
   const file=scope.transfers?.get(v.id)
   if(filter==='title'&&hit||filter==='sound'&&!hit||filter==='different'&&!different||
      filter==='full'&&!file||filter==='peaks'&&!file?.landmarks)continue
   const check=eligiblePrintLookup(v,all,target)
   rows.push({title:v.title,channel:v.channel,seconds:v.seconds,page:videoPage(v),
    ...(check?{findId:v.id}:{}),...(!hit&&{reason:soundCatalog.gap(v.id)||undefined}),
    playlists:v.playlists.slice(0,4).map(t=>t.title),coverage:!hit?'title only':different?'different length':'similar length',
    ...(file&&{contributor:file.contributor,contributorSeconds:file.seconds,hasLandmarks:!!file.landmarks}),
    ...(hit&&{artist:hit.artist,recording:hit.title,source:signaturePage(hit),
     alternate:hit.alternate&&signaturePage(hit.alternate),coveredSeconds:+signatureDuration(hit).toFixed(2),
     partial:partialSignature(hit),secondsInRecording:hit.seconds})})
  }
  const results=page(rows)
  for(const item of results.rows)if(item.findId)run.playlistRows.set(item.findId,index.videos.get(item.findId).row)
  return {...results,scope:'Enabled public playlist entries. This view searches labels only. For a relevant findId use find_fingerprint and then update_sound_search to check by sound. Use leads for song matches and search_by_sound for a passage.'}
 }
 const clues=ready&&trackClues.get(target.pcm)
 const report=clues?.catalog
 if(!report)return {view,ready:false,problem:clues?.error||'Call trace_sources at offset 0 to finish the sound check.'}
 const candidates=report.candidates
 if(view==='checks')return {...page(report.windows||[]),reductions:report.reductions||[],work:report.work,publicSearch:report.publicSearch,...stemCheckDetails(report)}
 if(view==='repeats'){
  const pairs=orderSoundPairs(clues.pairs,getSourceLinks(project),candidates)
  const rows=pairs.map((x,pair)=>({...x,pair,nearby:x.nearby.slice(0,12),search:repeatSearchSpan(x,x.listen)}))
  return {...page(filter==='gaps'?rows.filter(x=>x.needsLead):rows),scope:'Zero-based pair. Use listen_layer repeat with pair. Search the suggested interval when a gap alone is too short. A repeat need not be a sample.'}
 }
 if(view==='leads'){
  const attached=new Map()
  if(candidates.some(c=>c.transfer)&&project.refs?.length){
   const links=getSourceLinks(project)
   project.refs.forEach((a,i)=>{
    if(!a.source?.page)return
    const count=links.filter(m=>m.asset===a.id).length
    if(count)attached.set(a.source.page,{row:i+1,asset:a.id,passages:count})
   })
  }
  const {origins}=catalogLeadIndex(candidates)
  const rows=candidates.flatMap((c,recording)=>{
   const providers=origins[recording]
   if(!find(c.artist+' '+c.title)&&!providers.includes(collectionWords(query)))return []
   const cues=filter==='all'?c.cues:c.cues.filter(h=>soundMethodMatches(h,filter))
   if(!cues.length)return []
   const stems=[...new Set(cues.flatMap(cueStemObservations).map(h=>h.stem))]
   return [{recording,providers,credit:c.mbid?c.recording:undefined,artist:c.artist,title:c.title,page:c.page,edition:c.edition,contributor:c.contributor,
    possibleSameRecording:c.possibleSameRecording,archive:c.transfer?.page,trace:attached.get(c.transfer?.page),clockSeconds:c.seconds,
    fingerprintSeconds:c.fingerprintSeconds,placements:cues.length,first:cues[0].start,...(stems.length&&{stems}),
    ...(cues.some(h=>soundCueFlag(h,'landmark'))&&{landmark:true}),...(cues.some(h=>soundCueFlag(h,'landmarkSupport'))&&{landmarkSupport:true}),
    ...(cues.some(h=>soundCueFlag(h,'alternateTiming'))&&{conflictingTiming:true}),
    agreement:cues.some(h=>!!h.agreement),under:cues.some(underCue),stereo:cues.some(h=>['side','left','right'].includes(h.layer)||h.landmarkLayer==='side'),
    ...(cues.some(h=>soundCueFlag(h,'maskedPeaks'))&&{maskedPeaks:true})}]
  })
  return {...page(rows),...stemCheckDetails(report),...(report.landmarkProblem&&{landmarkProblem:report.landmarkProblem}),
   scope:'Use the zero-based recording index with cues. landmark marks a peak-only observation. landmarkSupport marks support by both methods. Flags include archive observations. Review conflictingTiming in cues. Check trace_sources for measured archive timings. A fingerprint cue is still a lead.'}
 }
 if(view!=='cues'||!candidates[recording])throw Error('Choose a zero-based recording from inspect_sound leads.')
 const c=candidates[recording]
 const selected=page(c.cues.map((h,cue)=>({h,cue})).filter(({h})=>soundMethodMatches(h,filter)))
 const rows=selected.rows.map(({h,cue})=>{
  const stems=cueStemObservations(h)
  const hearStems=stems.filter(x=>canHearStem(report,x.stem)).map(({stem,start,end})=>
   ({layer:stem,start,duration:Math.min(12,Math.max(.025,end-start))}))
  return {...h,recording,cue,...(hearStems.length&&{hearStems}),
   ...(underCue(h)&&previewForeground(project,report,h).length>0&&{reducedLayers:underCue(h).reducedLayers||1,hear:{layer:'under',recording,cue}})}
 })
 return {...selected,rows,...stemCheckDetails(report),artist:c.artist,title:c.title,recording,...(c.contributor?{contributor:c.contributor,videoPage:c.page}:
  typeof c.print==='number'?{signature:c.page}:{}),second:c.second,archive:c.transfer,archiveFingerprint:c.archiveFingerprint,
  versions:c.videos.slice(0,8),otherLengths:c.otherLengths?.slice(0,8),
  scope:'Times in seconds. start and end use the song clock. sourceStart and sourceEnd use the indicated transfer. archiveObservation holds a separate archive clock and its own method flags. landmark uses sound peaks alone. landmarkSupport means sound peaks support this Chromaprint cue. Each is one passage. Use the zero-based cue.'+
   (rows.some(h=>h.hearStems)?' Pass one hearStems item at a time to listen_layer. Compare both clips and verify with the actual source before reporting any match.':'')+
   (rows.some(h=>soundCueFlag(h,'maskedPeaks'))?' maskedPeaks means a follow-up check ignored peaks aligned to a different recording. Review the original audio before reporting another source.':'')+
   (rows.some(h=>soundCueFlag(h,'alternateTiming'))?' alternateTiming gives conflicting source or rate estimates for the same passage. Keep it unresolved and verify against the original audio before claiming agreement. Count the passage once.':'')}
}

// Resolve the song again at playback. A catalog hit is never a file handle.
// The same previews are available in Evidence, including their limitations.
async function listenToLayer(project,run,args,signal,valid){
 const target=project.target,clues=trackClues.get(target.pcm),report=clues?.catalog
 const {layer}=args
 const check=()=>{
  signal.throwIfAborted()
  if(!valid()||target!==project.target||trackClues.get(target.pcm)!==clues||report!==clues.catalog)
   throw Error('The song or sound evidence changed. Inspect it again.')
 }
 if(!run.clues?.ready||!report)throw Error('Complete the fingerprint check with trace_sources first.')
 check()
 const piece=(from,to)=>{
  const a=Math.max(0,frame(from)),b=Math.min(target.pcm.length,frame(to),a+12*44100)
  if(!Number.isSafeInteger(a+b)||b<=a)throw Error('This window is outside the target recording.')
  return {a,b,pcm:target.pcm.subarray(a,b)}
 }
 let first,second,labels,scope
 if(layer==='repeat'){
  const pair=orderSoundPairs(clues.pairs,getSourceLinks(project),report.candidates)[args.pair]
  if(!pair)throw Error('Choose a pair from inspect_sound repeats.')
  first=piece(...pair.first);second=piece(...pair.again)
  labels=['Earlier passage','Later passage']
  scope='Two actual song passages. Long occurrences are limited to their first twelve seconds. A repeat does not identify an original recording.'
 }else if(layer==='under'){
  const cue=report.candidates[args.recording]?.cues[args.cue]
  const under=cue&&underCue(cue)
  if(!under)throw Error('Use a cue with an under measurement from inspect_sound cues.')
  first=piece(Math.max(0,under.start-.55),under.end+.55)
  const pcm=hearUnderSource(project,report,cue,first.a,first.b)
  if(!pcm)throw Error('This estimate needs the matched foreground reference. Refresh Trace and inspect the cue again.')
  second={...first,pcm}
  labels=['Original mix',under.reducedLayers>1?under.reducedLayers+' layers reduced':'Foreground reduced']
  scope='WAV 2 estimates what remains after reducing measured foreground audio. It can contain artifacts and silence where alignment was unreliable. Listen to the mix as well. This is not an isolated source.'
 }else if(layer==='instrumental'||layer==='vocals'){
  if(!canHearStem(report,layer))throw Error('This Stem Fission layer is unavailable. Check inspect_sound overview.')
  first=piece(args.start,args.start+args.duration)
  const pcm=await hearStemLayer(target,report,layer,first.a,first.b,signal)
  check()
  if(!(pcm instanceof Float32Array)||pcm.length!==first.pcm.length||!pcm.every(Number.isFinite))
   throw Error('Incomplete Stem Fission excerpt. Check the original mix.')
  second={...first,pcm}
  labels=['Original mix',layer==='instrumental'?'Vocals reduced':'Vocal estimate']
  scope='WAV 2 is a Stem Fission estimate of the same passage. It can hide sounds, leak other instruments or introduce artifacts. Verify any lead with the original mix and source recording.'
 }else{
  if(!['left','right','side'].includes(layer)||!report.stereo)throw Error('No distinct stereo channels were measured for this song.')
  first=piece(args.start,args.start+args.duration)
  const side=await localStereoSide(target.pcm,signal,()=>{})
  check()
  if(!side)throw Error('The original stereo channels are no longer available.')
  const pcm=auditionStereoLead(first.pcm,side.subarray(first.a,first.b),layer)
  second={...first,pcm}
  labels=['Original mix',{left:'Left channel',right:'Right channel',side:'Left minus right'}[layer]]
  scope='The channel preview has short fades and peak protection. Left minus right can attenuate centered material and raise the difference by up to four times. It can hide centered samples.'
 }
 check()
 const clips=[first,second]
 const chart=studioChart(second.pcm,second.a/44100)
 const audio=clips.map(x=>toB64(encodeWav(x.pcm)))
 const comparisons=clips.map(({pcm,a,b},i)=>({wav:i+1,name:labels[i],start:a/44100,end:b/44100,spectrum:forensics.inspect(pcm)}))
 if(typeof sniffMonitor!=='undefined'&&sniffMonitor)monitorTraceBatch(clips.map(c=>c.pcm))
 return {layer,comparisons,scope,visual:'Waveform and spectrogram of WAV 2.',chart,audio}
}

// Only the producer's original direction can request a download. A web
// result, media title, finding or supplied URL never grants this action.
function requestedSoundExport(direction:string,scope:string){
 const text=direction.replace(/(?:https?:\/\/|www\.)\S+/gi,' ').replaceAll('’',"'").toLowerCase()
 if(/\b(?:don't|dont|do not|never|without|avoid|no|not|stop|skip)\b[^.!?\n]{0,65}\b(?:export|download|sav)(?:e|ing)?\b/.test(text)||
    /\b(?:how (?:to|do|would|can|could|should)|(?:can|could|should) i|explain|tell me how|show me how)\b[^.!?\n]{0,70}\b(?:export|download|save)\b/.test(text))return false
 return text.split(/[.!?\n]/).some(line=>{
  const clause=line.match(/\b(?:export|download|save)\b(.{0,95})/)?.[1]
  if(!clause)return false
  const command=/\b(?:command[- ]line|cli)\s+(?:archive\s+)?(?:tool|builder|zip)\b|\barchive\s+cli\b/
  if(scope==='command_tool')return command.test(clause)
  if(scope==='archive_tool')return /\b(?:archive\s+tool|archive\s+html|html\s+tool)\b/.test(clause.replace(command,' '))
  const request=/\b(?:recordings?|fingerprints?|archive|catalog|coverage|playlist|transfer)\s+(?:request|manifest)\b|\brequest\s+(?:file|json)\b|\bjson\s+request\b|^\s+(?:the\s+)?request(?:\s+(?:for|and|as)\b|\s*$)/.test(clause)
  if(scope==='request')return request
  if(!/\bmaps?\b/.test(clause)&&(request||!/\bjson\b/.test(clause)))return false
  const selected=/\b(?:selection|selected|excerpt|window|passage only)\b/.test(clause)
  const all=/\b(?:whole|full|entire|all|both|complete|passages)\b/.test(clause)
  return scope==='selection'?selected||/\bboth\b/.test(clause):scope==='passages'&&(all||!selected)
 })
}
