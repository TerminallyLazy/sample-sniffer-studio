// Research links are kept with the song, outside the audio table and the
// import allow-list. A search hit or a repeat cannot by itself make a map row.
type SourceVideo={id:string,title:string,channel:string,seconds:number|null,start?:number}
const videoPage=(row:SourceVideo)=>'https://www.youtube.com/watch?v='+row.id+(row.start?'&t='+row.start:'')
function saveSourceVideos(project,results){
 const seen=new Map((project.sourceVideos||[]).map(v=>[v.id,v]))
 const fresh=new Map()
 const clean=(s:string,n:number)=>String(s).replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g,' ').trim().slice(0,n)
 for(const row of results){
  const {id,title,channel='',seconds=null,start=0}=row
  if(typeof id!=='string'||!/^[\w-]{11}$/.test(id)||id===project.target.youtube?.id||typeof title!=='string'||!clean(title,240))continue
  const saved=seen.get(id)
  if(!saved&&seen.size>=256)continue
  const keep=saved?.channel||saved&&!channel
  const cue=start||saved?.start||0
  const item={id,title:keep?saved.title:clean(title,240),channel:keep?saved.channel:clean(channel,120),
   seconds:saved?.seconds??(Number.isInteger(seconds)&&seconds>0&&seconds<=86400?seconds:null),
   ...(Number.isInteger(cue)&&cue>0&&cue<=86400&&{start:cue})}
  seen.set(id,item)
  fresh.set(id,{...item,page:videoPage(item)})
 }
 if(fresh.size)project.sourceVideos=[...seen.values()]
 return [...fresh.values()]
}
function rememberVideoCitations(project,finding){
 const results=[]
 for(const raw of finding.urls||[]){
  const track=parseCrateLink(raw)
  if(track&&!track.isPlaylist)results.push({id:track.id,start:track.start,title:finding.recording?
    finding.recording.artist+' — '+finding.recording.title:finding.note})
 }
 return saveSourceVideos(project,results)
}
function sortedSourceVideos(project){
 const linked=new Set()
 for(const c of project.credits||[])for(const raw of c.urls){
  const track=parseCrateLink(raw)
  if(track&&!track.isPlaylist)linked.add(track.id)
 }
 const library=typeof titleLibrary!=='undefined'?titleLibrary.active():null
 return (project.sourceVideos||[]).map(row=>{
   const entry=library?.videos.get(row.id)
   const playlists=entry&&Array.from(entry.origins.values(),({id,title,owner})=>({title,owner,page:collectionURL({playlist:id})}))
   return {...row,page:videoPage(row),cited:linked.has(row.id),...(playlists?.length&&{playlists})}
  })
  .sort((a,b)=>Number(b.cited)-Number(a.cited))
}

