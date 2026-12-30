// Files stay in the folder. Remember just the browser's read-only directory
// handle, when supported. Resolve permissions only on an explicit UI action.
const sourceFolder=(()=>{
 type Root={name:string,folder?:FileSystemDirectoryHandle,files?:File[],temporary?:boolean}
 let current:Root|null=null,initial:Promise<void>|null=null
 const native=typeof window.showDirectoryPicker==='function'
 const temporary='webkitdirectory' in document.createElement('input')
 async function storage(action:'get'|'put'|'remove',value?:FileSystemDirectoryHandle):Promise<any>{
  const db=await new Promise<IDBDatabase>((resolve,reject)=>{
   const request=indexedDB.open('sniffer-source-folder',1)
   request.onupgradeneeded=()=>request.result.createObjectStore('access')
   request.onsuccess=()=>resolve(request.result)
   request.onerror=()=>reject(request.error)
  })
  try{
   return await new Promise((resolve,reject)=>{
    const tx=db.transaction('access',action==='get'?'readonly':'readwrite')
    const store=tx.objectStore('access')
    const req=action==='get'?store.get('directory'):action==='put'?store.put(value,'directory'):store.delete('directory')
    tx.oncomplete=()=>resolve(req.result)
    tx.onabort=()=>reject(tx.error)
   })
  }finally{db.close()}
 }
 async function restore(){
  if(!native)return
  try{
   const folder=await storage('get')
   if(folder?.kind==='directory')current={name:folder.name,folder}
  }catch{}
 }
 const ready=()=>initial??=restore()
 const allowed=async root=>!root?.folder||await root.folder.queryPermission({mode:'read'})==='granted'
 const eligible=(name:string)=>!name.startsWith('.')&&/\.(?:wav|mp3|m4a|aif|aiff|flac|ogg|oga|opus|aac|weba|caf)$/i.test(name)
 async function* entries(root:Root,valid:()=>boolean,progress:(text:string)=>void){
  if(root.files){
   for(const file of root.files){
    if(!valid())throw Error('Folder search stopped.')
    yield {label:file.webkitRelativePath||file.name,read:async()=>file}
   }
   return
  }
  const pending=[{dir:root.folder,path:root.name}]
  let count=0
  while(pending.length){
   const {dir,path}=pending.pop()
   for await(const handle of dir.values()){
    if(!valid()||root!==current)throw Error('Folder search stopped.')
    if(handle.name.startsWith('.'))continue
    if(handle.kind==='directory')pending.push({dir:handle,path:path+'/'+handle.name})
    else if(eligible(handle.name)){
     if(++count%500===0)progress('Checking names in the source folder · '+count)
     yield {label:path+'/'+handle.name,read:()=>handle.getFile()}
    }
   }
  }
 }
 async function* choices(credits,valid,progress,unavailable){
  // null means a sound search. An empty list of names stays empty.
  if(credits&&!credits.length)return
  await ready()
  const root=current
  if(!root)return
  try{
   if(!await allowed(root)){
    progress('Source folder needs access · File → Source folder')
    unavailable();return
   }
   progress(credits?'Checking the source folder for cited recordings':'Searching the source folder by sound')
   for await(const {label,read} of entries(root,valid,progress)){
    const parts=label.split('/'),filename=parts.at(-1),name=parts.slice(-4).join(' ')
    const track=' '+creditWords(filename)+' '
    const credit=credits?.find(c=>track.includes(' '+creditWords(c.title)+' ')&&matchesSourceName(c.artist,c.title,name)||savedCatalogName(c,filename))
    if(credits&&!credit)continue
    if(!valid()||root!==current)throw Error('Folder search stopped.')
    yield {credit,open:async()=>{
     if(!valid()||root!==current)throw Error('Folder search stopped.')
     const file=await read()
     if(!valid()||root!==current)throw Error('Folder search stopped.')
     return decode(file)
    }}
   }
  }catch(e){
   if(!valid())throw e
   unavailable()
   progress('Source folder unavailable · File → Source folder')
  }
 }
 async function open(){
  if(linkBlocked())return notify(linkBlocked())
  openDialog('Source folder',`<section class="sourceFolder">
   <p>Search a folder and its subfolders by sound, even with missing titles.</p>
   <div class="folderState">${svg('FolderOpen',22)}<div><strong id="folderConnectionName">Checking folder…</strong><small id="folderConnectionInfo" role="status"></small></div></div>
   <div class="dialogActions"><button type="button" class="btn primary" id="sourcePick" hidden>Connect folder</button><button type="button" class="btn" id="sourceTab" hidden>Choose for this tab</button><button type="button" class="btn primary" id="sourceScan" hidden>Scan now on this device</button><button type="button" class="btn" id="sourceForget" hidden>Disconnect</button></div>
   <input type="file" hidden webkitdirectory multiple id="sourceFilesPick">
   ${soundSearchField()}
   <p>Local scans stay on this device. Astra receives names and clips from active recordings. Disconnecting keeps your files and matches.</p>
   </section>`)
  bindSoundSearch()
  const name=$('folderConnectionName'),info=$('folderConnectionInfo'),pick=$('sourcePick'),input=$('sourceFilesPick'),tab=$('sourceTab'),forget=$('sourceForget')
  const active=()=>dialog.open&&name.isConnected
  const scan=$('sourceScan')
  const lock=(busy:boolean)=>{pick.disabled=tab.disabled=forget.disabled=scan.disabled=busy}
  let grant=false
  async function paint(){
   const root=current
   grant=!!root?.folder&&!await allowed(root).catch(()=>false)
   if(!active())return
   name.textContent=root?.name||'No folder connected'
   info.textContent=grant?'Choose Allow access to use this folder again.':root?.temporary?
     (root.files?root.files.length+' audio files · ':'')+'Available in this tab only.':
     root?'Connected in this browser · read only':native?'This browser can remember your choice.':temporary?'Choose a folder for this tab.':'Use Crates in this browser.'
   pick.hidden=!native||!!root&&!grant
   pick.textContent=grant?'Allow access':'Connect folder'
   tab.hidden=!temporary||!!root
   scan.hidden=!root||grant||!p.target.pcm.length||studioBridge.active
   forget.hidden=!root
   lock(false)
  }
  async function change(action:()=>Promise<void>){
   if(linkBlocked())return notify(linkBlocked())
   lock(true)
   try{await action();await paint()}
   catch(e){
    if(active()&&e.name!=='AbortError')info.textContent=e.name==='NotAllowedError'?'Folder access was declined.':'Could not update the folder. Try again or use Crates.'
   }finally{lock(false)}
  }
  pick.onclick=()=>change(async()=>{
   if(grant){await current.folder.requestPermission({mode:'read'});return}
   const folder=await window.showDirectoryPicker({id:'sniffer-sources',mode:'read',startIn:'music'})
   if(!active())return
   current={name:folder.name,folder}
   try{await storage('put',folder)}catch{current.temporary=true}
  })
  tab.onclick=()=>input.click()
  scan.onclick=()=>scanLocalSound(true)
  input.onchange=()=>change(async()=>{
   const files=Array.from(input.files as FileList).filter(f=>eligible(f.name)&&!f.webkitRelativePath.split('/').some(name=>name.startsWith('.')))
   input.value=''
   if(!files.length){notify('Choose a folder containing audio files.');return}
   current={name:files[0].webkitRelativePath.split('/')[0]||'Music',files,temporary:true}
  })
  forget.onclick=()=>change(async()=>{
   if(current&&!current.temporary)await storage('remove')
   current=null
  })
  await ready()
  await paint()
 }
 void ready()
 return {choices,open,get connected(){return !!current},ready}
})()
function soundSearchField(){
 return `<div class="soundScope"><label class="catalogChoice"><input type="checkbox" id="soundFolder" ${analysisDefaults.soundFolder?'checked':''}>Search folder by sound</label>
 <p>Turn off to check cited titles only.</p></div>`
}
function bindSoundSearch(){
 const box=$('soundFolder')
 if(box)box.onchange=()=>{
  analysisDefaults.soundFolder=box.checked
  saveAnalysisDefaults(analysisDefaults.credits,analysisDefaults.limitMinutes)
 }
}

