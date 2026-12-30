// SPDX-License-Identifier: MIT
// MiniLM chooses measurements. Only the operator's settings and an
// explicit export command can request actions with external effects.
function browserToolAllowed(name,args){
 if(name==='resolve_sources')return typeof args.revision==='string'&&Object.keys(args).length===1
 if(name==='inspect_sound')return ['overview','coverage','leads','cues','checks','repeats','sources'].includes(args.view)
 if(name==='export_sound_map')return ['selection','passages','request'].includes(args.scope)
 return ['inspect_studio','trace_sources','search_by_sound','rank_candidates','listen_layer','update_sound_search'].includes(name)
}
function browserOfflineRequest(direction){
 return /\b(?:offline|local(?:ly)? only|on[- ]device only|(?:skip|no|avoid|without|do not|don't|never)\b[^.!?\n]{0,45}\b(?:online|internet|network|archive|web|external|remote|library of congress|download|fetch|lookup|look up)\b)/i.test(direction.replaceAll('’',"'"))
}
function browserSubjects(direction,ranked){
 const topics=new Set(['sources'])
 const check=(name,rule)=>{if(rule.test(direction))topics.add(name)}
 check('layers',/\b(vocals?|instrumental|under(?:neath)?|behind|isolat\w*|quiet\w*|background|backing|layers?|stems?|foreground|hidden)\b/i)
 check('stereo',/\b(stereo|pan(?:ning|ned)?|left (?:channel|side|and right)|right (?:channel|side))\b/i)
 check('frequency',/\b(frequenc\w*|treble|low[- ]end|spectrum|spectral peaks|bass content)\b/i)
 check('overlap',/\b(overlap\w*|simultaneous\w*|same time|on top of each other)\b/i)
 check('coverage',/\b(coverage|playlists?|catalog\w*|titles?|how many recordings|library)\b/i)
 check('speed',/\b(revers\w*|backward\w*|slower|faster|speed|rate|pitch\w*|chopp\w*|flipped)\b/i)
 check('repeats',/\b(repeat\w*|recur\w*|loops?|again|reused)\b/i)
 check('music',/\b(tempo|bpm|key|scale|meter|downbeat)\b/i)
 check('gaps',/\b(gap\w*|unidentified|unmapped|untraced|miss\w*|unexplained|uncovered)\b/i)
 check('verification',/\b(verif\w*|confirma\w*|waveforms?|reliable|evidence|prove\w*)\b/i)
 for(const [k,score] of ranked){
  if(score>=.43)topics.add(k)
 }
 const behind=/\b(?:remove|behind|beneath|without|under\w*|reduce|minus|take out)\b.{0,40}\b(?:vocals?|voic\w*|sing\w*|rap\w*|speech)\b/i
 const isolate=/\b(?:isolate|just|only|solo|separate|measure)\b.{0,24}\b(?:vocals?|voice|sing\w*|rap\w*)\b/i
 if(behind.test(direction)||/\b(instrumental|backing)\b/i.test(direction)){
  topics.add('instrumental')
  if(!isolate.test(direction))topics.delete('vocals')
 }
 if(isolate.test(direction))topics.add('vocals')
 if(topics.has('vocals')||topics.has('instrumental'))topics.add('layers')
 return topics
}
function browserPassages(direction,range,seconds){
 const times=[],problems=[]
 const add=(start:number,end?:number)=>{
  if(!(start>=0&&start<seconds&&seconds>=.5)||end!==undefined&&(end<=start||end>seconds+.001)){
   problems.push('Outside this song · '+timecode(start));return
  }
  const lo=Math.min(start,seconds-.5),hi=Math.min(seconds,end??(lo+6))
  if(hi-lo<.5){problems.push('Choose at least half a second at '+timecode(lo));return}
  for(let a=lo;a<hi;){
   const b=Math.min(hi,a+12),pos=Math.min(a,b-.5)
   if(!times.some(r=>Math.abs(r.start-pos)<1/44100&&Math.abs(r.duration-b+pos)<1/44100))
    times.push({start:pos,duration:b-pos})
   a=b
  }
 }
 const stamp=t=>t.includes(':')?t.split(':').reduce((a,n)=>a*60+Number(n),0):Number.parseFloat(t)
 const clock=/(?:\b(?:at|from|between)\s+)?(\b\d{1,3}:[0-5]\d(?:\.\d+)?|\b\d+(?:\.\d+)?\s*(?:s|sec(?:ond)?s?)\b)(?:\s*(?:-|–|—|to|through|until|and(?=\s+\d+:))\s*(\d{1,3}:[0-5]\d(?:\.\d+)?|\d+(?:\.\d+)?\s*(?:s|sec(?:ond)?s?)\b))?/gi
 for(const match of direction.matchAll(clock)){
  // "At 0:12 and 0:45" asks for two cues, "between" describes a span.
  const separate=/\sand\s/i.test(match[0])&&!/^between/i.test(match[0])
  add(stamp(match[1]),match[2]&&!separate?stamp(match[2]):undefined)
  if(separate)add(stamp(match[2]))
 }
 if(!times.length&&!problems.length&&range&&/\b(selected|selection|this (phrase|passage|part|region|section|range|cut))\b/i.test(direction))add(range[0],range[1])
 if(!times.length&&!problems.length&&seconds>=.5){
  if(/\b(?:intro|opening|beginning|at the start)\b/i.test(direction))add(0)
  if(/\b(?:middle|halfway|midpoint)\b/i.test(direction))add(Math.max(0,seconds/2-3))
  if(/\b(?:outro|ending|at the end|last few seconds)\b/i.test(direction))add(Math.max(0,seconds-6))
 }
 return {times,problems}
}
async function browserTrace(call,signal){
 let first,offset=0
 const passages=[]
 for(;;){
  signal.throwIfAborted()
  const page=await call('trace_sources',{offset})
  if(!page.ready){
   // A partial or failed comparison cannot become ready by polling.
   if(!page.pendingSoundScan&&page.crateSearch?.finished!==false&&page.progress===undefined)
    throw Error(page.status||'Incomplete source comparison.')
   await new Promise(r=>setTimeout(r,60))
   continue
  }
  if(!first)first=page
  if(page.mapRevision!==first.mapRevision)throw Error('Source map changed during the investigation.')
  passages.push(...page.passages)
  if(page.nextOffset==null)break
  if(page.nextOffset<=offset)throw Error('The source map stopped advancing.')
  offset=page.nextOffset
 }
 if(passages.length!==first.passageCount)throw Error('Incomplete source map.')
 // Only numerical values and labels are included in the report.
 const {audio,chart,...data}=first
 return {...data,passages}
}
async function browserRows(call,view,params={}){
 const out=[]
 let offset=0
 for(;;){
  const page=await call('inspect_sound',{view,...params,offset})
  if(!page.rows)return out
  out.push(...page.rows)
  if(page.nextOffset==null)return out
  if(page.nextOffset<=offset)throw Error('The sound evidence stopped advancing.')
  offset=page.nextOffset
 }
}
function browserListeningPlan(map,cues,repeats,requested,topics){
 // The whole-song pass covers all sources. Spend extra searches on
 // specific questions and unexplained recurrences, longest first.
 const windows=[...requested]
 if(!windows.length&&['layers','frequency','stereo'].some(k=>topics.has(k))){
  const point=cues.find(c=>c.hearStems?.length)||cues.find(c=>c.hear)||map.peakOverlap
  const start=point?.start??point?.targetStart??0
  if(map.targetSeconds-start>=.5)windows.push({start,duration:Math.min(6,map.targetSeconds-start)})
 }
 if(!windows.length&&(topics.has('gaps')||topics.has('repeats'))){
  const missing=repeats.filter(x=>x.needsLead&&x.search)
  for(const [a,b] of [...missing.map(r=>r.search),...map.longestGaps]){
   if(b-a<.5||windows.some(w=>w.start<b&&w.start+w.duration>a))continue
   windows.push({start:a,duration:Math.min(12,b-a)})
   if(windows.length===3)break
  }
 }
 return windows
}

function browserReport(data){
 const {topics,map,info,leads,cues,repeats,windows,levels,coverage,music,issues,downloads}=data
 const num=(v,d=2)=>String(+v.toFixed(d))
 const count=(n,label)=>studioCount(n,label)
 const clock=t=>timecode(t,2)
 const span=(a,b)=>clock(a)+'–'+clock(b)
 const name=c=>[c.artist,c.title].filter(Boolean).join(' — ')
 const lines=[]
 if(topics.has('music')){
  const components=[music?.bpm&&num(music.bpm)+' BPM',music?.key,music?.bpm&&Number.isFinite(music.beatOffset)&&'Beat offset '+num(music.beatOffset,3)+' s']
  if(components.some(Boolean))lines.push('Estimated · '+components.filter(Boolean).join(' · '))
  else lines.push('No reliable tempo or key estimate.')
 }
 if(coverage)lines.push(count(coverage.videos,'playlist video')+' · '+coverage.full+' full-file contributions · '+coverage.nearLength.toLocaleString()+' similar lengths · '+coverage.partial.toLocaleString()+' partial · '+coverage.titlesOnly.toLocaleString()+' title only'+(coverage.excluded?' · '+coverage.excluded+' excluded':''))
 for(const w of windows){
  const {start,duration,result,rank}=w
  const matched=[...new Set(map.passages.filter(r=>r[1]<start+duration&&r[2]>start).map(r=>r[0]))]
  const labels=matched.map(row=>map.sources[row-1].title)
  const detail=result?.problem||[result?.searched&&count(result.searched,'fingerprint')+' checked',result?.totalCandidates&&count(result.totalCandidates,'lead')].filter(Boolean).join(' · ')
  lines.push(span(start,start+duration)+' · '+(labels.join(' / ')||'No direct match')+(detail?' · '+detail:''))
  if(w.spectrum){
   const {bands,peaksHz}=w.spectrum
   lines.push(['bass','mid','high'].map(k=>Math.round(bands[k]*100)+'% '+k).join(' · ')+(peaksHz.length?' · peaks '+peaksHz.slice(0,3).join(', ')+' Hz':''))
  }
  const strongest=rank?.results?.[0]
  if(strongest&&strongest.scoreLabel==='Aligned'&&Number.isFinite(strongest.correlation))
   lines.push('Window alignment · '+strongest.name+' at '+clock(strongest.sourceStart)+' · correlation '+num(strongest.correlation,3)+(rank.ambiguous?' · close alternatives':''))
 }
 for(const [a,b] of levels){
  lines.push(span(a.start,a.end)+' · '+a.name+' '+num(a.spectrum.rmsDbfs,1)+' dBFS · '+b.name+' '+num(b.spectrum.rmsDbfs,1)+' dBFS')
 }
 if(topics.has('overlap'))lines.push(count(map.peakLayers,'simultaneous source')+' at most · '+num(map.layeredSeconds)+' s of overlap'+(map.peakOverlap?' · peak at '+clock(map.peakOverlap.targetStart):''))
 if(topics.has('gaps')){
  lines.push(num(map.unmappedSeconds)+' s unmapped'+(map.gapCount?' · '+count(map.gapCount,'gap')+' · longest '+map.longestGaps.slice(0,3).map(g=>span(g[0],g[1])).join(', '):''))
 }
 if(topics.has('repeats')){
  lines.push(count(repeats.length,'repeated phrase')+' · '+repeats.filter(x=>x.needsLead).length+' with unexplained audio')
  for(const r of repeats.slice(0,6))lines.push(span(...r.first)+' repeats at '+clock(r.again[0]))
 }
 if(topics.has('speed')){
  const reversed=map.passages.filter(r=>r[5]<0)
  lines.push(count(reversed.length,'reversed passage')+(reversed.length?' · '+reversed.slice(0,8).map(r=>clock(r[1])).join(', '):' in Trace'))
 }
 const verification=[count(map.matchedReferences,'matched recording'),count(map.passageCount,'passage'),num(map.mappedSeconds)+' of '+num(map.targetSeconds)+' s mapped']
 lines.push(verification.join(' · '))
 const passage=r=>clock(r[1])+' → '+clock(r[5]<0?r[4]:r[3])+' · '+num(Math.abs(r[5]),4)+'×'+(r[5]<0?' reverse':'')+(r[6]?' · '+num(r[6])+' st':'')
 for(const row of map.sources.filter(r=>r.passages).sort((a,b)=>a.example[1]-b.example[1])){
  lines.push(row.title+' · '+passage(row.example)+(row.passages>1?' · '+count(row.passages,'passage'):'')+(topics.has('verification')?' · '+row.example[8]:''))
 }
 const unconfirmed=leads.filter(row=>!row.trace&&!row.possibleSameRecording)
 if(unconfirmed.length){
  lines.push(count(unconfirmed.length,'unverified fingerprint lead'))
  for(const row of unconfirmed){
   const cue=cues.find(c=>c.recording===row.recording)
   const detail=cue&&topics.has('speed')&&Number.isFinite(cue.rate)?' · '+num(Math.abs(cue.rate),4)+'×'+(cue.reverse?' reverse':''):''
   lines.push(name(row)+' · '+clock(row.first)+detail+(row.stems?.length?' · '+row.stems.join(', '):''))
  }
 }
 if(leads.some(row=>row.possibleSameRecording&&!row.trace))lines.push(count(leads.filter(row=>row.possibleSameRecording&&!row.trace).length,'possible same-recording match')+' excluded from source totals.')
 const archive=map.archiveAudio
 if(archive?.attempted){
  const unavailable=archive.results.filter(r=>r.status==='unavailable').length
  lines.push('Library of Congress · '+archive.attempted+' requested'+(unavailable?' · '+unavailable+' unavailable':''))
 }
 if(archive?.layerCheck)lines.push(archive.layerCheck)
 if(map.crateSearch)lines.push('Local recordings · '+map.crateSearch.checked+' checked · '+map.crateSearch.added+' added')
 const stem=info.stemFission
 lines.push(count(info.actualChecks,'fingerprint')+' checked'+(info.scanStatus!=='complete'?' · '+info.scanStatus:'')+(info.landmarkSearched?' · '+info.landmarkSearched+' also checked by sound peaks':''))
 if(stem)lines.push('Stem Fission · '+(stem.status==='complete'?count(stem.added??0,'additional lead')+' · '+stem.device:stem.problem||stem.status))
 if(info.landmarkProblem)lines.push(info.landmarkProblem)
 for(const file of downloads)lines.push('Download requested · '+file)
 return lines.concat(issues).join('\n')
}
async function investigateInBrowser(project,direction,call,signal,progress){
 const issues=[],downloads=[],windows=[],levels=[]
 const {times,problems}=browserPassages(direction,project.range,secs(project.target))
 issues.push(...problems)
 const reading=browserModels.classify(direction,signal,progress).catch(()=>{
  if(!signal.aborted)issues.push('MiniLM unavailable. Only explicit terms and timings were used.')
  return []
 })
 const studio=await call('inspect_studio')
 let map=await browserTrace(call,signal)
 const topics=browserSubjects(direction,await reading)
 signal.throwIfAborted()
 const view=key=>call('inspect_sound',{view:key})
 let info=await view('overview')
 if(info.changes?.changed){
  while(!(await call('update_sound_search')).finished)signal.throwIfAborted()
  map=await browserTrace(call,signal)
  info=await view('overview')
 }
 const coverage=topics.has('coverage')?(await view('coverage')).active:null
 const rows=k=>info.actualChecks?browserRows(call,k):Promise.resolve([])
 const repeats=await rows('repeats')
 let leads=await rows('leads')
 const cues=[]
 for(const lead of leads){
  if(lead.possibleSameRecording)continue
  cues.push(...await browserRows(call,'cues',{recording:lead.recording}))
 }
 const planned=browserListeningPlan(map,cues,repeats,times,topics)
 let recheck=false
 for(const w of planned){
  signal.throwIfAborted()
  const selected=info.actualChecks?await call('search_by_sound',w):null
  const rank=project.refs.length?await call('rank_candidates',{...w,duration:Math.min(2,w.duration)}):null
  const spectrum=topics.has('frequency')?forensics.inspect(project.target.pcm.subarray(frame(w.start),frame(w.start+w.duration))):undefined
  windows.push({...w,result:selected?.windowCheck,rank,spectrum})
  if(selected?.requiresMapReview||rank?.requiresMapReview)recheck=true
 }
 if(recheck)map=await browserTrace(call,signal)
 if(planned.length){
  leads=await rows('leads')
  info=await view('overview')
 }
 if(info.originalLookup&&leads.some(r=>!r.possibleSameRecording&&!r.archive&&!r.trace)){
  let lookup,revision=map.revision
  do{
   signal.throwIfAborted()
   lookup=await call('resolve_sources',{revision})
   revision=lookup.revision
  }while(!lookup.finished)
  if(lookup.requests)issues.push('Commons and Internet Archive · '+studioCount(lookup.requests,'title')+' searched · '+lookup.checked+' checked by sound · '+lookup.added+' attached'+(lookup.catalogErrors?' · '+studioCount(lookup.catalogErrors,'search error'):''))
  if(lookup.requiresMapReview){
   map=await browserTrace(call,signal)
   leads=await rows('leads')
   info=await view('overview')
  }
 }
 const listen=async args=>{
  const result=await call('listen_layer',args)
  if(result?.comparisons?.length===2)levels.push(result.comparisons)
 }
 if(topics.has('layers')&&planned.length){
  const list=['vocals','instrumental'].filter(layer=>topics.has(layer))
  const probe=list.length?list:['instrumental']
  for(const layer of probe){
   if(info.stemFission?.layers?.includes(layer)){
    for(const w of planned)await listen({layer,...w})
   }else issues.push('Stem Fission · '+layer+' unavailable.')
  }
  const reduced=cues.find(c=>c.hear&&planned.some(w=>c.start<w.start+w.duration&&w.start<c.end))
  if(reduced)await listen(reduced.hear)
 }
 if(topics.has('stereo')){
  if(info.stereo){
   for(const w of planned)for(const layer of ['left','right','side'])await listen({layer,...w})
  }else issues.push('The recording has no distinct stereo channels to compare.')
 }
 if(topics.has('repeats')&&repeats.length)await listen({layer:'repeat',pair:repeats[0].pair})
 for(const scope of ['passages','selection','request']){
  if(!requestedSoundExport(direction,scope))continue
  if(scope==='selection'&&(!times.length||!windows.at(-1)?.result?.searched)){
   issues.push('Select a passage or give its time to export a selection map.');continue
  }
  try{
   const result=await call('export_sound_map',{scope})
   downloads.push(result.filename)
  }catch(err){signal.throwIfAborted();issues.push(err.message)}
 }
 return browserReport({topics,map,info,leads,cues,repeats,windows,levels,coverage,music:studio.music,issues,downloads})
}
