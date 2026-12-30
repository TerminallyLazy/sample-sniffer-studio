type StudioRole='song'|'reference'|'crate'
type StudioRecording={title:string,asset?:AudioAsset,file?:File,link?:CrateTrack,linked?:LinkRow}
const lastStudioSong='sample-sniffer.song.v1'
const sameTake=(a?:File,b?:File)=>!!a&&!!b&&a.name===b.name&&a.size===b.size&&a.lastModified===b.lastModified
let intakeRevision=0
function rememberSong(){
 if(!p.target.pcm.length)return
 const file=studioFiles.get(p.target.pcm)
 const match=file&&sleeveItems().find(item=>item.file===file)
 try{localStorage.setItem(lastStudioSong,match?.id||'empty')}catch{}
}
async function restoreStudioSong(){
 const crate=crateView(),project=p,revision=intakeRevision
 const current=()=>crate===crateView()&&revision===intakeRevision&&p===project&&!p.target.pcm.length&&!busy&&!dirty&&!dialog.open&&!cratePanel.open&&!linkBlocked()
 try{
  const [local,saved]=await Promise.all([crateMedia.ready(crate),linkStore.ready(crate)])
  if(!current())return
  if(page==='rack'&&device==='sniff')paintEmptyInvestigation()
  let id=''
  try{id=localStorage.getItem(lastStudioSong)||''}catch{}
  if(id==='empty')return
  const all=[...local,...saved],row=all.find(r=>r.id===id)||(all.length===1?all[0]:undefined)
  if(!row)return
  const song='videoId' in row?await decodeLinkRow(row,crate.tracks.find(t=>linkStore.peek(crate,t)===row)?.title||row.title):await decode(row.file)
  if(!current()||!sleeveItems().some(item=>item.file===row.file))return
  install({...empty(),target:song})
  estimateTakeMusic(p)
 }catch{/* The crate remains usable even if this browser cannot reopen a take. */}
}
function studioSelection(role:StudioRole,desk=false){
 const items=sleeveItems().map((row,index)=>({...row,index}))
   .filter(item=>!item.isPlaylist&&(!item.asset||(item.asset!==p.target&&role==='song')))
 const action=role==='reference'?'sourceFiles':'targetFile'
 return `<div class="studioPick" data-drop-role="${role}">
 <button class="studioBrowse" data-act="${action}">${desk?snifferEmblem()+'<span>'+svg('Upload',21):svg('Upload',21)+'<span>'}Drop ${role==='reference'?'references':'a song'} or browse</span></button>
 <form class="studioURL"><input type="text" inputmode="url" placeholder="YouTube link" aria-label="YouTube link" autocomplete="off" required><button class="cap ${role==='song'&&studioBridge.codexAvailable?'':'tangerine'}" type="submit">Add</button>${role==='song'&&studioBridge.codexAvailable?'<button type="submit" class="cap tangerine traceLink" value="trace" title="Load the song and find its sources with Astra">Trace</button>':''}</form>
 ${items.length?`<div class="studioList" aria-label="${esc(crateView().name)}">${items.map(item=>`<button type="button" data-load="${item.index}" draggable="true" title="${esc(item.title)}">${svg(item.link?'CirclePlay':'Disc3',17)}<span>${esc(item.title)}</span>${svg('Plus',15)}</button>`).join('')}</div>`:''}
 </div>`
}
function bindStudioSelection(root:HTMLElement,role:StudioRole){
 const form=root.querySelector('.studioURL') as HTMLFormElement
 const input=form.querySelector('input')
 const traceButton=form.querySelector<HTMLButtonElement>('.traceLink')
 input.oninput=()=>{
  input.setCustomValidity('')
  if(!traceButton)return
  const collection=parseCollectionURL(input.value)
  traceButton.textContent=collection?'Index':'Trace'
  traceButton.title=collection?'Index public titles and find acoustic fingerprints for Astra':'Load the song and find its sources with Astra'
  form.querySelector('button:not(.traceLink)').hidden=!!collection?.channel
 }
 if(traceButton)input.onkeydown=e=>{
  if(e.key==='Enter'&&!e.isComposing&&(parseCollectionURL(input.value)||!parseCrateLink(input.value)?.isPlaylist)){
   e.preventDefault();form.requestSubmit(traceButton)
  }
 }
 form.onsubmit=e=>{
  e.preventDefault()
  const group=parseCollectionURL(input.value)
  if(group&&(group.channel||(e.submitter as HTMLButtonElement)?.value==='trace'))return openTitleLibrary(group)
  const link=parseCrateLink(input.value)
  if(!link){input.setCustomValidity('Enter a YouTube song or playlist link.');input.reportValidity();return}
  const trace=(e.submitter as HTMLButtonElement)?.value==='trace'
  if(trace&&link.isPlaylist){input.setCustomValidity('Choose one video to trace.');input.reportValidity();return}
  receiveStudioLink(link,role,trace?crateLink(link):'')
 }
 for(const b of root.querySelectorAll<HTMLElement>('[data-load]')){
  const index=+b.dataset.load,item=sleeveItems()[index]
  b.onclick=()=>loadStudioItem(item,role)
  b.ondragstart=e=>dragSleeve(e,index)
 }
}
function chooseStudioTrack(role:StudioRole='song'){
 if(typeof studioExample!=='undefined')return notify('This demo uses Tide Pool only.')
 if(linkBlocked())return notify(linkBlocked())
 ++intakeRevision
 if(!p.target.pcm.length)role='song'
 openDialog(role==='song'?'Import song':'Add reference',studioSelection(role)+(role==='reference'?'<div class="dialogActions"><button class="btn" id="searchRef">Search catalog</button></div>':''))
 if(role==='reference')$('searchRef').onclick=()=>{dialog.close();catalogDialog()}
 bindStudioSelection(dialog,role)
}
function paintEmptyInvestigation(){
 $('stepRack').innerHTML=''
 $('unit').innerHTML=`<div class="voiceTop">${plate('SN–01','Sample investigation')}</div>
 <div class="studioIntake" data-drop-role="song"><div id="recordSeat"></div>
 ${studioSelection('song',true)}</div>`
 mountRecordDock()
 bindStudioSelection($('unit'),'song')
}
function promoteReference(id:string){
 const a=p.refs.find(r=>r.id===id)
 if(a&&!linkBlocked())return openStudioRecordings([{asset:a,title:a.name}],'song','sniff',false,true)
}
function receiveStudioLink(link:CrateTrack,role:StudioRole,astraRequest=''){
 if(typeof studioExample!=='undefined')return notify('This demo uses Tide Pool only.')
 if(linkBlocked())return notify(linkBlocked())
 ++intakeRevision
 const c=crateView(),added=insertCrateTracks(c,[link])
 const first=added[0]||c.tracks.find(item=>item.id===link.id&&item.start===link.start&&item.isPlaylist===link.isPlaylist)
 if(!first)return notify('This crate is full.')
 c.current=c.tracks.indexOf(first)
 saveCrates();drawCrate();lookupCrateItems(added)
 dialog.close()
 if(first.isPlaylist||cratePanel.open)return openCrates()
 if(role==='crate')return switchPage('gallery')
 if(astraRequest&&role==='song')return linkedTrackAction(first,'song',astraRequest)
 return loadStudioItem({link:first,title:first.title},role)
}
function receiveStudioFiles(files:File[],role:StudioRole){
 if(typeof studioExample!=='undefined')return notify('This demo uses Tide Pool only.')
 if(!files.length)return
 if(linkBlocked())return notify(linkBlocked())
 ++intakeRevision
 if(/\.sniff$/i.test(files[0].name))return replaceAfterCheck(()=>readFiles(files,'projectFile'))
 const batch=files.filter(f=>crateMediaType(f))
 if(!batch.length)return notify('Choose an audio or video file.')
 if(role==='crate'){
  dialog.close()
  return crateMedia.add(batch).catch(err=>notify(err.message))
 }
 const recordings:StudioRecording[]=[]
 for(const file of batch)if(!recordings.some(row=>sameTake(row.file,file)))recordings.push({file,title:file.name})
 const workspace=page==='rack'&&device!=='sniff'?'instrument':page==='map'||page==='studio'?'arrange':'sniff'
 return openStudioRecordings(recordings,role,workspace,true)
}
async function loadStudioItem(item:StudioRecording,role:StudioRole){
 if(!item||linkBlocked())return notify(linkBlocked()||'Select a track again.')
 ++intakeRevision
 if(role==='reference'&&!p.target.pcm.length)role='song'
 if(role==='crate')return switchPage('gallery')
 if(item.link&&!item.asset){
  dialog.close()
  return linkedTrackAction(item.link,role==='reference'?'source':'song')
 }
 return openStudioRecordings([item],role,'sniff')
}
function openStudioRecordings(items:StudioRecording[],role:StudioRole,workspace:string,addFiles=false,swap=false,afterSong?:()=>void){
 const append=role==='reference'&&!!p.target.pcm.length
 const project=p,crate=crateView()
 if(items.length>129)return notify('Choose up to 128 references.')
 if(!afterSong&&items.length===1&&items[0].asset===p.target){
  dialog.close()
  if(append)return notify('This is already the song.')
  return selectDevice('sniff')
 }
 async function load(){
  if(project!==p||crate!==crateView()||linkBlocked())return notify('The session changed. Select the track again.')
  dialog.close();localAudition.release();stopSniff()
  const seq=newWork()
  try{
   const rows=await crateMedia.ready(crate)
   if(seq!==generation)return
   const incoming=items.map(item=>item.file).filter(f=>f&&!rows.some(row=>sameTake(f,row.file)))
   const tracks:AudioAsset[]=[]
   let total=append?assets().reduce((n,a)=>n+secs(a),0):0
   for(const item of items){
    const f=(addFiles&&rows.find(row=>sameTake(item.file,row.file))?.file)||item.file
    const existing=item.asset||(f&&assets().find(a=>studioFiles.get(a.pcm)===f))
    if(append&&existing&&!p.backing?.includes(existing))continue
    const a=existing||(item.linked?await decodeLinkRow(item.linked,item.title):await decode(f))
    if(seq!==generation)return
    if(!append||!backingFor(a))total+=secs(a)
    if(total>projectAudioSeconds)throw Error('Keep the combined audio under 60 minutes.')
    tracks.push(a)
   }
   if(append&&assets().length+tracks.filter(a=>!backingFor(a)).length>129)throw Error('Choose up to 128 references.')
   if(addFiles&&incoming.length&&crate===crateView())await crateMedia.add(incoming)
   if(seq!==generation)return
   finishWork()
   if(!tracks.length){selectDevice('sniff');return notify('Already in this investigation.')}
   if(append){
    attachReferences(tracks);resetSniff();render();selectDevice('sniff');return
   }
   const [target,...extra]=tracks
   // An ordinary song change starts a new case. Only the explicit swap
   // control carries the old song and its comparison set to the new one.
   const refs=swap&&p.refs.includes(target)?[p.target,...p.refs].filter(a=>a!==target):[]
   for(const a of extra)if(!refs.includes(a)&&a!==target)refs.push(a)
   if(refs.length>128||refs.reduce((n,a)=>n+secs(a),secs(target))>projectAudioSeconds)throw Error('Remove some references first. The combined limit is 60 minutes.')
   if(workspace==='arrange')return runAnalysis(target,refs)
   install({...empty(),target,refs})
   if(workspace==='sniff')selectDevice('sniff')
   else if(!['pads','keys'].includes(device))selectDevice('pads')
   estimateTakeMusic(p)
   afterSong?.()
  }catch(err){
   if(seq!==generation)return
   cancelWork(err.name==='EncodingError'?'Could not read the audio. Try WAV or MP3.':err.message)
  }
 }
 if(!append&&dirty)return replaceAfterCheck(load)
 return load()
}

