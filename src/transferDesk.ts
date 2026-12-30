// Count playlist videos, never fingerprints. An alternate can improve the
// measured span but the two clocks are independent and cannot be added.
type TransferDeskRow={
 video:string,title:string,artist:string,channel:string,seconds:number,
 lists:string[],groups:string[],status:'full'|'near'|'partial'|'title'|'excluded',
 otherLength:boolean,hasLandmarks:boolean,version?:'upload'|'recording'|'metadata',catalog?:string,
 recording?:string,recordingSeconds?:number,measured?:number,page?:string
}
function transferLengthConflict(entry,seconds:number){
 return !seconds||(entry.contributor.version==='upload'?Math.abs(seconds-entry.seconds)>2:
  !signatureDurationFits(entry.seconds,seconds))
}
function transferSummary(rows:TransferDeskRow[]){
 const counts={videos:rows.length,full:0,nearLength:0,partial:0,titlesOnly:0,otherLength:0,uploads:0,withLandmarks:0,excluded:0}
 for(const row of rows){
  if(row.status==='full')counts.full++
  else if(row.status==='near')counts.nearLength++
  else if(row.status==='partial')counts.partial++
  else if(row.status==='excluded')counts.excluded++
  else counts.titlesOnly++
  if(row.otherLength)counts.otherLength++
  if(row.hasLandmarks)counts.withLandmarks++
  if(row.version==='upload')counts.uploads++
 }
 return counts
}
function transferCoverage(index,selection){
 const rows:TransferDeskRow[]=[]
 for(const [video,{row,origins}] of index.videos){
  const seconds=row.seconds||0
  const item:TransferDeskRow={video,title:row.title,channel:row.channel||'',artist:'',seconds,
   lists:[...origins.keys()],groups:[...new Set<string>(Array.from(origins.values(),(o:any)=>o.group).filter(Boolean))],
   status:'title',otherLength:false,hasLandmarks:false}
  rows.push(item)
  if(selection.excluded?.has(video)){item.status='excluded';continue}
  const direct=selection.videos.get(video)
  const entry=selection.transfers?.get(video)||direct||selection.related.get(video)
  if(!entry)continue
  const second=entry.alternate
  let best=entry
  if(second){
   const moreComplete=partialSignature(entry)!==partialSignature(second)?
    !partialSignature(second):signatureDuration(second)>signatureDuration(entry)
   if(moreComplete)best=second
  }
  item.artist=entry.artist
  item.recording=entry.title
  item.recordingSeconds=best.seconds
  item.measured=+signatureDuration(best).toFixed(2)
  if(entry.contributor){
   item.status='full'
   item.hasLandmarks=!!entry.landmarks
   item.catalog=entry.contributor.name
   item.version=entry.contributor.version
   item.otherLength=transferLengthConflict(entry,seconds)
  }else{
   item.version='metadata'
   item.page=signaturePage(best)
   item.status=partialSignature(best)?'partial':'near'
   item.otherLength=!direct||!signatureDurationFits(seconds,best.seconds)
  }
 }
 return {rows,summary:transferSummary(rows)}
}

