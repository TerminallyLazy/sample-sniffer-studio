// Each crate stores link metadata and a key for its separate local recordings.
// Each take belongs to this crate and the link's video ID and cue time.
type CrateTrack = { id:string, title:string, thumb:string, isPlaylist:boolean, start:number, custom?:boolean }
type RecordCrate = { mediaKey?:string, name:string, tracks:CrateTrack[], current:number }
type CrateLibrary = { crates:RecordCrate[], active:number }
const crateStorageKey = 'sample-sniffer.crates.v1'
const crateLimit = 500
const crateLabel = (s:any) => typeof s==='string' ? s.trim().replace(/[\u0000-\u001f\u007f]/g,' ').slice(0,140) : ''
const blankCrate = (name='My crate'):RecordCrate => ({name, tracks:[], current:-1})
function validYouTubeId(id:any, isPlaylist=false) {
 return typeof id==='string' && (isPlaylist ? /^[\w-]{8,100}$/ : /^[\w-]{11}$/).test(id)
}
function crateTrack(id:string,isPlaylist=false,start=0):CrateTrack {
 return {id, isPlaylist, start, title:(isPlaylist?'Playlist · ':'Video · ')+id,
   thumb:isPlaylist ? '' : 'https://i.ytimg.com/vi/'+id+'/hqdefault.jpg'}
}
function parseCrateLink(input:string,wholeList=false):CrateTrack|null {
 try {
  const s=input.trim()
  if(!s||s.length>4096||/[\s\\]/.test(s))return null
  const u=new URL(/^https?:\/\//i.test(s)?s:'https://'+s)
  if(u.username||u.password||u.port||!/^https?:$/.test(u.protocol))return null
  const short=/^(www\.)?youtu\.be$/.test(u.hostname)
  if(!short&&!/^(?:(?:www|m|music)\.)?youtube\.com$|^(?:www\.)?youtube-nocookie\.com$/.test(u.hostname))return null
  const path=u.pathname.replace(/\/$/,'')
  const list=u.searchParams.get('list')
  const id=short?path.slice(1):path==='/watch'?u.searchParams.get('v'):path.match(/^\/(?:shorts|live|embed)\/([\w-]+)$/)?.[1]
  if(validYouTubeId(list,true)&&(wholeList||['/playlist','/embed/videoseries','/embed'].includes(path)||(!id&&path==='/watch')))return crateTrack(list!,true)
  if(!id||!validYouTubeId(id))return null
  const t=u.searchParams.get('t')||u.searchParams.get('start')||u.hash.match(/^#t=(.+)$/)?.[1]||''
  const parts=t.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/i)
  const seconds=parts?Number(parts[1]||0)*3600+Number(parts[2]||0)*60+Number(parts[3]||0):0
  return crateTrack(id,false,Math.min(seconds,86400))
 } catch {return null}
}
function crateLink(t:CrateTrack) {
 return 'https://www.youtube.com/'+(t.isPlaylist?'playlist?list='+t.id:'watch?v='+t.id+(t.start?'&t='+t.start+'s':''))
}
// Extract only complete video links from the producer's text. Canonicalize
// them before sharing, omitting tracking, playlist and other query data.
function astraLinks(text:string){
 const tracks=new Map<string,CrateTrack>()
 let problem=''
 const pattern=/(^|[\s(<\[“"'])(?:(?:https?:\/\/)?(?:(?:www|m|music)\.)?(?:youtube(?:-nocookie)?\.com|youtu\.be)\/[^\s<>"'”\])]+)/gi
 const direction=text.replace(pattern,(raw,prefix)=>{
  const url=raw.slice(prefix.length).replace(/[.,;:!?]+$/,'')
  const t=parseCrateLink(url)
  if(!t||t.isPlaylist){
   if(t?.isPlaylist)problem='Choose an individual YouTube video instead of a playlist.'
   else if(/^(?:https?:\/\/)?(?:(?:www|m|music)\.)?(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\?|shorts\/|live\/|embed\/))/i.test(url))problem='Check the YouTube link and include the full video ID.'
   return raw
  }
  if(!tracks.has(t.id))tracks.set(t.id,t)
  return prefix+crateLink(t)+raw.slice(prefix.length+url.length)
 })
 if(tracks.size>16)problem='Use up to 16 YouTube videos per analysis.'
 return {direction,links:[...tracks.values()],problem}
}
function crateEmbed(t:CrateTrack,origin:string,play=false) {
 const url=new URL('https://www.youtube.com/embed'+(t.isPlaylist?'':'/'+t.id))
 if(t.isPlaylist){url.searchParams.set('listType','playlist');url.searchParams.set('list',t.id)}
 if(t.start)url.searchParams.set('start',String(t.start))
 url.searchParams.set('playsinline','1')
 if(play)url.searchParams.set('autoplay','1')
 if(/^https?:\/\//.test(origin)){
  url.searchParams.set('origin',origin)
  url.searchParams.set('enablejsapi','1')
 }
 return url.href
}
function restoreCrates(raw:string|null):CrateLibrary {
 const fallback={crates:[blankCrate()], active:0}
 if(!raw)return fallback
 try{
  const data=JSON.parse(raw)
  if(!Array.isArray(data?.crates))return fallback
  const crates=data.crates.filter(c=>Array.isArray(c?.tracks)&&crateLabel(c.name)).map(c=>{
   const tracks=c.tracks.filter(t=>validYouTubeId(t?.id,t?.isPlaylist===true)).slice(0,crateLimit).map(t=>{
    const item=crateTrack(t.id,t.isPlaylist===true,Number.isInteger(t.start)&&t.start>=0&&t.start<=86400?t.start:0)
    item.title=crateLabel(t.title)||item.title
    item.custom=!!t.custom
    if(item.isPlaylist&&typeof t.thumb==='string'&&/^https:\/\/i\.ytimg\.com\/vi\/[\w-]{11}\/hqdefault\.jpg$/.test(t.thumb))item.thumb=t.thumb
    return item
   })
   const mediaKey=typeof c.mediaKey==='string'&&/^[0-9a-f-]{36}$/.test(c.mediaKey)?c.mediaKey:null
   return {name:crateLabel(c.name).slice(0,46),...(mediaKey?{mediaKey}:{}),tracks,current:Math.min(tracks.length-1,Number.isInteger(c.current)?Math.max(0,c.current):0)}
  })
  return crates.length?{crates,active:Number.isInteger(data.active)&&crates[data.active]?data.active:0}:fallback
 }catch{return fallback}
}
function insertCrateTracks(crate:RecordCrate,items:CrateTrack[],index=crate.tracks.length){
 const key=(t:CrateTrack)=>[t.id,t.isPlaylist,t.start].join(':')
 const existing=new Set(crate.tracks.map(key))
 const added=items.filter(item=>{
  if(existing.size>=crateLimit||existing.has(key(item)))return false
  existing.add(key(item));return true
 })
 const current=crate.tracks[crate.current]
 crate.tracks.splice(index,0,...added)
 crate.current=current?crate.tracks.indexOf(current):crate.tracks.length?0:-1
 return added
}
function changeCrateOrder(crate:RecordCrate,index:number,direction:number){
 const current=crate.tracks[crate.current]
 const next=index+direction
 if(!crate.tracks[index]||(direction&&!crate.tracks[next]))return
 const [item]=crate.tracks.splice(index,1)
 if(direction)crate.tracks.splice(next,0,item)
 crate.current=crate.tracks.includes(current)?crate.tracks.indexOf(current):Math.min(index,crate.tracks.length-1)
}

// Dialog, storage and artwork lookup
let crateSessionOnly=false
const crateLibrary=(()=>{
 try{return restoreCrates(localStorage.getItem(crateStorageKey))}
 catch{crateSessionOnly=true;return restoreCrates(null)}
})()
function crateView():RecordCrate{return crateLibrary.crates[crateLibrary.active]}
const cratePanel=document.createElement('dialog')
cratePanel.id='cratePanel'
cratePanel.setAttribute('aria-labelledby','crateHeading')
document.body.append(cratePanel)
function saveCrates(cuedIndex?:number){
 try{localStorage.setItem(crateStorageKey,JSON.stringify(crateLibrary));crateSessionOnly=false}
 catch{crateSessionOnly=true}
 if($('crateSave'))$('crateSave').textContent=crateSessionOnly?'Storage unavailable · this session only':'Saved on this device'
 if(typeof drawCrate==='function')drawCrate(undefined,cuedIndex)
}
function crateMessage(text:string){
 if($('crateMessage'))$('crateMessage').textContent=text
}
const crateLookups=new Set<CrateTrack>()
let crateRequests=0
function lookupCrateItems(items:CrateTrack[]){
 for(const t of items)if(!t.custom&&t.title===crateTrack(t.id,t.isPlaylist).title)crateLookups.add(t)
 while(crateRequests<4&&crateLookups.size&&navigator.onLine!==false){
  const t=crateLookups.values().next().value!
  crateLookups.delete(t)
  if(!crateLibrary.crates.some(c=>c.tracks.includes(t)))continue
  crateRequests++
  const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),5500)
  fetch('https://www.youtube.com/oembed?format=json&url='+encodeURIComponent(crateLink(t)),{credentials:'omit',signal:abort.signal})
   .then(r=>r.ok?r.json():null).then(data=>{
    if(t.custom||!crateLabel(data?.title)||!crateLibrary.crates.some(c=>c.tracks.includes(t)))return
    t.title=crateLabel(data.title)
    if(t.isPlaylist&&!t.thumb&&typeof data.thumbnail_url==='string'){
     const first=data.thumbnail_url.match(/^https:\/\/i\.ytimg\.com\/vi\/([\w-]{11})\//)
     if(first)t.thumb=crateTrack(first[1]).thumb
    }
    saveCrates()
    const i=crateView().tracks.indexOf(t)
    if(i<0||!cratePanel.open)return
    if(t.isPlaylist&&t.thumb)renderCrateQueue()
    if($('crateName'+i))$('crateName'+i).textContent=t.title
    if(i===crateView().current){$('cratePlaying').textContent=t.title;updateLinkControls(crateView(),t)}
   }).catch(()=>{}).finally(()=>{clearTimeout(timer);crateRequests--;lookupCrateItems([])})
 }
}

// The ordinary visible iframe remains usable even if the optional IFrame
// API script is unavailable. Queue expansion uses only official player IDs.
let crateApi:Promise<any>|null=null
function youtubeApi(){
 const w=window as any
 if(w.YT?.Player)return Promise.resolve(w.YT)
 if(crateApi)return crateApi
 crateApi=new Promise((resolve,reject)=>{
  const script=document.createElement('script')
  const fail=()=>{clearTimeout(timer);script.remove();crateApi=null;reject(Error('Player unavailable'))}
  const timer=setTimeout(fail,10000)
  w.onYouTubeIframeAPIReady=()=>{clearTimeout(timer);resolve(w.YT)}
  script.src='https://www.youtube.com/iframe_api'
  script.onerror=fail
  document.head.append(script)
 })
 return crateApi
}
let cratePlayer:any=null,crateToken=0,crateTimer,crateVideoIds:string[]=[]
function stopCratePlayer(){
 crateToken++;clearTimeout(crateTimer)
 try{cratePlayer?.destroy()}catch{}
 cratePlayer=null;crateVideoIds=[]
 $('crateScreen')?.replaceChildren()
}
function loadCratePlayer(autoplay=false){
 stopCratePlayer()
 const token=crateToken,c=crateView(),t=c.tracks[c.current]
 const slot=$('crateScreen')
 if(!t||!slot)return
 $('crateExpand').hidden=!t.isPlaylist
 $('crateExpand').disabled=true
 $('crateExpand').textContent='Add playlist tracks'
 function status(msg:string){if(token===crateToken&&$('crateHint'))$('crateHint').textContent=msg}
 if(navigator.onLine===false||!/^https?:$/.test(location.protocol)){
  slot.innerHTML='<div class="cr-offline">'+svg('Radio',30)+'<span>'+(navigator.onLine===false?'Offline · links are saved':'Use a local server or open on YouTube')+'</span></div>'
  status('You can still add and arrange links.')
  return
 }
 const frame=document.createElement('iframe')
 frame.src=crateEmbed(t,location.origin,autoplay)
 frame.title='YouTube player · '+t.title
 frame.allow='autoplay; encrypted-media; picture-in-picture; fullscreen'
 frame.referrerPolicy='strict-origin-when-cross-origin'
 frame.allowFullscreen=true
 slot.appendChild(frame)
 status('Connecting to YouTube…')
 const blocked=()=>status('If playback is blocked, open this link on YouTube.')
 crateTimer=setTimeout(blocked,8500)
 function inspect(player:any){
  if(token!==crateToken||!t.isPlaylist)return
  const ids=(player.getPlaylist?.()||[]).filter(id=>validYouTubeId(id))
  if(!ids.length)return
  crateVideoIds=ids
  $('crateExpand').disabled=false
  $('crateExpand').textContent='Add '+ids.length+' playlist tracks'
  if(!t.thumb){t.thumb=crateTrack(ids[0]).thumb;saveCrates();renderCrateQueue()}
 }
 youtubeApi().then(YT=>{
  if(token!==crateToken)return
  cratePlayer=new YT.Player(frame,{events:{
   onReady:e=>{
    if(token!==crateToken)return
    clearTimeout(crateTimer)
    status(t.isPlaylist?'Use the player to browse this playlist.':'Select Use as song to load this track in Sniff.')
    inspect(e.target)
   },
   onError:e=>{
    if(token!==crateToken)return
    clearTimeout(crateTimer)
    status([101,150,153].includes(e.data)?'Embedding is blocked. Open on YouTube to listen.':'Video unavailable here. Try opening on YouTube.')
   },
   onAutoplayBlocked:()=>status('Press play in the YouTube player to listen.'),
   onStateChange:e=>{
    if(token!==crateToken)return
    inspect(e.target)
    if(e.data===1)status(t.isPlaylist?'Playing the YouTube playlist.':'Playing on YouTube.')
    if(e.data===0&&(!t.isPlaylist||(crateVideoIds.length&&e.target.getPlaylistIndex()===crateVideoIds.length-1))&&c.current+1<c.tracks.length)cueTrack(c.current+1)
   }
  }})
 }).catch(blocked)
}
function crateButton(action:string,icon:string,title:string,index=-1,label=''){
 return `<button type="button" data-cr="${action}" data-irow="${index}" aria-label="${esc(title)}" title="${esc(title)}">${icon?svg(icon,16):''}${esc(label)}</button>`
}
function renderCrateQueue(){
 if(!cratePanel.open||!$('crateQueue'))return
 const c=crateView(),t=c.tracks[c.current]
 $('crateCount').textContent=String(c.tracks.length).padStart(2,'0')+' '+(c.tracks.length===1?'entry':'entries')
 $('crateQueue').innerHTML=c.tracks.map((item,i)=>`<div class="cr-row" ${i===c.current?'aria-current="true"':''}>
  <button data-cr="cue" data-irow="${i}" class="cr-song" type="button">
   <span class="cr-art">${svg(item.isPlaylist?'ListMusic':'Disc3',22)}${item.thumb?`<img loading="lazy" alt="" referrerpolicy="no-referrer" src="${esc(item.thumb)}">`:''}</span>
   <span><b id="crateName${i}">${esc(item.title)}</b><small>${item.isPlaylist?'YouTube playlist':'YouTube'+(item.start?' · '+timecode(item.start,0):'')+(linkStore.peek(c,item)?' · Sampled':'')}</small></span>
  </button>
  <div class="cr-actions">${crateButton('up','ChevronUp','Move up',i)}${crateButton('down','ChevronDown','Move down',i)}${crateButton('edit','Pencil','Edit title',i)}${crateButton('remove','X','Remove from crate',i)}</div>
 </div>`).join('')
 $('crateQueue').querySelectorAll('img').forEach(img=>img.onerror=()=>img.remove())
 updateLinkControls(c,t)
 if(!t)return
 $('cratePlaying').textContent=t.title
 $('crateExternal').href=crateLink(t)
 $('crateIndex').textContent=(c.current+1)+' / '+c.tracks.length
 cratePanel.querySelector<HTMLButtonElement>('[data-cr="prev"]')!.disabled=c.current===0
 cratePanel.querySelector<HTMLButtonElement>('[data-cr="next"]')!.disabled=c.current===c.tracks.length-1
 const queue=$('crateQueue')
 const active=queue.querySelector('[aria-current]')
 if(active&&active.offsetTop<queue.scrollTop)queue.scrollTop=active.offsetTop
 if(active&&active.offsetTop+active.offsetHeight>queue.scrollTop+queue.clientHeight)queue.scrollTop=active.offsetTop+active.offsetHeight-queue.clientHeight
}
function buildCratePanel(autoplay=false){
 stopCratePlayer()
 const c=crateView(),empty=!c.tracks.length
 cratePanel.classList.toggle('cr-empty',empty)
 cratePanel.innerHTML=`<div class="cr-head"><h2 id="crateHeading">${svg('LibraryBig',22)}Record crates</h2>${crateButton('close','X','Close crates')}</div>
 <div class="cr-body">
 <div class="cr-top">
  <select id="crateSelect" aria-label="Active crate">${crateLibrary.crates.map((a,i)=>`<option value="${i}" ${i===crateLibrary.active?'selected':''}>${esc(a.name)}</option>`).join('')}</select>
  ${crateButton('rename','Pencil','Rename crate')}${crateButton('delete','Trash2','Delete crate')}${crateButton('new','Plus','New crate',-1,'New crate')}
 </div>
 <form id="crateEditor" hidden><label for="crateText"></label><input id="crateText" required><button class="cr-orange">Save</button>${crateButton('cancel','X','Cancel')}</form>
 <form id="crateImport">
  <label for="crateLinks">YouTube links</label>
  <div class="cr-flex"><textarea rows="2" spellcheck="false" id="crateLinks" maxlength="60000" placeholder="Paste a video or playlist URL, one per line"></textarea><button class="cr-orange">${svg('Plus',17)}Add to crate</button></div>
  <label id="crateChoice" hidden><input type="checkbox" id="crateWhole"> Add full playlists for links that include a video and a playlist</label>
 </form>
 <div id="crateMessage" role="status"></div>
 <div class="cr-content" ${empty?'hidden':''}>
   <div class="cr-queue"><div class="cr-caption">Queue <span id="crateCount"></span></div><div id="crateQueue"></div></div>
   <div class="cr-playback">
    <div id="crateScreen"></div>
    <div class="cr-playerline">${crateButton('prev','SkipBack','Previous entry')}<span id="crateIndex"></span>${crateButton('next','SkipForward','Next entry')}<b id="cratePlaying"></b></div>
    <div class="cr-playerline"><a id="crateExternal" target="_blank" rel="noopener noreferrer">Open on YouTube ↗</a><button data-cr="expand" id="crateExpand" type="button" hidden>Add playlist tracks</button></div>
    <div id="crateHint" aria-live="polite"></div>
   </div>
 </div>
 <div class="cr-foot" id="crateTools" hidden></div>
 <small id="crateSave">${crateSessionOnly?'Storage unavailable · this session only':'Saved on this device'}</small>
 </div>`
 if(!cratePanel.open)cratePanel.showModal()
 $('crateSelect').onchange=e=>{crateLibrary.active=+e.target.value;saveCrates();buildCratePanel()}
 $('crateLinks').oninput=e=>{
  $('crateChoice').hidden=!e.target.value.trim().split(/\s+/).some(s=>parseCrateLink(s,true)?.isPlaylist&&parseCrateLink(s)?.isPlaylist===false)
 }
 $('crateImport').onsubmit=addCrateLinks
 renderCrateQueue()
 if(!empty)loadCratePlayer(autoplay)
}
function openCrates(autoplay=false){
 if(playing||story||audition||typeof phono!=='undefined'&&phono.active){silence();render()}
 buildCratePanel(autoplay===true)
 if(!crateView().tracks.length)$('crateLinks').focus()
}
function addTrackDialog(){openCrates();$('crateLinks').focus()}
function cueTrack(index:number){
 const c=crateView()
 if(!c.tracks[index])return
 c.current=index;saveCrates(index)
 if(!cratePanel.open){openCrates(true);return}
 renderCrateQueue();loadCratePlayer(true)
}
function addCrateLinks(e:Event){
 e.preventDefault()
 const values=$('crateLinks').value.trim().split(/\s+/).filter(Boolean)
 const parsed=values.map(s=>parseCrateLink(s,!$('crateChoice').hidden&&$('crateWhole').checked))
 const bad=values.filter((s,i)=>!parsed[i])
 if(!values.length||bad.length){
  crateMessage(bad.length?'Check the YouTube link at position '+(values.indexOf(bad[0])+1)+'.':'Paste a YouTube link first.')
  $('crateLinks').focus();return
 }
 const c=crateView(),empty=!c.tracks.length
 if(c.tracks.length+parsed.length>crateLimit)return crateMessage('Each crate holds up to '+crateLimit+' entries. Create another crate for more.')
 const added=insertCrateTracks(c,parsed)
 const first=added[0]||c.tracks.find(item=>item.id===parsed[0].id&&item.start===parsed[0].start&&item.isPlaylist===parsed[0].isPlaylist)
 c.current=c.tracks.indexOf(first)
 saveCrates()
 if(empty)buildCratePanel()
 else{renderCrateQueue();loadCratePlayer();$('crateLinks').value='';$('crateWhole').checked=false;$('crateChoice').hidden=true}
 if(!added.length)return crateMessage('Already in this crate. Selected the saved track.')
 crateMessage('Added '+added.length+(added.length===1?' link.':' links.')+(parsed.length>added.length?' Skipped duplicates.':''))
 lookupCrateItems(added)
}
function editCrate(action:string,index:number){
 const c=crateView(),form=$('crateEditor'),field=$('crateText')
 const edit=action==='edit',deleting=action==='delete'
 const existing=edit?c.tracks[index]:null
 form.hidden=false
 form.querySelector('label').textContent=deleting?'Delete “'+c.name+'”, its links and saved takes?':edit?'Track title':action==='new'?'New crate':'Crate name'
 form.querySelector('.cr-orange').textContent=deleting?'Delete':action==='new'?'Create':'Save'
 field.hidden=field.disabled=deleting
 field.maxLength=edit?140:46
 field.value=edit?existing.title:action==='new'?'':c.name
 if(!deleting){field.focus();field.select()}
 form.onsubmit=async e=>{
  e.preventDefault()
  const name=crateLabel(field.value)
  if(!deleting&&!name)return crateMessage('Enter a name.')
  if(edit){
   existing.title=name;existing.custom=true;saveCrates();form.hidden=true;renderCrateQueue();return
  }
  if(deleting){
   if(c.mediaKey)await crateMedia.ready(c)
   if(c.mediaKey&&crateMedia.inUse(c))return crateMessage('Remove saved local recordings from the gallery before deleting this crate.')
   if(form.dataset.pending)return
   form.dataset.pending='1'
   try{await linkStore.clear(c)}catch{delete form.dataset.pending;return crateMessage('Could not remove stored takes. Try again.')}
   const removeIndex=crateLibrary.crates.indexOf(c)
   if(removeIndex===-1)return
   crateLibrary.crates.splice(removeIndex,1)
   if(!crateLibrary.crates.length)crateLibrary.crates.push(blankCrate())
   crateLibrary.active=Math.min(crateLibrary.active,crateLibrary.crates.length-1)
  }else if(crateLibrary.crates.some(a=>(action==='new'||a!==c)&&a.name.toLowerCase()===name.toLowerCase()))return crateMessage('That crate name is already in use.')
  else if(action==='new')crateLibrary.active=crateLibrary.crates.push(blankCrate(name))-1
  else c.name=name
  saveCrates();buildCratePanel()
 }
}
cratePanel.addEventListener('keydown',e=>{
 e.stopPropagation()
 if(e.key==='Enter'&&(e.metaKey||e.ctrlKey)&&e.target===$('crateLinks')){e.preventDefault();$('crateImport').requestSubmit()}
})
cratePanel.addEventListener('close',()=>{stopCratePlayer();cratePanel.replaceChildren()})
cratePanel.addEventListener('click',async e=>{
 e.stopPropagation()
 if(e.target===cratePanel){
  const r=cratePanel.getBoundingClientRect()
  if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)cratePanel.close()
  return
 }
 const button=(e.target as HTMLElement).closest<HTMLButtonElement>('[data-cr]')
 if(!button)return
 const a=button.dataset.cr,i=Number(button.dataset.irow),c=crateView(),old=c.tracks[c.current]
 if(a==='close')return cratePanel.close()
 if(a==='cancel'){$('crateEditor').hidden=true;crateMessage('');return}
 if(['new','rename','delete','edit'].includes(a!))return editCrate(a!,i)
 if(a==='prev'||a==='next'||a==='cue')return cueTrack(a==='cue'?i:c.current+(a==='next'?1:-1))
 if(a==='song'&&old&&!old.isPlaylist)return loadStudioItem({link:old,title:old.title},'song')
 if(['analyze','chop','source','take'].includes(a)&&old)return linkedTrackAction(old,a as LinkAction)
 if(a==='playlistTrack'&&old?.isPlaylist){
  const videoId=cratePlayer?.getVideoData?.().video_id||crateVideoIds[0]
  if(!validYouTubeId(videoId))return crateMessage('Start a song in the playlist, then choose this action again.')
  const song=crateTrack(videoId)
  const added=insertCrateTracks(c,[song],c.current+1)
  const index=c.tracks.findIndex(t=>t.id===videoId&&!t.isPlaylist&&!t.start)
  if(index<0)return crateMessage('Make space in this crate first.')
  lookupCrateItems(added);cueTrack(index);return
 }
 if(a==='expand'&&old?.isPlaylist){
  const list=crateVideoIds.map(id=>crateTrack(id))
  const added=insertCrateTracks(c,list,c.current+1)
  saveCrates();renderCrateQueue();lookupCrateItems(added)
  crateMessage('Added '+added.length+' tracks. '+(c.tracks.length===crateLimit?'Crate limit reached.':'The playlist stays in your crate.'))
 }
 if(['remove','up','down'].includes(a!)){
  if(a==='remove'&&c.tracks[i]&&!c.tracks[i].isPlaylist){
   const removing=c.tracks[i]
   const saved=await linkStore.get(c,removing)
   if(saved&&!confirm('Remove this link and its saved take from '+c.name+'?'))return
   if(c!==crateView()||c.tracks[i]!==removing)return
   try{await linkStore.forget(c,removing)}catch{return crateMessage('Could not remove this take. Try again.')}
   if(c!==crateView()||c.tracks[i]!==removing)return
  }
  changeCrateOrder(c,i,a==='up'?-1:a==='down'?1:0)
  saveCrates()
  if(!c.tracks.length)return buildCratePanel()
  renderCrateQueue()
  if(old!==c.tracks[c.current])loadCratePlayer()
 }
})
window.addEventListener('online',()=>{
 if(cratePanel.open){loadCratePlayer();lookupCrateItems(crateView().tracks)}
})
window.addEventListener('offline',()=>{if(cratePanel.open)loadCratePlayer()})
queueMicrotask(()=>{if(typeof drawCrate==='function')drawCrate()})
