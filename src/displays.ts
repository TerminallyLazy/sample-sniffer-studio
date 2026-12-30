// One vocabulary for the transport key, the console and Sniff. The tape
// packs measure elapsed access time, never a guessed analysis percentage.
function controlReading(s,bridge,hasProposal,now=Date.now()){
 const a=s?.activity
 if(!s&&typeof studioRun!=='undefined'&&studioRun.project===p&&!['idle','local'].includes(studioRun.mode)){
  const mode=studioRun.mode
  return {mode:mode==='complete'?'sent':['stopped','failed','offline','recovering'].includes(mode)?'error':mode==='running'?'scan':'idle',label:studioRun.label,hint:studioRun.line}
 }
 if(s?.stopping||a?.offline||s&&s.expires<=now)return {mode:'error',label:s?.stopping?'Access off':a?.offline?'Reconnecting':'Expired',hint:a?.offline?'The studio is retrying the connection.':'Shared access has ended.'}
 if(hasProposal)return {mode:'sent',label:'Review edits',hint:'Preview the cuts before you apply them.'}
 if(a){
  if(a.scan&&!a.scan.results&&!a.scan.error)return {mode:'scan',label:'Local scan',hint:'Checking selected beats on this device.'}
  if(!a.last)return {mode:'idle',label:'External review',hint:'No agent activity yet.'}
  const age=(now-a.last)/1000
  return {mode:age<3?'active':age>=45?'idleAgent':'sent',label:age>=45?'No recent activity':age<3?'New activity':'Session open',hint:caseState(s,now).line}
 }
 if(s)return {mode:'copy',label:'Review open',hint:'See Agent review for the shared clips.'}
 if(bridge.codexRunning){
  if(bridge.codexPhase==='connecting')return {mode:'idle',label:'Connecting',hint:'Checking the connection to your Mac…'}
  if(bridge.codexPhase==='importing')return {mode:'scan',label:'Importing',hint:'Loading the YouTube links in your request…'}
  if(bridge.codexPhase==='starting')return {mode:'idle',label:'Starting Codex',hint:'Checking your Codex sign-in…'}
  return {mode:'scan',label:'Codex running',hint:'Follow the tests in Sniff. Stop Codex ends the run.'}
 }
 if(bridge.active)return {mode:'sent',label:'MCP linked',hint:'Local control is enabled.'}
 return {mode:'idle',label:'Studio only',hint:'No agent connected. Choose Analyze to start.'}
}
function controlGuide(){
 return `<details class="readGuide"><summary>Reading the display</summary>
 <p><b>Studio only</b> runs commands locally. Song shows duration, Refs counts loaded recordings and Cuts counts placements.</p>
 <p><b>Analyze</b> checks the song and its references. Add a request here. Read the report in <b>Evidence</b>.</p>
 <p>Pause <b>Following</b> to browse while Astra works. Open the status bar to review steps or monitor audio. <b>Recovering</b> retries an interrupted run.</p>
 <p><b>External review</b> counts audio, frames and notes requested by a connected MCP client.</p>
 <p><b>Review edits</b> lets you preview cuts before applying them.</p></details>`
}
function deckPanel(){
 return `<div class="controlScreen">
  <div class="teHeader"><strong>Console</strong><span class="teState"></span></div>
  <div class="teMain"><div class="teReel" aria-hidden="true"></div><div class="teValues"></div></div>
 </div>`
}
function refreshDisplays(){
 const s=reviewSession,a=s?.activity
 const state=controlReading(s,studioBridge,!!proposal)
 const key=$('agentLaunch')
 if(key.dataset.mode!==state.mode)key.dataset.mode=state.mode
 const action=!!a?'Open activity':proposal?'Review edits':'Open console'
 key.title=action+' · '+state.hint
 key.setAttribute('aria-label','Console · '+state.label)
 caseText('keyReading',state.label)
 const mins=s?Math.max(0,Math.min(30,Math.ceil((s.expires-Date.now())/60000))):30
 for(const screen of $$('.controlScreen')){
   const head=screen.querySelector('.teState')
   if(head.textContent!==state.label)head.textContent=state.label
   if(screen.dataset.mode!==state.mode||screen.dataset.minute!==String(mins)){
     screen.dataset.mode=state.mode;screen.dataset.minute=String(mins)
     screen.querySelector('.teReel').innerHTML=reelDisplay(state.mode,1-mins/30)
   }
   const meters=screen.querySelector('.teValues')
   const rows=a?[['Audio',a.audio],['Frames',a.frames],['Notes',a.findings]]:
     [['Song',p.target.pcm.length?timecode(secs(p.target),0):'—'],['Refs',p.refs.length],['Cuts',p.clips.length]]
   const signature=JSON.stringify(rows)
   if(meters.dataset.values!==signature){
    meters.dataset.values=signature
    meters.innerHTML=rows.map(([name,v])=>`<div><small>${name}</small><output ${typeof v==='string'?'data-time':''}>${String(v).padStart(typeof v==='number'?2:1,'0')}</output></div>`).join('')
   }
 }
 caseText('deskHint',state.hint)
}
function drawBands(mount,bands,peaks,rms){
 const scale=[['Bass',bands.bass,'Below 200 Hz'],['Mid',bands.mid,'200 to 2,400 Hz'],['High',bands.high,'Above 2,400 Hz']]
 const stats=scale.map(([name,v,range])=>`<button data-gear="band-${name.toLowerCase()}" aria-pressed="${sniffBand===name.toLowerCase()}" title="${range} · isolate ${name.toLowerCase()} frequencies"><small>${name}</small><output>${Math.round(100*v)}<i>%</i></output><span><i style="width:${pct(v)}"></i></span></button>`).join('')
 const peak=peaks.length?Math.round(peaks[0]):'—'
 mount.innerHTML=`<div class="frequencyLCD">${stats}<div><small>Peak</small><output>${peak}<i> Hz</i></output></div><button data-gear="bandHelp" aria-label="Explain frequency readings" title="Explain frequency readings">${svg('CircleHelp',17)}</button></div>`
 mount.lastReading={peaks,rms}
}
function bandGuide(){
 const {peaks,rms}=$('bandValues').lastReading
 openDialog('Frequency balance',`<div class="teGuide">
  <p>Select a band and press <b>Excerpt</b>. Select it again for the full sound.</p>
  <p>Drag to select up to four seconds. Use the pointer or arrow keys to inspect the plot. Time runs right, frequency increases upward and brighter cells carry more energy. Comparisons start at zero.</p>
  <div><b>Bass</b>Below 200 Hz · low notes and kick drums</div>
  <div><b>Mid</b>200–2,400 Hz · much of a voice or melody</div>
  <div><b>High</b>Above 2,400 Hz · cymbals and vocal detail</div>
  <p><b>Peak</b> shows the strongest frequency. It cannot identify an instrument or sample on its own.</p>
  <p>${peaks.length?'Strongest peaks · '+peaks.slice(0,3).map(f=>Math.round(f)+' Hz').join(' / '):'No clear peaks'}<br>Average level · ${rms<=-120?'silent':rms.toFixed(1)+' dBFS'}</p>
 </div>`)
}
function traceGuide(){
 openDialog('Reading a sample trace',`<div class="teGuide">
 <div><b>All sources</b>Colors link recordings to the song. Gray marks unmatched audio.</div>
 <p>Click a repeated cut to cycle through its uses. Switch sources with <b>+ layer</b> or select a name to isolate it.</p>
 <div><b>Source</b>The original recording, with its own clock.</div>
 <div><b>Target</b>Select a number to locate a cut in the song.</div>
 <div><b>Edit</b>Drag to move, drag the ends to trim or type exact times. Dashed links show edits. Reset restores measured times.</div>
 <p><b>Source</b> plays the original. <b>A/B</b> plays the adjusted cut, then the song. <b>Follow</b> shows new tests. Use the arrows to revisit one or Replay to watch again.</p>
 <p>Press F to focus or 0 for the full map. Zoom with + and −, or drag to pan. <b>List</b> shows all times.</p></div>`)
}