type SoundPair={first:[number,number],again:[number,number],speed:number,inverted:boolean}
type SoundClues={pairs:SoundPair[],catalog?:any,error?:string}
const trackClues=new WeakMap<Float32Array,SoundClues>()
// A source at the same time can be a different layer. Keep the underlying
// pair and both clocks intact even when a direct match spans the whole pair.
// A fingerprint of the submitted recording itself never explains a sample.
function orderSoundPairs(pairs:SoundPair[],links,candidates=[]){
 const direct=links.map(m=>[m.at,m.at+m.duration])
 const leads=candidates.flatMap((c,recording)=>c.possibleSameRecording?[]:
  c.cues.map(({start,end},cue)=>({recording,cue,print:c.print,span:[start,end]})))
 const byStart=(a,b)=>a[0]-b[0]
 const observed=direct.concat(leads.map(c=>c.span)).sort(byStart)
 direct.sort(byStart)
 const overlaps=([a,b],[x,y])=>Math.min(b,y)-Math.max(a,x)>.02
 function uncovered(interval,spans){
  const [a,b]=interval,out=[]
  let cursor=a
  for(const span of spans){
   const [x,y]=span
   if(x>=b||cursor>=b)break
   if(!overlaps(interval,span))continue
   if(x>cursor)out.push([cursor,x])
   cursor=Math.max(cursor,y)
  }
  if(cursor<b)out.push([cursor,b])
  return out.map(range=>range.map(t=>Math.round(t*10000)/10000))
 }
 return pairs.map(pair=>{
  const sides=[pair.first,pair.again]
  const overlap=sides.map(side=>direct.some(span=>overlaps(side,span)))
  const unmapped=sides.map(side=>uncovered(side,direct))
  const gaps=sides.map(side=>uncovered(side,observed))
  const nearby=leads.filter(c=>sides.some(side=>overlaps(side,c.span))).map(({recording,cue,print})=>({recording,cue,print}))
  // Keep exact edge differences in the export but skip tiny seams when
  // suggesting where to listen. Pick the longest useful stretch first.
  const longest=windows=>windows.flat().filter(([a,b])=>b-a>=.25).sort(([a,b],[x,y])=>(y-x)-(b-a))[0]
  const gap=longest(gaps),listen=gap||longest(unmapped)||(overlap[1]&&!overlap[0]?pair.first:pair.again)
  return {...pair,overlap,unmapped,gaps,nearby,needsLead:!!gap,listen}
 }).sort((a,b)=>Number(b.needsLead)-Number(a.needsLead)||
   a.overlap.filter(Boolean).length-b.overlap.filter(Boolean).length||
   Number(!!a.nearby.length)-Number(!!b.nearby.length))
}
// A sub-half-second gap can be played exactly. Offer the containing
// occurrence as a separate, explicit search instead of silently padding it.
function repeatSearchSpan(pair,range){
 const enough=([a,b])=>frame(b)-frame(a)>=22050
 if(enough(range))return range
 return [pair.first,pair.again].find(([a,b])=>a<=range[0]+.0001&&b>=range[1]-.0001&&enough([a,b]))||null
}
function describeSoundPairs(clues,links,compact=false){
 const pairs=orderSoundPairs(clues.pairs,links,clues.catalog?.candidates)
 const list=compact?pairs.slice(0,10).map(({unmapped,gaps,nearby,...pair})=>{
  const search=repeatSearchSpan(pair,pair.listen)
  return {...pair,nearby:nearby.slice(0,4),...(search&&search!==pair.listen?{search}:{})}
 }):pairs
 return {pairs:list,totalPairs:pairs.length,needsLead:pairs.filter(pair=>pair.needsLead).length}
}
function hasResearch(project){
 const clues=trackClues.get(project.target.pcm)
 return !!(project.sourceVideos?.length||clues?.pairs.length||clues?.catalog||clues?.error)
}
function actualRepeats(target,signal){
 return new Promise<SoundPair[]>((resolve,reject)=>{
  signal.throwIfAborted()
  const url=URL.createObjectURL(new Blob([workScript],{type:'text/javascript'}))
  let worker
  try{worker=new Worker(url)}catch(err){URL.revokeObjectURL(url);throw err}
  const end=(pairs?,problem?)=>{
   signal.removeEventListener('abort',cancel)
   worker.terminate();URL.revokeObjectURL(url)
   problem?reject(Error(problem)):resolve(pairs)
  }
  const cancel=()=>end(null,'Listening stopped.')
  signal.addEventListener('abort',cancel,{once:true})
  worker.onerror=worker.onmessageerror=()=>end(null,'The repeat scan could not finish.')
  worker.onmessage=({data})=>{
   if(data.error)return end(null,data.error)
   if(Array.isArray(data.pairs))end(data.pairs)
  }
  try{worker.postMessage({target:{pcm:target.pcm},recurrences:true})}catch{end(null,'Could not start the repeat scan.')}
 })
}
function beginSoundClues(target,signal,progress){
 const state:SoundClues={pairs:[]}
 let ready=false,step=''
 const update=line=>{step=line;progress(line)}
 const task=(async()=>{
  try{
   const previous=trackClues.get(target.pcm)
   try{state.pairs=previous&&!previous.error?previous.pairs:await actualRepeats(target,signal)}
   catch(e){if(!signal.aborted)state.error=e.message||'Repeat scan unavailable.'}
   if(signal.aborted)return
   await Promise.all([titleLibrary.ready,soundCatalog.ready])
   if(signal.aborted)return
   if(previous?.catalog&&currentRecordingScan(target)&&previous.catalog.status!=='error'){
    state.catalog=previous.catalog
   }else{
    state.catalog=await searchRecordingCatalog(target,state.pairs,signal,update)
   }
   if(signal.aborted)return
  }catch(err){if(!signal.aborted)state.error=err.message||'Listening check unavailable.'}
  finally{
   ready=true
   if(!signal.aborted){
    trackClues.set(target.pcm,state)
    if(typeof mapProgress==='function'&&p.target===target)mapProgress()
   }
  }
 })()
 const summary=(links=[])=>({ready,...(ready&&{...state,catalog:compactCatalogReport(state.catalog),...describeSoundPairs(state,links,true)}),
  scope:'Each pair repeats in the target. Listen at listen [start,end] in seconds. needsLead marks a span of at least 0.25 s without a direct match or an independent fingerprint cue. overlap flags indicate direct measurements. nearby lists overlapping fingerprint cues by zero-based candidate and cue. Either can be a different layer. A repeat alone cannot establish sampling. Once the catalog is ready, investigate_window on target also checks the selected 0.5–12 seconds by sound. For gaps under 0.5 seconds use search, when supplied, to check the containing phrase. See windowCheck for possible recordings and both clocks. Additional placements appear in the fingerprint leads only.'})
 async function wait(deadline:number){
  let timer
  try{await Promise.race([task,new Promise(resolve=>timer=setTimeout(resolve,Math.max(0,Math.min(18000,deadline-Date.now()-5500))))])}
  finally{clearTimeout(timer)}
  return ready
 }
 // Use a precise target excerpt only after the whole-song check has
 // finished. Repeated listens with different monitor bands reuse one result.
 const inspected=new Map<string,any>()
 let lastSelection=null
 async function inspect(from:number,to:number,deadline:number,save=false){
  if(refreshing)return {searched:0,problem:'Finish update_sound_search before checking this selection.'}
  if(save)lastSelection=null
  const prior=state.catalog
  if(!ready||!prior?.searched||trackClues.get(target.pcm)!==state||signal.aborted)return
  const first=Math.max(0,frame(from)),last=Math.min(target.pcm.length,frame(to))
  if(!Number.isFinite(first+last)||last-first<22050||last-first>12*44100||last-first===target.pcm.length&&!save)return
  const id=first+'-'+last
  if(inspected.has(id)){
   const prior=inspected.get(id)
   if(save)lastSelection=prior.selection
   return prior.summary
  }
  const remaining=Math.floor(deadline-Date.now()-1750)
  if(!Number.isFinite(remaining)||remaining<500)return
  const stop=AbortSignal.any([signal,AbortSignal.timeout(remaining)])
  try{
   const result=await checkListeningWindow(target,prior,first,last,stop,line=>progress('Selection · '+line))
   if(!result||stop.aborted||trackClues.get(target.pcm)!==state||state.catalog!==prior)return
   state.catalog=result.next
   inspected.set(id,{selection:result.selection,summary:result.summary})
   if(save)lastSelection=result.selection
   if(typeof mapProgress==='function'&&p.target===target)mapProgress()
   return result.summary
  }catch(e){
   if(!signal.aborted)return {searched:0,problem:stop.aborted?'This window check ran out of tool time. The whole-song scan is unchanged.':e.message||'Could not check this passage.'}
  }
 }
 // Keep a slow refresh alive across individual tool calls. Only the
 // current investigation can publish a completed set of measurements.
 let refreshing=null
 async function refresh(project,valid,deadline){
  if(!ready||!state.catalog||trackClues.get(target.pcm)!==state)throw Error('Finish the current trace_sources check first.')
  if(!refreshing){
   const change=catalogChanges(target)
   if(!change?.changed)return {finished:true,changed:false,compared:0,reason:'The enabled fingerprints have already been checked.'}
   const prior=state.catalog
   const active=()=>valid()&&!signal.aborted&&project.target===target&&state.catalog===prior&&trackClues.get(target.pcm)===state
   const job={done:false,value:null,error:null,task:null}
   refreshing=job
   job.task=refreshRecordingSearch(project,state,signal,progress,active).then(value=>{
    if(!active()||!value)throw Error('The song changed during the fingerprint update.')
    state.catalog=value.catalog
    inspected.clear();lastSelection=null
    if(typeof mapProgress==='function')mapProgress()
    job.value={finished:true,changed:true,work:value.catalog.work,problem:value.layerProblem||undefined,
     searched:value.catalog.searched,candidates:value.catalog.candidates.length,requiresMapReview:true}
   }).catch(error=>{job.error=error}).finally(()=>{job.done=true})
  }
  const job=refreshing
  let timer
  try{
   await Promise.race([job.task,new Promise(resolve=>timer=setTimeout(resolve,Math.max(0,Math.min(22000,deadline-Date.now()-3800))))])
  }finally{clearTimeout(timer)}
  signal.throwIfAborted()
  if(!job.done)return {finished:false,pending:true,next:'Call update_sound_search again with the current revision.'}
  refreshing=null
  if(job.error)throw job.error
  return job.value
 }
 return {wait,summary,inspect,refresh,get ready(){return ready},get progress(){return ready?'':step},get refreshing(){return !!refreshing},get selection(){return lastSelection}}
}
function sourceResearchData(project,links){
 const clues=trackClues.get(project.target.pcm)
 const videos=sortedSourceVideos(project)
 return {...(clues&&{soundClues:{...clues,...describeSoundPairs(clues,links),
  scope:'First and again are repeated song intervals in seconds. In that order, overlap marks direct matches, unmapped lists intervals without a direct match, and gaps also omit overlapping fingerprint leads. Overlaps of 20 ms or less and possible same-recording fingerprints are ignored. needsLead marks gaps of at least 0.25 s. listen selects a passage for review. nearby indexes catalog candidates and cues from zero. Matches may concern another layer. A repeat alone cannot establish sampling.'}}),...(videos.length&&{youtubeLinks:videos})}
}
function repeatReview(pairs,report,length){
 const missing=pairs.filter(p=>p.needsLead).length
 const near=pairs.filter(p=>p.nearby.length).length
 const clock=t=>timecode(t,2)
 const stamp=([a,b])=>clock(a)+' – '+clock(b)
 const rail=([a,b],name)=>'<i class="'+name+'" style="left:'+pct(a/length)+';width:'+pct((b-a)/length)+'"></i>'
 const filter=(key,title,count)=>'<button type="button" data-phrase-filter="'+key+'" aria-pressed="'+(key==='all')+'" '+(count?'':'disabled')+'>'+title+' <b>'+count+'</b></button>'
 return `<section class="repeatReview">
  <div class="repeatSummary">
   <strong>${missing?missing+(missing===1?' repeat has a gap':' repeats have gaps'):'Every repeat overlaps a lead or a match'}</strong>
   <p>Amber marks passages without a match or fingerprint lead.</p>
   <div class="repeatRuler"><span>0:00</span><span>${timecode(length/2,0)}</span><span>${timecode(length,0)}</span></div>
   <div class="repeatRail" aria-hidden="true">${pairs.map(r=>rail(r.first,'placed')+rail(r.again,'placed')).join('')}${pairs.flatMap(r=>r.gaps.flat()).map(g=>rail(g,'open')).join('')}</div>
  </div>
  <div class="repeatFilters" role="group" aria-label="Filter repeated phrases">
   ${filter('all','All',pairs.length)}${filter('gap','With gaps',missing)}${filter('cue','With fingerprints',near)}
  </div>
  <div class="pairList">${pairs.map((pair,i)=>{
   const a=pair.again[0],b=pair.again[1]
   const button=(side,title)=>'<button class="btn compact" data-pair="'+i+'" data-side="'+side+'" aria-pressed="false" aria-label="Play '+title+' occurrence from '+stamp(pair[side])+'">'+svg('Play',12)+' '+clock(pair[side][0])+'</button>'
   const changes=[(b-a).toFixed(2)+' s',Math.abs(pair.speed).toFixed(2)+'×',pair.speed<0?'Reverse':'',pair.inverted?'Inverted':''].filter(Boolean)
   const cues=new Map()
   for(const hit of pair.nearby)if(!cues.has(hit.recording))cues.set(hit.recording,hit.cue)
   const direct=pair.overlap.filter(Boolean).length
   const gaps=pair.gaps.flat().filter(([a,b])=>b-a>=.25)
   const choices=gaps.length>1?'<select data-gap-choice="'+i+'" aria-label="Choose a stretch without a lead">'+gaps.map((g,n)=>'<option value="'+n+'" '+(g===pair.listen?'selected':'')+'>'+stamp(g)+'</option>').join('')+'</select>':
    '<b>'+stamp(pair.listen)+'</b>'
   return `<article class="soundPair" data-phrase="${i}">
    <header><strong>Phrase ${String(i+1).padStart(2,'0')}</strong><small>${changes.join(' · ')}</small></header>
    <div class="pairTrack" aria-hidden="true">${rail(pair.first,'first')}${rail(pair.again,'again')}</div>
    <div class="pairPlay">${button('first','first')}${button('again','second')}<small>${direct===2?'Both overlap direct matches':direct?'One overlaps a direct match':'No direct match'}</small></div>
    ${cues.size?'<div class="pairNear">'+[...cues].map(([r,j])=>{
     const c=report.candidates[r]
     return '<button type="button" data-near-recording="'+r+'" data-near-cue="'+j+'">'+svg('AudioLines',13)+' <span>'+esc(c.artist+' — '+c.title)+'</span>'+svg('ChevronRight',13)+'</button>'
    }).join('')+'</div>':''}
    <div class="pairListen" data-gap="${pair.needsLead}">
     <label><span>${pair.needsLead?'Uncovered passage':'Listen closer'}</span>${choices}</label>
     <button class="btn compact" data-play-phrase="${i}" aria-pressed="false" aria-label="Play selected passage in phrase ${i+1}">${svg('Play',12)} Play</button>
     <button class="btn compact" data-inspect-pair="${i}" title="Focus the first four seconds of this passage in Sniff" aria-label="Inspect selected passage in phrase ${i+1} in Sniff">Inspect</button>
     <button class="btn compact" type="button" data-search-phrase="${i}">Search by sound</button>
     <small data-search-detail="${i}" id="searchDetail${i}" hidden></small>
    </div>
   </article>`
  }).join('')}</div>
 </section>`
}
function researchPanels(items){
 const clues=trackClues.get(p.target.pcm)
 const pairs=orderSoundPairs(clues?.pairs||[],getSourceLinks(p),clues?.catalog?.candidates),videos=sortedSourceVideos(p)
 const tabs=[{id:'report',name:'Report',body:evidenceNotes(items)||'<p>No notes for this recording.</p>'}]
 if(clues?.catalog)tabs.push({id:'sound',name:'Sound'+(clues.catalog.candidates.length?' · '+clues.catalog.candidates.length:''),body:recordingEvidence(clues.catalog,p.target,pairs.filter(pair=>pair.needsLead).length)})
 if(pairs.length)tabs.push({id:'repeats',name:'Repeats · '+pairs.length,
  body:repeatReview(pairs,clues.catalog,secs(p.target))})
 if(videos.length)tabs.push({id:'youtube',name:'YouTube · '+videos.length,
  body:`<p>Links need an audio comparison to confirm a match.</p>
  <div class="videoTools"><button id="copySourceLinks" class="btn compact">${svg('Copy',14)} Copy all links</button>
  <button id="exportSourceLinks" class="btn compact">${svg('Download',14)} Export links</button></div>
  <div class="videoList">${videos.map((v,i)=>`<div class="videoResult">
    <div><a href="${esc(v.page)}" target="_blank" rel="noreferrer noopener">${esc(v.title)} ↗</a>
    <small>${[v.cited?'Cited lead':'Search result',esc(v.channel),...(v.playlists||[]).map(l=>esc(l.title)),v.seconds?timecode(v.seconds,0):''].filter(Boolean).join(' · ')}</small></div>
    <button class="btn compact" data-copy-video="${i}" aria-label="Copy link for ${esc(v.title)}">Copy link</button>
  </div>`).join('')}</div>`})
 if(clues?.error)tabs.push({id:'status',name:'Scan issue',body:'<p>'+esc(clues.error)+'</p>'})
 if(tabs.length===1)return tabs[0].body
 const selected=items.length?'report':clues?.catalog?.candidates.length?'sound':pairs.length?'repeats':tabs[1].id
 return `<nav class="researchNav" aria-label="Evidence views">${tabs.map(t=>'<button data-research="'+t.id+'" aria-pressed="'+(t.id===selected)+'">'+esc(t.name)+'</button>').join('')}</nav>
 ${tabs.map(t=>'<section class="researchView" data-results="'+t.id+'" '+(t.id===selected?'':'hidden')+'>'+t.body+'</section>').join('')}`
}
function focusSoundCue(row:number,cue:number){
 const action=dialog.querySelector('[data-recording="'+row+'"][data-sound-cue="'+cue+'"]')
 action?.focus({preventScroll:true})
 action?.closest('.soundAlignment')?.scrollIntoView({block:'center'})
}
function bindResearchPanels(selection?:any){
 const target=p.target,clues=selection||trackClues.get(target.pcm),videos=selection?[]:sortedSourceVideos(p)
 if(!selection&&!dialog.querySelector('.researchNav'))return
 const pairs=orderSoundPairs(clues?.pairs||[],getSourceLinks(p),clues?.catalog?.candidates)
 let playing,voice,pendingView:AbortController
 const stop=()=>{
  pendingView?.abort()
  pendingView=null
  const current=voice
  if(playing){
   playing.removeAttribute('aria-busy')
   playing.setAttribute('aria-pressed','false')
  }
  playing=voice=null
  if(current&&current===sniffSound)stopSniff()
 }
 dialog.addEventListener('close',stop,{once:true})
 const slot=$('evidenceUpdate')
 if(slot){
  bindCatalogUpdate(target,stop)
  const refresh=(event:any)=>{
   if(!slot.isConnected||!dialog.open||target!==p.target)return unbind()
   if(!event.detail)return
   const focused=slot.contains(document.activeElement)
   slot.innerHTML=catalogUpdatePanel(target)
   bindCatalogUpdate(target,stop)
   if(focused)$('updateSoundScan')?.focus({preventScroll:true})
  }
  const unbind=()=>playlistPrints.changes.removeEventListener('status',refresh)
  playlistPrints.changes.addEventListener('status',refresh)
  dialog.addEventListener('close',unbind,{once:true})
 }
 for(const button of dialog.querySelectorAll('[data-research]'))button.onclick=()=>{
  stop()
  dialog.querySelector('#leadPlayer')?.remove()
  for(const other of dialog.querySelectorAll('[data-research]'))other.setAttribute('aria-pressed',String(other===button))
  for(const panel of dialog.querySelectorAll('[data-results]'))panel.hidden=panel.dataset.results!==button.dataset.research
 }
 for(const button of dialog.querySelectorAll('[data-lead-lane]'))button.onclick=e=>{
  const i=+button.dataset.leadLane,cues=clues.catalog.candidates[i].cues
  const bounds=button.querySelector('.cueLane').getBoundingClientRect()
  const time=e.detail&&e.clientX>=bounds.left?(e.clientX-bounds.left)/bounds.width*secs(target):0
  const gap=cue=>Math.max(cue.start-time,0,time-cue.end)
  const nearest=cues.reduce((best,next)=>gap(next)<gap(best)?next:best)
  focusSoundCue(i,cues.indexOf(nearest))
 }
 for(const button of dialog.querySelectorAll('[data-sound-cue]'))button.onclick=async()=>{
  const pause=playing===button
  stop()
  if(pause||p.target!==target)return
  const cue=clues.catalog.candidates[+button.dataset.recording].cues[+button.dataset.soundCue]
  const range=selection?.catalog.selection
  const a=Math.max(range?.start??0,cue.start-.55),b=Math.min(range?.end??secs(target),cue.end+.55)
  if(button.dataset.inspect!==undefined){
   if(busy||story||runActive())return notify('Wait until the current investigation finishes.')
   dialog.close();selectDevice('sniff');setPassage(cue.start,cue.end-cue.start)
   return
  }
  audio()
  const first=frame(a),last=frame(b),mix=target.pcm.subarray(first,last)
  let samples=mix
  if(button.dataset.auditionUnder!==undefined){
   samples=hearUnderSource(p,clues.catalog,cue,first,last)
   if(!samples)return notify('The foreground recording is unavailable. Recheck the song with that recording loaded.')
  }else if(button.dataset.auditionChannel!==undefined||button.dataset.auditionStem!==undefined){
   const stem=button.dataset.auditionStem
   const job=pendingView=new AbortController()
   playing=button
   button.setAttribute('aria-busy','true')
   try{
    const preview=stem?await hearStemLayer(target,clues.catalog,stem,first,last,job.signal):
     await localStereoSide(target.pcm,job.signal,()=>{})
    if(job.signal.aborted||!dialog.open||!button.isConnected||target!==p.target)return
    if(!preview){stop();return notify(stem?'Rescan with Stem Fission to hear this layer.':'Reopen the original stereo file to hear this channel.')}
    samples=stem?preview:auditionStereoLead(mix,preview.subarray(first,last),cue.layer)
   }catch(e){
    if(!job.signal.aborted){stop();notify(stem?'This stem could not be played. Check Stem Fission in Tools.':'This channel could not be played.')}
    return
   }finally{
    if(pendingView===job){button.removeAttribute('aria-busy');pendingView=null}
   }
  }
  hearSniff(samples,false,true)
  voice=sniffSound;playing=button
  button.setAttribute('aria-pressed','true')
  const current=voice
  current?.addEventListener('ended',()=>{if(voice===current)stop()},{once:true})
 }
 const filterPhrase=(mode='all')=>{
  stop()
  for(const other of dialog.querySelectorAll('[data-phrase-filter]'))other.setAttribute('aria-pressed',String(other.dataset.phraseFilter===mode))
  for(const item of dialog.querySelectorAll('[data-phrase]')){
   const pair=pairs[+item.dataset.phrase]
   item.hidden=mode==='gap'?!pair.needsLead:mode==='cue'?!pair.nearby.length:false
  }
 }
 for(const b of dialog.querySelectorAll('[data-phrase-filter]'))b.onclick=()=>filterPhrase(b.dataset.phraseFilter)
 if($('reviewRepeats'))$('reviewRepeats').onclick=()=>{
  dialog.querySelector('[data-research="repeats"]')?.click()
  filterPhrase('gap')
  const first=dialog.querySelector('[data-phrase-filter="gap"]')
  first?.focus({preventScroll:true})
  dialog.scrollTop=0
 }
 for(const b of dialog.querySelectorAll('[data-near-recording]'))b.onclick=()=>{
  dialog.querySelector('[data-research="sound"]')?.click()
  focusSoundCue(+b.dataset.nearRecording,+b.dataset.nearCue)
 }
 const listenAt=i=>{
  const choice=dialog.querySelector('[data-gap-choice="'+i+'"]')
  return choice?pairs[i].gaps.flat().filter(([a,b])=>b-a>=.25)[+choice.value]:pairs[i].listen
 }
 function updateRepeatSearch(id){
  const gap=listenAt(id),span=repeatSearchSpan(pairs[id],gap)
  const button=dialog.querySelector('[data-search-phrase="'+id+'"]')
  const detail=dialog.querySelector('[data-search-detail="'+id+'"]')
  button.disabled=!span
  button.textContent=span&&span!==gap?'Search full phrase':'Search by sound'
  button.setAttribute('aria-label',button.textContent+' · Phrase '+(id+1))
  detail.hidden=span===gap
  if(detail.hidden)button.removeAttribute('aria-describedby')
  else{
   button.setAttribute('aria-describedby',detail.id)
   detail.textContent=span?'This cut is under 0.5 s. Play it here or search the full phrase from '+timecode(span[0],2)+' – '+timecode(span[1],2)+'.':
    'Sound search needs 0.5 s. Choose Inspect to extend the selection in Sniff.'
  }
 }
 for(const choice of dialog.querySelectorAll('[data-gap-choice]'))choice.onchange=()=>{
  stop()
  updateRepeatSearch(+choice.dataset.gapChoice)
 }
 for(const button of dialog.querySelectorAll('[data-search-phrase]'))updateRepeatSearch(+button.dataset.searchPhrase)
 for(const button of dialog.querySelectorAll('[data-search-phrase]'))button.onclick=()=>{
  if(p.target!==target)return
  const id=+button.dataset.searchPhrase,span=repeatSearchSpan(pairs[id],listenAt(id))
  if(!span)return
  const [a,b]=span
  const chosen=dialog.querySelector('[data-gap-choice="'+id+'"]')?.value
  const mode=dialog.querySelector('[data-phrase-filter][aria-pressed=true]')?.dataset.phraseFilter
  stop()
  void searchSoundSelection(a,b,()=>{
   if(p.target!==target)return dialog.close()
   showInvestigationFindings()
   dialog.querySelector('[data-research="repeats"]')?.click()
   if(mode)dialog.querySelector('[data-phrase-filter="'+mode+'"]')?.click()
   const choice=dialog.querySelector('[data-gap-choice="'+id+'"]')
   if(choice&&chosen!==undefined){choice.value=chosen;choice.dispatchEvent(new Event('change'))}
   dialog.querySelector('[data-search-phrase="'+id+'"]')?.focus()
  })
 }
 for(const button of dialog.querySelectorAll('[data-pair],[data-play-phrase]'))button.onclick=()=>{
  const pause=playing===button
  stop()
  if(pause||p.target!==target)return
  const {pair,side,playPhrase}=button.dataset
  const [a,b]=pair===undefined?listenAt(+playPhrase):pairs[+pair][side]
  audio()
  hearSniff(target.pcm.subarray(frame(a),frame(b)),false,true)
  voice=sniffSound;playing=button
  button.setAttribute('aria-pressed','true')
  const current=voice
  current?.addEventListener('ended',()=>{if(voice===current)stop()},{once:true})
 }
 for(const button of dialog.querySelectorAll('[data-inspect-pair]'))button.onclick=()=>{
  if(target!==p.target||busy||story||runActive())return notify('Wait until the current investigation finishes.')
  const [a,b]=listenAt(+button.dataset.inspectPair)
  stop();dialog.close();selectDevice('sniff');setPassage(a,b-a)
 }
 async function copy(button,value){
  try{
   await navigator.clipboard.writeText(value)
   const old=Array.from(button.childNodes)
   button.disabled=true;button.textContent='Copied'
   setTimeout(()=>{button.replaceChildren(...old);button.disabled=false},1500)
  }catch{
   const field=document.createElement('textarea')
   field.value=value;field.readOnly=true;field.setAttribute('aria-label','Copy these links')
   button.after(field);field.focus();field.select()
   field.onblur=()=>field.remove()
  }
 }
 for(const button of dialog.querySelectorAll('[data-copy-video]'))button.onclick=()=>copy(button,videos[+button.dataset.copyVideo].page)
 if($('copySourceLinks'))$('copySourceLinks').onclick=e=>copy(e.currentTarget,videos.map(row=>row.page).join('\n'))
 if($('exportSourceLinks'))$('exportSourceLinks').onclick=()=>{
  const content=videos.map(row=>row.title+(row.channel?' · '+row.channel:'')+'\n'+row.page).join('\n\n')
  download(new Blob([content+'\n'],{type:'text/plain'}),'Sample Sniffer - YouTube links.txt')
 }
 return stop
}
