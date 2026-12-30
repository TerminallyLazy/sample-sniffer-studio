function stemToolState(data,hosted){
 const info=data?.stemFission
 if(info?.ready){
  const device=info.device==='mps'?'GPU':info.device==='cpu'?'CPU':''
  return '<b class="ok">'+esc([info.active?'Running':info.model,device].filter(Boolean).join(' · '))+'</b>'
 }
 if(!data)return '<b>Offline</b>'
 const update=!info
 const help=update?'Open Mac helper v28 or later.':'Open <strong>Set Up Stem Fission.command</strong> '+(hosted?'in the Mac helper folder.':'beside Start Sample Sniffer.command.')
 return '<b>'+(update?'Update helper':'Setup needed')+'</b><div>'+help+
  (hosted?' <a href="/Connect-Sample-Sniffer.zip" download="Connect-Sample-Sniffer.zip">Get Mac helper</a>':'')+'</div>'
}
// One browser for the catalogs used by Astra. The visible row, a
// fingerprint lead and a linked waveform are three independent things.
async function openSources(start=''){
 const project=p,target=p.target
 await Promise.all([titleLibrary.ready,soundCatalog.ready,sourceFolder.ready()])
 if(p!==project||target!==p.target)return
 const loaded=!!target.pcm.length
 const tabs=[
  ['song','This song','AudioWaveform'],['acoustid','AcoustID','ScanLine'],['musicbrainz','MusicBrainz','LibraryBig'],
  ['youtube','YouTube','CirclePlay'],['jukebox','National Jukebox','Disc3'],['commons','Wikimedia Commons','Waves'],
  ['archive','Internet Archive','Library'],['local','On this device','HardDrive'],
  ['coverage','Recording coverage','Gauge'],['tools','Tools','SlidersHorizontal']
 ].filter(([k])=>loaded||k!=='song')
 let tab=tabs.some(([k])=>k===start)?start:tabs[0][0]
 const choice=(id,name,icon)=>'<button type="button" data-shelf="'+id+'">'+svg(icon,17)+'<span>'+name+'</span>'+(id==='coverage'?svg('ChevronRight',14):'')+'</button>'
 openDialog('Sources &amp; tools','<section id="sourceDesk"><nav aria-label="Recording sources">'+
  tabs.map(([key,name,icon],i)=>(i&&['acoustid','commons','coverage'].includes(key)?'<hr>':'')+choice(key,name,icon)).join('')+
  '</nav><label class="deskSelect"><select aria-label="Recording source" id="sourceTabSelect">'+
  tabs.map(([key,name])=>'<option value="'+key+'">'+name+'</option>').join('')+
  '</select></label><div class="shelfBody"><div id="shelfHead"></div>'+
  '<div id="shelfList" tabindex="-1"></div><div id="shelfFoot"></div></div></section>')
 const root=$('sourceDesk'),main=$('shelfList'),head=$('shelfHead'),foot=$('shelfFoot'),select=$('sourceTabSelect')
 const header=dialog.querySelector('.dialogTitle h2')
 header.insertAdjacentHTML('afterbegin','<span aria-hidden="true" class="guideLogo"><i></i><i></i><i></i></span>')
 let version=0,offset=0,serial=0,rows=[],shown=[],directory,filter='all'
 let network:AbortController|null=null,query='',pending=false
 let collection='',members:Set<string>|null=null
 const size=18
 const catalog=()=>trackClues.get(target.pcm)?.catalog
 const leads=()=>catalogLeadIndex(catalog()?.candidates)
 const fmt=value=>Number(value).toLocaleString()
 const count=studioCount
 const current=()=>dialog.open&&root.isConnected&&p===project&&p.target===target
 const available=()=>current()&&!busy&&!linkBlocked()&&!studioBridge.active
 const btn=(key,title,icon='',primary=false,disabled=false)=>'<button type="button" data-shelf-action="'+key+'" class="btn compact'+(primary?' primary':'')+'"'+(disabled?' disabled':'')+'>'+(icon?svg(icon,15):'')+title+'</button>'
 const link=(url,title)=>'<a target="_blank" href="'+esc(url)+'" rel="noopener noreferrer">'+esc(title)+' ↗</a>'
 const stamp=n=>n?timecode(n,0):'–'
 const muted=text=>'<p class="shelfHint">'+esc(text)+'</p>'
 const message=(name,detail='',icon='Search')=>{
  main.innerHTML='<div class="shelfEmpty">'+svg(icon,30)+'<strong>'+esc(name)+'</strong>'+(detail?muted(detail):'')+'</div>'
 }
 const toolbar=(title,body='',tools='')=>'<div class="shelfTitle"><h3>'+esc(title)+'</h3>'+tools+'</div>'+body
 function status(line,action=''){
  foot.innerHTML='<span role="status">'+esc(line)+'</span>'+action
 }
 function details(values){
  return values.filter(Boolean).join(' · ')
 }
 function confirmed(page){
  if(!page||!loaded)return
  const a=project.refs.find(a=>a.source?.page===page)
  if(a&&getSourceLinks(project).some(m=>m.asset===a.id))return a.id
 }
 function song(){
  const s=sourceSummary(project)
  const changed=s.stale||s.retryPeaks
  const ready=s.status==='complete'
  const cards=[[ready?s.checked:s.available,ready?'Fingerprints checked':'Fingerprints available'],
   [s.leads,s.leads===1?'Fingerprint lead':'Fingerprint leads'],[s.linked,s.linked===1?'Matched source':'Matched sources']]
  const report=trackClues.get(target.pcm)?.catalog
  const pending=publicJukebox.pending(project,report).length
  head.innerHTML=toolbar(target.name,'<div class="shelfMeters">'+cards.map(([n,label])=>'<div><b>'+fmt(n)+'</b><span>'+label+'</span></div>').join('')+'</div>')
  function idle(r){
   if(r.enabled===false)return 'Off'
   if(r.id==='youtube')return fmt(r.bySound)+' with fingerprints · '+fmt(r.titleOnly)+' title only'
   if(r.id==='local')return r.folder?'Folder connected':'No references'
   if(r.id==='musicbrainz')return count(r.available,'recording credit')
   if(r.id==='transfers'&&!r.available)return 'Request fingerprints'
   if(r.available!=null)return fmt(r.available)+' available'+(r.landmarkPrints?' · '+fmt(r.landmarkPrints)+' with sound peaks':'')
   return 'Search recordings'
  }
  function activity(r){
   const values=[
    r.checked&&fmt(r.checked)+' checked',r.leads&&count(r.leads,r.id==='youtube'?'catalog lead':'lead'),r.pages&&count(r.pages,'result page'),
    r.searches&&count(r.searches,'search','searches'),r.results&&count(r.results,'result'),
    r.lookups&&count(r.lookups,'lookup'),r.found&&r.found+' found',
    r.compared&&r.compared+' compared',r.linked&&r.linked+' in Trace',
    r.errors&&count(r.errors,'error')
   ]
   if(r.id==='youtube'&&r.savedLinks)values.push(count(r.savedLinks,'saved link'))
   if(r.id==='local'&&r.available)values.push(count(r.available,'reference'))
   if(r.landmarkSearched)values.push(count(r.landmarkSearched,'peak check'))
   if(r.landmarkUnavailable)values.push('Peak checks incomplete')
   const route=r.id==='transfers'?'coverage':r.id
   const value=details(values)
   const narrow=route==='coverage'?r.available?' data-full-files':'':r.leads&&!s.stale?' data-current-leads':''
   const tone=r.landmarkUnavailable?' class="limited"':value?' class="inUse"':''
   return '<button type="button" data-provider="'+r.id+'" data-shelf="'+route+'"'+narrow+tone+'><span>'+esc(r.name)+'</span>'+
    '<small>'+esc(value||idle(r))+'</small>'+svg('ChevronRight',15)+'</button>'
  }
  main.innerHTML='<div class="shelfUsage songUsage">'+s.providers.map(activity).join('')+'</div>'
  status(s.retryPeaks?'Peak checks incomplete':changed?'Catalog changed':ready?count(s.passages,'passage')+' in Trace':s.status==='error'?'Scan unavailable':'No scan yet',
   '<div class="shelfBtns">'+(s.linked?btn('trace','Trace','Layers'):'')+
   (hasResearch(p)?btn('evidence','Evidence','ListMusic'):'')+
   (pending?btn('transfer','Check archive ('+pending+')','Disc3',false,!available()):'')+
   btn(changed?'update':'scan',s.retryPeaks?'Retry sound peaks':changed?'Update song':'Local scan','ScanLine',true,!available())+'</div>')
 }
 function tools(){
  head.innerHTML=toolbar('Studio tools','',btn('versions',studioBridge.browser?'Refresh':'Check versions','RefreshCcw'))
  main.innerHTML=(typeof analysisEngineField==='function'?analysisEngineField():'')+'<div id="installedTools"></div><div class="shelfSettings">'+analysisLimitField()+
   '<div class="shelfStem"><label class="shelfToggle"><input type="checkbox" id="deskStem" '+(analysisDefaults.stemFission?'checked':'')+' aria-describedby="stemState"><span>Stem Fission<small>Search vocals and backing separately after the mix.</small></span></label>'+
   '<div id="stemState" role="status"></div></div>'+
   (loaded?'<label class="shelfToggle"><input type="checkbox" id="deskMonitor" '+(sniffMonitor?'checked':'')+'><span>Monitor audio<small>Play the excerpts being compared. This does not affect the results.</small></span></label>':'')+
   '</div>'
  const limit=$('analysisLimit'),monitor=$('deskMonitor'),stem=$('deskStem')
  const selector=$('analysisEngine')
  if(selector){
   selector.disabled=!available()
   selector.onchange=()=>{
    network?.abort();network=null
    browserModels.set(selector.value)
    tools()
   }
  }
  limit.disabled=stem.disabled=!available()
  limit.onchange=()=>saveAnalysisDefaults(analysisDefaults.credits,Number(limit.value))
  stem.onchange=()=>{
   analysisDefaults.stemFission=stem.checked
   saveAnalysisDefaults(analysisDefaults.credits,analysisDefaults.limitMinutes)
  }
  if(monitor)monitor.onchange=()=>{
   sniffMonitor=monitor.checked
   if($('labListen'))$('labListen').checked=sniffMonitor
   if($('runListen'))$('runListen').checked=sniffMonitor
   if(sniffMonitor)audio();else stopSniff()
  }
  status(available()?'Settings apply to future investigations.':'Recording settings are in use.')
  void versions()
 }
 async function versions(){
  if(network)return
  const panel=$('installedTools'),stem=$('stemState'),button=head.querySelector('[data-shelf-action="versions"]')
  const controller=network=new AbortController()
  button.disabled=true
  stem.textContent=''
  panel.innerHTML='<p role="status">Checking tools…</p>'
  try{
   if(studioBridge.browser)return await showBrowserVersions(panel,stem,button,controller.signal,available)
   const data=await studioBridge.toolInventory(controller.signal)
   if(!current()||!panel.isConnected||controller.signal.aborted)return
   stem.innerHTML=stemToolState(data,studioBridge.hosted)
   const roles={'Mac helper':'Studio connection','yt-dlp':'YouTube links and playlists',ffmpeg:'Audio conversion',deno:'JavaScript runtime',codex:'Astra investigations'}
   panel.innerHTML=[{name:'Mac helper',version:'v'+data.companion},...data.tools].map(r=>
    '<div><strong>'+esc(({ffmpeg:'FFmpeg',codex:'Codex',deno:'Deno'})[r.name]||r.name)+'</strong><span>'+esc(roles[r.name]||'')+'</span>'+
    '<b class="'+(r.version?'ok':'')+'">'+esc(r.version||r.problem)+'</b></div>').join('')
  }catch(err){
   if(!current()||!panel.isConnected||controller.signal.aborted)return
   if(studioBridge.browser){
    panel.innerHTML='<p role="status">Unable to check browser storage.</p>'
    return
   }
   stem.innerHTML=stemToolState(null,studioBridge.hosted)
   panel.innerHTML='<section>'+svg('HardDrive',22)+'<strong>Mac helper unavailable</strong>'+muted(err.message||'Open the helper on this Mac.')+
    (studioBridge.hosted?'<a class="btn compact" href="/Connect-Sample-Sniffer.zip" download="Connect-Sample-Sniffer.zip">Get Mac helper</a>':'')+'</section>'
  }finally{button.disabled=false;if(network===controller)network=null}
 }
 function local(){
  head.innerHTML=toolbar('On this device')
  const rows=[
   ['folder','Source folder',sourceFolder.connected?'Connected':'Choose a folder to search by sound','FolderOpen'],
   ...(loaded?[['refs','References',count(project.refs.length,'recording')+' in this project','Disc3']]:[]),
   ['collections','Fingerprint catalogs','Import, export or manage catalogs','LibraryBig']
  ]
  main.innerHTML='<div class="shelfUsage localUse">'+rows.map(([action,title,info,icon])=>'<button type="button" data-shelf-action="'+action+'"'+(!available()?' disabled':'')+'>'+
   svg(icon,21)+'<span>'+title+'<small>'+esc(info)+'</small></span>'+svg('ChevronRight',16)+'</button>').join('')+'</div>'+
   (sourceFolder.connected?'<div class="shelfSettings">'+soundSearchField()+'</div>':'')
  if(sourceFolder.connected){bindSoundSearch();$('soundFolder').disabled=!available()}
  status(loaded?target.name:'',loaded?btn('folderScan',sourceFolder.connected?'Scan song and folder':'Scan song','ScanLine',true,!available()):btn('load','Choose song','FolderOpen',true,!available()))
 }

 const online=()=>tab==='archive'||tab==='commons'
 const summary=()=>soundCatalog.select(titleLibrary.active())
 const archivePeaks=scope=>new Set(scope.rows.filter(r=>r.landmarks&&!r.contributor).map(r=>r.print))
 function playlists(){
  const index=titleLibrary.active(),full=summary(),scope=soundCatalog.select(index,target.youtube?.id)
  const groups=enabledSoundLists(titleLibrary.groups,titleLibrary.disabled)
  const choices=soundListCoverage(groups,index,scope,full,target.youtube?.id)
  function updateCaption(){
   const active=choices.find(v=>v.list===collection)
   if(!active)collection=''
   members=active?soundListVideos(groups.get(collection)):null
   const label=active||{bySound:scope.coverage.coveredVideos,videos:scope.coverage.videos,titleOnly:scope.coverage.titlesOnly,excluded:scope.coverage.excludedVideos}
   field.title=active?.title||'All playlists'
   field.value=collection
   head.querySelector('.shelfHint').textContent=fmt(label.bySound)+' of '+fmt(label.videos)+' with fingerprints · '+fmt(label.titleOnly)+' title only'+(label.excluded?' · '+fmt(label.excluded)+' excluded':'')
  }
  const picker='<select aria-label="YouTube channel or playlist" id="shelfCollection"><option value="">All playlists</option>'+
   choices.map(v=>'<option value="'+esc(v.list)+'">'+esc(v.title)+'</option>').join('')+'</select>'
  head.querySelector('h3').outerHTML=picker
  const field=$('shelfCollection')
  updateCaption()
  field.onchange=()=>{
   collection=field.value;offset=0
   updateCaption();list()
  }
 }
 function listHead(){
  const full=summary(),c=full.coverage
  const names={acoustid:'Fingerprints',musicbrainz:'Recording directory',youtube:'YouTube playlists',jukebox:'National Jukebox',commons:'Wikimedia Commons',archive:'Internet Archive'}
  const captions={
   acoustid:count(publicPrintCount(c),'fingerprint')+' · '+fmt(c.partial)+' partial',
   musicbrainz:count(creditData.records,'recording credit')+' · '+count(creditData.artists,'artist'),
   youtube:'',
   jukebox:publicJukebox.enabled?count(publicJukebox.count,'full Library of Congress recording')+
    (c.archiveLandmarks?' · '+fmt(c.archiveLandmarks)+' with sound peaks':''):'Disabled for sound search',
   archive:'Search by artist, title or description.',commons:'Search by artist, title or description.'
  }
  const filters=tab==='youtube'?[['all','All videos'],['sound','By sound'],['different','Different length'],['title','Title only']]:
   tab==='musicbrainz'?[['all','All credits'],['sound','With fingerprint'],['lookup','Available for lookup']]:
   tab==='acoustid'?[['all','All recordings'],['whole','Near length'],['part','Partial'],['second','Two fingerprints']]:[]
  if(tab==='youtube'&&c.transferPrints)filters.splice(2,0,['file','Full file'])
  if(tab==='youtube'&&c.transferLandmarks)filters.splice(3,0,['peaks','Sound peaks'])
  if(tab==='jukebox'&&c.archiveLandmarks&&c.archiveLandmarks<c.archivePrints)filters.push(['all','All recordings'],['peaks','Sound peaks'])
  if(filter==='peaks'&&!filters.some(([key])=>key===filter))filter='all'
  if(leads().count[tab]){
   if(!filters.length)filters.push(['all','All recordings'])
   filters.splice(1,0,['leads','This song'])
  }else if(filter==='leads')filter='all'
  const tools=tab==='youtube'?btn('collections','Manage','Settings2',false,!available()):
   tab==='jukebox'?'<label class="shelfSwitch"><input type="checkbox" id="deskJukebox" '+(publicJukebox.enabled?'checked ':'')+(!available()?'disabled':'')+'>Use in scans</label>':
   tab==='musicbrainz'?link('https://musicbrainz.org/','MusicBrainz'):
   tab==='acoustid'?btn('collections','Catalogs','Settings2',false,!available()):''
  const placeholder=tab==='youtube'?'Title, artist or YouTube link':tab==='jukebox'?'Title, artist, year or record number':'Artist or title'
  head.innerHTML=toolbar(names[tab],muted(captions[tab])+
   '<form class="shelfSearch" id="shelfSearch"><label>'+svg('Search',17)+'<input type="search" aria-label="'+placeholder+'" id="shelfQuery" placeholder="'+placeholder+
   '" maxlength="140" autocomplete="off" spellcheck="false"></label>'+
   (online()?'<button type="submit" class="btn compact primary" id="sendCatalog">Search</button>':filters.length?
    '<select id="shelfFilter" aria-label="Filter recordings">'+filters.map(([key,label])=>'<option value="'+key+'">'+label+'</option>').join('')+'</select>':'')+'</form>',tools)
  if(tab==='youtube')playlists()
  const field=$('shelfQuery'),selection=$('shelfFilter')
  field.value=query
  if(selection){
   selection.value=filter
   selection.onchange=()=>{filter=selection.value;offset=0;list()}
  }
  if($('deskJukebox'))$('deskJukebox').onchange=e=>{
   try{soundCatalog.setJukebox(e.target.checked);listHead();list()}
   catch(err){e.target.checked=publicJukebox.enabled;status(err.message)}
  }
  field.oninput=()=>{
   query=field.value
   if(!online()){
    offset=0
    clearTimeout(serial)
    serial=window.setTimeout(()=>{if(current())list()},tab==='musicbrainz'?100:30)
   }
  }
  $('shelfSearch').onsubmit=e=>{
   e.preventDefault()
   if(online())void onlineSearch()
   else{offset=0;list()}
  }
 }
 function list(){
  clearTimeout(serial)
  if(!current()||!$('shelfQuery')||online())return
  const scope=summary(),credits=indexedCredits(scope)
  if(filter==='leads'&&(tab==='musicbrainz'||tab==='acoustid')){
   // Research can supply a public fingerprint or a credit outside either
   // bundled index. Keep the measured item in this song only.
   const terms=collectionWords(query).split(' ').filter(Boolean)
   rows=(catalog()?.candidates||[]).filter(c=>{
    if(tab==='musicbrainz'?!c.mbid:typeof c.print!=='number')return false
    const words=collectionWords([c.artist,c.title,c.edition?.title,c.print,c.mbid].join(' '))
    return terms.every(t=>words.includes(t))
   })
  }else if(tab==='musicbrainz'){
   if(!directory)return
   rows=creditLibrary.filter(directory,query.trim())
   if(filter!=='all'&&filter!=='leads')rows=rows.filter(r=>filter==='sound'?credits.has(r.mbid):lookupCredit(r,credits))
  }
  if(tab==='acoustid'&&filter!=='leads'){
   rows=signatureList(scope,query.trim())
   if(filter!=='all'&&filter!=='leads')rows=rows.filter(r=>filter==='second'?r.alternate:filter==='part'?partialSignature(r):!partialSignature(r))
  }
  if(tab==='youtube'){
   const selected=target.youtube?.id?soundCatalog.select(titleLibrary.active(),target.youtube.id):scope
   const library=titleLibrary.active()
   const index=filter==='leads'&&!collection?songVideoIndex(library,catalog()?.candidates,project.sourceVideos):library
   rows=lookupTitles(index,query,'',true).filter(r=>{
    if(members&&!members.has(r.id))return false
    if(filter==='all'||filter==='leads')return true
    if(r.id===target.youtube?.id)return false
    if(filter==='file')return selected.transfers.has(r.id)
    if(filter==='peaks')return !!selected.transfers.get(r.id)?.landmarks
    return filter==='title'?!scope.videos.has(r.id)&&!scope.related.has(r.id):filter==='different'?
     selected.related.has(r.id):selected.videos.has(r.id)||selected.related.has(r.id)
   })
  }
  if(tab==='jukebox'){
   const terms=collectionWords(query).split(' ')
   const peaks=filter==='peaks'?archivePeaks(scope):null
   rows=jukeboxSignatures.transfers.filter(r=>{
    if(peaks&&!peaks.has('jukebox-'+r.id))return false
    const value=collectionWords([r.title,r.artist,r.number,r.matrix,r.label,r.date,r.id].join(' '))
    return terms.every(t=>value.includes(t))
   }).sort((a,b)=>a.title.localeCompare(b.title))
  }
  if(filter==='leads'){
   const {position}=leads()
   rows=rows.filter(row=>position(tab,row)!==undefined)
    .sort((a,b)=>position(tab,a)-position(tab,b))
  }
  if(offset>=rows.length)offset=0
  page()
 }
 function page(){
  const scope=summary(),credits=indexedCredits(scope)
  const saved=new Set((p.sourceVideos||[]).map(v=>v.id))
  const canLook=available()&&(studioBridge.hosted||studioBridge.available)&&!playlistPrints.active&&!pending
  const songs=catalog()?.candidates||[],lookup=catalogLeadIndex(songs)
  const active=target.youtube?.id?soundCatalog.select(titleLibrary.active(),target.youtube.id):scope
  const peaks=tab==='jukebox'?archivePeaks(scope):null
  shown=rows.slice(offset,offset+size)
  const comparisons=online()&&loaded&&sameLinkAudio(linkIndex,project)?linkIndex:null
  const measured=comparisons?getSourceLinks(project):[]
  const markup=shown.map((r,i)=>{
   const isYoutube=tab==='youtube',isPress=tab==='jukebox',direct=online()
   const file=isYoutube?scope.transfers?.get(r.id):undefined
   const entry=r.cues?null:tab==='acoustid'?r:tab==='musicbrainz'?credits.get(r.mbid):isYoutube?scope.videos.get(r.id)||scope.related.get(r.id):null
   const item=entry?.contributor?scope.rows.find(v=>typeof v.print==='number'&&!v.alternateOf&&(v.videos.includes(r.id)||v.related?.includes(r.id))):entry
   const transfer=isPress?'https://www.loc.gov/item/jukebox-'+r.id+'/':null
   const page=direct?r.page:transfer
   const lead=r.cues?r:songs[lookup.position(tab,r)]
   const attached=direct&&project.refs.find(a=>a.source?.page===page)
   const comparison=attached?referenceStatus(comparisons,attached.id,measured):null
   const matched=direct?comparison?.matches[0]?.asset:confirmed(page||lead?.transfer?.page)
   const mbid=lead?.mbid||item?.mbid||(tab==='musicbrainz'?r.mbid:'')
   const seconds=attached?secs(attached):r.seconds||r.secs
   const description=details(isPress?[r.artist,r.date.slice(0,4),r.label+' '+r.number]:isYoutube?[r.channel,collection&&r.playlists.some(v=>v.id===collection)?'':r.playlists[0]?.title]:
    direct?[]:[r.artist,r.edition?.year])
   const coverage=isPress?seconds:r.cues?r.fingerprintSeconds:file?file.seconds:entry?signatureDuration(entry):0
   const width=coverage?Math.min(100,coverage/(file?.seconds||entry?.seconds||seconds)*100):0
   const different=isYoutube&&scope.related.has(r.id)
   const omitted=isYoutube&&(r.id===target.youtube?.id||entry&&!active.videos.has(r.id)&&!active.related.has(r.id))
   const status=omitted?'Excluded':matched?'In Trace':lead?'Lead':direct?comparison?.label||r.license:isPress?'Full length':file?'Full file':different?'Other length':
    entry?partialSignature(entry)?stamp(coverage)+' indexed':'Near length':isYoutube?'Title only':!r.seconds?'No timing':'Credit'
   const links=[],actions=[],notes=[]
   if(mbid)links.push(link('https://musicbrainz.org/recording/'+mbid,'MusicBrainz'))
   if(page)links.push(link(page,isPress?'Library of Congress':'Source page'))
   if(r.cues&&typeof r.print==='number'){
    links.push(link(r.page,r.second?'Fingerprint A':'Fingerprint'))
    if(r.second)links.push(link(r.second.page,'Fingerprint B'))
    if(r.acoustid)links.push(link('https://acoustid.org/track/'+r.acoustid,'AcoustID'))
    notes.push(stamp(coverage)+' indexed of '+stamp(seconds))
   }else if(entry){
    if(file)notes.push(file.contributor.name,stamp(file.seconds)+' file',file.contributor.version==='upload'?'Declared upload':'Other recording',
     file.related?.includes(r.id)?'Check upload timing':'',file.landmarks&&!lead?.contributor?'Sound peaks available':'')
    if(item&&typeof item.print==='number'){
     links.push(link(signaturePage(item),item.alternate?'Fingerprint A':'Fingerprint'))
     if(item.alternate)links.push(link(signaturePage(item.alternate),'Fingerprint B'))
     if(item.acoustid)links.push(link('https://acoustid.org/track/'+item.acoustid,'AcoustID'))
     notes.push((file?'AcoustID · ':'')+stamp(signatureDuration(item))+' indexed of '+stamp(item.seconds))
     if(item.edition)notes.push(item.edition.title)
     if(isYoutube&&item.related?.includes(r.id))notes.push('This upload has a different length.')
    }
   }
   if(lead?.cues?.length){
    const first=lead.cues[0]
    const method=isPress&&first.archiveObservation||first
    notes.unshift('First cue at '+timecode(method.start,1),method.landmarkSupport?'Two methods':method.landmark?'Sound peaks':'')
   }
   if(isPress)notes.push('Matrix '+r.matrix+' · Take '+r.take,peaks.has('jukebox-'+r.id)&&!lead?'Sound peaks available':'')
   if(isYoutube){
    links.push(link(videoPage(r),'YouTube'))
    if(omitted)notes.push('Same recording as the song. Skipped in scans.')
    if(loaded&&!omitted)
     actions.push(btn('saveLead',saved.has(r.id)?'Saved':'Save lead','Plus',false,!available()||saved.has(r.id)))
    if(!omitted&&!r.researchOnly&&!scope.videos.has(r.id)&&eligiblePrintLookup(r,scope,target)&&canLook)
     actions.push(btn('print','Find fingerprint','AudioLines'))
    else if(!entry&&!lead&&soundCatalog.gap(r.id))notes.push(soundCatalog.gap(r.id))
   }else if(lead?.videos?.length||entry?.videos?.length){
    const video=lead?.videos?.[0]||titleLibrary.active().videos.get(entry.videos[0])?.row
    if(video)links.push(link(videoPage(video),'YouTube'))
   }
   if(direct){
    if(attached){
     notes.push(r.license)
     const first=comparison.matches[0]
     if(first){
      if(comparison.matches.length>1)notes.push(count(comparison.matches.length,'passage'))
      if(first.method==='spectral')notes.push('Approx.')
      notes.push('Song '+timecode(first.at,1),'Source '+timecode(first.reverse?first.sourceEnd:first.sourceStart,1))
      if(first.reverse)notes.push('Reverse')
     }
     if(comparisons?.problem)notes.push(comparisons.problem)
     actions.push(btn('detach','Unload','CircleMinus',false,!available()))
    }else if(loaded)actions.push(btn('reference','Add reference','FolderPlus',false,!available()))
    else notes.push('Load a song to compare this recording.')
   }
   if(tab==='musicbrainz'&&!entry&&!lead){
    const key=creditKeyForId(r.mbid)
    if(r.appearances)notes.push(count(r.appearances,'release appearance'))
    if(!r.seconds)notes.push('Duration unavailable')
    else if(soundCatalog.recentlyChecked(key))notes.push(soundCatalog.gap(key)||'Lookup saved')
    else if(!canLook)notes.push(studioBridge.hosted||studioBridge.available?'Finish the active search to look up a fingerprint.':'Use the Mac helper to look up a fingerprint.')
    else if(lookupCredit(r,credits))actions.push(btn('print','Find fingerprint','AudioLines'))
   }
   if(lead&&!omitted)actions.push(btn('evidence','Evidence','ListMusic'))
   if(matched&&!omitted)actions.push(btn('trace','Trace','Layers'))
   else if(isPress&&lead&&publicJukebox.pending(project,trackClues.get(target.pcm)?.catalog).length)
    actions.push(btn('transfer','Compare transfers','AudioLines',true,!available()))
   return '<details class="shelfRecord" data-shelf-row="'+i+'"'+(lead?' data-evidence-row="'+songs.indexOf(lead)+'"':'')+(matched?' data-link="'+esc(matched)+'"':'')+'><summary>'+
    '<span class="shelfSong"><strong>'+esc(r.title)+'</strong>'+(description?'<small>'+esc(description)+'</small>':'')+'</span>'+
    '<span class="shelfStatus'+(coverage||matched?' measured':'')+'">'+esc(status)+
     (width?'<span class="shelfGauge" aria-hidden="true"><i style="width:'+width+'%"></i></span>':'')+'</span>'+
    '<time>'+stamp(seconds)+'</time>'+svg('ChevronRight',15)+'</summary>'+
    '<div class="shelfProvenance">'+(notes.length?muted(details(notes)):'')+'<div class="shelfLinks">'+links.join('')+'</div>'+
    (actions.length?'<div class="shelfBtns">'+actions.join('')+'</div>':'')+'</div></details>'
  }).join('')
  if(markup)main.innerHTML=markup
  else message('No results',online()?'Try another artist or title.':'Try another name or change the filter.')
  main.scrollTop=0
  const n=rows.length,words=tab==='youtube'?'videos':tab==='musicbrainz'?'credits':'recordings'
  const text=n===1?(tab==='youtube'?'1 video':tab==='musicbrainz'?'1 credit':'1 recording'):n&&n<=size?fmt(n)+' '+words:n?(offset+1)+'–'+fmt(offset+shown.length)+' of '+fmt(n)+' '+words:''
  const changes=loaded&&catalogChanges(target)
  const review=changes?.changed?btn('update',changes.retryPeaks?'Retry sound peaks':'Update song','RefreshCcw',false,!available()):''
  status(text,'<div class="shelfBtns">'+review+(n>size?
   '<button type="button" data-shelf-action="back" class="shelfPage" aria-label="Previous page" '+(!offset?'disabled':'')+'>'+svg('ChevronLeft',17)+'</button>'+
   '<button type="button" data-shelf-action="next" class="shelfPage" aria-label="Next page" '+(offset+size>=n?'disabled':'')+'>'+svg('ChevronRight',17)+'</button>':'')+'</div>')
 }

 async function onlineSearch(){
  if(!online()||!current())return
  if(query.trim().length<2){$('shelfQuery').focus();return}
  network?.abort()
  const controller=network=new AbortController(),id=version
  const live=()=>current()&&id===version&&network===controller&&!controller.signal.aborted
  const request=query.trim()
  main.replaceChildren();rows=[];shown=[]
  status('Searching…',btn('cancel','Stop','Square'))
  message('Searching '+(tab==='commons'?'Wikimedia Commons':'Internet Archive'),'','Radio')
  try{
   const results=await discoverAudio(request,8,live,tab,controller.signal)
   if(!live())return
   offset=0;rows=results;page()
   if(query.trim()!==request)status('Results for '+request)
  }catch(e){
   if(live()){message('Search unavailable',e.message,'Info');status('')}
  }finally{if(network===controller)network=null}
 }
 async function find(r,element){
  if(!r||!available()||network||playlistPrints.active||pending)return
  const byCredit=tab==='musicbrainz'
  if(byCredit?!lookupCredit(r,indexedCredits(summary())):tab!=='youtube'||!eligiblePrintLookup(r,summary(),target))return
  const key=byCredit?creditKeyForId(r.mbid):r.id
  const payload=byCredit?{recordingId:r.mbid}:r
  const controller=network=new AbortController(),id=version
  const live=()=>available()&&id===version&&network===controller&&!controller.signal.aborted
  pending=true;element.disabled=true
  status('Looking for a fingerprint…',btn('cancel','Stop','Square'))
  try{
   const data=await studioBridge.collectionFingerprint(payload,controller.signal)
   if(!live())return
   if(data.status==='deferred'||data.status==='paused')throw Error('Lookup paused. Try again when the current check finishes.')
   noteSourceUse(target,byCredit?'acoustid':'youtube',{lookups:1,found:data.status==='found'?1:0})
   const added=await soundCatalog.remember(key,data)
   if(!live())return
   pending=false
   listHead();list()
   const extra=!soundCatalog.saved?' Kept in this tab only.':''
   const hint=added?(loaded?'Fingerprint added. Check the song to compare it.':'Fingerprint added.'):(soundCatalog.gap(key)||'No fingerprint found.')
   status(hint+extra,'<div class="shelfBtns">'+(loaded&&added?
    btn(trackClues.get(target.pcm)?.catalog?'update':'scan','Check song','ScanLine',true):'')+btn('results','Back to list')+'</div>')
  }catch(e){if(live())status(e.message||'Lookup unavailable.',btn('results','Back to list'))}
  finally{
   if(network===controller){network=null;pending=false}
   element.disabled=false
  }
 }
 // Keep the original result open and preserve focus while the comparison
 // worker reports back. A new query or a different tab owns its own list.
 function showComparisons(focusRow=null){
  if(!online()||!shown.length||network)return
  const opened=[...main.querySelectorAll('details[open]')].map(d=>d.dataset.shelfRow)
  const focus=focusRow??document.activeElement?.closest('#shelfList details')?.dataset.shelfRow
  const scroll=main.scrollTop
  page()
  const items=main.querySelectorAll('details')
  for(const i of opened)if(items[i])items[i].open=true
  if(focus!=null)items[focus]?.querySelector('summary')?.focus({preventScroll:true})
  main.scrollTop=scroll
 }
 async function addReference(r,button){
  if(!r||network||!available()||!loaded)return
  const v=version,live=()=>available()&&v===version&&button.isConnected
  button.disabled=true
  status('Loading reference…')
  try{
   await acquireAudio(r.key,live,true)
   if(!current()||v!==version)return
   showComparisons(shown.indexOf(r))
  }catch(e){
   if(live())status(e.message||'Could not load this recording.')
  }finally{button.disabled=false}
 }
 function stop(){
  clearTimeout(serial)
  version++
  network?.abort()
  network=null;pending=false
 }
 async function activate(next,currentLeads=false,fullFiles=false){
  if(!current())return
  if(next==='coverage'){close();return openTransferDesk(fullFiles?'full':'all')}
  stop()
  const id=version
  if(next!==tab&&(['commons','archive'].includes(next)||online())&&!(online()&&['commons','archive'].includes(next)))query=''
  if(currentLeads){query='';collection=''}
  tab=next;select.value=tab
  rows=[];shown=[];offset=0;filter=currentLeads?'leads':'all'
  for(const item of root.querySelectorAll('nav [data-shelf]')){
   if(item.dataset.shelf===tab)item.setAttribute('aria-current','page')
   else item.removeAttribute('aria-current')
  }
  main.replaceChildren();main.scrollTop=0
  head.replaceChildren();foot.replaceChildren()
  if(tab==='song')return song()
  if(tab==='tools')return tools()
  if(tab==='local')return local()
  listHead()
  if(online()){
   message('Find a recording','Your search goes to '+(tab==='commons'?'Wikimedia Commons':'Internet Archive')+'.')
   status(loaded?'Choose a result to compare with the song.':'')
   return
  }
  if(tab==='musicbrainz'&&!directory){
   message('Opening directory','','LibraryBig')
   try{directory=await creditLibrary.load()}
   catch(e){
    if(current()&&id===version)message('Directory unavailable',e.message,'Info')
    return
   }
  }
  if(!current()||version!==id)return
  list()
 }
 function cancel(){
  stop()
  if(online())message('Search stopped.')
  else list()
  status('Stopped.',btn('results','Back to list'))
 }
 function close(){
  stop()
  dialog.removeEventListener('close',close)
  window.removeEventListener('studio-links',refresh)
 }
 function refresh(){
  if(!current())return close()
  if(tab==='song'){
   const id=document.activeElement?.closest('#shelfList [data-provider]')?.dataset.provider
   song()
   if(id)main.querySelector('[data-provider="'+id+'"]')?.focus({preventScroll:true})
  }
  else if(online()&&shown.some(r=>project.refs.some(a=>a.source?.page===r.page)))showComparisons()
 }
 dialog.addEventListener('close',close)
 window.addEventListener('studio-links',refresh)
 select.onchange=()=>activate(select.value)
 root.onkeydown=e=>{
  if(e.key==='/'&&!e.altKey&&!e.metaKey&&!e.ctrlKey&&$('shelfQuery')&&e.target!==$('shelfQuery')){
   e.preventDefault();$('shelfQuery').focus();$('shelfQuery').select()
  }
 }
 root.onclick=e=>{
  const item=e.target.closest('button')
  if(!item||item.disabled||!current())return
  if(item.dataset.shelf)return activate(item.dataset.shelf,item.hasAttribute('data-current-leads'),item.hasAttribute('data-full-files'))
  const key=item.dataset.shelfAction
  const detail=item.closest('[data-shelf-row]'),r=detail&&shown[Number(detail.dataset.shelfRow)]
  if(!key)return
  if(key==='versions')return void versions()
  if(key==='cancel')return cancel()
  if(key==='print')return void find(r,item)
  if(key==='reference')return void addReference(r,item)
  if(key==='detach'){
   const ref=project.refs.find(a=>a.source?.page===r?.page)
   if(!available()||!r?.page||!ref)return
   close()
   return unloadDialog(ref.id)
  }
  if(key==='next'||key==='back'||key==='results'){
   if(key!=='results')offset+=key==='next'?size:-size
   page()
   const first=main.querySelector('summary')
   if(first)first.focus({preventScroll:true})
   return
  }
  if(key==='saveLead'){
   if(!r||!available())return
   if(saveSourceVideos(project,[r]).length){
    item.textContent='Saved';item.disabled=true
    syncWorkspaceControls()
   }
   return
  }
  if(key!=='evidence'&&key!=='trace'&&!available())return
  close()
  switch(key){
   case 'collections':return openTitleLibrary()
   case 'folder':return sourceFolder.open()
   case 'refs':return libraryDialog()
   case 'load':return filesDialog()
   case 'evidence':
    showInvestigationFindings()
    dialog.querySelector('[data-research="sound"]')?.click()
    if(detail?.hasAttribute('data-evidence-row'))focusSoundCue(+detail.dataset.evidenceRow,0)
    return
   case 'trace':dialog.close();return openStudioTrace(detail?.dataset.link)
   case 'transfer':return checkPublicTransfers(target)
   case 'update':return scanLocalSound(false,true)
   case 'scan':return scanLocalSound(false)
   case 'folderScan':return scanLocalSound(true)
  }
 }
 await activate(tab)
}
