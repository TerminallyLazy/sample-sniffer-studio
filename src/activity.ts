// One screen director for in-app work and the optional external review.
// It follows completed studio operations, never an estimated model timeline.
type StudioScene={view:string,asset?:string,clip?:string,live?:boolean,frame?:MotionFrame,pane?:string,device?:string}
function sceneForTool(name,args,result):StudioScene|null{
 if(result?.ok===false)return null
 if(name==='workspace'){
  const t=args.target||''
  if(args.action==='trace'&&t!=='studio')return {view:'trace',clip:t.startsWith('clip:')?t.slice(5):p.clips.some(c=>c.id===t)?t:undefined}
  if(args.action==='rack')return {view:'rack',device:({pad:'pads',drum:'drums'}[t.split(':')[0]]||t.split(':')[0])}
  if(['tile','focus','trace','mix','pad'].includes(args.action))return {view:'studio',pane:args.action==='pad'?'sampler':args.action==='mix'?'output':args.action==='focus'?t:'arrangement'}
 }
 if(name==='transport'){
  if(args.action==='select'||args.action==='audition')return {view:'trace',clip:args.clip}
  if(args.action==='play'||args.action==='mode'){
   const mode=args.mode||result?.mode
   if(mode==='rebuild')return {view:'studio',pane:'arrangement'}
   if(mode==='source')return {view:'trace',clip:result?.selected}
   if(mode==='target')return {view:'sniff'}
  }
 }
 if(['listen_layer','search_by_sound','update_sound_search'].includes(name))return {view:'sniff'}
 if(name==='resolve_sources')return {view:result?.added?'trace':'sniff'}
 if(name==='review_sources')return {view:'trace'}
 if(name==='trace_sources'){
  if(result?.crateSearch&&!result.crateSearch.finished||!p.refs.length&&!p.credits?.length)return {view:'sniff'}
  return {view:'trace'}
 }
 if(name==='listen_chop')return {view:'trace',clip:args.clip}
 if(name==='rank_candidates')return result?.results?.length?{view:'trace',live:true}:{view:'sniff'}
 if(name==='acquire_audio'||name==='import_youtube')return {view:'trace',asset:result?.asset}
 if(name==='unload_recordings')return args.scope==='sampler'?{view:'rack',device:'pads'}:args.scope==='arrange'?{view:'studio',pane:'arrangement'}:{view:'trace'}
 if(name==='discover_audio'||name==='find_fingerprint')return {view:'sniff'}
 if(name==='investigate_window')return args.asset==='target'?{view:'sniff'}:args.asset==='rebuild'?{view:'studio',pane:'arrangement'}:{view:'trace',live:true,asset:args.asset}
 if(name==='arrange'||name==='history'||name==='place_slice')return {view:'studio',pane:'arrangement'}
 if(name==='program_rack'){
  const moves=args.edits||[],e=moves.at(-1)
  return {view:'rack',device:e?.op==='step'?'grid':e?.op==='pattern'?(e.kit?'drums':'grid'):e?.op==='channel'?(e.param==='level'||e.param==='pan'?'mixer':'fx'):'pads'}
 }
 return null
}
function newStudioRun(project){
 return {project,mode:'idle',label:'',model:'Codex',line:'',started:0,ended:0,seen:0,events:[],scene:null,follow:true,traceAt:0,
  media:'',fault:'',crateSearch:null,resume:null,dismissed:false,sent:0,finished:[],reviews:new Map(),priorFindings:new Set(),manual:false,external:false}
}
let studioRun=newStudioRun(null),flowTimer=0,flowSceneTimer=0,flowPanel=false,flowName='',flowLayout=null
const runActive=()=>studioRun.project===p&&['connecting','importing','starting','running','recovering','finishing'].includes(studioRun.mode)
function isFollowingStudio(){return runActive()&&studioRun.follow}
function letStudioNavigate(args){
 return !runActive()||studioRun.follow||!['trace','focus','rack','tile'].includes(args.action)
}
function resetStudioActivity(){
 clearTimeout(flowSceneTimer);clearInterval(flowTimer)
 leaveActivityDock()
 studioRun=newStudioRun(p);flowName=''
 showActivityPanel(false)
 syncActivityControls()
}
function beginStudioRun(external=false,resuming=false){
 const prior=studioRun.project===p&&resuming?studioRun:null
 studioRun=prior||newStudioRun(p)
 if(!prior)studioRun.priorFindings=new Set(getInvestigationFindings())
 const web=!external&&typeof studioBridge!=='undefined'&&studioBridge.browser
 Object.assign(studioRun,{mode:external||web?'running':'connecting',started:prior?.started||Date.now(),ended:0,follow:true,
  external,manual:false,media:external||web?'':'checking',fault:'',resume:null,dismissed:false,model:external?'Agent':web?'Browser':'Codex',scene:{view:'sniff'}})
 if(!$('remote').hidden)floatAgent(false)
 sniffLog('')
 clearInterval(flowTimer)
 flowTimer=setInterval(refreshActivityTime,1000)
 addRunStep(external?'External review enabled':resuming?'Resuming from the last completed step':web?'Checking this recording':'Connecting to this Mac')
 focusStudioActivity()
}
function endStudioRun(mode,line,resume=null){
 if(studioRun.project!==p)return
 clearInterval(flowTimer);clearTimeout(flowSceneTimer)
 if(mode==='stopped'&&typeof sniffHead!=='undefined'&&sniffHead?.monitor)stopSniff()
 const follow=isFollowingStudio()
 Object.assign(studioRun,{mode,ended:Date.now(),resume,follow:false})
 if(mode==='complete'&&follow){
  studioRun.scene={view:p.refs.length||p.clips.length||p.credits?.length?'trace':'sniff'}
  // A source audition temporarily isolates one take. Finish on the full
  // comparison unless the producer has already taken over navigation.
  if(p.refs.length>1&&!studioRun.manual){
   mapSolo='';mapAsList=false;mapEditing=false;mapAxis=null;mapSelectedKey=''
  }
  if(!dialog.open&&!story&&!busy)focusStudioActivity()
 }
 addRunStep(line)
 refreshDisplays()
}
function setStudioFollow(enabled){
 if(!runActive())return
 clearTimeout(flowSceneTimer)
 studioRun.follow=enabled
 studioRun.manual=!enabled
 if(enabled){
  flowName='';studioRun.manual=false;showActivityPanel(false)
  if(!$('remote').hidden)floatAgent(false)
  if(typeof motionVoice!=='undefined'&&motionVoice)stopMotionAudio()
  focusStudioActivity()
 }
 syncActivityControls()
}
function addRunStep(line,scene=null){
 const r=studioRun
 if(!line||r.project!==p)return
 r.line=String(line).slice(0,240);r.seen=Date.now()
 if(scene?.live&&typeof lastMotionFrame==='function')scene.frame=lastMotionFrame()
 if(r.events[0]?.line!==r.line){
   r.events.unshift({line:r.line,at:r.seen,scene})
   r.events.length=Math.min(r.events.length,72)
 }
 if(scene){
  if(scene.view==='trace')r.traceAt=r.seen
  r.scene=scene
  if(isFollowingStudio()){
   clearTimeout(flowSceneTimer)
   flowSceneTimer=setTimeout(()=>{if(r===studioRun&&isFollowingStudio())focusStudioActivity()},95)
  }
 }
 syncActivityControls()
}
function studioCount(n:number,singular:string,plural=singular+'s'){
 return Number(n).toLocaleString()+' '+(n===1?singular:plural)
}
function runToolLine(name,args,result){
 const track=id=>id==='target'?p.target.name:id==='rebuild'?'Rebuild':p.refs.find(a=>a.id===id)?.name||'Reference'
 const at=t=>Number.isFinite(t)?' · '+timecode(t):''
 switch(name){
  case 'review_sources':return 'Listening notes · '+studioRun.reviews.size+' of '+traceData(p,getSourceLinks(p),linkIndex).sources
  case 'trace_sources':{
   const catalog=result.soundClues?.catalog
   if(!result.ready)return result.crateSearch&&!result.crateSearch.finished?(result.crateSearch.bySound?'Checking local audio · ':'Searching Crates · ')+result.crateSearch.checked+' / '+result.crateSearch.candidates:result.pendingSoundScan?'Checking repeats and acoustic fingerprints':'Checking the full target'
   const sources=studioCount(result.matchedReferences,'matched recording')
   if(catalog?.totalCandidates)return studioCount(catalog.totalCandidates,'fingerprint lead')+' · '+(result.matchedReferences?sources:'Evidence → Sound')
   if(!result.matchedReferences&&catalog?.landmarkProblem)return 'Sound peaks unavailable · See Evidence'
   if(!result.matchedReferences&&catalog?.status==='complete')return studioCount(catalog.searched,'fingerprint')+' checked · No close alignment'
   if(!result.matchedReferences&&catalog?.status==='error')return 'Fingerprint scan unavailable · See Evidence'
   return result.passageCount?studioCount(result.passageCount,'passage')+' · '+sources:'No passages matched'
  }
  case 'inspect_sound':return 'Inspecting '+({overview:'sound coverage',coverage:'recording coverage',leads:'fingerprint leads',cues:'matched passages',checks:'selection checks',repeats:'repeated phrases',collections:'collection coverage',playlists:'playlist entries',archive:'archive recordings',guide:'the Studio guide',sources:'song sources',tools:'installed tools',directory:'MusicBrainz credits',catalog:'AcoustID fingerprints'})[args.view]+(Number.isFinite(result.total)?' · '+result.total:'')
  case 'listen_layer':return 'Comparing '+({repeat:'repeat pair',under:'mix and quieter layer',left:'mix and left channel',right:'mix and right channel',side:'mix and stereo difference',vocals:'mix and estimated vocals',instrumental:'mix and backing'})[args.layer]+at(result.comparisons?.[0]?.start)
  case 'search_by_sound':return result.windowCheck?.problem||'Sound search'+at(args.start)+(result.windowCheck?.searched?' · '+studioCount(result.windowCheck.searched,'fingerprint'):' · Pending')
  case 'find_fingerprint':return result.added?'Found a fingerprint · Ready to compare':result.reason||result.status
  case 'update_sound_search':return !result.finished?'Updating sound search':result.changed?'Updated sound search · '+studioCount(result.searched,'fingerprint'):'Sound search up to date'
  case 'export_sound_map':return result.downloadRequested?'Requested download · '+result.filename:'Map download pending'
  case 'inspect_studio':return 'Inspected '+p.target.name+(p.clips.length?' · '+studioCount(p.clips.length,'cut'):'')
  case 'resolve_sources':{
   if(result.noLead)return 'Source lookup · '+result.noLead
   const fp=result.fingerprints
   const status=[result.finished?'Source lookup':'Checking sources']
   if(result.checked||!fp?.requests)status.push(result.checked+' tried',result.added+' attached')
   if(fp?.requests){
    if(!fp.finished)status.push('Looking up fingerprints')
    if(fp.searched)status.push(studioCount(fp.searched,'fingerprint')+' checked')
    if(fp.matched)status.push(studioCount(fp.matched,'sound lead'))
    if(fp.noPrint)status.push(studioCount(fp.noPrint,'fingerprint')+' unavailable')
    if(fp.errors)status.push('Partial lookup')
   }
   if(result.folderUnavailable)status.push('Reconnect source folder')
   return status.join(' · ')
  }
  case 'search_youtube':return result.problem||'YouTube · '+(result.results.length?studioCount(result.results.length,'link')+' in Evidence':'No links found')
  case 'discover_audio':return 'Searched for '+args.query
  case 'import_youtube':case 'acquire_audio':return 'Loaded '+result.name+' as a reference'
  case 'unload_recordings':return 'Unloaded '+args.assets.length+' from '+({studio:'studio',trace:'Sniff and Trace',sampler:'sampler and keys',arrange:'Arrange and mix'})[args.scope]+' · Crates unchanged'
  case 'investigate_window':return track(args.asset)+at(args.start)+' · '+(args.band||'full')+' band'+
    (result.stills?.length?' · '+studioCount(result.stills.length,'frame'):'')
  case 'rank_candidates':return 'Compared '+studioCount(result.results.length,'source')+at(args.start)
  case 'listen_chop':return 'Compared cut '+(p.clips.find(c=>c.id===args.clip)?.slice||args.clip)
  case 'place_slice':return 'Placed a cut from '+track(args.asset)+at(args.at)
  case 'arrange':return 'Adjusted '+studioCount(args.edits.length,'placement')
  case 'program_rack':return 'Programmed '+studioCount(args.edits.length,'instrument change')
  case 'record_finding':return args.confidence+' · '+args.note
  case 'history':return 'Undid a change'
  case 'workspace':{
   const t=args.target||''
   if(args.action==='trace'&&t.startsWith('clip:')){
    const cut=p.clips.find(c=>c.id===t.slice(5))
    return cut?'Tracing cut '+cut.slice+at(cut.at):'Tracing a cut'
   }
   if(args.action==='rack')return 'Instruments · '+(typeof rackNames!=='undefined'&&rackNames[sceneForTool(name,args,result)?.device]||t)
   return ({focus:'Viewing '+t,trace:'Tracing sources',tile:'Arranging views',pad:'Sampler · '+t})[args.action]||'Studio · '+args.action
  }
  default:return 'Transport · '+args.action
 }
}
function studioAction(cmd,result){
 const r=studioRun
 if(!runActive()||!result)return
 const {name,args}=cmd
 if(name==='trace_sources'&&result.crateSearch)r.crateSearch=result.crateSearch
 r.mode='running'
 const line=result.ok===false?(result.error||result.reason||'Action skipped') :runToolLine(name,args,result)
 if(result.ok!==false){
  r.sent++
  r.finished.push({tool:name,asset:result.asset||args.asset,at:args.start??args.at,duration:args.duration,clip:args.clip,step:line.slice(0,145)})
  if(r.finished.length>24)r.finished.shift()
 }
 const scene=sceneForTool(name,args,result)
 if(scene&&['place_slice','arrange','listen_chop'].includes(name))r.traceAt=Date.now()
 addRunStep(line,scene)
}
function investigationCheckpoint(project,offset=0){
 const links=getSourceLinks(project),r=studioRun
 return {sourceLinks:links.slice(offset,offset+64),sourceLinkCount:links.length,checkingCuts:linkIndex.pending,
   checkpoint:r.project===project?{target:project.target.id,completed:r.sent,recent:r.finished.slice(-14),
    findings:getInvestigationFindings().filter(f=>!r.priorFindings.has(f)).slice(0,6).map(f=>({note:f.note.slice(0,140),confidence:f.confidence,start:f.start})),
    following:r.follow}:null}
}
function leaveActivityDock(){
 document.body.classList.remove('activityDock','flowSplit')
 if(motionDesk.classList.contains('docked')){
  motionDesk.classList.remove('docked','wide')
  if(!motionDesk.hidden)hideMotion(false)
 }
 flowName=''
 if(flowLayout){const saved=flowLayout;flowLayout=null;restoreLayout(saved)}
}
function dockStudioTrace(scene:StudioScene,split=false){
 if(!p.target.pcm.length||busy||story||dialog.open)return
 if(!split){
  if(flowName||flowLayout||document.body.classList.contains('flowSplit'))leaveActivityDock()
  document.body.classList.add('activityDock')
  if(!isMap())switchPage('map')
 }
 document.body.classList.toggle('activityDock',!split)
 document.body.classList.toggle('flowSplit',split)
 motionDesk.classList.add('docked')
 if(scene.live)showLiveMotion(scene.frame)
 else motionFocus(scene.asset,scene.clip)
 arrangeMotion()
 if(motionDesk.hidden)leaveActivityDock()
 syncActivityControls()
}
function focusLinkedCut(clip,asset){
 const chosen=p.clips.find(c=>c.id===clip)
 if(chosen&&!busy&&!story)pick(chosen,false)
}
function openStudioTrace(asset?:string,clip?:string){
 if(!p.target.pcm.length)return chooseStudioTrack('song')
 if(runActive())setStudioFollow(false)
 showActivityPanel(false)
 if(!$('remote').hidden)floatAgent(false)
 stopMotionAudio()
 studioRun.dismissed=false;studioRun.manual=false
 if(!asset&&!clip&&!sourceMapOpen()){mapSolo='';mapEditing=false;mapAsList=false;mapAxis=null}
 dockStudioTrace({view:'trace',asset,clip})
}
function focusStudioActivity(scene:StudioScene=studioRun.scene){
 if(!scene||!p.target.pcm.length)return
 if(story||busy||drag||dialog.open||cratePanel.open||captureHits||moving){
  if(isFollowingStudio()&&studioRun.scene===scene){
   clearTimeout(flowSceneTimer)
   flowSceneTimer=setTimeout(()=>{if(isFollowingStudio()&&studioRun.scene===scene)focusStudioActivity(scene)},450)
  }
  return
 }
 if(scene.view==='trace')return dockStudioTrace(scene)
 const key=scene.view+':'+(scene.device||scene.pane||'')
 const split=innerWidth>=1260&&innerHeight>=635&&isFollowingStudio()&&Date.now()-studioRun.traceAt<15000&&
   !!p.refs.length&&(scene.view==='rack'||scene.view==='studio'||scene.view==='sniff')
 if(flowName===key&&document.body.classList.contains('flowSplit')===split)return
 leaveActivityDock()
 if(scene.view==='studio'){
  if(page!=='studio')switchPage('studio')
  flowLayout=captureLayout()
  if(split)dockStudioTrace({view:'trace'},true)
  tileDesk(scene.pane==='agent')
  if(scene.pane&&windowIDs.includes(scene.pane))openDesk($(scene.pane))
 }else{
  const target=scene.view==='sniff'?'sniff':scene.device
  if(page!=='rack'||device!==target)selectDevice(target)
  if(split)dockStudioTrace({view:'trace'},true)
 }
 flowName=key
}
function showActivityPanel(open){
 flowPanel=open
 $('runPanel').hidden=!open
 $('runHistory').setAttribute('aria-expanded',String(open))
 document.body.classList.toggle('flowPanel',open)
 if(open)paintActivityPanel()
}
function paintActivityPanel(){
 if(!flowPanel)return
 const links=getSourceLinks(p)
 $('runMonitor').hidden=!runActive()
 $('runListen').checked=typeof sniffMonitor!=='undefined'&&sniffMonitor
 $('runSources').innerHTML='<div><small>Target</small><b>'+esc(p.target.name)+'</b></div>'+p.refs.map((a,i)=>{
  const n=links.filter(x=>x.asset===a.id).length
  return '<button data-reference="'+i+'"><small>'+(n?'Source':'Candidate')+'</small><span>'+esc(a.name)+'</span><strong>'+(n?n+' linked':'Compare')+'</strong></button>'
 }).join('')
 $('runEvents').innerHTML=studioRun.events.map((e,i)=>{
  const tag=e.scene?'button':'div'
  return '<'+tag+(e.scene?' data-step="'+i+'"':'')+'><time>'+timecode(Math.max(0,(e.at-studioRun.started)/1000),0)+'</time><span>'+esc(e.line)+'</span></'+tag+'>'
 }).join('')
}
function refreshActivityTime(){
 const r=studioRun,now=Date.now()
 $('runClock').textContent=r.started&&r.mode!=='local'?timecode(Math.max(0,((r.ended||now)-r.started)/1000),0):''
 const age=Math.floor((now-r.seen)/1000)
 const text=runActive()&&age>=20?'Last update '+age+'s ago · '+r.line:r.mode==='complete'?r.line.replace(/ · Report in Evidence$/,''):r.line
 if($('runStep').textContent!==text)$('runStep').textContent=text
 $('runStep').title=text
 const mediaOnly=r.line==='Checking audio and vision'||r.line==='Audio and vision verified'
 const redundant=r.mode==='starting'||r.mode==='connecting'||r.line==='Codex is analyzing the studio.'||
  isMap()&&typeof sourceMapOpen==='function'&&sourceMapOpen()&&/ passages? · \d+ matched recordings?$/.test(r.line)
 $('runStep').hidden=r.mode==='complete'&&isMap()||runActive()&&(mediaOnly||age<20&&redundant)
}
function linkCountText(){
 const links=getSourceLinks(p),n=links.length,sources=new Set(links.map(m=>m.asset)).size
 const count=typeof trackClues==='undefined'?0:trackClues.get(p.target.pcm)?.catalog?.candidates.length||0
 const leads=count?studioCount(count,'fingerprint lead'):''
 if(n){
  const total=studioCount(p.refs.length,'recording')
  const matched=sources===p.refs.length?total:sources+' of '+total
  return studioCount(n,'linked passage')+' · '+matched+(leads?' · '+leads:'')
 }
 return linkIndex.pending?'Comparing recordings…':leads?leads+' · Evidence → Sound':'No confirmed links'
}
function updateLinkStatus(index){
 if(index!==linkIndex||p!==index.project)return
 const r=studioRun
 if(index.pending){
   if(typeof mapProgress==='function')mapProgress()
   if(runActive()&&index.percent>0)return
   if(!runActive()&&['idle','local'].includes(r.mode)){
    r.mode='local';r.dismissed=false;r.line='Checking '+studioCount(index.refs.length,'recording')+' · '+index.percent+'%'
   }
   syncActivityControls();return
 }
 const line=index.problem||linkCountText()+(index.partial?' · partial scan':index.scannedSeconds?' · full target checked':' · '+studioCount(index.checked,'cut')+' checked')
 if(!runActive()&&r.mode==='complete')r.line=line+' · Report in Evidence'
 if(!runActive()&&['idle','local'].includes(r.mode)){r.mode='local';r.line=line}
 if(!r.started)r.started=Date.now()
 if(r.events.length>=72)r.events.pop()
 r.events.unshift({line,scene:{view:'trace'},at:Date.now()})
 sniffLog(line)
 syncActivityControls()
}
function syncLinkedCutsAction(){
 const links=linkIndex.edits??linkIndex.matches
 $('runApply').hidden=page!=='studio'||busy||!!story||runActive()||!!reviewSession||linkIndex.pending||!links.length||!linkPlan(p,links).count
}
function syncActivityControls(){
 const r=studioRun
 const active=runActive(),hasSong=!!p.target.pcm.length
 const show=hasSong&&!r.dismissed&&r.mode!=='idle'&&(r.mode!=='local'||linkIndex.pending||!!linkIndex.problem)
 $('runStrip').hidden=!show
 document.body.classList.toggle('runOpen',show)
 syncLinkedCutsAction()
 $('runNotes').hidden=!(r.mode==='complete'||getInvestigationFindings().length)
 if(typeof syncWorkspaceControls==='function')syncWorkspaceControls()
 if(!show){document.body.classList.remove('followingRun');if(flowPanel)showActivityPanel(false);return}
 const label=({connecting:'Connecting',importing:'Importing',starting:'Checking sign-in',running:r.model+' working',recovering:'Recovering',finishing:'Finishing',complete:r.model+' complete',failed:'Needs attention',stopped:'Stopped',offline:'Helper offline',local:linkIndex.problem?'Scan failed':linkIndex.pending?'Matching cuts':'Trace ready',idle:'Source trace'})[r.mode]
 r.label=label
 const history=$('runHistory'),phase=$('runPhase')
 if(phase.textContent!==label){phase.textContent=label;history.title=label+' · View activity'}
 history.dataset.signal=r.mode==='local'?(linkIndex.problem?'failed':linkIndex.pending?'running':'ready'):r.mode
 const media=$('runMedia'),mediaText=$('runMediaText')
 media.hidden=!r.media||r.external||r.mode==='connecting'||r.mode==='importing'||r.mode==='starting'||!active&&r.media==='checking'
 const failed=r.fault==='audio'?'Audio check failed':r.fault==='vision'?'Vision check failed':'Media check failed'
 const labelText=r.media==='verified'?'Audio + vision verified':r.media==='failed'?failed:'Checking audio and vision'
 // Keep the cathodes mounted. Clock and activity updates must not restart
 // the ignition animation or repeat the screen reader announcement.
 if(media.dataset.state!==r.media||media.dataset.fault!==r.fault){
  media.dataset.state=r.media
  media.dataset.fault=r.fault
  media.title=labelText
  mediaText.textContent=labelText
 }
 $('runStrip').dataset.phase=r.mode
 document.body.classList.toggle('followingRun',active&&isFollowingStudio())
 $('runFollow').hidden=!active
 $('runFollow').setAttribute('aria-pressed',String(isFollowingStudio()))
 $('runFollow').querySelector('span').textContent=isFollowingStudio()?'Following':'Follow'
 $('runFollow').title=isFollowingStudio()?'Pause automatic screen changes':'Return to the current step'
 $('runStop').hidden=r.external||!active&&!(r.mode==='local'&&linkIndex.pending)
 $('runResume').hidden=active||!r.resume&&!linkIndex.problem
 $('runResume').textContent=r.resume?'Resume':'Retry'
 $('runDismiss').hidden=active
 refreshActivityTime();refreshMotionFollow()
 if(flowPanel)paintActivityPanel()
}


