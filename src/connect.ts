// A launch is always tied to the exact song, references, edits and directions
// the producer chose. Reopening the connector never replays an interrupted run.
function connectDialog(err,resume){
 // Earlier Mac helpers returned only this message, without a structured code.
 const mac=studioBridge.hosted
 const update=mac&&(err.code==='COMPANION_UPDATE'||err.message==='The studio MCP adapter could not start. Reopen the Sample Sniffer launcher and retry.')
 const needsMac=update||mac&&['COMPANION_OFFLINE','CODEX_SIGN_IN','CODEX_MISSING'].includes(err.code)
 const edits=()=>JSON.stringify([stamp(),p.slices,p.bpm,p.program,p.groove,p.range,p.target.name])
 const project=p,snapshot=edits(),refs=[p.target,...p.refs]
 const same=()=>p===project&&refs.length===p.refs.length+1&&refs.every((a,i)=>a===(i?p.refs[i-1]:p.target))&&edits()===snapshot
 const offline=needsMac&&err.code==='COMPANION_OFFLINE'
 const limited=err.code==='ANALYSIS_LIMIT'
 const title=limited?'Time limit reached':update?'Update the Mac helper':needsMac?'Connect Codex on this Mac':'Codex stopped'
 const heading=limited?'Analysis paused':update?'Studio tools unavailable':needsMac?offline?'Mac helper offline':err.code==='CODEX_SIGN_IN'?'Sign in required':'Codex unavailable':'Analysis stopped'
 const content=update?
  '<p>Download and unzip Mac helper v28. Close the old launcher, open <b>Connect Sample Sniffer.command</b> and choose <b>Retry</b> when ready.</p>':
  needsMac?
  (offline?'<p>Download and unzip the helper. Open <b>Connect Sample Sniffer.command</b> and leave it running. The studio will retry for three minutes after download.</p>':
  '<p>Reopen <b>Connect Sample Sniffer.command</b> to set up Codex and sign in to ChatGPT Pro. Then choose Retry.</p>')+
  '<details><summary>Already running?</summary><p>Allow local network access and check that only one launcher uses port 8787. The helper needs Node.js 22+ and ChatGPT Pro.</p></details>':
  '<p>'+esc(err.message)+'</p>'
 openDialog(title,`<section class="caseDialog codexSetup">
  <div class="codexLink"><div aria-hidden="true">${reelDisplay('idle',0)}</div>
  <div><strong id="linkState" role="status">${heading}</strong><span>${esc(p.target.name)}</span></div></div>
  ${content}${limited?analysisLimitField():''}
  <div class="caseButtons">
   ${needsMac?'<a class="btn primary" id="macDownload" href="/Connect-Sample-Sniffer.zip" download="Connect-Sample-Sniffer.zip">'+svg('Download',16)+'Get Mac helper</a>':''}
   <button id="macRetry" class="btn ${needsMac?'':'primary'}">${limited?'Resume':'Retry'}</button>
   <button class="btn" id="stayLocal">Use local results</button>
  </div>
 </section>`)
 const state=$('linkState'),retry=$('macRetry'),download=$('macDownload')
 if(limited)$('analysisLimit').onchange=e=>saveAnalysisDefaults(analysisDefaults.credits,+e.target.value)
 const controller=new AbortController()
 let timer=0,deadline=0,checking=false,finished=false
 const valid=()=>!finished&&dialog.open&&state===$('linkState')&&same()&&!busy&&!story&&!reviewSession&&!studioBridge.codexRunning
 function onClose(){if(!dialog.open||state!==$('linkState'))stop()}
 function stop(){
  finished=true;clearTimeout(timer);controller.abort()
  dialog.removeEventListener('close',onClose)
  window.removeEventListener('pagehide',stop)
 }
 function start(){
  if(!valid()){stop();return}
  stop();dialog.close();resume()
 }
 async function probe(){
  clearTimeout(timer)
  if(!valid()){stop();return}
  if(checking)return
  checking=true;retry.disabled=true
  state.textContent=deadline?'Listening for Mac helper…':'Checking connection…'
  try{
   const version=await studioBridge.checkMac(controller.signal)
   if(!valid()){stop();return}
   if(update&&!(version>=28)){
    state.textContent='Close the old helper and open v28 or later.'
    return
   }
   if(Date.now()>=deadline){state.textContent='Helper detected · choose Retry to start';return}
   start()
  }
  catch{
   if(!valid()){stop();return}
   if(Date.now()<deadline)timer=setTimeout(probe,2400)
   else state.textContent='Helper not found · retry when open'
  }finally{checking=false;retry.disabled=false}
 }
 if(download&&offline)download.onclick=()=>{
  deadline=Date.now()+180000
  probe()
 }
 retry.onclick=()=>{
  if(!same()){stop();dialog.close();notify('Track or edits changed. Choose Analyze again.');return}
  if(needsMac){deadline=Date.now()+15000;probe()}else start()
 }
 $('stayLocal').onclick=()=>{stop();dialog.close();switchPage('map')}
 dialog.addEventListener('close',onClose)
 window.addEventListener('pagehide',stop,{once:true})
}
