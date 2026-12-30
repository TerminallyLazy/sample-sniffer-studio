// Keep large media in IndexedDB. The crate's localStorage entry has only the
// durable key. Files are read as browser-backed blobs and decoded on demand.
type CrateFile={id:string,crate:string,file:File,title:string,art:number,video:boolean,session?:boolean}
function crateMediaType(file:File){
 if(!file?.size)return ''
 if(file.type.startsWith('video/')||/\.(mov|mp4|m4v|webm|mkv|avi|ogv)$/i.test(file.name))return 'video'
 if(file.type.startsWith('audio/')||/\.(wav|mp3|m4a|aif|aiff|flac|ogg|oga|opus|aac|weba|caf)$/i.test(file.name))return 'audio'
 return ''
}
function newMediaRows(crate:string,previous:CrateFile[],files:File[]){
 const key=f=>JSON.stringify([f.name,f.size,f.lastModified])
 const seen=new Set(previous.map(r=>key(r.file)))
 const result:CrateFile[]=[]
 for(const file of files){
  const kind=crateMediaType(file)
  if(!kind||seen.has(key(file)))continue
  seen.add(key(file))
  result.push({id:crypto.randomUUID(),crate,file,title:file.name.replace(/\.[^.]+$/,'')||file.name,art:-1,video:kind==='video'})
 }
 return result
}
const crateMedia=(()=>{
 const lists=new WeakMap()
 const getList=(crate)=>{
  if(!lists.has(crate))lists.set(crate,{current:[],pending:null,failed:false})
  return lists.get(crate)
 }
 let database:Promise<IDBDatabase>|null=null
 function db(){
  if(!database)database=new Promise<IDBDatabase>((resolve,reject)=>{
   const req=indexedDB.open('sample-sniffer-media',1)
   req.onupgradeneeded=()=>req.result.createObjectStore('tracks',{keyPath:'id'}).createIndex('crate','crate')
   req.onerror=()=>reject(req.error)
   req.onsuccess=()=>{req.result.onversionchange=()=>{req.result.close();database=null};resolve(req.result)}
  })
  return database
 }
 async function storage(mode:IDBTransactionMode,run){
  const connection=await db()
  return new Promise<any>((resolve,reject)=>{
   const tx=connection.transaction('tracks',mode)
   tx.onabort=()=>reject(tx.error)
   try{
    const req=run(tx.objectStore('tracks'))
    tx.oncomplete=()=>resolve(req?.result)
   }catch(e){tx.abort();reject(e)}
  })
 }
 function items(crate){
  const list=getList(crate)
  if(!list.pending&&crate.mediaKey){
   list.pending=storage('readonly',store=>store.index('crate').getAll(crate.mediaKey)).then(rows=>{
    list.current=rows.filter(row=>row.file instanceof File).sort((a,b)=>a.order-b.order)
    list.loaded=true
    if(crate===crateView())drawCrate()
   }).catch(()=>{
    list.failed=true
    notify('Local crate storage unavailable. Reload with site storage enabled.',5300)
   })
  }
  return list.current
 }
 async function ready(crate){
  items(crate)
  const list=getList(crate)
  await list.pending
  return list.current as CrateFile[]
 }
 let writing=false
 async function add(files:File[]){
  if(writing)return notify('Finish adding the current files first.')
  if(!files.length)return
  const crate=crateView()
  writing=true
  try{
   const current=await ready(crate)
   const rows=newMediaRows(crate.mediaKey||crypto.randomUUID(),current,files)
   if(!rows.length)return notify('Choose new audio or video files. Duplicates are skipped.')
   const list=getList(crate)
   // Mark a new crate as initialized before the next render triggers a lazy read.
   if(!crate.mediaKey){
    list.pending=Promise.resolve();list.loaded=true
    crate.mediaKey=rows[0].crate;saveCrates()
   }
   try{
    if(crateSessionOnly||list.failed)throw Error('Storage unavailable')
    const now=Date.now()
    await storage('readwrite',store=>rows.forEach((r,i)=>store.add({...r,order:now+i/rows.length})))
   }catch{
    for(const row of rows)row.session=true
   }
   current.push(...rows)
   if(crate===crateView())drawCrate(rows[0].id)
   const n=rows.length
   notify((n===1?'1 recording':n+' recordings')+' added to '+crate.name+(rows[0].session?' for this session only. Browser storage unavailable.':'. Saved in this browser.')+(n<files.length?' Skipped duplicates or unsupported files.':''),4700)
   return rows
  }finally{writing=false}
 }
 async function remove(crate,item){
  const current=await ready(crate)
  const index=current.findIndex(r=>r.id===item.id)
  if(index<0)return
  if(!item.session)await storage('readwrite',store=>store.delete(item.id))
  current.splice(index,1)
  if(crate===crateView())drawCrate(current[Math.min(index,current.length-1)]?.id)
 }
 function inUse(crate){
  const list=getList(crate)
  return writing||!list.loaded||list.failed||!!list.current.length
 }
 return {items,ready,add,remove,inUse,storage,unavailable:crate=>getList(crate).failed}
})()
async function listCrateFiles():Promise<File[]>{
 return (await crateMedia.ready(crateView())).map(row=>row.file)
}
const localAudition=(()=>{
 let media:HTMLMediaElement|null=null,url='',key='',source:MediaElementAudioSourceNode|null=null
 function release(){
  if(!media)return
  const previous=media
  media=null;key='';source?.disconnect();source=null
  previous.onplaying=previous.onended=previous.onpause=previous.onerror=previous.onloadedmetadata=null
  previous.pause();previous.removeAttribute('src');previous.load();previous.remove()
  URL.revokeObjectURL(url);url=''
 }
 function sync(){
  if(!media)return
  if(!media.paused&&(playing||audition||story||busy||cratePanel.open||dialog.open))media.pause()
  if(!source&&media.volume!==(muted?0:volume))media.volume=muted?0:volume
 }
 function prepare(item:CrateFile){
  if(key===item.id&&media)return media
  release()
  const m=document.createElement(item.video?'video':'audio')
  if(m instanceof HTMLVideoElement)m.playsInline=true
  media=m;key=item.id
  m.preload='metadata'
  m.setAttribute('aria-hidden','true')
  m.onplaying=m.onended=m.onpause=m.onloadedmetadata=()=>updateGalleryPlayback()
  m.onerror=()=>{if(item.video)m.hidden=true;updateGalleryPlayback()}
  url=URL.createObjectURL(item.file);m.src=url
  return m
 }
 async function cue(item:CrateFile,fraction?:number){
  if(story)exitStory(false)
  if(typeof stopSniff==='function')stopSniff()
  if(playing||audition||patternPlaying()){silence();modes();updateCursors()}
  const m=prepare(item)
  if(!m.paused&&fraction===undefined){m.pause();return}
  if(!source){
   try{source=audio().createMediaElementSource(m);source.connect(bus);m.volume=1}
   catch{m.volume=muted?0:volume}
  }
  if(fraction!==undefined&&Number.isFinite(m.duration))m.currentTime=clamp(fraction,0,1)*Math.max(0,m.duration-.001)
  try{await m.play()}catch(e){if(media===m&&e.name!=='AbortError')notify('This browser cannot play the file. Try WAV, MP3 or MP4.',5000)}
 }
 return {cue,prepare,release,sync,get id(){return key},get element(){return media},get active(){return !!media&&!media.paused&&!media.ended}}
})()