$('runListen').onchange=e=>{
 sniffMonitor=e.target.checked
 if($('labListen'))$('labListen').checked=sniffMonitor
 if(sniffMonitor)audio()
 else if(sniffHead?.monitor)stopSniff()
}
$('runHistory').onclick=()=>showActivityPanel(!flowPanel)
$('runClose').onclick=()=>showActivityPanel(false)
$('runFollow').onclick=()=>setStudioFollow(!isFollowingStudio())
$('runPanel').onclick=e=>{
 const el=e.target.closest('button')
 if(!el)return
 if(el.dataset.reference!==undefined)openStudioTrace(p.refs[+el.dataset.reference]?.id)
 if(el.dataset.step!==undefined){
  const scene=studioRun.events[+el.dataset.step]?.scene
  if(!scene)return
  if(runActive())setStudioFollow(false)
  showActivityPanel(false)
  focusStudioActivity(scene)
 }
}
$('runStop').onclick=()=>{
 if(linkIndex.pending){
  stopIndex(linkIndex)
  linkIndex.problem='Comparison stopped'
 }
 if(studioRun.mode==='finishing'||studioRun.mode==='local'){
  endStudioRun('stopped','Comparison stopped')
  return
 }
 return studioBridge.cancelCodex()
}
$('runNotes').onclick=showInvestigationFindings
$('runResume').onclick=()=>studioRun.resume?studioRun.resume():syncSourceLinks(true)
$('runDismiss').onclick=()=>{studioRun.dismissed=true;syncActivityControls()}
$('runMap').onclick=()=>{
 if(runActive())setStudioFollow(false)
 studioRun.manual=true;setMapEditing(true);syncActivityControls()
}
$('runApply').onclick=useSourceLinks
window.addEventListener('traceclosed',()=>{studioRun.manual=true;leaveActivityDock();syncActivityControls();if(isMap())renderTrace()})
document.addEventListener('click',e=>{
 const el=e.target as HTMLElement
 if(el.closest('#sourceMap,#motionAll,#motionRecord,#motionPrev,#motionNext,#motionCuts,#motionCanvas,#motionHistory,#motionReplay'))studioRun.manual=true
 if(el.closest('#tabs button,[data-device],#agentLaunch,[data-win]')){
   if(runActive())setStudioFollow(false)
   if(!el.closest('[data-win],#agentLaunch'))leaveActivityDock()
   syncActivityControls()
 }
 if(flowPanel&&!el.closest('#runPanel,#runHistory,#runStep'))showActivityPanel(false)
},true)
document.addEventListener('keydown',e=>{
 if(runActive()&&(e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k')setStudioFollow(false)
 if(flowPanel&&e.key==='Escape'&&!dialog.open){showActivityPanel(false);e.stopImmediatePropagation()}
},true)
window.addEventListener('studio-links',(e:any)=>{
 if(e.detail.project!==p)return
 const overview=typeof sourceMapOpen==='function'&&sourceMapOpen()
 if(overview&&!motionVoice&&!busy&&!story)showSourceMap()
 else if(!runActive()&&isMap()&&!story&&!busy&&!dialog.open&&!playing&&!motionVoice&&!studioRun.manual){
  dockStudioTrace({view:'trace'})
 }else if(isFollowingStudio()&&studioRun.scene?.view==='trace'&&!motionVoice){
  dockStudioTrace({view:'trace',asset:studioRun.scene.asset,clip:studioRun.scene.clip})
 }
 syncActivityControls()
})
window.addEventListener('studio-evidence',(e:any)=>{
 const data=e.detail
 if(data.kind==='rank')saveMeasuredWindow(data.result)
 if(!runActive())return
 // The direct bridge publishes the completed operation with its precise
 // scene in studioAction. Its media events already update Sniff and Trace.
 if(!studioRun.external&&['audition','rank','finding'].includes(data.kind))return
 if(data.kind==='finding')addRunStep(data.message)
 if(data.kind==='rank'||data.kind==='candidate'){
   const asset=data.kind==='rank'?data.result?.results?.[0]?.asset:data.asset
   if(asset)addRunStep(data.message,{view:'trace',asset,live:true})
 }else if(data.kind==='audition'){
   const scene=data.asset==='target'?{view:'sniff'}:data.asset==='rebuild'?{view:'studio',pane:'arrangement'}:{view:'trace',asset:data.asset,live:true}
   addRunStep(data.message,scene)
 }else if(data.kind==='trial')addRunStep(data.message,{view:'studio',pane:'arrangement'})
})
window.addEventListener('studio-bridge',(e:any)=>{
 const {kind,message}=e.detail,r=studioRun
 if(!runActive()||r.external||kind==='result'||kind==='action')return
 if(kind==='status'){
  if(message==='Audio and vision verified'){r.media='verified';r.fault=''}
  else if(message.includes('check failed')){
   r.media='failed'
   r.fault=message.startsWith('Audio check')?'audio':message.startsWith('Vision check')?'vision':'both'
  }else if(message==='Checking audio and vision'||/^Recovering/.test(message)){r.media='checking';r.fault=''}
  if(/^Recovering/.test(message))r.mode='recovering'
  else if(message.startsWith('Loading YouTube video '))r.mode='importing'
  else if(message.includes('default Codex model'))r.model='Codex'
  else if(message.includes('Requesting GPT-6.3 Astra'))r.model='Astra'
  else if(message==='Codex is analyzing the studio.')r.mode='running'
  else if(/^Checking (the )?Codex/.test(message))r.mode='starting'
 }
 addRunStep(message)
})
window.addEventListener('studio-investigation',(e:any)=>{
 const x=e.detail
 if(x.kind==='ready')beginStudioRun(true)
 if(!studioRun.external||!runActive())return
 if(x.kind==='end')return endStudioRun('stopped','Shared session ended')
 let scene=null
 if(x.kind==='control')scene=sceneForTool('workspace',x,{})
 if(x.kind==='listen'||x.kind==='proposal')scene={view:'trace',live:true,clip:x.clip}
 addRunStep(x.message,scene)
})