// A local pass can read the connected Mac's measured catalog shelf.
// A plain scan uses no online service. The separate Scan & verify action
// follows acoustic leads to the fixed public-domain archive only.
// Keep its scan counts separate from any previous listening assessment.
const localScans=new WeakMap<Project,any>()
async function scanLocalSound(includeFolder:boolean,updateOnly=false,verifyArchive=false){
 if(!p.target.pcm.length||linkBlocked()||studioBridge.active)return notify('Finish the current operation and select a song.')
 const project=p,target=project.target,signalOwner=new AbortController(),signal=signalOwner.signal
 const folder=!updateOnly&&includeFolder&&sourceFolder.connected
 openDialog('Search by sound',`<section class="sourceFolder" id="soundSearch">
  <div class="folderState">${svg('AudioLines',23)}<div><strong>${esc(p.target.name)}</strong>
  <small role="status" id="soundSearchStep">${updateOnly?'Updating fingerprints…':'Finding repeated audio…'}</small></div></div>
  <p id="soundSearchDetail">${updateOnly?'Checking new and changed fingerprints.':'Checking the song'+(folder?' and connected folder':'')+' on this device.'}</p>
  <div class="dialogActions"><button class="btn" id="skipLocalStem" hidden>Skip separation</button><button class="btn" id="stopSoundSearch">Stop</button></div></section>`)
 const root=$('soundSearch'),step=$('soundSearchStep')
 const active=()=>dialog.open&&root.isConnected&&project===p&&target===p.target&&!signal.aborted&&!linkBlocked()&&!studioBridge.active
 const stop=()=>signalOwner.abort()
 const closed=()=>{if(!dialog.open||!root.isConnected)stop()}
 dialog.addEventListener('close',closed)
 $('stopSoundSearch').onclick=()=>{stop();dialog.close()}
 const update=text=>{if(active())step.textContent=text}
 const scan=updateOnly?null:newSoundSearch(null,folder)
 try{
  await Promise.all([titleLibrary.ready,soundCatalog.ready])
  if(!active())return
  const shelf=studioBridge.canSyncShelf&&typeof syncTransferShelf==='function'?await syncTransferShelf(signal):null
  if(!active())return
  const previous=trackClues.get(project.target.pcm)
  let layerProblem=''
  if(updateOnly){
   if(!previous?.catalog)throw Error('Select a song with an existing sound check.')
   const result=await refreshRecordingSearch(project,previous,signal,update,active)
   if(!active()||!result||trackClues.get(target.pcm)!==previous)return
   layerProblem=result.layerProblem
   trackClues.set(target.pcm,{...previous,catalog:result.catalog})
   mapProgress()
  }
  const clues=updateOnly||previous&&!previous.error&&currentRecordingScan(project.target)&&previous.catalog?.status==='complete'?null:beginSoundClues(project.target,signal,update)
  let staged=[]
  if(scan){
   while(!await scan.advance(project,active,signal,update,Date.now()+28000,batch=>{staged=batch})){
    if(!active())return
   }
  }
  if(clues){
   update('Checking recurring passages and fingerprints…')
   while(!await clues.wait(Date.now()+25000))if(!active())return
  }
  if(!active())return
  const stats=scan?.summary(),info=trackClues.get(project.target.pcm)
  if(!updateOnly&&info?.catalog?.searched&&(project.refs.length||staged.length)){
   await waitForPhaseSources(project,signal,update)
   if(!active())return
   const sources=knownPhaseSources(project)
   for(const {a,cache} of staged)if(cache.take?.tracks?.length)sources.push({a,tracks:cache.take.tracks})
   const prior=info.catalog
   try{
    const next=await checkUnderSources(target,prior,sources,signal,update)
    if(!active()||trackClues.get(target.pcm)!==info||info.catalog!==prior)return
    if(next)info.catalog=next
   }catch(error){
    if(!active())return
    layerProblem=error.message||'Could not check for quieter layers.'
   }
  }
  if(staged.length)attachCrateMatches(staged)
  if(stats)localScans.set(project,{run:studioRun,stats})
  syncWorkspaceControls()
  const catalog=info?.catalog
  if(verifyArchive&&active()&&catalog?.status==='complete'&&publicJukebox.pending(project,catalog).length){
   return await checkPublicTransfers(target)
  }
  step.textContent=[updateOnly?catalogUpdateSummary(catalog):catalog?.status==='complete'?fingerprintCount(catalog.searched)+' checked':catalog?.status==='error'?'Fingerprint scan unavailable':'',stats?.folderUnavailable?'Folder unavailable':stats?stats.folderFiles+' checked · '+stats.added+' added':'',
   info?.error||((info?.pairs.length||0)+(info?.pairs.length===1?' repeat pair':' repeat pairs'))].filter(Boolean).join(' · ')
  const summary=[(shelf?.added||shelf?.skipped)&&shelf.message,stats?.folderUnavailable&&'Reconnect the source folder to try again.',stats?.unchanged&&'Reused '+stats.unchanged+(stats.unchanged===1?' previous check.':' previous checks.'),
   stats?.duplicates&&stats.duplicates+(stats.duplicates===1?' duplicate.':' duplicates.'),stats?.unreadable&&stats.unreadable+' unreadable.',
   stats?.excluded&&stats.excluded+' excluded.',stats?.overflow&&stats.overflow+' over the project limit.'].filter(Boolean).join(' ')
  $('soundSearchDetail').textContent=[catalog&&recordingOutcome(catalog),summary,layerProblem,info?.pairs.length&&!catalog?.candidates.length?'Check Repeats in Evidence.':''].filter(Boolean).join(' ')
  const actions=root.querySelector('.dialogActions')
  actions.innerHTML=(p.refs.length||catalog?.candidates.length||info?.pairs.length?'<button class="btn primary" id="showSoundMap">View Trace</button>':'')+
   (hasResearch(p)?'<button class="btn" id="showSoundPairs">Evidence</button>':'')+'<button class="btn" data-act="close">Done</button>'
  if($('showSoundMap'))$('showSoundMap').onclick=()=>{dialog.close();openStudioTrace()}
  if($('showSoundPairs'))$('showSoundPairs').onclick=()=>{
   showInvestigationFindings()
   if(catalog?.candidates.length)dialog.querySelector('[data-research="sound"]')?.click()
  }
 }catch(e){
  if(active()){step.textContent=e.message||'The sound check could not finish.';$('stopSoundSearch').textContent='Close'}
 }finally{dialog.removeEventListener('close',closed);stop()}
}

