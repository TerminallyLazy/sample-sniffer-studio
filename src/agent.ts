// Pro review uses ChatGPT's own MCP client, only for material explicitly shared.
let reviewSession:any=null,proposal:any=null,pollTimer=0,reviewBusy=false
const stamp=()=>JSON.stringify(p.clips)
const reviewSelection=()=>ordered().filter(c=>!p.range||(c.at<p.range[1]&&c.at+duration(c)>p.range[0])).slice(0,24)
const toB64=b=>{const bytes=new Uint8Array(b),chunks=[];for(let i=0;i<bytes.length;i+=16384)chunks.push(String.fromCharCode(...bytes.subarray(i,i+16384)));return btoa(chunks.join(''))}
function reviewPacket(investigating=false){
 const list=investigating?reviewSelection().slice(0,8):reviewSelection()
 if(!list.length&&!investigating)throw Error('Select a passage with at least one chop.')
 const doc={bpm:p.bpm,length:projectEnd(),timebase:'seconds',source:isMix()?'From the same mix':'Reference recordings',clips:list.map(({alternatives,...clip})=>clip),slices:p.slices.filter(s=>list.some(c=>c.slice===s.id))}
 const cv=document.createElement('canvas')
 cv.width=1080;cv.height=Math.max(1,list.length)*84+48
 const g=cv.getContext('2d')
 g.fillStyle='#15171a';g.fillRect(0,0,cv.width,cv.height)
 g.fillStyle='#f3f3f3';g.font='16px monospace'
 ;['CLIP / SLICE / TIME','TARGET','RAW SOURCE','REBUILT'].forEach((v,i)=>g.fillText(v,[12,256,537,810][i],26))
 const cap=Math.min(1.5,17/Math.max(1,list.length))
 const previews=list.map((c,i)=>{
   const len=Math.min(cap,duration(c)),s=getSlice(c.slice),y=82+84*i
   const sigs=[p.target.pcm.subarray(frame(c.at),frame(c.at+len)),cutAudio(s).subarray(0,frame(cap)),rendered(c).subarray(0,frame(cap))]
   g.fillStyle=colorOf(c.slice);g.fillText(c.id+' / '+s.id+' / '+c.at.toFixed(3),12,y)
   sigs.forEach((a,j)=>{
     for(let k=0;k<252;k++){
       const sub=a.subarray(Math.floor(k*a.length/252),Math.ceil((k+1)*a.length/252))
       let m=.015;for(const z of sub)m=Math.max(m,Math.abs(z))
       g.fillRect(256+j*274+k,y-34*m,1,68*m)
     }
   })
   return {id:c.id,audio:sigs.map(a=>toB64(encodeWav(a)))}
 })
 if(investigating){
   doc.clips=ordered().map(({alternatives,...clip})=>clip)
   doc.slices=p.slices
   if(!list.length){
    g.fillStyle='#15171a';g.fillRect(0,0,1080,132)
    g.fillStyle='#b6eafe';g.fillText('TARGET / '+p.target.name.slice(0,70),12,23)
    const pcm=p.target.pcm
    for(let x=0;x<1056;x++){
     const from=Math.floor(pcm.length*x/1056),to=Math.floor(pcm.length*(x+1)/1056)
     let peak=.01
     for(let i=from;i<to;i+=Math.max(1,(to-from)>>7))peak=Math.max(peak,Math.abs(pcm[i]))
     g.fillRect(x+12,80-40*peak,1,80*peak)
    }
   }
 }
 return {doc,wave:cv.toDataURL('image/png').split(',')[1],previews}
}
const reviewPath=action=>(typeof studioExample!=='undefined'?'/demo/review/':'/review/')+action
async function reviewRequest(action,data){
 const r=await fetch(reviewPath(action),{signal:AbortSignal.timeout(action==='poll'?12000:30000),method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})
 if(!r.ok)throw Error(r.status===403?'Sign in to the Site with the ChatGPT account that has Sample Sniffer.':'Review service unavailable. Copy the report or try again.')
 return r.json()
}
const onReviewHost=location.origin==='https://sample-sniffer-studio.terminallylazy.chatgpt.site'
function agentDialog(){
 const info=reviewSession
 if(!info){
  openDialog('Review options',`${typeof chatReviewOptions==='function'?chatReviewOptions():''}
  <div class="dialogActions">${btn('packet','Download','Download review file','btn')}${btn('loadEdits','FolderOpen','Open proposed edits','btn')}</div>
  ${onReviewHost?`<details><summary>External MCP access</summary><p>For a separate agent you already use. Share up to 24 chops, timings, a waveform and 1.5-second audio excerpts for 30 minutes. This does not launch Codex.</p>
  <label><input id="liveOpt" type="checkbox"> Allow playback and mixer control</label>
  <div class="dialogActions">${btn('startAgent','AudioLines','Allow external review','btn','Allow external review',!reviewSelection().length)}</div></details>`:''}`)
  if(typeof bindChatReview==='function')bindChatReview()
 }else if(info.investigation){
   investigationDialog(info)
 }else{
  openDialog(info.live?'Live agent control':'Agent review',`<p>${proposal?esc(proposal.note):'External review enabled. End the session to revoke access.'}</p>
  <p class="codebox">${info.code}</p>
  <div class="dialogActions">${proposal?btn('previewAgent','Play','Preview '+proposal.edits.length+' proposed changes','btn primary')+btn('applyAgent','Check','Apply to my arrangement','btn'):''}
  ${btn('stopAgent','X','End review and delete excerpts','btn')}</div>`)
 }
}
// A live heartbeat only contains the controls the producer opted to share.
// No recording names, other tracks or additional audio leave the browser.
function liveSnapshot(doc,last=null,investigating=false){
 const {windows,pads,mix,trace,rack}=deskMetadata()
 const shared=id=>doc.clips.some(c=>c.id===id)?id:null
 return {mode,position:+currentTime().toFixed(3),playing:!!(playing||audition||story&&!story.paused),
   looping,range:p.range,selection:shared(selected),
   trace:trace?{active:trace.active,isolated:trace.isolated,clip:shared(trace.clip)}:undefined,
   ...(investigating&&rack?{rack}:{}),
   windows,pads:pads.filter(id=>doc.slices.some(s=>s.id===id)),
   mix:{volume:mix.volume,muted:+mix.muted,low:mix.low,high:mix.high},last}
}
const liveCurrent=current=>current.project===p&&current.signature===stamp()&&current.range===JSON.stringify(p.range)
function runLiveCommand(current,command){
 if(!current.live||current!==reviewSession||current.last?.id===command.id)return
 const {id,action,target,value}=command
 current.last={id,status:'failed'}
 if(!liveCurrent(current)||Date.now()>=command.validUntil){current.last.status='expired';return}
 if(busy||story||drag||cratePanel.open||(dialog.open&&!dialog.querySelector('.codebox'))){current.last.status='busy';return}
 if(current.investigation&&typeof letStudioNavigate==='function'&&!letStudioNavigate({action}))return
 try{
  switch(action){
   case 'play':if(audition)stopPreview(false);if(!playing)startMain();if(!playing)return;break
   case 'pause':if(audition)stopPreview(false);if(playing)togglePlay();break
   case 'mode':if(!['target','rebuild','source'].includes(target))return;changeMode(target);break
   case 'seek':if(!Number.isFinite(value)||value<0||value>projectEnd())return;seek(value);break
   case 'loop':if(value!==0&&value!==1)return;if(looping!==!!value)act('loop');break
   case 'audition':{
    const c=p.clips.find(c=>c.id===target)
    if(!c||!current.doc.clips.some(c=>c.id===target))return
    pick(c,false);preview(c,'compare');break
   }
   case 'pad':if(!current.doc.slices.some(s=>s.id===target))return;deskAction({action,target,value});break
   case 'rack':if(!current.investigation)return;deskAction({action,target});break
   case 'trace':{
    const shared=id=>current.doc.clips.some(c=>c.id===id)
    if(!['map','studio','fit','isolate','all'].includes(target)&&!shared(target.replace(/^clip:/,'')))return
    // A producer can change the selection between queueing and delivery.
    if(target==='isolate'&&(!shared(command.clip)||deskMetadata().trace?.clip!==command.clip))return
    deskAction({action,target,value});break
   }
   case 'mix':case 'focus':case 'tile':deskAction({action,target:target||'',value});break
   default:return
  }
  current.last.status='applied'
  if(current.investigation)investigationEvent('control','Studio · '+action+' '+(target||'')+' '+(value??''),{action,target,value})
  $('reviewLine').textContent='Console · '+action+(target?' · '+target:'')+(value!==undefined?' '+value:'')
 }catch{notify('The agent command could not run.')}
}
async function startInvestigation(onlineAudio=false,youtube=false,directions='',openInChat=false){
 if(!onReviewHost)return notify('Open the ChatGPT Site for live review.')
 if(reviewSession)return agentDialog()
 if(busy||!p.target.pcm.length)return notify('Wait until the song has loaded.')
 return startReview(true,onlineAudio,youtube,directions,openInChat)
}
async function startReview(investigating=false,onlineAudio=false,youtube=false,directions='',openInChat=false){
 if(typeof studioExample!=='undefined'){
  if(!studioExample.current()||!investigating||!openInChat)return notify('Reload Tide Pool and choose File → ChatGPT review.')
  onlineAudio=false
  youtube=false
 }
 if(reviewBusy||reviewSession||!onReviewHost||typeof studioBridge!=='undefined'&&studioBridge.codexRunning)return
 reviewBusy=true
 try{
  const signature=stamp(),assetId=p.target.id,project=p,range=JSON.stringify(p.range)
  const live=investigating||!!$('liveOpt')?.checked
  if(live)audio()
  const packet=reviewPacket(investigating),doc=packet.doc
  const sharedAudio=investigating?[p.target.pcm,...p.refs.map(a=>a.pcm)]:null
  const investigation=investigating?{openInChat,assets:investigationAssetsList(),music:evidenceMusic(),sound:typeof reviewSoundEvidence==='function'?reviewSoundEvidence():undefined,onlineAudio:onlineAudio===true,youtube:onlineAudio===true&&youtube===true}:undefined
  const response=await reviewRequest('start',live?{...packet,investigation,live:liveSnapshot(doc,null,investigating)}:packet)
  reviewSession={...response,investigation,leadCrate:investigation?.youtube?crateView():null,leads:[],events:[],signature,assetId,project,range,doc,live,seen:new Set(),queue:[],follow:false}
  if(investigating){
   reviewSession.sharedAudio=sharedAudio
   // This question stays in the browser until the user copies their request.
   reviewSession.directions=directions
  }
  if(!liveCurrent(reviewSession)||investigating&&!sameReviewAudio(reviewSession)){await endReview();return}
  $('reviewLive').hidden=false;$('reviewLine').textContent=live?'MCP controls enabled':'MCP review enabled'
  $('listenLive').textContent='Play comparisons'
  try{localStorage.setItem('ss-review-v1',JSON.stringify({code:response.code,expires:response.expires}))}catch{}
  proposal=null
  if(investigation){
   lastInvestigationAB=null
   reviewSession.activity=newActivity()
   investigationEvent('ready','External review access enabled')
   startQuickScan(reviewSession)
  }
  agentDialog();pollReview()
 }catch(err){dialog.close();notify(err.message,4800)}
 finally{reviewBusy=false}
}
async function pollReview(){
 clearTimeout(pollTimer)
 const current=reviewSession
 if(!current||current.stopping)return
 if(Date.now()>=current.expires||current.live&&!liveCurrent(current)){await endReview();return}
 try{
  const payload:any={code:current.code}
  if(current.live)payload.live=liveSnapshot(current.doc,current.last,!!current.investigation)
  const {proposal:next,events=[],command,ended,media,serverNow}=await reviewRequest('poll',payload)
  if(current!==reviewSession||current.stopping)return
  if(ended||Date.now()>=current.expires||current.live&&!liveCurrent(current)){current.remoteEnded=!!ended;await endReview();return}
  if(current.activity?.offline){
    current.activity.offline=false
    investigationEvent('reconnect','Studio reconnected')
  }
  for(const event of events){
    if(!current.seen.has(event.id)){
      current.seen.add(event.id)
      if(current.activity)receiveEvent(current,event,serverNow)
      if(current.investigation&&event.finding){
       saveInvestigationFinding({id:event.id,...event.finding})
       if(current.investigation.youtube)collectVideoLeads(current,event.finding)
       continue
      }
      if(!event.clip)continue
      current.queue.push(event.clip)
      if(current.investigation)investigationEvent('listen','Agent requested audio · '+event.clip,{clip:event.clip})
      const c=p.clips.find(k=>k.id===event.clip)
      if(c&&current.assetId===p.target.id)$('reviewLine').textContent='Agent requested chop '+c.slice+' at '+timecode(c.at)
    }
  }
  if(media&&current.investigation&&!current.processing&&!current.attaching){
    if(current.lastJob!==media.id){
      current.lastJob=media.id
      recordContact(current,'ChatGPT requested '+({discover:'a catalog search',rank:'a comparison',acquire:'a recording',trace:'a source map',review:'listening notes'}[media.kind]||'an excerpt'))
    }
    current.mediaTask=sendWindow(current,media).catch(()=>{})
  }
  if(command){
   if(current.activity&&command.id!==current.last?.id)recordContact(current,'Studio command · '+command.action)
   runLiveCommand(current,command)
  }
  else followAgent()
  if(next&&next.revision!==proposal?.revision){
    if(current.activity)recordContact(current,'ChatGPT proposed edits')
    if(current.investigation)investigationEvent('proposal','Proposed changes · '+next.note,{edits:next.edits})
    proposal=next;$('agentLabel').textContent='Review edits';notify('New edit proposal received')
    if(dialog.open&&dialog.querySelector('.codebox'))agentDialog()
  }
 }catch{
  if(reviewSession===current&&!current.stopping){
   if(current.activity&&!current.activity.offline){
    current.activity.offline=true
    investigationEvent('error','Studio disconnected · retrying')
   }else $('reviewLine').textContent='Review connection interrupted · retrying'
  }
 }
 if(current.activity)refreshCase(current)
 if(reviewSession===current&&!current.stopping)pollTimer=setTimeout(pollReview,current.live?1250:current.follow?1600:4200)
}
async function endReview(){
 const current=reviewSession
 if(!current)return
 // Revoke before the network request so an in-flight poll cannot take action.
 current.stopping=true;current.live=false;current.follow=false
 current.activity?.scan?.controller.abort()
 if(current.activity)refreshCase(current)
 clearTimeout(pollTimer);clearTimeout(followTimer)
 const expired=current.remoteEnded||Date.now()>=current.expires
 if(current.investigation)investigationEvent('end',expired?'External access expired.':'Live access ended.')
 $('reviewLine').textContent='Control off · removing review'
 try{
  await reviewRequest('stop',{code:current.code})
  if(current!==reviewSession)return
  reviewSession=null;proposal=null;$('reviewLive').hidden=true
  $('listenLive').hidden=false
  if($('caseDetails'))$('caseDetails').hidden=true
  try{if(JSON.parse(localStorage.getItem('ss-review-v1'))?.code===current.code)localStorage.removeItem('ss-review-v1')}catch{}
  $('agentLabel').textContent='Agent review'
  if(typeof agentStatus==='function')agentStatus()
  if(dialog.querySelector('.codebox'))dialog.close()
  if(typeof investigationBar==='function')investigationBar()
  if(typeof paintRack==='function'&&page==='rack')paintRack()
  notify(expired?'Session expired · start a new analysis to reconnect':'Review ended · excerpts deleted')
 }catch{
  $('reviewLine').textContent='Control off · retry deletion in Agent review'
  if(current.activity&&current===reviewSession){
   current.deleteFailed=true;refreshCase(current)
   if(dialog.open&&dialog.querySelector('.codebox'))agentDialog()
  }
  notify('Could not remove the review. Try again online.')
 }
}
function proposalList(edits=proposal?.edits,slices=p.slices.slice()){
 if(reviewSession&&(reviewSession.stopping||reviewSession.project!==p||stamp()!==reviewSession.signature))throw Error('This arrangement changed. Start a new review to avoid overwriting edits.')
 const out=structuredClone(p.clips)
 if(!Array.isArray(edits)||!edits.length||edits.length>24)throw Error('Choose a valid proposal with up to 24 edits.')
 for(const action of edits){
  let c=out.find(a=>a.id===action.clip)
  if(action.op==='insert'){
   if(!reviewSession?.investigation)throw Error('Inserting new slices requires an investigation.')
   const source=action.asset==='target'?p.target:p.refs.find(a=>a.id===action.asset)
   if(!source||action.asset==='rebuild'||source===p.target&&Math.abs(action.at-action.start)<.025||slices.length>=4096||out.length>=4096||!Number.isFinite(action.start)||!Number.isFinite(action.end)||action.start<0||action.end>secs(source)||action.end-action.start<.01999||action.end-action.start>12.00001||!Number.isFinite(action.at)||action.at<0||action.at>Math.min(projectEnd(),1800))throw Error('Invalid source range or placement.')
   let s=slices.find(x=>x.asset===source.id&&x.start===action.start&&x.end===action.end)
   if(!s){
    let n=1
    while(slices.some(x=>x.id==='N'+n))n++
    s={id:'N'+n,asset:source.id,start:action.start,end:action.end}
    slices.push(s)
   }
   c={id:id(),slice:s.id,at:action.at,reverse:false,gain:1,pitch:0,rate:1,score:0}
   out.push(c)
  }
  if(!c)throw Error('An edit refers to a different project.')
  if(action.slice&&getSlice(action.slice)){c.slice=action.slice;c.trimStart=c.trimEnd=0}
  for(const [k,low,high] of [['at',0,projectEnd()],['rate',.25,3],['pitch',-12,12],['gain',0,2]] as const){
    if(Number.isFinite(action[k]))c[k]=clamp(action[k],low,high)
  }
  for(const k of ['mute','reverse'])if(typeof action[k]==='boolean')c[k]=action[k]
  c.edited=true;c.confirmed=false
 }
 if(reviewSession?.investigation){
  let total=0
  for(const clip of out){
   const span=clipDuration(slices,clip)
   total+=span
   if(!Number.isFinite(span)||span<=0||span*Math.max(1,2**(-clip.pitch/12))>300||total>7200||clip.at>1800)throw Error('Candidate exceeds project limits.')
  }
 }
 return out.sort((a,b)=>a.at-b.at)
}
function auditionEdits(apply=false){
 try{
  const slices=p.slices.slice(),out=proposalList(proposal?.edits,slices)
  const inserted=proposal.edits.find(e=>e.op==='insert')
  if(inserted&&!apply){
    const start=Math.min(...proposal.edits.map(e=>e.at??out.find(c=>c.id===e.clip)?.at??0))
    prepareAB(start,Math.min(4,Math.max(.5,projectEnd()-start)),proposal.edits,out,slices)
    playInvestigationAB()
    return
  }
  dialog.close()
  if(story)exitStory()
  if(apply){
    commit(()=>{p.clips=out;if(inserted){p.slices=slices;allCopies=false;selected=out.find(c=>!reviewSession.doc.clips.some(x=>x.id===c.id))?.id||selected;sourceKey=''}})
    if(reviewSession)endReview();else proposal=null
    notify('Changes applied · Undo is available')
  }else{
    const list=out.filter(c=>proposal.edits.some(a=>a.clip===c.id))
    silence();audio();zoom=1;viewStart=0
    sourceView(getSlice(list[0].slice).asset,true)
    story={list,index:0,landed:0,paused:false,speed:1,saved:{mode,pos},step:'target',from:0,proposal:out}
    storyPart('target')
  }
 }catch(e){dialog.close();notify(e.message,4800)}
}
let followTimer
function followAgent(){
 clearTimeout(followTimer)
 const current=reviewSession
 if(!current?.follow||!current.queue.length)return
 if(current.assetId!==p.target.id||current.signature!==stamp())return
 if(story||busy||playing||audition||dialog.open||cratePanel.open||document.hidden){
    followTimer=setTimeout(followAgent,650);return
 }
 const c=p.clips.find(c=>c.id===current.queue[0]);current.queue.shift()
 if(!c)return
 pick(c,false);preview(c,'compare')
 $('reviewLine').textContent='Playing the agent’s comparison · '+c.slice+' at '+timecode(c.at)
 followTimer=setTimeout(followAgent,800)
}
$('listenLive').onclick=()=>{
 if(!reviewSession||reviewSession.stopping)return
 reviewSession.follow=!reviewSession.follow
 $('listenLive').textContent=reviewSession.follow?'Mute comparisons':'Play comparisons'
 if(reviewSession.follow){audio();followAgent()}
 else if(audition)stopPreview()
}
function downloadPacket(){
 try{
 const data=reviewPacket()
 const task='Review the accompanying audio and waveforms. Use clip IDs and source slice IDs supplied. Return JSON { "note": "evidence", "edits": [ { "clip": "clip ID", "slice": "source ID", "at": 0, "reverse": false, "rate": 1, "pitch": 0 } ] }. Include only justified changes, omit unchanged properties. Times are seconds. Audio order is target, original, rebuild. Do not invent credits.'
 download(new Blob([JSON.stringify({task,...data})],{type:'application/json'}),'Sample-Sniffer-Review.json');dialog.close()
 }catch(e){dialog.close();notify(e.message)}
}
async function loadProposal(){
 if(reviewSession)return notify('End the open review before loading edits.')
 const input=document.createElement('input');input.type='file';input.accept='.json'
 input.onchange=async()=>{
   try{
    if(input.files[0].size>64000)throw Error('Choose a small edits JSON file.')
    proposal=JSON.parse(await input.files[0].text());proposalList()
    openDialog('Review edits','<p>'+esc(proposal.note||'Imported proposal')+'</p><div class="dialogActions">'+btn('previewAgent','Play','Preview changes','btn')+btn('applyAgent','Check','Apply edits','btn primary')+'</div>')
    $('agentLabel').textContent='Review edits'
   }catch(e){proposal=null;dialog.close();notify(e.message)}
 }
 input.click()
}
function reviewMenu(){
 if(proposal&&!reviewSession)openDialog('Review edits','<p>'+esc(proposal.note||'Imported proposal')+'</p><div class="dialogActions">'+btn('previewAgent','Play','Preview changes','btn')+btn('applyAgent','Check','Apply edits','btn primary')+btn('forget','X','Discard','btn')+'</div>')
 else agentDialog()
}
try{
 const old=JSON.parse(localStorage.getItem('ss-review-v1'))
 if(old&&/^[a-f0-9]{32}$/.test(old.code)&&location.protocol!=='file:'&&old.expires<Date.now())reviewRequest('stop',{code:old.code}).then(()=>localStorage.removeItem('ss-review-v1')).catch(()=>{})
}catch{}