function studioDropZone(target:Element){
 const zone=target.closest<HTMLElement>('[data-drop-role],#labPage,[data-page="gallery"],#shelf,#source,#target')
 const pick=dialog.open?dialog.querySelector<HTMLElement>('.studioPick'):null
 if(pick)return pick
 if(cratePanel.open)return cratePanel
 if(zone)return zone
 if(page==='gallery')return $('gallery')
 if(page==='rack')return $('unit').querySelector('[data-drop-role=song]')||$('case')
 return page==='map'?$('mapRoom'):$('target')
}
function studioDropRole(zone:HTMLElement):StudioRole{
 if(zone===cratePanel||zone.id==='shelf'||zone.dataset.page==='gallery')return 'crate'
 if(zone.id==='source'&&p.target.pcm.length)return 'reference'
 if(zone.dataset.dropRole==='reference'&&p.target.pcm.length)return 'reference'
 return zone.dataset.dropRole==='crate'?'crate':'song'
}
function installStudioDrop(){
 const mime='application/x-sniffer-track'
 const accepts=(dt:DataTransfer)=>['Files',mime,'text/uri-list','text/plain','text/x-moz-url'].some(t=>dt.types.includes(t))
 let last:HTMLElement|null=null
 function clear(){
  last?.classList.remove('studioHover')
  last=null;$('drop').hidden=true
  document.body.classList.remove('carryingTrack')
 }
 window.addEventListener('dragover',e=>{
  const dt=e.dataTransfer
  if(!dt||!accepts(dt))return
  e.preventDefault()
  if(linkBlocked()||dialog.open&&!dialog.querySelector('.studioPick')){dt.dropEffect='none';clear();return}
  dt.dropEffect='copy'
  const zone=studioDropZone(e.target as Element)
  if(zone===last)return
  clear()
  if(dt.types.includes(mime))document.body.classList.add('carryingTrack')
  last=zone;zone.classList.add('studioHover')
  $('drop').textContent={song:'Load song',reference:'Add reference',crate:'Add to crate'}[studioDropRole(zone)]
  $('drop').hidden=dialog.open||cratePanel.open
 })
 window.addEventListener('dragend',clear)
 window.addEventListener('dragleave',e=>{if(!e.relatedTarget)clear()})
 window.addEventListener('drop',e=>{
  clear()
  const dt=e.dataTransfer
  if(!dt||!accepts(dt))return
  e.preventDefault()
  if(dialog.open&&!dialog.querySelector('.studioPick'))return
  const zone=studioDropZone(e.target as Element),role=studioDropRole(zone)
  const key=dt.getData(mime)
  if(zone.id==='deck'&&/^\d+$/.test(key)){
   spinSleeve(+key)
   return
  }
  if(/^\d+$/.test(key)){
   if(role!=='crate')loadStudioItem(sleeveItems()[Number(key)],role)
   return
  }
  if(dt.files.length){
   if(zone.id==='labPage')selectDevice('sniff')
   if(zone.dataset.page==='gallery')switchPage('gallery')
   receiveStudioFiles(Array.from(dt.files),role)
   return
  }
  const raw=dt.getData('text/uri-list')||dt.getData('text/x-moz-url')||dt.getData('text/plain')
  const link=raw.split(/\r?\n/).map(line=>parseCrateLink(line)).find(Boolean)
  if(link)receiveStudioLink(link,role)
  else notify('Drop a YouTube link, audio or video file.')
 })
}

