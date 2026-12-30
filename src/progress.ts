// A hosted session permits access. Only a tool request confirms contact.
// Poll heartbeats, browser-side analysis never count.
function newActivity(){
 return {last:0,action:'',audio:0,frames:0,findings:0,offline:false,scan:null}
}
function receiptLine(c){
 if(!c.ok)return 'ChatGPT received a failed test'
 const point=Number.isFinite(c.start)?' at '+timecode(c.start):''
 if(c.kind==='audio')return 'ChatGPT received audio'+point+(c.frames?' + '+c.frames+' frames':'')
 if(c.kind==='comparison')return 'ChatGPT received the A/B test'+point
 if(c.kind==='discover')return 'ChatGPT received '+c.count+' catalog result'+(c.count===1?'':'s')
 if(c.kind==='acquire')return 'ChatGPT received recording details'
 if(c.kind==='trace')return c.ready?'ChatGPT received the map'+(c.count?' · '+c.count+' audio pair'+(c.count===1?'':'s'):''):'ChatGPT checked map progress'
 if(c.kind==='review')return 'Saved '+c.count+' listening note'+(c.count===1?'':'s')
 return 'ChatGPT received the reference comparison'+point
}
function recordContact(s,line,at?,serverNow?){
 const a=s.activity
 if(!a)return
 const now=Date.now()
 // Convert server timestamps to this clock, including after a reconnect.
 const when=Number.isFinite(at)&&Number.isFinite(serverNow)?now-Math.max(0,serverNow-at):now
 if(when>=a.last){a.action=line;a.last=when}
}
function receiveEvent(s,event,serverNow){
 const a=s.activity,c=event.collected
 if(!a)return
 if(event.finding)a.findings++
 if(event.preview){a.audio+=event.preview.audio;a.frames+=event.preview.frames}
 if(c?.ok&&c.kind==='trace')a.audio+=2*c.count
 if(c?.ok&&c.kind==='review')a.findings+=c.count
 if(c?.ok&&(c.kind==='audio'||c.kind==='comparison')){
   a.audio+=c.kind==='comparison'?3:1
   a.frames+=c.frames||0
 }
 const line=c?receiptLine(c):event.inspection?event.preview?'ChatGPT received the edit preview':'ChatGPT opened the timeline':event.finding?'Evidence saved · '+event.finding.note:event.clip?'ChatGPT requested a chop':''
 if(line)recordContact(s,line,event.at,serverNow)
 if(c||event.inspection)investigationEvent('receipt',line)
}
function caseState(s,now=Date.now()){
 const a=s.activity,age=Math.max(0,Math.floor((now-a.last)/1000))
 const left=Math.max(0,Math.ceil((s.expires-now)/1000))
 const clock=Math.floor(left/60)+':'+String(left%60).padStart(2,'0')+' left'
 if(s.stopping||!left)return {title:s.deleteFailed?'Retry deletion':!left?'Session expired':'Ending session',line:s.deleteFailed?'Access is off. Retry to delete excerpts.':'Closing live access…',clock,blocked:true}
 if(a.offline)return {title:'Reconnecting',line:'Studio disconnected. Retrying automatically…',clock,blocked:true}
 if(!a.last)return {title:s.investigation?.openInChat?'ChatGPT review':'External review',line:'Access enabled · no agent activity yet',clock,pending:true}
 const ago=age<5?'just now':age<60?age+'s ago':Math.floor(age/60)+'m ago'
 const idle=age>=45
 return {title:'Session access',line:idle?'Last request '+ago:a.action+' · '+ago,clock,idle}
}
function caseButton(){
 const s=reviewSession
 return s?.activity?caseState(s).title:s?'Review':'Analyze'
}
function scanStatus(scan){
 if(!scan)return ''
 if(scan.error)return 'Scan interrupted'
 const noun=scan.kind==='repeat'?'repeats':'references'
 if(!scan.results)return 'Scanning '+noun+' · '+Math.floor(scan.progress*100)+'%'
 if(!scan.tested)return 'No usable passages to compare'
 const result=scan.results[0]
 return scan.tested+' passage'+(scan.tested===1?'':'s')+' checked · '+(!result?
   scan.kind==='repeat'?'no clear repeat':'no clear match':
   (scan.kind==='repeat'?'repeat':'possible match')+' at '+timecode(result.start))
}
async function startQuickScan(s,refs=s.project.refs,arrival=null){
 const a=s.activity,controller=new AbortController(),project=s.project
 const scan=a.scan={controller,progress:0,kind:refs.length?'reference':'repeat'}
 const valid=()=>s===reviewSession&&!s.stopping&&a.scan===scan&&p===project&&!controller.signal.aborted
 try{
  const result=await quickScan({...project,refs:refs.slice()},{signal:controller.signal,onProgress:f=>{
    if(valid()){scan.progress=f;refreshCase(s)}
  }})
  if(!valid())return
  Object.assign(scan,result)
  if(result.results.length&&typeof addScanFrames==='function')addScanFrames(result.results,arrival)
  investigationEvent('local','Local scan · '+scanStatus(scan))
 }catch(err){
  if(!valid())return
  scan.error=true
  investigationEvent('error','Local scan interrupted · retry from Activity')
 }
 refreshCase(s)
}
function playScanPair(){
 const s=reviewSession,result=s?.activity?.scan?.results?.[0]
 if(!result||s.stopping||s.project!==p||!assets().some(a=>a.id===result.asset))return
 dialog.close()
 selectDevice('sniff')
 setPassage(result.start,result.duration)
 sniffRank={results:[result]}
 paintSniff()
 if(typeof showScanFrame==='function')showScanFrame(result)
 else labAction('hearAB')
}
function caseText(id,value){
 const el=$(id)
 if(el&&el.textContent!==value)el.textContent=value
}
function caseShow(id,show){
 const el=$(id)
 if(el&&el.hidden===!!show)el.hidden=!show
}
function refreshCase(s=reviewSession){
 if(!s?.activity||s!==reviewSession)return
 const a=s.activity,state=caseState(s),scan=a.scan
 const pending=!!state.pending,lead=s.leads.find(l=>!l.registered&&!l.busy)
 const needsRetry=lead&&typeof linkStore!=='undefined'&&linkStore.peek(s.leadCrate,lead.track)
 const next=lead?'Choose '+(needsRetry?'Retry':'Sample')+' in References to compare '+lead.title+'.':''
 const summary=[a.audio?a.audio+' audio excerpt'+(a.audio===1?'':'s'):'',a.frames?a.frames+' frames':'',a.findings?a.findings+' saved':''].filter(Boolean).join(' · ')
 const line=state.line
 caseText('caseClock',state.clock)
 caseText('caseLine',line)
 caseText('caseAnnounce',state.pending||state.blocked?line:state.idle?'No recent activity':a.action)
 caseText('caseHeading',state.blocked||pending?state.title:'Investigation activity')
 caseText('caseSummary',summary)
 caseText('caseNext',next)
 caseText('scanLine',scanStatus(scan))
 caseShow('caseHistory',!!a.last)
 caseShow('caseGuide',!pending&&!state.blocked)
 caseShow('caseGoRef',!!next&&!state.blocked)
 caseShow('caseLocal',!!scan&&!s.stopping)
 caseShow('casePair',!!scan?.results?.length)
 caseShow('caseRetry',!!scan?.error)
 caseShow('investigationNotes',!!a.findings)
 caseShow('caseDetails',!s.stopping||s.deleteFailed)
 caseShow('caseOpenCuts',typeof motionSteps!=='undefined'&&!!motionSteps.length&&!s.stopping)
 caseShow('listenLive',!!a.last&&!state.blocked&&!!s.doc.clips.length)
 caseText('reviewLine',line)
 caseText('caseDetails',state.title)
 caseText('caseRackLine',state.idle&&next?next:line)
 caseText('caseRackScan',scan?'Local · '+scanStatus(scan):'')
 caseShow('caseRackPair',!!scan?.results?.length)
 const rack=$('caseRackStatus')
 if(rack){
   const button=$('unit').querySelector('[data-gear="agentSniff"]')
   if(button&&button.textContent!==state.title)button.textContent=state.title
 }
 if(!s.stopping&&typeof investigationBar==='function'&&$('analyzeTrack')){
   investigationBar()
   caseText('investigationStatus',line)
   $('investigationStatus').title=line
 }
 if(typeof agentStatus==='function')agentStatus()
}
function investigationDialog(session){
 const ready=!session.stopping
 const buttons=proposal&&ready?'<p>'+esc(proposal.note)+'</p><div class="dialogActions">'+
  btn('previewAgent','Play','Preview '+proposal.edits.length+' proposed changes','btn')+
  btn('applyAgent','Check','Apply to my arrangement','btn primary')+'</div>':''
 openDialog('<span id="caseHeading">Investigation activity</span>',`<section class="codebox caseDialog">
  ${typeof deckPanel==='function'?deckPanel():''}
  <div class="caseName"><strong>${esc(p.target.name)}</strong><time id="caseClock"></time></div>
  <div id="caseLocal" hidden><span id="scanLine"></span><button id="casePair" hidden>Hear A/B</button><button id="caseRetry" hidden>Retry</button></div>
  <div class="caseReadout"><strong id="caseLine"></strong><span role="status" id="caseAnnounce"></span><div id="caseSummary"></div>
   <div id="caseGuide" hidden><div id="caseNext"></div><button id="caseGoRef" hidden>Show references</button></div>
  </div>
  <div id="caseHistory" hidden><div id="investigationLog" role="log">${esc(session.events.join('\n'))}</div></div>
  ${ready&&typeof liveReviewActions==='function'?liveReviewActions():''}
  ${buttons}
  <div class="caseButtons"><button class="btn" id="caseOpenCuts" hidden>Trace</button><button class="btn" id="investigationPlay" ${lastInvestigationAB?.project===p?'':'hidden'}>Hear target, current and candidate</button><button class="btn" id="investigationNotes" hidden>Review evidence</button></div>
  ${typeof controlGuide==='function'?controlGuide():''}
  ${btn('stopAgent','X',ready?'End session and delete excerpts':'Retry deletion','btn caseStop')}
 </section>`)
 if(ready&&typeof bindLiveReview==='function')bindLiveReview(session)
 if($('investigationPlay'))$('investigationPlay').onclick=()=>playInvestigationAB()
 if($('investigationNotes'))$('investigationNotes').onclick=showInvestigationFindings
 if($('caseOpenCuts'))$('caseOpenCuts').onclick=()=>{dialog.close();openStudioTrace()}
 if($('casePair'))$('casePair').onclick=playScanPair
 if($('caseRetry'))$('caseRetry').onclick=()=>startQuickScan(session)
 if($('caseGoRef'))$('caseGoRef').onclick=()=>{dialog.close();selectDevice('sniff');$('labRefs')?.querySelector('[data-candidate]:enabled')?.focus()}
 refreshCase(session)
}