function transferFilter(rows:TransferDeskRow[],{filter='all',query='',channel='',list=''}={}){
 const clean=query.trim()
 const exact=clean.match(/^(?:https?:\/\/)?(?:(?:(?:www|m|music)\.)?youtube\.com\/(?:watch\?(?:[\w-]+=[^&]*&)*v=|shorts\/)|youtu\.be\/)([\w-]{11})(?:[?&#]|$)/i)?.[1]||
  (/^[\w-]{11}$/.test(clean)&&rows.some(r=>r.video===clean)?clean:'')
 const words=exact?[]:collectionWords(clean).split(/\s+/).filter(Boolean)
 const owner=channel.trim().replace(/^@/,'').toLowerCase()
 const key=list.startsWith('@')?list.toLowerCase():list
 function matches(row:TransferDeskRow){
  switch(filter){
   case 'all':return true
   case 'missing':return row.status!=='full'&&row.status!=='excluded'
   case 'other':return row.otherLength
   case 'peaks':return row.hasLandmarks
   case 'upload':case 'recording':return row.version===filter
   default:return row.status===filter
  }
 }
 return rows.filter(row=>{
  if(owner&&row.channel.replace(/^@/,'').toLowerCase()!==owner)return false
  if(key&&!row.lists.includes(key)&&!row.groups.includes(key))return false
  if(!matches(row))return false
  if(exact)return exact===row.video
  if(!words.length)return true
  const text=collectionWords([row.title,row.channel,row.artist,row.recording,row.catalog].join(' '))
  return words.every(word=>text.includes(word))
 })
}

// Only public identifiers and credits belong in this handoff. A previous
// catalog's claims, fingerprint data, local filenames and song stay here.
function transferRequest(rows:TransferDeskRow[],name='Sample Sniffer'){
 const label=(s:string,limit:number)=>String(s||'').replace(/[a-z][\w+.-]*:\/\/\S*/gi,'')
  .replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g,' ').trim().slice(0,limit).trim()
 const entries=[],seen=new Set<string>()
 for(const row of rows){
  if(row.status==='excluded'||seen.has(row.video))continue
  if(typeof row.video!=='string'||!/^[\w-]{11}$/.test(row.video)||!Number.isFinite(row.seconds)||row.seconds<0)
   throw Error('Refresh the playlist before saving this request.')
  const title=label(row.title,320)||row.video,artist=label(row.artist,240)||'Unknown artist',channel=label(row.channel,240)
  seen.add(row.video)
  entries.push({video:row.video,title,artist,seconds:row.seconds,...(channel?{channel}:{})})
 }
 if(!entries.length)throw Error('No videos in this view to request.')
 if(entries.length>6000)throw Error('Filter to 6,000 videos or fewer per request.')
 return {format:'studio-request-1',name:label(name,100)||'Sample Sniffer',date:new Date().toISOString().slice(0,10),entries}
}
function downloadTransferRequest(rows:TransferDeskRow[]){
 const data=transferRequest(rows)
 const [first]=data.entries
 const source=first.channel&&data.entries.every(r=>r.channel===first.channel)?first.channel:'Sample Sniffer'
 data.name=data.entries.length===1?first.title.slice(0,84):source.slice(0,60)+' · '+data.entries.length.toLocaleString()+' videos'
 const filename='Sample Sniffer request.json'
 const blob=new Blob([JSON.stringify(data)],{type:'application/json'})
 if(blob.size>12*1024*1024)throw Error('Filter the request to keep it under 12 MiB.')
 download(blob,filename)
 return filename
}

// A complete measurement refers to the supplied file. Even a declared
// upload needs a sound comparison before it can support a sample claim.
async function openTransferDesk(start='all'){
 const previous=dialog.firstElementChild
 await Promise.all([titleLibrary.ready,soundCatalog.ready])
 if(previous!==dialog.firstElementChild)return
 const index=titleLibrary.active()
 const options=entries=>entries.map(([id,title])=>'<option value="'+esc(id)+'">'+esc(title)+'</option>').join('')
 const channels=[...new Set<string>(Array.from(index.videos.values(),(v:any)=>v.row.channel).filter(Boolean))].sort((a,b)=>a.localeCompare(b))
 const groups=[...titleLibrary.groups.values()].filter(g=>!titleLibrary.disabled.has(g.key)&&!index.lists.has(g.key))
 const filters=[['all','All videos'],['full','Full file'],['near','Near length'],['partial','Partial'],['title','Title only'],
  ['missing','Missing full files'],['other','Different length'],['upload','Declared upload'],['recording','Other recording'],['peaks','Sound peaks']]
 const labels=new Map(filters.map(([id,title])=>[id,title]))
 openDialog('Recording coverage',`<section id="transferDesk">
  <div class="transferMain">
   <div id="transferSummary" role="group" aria-label="Filter by fingerprint coverage"></div>
   <div class="transferFilters">
    <label>${svg('Search',16)}<input id="transferQuery" aria-label="Search recordings, artists and video links" type="search" maxlength="180" placeholder="Search" autocomplete="off" spellcheck="false"></label>
    <select id="transferList" aria-label="Filter by playlist"><option value="">All playlists</option>${options(groups.map(g=>[g.key,g.title]))}${options([...index.lists])}</select>
    <select id="transferChannel" aria-label="Filter by channel"><option value="">All channels</option>${options(channels.map(c=>[c,c]))}</select>
    <select id="transferFilter" aria-label="Filter by coverage">${options(filters)}</select>
   </div>
   <div id="transferRows" tabindex="0" role="region" aria-label="Recordings"></div>
   <div class="transferPager">
    <span id="transferCount" role="status"></span>
    <button id="transferPrev" class="btn compact" aria-label="Previous page">${svg('ChevronLeft',15)}</button>
    <button id="transferNext" class="btn compact" aria-label="Next page">${svg('ChevronRight',15)}</button>
   </div>
  </div>
  <aside>
   <section>
    <h3>Request fingerprints</h3>
    <p>Share the request and a tool with a contributor. They can return a catalog while keeping the audio on their device.</p>
    <button id="transferExport" class="btn primary" title="Download a JSON request for all filtered videos">${svg('Download',15)} Save request</button>
    <button id="transferTool" class="btn" title="Save the offline HTML tool. For long recordings use 16-bit PCM WAV.">${svg('Download',15)} Save Archive tool</button>
    <button id="transferCommand" title="Download the command-line builder for large batches and other audio formats">${svg('Download',14)} Command-line tool</button>
    <small id="transferScope"></small>
   </section>
   <section>
    <h3>Catalogs</h3>
    <div class="transferLoad">
     <button id="transferAdd" class="btn">${svg('Upload',15)} Add catalog</button>
     <button id="transferFolder" class="btn" title="Check the catalogs folder with the Mac helper">${svg('RefreshCcw',14)} Sync Mac</button>
     <input id="transferFile" type="file" accept=".json,application/json" multiple hidden>
    </div>
    <div id="transferStatus" role="status"></div>
    <div id="transferPacks"></div>
    <small id="transferStorage"></small>
    <div id="transferUpdate"></div>
   </section>
   <details><summary>How coverage works</summary>
    <p>Full file covers a contributor’s entire recording. A declared upload is their claim about the version. Sound peaks indicate a second fingerprint for short passages.</p>
    <p>Studio links AcoustID recordings by metadata. Near length means the fingerprint reaches within four seconds of that recording’s end. Partial fingerprints cover shorter spans.</p>
    <p>Title only has no sound to compare. Different lengths may indicate another edition.</p>
    <p>With the Mac helper, Astra checks <code>~/.config/sample-sniffer/catalogs/</code> before each analysis.</p>
   </details>
  </aside>
 </section>`)
 const root=$('transferDesk'),query=$('transferQuery'),list=$('transferList'),channel=$('transferChannel'),filter=$('transferFilter')
 const summary=$('transferSummary'),rows=$('transferRows'),count=$('transferCount'),scope=$('transferScope')
 const prev=$('transferPrev'),next=$('transferNext'),save=$('transferExport')
 const add=$('transferAdd'),file=$('transferFile'),sync=$('transferFolder'),status=$('transferStatus'),packs=$('transferPacks')
 const header=dialog.querySelector('.dialogTitle h2')
 header.insertAdjacentHTML('afterbegin','<button id="transferBack" title="Sources &amp; tools" aria-label="Back to Sources and tools">'+svg('ChevronLeft')+'</button>')
 const controller=new AbortController()
 const stop=()=>controller.abort()
 const current=()=>dialog.open&&root.isConnected&&!controller.signal.aborted
 const blocked=()=>!!(linkBlocked()||studioBridge.active)
 const fmt=(n:number)=>n.toLocaleString()
 const say=line=>{status.textContent=line}
 const size=20
 let offset=0,entries:TransferDeskRow[]=[],results:TransferDeskRow[]=[],working=false
 filter.value=labels.has(start)?start:'all'
 $('transferBack').onclick=()=>{stop();void openSources(start==='full'?'song':'youtube')}
 dialog.addEventListener('close',stop,{once:true,signal:controller.signal})
 summary.innerHTML=filters.slice(0,5).map(([id,label])=>`<button type="button" data-coverage="${id}" aria-pressed="false"><strong></strong>${label}</button>`).join('')
 for(const b of summary.querySelectorAll('button'))b.onclick=()=>{filter.value=b.dataset.coverage;search()}
 function show(){
  const shown=results.slice(offset,offset+size),total=results.length
  prev.disabled=!offset;next.disabled=offset+size>=total
  count.textContent=total===1?'1 video':total?fmt(offset+1)+'–'+fmt(offset+shown.length)+' of '+fmt(total)+' videos':'No matching videos'
  save.disabled=!total||total>6000
  scope.textContent=total>6000?'Filter to 6,000 videos or fewer.':total?fmt(total)+(total===1?' video':' videos')+' in this request':''
  rows.innerHTML=shown.map(row=>{
   const link=videoPage({id:row.video})
   const recorded=row.status!=='title'
   const byline=[row.channel,row.seconds&&timecode(row.seconds,0)].filter(Boolean).join(' · ')
   const lead=row.version==='upload'?'Declared upload':'Other recording'
   const detail=row.page?`<a href="${esc(row.page)}" target="_blank" rel="noopener noreferrer">AcoustID ↗</a>`:
    recorded?esc([lead,row.hasLandmarks&&'Sound peaks',row.catalog].filter(Boolean).join(' · ')):esc(soundCatalog.gap(row.video))
   const note=[row.artist,row.recording].filter(Boolean).join(' — ')
   const span=row.status==='full'?timecode(row.recordingSeconds,0):
    recorded?timecode(row.measured,0)+' / '+timecode(row.recordingSeconds,0):''
   return `<article data-status="${row.status}">
    <div><a href="${esc(link)}" rel="noopener noreferrer" target="_blank">${esc(row.title)} ↗</a>
     <small>${esc(byline)}${row.otherLength?'<em>'+(row.seconds?'Different length':'Length unknown')+'</em>':''}</small></div>
    <div title="${esc(note)}"><strong>${labels.get(row.status)}</strong> <span>${span}</span>
     ${detail?'<small>'+detail+'</small>':''}</div>
   </article>`
  }).join('')||'<p>'+(entries.length?'Try another filter or search.':'Enable a YouTube collection in Sources &amp; tools.')+'</p>'
  rows.scrollTop=0
 }
 function search(reset=true){
  const view=transferFilter(entries,{query:query.value,list:list.value,channel:channel.value})
  const totals=transferSummary(view)
  const values={all:totals.videos,full:totals.full,near:totals.nearLength,partial:totals.partial,title:totals.titlesOnly}
  const extras={missing:totals.videos-totals.full-totals.excluded,other:totals.otherLength,
   upload:totals.uploads,recording:totals.full-totals.uploads,peaks:totals.withLandmarks}
  for(const option of filter.options)if(Object.hasOwn(extras,option.value))
   option.textContent=labels.get(option.value)+' ('+fmt(extras[option.value])+')'
  for(const b of summary.querySelectorAll('button')){
   b.querySelector('strong').textContent=fmt(values[b.dataset.coverage])
   b.setAttribute('aria-pressed',String(b.dataset.coverage===filter.value))
  }
  results=transferFilter(view,{filter:filter.value})
  offset=reset?0:Math.min(offset,Math.floor(Math.max(0,results.length-1)/size)*size)
  show()
 }
 prev.onclick=()=>{offset=Math.max(0,offset-size);show()}
 next.onclick=()=>{if(offset+size<results.length){offset+=size;show()}}
 query.oninput=list.onchange=channel.onchange=filter.onchange=()=>search()
 save.onclick=()=>{try{downloadTransferRequest(results)}catch(e){say(e.message)}}
 function downloadTool(button,action){
  button.onclick=async()=>{
   button.disabled=true
   try{await action()}catch(e){say(e.message)}finally{button.disabled=false}
  }
 }
 downloadTool($('transferTool'),()=>downloadTransferStudio())
 downloadTool($('transferCommand'),()=>downloadTransferCommand())
 function controls(){
  const locked=working||blocked()
  add.disabled=sync.disabled=locked
  for(const b of root.querySelectorAll('[data-remove-catalog],#updateSoundScan'))b.disabled=locked
 }
 async function change(run:()=>Promise<string>){
  if(working||blocked()||!current())return
  working=true;controls()
  try{say(await run())}catch(e){say(e.message)}
  finally{working=false;if(current())refresh()}
 }
 function refresh(){
  const top=rows.scrollTop
  entries=transferCoverage(index,soundCatalog.select(index)).rows
  search(false);rows.scrollTop=top
  const catalogs=[...soundCatalog.extra.values()]
  packs.innerHTML=catalogs.map((pack,i)=>{
   const active=pack.records.filter(r=>r.videos.some(id=>index.videos.has(id))).length
   const note=pack.format==='studio-transfers-1'?fmt(active)+' of '+fmt(pack.records.length)+
    (pack.records.length===1?' file':' files')+' in scope':fingerprintCount(pack.records.length)
   return `<div><div>${esc(pack.name)}<small>${note}</small></div>
    <button type="button" aria-label="Remove ${esc(pack.name)}" data-remove-catalog="${i}" title="Remove catalog">${svg('Trash2',15)}</button></div>`
  }).join('')
  for(const b of packs.querySelectorAll('[data-remove-catalog]'))b.onclick=()=>{
   const pack=catalogs[+b.dataset.removeCatalog]
   if(!blocked()&&confirmCatalogRemoval(pack))void change(async()=>{
    await soundCatalog.remove(pack.name)
    return 'Catalog removed.'
   })
  }
  $('transferStorage').textContent=blocked()?'Finish the active session to change catalogs.':
   !soundCatalog.saved?'Storage unavailable. Changes apply in this tab only.':
   catalogs.length?fmt(catalogs.length)+(catalogs.length===1?' catalog saved':' catalogs saved')+' in this browser.':'Added catalogs stay in this browser.'
  $('transferUpdate').innerHTML=catalogUpdatePanel(p.target)
  bindCatalogUpdate(p.target,stop)
  controls()
 }
 add.onclick=()=>file.click()
 file.onchange=()=>{
  const files:File[]=Array.from(file.files)
  file.value=''
  if(files.length)void change(async()=>{
   let added=0
   const errors=[]
   for(const [i,item] of files.entries()){
    if(!current()||blocked())break
    say('Reading catalog '+(i+1)+' of '+files.length+'…')
    try{added+=await soundCatalog.add(item)}catch(e){errors.push(item.name+' · '+e.message)}
   }
   return [added?fingerprintCount(added)+' added.':'',...errors].filter(Boolean).join(' ')
  })
 }
 sync.onclick=()=>void change(async()=>{
  say('Checking the Mac catalogs folder…')
  return (await syncTransferShelf(controller.signal)).message
 })
 playlistPrints.changes.addEventListener('status',(e:any)=>{
  if(!current())return stop()
  if(e.detail)refresh()
 },{signal:controller.signal})
 refresh()
 if(!matchMedia('(pointer:coarse)').matches)query.focus({preventScroll:true})
}
