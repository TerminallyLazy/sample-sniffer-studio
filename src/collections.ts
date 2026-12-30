// Keep custom title lists on this device, separate from project audio.
// Refresh is atomic per channel and never runs just because a song was opened.
const titleLibrary=(()=>{
 const groups=new Map<string,TitleGroup>(startingCollections.map(group=>[group.key,group]))
 const hidden=new Set<string>(),disabled=new Set<string>()
 let saved=true,cached
 async function storage(action:string,key='',value=null){
  const db=await new Promise<IDBDatabase>((resolve,reject)=>{
   const req=indexedDB.open('sniffer-title-lists',1)
   req.onupgradeneeded=()=>req.result.createObjectStore('groups')
   req.onsuccess=()=>resolve(req.result)
   req.onerror=()=>reject(req.error)
  })
  try{
   return await new Promise<any[]>((resolve,reject)=>{
    const tx=db.transaction('groups',action==='get'?'readonly':'readwrite')
    const store=tx.objectStore('groups')
    const r=action==='get'?store.getAll():action==='put'?store.put(value,key):store.delete(key)
    tx.oncomplete=()=>resolve(r.result)
    tx.onabort=()=>reject(tx.error)
   })
  }finally{db.close()}
 }
 const ready=storage('get').then(records=>{
  for(const {key,group,removed,inactive} of records){
   if(removed){hidden.add(key);groups.delete(key)}
   else if(group?.key===key&&Array.isArray(group.lists))groups.set(key,group)
   if(inactive)disabled.add(key)
  }
  cached=null
 }).catch(()=>{saved=false})
 async function persist(key){
  cached=null
  const group=groups.get(key)
  const builtIn=startingCollections.some(g=>g.key===key)
  const removed=hidden.has(key),inactive=disabled.has(key)
  try{
   if(!group&&!builtIn||startingCollections.includes(group)&&!inactive)await storage('remove',key)
   else await storage('put',key,{key,group:startingCollections.includes(group)?null:group,removed,inactive})
  }catch{saved=false}
 }
 async function install(group:TitleGroup){
  groups.set(group.key,group)
  hidden.delete(group.key)
  await persist(group.key)
 }
 async function forget(key){
  groups.delete(key);disabled.delete(key)
  if(startingCollections.some(g=>g.key===key))hidden.add(key)
  await persist(key)
 }
 async function enable(key,active){
  if(active)disabled.delete(key)
  else disabled.add(key)
  await persist(key)
 }
 const active=()=>cached??=indexTitleGroups([...groups.values()].filter(group=>!disabled.has(group.key)))
 function summary(){
  const index=active()
  return {videos:index.videos.size,playlists:index.lists.size,sound:soundCatalog.select(index).coverage,names:[...index.lists.values()].slice(0,32),
    information:'trace_sources compares sound against enabled fingerprints. inspect_sound coverage separates contributor files, public fingerprints and titles. search_youtube checks metadata. A match alone cannot establish sampling direction.'}
 }
 return {ready,groups,hidden,disabled,install,forget,enable,active,summary,get saved(){return saved}}
})()
// Public lookups run one at a time. A running analysis keeps its
// original catalog until it finishes. Completed lookups survive Stop.
const playlistPrints=(()=>{
 let controller:AbortController|null=null,line=''
 const changes=new EventTarget()
 const say=(text:string,refresh=false)=>{
  line=text
  changes.dispatchEvent(new CustomEvent('status',{detail:refresh}))
 }
 const eligible=row=>Number.isSafeInteger(row.seconds)&&row.seconds>0&&row.seconds<=86400&&
  row.channel?.trim()&&row.title?.trim()&&row.channel.length<=240&&row.title.length<=320&&
  !soundCatalog.recentlyChecked(row.id)
 const queue=new Set<string>()
 async function start(rows){
  if(controller?.signal.aborted)return
  for(const row of rows)queue.add(row.id)
  if(controller||!queue.size)return
  const run=controller=new AbortController()
  const {signal}=run
  let checked=0,added=0,skipped=0,deferred=0
  const progress=()=>checked.toLocaleString()+' checked · '+added.toLocaleString()+' added'+
   (skipped?' · '+skipped.toLocaleString()+' skipped':'')+
   (deferred?' · '+deferred.toLocaleString()+' deferred':'')+
   (queue.size>checked+skipped+deferred?' · '+(queue.size-checked-skipped-deferred).toLocaleString()+' left':'')
  const saving=()=>soundCatalog.saved?'':' Storage is unavailable. Results apply to this tab only.'
  const paused=()=>linkBlocked()||studioBridge.active||dialog.open&&!!($('stopSoundSearch')||$('stopCut'))
  const idle=async()=>{
   if(!paused())return
   say('Waiting for the current analysis · '+progress())
   while(paused()){
    signal.throwIfAborted()
    await new Promise(resolve=>setTimeout(resolve,800))
   }
  }
  const needed=(id:string)=>{
   const catalog=titleLibrary.active(),row=catalog.videos.get(id)?.row
   return row&&eligible(row)&&!soundCatalog.select(catalog).videos.has(id)?row:null
  }
  let end=''
  try{
   // Map iteration includes the entries from any lists added while the
   // first one is running. Inspect the current scope before saving a hit.
   for(const id of queue){
    for(;;){
     await idle()
     signal.throwIfAborted()
     const row=needed(id)
     if(!row){skipped++;break}
     say(progress()+' · '+row.title)
     const data=await studioBridge.collectionFingerprint(row,signal)
     if(data.status==='paused'){
      say('Waiting for the Mac helper · '+progress())
      await new Promise(resolve=>setTimeout(resolve,3000))
      continue
     }
     await idle()
     signal.throwIfAborted()
     if(data.status==='deferred'){
      deferred++
      say('MusicBrainz is busy. Continuing with known recording IDs · '+progress())
      await new Promise(resolve=>setTimeout(resolve,150))
      break
     }
     const live=needed(id)
     if(!live){skipped++;break}
     if(live.title!==row.title||live.channel!==row.channel||live.seconds!==row.seconds)continue
     if(await soundCatalog.remember(id,data))added++
     checked++
     say(progress(),true)
     break
    }
   }
   end=deferred?progress()+'. MusicBrainz was busy. Use Find fingerprints to retry deferred entries.':
    'Finished · '+progress()+(added?'. New fingerprints ready for this song.':'. No new fingerprints available.')
  }catch(e){
   end=(signal.aborted?'Stopped.':e.message||'Lookup interrupted.')+' '+progress()+'. Completed checks are kept.'
  }finally{
   queue.clear()
   controller=null
   say(end+saving(),true)
  }
 }
 const stop=()=>controller?.abort()
 window.addEventListener('pagehide',stop)
 return {changes,start,stop,eligible,reset(){if(!controller)say('')},get active(){return !!controller},get status(){return line}}
})()
// Browsing the archive uses only the packaged catalog. Opening this list,
// typing or following a title never stages a track or runs a comparison.
function bindArchiveInventory(){
 const toggle=$('archiveToggle'),panel=$('archiveInventory'),query=$('archiveQuery')
 const rows=$('archiveRows'),count=$('archiveCount')
 const plain=(s:string)=>s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g,'')
  .replace(/['’]/g,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim()
 const tracks=jukeboxSignatures.transfers.map(r=>({r,text:plain([r.title,r.artist,r.date,r.label,r.number,
  r.matrix,'take '+r.take,...r.genre].join(' '))}))
 function filter(){
  const words=plain(query.value).split(/\s+/)
  const found=tracks.filter(t=>words.every(w=>t.text.includes(w)))
  const minutes=Math.round(found.reduce((sum,t)=>sum+t.r.secs,0)/60)
  const length=minutes<60?minutes+' min':Math.floor(minutes/60)+' h '+(minutes%60)+' min'
  count.textContent=found.length?(found.length===1?'1 record':found.length.toLocaleString()+' records')+' · '+length:'No results'
  rows.innerHTML=found.map(({r})=>`<a href="https://www.loc.gov/item/jukebox-${r.id}/" rel="noopener noreferrer" target="_blank">
    <span><strong>${esc(r.title)}</strong><small>${esc(r.artist)} · ${esc(r.date.slice(0,4))} · ${esc(r.label+' '+r.number)}</small></span>
    <span>${svg('AudioLines',14)}${timecode(r.secs,0)}</span><span aria-hidden="true">↗</span></a>`
  ).join('')||'<small>Try a different title, artist or year.</small>'
  rows.scrollTop=0
 }
 query.oninput=filter
 toggle.onclick=()=>{
  panel.hidden=!panel.hidden
  toggle.setAttribute('aria-expanded',String(!panel.hidden))
  toggle.querySelector('b').textContent=panel.hidden?'Browse':'Hide'
  if(!panel.hidden){filter();query.focus({preventScroll:true})}
 }
}

function confirmCatalogRemoval(pack){
 const note=pack.format==='studio-transfers-1'?' Astra can sync it again if it remains in the Mac catalogs folder.':''
 return confirm('Remove '+pack.name+' from sound search in this browser?'+note)
}
function titleFingerprintAttribution(recording,transfer,seconds){
 const full=transfer||(recording.contributor?recording:null)
 const marks=[]
 if(full){
  const {name,version}=full.contributor
  const declared=version==='upload'
  marks.push('<span title="'+esc(full.artist+' — '+full.title)+'">'+esc(name)+' · '+timecode(full.seconds,0)+' full file · '+
   (declared?'Declared upload':'Other recording')+(full.landmarks?' · Sound peaks':'')+'</span>')
  if(transferLengthConflict(full,seconds))marks.push('<span class="videoVersion">'+(seconds?'Different length':'Length unknown')+'</span>')
 }
 if(!recording.contributor){
  const credit=recording.mbid?'https://musicbrainz.org/recording/'+recording.mbid:
   recording.acoustid?'https://acoustid.org/track/'+recording.acoustid:''
  const page=signaturePage(recording)
  if(page)marks.push('<a href="'+esc(page)+'" target="_blank" rel="noreferrer noopener">'+timecode(signatureDuration(recording),0)+' fingerprint ↗</a>')
  if(recording.alternate)marks.push('<a href="'+signaturePage(recording.alternate)+'" target="_blank" rel="noreferrer noopener">Second fingerprint ↗</a>')
  if(credit)marks.push('<a class="videoCredit" title="'+esc(recording.artist+' — '+recording.title)+'" href="'+esc(credit)+'" target="_blank" rel="noreferrer noopener">'+(recording.mbid?'Credit':'Contributor credit')+' ↗</a>')
 }
 return marks.join('')
}

async function openTitleLibrary(source?:ListSource){
 if(linkBlocked()||studioBridge.active)return notify(linkBlocked()||'Finish the current studio session first.')
 await Promise.all([titleLibrary.ready,soundCatalog.ready])
 if(linkBlocked()||studioBridge.active)return
 const library=titleLibrary
 openDialog('YouTube collections',`<section class="titleLibrary">
  <div id="soundCoverage" aria-live="polite"></div>
  <button type="button" id="titleTransferDesk" class="btn compact">${svg('AudioLines',15)} Recording coverage ${svg('ChevronRight',14)}</button>
  <div id="collectionUpdate" aria-live="polite"></div>
  <section class="archiveShelf">
   <label><input type="checkbox" id="useNationalJukebox" ${publicJukebox.enabled?'checked':''}><span>Historical jazz &amp; blues</span></label>
   <button id="archiveToggle" class="shelfButton" type="button" aria-controls="archiveInventory" aria-expanded="false">
    <span>${publicJukebox.count.toLocaleString()} full recordings indexed</span><b>Browse</b>${svg('ChevronDown',14)}
   </button>
   <div id="archiveInventory" hidden>
    <small><a href="https://data.labs.loc.gov/jukebox/" rel="noopener noreferrer" target="_blank">Library of Congress ↗</a></small>
    <div class="archiveSearch">
     <input id="archiveQuery" type="search" aria-label="Search historical recordings" placeholder="Title, artist, year or record number" autocomplete="off" spellcheck="false">
     <small id="archiveCount" role="status"></small>
    </div>
    <div id="archiveRows" tabindex="0" role="region" aria-label="Historical recordings"></div>
   </div>
  </section>
  <details class="printDetails">
   <summary>About sound search &amp; catalogs</summary>
   <p>Studio checks your entire song against catalog fingerprints. Most AcoustID fingerprints cover about the first two minutes of a source. Titles and lengths help identify a version.</p>
   <p>New entries are checked automatically. Resume with <b>Find fingerprints</b>. Unmatched titles can be checked again after 14 days.</p>
   <p>Check full Library of Congress recordings via <b>Evidence → Sound → Verify audio</b> or connect a <button type="button" id="collectionFolder">source folder</button> for direct comparisons.</p>
   <div class="packControls">
    <button class="btn compact" id="printAdd" type="button">${svg('Upload',13)} Add catalog</button>
    <button class="btn compact" id="printExport" type="button">${svg('Download',13)} Export built-in catalog</button>
    <input type="file" accept=".json,application/json" id="printInput" hidden>
   </div>
   <div id="extraPrints"></div>
   <div class="packRow" id="printHistory" hidden><span id="printHistoryCount"></span>
    <button class="btn compact" type="button" id="printFoundExport">Export</button><button class="btn compact" type="button" id="printClear">Clear</button>
   </div>
   <p>Added catalogs stay in this browser. <a target="_blank" rel="noreferrer noopener" href="${signatureSource}">AcoustID fingerprints</a> use <a target="_blank" rel="noreferrer noopener" href="${signatureLicense}">CC BY-SA 3.0</a>. Independent catalogs carry their own credits.</p>
  </details>
  <form class="titleAdd" id="titleAdd">
   <input aria-label="Public YouTube playlist or channel" id="titleURL" inputmode="url" autocapitalize="none" autocomplete="off" placeholder="Playlist or channel URL" maxlength="4096" required>
   <button class="btn primary" type="submit" id="titleIndex">${svg('Plus',16)} Add</button>
   <button class="btn" type="button" id="titleCancel" hidden>Stop</button>
  </form>
  <div id="titleStatus" role="status" hidden></div>
  <div id="titleGroups"></div>
  <button class="btn compact" id="titleRestore" hidden>Restore starting collections</button>
  <section class="titleSearch">
   <div class="titleFilters"><input aria-label="Search video titles, links, channels and labels" id="titleQuery" placeholder="Search titles, artists or video links" type="search" maxlength="140">
    <select id="titleFilter" aria-label="Filter by playlist"></select><select id="titleSound" aria-label="Filter by sound coverage"><option value="any">All entries</option><option value="yes">By sound</option><option value="related">Different length</option><option value="no">Title only</option></select>
   </div>
   <section class="lookupBar" id="printLookup">
    <div><strong id="printScope"></strong>
     <small id="printNotice">MusicBrainz and AcoustID receive public metadata only.</small>
    </div>
    <button class="btn compact" id="printFind" type="button">Find fingerprints</button>
    <button class="btn compact" id="printStop" type="button" hidden>Stop lookup</button>
    <div id="printProgress" role="status" hidden></div>
   </section>
   <div class="titleCounts"><span id="titleCount" aria-live="polite"></span><button class="btn compact" id="titlePrev" aria-label="Previous titles">${svg('ChevronLeft',15)}</button><button class="btn compact" id="titleNext" aria-label="Next titles">${svg('ChevronRight',15)}</button></div>
   <div class="researchView" id="titleRows"></div>
  </section>
 </section>`)
 bindArchiveInventory()
 const root=dialog.querySelector('.titleLibrary'),add=$('titleAdd'),url=$('titleURL'),query=$('titleQuery'),filter=$('titleFilter')
 const selector=$('titleSound'),printInput=$('printInput'),extra=$('extraPrints')
 const entries=$('titleGroups'),status=$('titleStatus'),list=$('titleRows'),count=$('titleCount')
 const previous=$('titlePrev'),next=$('titleNext'),restore=$('titleRestore')
 const current=()=>dialog.open&&root.isConnected
 let request:AbortController|null=null,index,results=[],offset=0,printVideos=new Map(),otherLengths=new Map(),transfers=new Map()
 dialog.addEventListener('close',()=>request?.abort(),{once:true})
 const find=$('printFind'),stop=$('printStop'),history=$('printHistory'),clear=$('printClear')
 const exportFound=$('printFoundExport'),progress=$('printProgress'),scope=$('printScope')
 const size=25
 const say=line=>{status.hidden=!line;status.textContent=line}
 function eligibleRows(){
  const enabled=library.active().videos
  return results.filter(row=>enabled.has(row.id)&&!printVideos.has(row.id)&&playlistPrints.eligible(row))
 }
 function lookupStatus(){
  if(!current())return
  const selected=eligibleRows().length,active=playlistPrints.active
  const allow=studioBridge.hosted||studioBridge.available
  find.hidden=active||!allow;stop.hidden=!active;find.disabled=!selected||!!request
  clear.disabled=active
  scope.textContent=active?'Finding public fingerprints':!allow?'Start the Mac helper to check more titles':
   selected?selected.toLocaleString()+(selected===1?' video to check':' videos to check'):'No unchecked titles in this view'
  $('printNotice').textContent=active?'Keep the tab open. Checks pause during analysis.':
   studioBridge.browser?'Matches titles locally. Only public recording IDs go to AcoustID.':'MusicBrainz and AcoustID receive public metadata only.'
  progress.hidden=!playlistPrints.status;progress.textContent=playlistPrints.status
  history.hidden=soundCatalog.lookups.size===0
  if(!history.hidden){
   const total=soundCatalog.exportFound().records.length
   exportFound.disabled=!total
   $('printHistoryCount').textContent=soundCatalog.lookups.size.toLocaleString()+' checked · '+fingerprintCount(total)
  }
 }
 find.onclick=()=>{if(!request)void playlistPrints.start(eligibleRows())}
 stop.onclick=()=>playlistPrints.stop()
 exportFound.onclick=()=>download(new Blob([JSON.stringify(soundCatalog.exportFound())],{type:'application/json'}),'Sample Sniffer - Recording lookups.json')
 clear.onclick=async()=>{
  if(playlistPrints.active||!confirm('Clear your fingerprint lookup history and its added fingerprints? Built-in and imported catalogs stay available.'))return
  await soundCatalog.clearLookups()
  if(!current())return
  playlistPrints.reset();coverage();search()
 }
 const updatePrints=(e:any)=>{
  if(!current()){playlistPrints.changes.removeEventListener('status',updatePrints);return}
  if(e.detail){
   const top=list.scrollTop
   coverage();search(false)
   list.scrollTop=top
  }
  else lookupStatus()
 }
 playlistPrints.changes.addEventListener('status',updatePrints)
 dialog.addEventListener('close',()=>playlistPrints.changes.removeEventListener('status',updatePrints),{once:true})
 function showResults(){
  if(!current())return
  previous.disabled=offset===0;next.disabled=offset+size>=results.length
  const shown=results.slice(offset,offset+size)
  count.textContent=results.length===1?'1 video':results.length?(offset+1)+'–'+(offset+shown.length)+' of '+results.length.toLocaleString()+' videos':'No matching titles'
  const saved=new Set((p.sourceVideos||[]).map(v=>v.id))
  list.innerHTML=shown.map((row,i)=>{
   const here=row.id===p.target.youtube?.id,keep=p.target.pcm.length&&!here
   const title=row.playlists.map(l=>l.title).join(' · ')
   const other=otherLengths.get(row.id)
   const recording=printVideos.get(row.id)||other
   const mark=recording?titleFingerprintAttribution(recording,transfers.get(row.id),row.seconds):
    ['Title only',soundCatalog.gap(row.id)].filter(Boolean).join(' · ')
   return `<article class="videoResult"><div><a href="${videoPage(row)}" target="_blank" rel="noopener noreferrer">${esc(row.title)} ↗</a>
    <small>${[row.channel,title,row.seconds?timecode(row.seconds,0):''].filter(Boolean).map(x=>esc(x)).join(' · ')}</small>
    <small class="videoScope" data-sound="${recording?'yes':'no'}">${recording?svg('AudioLines',13):''}${mark}${other&&!other.contributor?'<span class="videoVersion">Different length · '+timecode(other.seconds,0)+' recording</span>':''}${titleLibrary.active().videos.has(row.id)?'':' · Excluded'}</small></div>
    ${keep?'<button class="btn compact" data-store-title="'+i+'" '+(saved.has(row.id)?'disabled>Saved':'title="Save link in Evidence">Save lead')+'</button>':here?'<small>Current song</small>':''}</article>`
  }).join('')||'<p>Try another title or choose all playlists.</p>'
  for(const b of list.querySelectorAll('[data-store-title]'))b.onclick=()=>{
   const candidate=shown[+b.dataset.storeTitle]
   if(saveSourceVideos(p,[candidate]).length){
    dirty=true;syncWorkspaceControls();b.textContent='Saved';b.disabled=true
   }else say('Could not save this link. Check the current song and the 256-link project limit.')
  }
  list.scrollTop=0
 }
 function search(reset=true){
  results=lookupTitles(index,query.value,filter.value,true)
   .filter(row=>selector.value==='any'||(selector.value==='related'?otherLengths.has(row.id):
     (printVideos.has(row.id)||otherLengths.has(row.id))===(selector.value==='yes')))
  offset=reset?0:Math.min(offset,Math.floor(Math.max(0,results.length-1)/size)*size)
  lookupStatus();showResults()
 }
 previous.onclick=()=>{offset=Math.max(0,offset-size);showResults()}
 next.onclick=()=>{if(offset+size<results.length){offset+=size;showResults()}}
 filter.onchange=selector.onchange=query.oninput=search
 let memberIds:string[][]=[]
 function coverage(){
  const available=soundCatalog.select(index)
  printVideos=available.videos
  otherLengths=available.related
  transfers=available.transfers
  for(const slot of entries.querySelectorAll('[data-sound-group]')){
   const ids=memberIds[+slot.dataset.soundGroup]
   const total=ids.reduce((n,id)=>n+Number(printVideos.has(id)||otherLengths.has(id)),0)
   slot.textContent=total.toLocaleString()+' of '+ids.length.toLocaleString()+' by sound'
  }
  $('soundCoverage').innerHTML=coveragePanel(soundCatalog.select(library.active()).coverage)
  const section=$('collectionUpdate'),markup=catalogUpdatePanel(p.target)
  if(section.innerHTML!==markup){
   const focused=section.contains(document.activeElement)
   section.innerHTML=markup
   bindCatalogUpdate(p.target)
   if(focused)$('updateSoundScan')?.focus({preventScroll:true})
  }
  if($('updateSoundScan'))$('updateSoundScan').disabled=!!request
  const packs=[...soundCatalog.extra.values()]
  extra.innerHTML=packs.map((pack,i)=>'<div class="packRow"><span>'+esc(pack.name)+' · '+pack.records.reduce((total,r)=>total+1+Number(!!r.alternate),0).toLocaleString()+' fingerprints</span><button class="btn compact" data-remove-pack="'+i+'">Remove</button></div>').join('')
  for(const b of extra.querySelectorAll('[data-remove-pack]'))b.onclick=async()=>{
   const pack=packs[+b.dataset.removePack]
   if(!confirmCatalogRemoval(pack))return
   await soundCatalog.remove(pack.name)
   if(!current())return
   coverage();search();say(soundCatalog.saved?'Catalog removed.':'This change applies to the current tab only.')
  }
 }
 $('useNationalJukebox').onchange=()=>{
  const input=$('useNationalJukebox')
  try{
   soundCatalog.setJukebox(input.checked)
   coverage();search()
   say(soundCatalog.saved?'':'This change applies to the current tab only.')
  }catch(err){input.checked=publicJukebox.enabled;say(err.message)}
 }
 $('printExport').onclick=()=>download(new Blob([JSON.stringify(builtInSignatures)],{type:'application/json'}),'Sample Sniffer - AcoustID fingerprints.json')
 $('printAdd').onclick=()=>printInput.click()
 printInput.onchange=async()=>{
  const file=printInput.files[0];printInput.value=''
  if(!file)return
  $('printAdd').disabled=true
  try{
   const n=await soundCatalog.add(file)
   if(current()){coverage();search();say(n.toLocaleString()+(n===1?' new fingerprint.':' new fingerprints.')+(soundCatalog.saved?'':' This change applies to the current tab only.'))}
  }catch(e){if(current())say(e.message)}
  finally{if(current())$('printAdd').disabled=false}
 }
 function refresh(filterId=filter.value){
  if(!current())return
  const groups=[...library.groups.values()]
  index=indexTitleGroups(groups)
  memberIds=[]
  filter.innerHTML='<option value="">All playlists ('+index.lists.size+')</option>'+[...index.lists].map(([id,title])=>'<option value="'+esc(id)+'">'+esc(title)+'</option>').join('')
  filter.value=index.lists.has(filterId)?filterId:''
  entries.innerHTML=groups.map((g,i)=>{
   const data=indexTitleGroups([g])
   memberIds.push([...data.videos.keys()])
   return `<article class="titleGroup">
    <div><a href="${esc(collectionURL(g.source))}" target="_blank" rel="noopener noreferrer">${esc(g.title)} ↗</a>
     <small>${data.lists.size===1?'1 playlist':data.lists.size+' playlists'} · <span data-sound-group="${i}"></span> · ${new Date(g.updated).toLocaleDateString()}${g.missing?' · '+g.missing+' unavailable':''}</small></div>
    <div><label><input type="checkbox" data-active-group="${i}" ${library.disabled.has(g.key)?'':'checked'} aria-label="Include ${esc(g.title)} in Astra searches">Astra</label>
    <button data-sync-group="${i}" class="btn compact">Refresh</button>
    <button data-forget-group="${i}" class="btn compact" aria-label="Remove ${esc(g.title)}" title="Remove collection">${svg('X',14)}</button></div></article>`
  }).join('')
  coverage()
  restore.hidden=!library.hidden.size
  for(const c of entries.querySelectorAll('[data-active-group]'))c.onchange=async()=>{
   await library.enable(groups[+c.dataset.activeGroup].key,c.checked)
   if(!current())return
   coverage();lookupStatus();showResults()
   say(library.saved?'':'Storage unavailable. Changes apply in this tab only.')
  }
  for(const b of entries.querySelectorAll('[data-sync-group]'))b.onclick=()=>sync(groups[+b.dataset.syncGroup].source)
  for(const b of entries.querySelectorAll('[data-forget-group]'))b.onclick=async()=>{
   const g=groups[+b.dataset.forgetGroup]
   if(!confirm('Remove '+g.title+' from the search library? Your crates and saved evidence will stay intact.'))return
   await library.forget(g.key);refresh()
  }
  if(!library.saved)say('Storage unavailable. Changes apply in this tab only.')
  search()
 }
 restore.onclick=async()=>{
  for(const group of startingCollections)if(library.hidden.has(group.key))await library.install(group)
  refresh()
 }
 const locked=active=>{
  $('titleTransferDesk').disabled=active
  $('titleIndex').hidden=active;$('titleCancel').hidden=!active;url.disabled=active;restore.disabled=active;$('collectionFolder').disabled=active;$('printAdd').disabled=active
  for(const b of entries.querySelectorAll('input,button'))b.disabled=active
  if($('updateSoundScan'))$('updateSoundScan').disabled=active
  if(index)lookupStatus()
 }
 async function sync(key:ListSource){
  if(request)return
  const run=request=new AbortController()
  locked(true);say('Reading public titles…')
  try{
   const incoming=await loadTitleGroup(key,studioBridge.collectionTitles,say,run.signal)
   if(!current()||run.signal.aborted)return
   if(incoming.missing&&library.groups.has(incoming.key))return say('Some playlists were unavailable. The previous collection is unchanged.')
   const existing=index.videos
   await library.install(incoming)
   if(!current())return
   const data=indexTitleGroups([incoming])
   url.value='';query.value='';selector.value='any';playlistPrints.reset()
   say(incoming.title+' · '+data.videos.size.toLocaleString()+' distinct videos from '+data.total.toLocaleString()+' entries.')
   refresh(incoming.lists.length===1?incoming.lists[0].id:'')
   // Only new video IDs from an explicit add/refresh. Never recheck the
   // entire starting collection or launch a crawl on page load or analysis.
   if(!library.disabled.has(incoming.key)){
    const fresh=Array.from(data.videos.values(),entry=>entry.row)
     .filter(row=>!existing.has(row.id)&&!builtInSignatures.gaps?.[row.id]&&
      !printVideos.has(row.id)&&playlistPrints.eligible(row))
    if(fresh.length)void playlistPrints.start(fresh)
   }
  }catch(err){
   if(current())say(run.signal.aborted?'Update stopped. Your collections are unchanged.':err.message||'Could not read this playlist.')
  }finally{request=null;if(current())locked(false)}
 }
 $('titleCancel').onclick=()=>request?.abort()
 $('collectionFolder').onclick=()=>{if(!request)sourceFolder.open()}
 $('titleTransferDesk').onclick=()=>{
  if(request)return
  playlistPrints.changes.removeEventListener('status',updatePrints)
  void openTransferDesk()
 }
 add.onsubmit=e=>{
  e.preventDefault()
  const key=parseCollectionURL(url.value)
  if(!key){say('Enter a public YouTube playlist or channel link.');url.focus();return}
  void sync(key)
 }
 const selected=source&&library.groups.get(collectionKey(source))
 refresh(selected?.lists.length===1?selected.lists[0].id:'')
 if(source&&!selected){url.value=collectionURL(source);void sync(source)}
 else if(selected){say(selected.title+' is already here. Use Refresh to check for new titles.');query.focus()}
 else url.focus()
}