window.addEventListener('pagehide',()=>{
 if(reviewSession){
   reviewSession.live=false;reviewSession.follow=false;reviewSession.stopping=true
   clearTimeout(pollTimer);clearTimeout(followTimer)
   navigator.sendBeacon(reviewPath('stop'),new Blob([JSON.stringify({code:reviewSession.code})],{type:'application/json'}))
 }
})

// Optional external review data stays separate from direct Codex runs.
function evidenceMusic(){
 if(!p.music)return undefined
 return {...p.music,beatOffset:p.beatOffset??p.music.beatOffset??0}
}
function investigationAssetsList(){
 const describe=(a,asset)=>({asset,id:a.id,name:a.name,seconds:secs(a),...(a.source||{}),...(a.youtube&&{youtube:a.youtube}),video:typeof hasStudioVideo==='function'&&!!hasStudioVideo(a.id)})
 return [describe(p.target,'target'),...p.refs.map(a=>describe(a,a.id)),{asset:'rebuild',id:'rebuild',name:'Rebuilt layer',seconds:projectEnd(),video:false}]
}
const findingsCache=new Map()
function investigationKey(){
 const a=p.target,pcm=a.pcm
 // Sparse audio fingerprint separates recordings with identical filenames.
 let n=17
 for(let i=0;i<256;i++)n=(Math.imul(n,31)+Math.round((pcm[Math.floor(i*pcm.length/256)]||0)*32768))|0
 return 'sniffer.leads.v1.'+a.name+'.'+pcm.length+'.'+n
}
function getInvestigationFindings(){
 const key=investigationKey()
 if(!findingsCache.has(key)){
  let list=[]
  try{
   const saved=JSON.parse(localStorage.getItem(key)||'[]')
   if(Array.isArray(saved))list=saved.filter(f=>typeof f?.note==='string'&&typeof f.reason==='string'&&Array.isArray(f.urls)).slice(0,320)
  }catch{}
  findingsCache.set(key,list)
 }
 return findingsCache.get(key)
}
function saveInvestigationFinding(finding){
 const key=investigationKey(),list=[finding,...getInvestigationFindings().filter(f=>f.id!==finding.id)].slice(0,320)
 findingsCache.set(key,list)
 try{localStorage.setItem(key,JSON.stringify(list))}catch{notify('Storage full. Findings will last until this tab closes.')}
 const line=finding.confidence+' · '+finding.note
 signalEvidence('finding',line,{asset:'target',start:finding.start,finding})
 investigationEvent('finding',line,{finding})
}
function evidenceNotes(items){
 // Newest first. The report is saved last, so it heads a completed run.
 // Keep the original indexes for timestamp links, including in the archive.
 const report=f=>f.confidence==='Agent assessment'&&/^(Astra|Codex) report$/.test(f.note)||f.confidence==='Measurements'&&f.note==='Browser report'
 const history=items.findIndex((f,i)=>i>0&&report(f))
 const notes=items.map((f,i)=>{
   const isReport=report(f)
   const tag=isReport?'':'<small>'+esc(f.confidence||'')+'</small>'
   const inline=new Set()
   const reason=esc(f.reason).replace(/\[([^\]\n]{1,100})\]\((https:\/\/[^\s<>()]+)\)/g,(raw,label,encoded)=>{
    const url=f.urls.find(link=>typeof link==='string'&&esc(link)===encoded)
    if(!url)return raw
    try{
     const link=new URL(url)
     if(link.protocol!=='https:'||link.username||link.password)return raw
     inline.add(link.href)
     return '<a href="'+esc(link.href)+'" target="_blank" rel="noreferrer noopener">'+label+'</a>'
    }catch{return raw}
   })
   const urls=f.urls.map(url=>{
    try{
     const link=new URL(url)
     if(link.protocol==='https:'&&!link.username&&!link.password){
      const cue=parseCrateLink(link.href)
      return (inline.has(link.href)?'':'<p><a target="_blank" rel="noreferrer noopener" href="'+esc(link.href)+'">'+esc(link.hostname)+'</a></p>')+
       (cue?'<button class="btn compact" data-listen-lead="'+esc(link.href)+'">Play YouTube lead'+(cue.start?' at '+timecode(cue.start):'')+'</button> <button class="btn compact" data-save-lead="'+esc(link.href)+'">Add to crate</button>':'')
     }
    }catch{}
    return ''
   }).join('')
   const jump=Number.isFinite(f.start)?'<button class="btn compact" data-lead="'+i+'">Go to '+timecode(f.start)+'</button>':''
   return '<details class="evidenceNote"'+(!i&&isReport?' open':'')+'><summary>'+esc(f.note)+'</summary>'+
     tag+'<p>'+reason+'</p>'+urls+jump+'</details>'
 })
 const latest=notes.slice(0,history<0?notes.length:history)
 const current=latest.length>1&&report(items[0])?
  latest[0]+'<details class="evidenceGroup"><summary>Findings · '+(latest.length-1)+'</summary>'+latest.slice(1).join('')+'</details>':
  latest.join('')
 return current+(history<0?'':'<details class="pastEvidence"><summary>Earlier runs</summary>'+notes.slice(history).join('')+'</details>')
}
function showInvestigationFindings(){
 const items=getInvestigationFindings(),key=investigationKey()
 openDialog('Evidence','<div class="evidenceNotes"><p>'+esc(p.target.name)+'</p>'+researchPanels(items)+'</div>'+
   '<div class="dialogActions">'+btn('sourceDesk','LibraryBig','Sources & tools','btn')+(reviewSession?btn('agent','AudioLines','Back to review','btn'):onReviewHost&&items.length?btn('agent','AudioLines','ChatGPT review','btn'):'')+(items.length?'<button class="btn" id="clearFindings">Clear this track’s notes</button>':'<p>No saved notes.</p>')+'</div>')
 bindResearchPanels()
 for(const button of dialog.querySelectorAll('[data-save-lead]'))button.onclick=()=>{
  const cue=parseCrateLink(button.dataset.saveLead)
  if(!cue)return
  const crate=crateView(),added=insertCrateTracks(crate,[cue])
  const index=crate.tracks.findIndex(t=>t.id===cue.id&&t.start===cue.start&&t.isPlaylist===cue.isPlaylist)
  if(index<0)return notify('This crate is full. Choose another crate first.')
  crate.current=index;saveCrates();lookupCrateItems(added)
  button.textContent='Saved to '+crate.name;button.disabled=true
  if(reviewSession||studioBridge.codexRunning||reviewBusy)return notify('Saved. Open Crates when this investigation finishes to sample the track.')
  dialog.close();openCrates()
 }
 for(const button of dialog.querySelectorAll('[data-listen-lead]'))button.onclick=()=>{
  const cue=parseCrateLink(button.dataset.listenLead)
  if(!cue)return
  silence();stopSniff()
  dialog.querySelector('#leadPlayer')?.remove()
  const frame=document.createElement('iframe')
  frame.id='leadPlayer';frame.title='YouTube lead'
  frame.style.cssText='display:block;width:100%;border:0;margin:10px 0;aspect-ratio:16/9;min-height:200px'
  frame.referrerPolicy='strict-origin-when-cross-origin'
  frame.allow='autoplay; encrypted-media; picture-in-picture; fullscreen'
  frame.src=crateEmbed(cue,location.origin,true)
  button.after(frame);frame.scrollIntoView({block:'nearest'})
  dialog.addEventListener('close',()=>frame.remove(),{once:true})
 }
 for(const button of dialog.querySelectorAll('[data-lead]'))button.onclick=()=>{dialog.close();seek(items[+button.dataset.lead].start)}
 if($('clearFindings'))$('clearFindings').onclick=()=>{
  if(!confirm('Remove the saved notes for this recording from this browser?'))return
  try{localStorage.removeItem(key)}catch{notify('Could not remove the saved notes.');return}
  findingsCache.delete(key);showInvestigationFindings();if(typeof investigationBar==='function')investigationBar()
 }
}
// Both transports publish only the excerpts actually inspected. Browser audio
// monitoring stays under producer control and is independent of agent playback.
function signalEvidence(kind,message,extra={}){
 if(typeof window.dispatchEvent==='function')window.dispatchEvent(new CustomEvent('studio-evidence',{detail:{kind,message,...extra}}))
}
function auditionEvidence(args,result){
 if(!result.pcm?.length)return
 const {asset,start,band='full'}=args
 const raw=asset==='target'?p.target:p.refs.find(a=>a.id===asset)
 const name=asset==='rebuild'?'Rebuild':raw?.name||asset
 const frameTimes=(result.stills||[]).map(f=>f.time)
 signalEvidence('audition',name+' · '+start.toFixed(3)+' s · '+band+(frameTimes.length?' · '+frameTimes.length+' frames':''),
  {asset,start,duration:result.pcm.length/44100,band,pcm:result.pcm,spectrum:result.spectrum,frameTimes,stills:result.stills})
}
async function compareEvidence(args,valid){
 const {start,duration,asset,sourceStart,rate,pitch,reverse,subtractAsset}=args
 const alignments=typeof sameLinkAudio==='function'&&sameLinkAudio(linkIndex,p)&&!linkIndex.pending?linkIndex.matches:[]
 const result=await forensics.rank(p,{start,duration,asset,sourceStart,rate,pitch,reverse,subtractAsset,valid,alignments},row=>{
  const at=row.sourceStart===null?'':(' · '+row.sourceStart.toFixed(3)+' s')
  signalEvidence('candidate',row.name+at+' · '+row.scoreLabel,
   {asset:row.asset,start:row.sourceStart??0,duration:row.sourceEnd-row.sourceStart,targetStart:start,targetDuration:duration,result:row})
 })
 signalEvidence('rank',(result.subtracted?'After subtracting '+result.subtracted.name+' · ':'')+'Compared '+result.results.length+' references · '+start.toFixed(3)+' s',
  {asset:'target',start:result.start,duration:result.duration,result})
 return result
}
let lastInvestigationAB=null
function investigationEvent(kind,line,extra={}){
 const session=reviewSession
 if(!session?.investigation)return
 session.events.unshift(line);session.events.length=Math.min(48,session.events.length)
 $('reviewLine').textContent=line
 if(typeof message==='function')message(line,kind==='error'?'error':'action')
 if(typeof window.dispatchEvent==='function')window.dispatchEvent(new CustomEvent('studio-investigation',{detail:{kind,message:line,...extra}}))
 const log=$('investigationLog')
 if(log)log.textContent=session.events.join('\n')
 if($('investigationPlay'))$('investigationPlay').hidden=lastInvestigationAB?.project!==p
 if(session.activity)refreshCase(session)
}
function prepareAB(start,duration,edits,out=undefined,slices=p.slices.slice(),previous=null){
 const end=start+duration
 const candidateClips=out||proposalList(edits,slices)
 const target=p.target.pcm.subarray(frame(start),frame(end))
 const current=renderMix(assets(),previous?.slices??p.slices,previous?.clips??p.clips,start,end)
 const candidate=renderMix(assets(),slices,candidateClips,start,end)
 const compare=signal=>{
  let xy=0,xx=0,yy=0
  for(let i=0;i<Math.min(target.length,signal.length);i++){
   const x=target[i],y=signal[i]
   xy+=x*y;xx+=x*x;yy+=y*y
  }
  return xx*yy>1e-16?Math.max(-1,Math.min(1,+((xy/Math.sqrt(xx*yy)).toFixed(5)))):null
 }
 const before=compare(current),after=compare(candidate)
 const comparison={start,duration,before,after,edits,applied:!!previous}
 lastInvestigationAB={project:p,clips:stamp(),signals:[target,current,candidate],comparison}
 const line='Compared at '+timecode(start)+' · waveform correlation '+(before??'silent')+' → '+(after??'silent')
 signalEvidence('trial',line,{asset:'rebuild',start,duration,comparison,pcm:candidate})
 investigationEvent('comparison',line,{comparison})
 if(previous)return comparison
 return {before,after,current:toB64(encodeWav(current)),candidate:toB64(encodeWav(candidate))}
}
function playInvestigationAB(){
 const pair=lastInvestigationAB
 if(!pair||pair.project!==p||pair.clips!==stamp())return notify('Request a comparison for this arrangement first.')
 if(busy||story)return notify('Finish the active operation first.')
 silence();audio()
 function hear(i){
  if(i===3){stopPreview(false);return}
  const name=(pair.comparison.applied?['Target','Before edit','After edit']:['Target','Current rebuild','Candidate rebuild'])[i]
  const signal=pair.signals[i]
  if(!signal.length)return hear(i+1)
  notify(name,Math.max(800,signal.length/44.1))
  investigationEvent('preview',name)
  audition={resume:false,c:null,step:'raw',s:{id:'',start:0,end:0}}
  emit(signal,0,undefined,-1,()=>hear(i+1));modes()
 }
 hear(0)
}
// A producer can replace a recording while keeping the same name and ID.
// Only audio shared at startup or registered in this review may be heard.
function sameReviewAudio(session){
 const pcm=session.sharedAudio,assets=session.investigation.assets
 return pcm?.length===p.refs.length+1&&assets.length===pcm.length+1&&
  pcm[0]===p.target.pcm&&assets[0].id===p.target.id&&
  p.refs.every((a,i)=>pcm[i+1]===a.pcm&&assets[i+1].asset===a.id)
}
async function sendWindow(current,job){
 const {id,start,duration,asset,frames,edits,band='full'}=job
 current.processing=id
 const active=()=>reviewSession===current&&current.live&&current.investigation&&!current.stopping&&liveCurrent(current)&&job.validUntil>Date.now()&&Date.now()<current.expires
 const valid=()=>active()&&sameReviewAudio(current)
 try{
  if(!active())return
  if(!valid())throw Error('The shared recordings changed.')
  if(job.kind==='trace'){
   investigationEvent('request','Checking the source map')
   const trace=await studioSourceReport(p,job.offset,valid,6000)
   if(!valid()||job.offset&&trace.mapRevision!==job.mapRevision)throw Error('The source map changed.')
   await reviewRequest('window',{code:current.code,id,result:{trace}})
   if(!valid())return
   current.tracePage=trace.ready?{id,revision:trace.mapRevision,rows:(trace.sourceChecks||[]).map(pair=>pair.row)}:null
   investigationEvent('media',trace.ready?'Mapped '+trace.passageCount+' passages across '+trace.matchedReferences+' sources':
    trace.pending?'Comparing references':'Source comparison incomplete')
   return
  }
  if(job.kind==='review'){
   const page=current.tracePage
   if(!page||page.id!==job.traceId||page.revision!==job.mapRevision||!page.rows.length||
      job.reviews.length!==page.rows.length||!page.rows.every(row=>job.reviews.some(r=>r.row===row)))
    throw Error('The source map changed.')
   // saveTraceReviews rechecks the full map signature and source clocks.
   const result=saveTraceReviews(p,job,'ChatGPT')
   await reviewRequest('window',{code:current.code,id,result})
   if(valid())current.tracePage=null
   return
  }
  if(job.kind==='discover'||job.kind==='acquire'){
   if(current.investigation.onlineAudio!==true)throw Error('Catalog search disabled.')
   let result
   if(job.kind==='discover'){
    const {provider='both'}=job,providers:CatalogProviderReport[]=[]
    const label=provider==='commons'?'Wikimedia Commons':provider==='archive'?'Internet Archive':'Wikimedia Commons and Internet Archive'
    investigationEvent('request','Searching '+label+' · '+job.query)
    result={catalog:await discoverAudio(job.query,job.take,valid,provider,undefined,providers),providers}
   }else{
    investigationEvent('request','Opening catalog recording')
    result={recording:await acquireAudio(job.key,valid)}
    current.sharedAudio.push(p.refs.find(a=>a.id===result.recording.asset).pcm)
    current.investigation.assets=investigationAssetsList()
   }
   if(!valid())return
   await reviewRequest('window',{code:current.code,id,result})
   if(valid())investigationEvent('media',result.recording?'Reference available · '+result.recording.name:
    result.catalog.length+' catalog leads returned'+(result.providers.some(r=>r.status==='unavailable')?' · One catalog unavailable':''))
   return
  }
  if(job.kind==='rank'){
   investigationEvent('request','Matching references at '+timecode(start))
   const ranking=await compareEvidence(job,valid)
   if(!valid())return
   await reviewRequest('window',{code:current.code,id,result:{ranking}})
   if(valid())investigationEvent('comparison','Compared '+ranking.results.length+' references at '+timecode(start),{ranking})
   return
  }
  const shared=current.investigation.assets.find(x=>x.asset===asset)
  if(!['full','bass','mid','high'].includes(band)||edits&&band!=='full'||!shared||!Number.isFinite(start)||start<0||start>=shared.seconds||!Number.isFinite(duration)||duration<1||duration>12||frames&&!shared.video||edits&&(duration>4||asset!=='target'||frames))throw Error()
  investigationEvent('request','Requested '+(job.layer||shared.name)+' · '+timecode(start)+' · '+duration+' s'+(frames?' + video frames':''))
  let result
  if(typeof investigationMedia==='function'){
   if(job.layer&&(!current.investigation.sound?.layers.includes(job.layer)||asset!=='target'||frames||edits||band!=='full'))throw Error()
   result=await investigationMedia({asset,start,duration,frames,band,layer:job.layer})
  }else{
   if(frames||band!=='full')throw Error()
   const end=Math.min(shared.seconds,start+duration)
   const source=asset==='target'?p.target:p.refs.find(x=>x.id===asset)
   const pcm=asset==='rebuild'?renderMix(assets(),p.slices,p.clips,start,end):source.pcm.subarray(frame(start),frame(end))
   result={start,duration:end-start,wav:toB64(encodeWav(pcm)),stills:[]}
  }
  if(!valid())return
  if(!edits)auditionEvidence(job,result)
  if(edits)result.comparison=prepareAB(result.start,result.duration,edits)
  await reviewRequest('window',{code:current.code,id,result})
  if(valid())investigationEvent('media','Delivered audio · '+(job.layer||shared.name)+' at '+timecode(start)+(frames?' · '+(result.stills?.length||0)+' video frames':''))
 }catch{
  if(active()){
   investigationEvent('error',!sameReviewAudio(current)?'Recordings changed. Start a new review.':
    job.kind==='trace'||job.kind==='review'?'Check the current source map and restart the comparison.':
    job.kind==='acquire'||job.kind==='discover'?'Catalog access failed. Try another recording.':'Could not deliver this excerpt.')
   await reviewRequest('window',{code:current.code,id,result:{error:true}}).catch(()=>{})
  }
 }finally{current.processing=null}
}
