// The evidence desk displays measured events. All audition controls are local.
let sniffStart=0,sniffSpan=.5,sniffChoice=0,sniffRank=null,sniffBand='full',sniffMonitor=false,sniffSession=0
let sniffResidual=false
let sniffRunning=false,sniffSound=null,sniffLive=null,sniffNotice='',sniffHead=null
let refCursors=new WeakMap<AudioAsset,number>()
let lastRefIndex=-1,labRefSelected:AudioAsset|null=null
let monitoredSong:Float32Array|null=null
function resetSniff(){
 // A first analysis rebuilds the project around the same song. Keep the
 // producer's preview choice for that audio, even through a local scan.
 if(monitoredSong!==p.target.pcm)sniffMonitor=false
 monitoredSong=p.target.pcm
 refCursors=new WeakMap();lastRefIndex=-1;labRefSelected=null
 sniffResidual=false;sniffSession++;sniffRunning=false;sniffRank=sniffLive=null;sniffNotice='';sniffChoice=0;sniffBand='full'
 sniffStart=p.clips[0]?.at||0
 sniffSpan=p.clips.length?clamp(duration(p.clips[0]),.075,4):Math.min(2,secs(p.target))
}
function stopSniff(reason?:'navigate'|Event){
 // The director can move to Trace while an inspected excerpt is still playing.
 if(reason==='navigate'&&sniffHead?.monitor)return
 if(typeof stopMotionAudio==='function')stopMotionAudio()
 if(audition?.labRef)stopPreview(false)
 stopVoice(sniffSound);sniffSound=null;sniffHead=null
}
function sniffLog(line){
 // Run history lives in Activity. Leave this line for manual comparisons.
 sniffNotice=typeof runActive==='function'&&runActive()?'':String(line||'').slice(0,420)
 if(page==='rack'&&device==='sniff'&&$('labLog'))$('labLog').innerHTML=logHtml()
}
function logHtml(){
 const last=sniffNotice
 if(!last)return ''
 return '<li title="'+esc(last)+'">'+esc(last)+'</li>'
}
function sniffMatch(){return sniffRank?.results[sniffChoice]}
function compareSignal(original=false,r=sniffMatch()){
 if(!r||r.sourceStart===null)return
 const z={asset:r.asset,id:'check',start:r.sourceStart,end:r.sourceEnd}
 if(original)return cutAudio(z)
 return renderClip(assets(),[z],{...r,slice:z.id,fade:0})
}
function sniffTarget(){
 const raw=p.target.pcm.subarray(frame(sniffStart),frame(sniffStart+sniffSpan))
 const first=sniffRank?.subtracted
 if(first&&!sniffLive)return subtractPassage(raw,compareSignal(false,first))
 return raw
}
function hearSniff(pcm,source=false,raw=false,monitor=false){
 if(!pcm?.length)return notify('Compare a passage with a reference first.')
 if(typeof phono!=='undefined')phono.stop()
 stopSniff();stopMain();stopPattern();if(audition)stopPreview(false);modes()
 sniffSound=fireSignal([raw?pcm:forensics.isolate(pcm,sniffBand)])
 sniffHead={start:context.currentTime,length:pcm.length/44100,source,monitor}
}
// The optional monitor follows the actual WAV order. Any newer audition,
// navigation to another song or manual stop cancels the remaining previews.
function monitorTraceBatch(clips){
 const run=studioRun
 function next(i){
  if(!sniffMonitor||run!==studioRun||!runActive()||i>=clips.length)return
  hearSniff(clips[i],i%2===1,true,true)
  const voice=sniffSound
  voice?.addEventListener('ended',()=>{if(sniffSound===voice)next(i+1)},{once:true})
 }
 next(0)
}
// The desk uses the transport for full recordings. Excerpt length, band
// selection and match transforms apply only to the short audition controls.
function labSongPlay(){
 stopSniff()
 if(audition)stopPreview(false)
 if(mode!=='target')changeMode('target',true)
 else togglePlay()
 tickSniff()
}
function labSongSeek(t:number){
 stopSniff()
 if(audition)stopPreview(false)
 if(mode!=='target')changeMode('target')
 seek(clamp(t,0,secs(p.target)))
 setPassage(currentTime(),sniffSpan)
}
function labRawReference(){
 if(sniffLive||sniffMatch()?.sourceStart!=null||p.clips.length)return
 return p.refs.includes(labRefSelected)?labRefSelected:p.refs[0]
}
function refTime(a:AudioAsset){
 if(audition?.labRef===a)return clamp(audition.s.start+context.currentTime-started,0,secs(a))
 return refCursors.get(a)||0
}
function saveLabCursor(){
 const a=audition?.labRef
 if(a)refCursors.set(a,refTime(a))
}
function playLabRef(a:AudioAsset,from?:number){
 if(!a||busy||story)return
 if(typeof phono!=='undefined')phono.stop()
 const pause=audition?.labRef===a&&from===undefined
 stopSniff()
 if(audition)stopPreview(false)
 if(pause){tickSniff();return}
 stopMain();stopPattern()
 const end=secs(a),at=from??refTime(a),start=at>=end-.0001?0:Math.max(0,at)
 audition={labRef:a,resume:false,c:null,step:'raw',s:{id:'',asset:a.id,start,end}}
 emit(a.pcm,start,end,-1,()=>{
  if(audition?.labRef!==a)return
  stopPreview(false);refCursors.delete(a);updateRefControl(p.refs.indexOf(a))
 })
 const changed=labRawReference()&&labRawReference()!==a
 labRefSelected=a
 modes();if(changed)paintRack();else tickSniff()
}
function seekLabRef(a:AudioAsset,time:number){
 if(audition?.labRef===a)playLabRef(a,time)
 else refCursors.set(a,clamp(time,0,secs(a)))
 updateRefControl(p.refs.indexOf(a))
}
function labPlayState(el,active:boolean,label:string){
 if(!el||el.dataset.on===String(active))return
 el.dataset.on=String(active)
 const title=(active?'Pause ':'Play ')+label
 el.setAttribute('aria-label',title);el.title=title
 el.innerHTML=svg(active?'Pause':'Play',14)
}
function updateRefControl(i:number){
 const a=p.refs[i],bar=$('labRefSeek'+i)
 if(!a||!bar)return
 const t=refTime(a),clock=$('labRefTime'+i)
 labPlayState($('labRefPlay'+i),audition?.labRef===a,'full reference '+a.name)
 if(bar.dataset.drag)return
 bar.value=String(t)
 const text=timecode(t,0)+' / '+timecode(secs(a),0)
 if(clock.textContent!==text){clock.textContent=text;bar.setAttribute('aria-valuetext',text)}
}
function tickSniff(){
 const clock=$('labTime')
 if(!clock||!p.target.pcm.length)return
 const i=audition?.labRef?p.refs.indexOf(audition.labRef):-1
 if(lastRefIndex!==i&&lastRefIndex>=0)updateRefControl(lastRefIndex)
 if(i>=0)updateRefControl(i)
 lastRefIndex=i
 const song=mode==='target'&&playing,whole=secs(p.target)
 const t=clamp(mode==='source'?lastSourcePos:currentTime(),0,whole)
 const text=timecode(t,0)+' / '+timecode(whole,0)
 if(clock.textContent!==text){clock.textContent=text;$('labSong').setAttribute('aria-valuetext',text)}
 labPlayState($('labPlay'),song,'full song')
 const head=$('labHead'),source=$('labSourceHead')
 const dt=sniffHead&&context?context.currentTime-sniffHead.start:0
 if(sniffHead&&dt>=sniffHead.length)sniffHead=null
 const cursor=sniffHead&&!sniffHead.source?sniffStart+dt:t
 const value=String(+cursor.toFixed(3))
 if(head.dataset.value!==value){
  head.dataset.value=value;head.style.left=pct(cursor/whole)
  $('labSong').setAttribute('aria-valuenow',value)
 }
 const ref=labRawReference()
 if(ref){
  const time=refTime(ref),refClock=$('labRefClock')
  const stamp=timecode(time,0)+' / '+timecode(secs(ref),0)
  if(refClock&&refClock.textContent!==stamp)refClock.textContent=stamp
  labPlayState($('labRefStart'),audition?.labRef===ref,'reference waveform '+ref.name)
  source.hidden=false;source.style.left=pct(time/secs(ref))
  return
 }
 source.hidden=!sniffHead?.source
 if(!source.hidden)source.style.left=pct(dt/sniffHead.length)
}
function setPassage(start,span){
 if(!Number.isFinite(start+span))return notify('Enter seconds for the start and length.')
 sniffResidual=false;sniffSession++;stopSniff();sniffRunning=false;sniffRank=sniffLive=null;sniffChoice=0
 sniffStart=clamp(start,0,Math.max(0,secs(p.target)-.075));sniffSpan=clamp(span,.075,Math.min(4,secs(p.target)-sniffStart))
 paintRack()
}
function drawSniff(){
 if(!$('labSong'))return
 const ref=labRawReference(),length=secs(p.target),test=sniffTarget(),pair=ref?.pcm||secondSignal()
 displayWave($('labSong'),p.target.pcm,sniffStart/length,(sniffStart+sniffSpan)/length,p.clips.filter(c=>c.at<length).map(c=>c.at/length))
 displayWave($('labSample'),pair,0,1,[],'#f8c567')
 for(const [id,signal] of [['specA',test],['specB',pair]] as any){
   const start=id==='specB'&&ref?frame(refTime(ref)):0
   const x=forensics.isolate(signal.subarray(start,start+44100*12),sniffBand)
   const data=paintSpectrum($(id),x,0,x.length)
   if(data)connectLens($(id),data,x.length/44100,id==='specA'?sniffStart:start/44100)
   $(id).setAttribute('aria-label',(id==='specA'?'Selected target':'Comparison')+' spectrum from 40 Hz to 16 kHz')
 }
 const {bands,peaksHz,rmsDbfs}=forensics.inspect(test)
 drawBands($('bandValues'),bands,peaksHz,rmsDbfs)
}
function labRefRow(a:AudioAsset,i:number){
 const result=sniffRank?.results.find(m=>m.asset===a.id)
 const checked=result&&result===sniffMatch()&&!sniffLive
 return `<div class="labRecord" data-chosen="${!!checked}">
   <button id="labRefPlay${i}" class="cap labRefPlay" data-play-ref="${i}">${svg('Play',14)}</button>
   <span class="labRefName" draggable="true" title="${esc(a.name)}" data-play-ref="${i}">${esc(a.name)}</span>
   <button class="labMore" popovertarget="takeActions${i}" aria-label="Options for ${esc(a.name)}" title="Reference options">${svg('Ellipsis',18)}</button>
   <div class="studioMenu" id="takeActions${i}" popover="auto" role="group" aria-label="${esc(a.name)}">
    <button data-ref="${i}">${svg('ScanLine',15)}${result?'Show comparison':'Compare selection'}</button>
    <button data-promote="${i}">${svg('Disc3',15)}Swap with song</button>
    <button data-act="remove-${i}">${svg('X',15)}Unload…</button>
   </div>
   <input id="labRefSeek${i}" aria-label="Seek ${esc(a.name)}" type="range" min="0" max="${secs(a)}" step=".001" value="${refTime(a)}">
   <time id="labRefTime${i}"></time>
   ${result?`<small class="labScore">${esc(result.scoreLabel)}</small>`:''}
 </div>`
}
function bindLabRefs(){
 for(const b of $$('button[data-play-ref]'))b.onclick=()=>playLabRef(p.refs[+b.dataset.playRef])
 for(const trigger of $$('#unit [popovertarget]'))bindStudioMenu($(trigger.getAttribute('popovertarget')),trigger)
 for(const b of $$('.labRefName'))b.ondragstart=e=>{
   const ref=p.refs[+b.dataset.playRef]
   dragSleeve(e,sleeveItems().findIndex(item=>item.asset===ref))
 }
 for(const b of $$('[data-promote]'))b.onclick=()=>promoteReference(p.refs[+b.dataset.promote].id)
 for(const b of $$('[data-ref]'))b.onclick=()=>{
   const a=p.refs[+b.dataset.ref],choice=sniffRank?.results.findIndex(m=>m.asset===a.id)??-1
   if(choice<0)return startRank(a.id)
   sniffSession++;sniffRunning=false;sniffResidual=false;sniffChoice=choice;sniffLive=null;paintRack()
   if(sniffMatch()?.sourceStart!==null)hearSniff(compareSignal(),true)
 }
 p.refs.forEach((a,i)=>{
  const slider=$('labRefSeek'+i)
  slider.oninput=()=>{slider.dataset.drag='1';$('labRefTime'+i).textContent=timecode(+slider.value,0)+' / '+timecode(secs(a),0)}
  slider.onchange=()=>{delete slider.dataset.drag;seekLabRef(a,+slider.value)}
  slider.onpointercancel=()=>{delete slider.dataset.drag;updateRefControl(i)}
  updateRefControl(i)
 })
}
function paintSniff(){
 if(!p.target.pcm.length)return paintEmptyInvestigation()
 const r=sniffMatch(),valid=!sniffLive&&r&&r.sourceStart!==null,trial=lastInvestigationAB?.project===p&&lastInvestigationAB?.clips===stamp()
 const name=sniffResidual?'Remainder · '+r.name:sniffLive?sniffLive.message:valid?r.name+'  ·  '+timecode(r.sourceStart,3):'Rebuild'
 const ref=labRawReference(),ready=!ref&&!!(valid||sniffLive||p.clips.length)
 const scroll=$('labRefs')?.scrollTop||0
 const candidates=(typeof candidateRows==='function'?candidateRows():'')+(p.credits?.length?creditRows(p):'')
 const excerpt=+((sniffLive?.pcm?.length||0)/44100||sniffSpan).toFixed(3)+' s'
 $('unit').innerHTML=`<div class="voiceTop">${plate('SN–01','Sample investigation')}
 <div class="bankStrip">
  <button type="button" class="cap" popovertarget="passageTools" title="Passage tools" aria-label="Passage tools">${svg('Ellipsis',19)}</button>
  <div id="passageTools" popover="auto" role="group" class="studioMenu" aria-label="Passage tools">
   ${getSel()?'<button data-gear="useSelected">Use selected chop</button>':''}
   <button data-gear="searchCut">Search selection by sound</button>
   <button data-gear="chopSong">Chop to pads</button>
   ${valid?'<button data-gear="rawRef">Play original</button><button data-gear="residual">'+(sniffResidual?'Restore source':'Hear remainder')+'</button><button data-gear="mapRef">Assign to '+padTag(padIndex)+'</button>':''}
   ${trial?'<button data-gear="lastTrial">Play last test</button>':''}
   <label class="monitorChoice"><input type="checkbox" id="labListen" aria-labelledby="labListenLabel" aria-describedby="labListenHint" ${sniffMonitor?'checked':''}><span><b id="labListenLabel">Monitor audio</b><small id="labListenHint">Play excerpts and A/B comparisons as they’re checked.</small></span></label>
  </div>
 </div></div>
 <div class="labGrid${ready||ref?'':' soloSignal'}"><div class="labScope">
 <div class="labSignal labMaster" data-drop-role="song" title="Drop a song here">
  <div class="labPlayer"><button type="button" class="cap tangerine" data-gear="audTarget" id="labPlay" aria-label="Play full song">${svg('Play',14)}</button><strong title="${esc(p.target.name)}">${esc(p.target.name)}</strong><time id="labTime"></time></div>
  <div class="labWave"><canvas id="labSong" tabindex="0" role="slider" aria-label="Seek song" aria-valuemin="0" aria-valuemax="${secs(p.target)}"></canvas><i id="labHead" class="labPlayhead"></i></div>
  <canvas id="specA" class="labSpec"></canvas>
 </div>
 <div class="labRange labSelection"><label>Start <input id="labAt" type="number" step=".01" min="0" value="${sniffStart.toFixed(3)}"></label><label>Length <input id="labSpan" type="number" step=".025" min=".075" max="4" value="${sniffSpan.toFixed(3)}"></label>
 ${ink('excerpt',svg('Play',12)+(sniffRank?.subtracted&&!sniffLive?'Residual':'Excerpt'),'coal',false,'Play '+excerpt+' excerpt')+ink('rank',sniffRunning?'Cancel':p.refs.length?'Match selection':'Find repeat','tangerine')}</div>
 <div class="labSignal labTestScreen" data-drop-role="reference">
  <div>${ref?`<button type="button" class="cap" data-gear="audSource" id="labRefStart">${svg('Play',14)}</button><strong>${esc(ref.name)}</strong><time id="labRefClock"></time>`:ready?ink('audSource',svg('Play',12)+excerpt,'',false,'Play comparison excerpt'):''}${ready?'<strong>'+esc(name)+'</strong>':''}</div>
  <div class="labWave"><canvas id="labSample"></canvas><i class="labPlayhead" id="labSourceHead" hidden></i></div><canvas id="specB" class="labSpec"></canvas>

 </div>
 <div class="labRange labPlayback"><div id="bandValues"></div>${(ready?ink('hearAB','A / B','',false,'Play both excerpts'):'')+ink('silence',svg('Square',14),'',false,'Stop audition')}</div></div>
 <div class="labSide">
  <section class="labLibrary" data-drop-role="reference" title="Drop references here">
   <div class="labTitle"><b>References</b><span class="refBtns">${(p.refs.length||candidates)?ink('addRef',svg('Plus',16)+'Add','',false,'Add reference'):''}</span></div>
   <div id="labRefs">${p.refs.map(labRefRow).join('')+candidates||'<button data-gear="addRef" class="labRefDrop">+ Add reference</button>'}</div>
  </section>
  <div id="labFit">${valid?`<b>${r.reverse?'Reverse':'Forward'} · ${+r.rate.toFixed(4)}× · ${r.pitch} st</b><br>Spectral ${r.spectral.toFixed(3)} · Correlation ${r.correlation.toFixed(3)}<br>${sniffRank.ambiguous?'Close alternatives. ':''}${sniffResidual&&p.refs.length>1?'<div class="residualInfo">'+ink('other','Test remaining sources')+'</div>':''}`:''}</div>
 ${sniffLive?.stills?.length?'<div class="stillRow">'+sniffLive.stills.map(f=>'<figure><img alt="Video frame" src="data:image/jpeg;base64,'+esc(f.data)+'"><figcaption>'+timecode(f.time)+'</figcaption></figure>').join('')+'</div>':''}${reviewSession?.activity?'<div id="caseRackStatus"><strong id="caseRackLine"></strong><div><span id="caseRackScan"></span><button hidden data-gear="localPair" id="caseRackPair">Hear A/B</button></div></div>':''}<div id="recordSeat"></div><ol role="log" id="labLog">${logHtml()}</ol></div></div>`
 $('stepRack').innerHTML=''
 if(typeof mountRecordDock==='function')mountRecordDock()
 $('labListen').onchange=e=>{
  sniffMonitor=e.target.checked
  if($('runListen'))$('runListen').checked=sniffMonitor
  if(sniffMonitor)audio();else stopSniff()
 }
 const wave=$('labSong')
 if(typeof bindPassageDrag==='function')bindPassageDrag(wave)
 wave.onclick=e=>labSongSeek(e.offsetX/wave.clientWidth*secs(p.target))
 wave.onkeydown=e=>{
  const t=currentTime(),move={ArrowLeft:t-1,ArrowRight:t+1,Home:0,End:secs(p.target)-.075}
  if(!Object.hasOwn(move,e.key))return
  e.preventDefault();labSongSeek(move[e.key]);$('labSong')?.focus()
 }
 refreshCase()
 if(typeof syncMotionButtons==='function')syncMotionButtons()
 if(typeof syncActivityControls==='function')syncActivityControls()
 $('labSample').onclick=e=>ref?seekLabRef(ref,e.offsetX/e.target.clientWidth*secs(ref)):labAction(ready?'audSource':'addRef')
 for(const input of [$('labAt'),$('labSpan')])input.onchange=()=>setPassage(+$('labAt').value, +$('labSpan').value)
 bindLabRefs();$('labRefs').scrollTop=scroll
 drawSniff();tickSniff()
}
// A local repeat is evidence of reuse within this recording only. Scan two
// non-overlapping views so neither alignment nor rate refinement can reach
// the selected audio. Map the winning frames back into the song for A/B.
async function findSniffRepeat(target:AudioAsset,start:number,duration:number,valid:()=>boolean){
 const from=frame(start),end=frame(start+duration)
 const refs=[
  {id:'before',name:'Earlier',pcm:target.pcm.subarray(0,from)},
  {id:'after',name:'Later',pcm:target.pcm.subarray(end)}
 ].filter(ref=>ref.pcm.length>=(end-from)/2)
 if(!refs.length)return
 const rank=await forensics.rank({target:{...target,id:'query'},refs},{start,duration,valid})
 const repeat=rank.results.find(r=>r.scoreLabel==='Aligned')
 if(!repeat)return
 const offset=repeat.asset==='before'?0:end
 return {...repeat,asset:target.id,name:'Repeat in song',
   sourceStart:(frame(repeat.sourceStart)+offset)/44100,
   sourceEnd:(frame(repeat.sourceEnd)+offset)/44100}
}
async function startRank(asset?){
 if(sniffRunning){sniffSession++;sniffRunning=false;sniffLog('Comparison canceled.');return paintRack()}
 const project=p,token=++sniffSession,valid=()=>p===project&&sniffSession===token
 sniffSpan=Math.min(4,sniffSpan)
 sniffResidual=false;sniffRunning=true;sniffLive=null;sniffChoice=0;sniffRank=null
 const local=!p.refs.length
 sniffLog((local?'Looking for a repeat of ':'Testing '+(asset?1:p.refs.length)+' reference(s) at ')+timecode(sniffStart,3));paintRack()
 try{
  if(local){
   const repeat=await findSniffRepeat(project.target,sniffStart,sniffSpan,valid)
   if(!valid())return
   if(!repeat)return sniffLog('No clear repeat in this song.')
   sniffRank={results:[repeat]}
   if(typeof queueMotion==='function')queueMotion({kind:'localPair',result:{...repeat,start:sniffStart,duration:sniffSpan}})
   sniffLog('Repeat in song at '+timecode(repeat.sourceStart,3)+' · Source unknown')
   if(sniffMonitor)labAction('hearAB')
  }else await compareEvidence({start:sniffStart,duration:sniffSpan,asset},valid)
 }
 catch(e){if(valid())sniffLog(e.message)}
 finally{if(valid()){sniffRunning=false;paintRack()}}
}
function labAction(action,monitor=false){
 const [k,x]=action.split('-'),r=sniffMatch()
 switch(k){
 case 'rank':return startRank()
 case 'useSelected':{const c=getSel();return c?setPassage(c.at,duration(c)):notify('Select a chop in Trace first.')}
 case 'watchCuts':return typeof openStudioTrace==='function'?openStudioTrace():openMotion()
 case 'localPair':return playScanPair()
 case 'agentSniff':return analyzeCrateItem({asset:p.target,title:p.target.name})
 case 'catalog':return catalogDialog()
 case 'addRef':return chooseStudioTrack('reference')
 case 'changeSong':return chooseStudioTrack('song')
 case 'searchCut':return searchSoundSelection(sniffStart,sniffStart+sniffSpan)
 case 'chopSong':stopSniff();silence();modes();selectDevice('pads');return programDialog('chop',p.target.id)
 case 'showTrace':if(typeof openStudioTrace==='function'&&hasSourceMap())return openStudioTrace();switchPage('map');return
 case 'bandHelp':return bandGuide()
 case 'band':sniffBand=sniffBand===x?'full':x;paintRack();return
 case 'audTarget':return labSongPlay()
 case 'excerpt':return hearSniff(sniffTarget())
 case 'audSource':{
   const ref=labRawReference()
   return ref?playLabRef(ref):hearSniff(secondSignal(),true,!!sniffLive)
 }
 case 'residual':sniffResidual=!sniffResidual;paintRack();hearSniff(secondSignal(),true);return
 case 'other':return testRemainder()
 case 'rawRef':return hearSniff(compareSignal(true),true)
 case 'mapRef':
   if(!r||r.sourceStart===null)return
   rackEdit(()=>{
     const b=p.program.banks[p.program.bank]
     b.zones[padIndex]={id:zoneId(padIndex),asset:r.asset,start:r.sourceStart,end:r.sourceEnd}
     b.params[padIndex]={...blankPad(),reverse:r.reverse,rate:r.rate,gain:r.gain,pitch:0};linkProgram()
   })
   selectDevice('pads');if(r.pitch)notify('Mapped at tape speed. Independent pitch shift is available in Arrange.');return
 case 'hearAB':{
   const first=sniffTarget(),second=secondSignal()
   hearSniff(first,false,false,monitor)
   const playingA=sniffSound
   playingA?.addEventListener('ended',()=>{if(sniffSound===playingA)hearSniff(second,true,!!sniffLive,monitor)},{once:true});return
 }
 case 'evidence':return getInvestigationFindings().length?showInvestigationFindings():notify('No saved agent findings yet. Choose Analyze to start an investigation.')
 case 'lastTrial':return playInvestigationAB()
 case 'silence':stopSniff();silence();modes();return
 }
}
window.addEventListener('studio-evidence',(event:any)=>{
 const e=event.detail
 if(e.kind!=='finding')sniffLog(e.message)
 const clip=e.pcm?.length>0
 if(clip||e.kind==='rank'||e.kind==='candidate'){
  if(sniffRunning&&!p.refs.length){sniffSession++;sniffRunning=false}
  sniffResidual=false
 }
 if(clip&&(e.asset==='target'||e.kind==='trial')&&Number.isFinite(e.start)&&Number.isFinite(e.duration)){
   sniffStart=e.start;sniffSpan=e.duration;sniffRank=null;sniffChoice=0
 }
 if(e.kind==='rank'){
   if(e.result.subtracted)sniffLog('Residual after '+e.result.subtracted.name+' · Check for subtraction artifacts.')
   sniffStart=e.result.start;sniffSpan=e.result.duration;sniffRank=e.result;sniffLive=null;sniffChoice=0
 }else if(e.kind==='candidate'&&e.result?.sourceStart!==null){
   sniffLive={message:e.message,pcm:getAsset(e.asset)?.pcm.subarray(frame(e.start),frame(e.start+e.duration))}
 }else if(e.pcm?.length)sniffLive=e
 const onDesk=page==='rack'&&device==='sniff'
 if(onDesk)paintRack()
 const live=typeof runActive==='function'&&runActive()
 if(!sniffMonitor||(!onDesk&&!live))return
 if((clip||e.kind==='candidate'&&e.result?.sourceStart!=null)&&sniffLive?.pcm){
   hearSniff(sniffLive.pcm,e.asset!=='target',clip,live)
 }else if(e.kind==='rank'&&compareSignal())labAction('hearAB',live)
})
for(const type of ['studio-investigation','studio-bridge'])window.addEventListener(type,(e:any)=>{
 if(e.detail.kind!=='result')sniffLog(e.detail.message)
 if((e.detail.kind==='end'||e.detail.kind==='youtube')&&page==='rack'&&device==='sniff')paintRack()
})