function exportSelectionMap(target,report){
 const map={format:'sample-sniffer-selection-1',song:target.name,seconds:secs(target),catalog:report}
 const filename='Sample Sniffer - Selection.json'
 download(new Blob([JSON.stringify(map,null,2)+'\n'],{type:'application/json'}),filename)
 return filename
}
// An isolated selection has no access to references, public searches or
// repeat layers outside its boundaries. Only the final song times are offset.
async function searchSoundSelection(from:number,to:number,back?:()=>void){
 if(!p.target.pcm.length||linkBlocked()||studioBridge.active||sniffRunning)
  return notify('Finish the current operation before searching a selection.')
 const project=p,target=p.target
 const first=clamp(frame(from),0,target.pcm.length),last=clamp(frame(to),0,target.pcm.length)
 if(!Number.isFinite(first+last)||last-first<.5*44100)
  return notify('Select at least half a second. A longer phrase gives the search more to compare.')
 const start=first/44100,end=last/44100,stamp=timecode(start,3)+' – '+timecode(end,3)
 const controller=new AbortController(),signal=controller.signal
 stopSniff()
 openDialog('Search selection by sound',`<section class="sourceFolder" id="cutSearch">
  <div class="folderState">${svg('AudioLines',23)}<div><strong>${esc(target.name)}</strong>
  <small role="status" id="cutStep">Reading fingerprints…</small></div></div>
  <p>${stamp} · Checking on this device.</p>
  <div class="dialogActions"><button class="btn" id="stopCut">Stop</button></div></section>`)
 const root=$('cutSearch'),step=$('cutStep')
 const active=()=>dialog.open&&root.isConnected&&p===project&&p.target===target&&!signal.aborted
 const cancel=()=>controller.abort()
 const closed=()=>{if(!dialog.open||!root.isConnected)cancel()}
 dialog.addEventListener('close',closed)
 $('stopCut').onclick=()=>{cancel();if(back&&p===project&&p.target===target)back();else dialog.close()}
 $('stopCut').focus()
 try{
  // A slice prevents structured cloning of the whole song to the worker.
  const cut={pcm:isolateSongSamples(target.pcm,first,last),youtube:target.youtube}
  const result=await searchRecordingCatalog(cut,[],signal,text=>{if(active())step.textContent=text},false)
  if(!active())return
  const report=placeSelection(result,start,end)
  openDialog('Selection results',`<div class="evidenceNotes selectionNotes">
   <div class="selectionHeading"><strong>${esc(target.name)}</strong><time>${stamp}</time></div>
   <div class="researchView">${recordingEvidence(report,target)}</div>
   <p class="selectionHint">Whole-song results are unchanged.</p>
  </div><div class="dialogActions">
   ${back?'<button class="btn" id="backToRepeats">Back to repeats</button>':''}
   ${report.status==='complete'?'<button class="btn" id="saveSelectionMap">Export selection map</button>':''}
   <button class="btn primary" data-act="close">Done</button></div>`)
  dialog.scrollTop=0
  const stop=bindResearchPanels({catalog:report,pairs:[]})
  if(back)$('backToRepeats').onclick=()=>{stop();back()}
  if($('saveSelectionMap'))$('saveSelectionMap').onclick=()=>{
   exportSelectionMap(target,report)
  }
  dialog.querySelector('.dialogTitle button')?.focus({preventScroll:true})
 }catch(e){
  if(active()){
   step.textContent=e.message||'Could not check this selection.'
   $('stopCut').textContent=back?'Back to repeats':'Close'
  }
 }finally{dialog.removeEventListener('close',closed);cancel()}
}
