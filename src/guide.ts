// The guide is bundled with the studio and works offline. Its example is a
// diagram, independent of the open project and the playback engine.
const studioGuide=[
 {section:'Essentials',name:'Quick start',icon:'CirclePlay',title:'Your first analysis',intro:'',steps:[
  ['Load a song','Drop audio into <b>Sniff</b>. With several files, the first becomes the song and the rest become references.'],
  ['Choose what to check','Open the arrow beside <b>Analyze</b>. Ask a question, pin a reference or choose <b>Investigate</b> to search by sound.'],
  ['Listen to a match','Select a passage in <b>Trace</b> to compare the original recordings. <b>Evidence</b> holds the report and fingerprint leads.']
 ],tip:'<b>File → New analysis</b> clears the studio and keeps your crates.'},
 {name:'Astra & Sniff',icon:'Sparkles',title:'Analysis options',intro:'Open the arrow beside Analyze.',steps:[
  ['Investigate in this browser','Try “What plays under the voice at 0:36?” The browser investigator uses MiniLM to choose sound checks. It reports measurements and keeps the question and audio on this device.'],
  ['Look for originals','<b>Check public archives</b> verifies Library of Congress matches and searches Commons and Internet Archive by public fingerprint title. <b>Search Crates</b> adds saved recordings for this run.'],
  ['Review in ChatGPT','On the Site, select <b>Astra in ChatGPT</b> for a new scan or <b>File → ChatGPT review</b> for a project. Start a live review, then ask Sample Sniffer in ChatGPT to trace your open review. With several tabs, use <b>Copy request</b>. Choose Astra if your account offers it.'],
  ['Use GPT-6.3 Astra on a Mac','Select <b>GPT-6.3 Astra · Mac</b> under Investigator. This needs the helper and your own Codex sign-in with Astra access.'],
  ['Read the result','<b>Audio needed</b> means a citation lacks a recording. <b>Approx.</b> marks an interval measured from frequency changes near a waveform match. Use <b>Checked at</b> to inspect the pair behind a note.'],
  ['Set the time limit','Choose a duration here or in <b>Sources &amp; tools → Tools</b>. This browser remembers it. The default is <b>No time limit</b>.'],
  ['Compare a short phrase','Select a passage in Sniff. <b>Find repeat</b> searches this song. With references loaded, <b>Match selection</b> looks for the phrase in those recordings. Click the BPM or key for confidence and alternatives.']
 ],tip:'<b>Start fresh with this song</b> resets searches, references, credits, pads and edits. Save first to keep them.'},
 {name:'Browser tools',icon:'SlidersHorizontal',title:'Analyze on this device',intro:'',steps:[
  ['Run a scan','Choose <b>This browser</b> under Investigator. The mix scan needs no model. <b>Stem Fission</b> loads 505 MB. Questions use MiniLM, another 25 MB.'],
  ['Read the evidence','Ask for timing, speed, reversals, overlaps, gaps, repeats, stereo, frequency balance, key or tempo. Include a time or select a phrase to focus a check.'],
  ['Manage storage','Open <b>File → Sources &amp; tools → Tools</b>. Clear the cached models or download their source code. Clearing models keeps your recordings and projects.'],
  ['Discuss a report','Choose <b>File → ChatGPT review</b> to copy the report or save pairs of mapped excerpts for a chat. You choose what to send.']
 ],tip:'CPU separation can take hours. Turn off Stem Fission for a faster scan.'},
 {name:'Crates & links',icon:'Library',title:'Bring in a recording',intro:'A crate stores recordings in this browser. Choose one song and optional references.',steps:[
  ['Trace one link','Paste a YouTube link in Sniff. Use a saved take or supply the audio file to analyze it in this browser. The optional Mac helper can handle direct imports.'],
  ['Connect a source folder','Use <b>File → Source folder</b> in each studio. Choose <b>Search folder by sound</b> to include unlabeled tracks. Choose <b>Scan now on this device</b> for a local comparison.'],
  ['Compare links with a loaded song','With the Mac helper, paste up to 16 video links into <b>Ask Astra</b> and choose <b>Analyze with Astra</b>. The studio opens each reference before the comparison. Crate and credit searches can stay off.'],
  ['Use a file or a saved take','<b>File → References</b> lets you add recordings. To use a song as a reference and a reference as the song, use <b>Swap with song</b> in the reference menu.'],
  ['If a link won’t load','Direct import needs the current Mac helper, yt-dlp with EJS, Deno and FFmpeg. If a recording is unavailable, import your own audio file.']
 ],tip:'Use Console for a new song or Ask Astra for a reference.'},
 {name:'Unload recordings',icon:'CircleMinus',title:'Clear a workspace',intro:'Choose <b>File → Unload recordings</b>. Select a recording and a workspace.',steps:[
  ['Sniff & Trace','Stop comparing a reference. Existing cuts and pads still play. Choose <b>File → References → Use in Trace</b> to bring it back.'],
  ['Arrange & mix','Remove the recording’s slices and timeline placements. The reference and its sampler assignments stay available.'],
  ['Sampler & keys','Clear the recording from all four pad banks and the keys that play them. Preserve the arrangement and Trace links.'],
  ['Entire studio','Detach a reference everywhere, including its cuts and pads. Use <b>New analysis</b> to clear the song itself.']
 ],tip:'Unloading keeps crate files and saved takes. Use <b>Undo</b> to restore a removal.'},
 {section:'Sound search',name:'Sample discovery',icon:'Search',title:'Find an uncredited sample',intro:'',steps:[
  ['Search without references','<b>Analyze</b> and <b>Local scan</b> check fingerprints at different speeds, forward and backward.'],
  ['Separate vocals','<b>Stem Fission</b> checks the backing and vocals after the mix. WebGPU is fastest. Choose <b>Mix only</b> to skip this pass without losing the mix scan.'],
  ['Verify archive leads','Use the arrow next to <b>Local scan</b> and choose <b>Scan &amp; verify</b>. Studio checks matching Library of Congress recordings and maps the passages. Your song stays on this device.'],
  ['Read the timeline','In <b>Trace → Fingerprint leads</b>, select a striped passage to see both song and source times.'],
  ['Compare the stereo channels','In <b>Evidence → Sound</b>, compare <b>Mix</b> with <b>Left</b>, <b>Right</b> or <b>L − R</b>. The difference can reveal sounds under a centered vocal.'],
  ['Hear what overlaps','Compare <b>Mix</b> and <b>Underneath</b>. Studio lowers matched recordings together. Gaps in the estimate are silent.'],
  ['Weigh the evidence','<b>Both fingerprints align</b> means two measurements agree. Verify timing with the source audio.'],
  ['Keep the map','Choose <b>File → Export passage map</b>, or ask to export the map as JSON.']
 ],tip:'The scan covers your whole song. Some source fingerprints cover only the first two minutes. See <b>File → Recording coverage</b> for details.'},
 {name:'Repeats & cuts',icon:'Repeat2',title:'Check a short sample',intro:'A repeat can come from a sample or a live performance.',steps:[
  ['Find music under a voice','<b>Shared across repeats</b> marks sounds that recur beneath other parts and match in the original mix.'],
  ['Listen for a repeat','Open <b>Evidence → Repeats</b> to hear both appearances. Choose <b>With gaps</b> to see stretches in amber where no match or fingerprint lead has been found.'],
  ['Check the gap','Choose a stretch and press <b>Play</b>. <b>Search by sound</b> checks that selection. For a gap under half a second, <b>Search full phrase</b> checks the longer interval shown.'],
  ['Choose your own cut','Press <b>Inspect</b> to focus on up to four seconds in Sniff. Adjust <b>Start</b> and <b>Length</b>, then choose <b>••• → Search selection by sound</b>. Try a distinctive two to four seconds.'],
  ['Inspect the search','In <b>Evidence → Sound</b>, expand the selections to see the checked passages. New leads appear in Trace.'],
  ['Save a selection','<b>Export selection map</b> saves these results on the original song clock. A manual selection leaves the full scan unchanged.']
 ],tip:'Studio checks short repeats separately. Both must match the same source passage.'},
 {name:'Sound catalogs',icon:'ListMusic',title:'Expand the sound search',intro:'Open <b>File → Sources &amp; tools</b>. <b>This song</b> shows which checks ran. Choose a catalog with leads to see those recordings.',steps:[
  ['Check the fingerprints','<b>AcoustID</b> shows how much of each recording is indexed. A match can suggest a source. A waveform comparison places it in Trace.'],
  ['Look up another edition','Search the <b>MusicBrainz</b> directory by artist or title. Open a credit and choose <b>Find fingerprint</b>, then <b>Check song</b>. You can also ask Astra.'],
  ['Add a playlist','Paste a public playlist or channel in Sniff and choose <b>Index</b>. Under <b>YouTube</b>, filter by sound or title only. A different length may mean another edit.'],
  ['Find the audio','Enable <b>Check public archives</b> or search <b>Wikimedia Commons</b> and <b>Internet Archive</b> directly. A catalog name alone cannot verify a sample.'],
  ['Check your own files','Choose <b>On this device → Source folder</b> to search unlabeled recordings. Files stay in the folder.'],
  ['Check connections','Open <b>Tools</b> to check model storage, clear downloads, get the source code or set the analysis time limit.']
 ],tip:'Browse credits offline. Only the selected recording ID goes to AcoustID for a directory lookup.'},
 {name:'Recording coverage',icon:'Gauge',title:'Which recordings can Studio compare?',intro:'Open <b>File → Recording coverage</b>. Studio compares Chromaprint fingerprints on this device and checks sound peaks when available.',steps:[
  ['Check a playlist','Choose a playlist or channel. <b>Title only</b> means there’s no fingerprint to compare. <b>Partial</b> covers part of a recording.'],
  ['Check the edition','<b>Near length</b> reaches within four seconds of the AcoustID recording’s end. <b>Full file</b> covers a contributor’s whole file. Either may be a different edit from the video.'],
  ['Request fingerprints','Filter by <b>Missing full files</b> and choose <b>Save request</b>. Use the offline <b>Archive tool</b> or <b>Command-line tool</b> on the computer with the recordings.'],
  ['Add the results','Choose <b>Add catalog</b> to open the measurements. Astra checks the Mac helper’s catalogs folder at the start of each analysis. <b>Sync Mac</b> checks it now.']
 ],tip:'<b>Two methods</b> means both checks agree on the timing. Verify the passage against source audio in <b>Trace</b>.'},
 {name:'Monitor audio',icon:'Headphones',title:'Hear the analysis',intro:'Monitor audio plays the short excerpts and A/B comparisons that Studio checks.',steps:[
  ['Turn previews on','In Sniff, open the <b>•••</b> menu above the waveform and check <b>Monitor audio</b>. During a run, the same switch is in the activity panel.'],
  ['Listen for the difference','A/B plays your song first, then the comparison.'],
  ['Work quietly','Turn it off for silence. <b>Excerpt</b> and <b>A / B</b> still work. Monitoring resets with each song.'],
  ['Follow the screen separately','Pause <b>Following</b> to look around during a scan. Monitoring continues.']
 ],tip:'Monitoring never opens the microphone or changes your results or mix.'},
 {section:'Studio',name:'Trace',icon:'AudioWaveform',title:'Follow every source',intro:'Each active reference has a color on the map.',steps:[
  ['Find a passage','Select a link and choose <b>Focus</b> to zoom in. The source and song have separate clocks. A repeated sound can have several target times.'],
  ['Hear the layers','Choose the layer count above the map to jump to the busiest overlap. Use <b>+ layers</b> below the map to step through the recordings playing there. Choose <b>Full map</b> to see the song again.'],
  ['Read Astra’s note','Select a source and choose <b>Checked at</b> to visit the passage Astra heard. <b>Unclear</b> means the audio was hard to judge. <b>Conflict</b> means it sounded different. Open <b>Evidence</b> for the full report.'],
  ['Check it by ear','Use <b>Replay cuts</b> to hear the phrase, target hits, source cuts and rebuilt chops. Step between matches to check the timing.'],
  ['Adjust a match','Use <b>Edit</b> to change a passage’s timing. <b>Save project</b> preserves your corrections separately from the original measurements.'],
  ['Take it to the mix','<b>Use linked cuts</b> replaces eligible mix cuts with measured source material. Choose <b>File → Export passage map</b> for a record of the matches.']
 ],tip:'Timing is approximate. “From this mix” can include other instruments.'},
 {name:'Arrange',icon:'Layers',title:'Edit the rebuild',intro:'The upper waveform shows the source of the selected chop.',steps:[
  ['Place a slice','Click a colored slice to hear it. Drag it down to add a placement. Drag a chop onto another to swap their positions.'],
  ['Loop and navigate','Drag across the ruler or target to loop a section. Use <b>+</b> and <b>−</b> to zoom, <b>0</b> to fit, or drag the bars to pan. Pinch over audio to zoom its timeline.'],
  ['Shape a chop','Drag the Pitch, Speed or Gain dial vertically. Double-click to reset. Open the sliders to trim, compare and confirm a match.'],
  ['Use the turntable','Choose a record and tap the vinyl. Drag to scratch, move the needle to cue or adjust Pitch. Double-click Pitch to reset. Play the rebuild underneath to practice.']
 ],tip:'<b>File → Save project</b> saves editable work with the audio. <b>Export WAV</b> renders the rebuild or the selected loop.'},
 {name:'Sampler & keys',icon:'Scissors',title:'Turn a phrase into pads',intro:'Open <b>Instruments → Sampler</b>. Pads and keys share a bank.',steps:[
  ['Set the region','Drag across the display to crop a pad. Drag an edge to refine the cut or Shift-drag to move it. <b>Trim</b> offers precise times, silence removal and WAV export.'],
  ['Chop and map','Press <b>Chop</b> to divide the region or tap live cuts with Space. <b>Map</b> shows how cuts land on pads and keys. Tap a cut to audition it.'],
  ['Choose how a hit ends','<b>One shot</b> plays once. <b>Loop</b> repeats until you tap again. <b>Choke</b> stops the previous sample on each hit. Turn it off to layer pads.'],
  ['Record a pattern','Choose a sound and tap steps, or use the red record button to capture the next bar. <b>Layer</b> includes the pattern in the exported mix.']
 ],tip:'Open the instrument’s <b>•••</b> menu for MIDI and pattern export.'},
 {name:'Drums & mixing',icon:'SlidersVertical',title:'Build and balance a pattern',intro:'',steps:[
  ['Play the drums','Tap the illustrated kit to audition each sound. Choose <b>Velocity</b> to set how hard a step plays.'],
  ['Draw steps in Grid','Each row plays a different sound. Drag from an empty cell to draw notes, or from a lit cell to erase them.'],
  ['Shape the mix','Open <b>Effects</b> to edit a channel’s signal path and step automation. The master EQ also affects exported WAVs. Speaker volume and mute affect monitoring only.'],
  ['Read the console','<b>Session</b> shows activity. <b>Stereo</b> and <b>Spectrum</b> show the master output. Brighter orange indicates stronger energy. Press <b>Hold</b> to freeze the display while playback continues.']
 ],tip:'Use <b>Save project</b> to keep pad assignments, the pattern and mix settings together.'},
 {name:'Shortcuts',icon:'Keyboard',title:'Keyboard shortcuts',intro:'Close the guide and leave text fields to use shortcuts.',keys:true,steps:[
  ['Space','Play or pause'],['← / →','Previous or next beat'],['[ / ]','Previous or next chop'],['L / G','Toggle loop or snap'],
  ['+ / − / 0','Zoom in, zoom out or fit'],['F / T','Fit or tile the Arrange windows'],['C','Create a chop'],['S / D','Split or duplicate a chop'],
  ['R / M','Reverse or mute a chop'],['⌘ / Ctrl + Z','Undo'],['⌘ / Ctrl + Shift + Z','Redo'],['⌘ / Ctrl + S','Save project'],['⌘ / Ctrl + K','Agent console'],['?','Open this guide']
 ]}
]
function guideDiagram(){
 // Highlight one matching phrase on two clocks.
 const bars=(y,offset)=>Array.from({length:134},(_,i)=>{
  const k=i-offset,focus=k>=0&&k<29,t=focus?k:i+y
  const h=Math.round(1+17*(.18+.82*Math.abs(Math.cos(t*.21)))*(.28+.72*Math.abs(Math.sin(t*1.413))))
  return '<path stroke="'+(focus?'#ffa05f':y<50?'#8ddcca':'#8aadbe')+'" d="M'+(103+i*3.27).toFixed(1)+' '+(y-h)+'v'+(h*2)+'"/>'
 }).join('')
 return '<svg class="guideDiagram" role="img" aria-label="Example of a reference passage matching a later section of the song" viewBox="0 0 560 106">'+
  '<path d="M303 13h95v28l-103 24v28h-95V65l103-24Z" fill="#ff8640" opacity=".12"/>'+
  '<path d="M303 9v32L200 65v32M398 9v32L295 65v32" fill="none" stroke="#ffa05f" opacity=".66"/>'+
  '<g stroke-width="1.9" stroke-linecap="round">'+bars(26,62)+bars(80,30)+'</g>'+
  '<g fill="#e6e5de" font-size="14"><text x="16" y="31">Song</text><text x="16" y="85">Reference</text></g></svg>'
}

