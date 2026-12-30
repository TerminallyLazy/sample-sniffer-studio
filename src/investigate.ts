// A saved crate take may have a separate video for frame inspection.
const studioVideos=new WeakMap<Float32Array,File>()
const videoFor=(a:AudioAsset)=>studioVideos.get(a.pcm)||studioFiles.get(a.pcm)
const studioFiles=new WeakMap<Float32Array,File>()
function bindStudioFile(a:AudioAsset,file:File){studioFiles.set(a.pcm,file)}
function studioAsset(key:string){return key==='target'?p.target:key==='rebuild'?undefined:getAsset(key)}
function hasStudioVideo(key:string){
 const a=studioAsset(key),file=a&&videoFor(a)
 return !!file&&(file.type.startsWith('video/')||/\.(mp4|mov|webm|m4v|mkv)$/i.test(file.name))
}
async function studioStills(file:File,start:number,duration:number){
 const video=document.createElement('video'),canvas=document.createElement('canvas')
 const url=URL.createObjectURL(file)
 video.muted=true;video.playsInline=true;video.preload='auto'
 function frameReady(type,action){
  return new Promise<void>((resolve,reject)=>{
   const finish=(failed=false)=>{
    clearTimeout(t);video.removeEventListener(type,ok);video.removeEventListener('error',no)
    failed?reject(Error('Could not read this video. Try an audio-only window.')):resolve()
   }
   const ok=()=>finish(),no=()=>finish(true),t=setTimeout(no,5500)
   video.addEventListener(type,ok);video.addEventListener('error',no)
   try{action()}catch{no()}
  })
 }
 try{
  await frameReady('loadeddata',()=>{video.src=url})
  // Some MediaRecorder WebMs initially advertise unbounded duration.
  if(!Number.isFinite(video.duration))await frameReady('seeked',()=>{video.currentTime=1e7})
  const scale=Math.min(1,480/Math.max(video.videoWidth,video.videoHeight))
  if(!video.videoWidth||!video.videoHeight)throw Error('No video track was found.')
  canvas.width=Math.max(1,Math.round(scale*video.videoWidth));canvas.height=Math.max(1,Math.round(scale*video.videoHeight))
  const g=canvas.getContext('2d'),stills=[],count=clamp(Math.ceil(duration*2),1,4)
  for(let i=0;i<count;i++){
   const time=start+duration*(i+.5)/count
   if(time>=video.duration)break
   await frameReady('seeked',()=>{video.currentTime=time})
   g.drawImage(video,0,0,canvas.width,canvas.height)
   stills.push({time:video.currentTime,data:canvas.toDataURL('image/jpeg',.8).split(',')[1]})
  }
  if(!stills.length)throw Error('This window is outside the video track.')
  return stills
 }finally{video.pause();video.removeAttribute('src');video.load();URL.revokeObjectURL(url)}
}
async function investigationMedia({asset,start,duration,frames=false,band='full',layer=undefined}){
 const a=studioAsset(asset)
 if(!a&&asset!=='rebuild')throw Error('Recording not found.')
 if(!Number.isFinite(start)||start<0||!Number.isFinite(duration)||duration<=0||duration>12)throw Error('Choose up to 12 seconds inside the recording.')
 const end=Math.min(a?secs(a):projectEnd(),start+duration)
 if(frame(end)<=frame(start))throw Error('Window starts after this recording ends.')
 if(layer&&(asset!=='target'||band!=='full'||frames))throw Error('Choose a target layer without filters or frames.')
 const pcm=layer?await hearStemLayer(a,trackClues.get(a.pcm)?.catalog,layer,frame(start),frame(end),new AbortController().signal):
   a?a.pcm.subarray(frame(start),frame(end)):renderMix(assets(),p.slices,p.clips,start,end)
 const spectrum=typeof forensics==='undefined'?undefined:forensics.inspect(pcm)
 const filtered=band==='full'?pcm:forensics.isolate(pcm,band),wav=toB64(encodeWav(filtered))
 let stills=[],videoNotice=''
 if(frames){
  if(!hasStudioVideo(asset))videoNotice='No video is attached. Only audio and a signal chart are available.'
  else try{stills=await studioStills(videoFor(a),start,end-start)}
  catch{videoNotice='Video frames could not be decoded. The audio window is still available.'}
 }
 return Object.defineProperty({start,duration:end-start,wav,stills,spectrum,videoNotice}, 'pcm', {value:filtered})
}