// A continuous position, measured in records, keeps the physical sleeves attached
// to the pointer. Only the near part of a large crate needs any artwork or DOM.
const recordGallery=(()=>{
 const root=$('gallery')
 root.dataset.dropRole='crate'
 let items=[],chosen=-1,signature='',phase=0,goal=0,raf=0,prior=0,dragging=null
 let audioFrame=0,lastAudio='',lastWheel=0,swallow=false
 const cards=new Map()
 const wrap=(x,n=items.length)=>((x%n)+n)%n
 const offset=(x,n=items.length)=>wrap(x+n/2,n)-n/2
 const pad=x=>String(x).padStart(2,'0')
 const readable=item=>item.link&&item.file?'YouTube · '+(item.session?'Session take':'Sampled'):item.file?(item.video?'Local video':'Local audio')+(item.session?' · Session only':''):item.index!==undefined?(item.isPlaylist?'YouTube playlist':'YouTube'):item.asset===p.target?'Target':'Source'
 const isOn=item=>item?.file?localAudition.id===item.id&&localAudition.active:!!(item?.asset&&(
   item.asset===p.target&&playing&&mode==='target'||audition?.s?.asset===item.asset.id&&audition.s.id===''))
 const hot=()=>!root.hidden&&!dialog.open&&!cratePanel.open&&!busy
 function createCard(item,i){
  const el=document.createElement('button')
  el.draggable=!item.isPlaylist
  el.title=item.isPlaylist?item.title:'Drag to Sniff · '+item.title
  el.ondragstart=e=>dragSleeve(e,i)
  el.className='rgAlbum';el.type='button';el.dataset.record=String(i)
  const art=item.art>=0?'art art'+item.art:'rgAbstract'
  const title=esc(item.title)
  const label=['#db603b','#7caa92','#8fa7c6','#f3b03f'][item.art]||'#87bfc7'
  el.style.setProperty('--paper',label)
  el.style.setProperty('--ink',String((i*107+188)%360))
  el.innerHTML=`<span class="rgDisc"><i></i></span>
  <span class="rgSleeve ${art}">${item.art>=0?'':'<span>'+svg(item.isPlaylist?'ListMusic':'Disc3',28)+title+'</span>'}
  ${item.thumb?'<img draggable="false" alt="" referrerpolicy="no-referrer" src="'+esc(item.thumb)+'">':''}</span>`
  const img=el.querySelector('img')
  if(img)img.onerror=()=>img.remove()
  $('rgFlow').append(el)
  cards.set(i,el)
  return el
 }
 function place(){
  const count=items.length
  if(!count||root.hidden)return
  const span=Math.min(9,count),start=Math.floor(phase-(span-1)/2+.5)
  const visible=new Set<number>()
  const compact=root.clientWidth<650
  for(let q=start;q<start+span;q++){
   const i=wrap(q),d=q-phase,m=Math.abs(d),side=Math.sign(d)
   const card=cards.get(i)||createCard(items[i],i)
   visible.add(i)
   const flank=Math.min(m,1),extra=Math.max(0,m-1),open=(1-flank)**2
   // Closing the disc as it travels lets the next record slide out over it.
   const x=(compact ? .775 : 1.04)*flank+extra*(compact ? .30 : .45)
   const angle=side*(flank*52+Math.min(extra*5,16))
   const scale=1-.18*flank-Math.min(extra*.092,.32)
   card.style.transform='translateX('+((side*x-.218*open)*100).toFixed(3)+'%) scale('+scale.toFixed(4)+') rotateY('+(-angle-5*open).toFixed(2)+'deg)'
   card.style.zIndex=String(Math.round((6-m)*100))
   card.style.opacity=String((1-.25*flank)*Math.max(.05,1-extra*.27))
   card.style.setProperty('--peek',(44*open).toFixed(1)+'%')
   card.style.setProperty('--shade',(.29*flank+.12*extra).toFixed(2))
   if(card.dataset.front!==String(i===chosen)){
    card.dataset.front=String(i===chosen)
    card.setAttribute('aria-label',(i===chosen?'Audition ':'Show ')+items[i].title)
    card.setAttribute('aria-current',String(i===chosen))
    card.tabIndex=i===chosen?0:-1
   }
  }
  for(const [i,el] of cards)if(!visible.has(i)){el.remove();cards.delete(i)}
 }
 function settle(time){
  raf=0
  if(root.hidden||!items.length||dragging)return
  const dt=Math.min(.055,Math.max(.005,(time-prior)*.001))
  prior=time
  phase+=(goal-phase)*(1-Math.exp(-dt*13))
  if(reduced.matches||Math.abs(goal-phase)<.001)phase=goal
  place()
  if(phase!==goal)raf=requestAnimationFrame(settle)
 }
 function glide(){
  if(!raf){prior=performance.now();raf=requestAnimationFrame(settle)}
 }
 function go(n){
  if(!hot()||items.length<2)return
  if(Math.abs(n)===1&&wrap(goal)===shelfAt)goal+=n
  // Store selection in the studio's existing shelf, including external players.
  if(n)cycleSleeve(n)
  refresh()
  goal+=offset(shelfAt-goal)
  glide()
 }
 function cue(t?:number){
  if(!hot())return
  const item=items[chosen]
  if(!item)return
  if(item.file){localAudition.cue(item,t);return}
  if(t===undefined){
   if(isOn(item)&&audition)stopPreview(false)
   else cueSleeve()
  }else if(item.asset){
   const a=item.asset,from=clamp(t,0,1)*Math.max(0,secs(a)-.001)
   if(a===p.target&&!p.range){
    if(story)exitStory(false)
    if(mode!=='target')changeMode('target')
    if(audition)stopPreview(false)
    startMain(from)
   }else preview(null,'raw',{id:'',asset:a.id,start:from,end:secs(a)})
  }
  update()
 }
 function progress(){
  audioFrame=0
  if(root.hidden)return
  const item=items[chosen]
  if(!item?.asset&&!item?.file)return
  const active=isOn(item),len=item.file?localAudition.element?.duration:secs(item.asset)
  if(!Number.isFinite(len)||len<=0)return
  let t=0
  if(item.file)t=localAudition.element.currentTime
  else if(active&&audition)t=audition.s.start+context.currentTime-started
  else if(item.asset===p.target&&mode==='target'&&!p.range)t=currentTime()
  $('rgDuration').textContent=timecode(t,0)+' / '+timecode(len,0)
  $('rgWave').style.setProperty('--at',pct(clamp(t/len,0,1)))
  $('rgWave').setAttribute('aria-valuenow',String(Math.round(clamp(t/len,0,1)*100)))
  if(active)audioFrame=requestAnimationFrame(progress)
 }
 function update(){
  if(root.hidden||!items[chosen])return
  const item=items[chosen],active=isOn(item)
  const mark=[chosen,active,item.title].join('|')
  if(mark!==lastAudio){
   lastAudio=mark
   root.classList.toggle('rgPlaying',active)
   const label=item.index!==undefined&&!item.file?'Open player':active?(item.file||!audition?'Pause':'Stop'):'Play'
   $('rgCue').innerHTML=svg(label==='Pause'?'Pause':label==='Stop'?'Square':'Play',19)
   $('rgCue').setAttribute('aria-label',label+' · '+item.title)
   $('rgCue').title=label
  }
  if(!audioFrame)progress()
 }
 // Cache a small peak envelope per local file, never a second decoded crate.
 const seenWave=new WeakMap()
 let waiting=null,decoding=false,queued=null
 async function readPeaks(){
  if(decoding||root.hidden||!queued)return
  const file=queued;queued=null;decoding=true
  try{
   const {pcm}=await decode(file)
   const envelope=new Float32Array(Math.min(1600,pcm.length))
   const group=pcm.length/envelope.length
   const step=Math.max(1,Math.floor(group/256))
   for(let i=0;i<envelope.length;i++){
    let peak=0
    for(let j=Math.floor(i*group);j<Math.floor((i+1)*group);j+=step)peak=Math.max(peak,Math.abs(pcm[j]))
    envelope[i]=peak*.61
   }
   seenWave.set(file,envelope)
  }catch{seenWave.set(file,null)}
  finally{
   decoding=false
   if(items[chosen]?.file===file){queued=null;paint()}
   else if(queued)readPeaks()
  }
 }
 function paint(){
  if(root.hidden||!items[chosen])return
  const item=items[chosen],file=item.file
  clearTimeout(waiting)
  queued=null
  if(file&&!item.asset&&!seenWave.has(file)){
   $('rgWave').hidden=true
   queued=file
   waiting=setTimeout(readPeaks,160)
   return
  }
  const audio=item.asset?.pcm||seenWave.get(file)
  $('rgWave').hidden=!audio?.length
  if(audio?.length)waveform($('rgPCM'),audio,'#f68753',0,audio.length,1.48)
 }
 function refresh(force=false){
  if(root.hidden)return
  if(!$('rgFlow'))init()
  const next=sleeveItems()
  const key=JSON.stringify(next.map(t=>[t.asset?.id,t.id,t.art,t.title,t.thumb,t.file?.lastModified,t.file?.size]))
  const newList=key!==signature
  if(newList){
   for(const c of cards.values())c.remove()
   cards.clear();signature=key
  }
  items=next
  $('rgName').textContent=crateView().name
  root.classList.toggle('rgEmpty',!items.length)
  $('rgBlank').hidden=!!items.length
  $('rgStage').hidden=$('rgDetails').hidden=!items.length
  if(!items.length){
   chosen=-1;goal=phase=0;dragging=null;queued=null;clearTimeout(waiting)
   $('rgPos').textContent=''
   root.classList.remove('rgPlaying')
   localAudition.release()
   return
  }
  if(shelfAt!==chosen||newList||force){
   chosen=clamp(shelfAt,0,items.length-1)
   if(force||newList){
    dragging=null
    $('rgFlow').classList.remove('rgGrab')
    goal=phase=chosen
   }else if(!dragging)goal+=offset(chosen-goal)
   const item=items[chosen]
   $('rgTitle').textContent=item.title
   $('rgTitle').title=item.isPlaylist?item.title:'Drag to Sniff · '+item.title
   $('rgTitle').draggable=!item.isPlaylist
   $('rgSong').hidden=!!item.isPlaylist||item.asset===p.target
   $('rgReference').hidden=!!item.isPlaylist||!p.target.pcm.length||item.asset===p.target||p.refs.includes(item.asset)
   $('rgReference').disabled=$('rgReference').hidden
   $('rgReference').title=!p.target.pcm.length?'Choose a song first':item.asset===p.target?'This is already your song':'Compare with '+p.target.name
   $('rgSource').textContent=readable(item)
   $('rgDuration').textContent=item.asset?timecode(secs(item.asset)):''
   $('rgPos').textContent=pad(chosen+1)+' / '+pad(items.length)
   $('rgPrev').disabled=$('rgNext').disabled=items.length<2
   $('rgRemove').hidden=!item.file||!!item.link
   $('rgChop').hidden=!item.link||item.isPlaylist
   $('rgAnalyze').innerHTML=svg('ScanLine',18)+(item.isPlaylist?'Open playlist':'Analyze')
   $('rgAnalyze').setAttribute('aria-label',(item.isPlaylist?'Open playlist ':'Analyze ')+item.title)
   $('rgWave').hidden=!item.asset
   $('rgWave').style.setProperty('--at','0%')
   lastAudio=''
   place();glide();paint()
   if(item.file){
    const m=localAudition.prepare(item)
    if(item.video)cards.get(chosen)?.querySelector('.rgSleeve')?.append(m)
   }else localAudition.release()
  }
  update()
 }
 async function importFiles(files){
  if(!hot())return
  $('rgAdd').disabled=true
  try{await crateMedia.add(files)}
  catch(e){notify(e?.message||'Could not add these files.')}
  finally{$('rgAdd').disabled=false}
 }
 function removeFile(){
  if(!hot())return
  const item=items[chosen],crate=crateView()
  if(!item?.file)return
  openDialog('Remove recording?',`<p>Remove “${esc(item.file.name)}” from ${esc(crate.name)}? Your original file and open project stay unchanged.</p>
   <div class="dialogActions"><button class="btn" data-act="close">Cancel</button><button id="confirmCrateRemoval" class="btn primary">Remove from crate</button></div>`)
  $('confirmCrateRemoval').onclick=async e=>{
   e.currentTarget.disabled=true
   try{await crateMedia.remove(crate,item);dialog.close();notify('Recording removed from '+crate.name)}
   catch{dialog.close();notify('Could not remove the saved recording. Please try again.')}
  }
 }
 async function analyze(){
  if(!hot())return
  const item=items[chosen]
  if(!item)return
  const button=$('rgAnalyze')
  button.disabled=true
  localAudition.element?.pause()
  try{
   if(item.link)return await linkedTrackAction(item.link,'analyze')
   await analyzeCrateItem({file:item.file,title:item.title,asset:item.asset})
  }catch(e){notify(e?.message||'Analysis could not start.',5000)}
  finally{button.disabled=false}
 }
 async function sendToSniff(role:'song'|'reference'){
  const item=items[chosen],button=role==='song'?$('rgSong'):$('rgReference')
  if(!hot()||!item||item.isPlaylist||button.disabled)return
  localAudition.element?.pause()
  button.disabled=true
  try{await loadStudioItem(item,role)}
  catch(e){notify(e?.message||'Could not open this recording.',5000)}
  finally{button.disabled=false;refresh(true)}
 }
 function init(){
  root.innerHTML=`<div class="rgTop">
   <button data-act="crates" title="Manage crates">${svg('LibraryBig',21)}<span id="rgName"></span>${svg('ChevronDown',15)}</button><small id="rgPos"></small>
   <div class="spacer"></div>
   <button data-act="addlink" aria-label="Add YouTube link">${svg('CirclePlay',18)}<span>YouTube link</span></button>
   <button id="rgAdd" aria-label="Add files" title="Add audio or video files to this crate">${svg('Plus',18)}Add files</button>
   <input hidden id="rgInput" multiple type="file" accept="audio/*,video/*,.wav,.mp3,.m4a,.aac,.aiff,.flac,.ogg,.opus,.mp4,.webm,.mov">
  </div>
  <div id="rgBlank" hidden>
   ${svg('AudioLines',42)}
   <h2>Drop audio, video or a YouTube link</h2>

  </div>
  <div id="rgStage"><div id="rgFlow" role="group" aria-label="Record sleeves"></div></div>
  <div id="rgDetails" class="rgDetails">
   <h2 id="rgTitle" aria-live="polite"></h2>
   <div class="rgFacts"><b id="rgSource"></b><span id="rgDuration"></span></div>
   <button id="rgWave" role="slider" aria-label="Seek in selected recording" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><canvas id="rgPCM"></canvas></button>
   <div class="rgControls">
    <button id="rgPrev" aria-label="Previous record">${svg('ChevronLeft',23)}</button>
    <button id="rgCue"></button>
    <button id="rgNext" aria-label="Next record">${svg('ChevronRight',23)}</button>
   </div>
   <div class="rgActions">
    <button id="rgSong">Use as song</button>
    <button id="rgReference">Use as reference</button>
    <button id="rgChop" hidden>${svg('Scissors',17)}Chop</button>
    <button id="rgAnalyze">${svg('ScanLine',18)}Analyze</button>
    <button id="rgRemove" aria-label="Remove local recording" title="Remove local recording">${svg('Trash2',17)}</button>
   </div>
  </div>`
  const flow=$('rgFlow'),wave=$('rgWave')
  $('rgTitle').ondragstart=e=>dragSleeve(e,chosen)
  $('rgSong').onclick=()=>sendToSniff('song')
  $('rgReference').onclick=()=>sendToSniff('reference')
  $('rgPrev').onclick=()=>go(-1);$('rgNext').onclick=()=>go(1)
  $('rgCue').onclick=()=>cue()
  $('rgAnalyze').onclick=analyze
  $('rgChop').onclick=()=>{if(hot()&&items[chosen]?.link)void linkedTrackAction(items[chosen].link,'chop')}
  $('rgAdd').onclick=()=>$('rgInput').click()
  $('rgRemove').onclick=removeFile
  $('rgInput').onchange=e=>{const files=Array.from(e.target.files);e.target.value='';importFiles(files)}
  new MutationObserver(()=>{if(root.hidden){localAudition.release();clearTimeout(waiting);queued=null}}).observe(root,{attributes:true,attributeFilter:['hidden']})
  new ResizeObserver(()=>{if(!root.hidden){place();paint()}}).observe(root)
  wave.onclick=e=>{const r=wave.getBoundingClientRect();cue(e.detail?(e.clientX-r.left)/r.width:0)}
  flow.onpointerdown=e=>{
   if(!hot()||items.length<2||e.button!==0||dragging)return
   const element=e.target.closest('[data-record]')||flow
   // Native mouse drags carry a recording into Sniff. Touch and trackpad
   // gestures continue to browse sleeves.
   if(e.pointerType==='mouse'&&element.draggable)return
   element.setPointerCapture(e.pointerId)
   const w=Math.max(100,flow.querySelector('.rgAlbum').offsetWidth*.8)
   dragging={id:e.pointerId,x:e.clientX,t:e.timeStamp,phase,last:phase,v:0,w}
   swallow=false
  }
  flow.onpointermove=e=>{
   const d=dragging
   if(!d||e.pointerId!==d.id)return
   const dx=d.x-e.clientX
   if(!swallow&&Math.abs(dx)<5)return
   if(!swallow)flow.setPointerCapture(e.pointerId)
   swallow=true;flow.classList.add('rgGrab')
   phase=d.phase+dx/d.w
   d.v=(phase-d.last)/Math.max(10,e.timeStamp-d.t)
   d.t=e.timeStamp;d.last=phase
   place()
  }
  function release(e){
   if(!dragging||e.pointerId!==dragging.id)return
   const d=dragging;dragging=null
   flow.classList.remove('rgGrab')
   if(!swallow){glide();return}
   const momentum=e.type==='pointerup'&&e.timeStamp-d.t<85?clamp(d.v*115,-1.7,1.7):0
   goal=Math.round(phase+momentum)
   go(wrap(goal)-shelfAt)
  }
  flow.onpointerup=flow.onpointercancel=release
  flow.onclick=e=>{
   if(swallow&&e.detail){swallow=false;return}
   const el=e.target.closest('[data-record]');if(!el)return
   const i=+el.dataset.record
   if(i===chosen)cue()
   else go(i-chosen)
  }
  root.addEventListener('wheel',e=>{
   if(!hot()||e.ctrlKey||e.metaKey||dragging||items.length<2)return
   const delta=Math.abs(e.deltaX)>Math.abs(e.deltaY)?e.deltaX:e.deltaY
   if(!delta)return
   e.preventDefault()
   if(Math.abs(delta)<2||performance.now()-lastWheel<170)return
   lastWheel=performance.now();go(Math.sign(delta))
  },{passive:false})
  document.addEventListener('keydown',e=>{
   if(!hot()||!items.length||e.ctrlKey||e.metaKey||e.altKey||(e.target as HTMLElement).matches('input,select,textarea'))return
   const direction=e.key==='ArrowLeft'?-1:e.key==='ArrowRight'?1:0
   if(!direction&&e.key!==' ')return
   if(!direction&&(e.target as HTMLElement).closest('button')){e.stopImmediatePropagation();return}
   e.preventDefault();e.stopImmediatePropagation()
   if(!direction){if(!e.repeat)cue();return}
   if(e.target===wave)cue((Number(wave.getAttribute('aria-valuenow'))+direction*5)/100)
   else go(direction)
  },true)
 }
 return {render:refresh,update}
})()
function renderGallery(force=false){recordGallery.render(force)}
function updateGalleryPlayback(){recordGallery.update()}