function help(){
 const entries=studioGuide
 const directions=(index:number,extra='')=>{
  const item=entries[index]
  return '<button type="button" data-guide="'+index+'" '+extra+'>'+svg(item.icon,17)+'<span>'+esc(item.name)+'</span></button>'
 }
 openDialog('Using Sample Sniffer','<div id="studioGuide">'+
   '<div class="guideSide"><div class="guideSearch">'+svg('Search',17)+
   '<input type="search" placeholder="Search guide" aria-label="Search guide" id="guideSearch" autocomplete="off" maxlength="80" spellcheck="false">'+
   '<kbd aria-hidden="true">/</kbd><button id="guideClear" type="button" aria-label="Clear search" hidden>'+svg('X',16)+'</button></div>'+
   '<nav aria-label="Guide topics">'+entries.map((x,i)=>(x.section&&i?'<hr>':'')+directions(i)).join('')+'</nav>'+
   '<select id="guidePicker" aria-label="Guide topic">'+entries.map((x,i)=>
    (x.section?(i?'</optgroup>':'')+'<optgroup label="'+esc(x.section)+'">':'')+'<option value="'+i+'">'+esc(x.name)+'</option>').join('')+'</optgroup></select></div>'+
   '<div id="guideMain"><section id="guideArticle" aria-labelledby="guideHeading" tabindex="0"></section><div id="guideNav"></div></div>'+
   '<span class="guideSr" role="status" id="guideStatus"></span></div>')
 const root=$('studioGuide'),input=$('guideSearch'),picker=$('guidePicker'),article=$('guideArticle'),nav=$('guideNav')
 const header=dialog.querySelector('.dialogTitle h2')
 header.insertAdjacentHTML('afterbegin','<span aria-hidden="true" class="guideLogo"><i></i><i></i><i></i></span>')
 let current=0,match=false
 const plain=s=>s.replace(/<\/?b>/g,'').replaceAll('&amp;','&')
 const fields=x=>[x.name,x.title,x.intro,...x.steps.flat(),x.tip||''].map(plain)
 function show(i:number,focus=false,step?:number){
  const item=entries[i]
  if(!item)return
  current=i;match=false
  input.value='';$('guideClear').hidden=true;picker.value=String(i)
  for(const b of root.querySelectorAll('nav button')){
   if(Number(b.dataset.guide)===i)b.setAttribute('aria-current','page')
   else b.removeAttribute('aria-current')
  }
  if(focus)root.querySelector('nav [aria-current]')?.scrollIntoView({block:'nearest'})
  const list=item.steps.map(([title,body],k)=>'<li'+(step===k?' class="guideMatched"':'')+'>'+
   (item.keys?'<kbd>'+esc(title)+'</kbd><span>'+body+'</span>':
    '<span class="guideNumber" aria-hidden="true">'+(k+1)+'</span><div><h4>'+esc(title)+'</h4><p>'+body+'</p></div>')+'</li>').join('')
  article.innerHTML='<h3 id="guideHeading">'+esc(item.title)+'</h3>'+(item.intro?'<p class="guideIntro">'+item.intro+'</p>':'')+
    (i===0?guideDiagram():'')+'<ol class="'+(item.keys?'guideKeys':'guideSteps')+'">'+list+'</ol>'+
    (item.tip?'<aside>'+svg('Info',17)+'<span>'+item.tip+'</span></aside>':'')+
    (i===0&&typeof onReviewHost!=='undefined'&&onReviewHost?'<p class="reviewLinks"><a href="/about" target="_blank" rel="noopener noreferrer">Try a project</a><a href="/support" target="_blank" rel="noopener noreferrer">Support</a><a href="/privacy" target="_blank" rel="noopener noreferrer">Privacy</a></p>':'')
  nav.hidden=false
  nav.innerHTML=(i?'<button type="button" data-guide="'+(i-1)+'" aria-label="Previous topic, '+esc(entries[i-1].name)+'">'+svg('ChevronLeft',17)+'Back</button>':'')+
   '<button type="button" data-guide="'+((i+1)%entries.length)+'">'+esc(entries[(i+1)%entries.length].name)+svg('ChevronRight',17)+'</button>'
  article.scrollTop=0
  article.querySelector('.guideMatched')?.scrollIntoView({block:'nearest'})
  $('guideStatus').textContent=item.title
  if(focus)article.focus({preventScroll:true})
 }
 function search(){
  const query=input.value.toLowerCase().trim()
  if(!query){show(current);return}
  match=true;nav.hidden=true;$('guideClear').hidden=false
  const words=query.split(/\s+/)
  const includes=s=>words.every(w=>s.toLowerCase().includes(w))
  const rows=[]
  entries.forEach((item,i)=>{
   const all=fields(item)
   if(!includes(all.join(' ')))return
   const step=item.steps.findIndex(pair=>includes(plain(pair.join(' '))))
   const summary=step>=0?plain(item.steps[step].join(' · ')):all.find(includes)||plain(item.intro)
   rows.push({i,step,summary,rank:includes(item.name)?0:step>=0?1:2})
  })
  const count=rows.length+' topic'+(rows.length===1?'':'s')
  article.innerHTML='<h3 id="guideHeading">Search results</h3><p class="guideIntro">'+
    (rows.length?count+' for “'+esc(input.value.trim())+'”':'No matching topics. Try “audio”, “links” or “shortcuts”.')+'</p><div class="guideResults">'+
    rows.sort((a,b)=>a.rank-b.rank).map(({i,step,summary})=>'<button type="button" data-guide="'+i+'" data-step="'+step+'">'+
    svg(entries[i].icon,19)+'<span><b>'+esc(entries[i].name)+'</b>'+esc(summary)+'</span>'+svg('ChevronRight',17)+'</button>').join('')+'</div>'
  article.scrollTop=0
  $('guideStatus').textContent=count+' found'
 }
 root.onclick=e=>{
  const b=e.target.closest('[data-guide]')
  if(b)show(+b.dataset.guide,true,Number(b.dataset.step))
 }
 input.oninput=search
 picker.onchange=()=>show(+picker.value)
 $('guideClear').onclick=()=>{show(current);input.focus()}
 root.onkeydown=e=>{
  if(e.altKey||e.metaKey||e.ctrlKey||e.isComposing)return
  if(e.key==='Escape'&&match){e.preventDefault();show(current);input.focus();return}
  if(e.key==='/'&&e.target!==input){e.preventDefault();input.focus();return}
  if(e.target===input){
   const result=match&&article.querySelector('[data-guide]')
   if(result&&e.key==='Enter'){e.preventDefault();result.click()}
   if(result&&e.key==='ArrowDown'){e.preventDefault();result.focus()}
   return
  }
  if(e.target===picker)return
  const b=e.target.closest('[data-guide]')
  if(b&&['ArrowDown','ArrowUp'].includes(e.key)){
   e.preventDefault()
   const items=Array.from(b.parentElement.querySelectorAll('button'))
   items[items.indexOf(b)+(e.key==='ArrowDown'?1:-1)]?.focus()
  }
  if(!match&&['ArrowRight','ArrowLeft'].includes(e.key)){
   e.preventDefault();show(current+(e.key==='ArrowRight'?1:-1),true)
  }
 }
 show(0)
 const selected=root.querySelector('nav button[aria-current]')
 if(selected.offsetWidth)selected.focus({preventScroll:true});else article.focus({preventScroll:true})
}