type TrackChoice={asset?:AudioAsset,file?:File,url?:string,title:string,linked?:LinkRow}
const trackName=(file:File)=>file.name.replace(/\.[a-z0-9]+$/i,'')
let investigationStatus='',investigationTarget=null
function investigationBar(){
 const hosted=reviewSession?.investigation&&!reviewSession.stopping
 const note=hosted&&reviewSession.activity?caseState(reviewSession).line:investigationTarget===p&&investigationStatus
 const ab=$('tryCompare')
 if(typeof syncWorkspaceControls==='function')syncWorkspaceControls()
 ab.hidden=!!story||lastInvestigationAB?.project!==p
 const line=$('investigationStatus')
 line.hidden=!hosted||!note||!!story;line.textContent=note||'';line.title=note||''
 $('evidenceCount').hidden=!!hosted
}
function indicateInvestigation(line){
 investigationStatus=line;investigationTarget=p;investigationBar()
}
function drawTrial(compare){
 const lane=beatPlate.querySelector('.glassLane')
 lane.querySelectorAll('.trial').forEach(el=>el.remove())
 if(!compare?.edits)return
 const slices=p.slices.slice(),out=proposalList(compare.edits,slices)
 for(const c of out){
  const original=p.clips.find(x=>x.id===c.id)
  if(original&&!compare.edits.some(e=>e.clip===c.id))continue
  const b=document.createElement('i')
  b.className='trial';b.style.left=pct(c.at/traceSpan);b.style.width=pct(clipDuration(slices,c)/traceSpan)
  lane.appendChild(b)
  if(!reduced.matches&&original)b.animate([{transform:'translateX('+((original.at-c.at)/traceSpan*lane.clientWidth)+'px)'},{transform:'none'}],{duration:550,easing:'ease-out'})
  setTimeout(()=>b.remove(),7000)
 }
}
window.addEventListener('studio-investigation',(e:any)=>{
 const {kind,message:line,comparison}=e.detail
 indicateInvestigation(kind==='end'?'':line)
 if(comparison&&isMap())try{drawTrial(comparison)}catch{}
 if(kind==='end')drawTrial(null)
})
window.addEventListener('studio-bridge',(e:any)=>{
 if(studioBridge.codexRunning)indicateInvestigation(e.detail.message.slice(0,180))
})
async function launchInvestigation(directions='',credits=false,resuming=false,search=null,catalog=false,limitMinutes=analysisDefaults.limitMinutes,autoSources=studioBridge.browser||!!p.target.youtube&&analysisDefaults.autoSources,chat=false){
 if(!studioBridge.codexAvailable&&!studioBridge.browser)return notify('This edition supports local analysis only.')
 if(studioBridge.codexRunning||reviewSession||busy||typeof runActive==='function'&&runActive())return
 if(chat&&!canOfferChatReview())return notify('Open the ChatGPT Site to request a review.')
 const project=p,target=project.target,pcm=target.pcm
 let run,offer=false
 const current=()=>p===project&&p.target===target&&target.pcm===pcm&&(!run||studioRun===run&&run.mode!=='stopped')
 let unchanged=()=>true
 const resume=()=>{
   if(!current()||busy||story||studioBridge.codexRunning||reviewSession)return
   if(!unchanged()){
    if(typeof studioRun!=='undefined'){studioRun.resume=null;addRunStep('Project changed · start a new analysis')}
    return notify('The project changed. Choose Analyze to review the new version.')
   }
   return launchInvestigation(directions,credits,true,search,catalog,analysisDefaults.limitMinutes,autoSources,chat)
 }
 const restore=chat?browserModels.prepareChat():null
 try{
  if(typeof beginStudioRun==='function')beginStudioRun(false,resuming)
  if(linkIndex.problem)syncSourceLinks(true)
  if(typeof studioRun!=='undefined')run=studioRun
  // Automatic lookup checks only specific leads. A broad crate search
  // remains a separate, explicit choice on every run.
  const resolve=credits&&autoSources
  const options={credits,search,limitMinutes,autoSources:resolve}
  const task=studioBridge.browser?studioBridge.runBrowser(directions,options):studioBridge.runCodex(directions,catalog&&!resolve,options)
  if(page==='rack')paintRack()
  const report=await task
  if(!current())return
  if(report)saveInvestigationFinding({id:id(),note:(typeof studioRun==='undefined'?'Codex':studioRun.model)+' report',reason:report,confidence:studioBridge.browser?'Measurements':'Agent assessment',urls:studioBridge.browser?[]:Array.from(new Set(report.match(/https:\/\/[^\s<>"\])]+/g)||[])).slice(0,12)})
  if(typeof endStudioRun==='function'){
   while(linkIndex.pending&&current()){
    studioRun.mode='finishing'
    addRunStep('Report received · checking source links')
    await linkIndex.done
   }
   if(!current())return
   if(report&&run.model==='Astra'&&!linkIndex.problem&&!linkIndex.partial)run.report={text:report,map:lastTrace}
   const catalog=trackClues.get(p.target.pcm)?.catalog
   const summary=p.refs.length||catalog?.candidates.length?linkCountText()+(linkIndex.partial?' · partial scan':''):
    p.credits?.length?p.credits.length+' cited · audio needed':catalog?.status==='complete'?catalog.searched.toLocaleString()+' fingerprints checked · No close alignment':
    catalog?.status==='error'?'Fingerprint scan unavailable':'No source recording linked'
   const final=linkIndex.problem?'Report in Evidence · '+linkIndex.problem:summary+' · '+(report?'Report in Evidence':'Review the activity')
   endStudioRun('complete',final)
   // A ChatGPT request is per investigation. Only a completed, current
   // browser report may open the next confirmation. It never starts sharing.
   offer=chat&&!!report?.trim()&&!linkIndex.problem&&!linkIndex.partial&&sameLinkAudio(linkIndex,project)&&
    catalog?.status!=='error'&&!trackClues.get(pcm)?.error
  }
  indicateInvestigation('Analysis complete')
 }catch(err){
  if(!current())return
  const revision=()=>JSON.stringify([p.clips,p.slices,p.bpm,p.program,p.groove,p.range,p.target.name])
  const refs=[p.target,...p.refs],before=revision()
  unchanged=()=>refs.length===p.refs.length+1&&refs.every((a,i)=>a===(i?p.refs[i-1]:p.target))&&revision()===before
  const canceled=err.code==='CANCELED',offline=err.code==='COMPANION_OFFLINE'
  const line=studioBridge.browser?(canceled?'Analysis stopped':'Analysis stopped · '+err.message):canceled?'Codex stopped':offline?'Local results ready · Codex offline':'Codex stopped · '+err.message
  indicateInvestigation(line);sniffLog(line)
  if(typeof endStudioRun==='function')endStudioRun(canceled?'stopped':offline?'offline':'failed',line,canceled?null:resume)
  if(!studioBridge.browser&&!canceled&&!dialog.open)connectDialog(err,resume)
  else if(!canceled)notify(line,6000)
 }finally{restore?.();investigationBar();agentStatus();if(page==='rack')paintRack()}
 if(offer&&current()&&!busy&&!story&&!reviewSession&&!reviewBusy&&!studioBridge.codexRunning&&!linkIndex.pending)
  offerChatReview(directions,credits&&!browserOfflineRequest(directions))
}
const investigationLimits=[0,2,5,10,20,30,60,120]
const analysisDefaults={credits:true,autoSources:true,soundFolder:true,stemFission:true,limitMinutes:0}
try{
 const saved=JSON.parse(localStorage.getItem('sniffer.search.v1')||'{}')
 if(typeof saved.soundFolder==='boolean')analysisDefaults.soundFolder=saved.soundFolder
 if(typeof saved.stemFission==='boolean')analysisDefaults.stemFission=saved.stemFission
 if(typeof saved.autoSources==='boolean')analysisDefaults.autoSources=saved.autoSources
 if(typeof saved.credits==='boolean')analysisDefaults.credits=saved.credits
 if(investigationLimits.includes(saved.limitMinutes))analysisDefaults.limitMinutes=saved.limitMinutes
}catch{}
function saveAnalysisDefaults(credits,limitMinutes){
 // The broad crate and manual catalog options remain per-run.
 analysisDefaults.credits=credits
 if(investigationLimits.includes(limitMinutes)&&analysisDefaults.limitMinutes!==limitMinutes){
  analysisDefaults.limitMinutes=limitMinutes
  linkIndex.configureLimit?.()
 }
 syncWorkspaceControls()
 try{localStorage.setItem('sniffer.search.v1',JSON.stringify(analysisDefaults))}catch{}
}
function analysisLimitField(){
 const options=investigationLimits.map(n=>'<option value="'+n+'" '+(n===analysisDefaults.limitMinutes?'selected':'')+'>'+(n?n+' minutes':'No time limit')+'</option>')
 return '<label class="analysisLimit">Analysis time limit<select id="analysisLimit">'+options.join('')+'</select></label>'
}
async function analyzeCrateItem(item:TrackChoice,direction='',quick=false){
 if(typeof runActive==='function'&&runActive()&&studioRun.mode==='finishing')return notify('Finishing the current source comparison.')
 if(studioBridge.codexRunning)return direction?notify('Stop the current investigation before sending another.'):studioBridge.cancelCodex()
 if(reviewSession)return agentDialog()
 if(busy||reviewBusy||story)return notify('Finish the current analysis or breakdown first.')
 if(item.asset&&!item.asset.pcm.length)return chooseStudioTrack('song')
 if(!item.asset&&!item.file){
  const entry=item.url&&parseCrateLink(item.url)
  const track=entry&&crateView().tracks.find(t=>t.id===entry.id&&t.start===entry.start)
  if(track)return linkedTrackAction(track,'analyze')
  return notify('Select a track in Crates to start sampling.')
 }
 const project=p,here=item.asset===p.target
 const fileFor=(a:AudioAsset)=>a&&studioFiles.get(a.pcm)
 const choices:TrackChoice[]=here?p.refs.map(asset=>({asset,title:asset.name})):[]
 const already=new Set([item.file||fileFor(item.asset),...choices.map(c=>fileFor(c.asset))])
 const sameFile=(f:File)=>Array.from(already).some(a=>a&&a.name===f.name&&a.size===f.size&&a.lastModified===f.lastModified)
 const agent=studioBridge.codexAvailable||studioBridge.browser
 if(quick&&here&&agent&&!(studioBridge.browser&&browserModels.mustChoose())){
  if(studioBridge.codexRunning||story||dialog.open)return
  audio()
  const start=()=>launchInvestigation('',analysisDefaults.credits)
  if(!p.refs.length&&!p.backing?.length&&!p.clips.length&&!dirty)return runAnalysis(p.target,[],null,start)
  return start()
 }
 const [{found,unavailable}]=await Promise.all([studioLibraryChoices(),sourceFolder.ready(),titleLibrary.ready,soundCatalog.ready])
 if(p!==project||busy||reviewSession||reviewBusy)return
 const loaded=(videoId:string)=>item.asset?.youtube?.id===videoId||item.linked?.videoId===videoId||here&&p.refs.some(a=>a.youtube?.id===videoId)
 for(const choice of found){
  if(sameFile(choice.file)||choice.linked&&loaded(choice.linked.videoId))continue
  choices.push(choice);already.add(choice.file)
 }
 const eligible=new Set(choices.filter(c=>c.file))
 const excluded=new Set<TrackChoice>()
 const linkedSong=!!(item.asset?.youtube||item.linked)
 const canReset=here&&(p.refs.length||p.backing?.length||p.clips.length||p.credits?.length||dirty)
 const offerReset=canReset||here&&(hasResearch(p)||sourceEvents.has(p.target.pcm))
 openDialog('Analyze track',`<div class="inspectTrack">
  ${agent&&typeof analysisEngineField==='function'?analysisEngineField(true):''}
  <label>Artist and song title<input id="inspectName" type="text" maxlength="180" value="${esc(item.title)}"></label>
  ${agent?'<label><textarea aria-label="Ask Astra" aria-describedby="linkedHint" rows="2" maxlength="1200" id="producerRequest" placeholder="Ask Astra or paste a YouTube reference link…">'+esc(direction)+'</textarea></label><span id="analysisRequestSize" hidden>MiniLM · 25 MB on first question</span><div id="linkedHint" role="status" hidden>'+svg('CirclePlay',16)+'<span id="linkedCount"></span></div>':''}
  ${offerReset?'<label class="freshCase"><input type="checkbox" id="freshCase"> Start fresh with this song</label><p id="freshHint" hidden>Resets searches, references, credits, arrangement and pads. Crates stay intact.</p>':''}
  <details class="optionalRefs"><summary>${agent?'Pinned references':'References'} <span id="chosenCount"></span></summary>
  <div id="inspectRefs"></div>
  <label class="btn compact">${svg('FolderPlus',15)} Add files<input id="inspectFiles" hidden type="file" multiple accept="audio/*,video/*"></label></details>
  ${analysisSoundInfo(item.asset?.youtube?.id||item.linked?.videoId)}
  ${sourceFolder.connected?soundSearchField():''}
  ${agent?`<div class="agentConsent">
  ${eligible.size||unavailable?`<label class="catalogChoice"><input type="checkbox" id="autoCrate">Search Crates this time · ${eligible.size}</label>`:''}
  <label class="catalogChoice"><input type="checkbox" id="onlineSources" ${analysisDefaults.credits?'checked':''}><span id="analysisOnlineName">Search credits</span></label>
  <label class="catalogChoice"><input type="checkbox" id="lookupSources" ${linkedSong&&analysisDefaults.autoSources?'checked':''}><span id="analysisOriginalName">Find original recordings${linkedSong?'':' this time'}</span></label>
  <p id="lookupHint">Checks saved takes and public catalogs. Trace requires a direct audio match.</p>
  <div id="browserScanOptions" hidden>
   <label class="catalogChoice"><input id="analysisStem" type="checkbox" ${analysisDefaults.stemFission?'checked':''}>Stem Fission</label>
   <span id="analysisModelState"></span>
  </div>
  ${analysisLimitField()}
  <details id="macOptions"><summary>Audio access &amp; Mac helper</summary><p>Astra receives short audio clips and charts, including stereo and quieter layers. Choose Local scan to keep audio on this device.</p><p>The Mac helper imports up to 16 YouTube references per analysis. ${studioBridge.hosted?'<a class="helperUpdate" download href="/Connect-Sample-Sniffer.zip">Download Mac helper</a>':''}</p>
  <label class="catalogChoice" id="catalogChoice"><input type="checkbox" id="catalogSources">Search open audio catalogs</label></details></div>`:'<p>Open the Mac studio for Astra.</p>'}
  <div class="dialogActions">
   <div class="localSoundActions">
    <button class="btn" id="findLocal">${svg('AudioLines',16)}Local scan</button>
    ${typeof publicJukebox!=='undefined'&&publicJukebox.enabled?`<button type="button" id="localOptions" aria-label="Local scan options" title="Local scan options" aria-controls="verifyLocal" aria-expanded="false">${svg('ChevronDown',15)}</button>
    <button type="button" id="verifyLocal" hidden><strong>Scan &amp; verify</strong><small>Compare leads with Library of Congress audio. Your song stays on this device.</small></button>`:''}
   </div>
   ${agent?'<button class="btn primary" id="findAgent">Analyze with Astra</button>':''}</div>
 </div>`)
 const rows=$('inspectRefs')
 const append=(c,i,checked)=>{
  rows.insertAdjacentHTML('beforeend','<label><input type="checkbox" value="'+i+'" '+(checked?'checked':'')+'><span>'+esc(c.title)+(c.linked?' · YouTube take':'')+'</span></label>')
 }
 choices.forEach((c,i)=>append(c,i,!!c.asset))
 const count=()=>{
  const n=rows.querySelectorAll('input:checked').length
  if($('chosenCount'))$('chosenCount').textContent=n?String(n):''
 }
 rows.onchange=e=>{
  const choice=choices[+e.target.value]
  if(choice)e.target.checked?excluded.delete(choice):excluded.add(choice)
  count()
 }
 count()
 $('inspectFiles').onchange=e=>{
  for(const file of e.target.files){
   if(sameFile(file)){const i=choices.findIndex(c=>c.file===file||c.file&&c.file.name===file.name&&c.file.size===file.size);if(i>=0)rows.querySelector('[value="'+i+'"]').checked=true;continue}
   already.add(file);const c={file,title:trackName(file)};append(c,choices.length,true);choices.push(c)
  }
  e.target.value='';count()
 }
 const onlineBox=$('onlineSources')
 const crateBox=$('autoCrate'),freshBox=$('freshCase'),limit=$('analysisLimit'),request=$('producerRequest')
 const forChat=()=>typeof chatInvestigatorSelected==='function'&&chatInvestigatorSelected()
 const browserScan=()=>studioBridge.browser||forChat()
 if(freshBox)freshBox.onchange=()=>{
  const fresh=freshBox.checked
  $('freshHint').hidden=!fresh
  dialog.querySelector('.optionalRefs').hidden=fresh
  if(crateBox){crateBox.disabled=fresh;if(fresh)crateBox.checked=false}
 }
 bindSoundSearch()
 if(agent){
  const lookup=$('lookupSources')
  const syncLookup=()=>{
   if(!lookup)return
   if(browserScan()){
    lookup.disabled=!onlineBox.checked
    $('lookupHint').hidden=true
    $('catalogChoice').hidden=true
    return
   }
   lookup.disabled=!onlineBox.checked
   $('lookupHint').hidden=!onlineBox.checked||!lookup.checked
   $('catalogChoice').hidden=onlineBox.checked&&lookup.checked
  }
  if(typeof bindAnalysisEngine==='function')bindAnalysisEngine({linkedSong,syncLookup,lookup,request,onlineBox})
  syncLookup()
  limit.onchange=onlineBox.onchange=()=>{
   syncLookup()
   saveAnalysisDefaults(onlineBox.checked,+limit.value)
  }
  if(lookup)lookup.onchange=()=>{
   if(linkedSong||browserScan())analysisDefaults.autoSources=lookup.checked
   syncLookup()
   saveAnalysisDefaults(onlineBox.checked,+limit.value)
  }
  request.oninput=()=>{
   const {links,problem}=astraLinks(request.value||'')
   const n=links.filter(t=>t.id!==(item.asset?.youtube?.id||item.linked?.videoId)).length
   request.setCustomValidity(problem||browserScan()&&links.length&&'Choose an audio file or saved take for a browser comparison.'||'')
   $('linkedHint').hidden=!links.length&&!problem
   $('linkedHint').dataset.invalid=String(!!problem)
   $('linkedCount').textContent=problem||(browserScan()?'Use an audio file or a saved take for a browser comparison.':!n?'This video is already the song.':n===1?'Astra will load this video as a reference.':'Astra will load '+n+' videos as references.')
  }
  request.oninput()
 }
 const submit=async(useAgent:boolean,checkArchive=false)=>{
  if(p!==project||busy||story||reviewSession||reviewBusy||studioBridge.codexRunning)return dialog.close()
  const directions=request?.value.trim()||'',online=!!onlineBox?.checked
  const chat=useAgent&&forChat()
  if(useAgent&&(astraLinks(directions).problem||browserScan()&&astraLinks(directions).links.length)){request.oninput();request.reportValidity();return}
  if(studioBridge.browser)browserModels.acknowledge()
  const catalog=!browserScan()&&!!$('catalogSources')?.checked,resolve=!!$('lookupSources')?.checked
  const fresh=!!freshBox?.checked
  const name=$('inspectName').value.trim()||item.title
  const refs=fresh?[]:Array.from(rows.querySelectorAll('input:checked'),(x:any)=>choices[+x.value])
  const auto=!fresh&&!!crateBox?.checked
  const search=useAgent&&auto&&(eligible.size||unavailable)?{choices:[...eligible].filter(c=>!refs.includes(c)&&!excluded.has(c)),unavailable}:null
  const start=()=>{
   saveAnalysisDefaults(online,+limit.value)
   return launchInvestigation(directions,online,false,search,catalog,analysisDefaults.limitMinutes,resolve,chat)
  }
  if(refs.length>128){$('inspectName').setCustomValidity('Choose 128 or fewer recordings.');$('inspectName').reportValidity();return}
  $('inspectName').setCustomValidity('')
  const unchanged=!fresh&&here&&refs.length===p.refs.length&&refs.every((c,i)=>c.asset===p.refs[i])
  const local=()=>scanLocalSound(analysisDefaults.soundFolder,false,checkArchive)
  audio()
  if(unchanged&&!useAgent&&canReset&&p.clips.length){
   p.target.name=name;return local()
  }
  if(unchanged&&useAgent&&canReset){
   dialog.close();p.target.name=name;selectDevice('sniff');render();return start()
  }
  if(here&&(p.refs.length||p.clips.length||dirty)&&refs.length>p.refs.length&&p.refs.every((a,i)=>refs[i].asset===a)){
   dialog.close()
   const seq=newWork(),extra=[]
   try{
    let total=assets().reduce((n,a)=>n+secs(a),0)
    for(const choice of refs.slice(p.refs.length)){
     const a=choice.linked?await decodeLinkRow(choice.linked,choice.title):await decode(choice.file)
     if(seq!==generation||project!==p)return
     if(!backingFor(a))total+=secs(a)
     if(total>projectAudioSeconds)throw Error('Choose less than 60 minutes of combined audio.')
     extra.push(a)
    }
    if(assets().length+extra.filter(a=>!backingFor(a)).length>129)throw Error('Choose up to 128 references.')
    finishWork();p.target.name=name;attachReferences(extra)
    render()
    if(useAgent)return start()
    return local()
   }catch(err){if(seq===generation)cancelWork(err.message)}
   return
  }
  replaceAfterCheck(async()=>{
   if(useAgent)selectDevice('sniff');else switchPage('map')
   const seq=newWork()
   try{
    const a=item.asset||(item.linked?await decodeLinkRow(item.linked,item.title):await decode(item.file))
    if(seq!==generation)return
    const target={...a,name},sources=[]
    let total=secs(target)
    for(const choice of refs){
     const ref=choice.asset||(choice.linked?await decodeLinkRow(choice.linked,choice.title):await decode(choice.file))
     if(seq!==generation)return
     total+=secs(ref);if(total>projectAudioSeconds)throw Error('Choose less than 60 minutes of combined audio.')
     sources.push(ref)
    }
    finishWork()
    runAnalysis(target,sources,null,useAgent?start:local,fresh)
   }catch(err){if(seq===generation)cancelWork(err.name==='EncodingError'?'Audio could not be decoded. Try a compatible MP4, WAV or MP3.':err.message)}
  })
 }
 $('findLocal').onclick=()=>submit(false)
 const options=$('localOptions'),verify=$('verifyLocal')
 if(options&&verify){
  const toggle=visible=>{
   options.setAttribute('aria-expanded',String(visible))
   verify.hidden=!visible
  }
  options.onclick=()=>toggle(verify.hidden)
  options.onkeydown=e=>{
   if(e.key==='ArrowDown'||e.key==='ArrowUp'){
    e.preventDefault();toggle(true);verify.focus()
   }
  }
  const group=options.parentElement
  group.onfocusout=e=>{if(!group.contains(e.relatedTarget as Node))toggle(false)}
  group.onkeydown=e=>{
   if(e.key==='Escape'&&!verify.hidden){
    e.preventDefault();e.stopPropagation();toggle(false);options.focus()
   }
  }
  verify.onclick=()=>{toggle(false);void submit(false,true)}
 }
 if(agent){
  $('findAgent').onclick=()=>submit(true)
  $('producerRequest').onkeydown=e=>{if(e.key==='Enter'&&(e.metaKey||e.ctrlKey)){e.preventDefault();submit(true)}}
 }
}
$('analyzeTrack').onclick=()=>analyzeCrateItem({asset:p.target,title:p.target.name},'',true)
$('analysisOptions').onclick=()=>analyzeCrateItem({asset:p.target,title:p.target.name})
$('tryCompare').onclick=playInvestigationAB
