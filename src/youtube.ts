// Keep the chosen link, decoded input and saved take connected. Playback
// capture always starts from a click. Astra has a separate ID-bound route.
type LinkAction='candidate'|'song'|'analyze'|'chop'|'source'|'take'
function updateLinkControls(crate:RecordCrate,track:CrateTrack){
 const tools=$('crateTools')
 if(!tools)return
 tools.hidden=!track
 if(!track)return
 const row=linkStore.peek(crate,track)
 const state=row?timecode(row.duration)+' · '+(row.video?'Audio + video':'Audio')+(row.session?' · Session only':' · Saved'):track.start?'From '+timecode(track.start,0):'From the beginning'
 tools.innerHTML=track.isPlaylist?`<div><b>Playlist</b><p>Play a song to add it as a separate track.</p></div>
  <button type="button" data-cr="playlistTrack" class="cr-orange">Add playing track</button>`:
  `<div class="cr-selection"><b>${esc(track.title)}</b><p>${esc(state)}</p></div>
   <div class="cr-flex">${row?crateButton('take','RefreshCcw','Replace saved take',-1,'New take'):''}
    ${crateButton('song','AudioLines','Use as song',-1,'Use as song')}
    ${crateButton('source','FolderPlus','Add to current project as a reference',-1,'Use as reference')}
    ${crateButton('chop','Scissors','Chop to pads',-1,'Chop')}
    <button type="button" data-cr="analyze" class="cr-orange">${svg('ScanLine',16)}Analyze</button>
   </div>`
}
window.addEventListener('studio-linkstore',(e:any)=>{
 const c=e.detail.crate
 if(c!==crateView())return
 localAudition.release()
 shelfDOM=''
 drawCrate()
 if(cratePanel.open)renderCrateQueue()
})
const linkTag=(row:LinkRow)=>({id:row.videoId,start:row.start,offset:row.offset})
const linkActive=(row:LinkRow)=>assets().find(a=>studioFiles.get(a.pcm)===row.file)
async function decodeLinkRow(row:LinkRow,title:string):Promise<AudioAsset>{
 const a=await decode(row.file)
 if(row.videoFile)studioVideos.set(a.pcm,row.videoFile)
 return {...a,name:crateLabel(title)||row.title,youtube:linkTag(row)}
}
function linkBlocked(){
 if(reviewSession||studioBridge.codexRunning||reviewBusy||typeof runActive==='function'&&runActive())return 'End the current investigation before changing recordings.'
 if(busy||story)return 'Finish the current analysis or breakdown first.'
 return ''
}
async function useLinkedTrack(crate:RecordCrate,track:CrateTrack,row:LinkRow,action:LinkAction){
 if(crate!==crateView()||!crate.tracks.includes(track)||linkBlocked())return notify(linkBlocked()||'Select the track again.')
 const current=linkActive(row),title=track.title||row.title
 if(action==='take'){notify(row.session?'Take saved for this session.':'Take saved to '+crate.name);return}
 if(action==='song'||(action==='source'&&!p.target.pcm.length))return loadStudioItem({title,file:row.file,linked:row,asset:current},'song')
 if(action==='analyze')return analyzeCrateItem({title,file:row.file,linked:row,asset:current})
 const project=p
 const decoded=current||await decodeLinkRow(row,title)
 const a=backingFor(decoded)||decoded
 if(project!==p||linkBlocked()||crate!==crateView())throw Error('The session changed. Select the track again.')
 if(action==='source'&&a===p.target)return notify('This is already the target recording.')
 const fresh=action==='chop'&&!current&&!p.target.pcm.length&&!dirty
 if((!current||p.backing?.includes(a))&&!fresh){
  if(!backingFor(a)&&(assets().length>128||assets().reduce((n,x)=>n+secs(x),secs(a))>projectAudioSeconds))
   throw Error('Take saved. The open project holds up to 60 minutes of audio. Start a new project with Analyze.')
  attachReferences([a]);resetSniff();render()
 }
 if(action==='source'){
  selectDevice('sniff')
  notify('Reference ready. Select a passage and press Compare.')
  return
 }
 if(fresh){
  // A fresh sampler should be playable immediately, even before any beat
  // estimate or repeat analysis. Leave existing projects and edits intact.
  install({...empty(),target:a,demo:false})
  estimateTakeMusic(p)
 }
 selectDevice('pads')
 programDialog('chop',a.id)
}
function estimateTakeMusic(project:Project){
 const initial=project.bpm
 const url=URL.createObjectURL(new Blob([workScript.split('self.onmessage=')[0]+'\nself.onmessage=e=>postMessage(musical.analyze(e.data))'],{type:'text/javascript'}))
 let reader
 try{reader=new Worker(url)}catch{URL.revokeObjectURL(url);return}
 const close=()=>{reader.terminate();URL.revokeObjectURL(url)}
 reader.onerror=close
 reader.onmessage=({data})=>{
  close()
  if(project!==p||busy||p.music||linkBlocked())return
  p.music=data
  if(!dirty&&p.bpm===initial&&data.bpm&&data.tempoConfidence>=.55){p.bpm=data.bpm;p.beatOffset=data.beatOffset||0}
  syncMusic()
 }
 reader.postMessage(project.target.pcm)
}
async function linkedTrackAction(track:CrateTrack,action:LinkAction,astraRequest=''){
 const c=crateView(),i=c.tracks.indexOf(track)
 if(i<0)return
 if(track.isPlaylist){cueTrack(i);return}
 if(linkBlocked()){if(cratePanel.open)crateMessage(linkBlocked());else notify(linkBlocked());return}
 if(cratePanel.open){stopCratePlayer();cratePanel.close()}
 silence();stopSniff();localAudition.release()
 c.current=i;saveCrates()
 try{
  const saved=await linkStore.get(c,track)
  if(c!==crateView()||c.tracks[c.current]!==track||linkBlocked())return
  const open=async(row:LinkRow)=>{
   if(astraRequest&&action==='song'){
    // Start only once the new song has been installed, even if the previous
    // arrangement had edits and the producer had to confirm replacement.
    return openStudioRecordings([{title:track.title||row.title,file:row.file,linked:row,asset:linkActive(row)}],'song','sniff',false,false,()=>{
     if(linkActive(row)!==p.target||linkBlocked())return
     if(studioBridge.browser)void analyzeCrateItem({asset:p.target,title:p.target.name},'',true)
     else void launchInvestigation(astraRequest,analysisDefaults.credits)
    })
   }
   await useLinkedTrack(c,track,row,action)
  }
  if(saved&&action!=='take')await open(saved)
  else openLinkDeck(c,track,action,saved,astraRequest?open:undefined,!!astraRequest)
 }catch(err){notify(err.message||'Could not open this recording.',5500)}
}
async function directLinkMedia(track:CrateTrack,video:boolean,signal:AbortSignal){
 const mark=document.querySelector('meta[name="sniffer-bridge"]') as HTMLMetaElement|null
 if(!validYouTubeId(track.id)||track.isPlaylist||video&&(studioBridge.hosted||studioBridge.codexRunning))throw Error('Select a single public track.')
 if(!studioBridge.hosted&&(!studioBridge.available||!mark))throw Error('Connect the Mac helper to import a recording.')
 const r=studioBridge.codexRunning?await studioBridge.candidate(track.id,signal):
  studioBridge.hosted?await studioBridge.importTrack(track.id,signal):await fetch('/bridge/public-media',{method:'POST',signal,credentials:'omit',redirect:'error',
  headers:{'Content-Type':'application/json','X-Studio-Nonce':mark.content},body:JSON.stringify({id:track.id,video})})
 if(!r.ok){
  const err=await r.json().catch(()=>({}))
  throw Error(err.error||'Direct import is unavailable. Sample the playing tab instead.')
 }
 const media=await r.blob()
 if(!media.size||media.size>160*1024*1024||!['audio/wav','video/mp4'].includes(media.type))throw Error('Could not read this format. Try playing the track in a tab.')
 const file=new File([media],track.id+(video?'.mp4':'.wav'),{type:media.type})
 const decoded=await decode(file)
 return {file,duration:secs(decoded),offset:0,decoded}
}
// A pause between the share picker and the first sound can last seconds.
// Keep 15 ms either side of audio. A video take retains its original timeline.
function trimLinkTake(samples:Float32Array){
 let first=0,last=samples.length
 while(first<last&&Math.abs(samples[first])<1e-5)first++
 while(last>first&&Math.abs(samples[last-1])<1e-5)last--
 const guard=662,threshold=5292
 const from=first>threshold?first-guard:0,to=samples.length-last>threshold?last+guard:samples.length
 return to-from>=3528?samples.subarray(from,to):samples
}
const linkDeckId=typeof crypto.randomUUID==='function'?crypto.randomUUID():''
function registerDeckHandle(){
 try{
  if(!linkDeckId||!navigator.mediaDevices?.setCaptureHandleConfig||location.origin==='null')return false
  navigator.mediaDevices.setCaptureHandleConfig({handle:linkDeckId,permittedOrigins:[location.origin],exposeOrigin:false})
  return true
 }catch{return false}
}
function openLinkDeck(crate:RecordCrate,track:CrateTrack,action:LinkAction,saved?:LinkRow,afterSave?:(row:LinkRow)=>Promise<void>,autoImport=false){
 const local=studioBridge.available&&!studioBridge.browser,canImport=local||studioBridge.hosted&&!studioBridge.browser&&!reviewSession
 const prompt={candidate:'Compare',song:'Load song',chop:'Chop to pads',analyze:'Analyze',source:'Add reference',take:'Replace take'}[action]
 const initial=canImport?'direct':'player'
 const hasHandle=registerDeckHandle()
 const modeButton=(id,label)=>`<button type="button" data-feed="${id}" aria-pressed="${id===initial}">${label}</button>`
 openDialog('Sample from YouTube',`<section id="linkDeck">
  <div class="ldTitle"><strong id="ldName">${esc(track.title)}</strong><span>${esc(crate.name)}</span></div>
  <div class="ldSwitch">${canImport?modeButton('direct','Direct import'):''}${modeButton('player','Studio player')}${modeButton('external','YouTube tab')}</div>
  <div id="ldPicture"></div>
  <div class="ldDisplay"><div><i id="ldLamp"></i><b id="ldMode">READY</b> <output id="ldTime">00:00.00</output></div>
    <span id="ldScale"><i></i></span></div>
  <p id="ldGuide"></p>
  ${studioBridge.hosted&&canImport?'<a class="helperUpdate" id="trackHelper" href="/Connect-Sample-Sniffer.zip" download>Get Mac helper v28</a>':''}
  <label id="ldVideoLabel"><input type="checkbox" id="ldVideo"><span id="ldVideoText"></span></label>
  <div id="ldMessage" role="status" aria-live="polite"></div>
  <div class="ldActions">
   <button class="btn" id="ldCancel">Cancel</button>
   <button class="btn primary" id="ldStart"></button>
   <button class="btn primary" id="ldDone" hidden>Stop &amp; ${prompt.toLowerCase()}</button>
  </div>
 </section>`)
 const root=$('linkDeck'),picture=$('ldPicture'),message=$('ldMessage'),guide=$('ldGuide'),start=$('ldStart'),done=$('ldDone'),include=$('ldVideo')
 const switches=Array.from(root.querySelectorAll('[data-feed]')) as HTMLButtonElement[]
 const abort=new AbortController()
 let feed=initial,capture,player,seq=0,phase='ready',finishTimer=0,seenPlay=false,disposed=false
 let controller:AbortController|null=null
 const live=()=>!disposed&&dialog.open&&root.isConnected&&crate===crateView()&&crate.tracks.includes(track)
 function resetPlayer(){
  ++seq;clearTimeout(finishTimer)
  try{player?.destroy()}catch{}
  player=null;picture.replaceChildren()
 }
 function cleanup(){
  if(disposed)return
  disposed=true
  abort.abort();controller?.abort();capture?.cancel();resetPlayer()
  if(hasHandle)try{navigator.mediaDevices.setCaptureHandleConfig({handle:'',permittedOrigins:[]})}catch{}
  window.removeEventListener('pagehide',cleanup)
  dialog.removeEventListener('close',onClose)
 }
 // Closing the previous file picker queues a close event. It may arrive
 // after this deck has already opened in the same dialog.
 function onClose(){if(!dialog.open||!root.isConnected)cleanup()}
 function close(){cleanup();if(root.isConnected)dialog.close()}
 dialog.addEventListener('close',onClose)
 window.addEventListener('pagehide',cleanup)
 $('ldCancel').onclick=close
 function meter(level,seconds){
  if(disposed)return
  $('ldTime').textContent=timecode(seconds)
  $('ldScale').style.setProperty('--signal',pct(clamp(1+Math.log10(Math.max(.0001,level))/3,0,1)))
 }
 function setPhase(next,text=''){
  phase=next
  root.dataset.phase=next
  message.textContent=text
  $('ldMode').textContent=({ready:'Ready',opening:'Connecting',import:'Importing',armed:'Armed',recording:'Rec',saving:'Saving'})[next]
  for(const b of switches)b.disabled=next!=='ready'&&(next!=='import'||b.dataset.feed===feed)
  $('ldVideoLabel').hidden=feed==='direct'&&!local||next!=='ready'
  if($('trackHelper'))$('trackHelper').hidden=feed!=='direct'||next!=='ready'
  start.hidden=next!=='ready'
  done.hidden=next!=='recording'
  $('ldCancel').disabled=next==='saving'
  if(next==='ready')meter(0,0)
 }
 function stopPlayer(){try{player?.pauseVideo()}catch{}}
 function fail(e){
  if(!live())return
  stopPlayer();capture?.cancel();capture=null;controller?.abort()
  clearTimeout(finishTimer)
  const text=e?.name==='NotAllowedError'?'Tab sharing was canceled. Choose a tab with audio when ready.':e?.message||'The recording could not start.'
  setPhase('ready',text)
 }
 async function storeTake(input:LinkCapture){
  if(!live())return
  if(saved&&!confirm('Replace the saved take for this link? The open arrangement keeps its current audio.')){close();return}
  setPhase('saving','Saving to '+crate.name+'…')
  const row=await linkStore.save(crate,track,{...input,title:track.title})
  if(!live())return
  close()
  if(row.session)notify('Storage full. This take will last until you close the tab.',6500)
  try{if(afterSave)await afterSave(row);else await useLinkedTrack(crate,track,row,action)}catch(e){notify(e.message,6000)}
 }
 async function finish(){
  if(!live()||!capture||!['armed','recording'].includes(phase))return
  clearTimeout(finishTimer);stopPlayer()
  setPhase('saving','Preparing your take…')
  try{
   const take=await capture.stop()
   if(!live())return
   const offset=feed==='player'&&seenPlay?track.start:null
   const pcm=take.video?take.pcm:trimLinkTake(take.pcm)
   const file=new Blob([encodeWav(pcm)],{type:'audio/wav'})
   if(include.checked&&!take.video)notify('Saved audio only. This browser could not retain video.',5200)
   capture=null
   await storeTake({file,videoFile:take.video,duration:pcm.length/44100,offset})
  }catch(e){fail(e)}
 }
 function begin(){
  if(!live()||phase!=='armed'||!capture)return
  try{
   capture.start()
   setPhase('recording',feed==='player'?'Sampling the studio player. Stop at any point or let the track finish.':'Play the selected YouTube tab. Stop sharing when the passage ends.')
  }catch(e){fail(e)}
 }
 function embed(){
  const token=seq
  const frame=document.createElement('iframe')
  frame.src=crateEmbed(track,location.origin)
  frame.title='YouTube · '+track.title
  frame.referrerPolicy='strict-origin-when-cross-origin'
  frame.allow='autoplay; encrypted-media; picture-in-picture; fullscreen'
  frame.allowFullscreen=true
  picture.append(frame)
  const current=()=>live()&&token===seq
  const blocked=()=>{if(current()&&phase==='ready')message.textContent='If the player cannot open this video, choose YouTube tab above.'}
  youtubeApi().then(YT=>{
   if(!current())return
   player=new YT.Player(frame,{events:{
    onReady:e=>{
     if(!current())return
     const title=crateLabel(e.target.getVideoData?.().title)
     if(title&&!track.custom&&title!==track.title){track.title=title;$('ldName').textContent=title;saveCrates()}
    },
    onError:()=>{
     if(!current())return
     if(phase==='armed'||phase==='recording')fail(Error('Player unavailable. Choose YouTube tab for signed-in playback.'))
     else blocked()
    },
    onStateChange:e=>{
     if(!current())return
     if(e.data===1&&phase==='recording'){seenPlay=true;clearTimeout(finishTimer);message.textContent='Sampling the studio player. Stop at any point or let the track finish.'}
     if(e.data===0&&phase==='recording'&&seenPlay)void finish()
    },
    onAutoplayBlocked:()=>{if(current()&&phase==='recording')message.textContent='Press Play in the video to begin sampling.'}
   }})
  }).catch(blocked)
 }
 function choose(source:string){
  controller?.abort();controller=null
  resetPlayer()
  feed=source;seenPlay=false;include.checked=false
  setPhase('ready')
  for(const b of switches)b.setAttribute('aria-pressed',String(b.dataset.feed===feed))
  const direct=feed==='direct',external=feed==='external'
  picture.hidden=direct
  $('ldVideoText').textContent=direct?'Include video for analysis':'Save video of the entire selected tab for analysis'
  if(external){
   picture.innerHTML=`<a href="${esc(crateLink(track))}" target="_blank" rel="noopener noreferrer" class="ldLink">${track.thumb?'<img src="'+esc(track.thumb)+'" alt="">':''}<span>Open track on YouTube</span>${svg('ExternalLink',17)}</a>`
   guide.textContent='Open the track and pause at your cue. Choose Share YouTube tab, select that tab with audio enabled, then press Play on YouTube. Stop sharing to finish.'
   start.textContent='Share YouTube tab'
  }else if(direct){
   guide.textContent='Import the full recording with yt-dlp and FFmpeg on this Mac.'+(track.start?' The link cue stays at '+timecode(track.start,0)+'.':'')
   start.textContent='Import track'
  }else{
   embed()
   guide.textContent='Choose this Sample Sniffer tab with tab audio enabled. Playback starts at '+timecode(track.start,0)+'. For signed-in playback, choose YouTube tab above.'
   start.textContent='Share studio tab'
  }
 }
 switches.forEach(b=>b.onclick=()=>choose(b.dataset.feed))
 async function startInput(){
  if(!live()||phase!=='ready')return
  const same=feed==='player',direct=feed==='direct'
  if(direct){
   setPhase('import','Reading the public track on this Mac…')
   const task=controller=new AbortController()
   try{
    const result=await directLinkMedia(track,include.checked,task.signal)
    if(!task.signal.aborted&&live())await storeTake(result)
   }catch(e){if(!task.signal.aborted)fail(e)}
   return
  }
  setPhase('opening','Choose the tab and enable tab audio.')
  if(same)stopPlayer()
  try{
   capture=await openTabCapture({preferCurrentTab:same,video:include.checked,signal:abort.signal,onMeter:meter,onEnd:finish})
   if(!live()){capture.cancel();return}
   if(same&&hasHandle&&capture.handle&&capture.handle!==linkDeckId)throw Error('Choose this Sample Sniffer tab, or switch to YouTube tab for an external player.')
   if(include.checked&&!capture.video)throw Error('This browser cannot record video. Uncheck video to sample audio.')
   seenPlay=false
   setPhase('armed',same?'Press Play in the video if playback does not begin.':'Start playback on YouTube.')
   // Arm the audio thread before playback so we keep the first transient.
   begin()
   if(!same||phase!=='recording')return
   if(!player?.playVideo){message.textContent='Press Play in the embedded video to sample it.';return}
   player.seekTo?.(track.start,true);player.playVideo()
   if(player.getPlayerState?.()===1)seenPlay=true
   else finishTimer=window.setTimeout(()=>{if(phase==='recording'&&!seenPlay)message.textContent='Press Play in the video to start the track.'},2800)
  }catch(e){fail(e)}
 }
 done.onclick=finish
 start.onclick=startInput
 choose(initial)
 if(autoImport&&initial==='direct')void startInput()
}