function subtractPassage(test,estimate){
 const remaining=test.slice()
 for(let i=0;i<remaining.length;i++)remaining[i]-=estimate[i]||0
 return remaining
}
function secondSignal(){
 const estimate=sniffLive?.pcm||compareSignal()
 if(sniffResidual&&estimate)return subtractPassage(sniffTarget(),estimate)
 return estimate||renderMix(assets(),p.slices,p.clips,sniffStart,sniffStart+sniffSpan)
}
async function testRemainder(){
 const r=sniffMatch()
 if(!r||!sniffResidual||sniffRunning)return
 const residual=secondSignal(),parent=p,epoch=++sniffSession
 const valid=()=>parent===p&&epoch===sniffSession&&sniffResidual&&sniffMatch()===r
 const refs=p.refs.filter(a=>a.id!==r.asset&&a.id!==sniffRank?.subtracted?.asset&&sniffRank.results.find(m=>m.asset===a.id)?.scoreLabel!=='Same recording')
 if(!refs.length)return notify('No other reference to test.')
 sniffRunning=true;sniffLog('Testing remainder against '+refs.length+' other source(s).');paintRack()
 try{
   const alignments=sameLinkAudio(linkIndex,p)&&!linkIndex.pending?linkIndex.matches
    .filter(m=>m.at<sniffStart+residual.length/44100&&m.at+m.duration>sniffStart)
    .map(m=>({...m,at:m.at-sniffStart})):[]
   const result=await forensics.rank({target:{id:p.target.id,pcm:residual},refs},{duration:residual.length/44100,valid,alignments})
   if(!valid())return
   sniffLog('Remainder · '+result.results.map(q=>q.name+' · '+q.scoreLabel).join(' / '))
   openDialog('Other possible layers',`<p>After subtracting ${esc(r.name)} at ${timecode(sniffStart,3)}, listen for another phrase. Timing or pitch errors can leave an audible echo. The results below compare only this remainder.</p><div class="library">${result.results.map((q,i)=>`<div class="row"><div>${esc(q.name)}<small>${q.scoreLabel} · ${q.sourceStart===null?'No offset':timecode(q.sourceStart,3)+' · correlation '+q.correlation.toFixed(3)}</small></div><div class="spacer"></div>${q.sourceStart!==null?'<button class="btn" data-rest="'+i+'">Hear cut</button>':''}</div>`).join('')}</div><div class="dialogActions"><button id="restPlay" class="btn primary">Hear remainder</button><button class="btn" id="restSong">Hear mix</button></div>`)
   $('restPlay').onclick=()=>hearSniff(residual,true)
   $('restSong').onclick=()=>hearSniff(sniffTarget())
   for(const b of $$('[data-rest]'))b.onclick=()=>{
     const q=result.results[+b.dataset.rest]
     if(!valid())return dialog.close()
     hearSniff(renderClip(assets(),[{asset:q.asset,id:'other',start:q.sourceStart,end:q.sourceEnd}],{...q,slice:'other'}),true)
   }
   dialog.addEventListener('close',stopSniff,{once:true})
 }catch(e){if(valid())sniffLog(e.message)}
 finally{if(epoch===sniffSession){sniffRunning=false;paintRack()}}
}