// Use pointer capture for in-app record transfers. Native file and URL drops
// continue to use DataTransfer, including drops from Finder and other tabs.
function wireRecordCarry(){
 const selector='.rgAlbum[draggable=true],#rgTitle[draggable=true],.labRefName,.jacket[draggable=true],#recordTitle[draggable=true]'
 let gesture=null,blockClick=false
 const shadow=document.createElement('span')
 shadow.className='carrySleeve'
 shadow.setAttribute('aria-hidden','true')
 function release(){
  gesture?.zone?.classList.remove('studioHover')
  document.body.classList.remove('carryingTrack')
  shadow.remove();gesture=null
 }
 function locate(g,x,y){
  const hit=document.elementFromPoint(x,y)
  if(!hit)return null
  const zone=hit.closest('#labPage,[data-drop-role=song],[data-drop-role=reference],#target,#source,#deck,[data-page=rack]')
  if(zone===g.zone)return zone
  g.zone?.classList.remove('studioHover')
  zone?.classList.add('studioHover')
  g.zone=zone
  return zone
 }
 window.addEventListener('pointerdown',e=>{
  blockClick=false
  if(gesture||e.button!==0||!e.isPrimary||dialog.open||cratePanel.open||linkBlocked())return
  const el=(e.target as HTMLElement).closest<HTMLElement>(selector)
  if(!el)return
  if(e.pointerType==='touch'&&el.classList.contains('rgAlbum'))return
  const items=sleeveItems(),k=el.dataset
  const item=k.playRef!=null?items.find(a=>a.asset===p.refs[+k.playRef]):
     k.record!=null?items[+k.record]:items[(shelfAt+Number(k.stack||0))%items.length]
  if(!item||item.isPlaylist)return
  gesture={el,id:e.pointerId,item,x:e.clientX,y:e.clientY,active:false,zone:null}
  el.setPointerCapture(e.pointerId)
  e.preventDefault()
 },true)
 window.addEventListener('dragstart',e=>{if(gesture)e.preventDefault()},true)
 window.addEventListener('pointermove',e=>{
  const g=gesture
  if(!g||e.pointerId!==g.id)return
  if(!g.active){
   if(Math.hypot(e.clientX-g.x,e.clientY-g.y)<6)return
   g.active=true
   shadow.textContent=g.item.title
   document.body.append(shadow)
   document.body.classList.add('carryingTrack')
  }
  shadow.style.transform=`translate3d(${e.clientX+14}px,${e.clientY+14}px,0)`
  locate(g,e.clientX,e.clientY)
 },true)
 window.addEventListener('pointerup',e=>{
  const g=gesture
  if(!g||e.pointerId!==g.id)return
  const zone=g.active&&locate(g,e.clientX,e.clientY)
  blockClick=g.active
  release()
  if(!zone)return
  if(zone.id==='deck'){
    const i=sleeveItems().findIndex(a=>a.asset&&a.asset===g.item.asset||a.link&&a.link===g.item.link||a.file&&a.file===g.item.file)
    spinSleeve(i)
  }else void loadStudioItem(g.item,studioDropRole(zone))
 },true)
 window.addEventListener('click',e=>{
  if(blockClick&&e.detail){blockClick=false;e.preventDefault();e.stopImmediatePropagation()}
 },true)
 window.addEventListener('pointercancel',release,true)
 window.addEventListener('lostpointercapture',release,true)
 window.addEventListener('blur',release)
}
