function pick(c,hear=true){
 if(!c||story||busy)return
 selected=c.id;allCopies=false
 if(!playing&&mode!=='source')pos=c.at
 if(zoom>1)revealPlacement(c)
 render();if(hear)preview(c)
}
function pickCut(s){
 const c=(getSel()?.slice===s.id?getSel():ordered().find(k=>k.slice===s.id))
 if(c)pick(c,false)
 sourceView(s.asset,true);preview(c,'raw',s)
}
function snapTo(t){const phase=p.beatOffset||0;return snap&&t>0?Math.max(0,phase+Math.round((t-phase)/beat()*4)*beat()/4):Math.max(0,t)}
function split(c){
 const len=duration(c)
 if(len<.04)return notify('Chop is too short to split.')
 let x=currentTime()-c.at;if(x<.02||x>len-.02)x=len/2
 commit(()=>{
   const b={...c,id:id(),at:c.at+x,edited:true}
   const left=c.reverse?'trimEnd':'trimStart',right=c.reverse?'trimStart':'trimEnd'
   b[left]=(c[left]||0)+x*c.rate;c[right]=(c[right]||0)+(len-x)*c.rate
   c.edited=true;p.clips.push(b);selected=b.id;allCopies=false
 })
}
function duplicate(c){
 commit(()=>{
  let at=c.at+duration(c)
  for(const a of ordered())if(a.at<at+duration(c)-.0001&&a.at+duration(a)>at+.0001)at=a.at+duration(a)
  const added={...c,id:id(),edited:true,at}
  p.clips.push(added);selected=added.id;allCopies=false
 })
}
function step(dir){
 if(story)return jumpStory(story.index+dir)
 if(mode==='source'){
    const t=clamp(currentTime()+dir*beat(),sourceStart,sourceEnd)
    if(playing)startMain(t);else {pos=t;updateCursors()};return
 }
 seek(dir<0?Math.max(region()[0],currentTime()-beat()):Math.min(region()[1],currentTime()+beat()))
}
function act(a){
 if(busy&&a!=='cancel')return
 const c=getSel()
 if(a.startsWith('mode-'))return changeMode(a.slice(5),false)
 if(a.startsWith('remove-'))return unloadDialog(p.refs[+a.slice(7)]?.id)
 if(a.startsWith('reattach-')){
   const ref=p.backing?.[+a.slice(9)]
   if(!ref||linkBlocked()||runActive())return
   dialog.close();attachReferences([ref]);resetSniff();render();if(page==='map')openStudioTrace()
   return
 }
 if(a.startsWith('alt-')&&c)return commit(()=>{
   const alt=c.alternatives.splice(+a.slice(4),1)[0]
   const {id,alternatives,...old}=c
   alternatives.push(old);Object.assign(c,alt,{confirmed:false})
 })
 switch(a){
 case 'manual':p.target.pcm.length?manualChop():chooseStudioTrack('song');break
 case 'help':help();break
 case 'spectrum':spectral=!spectral;layoutTracks();toolbar();updateCursors();break
 case 'agent':reviewMenu();break
 case 'chatReview':offerChatReview();break
 case 'startAgent':startReview();break
 case 'stopAgent':endReview();break
 case 'applyAgent':auditionEdits(true);$('agentLabel').textContent='Agent review';break
 case 'previewAgent':auditionEdits();break
 case 'forget':proposal=null;$('agentLabel').textContent='Agent review';dialog.close();break
 case 'packet':downloadPacket();break
 case 'loadEdits':loadProposal();break
 case 'crates':openCrates();break
 case 'addlink':addTrackDialog();break
 case 'cue':cueSleeve();break
 case 'nextRecord':case 'prevRecord':cycleSleeve(a==='nextRecord'?1:-1);break
 case 'close':dialog.close();break
 case 'project':projectMenu();break
 case 'import':filesDialog();break
 case 'newAnalysis':newInvestigation();break
 case 'unload':unloadDialog();break
 case 'sourceDesk':openSources();break
 case 'sourceFolder':sourceFolder.open();break
 case 'collections':openTitleLibrary();break
 case 'recordingCoverage':void openTransferDesk();break
 case 'sources':libraryDialog();break
 case 'targetFile':case 'sourceFiles':case 'projectFile':$(a).click();break
 case 'export':exportDialog();break
 case 'wav':case 'wavLoop':exportWav(a==='wavLoop');break
 case 'save':
  try{download(serializeProject(p),p.target.name+'.sniff');dialog.close();notify('Project saved with its audio.')}catch(e){dialog.close();notify(e.message)}break
 case 'proceed':dialog.close();pending?.();pending=null;break
 case 'chooseRef':chooseStudioTrack('reference');break
 case 'cancel':cancelWork();break
 case 'play':if(typeof phono!=='undefined'&&phono.on&&!playing&&!story&&!audition)phono.toggle();else if(typeof patternPlaying==='function'&&patternPlaying())stopPattern();else togglePlay();break
 case 'muteMaster':muted=!muted;if(bus)bus.gain.value=muted?0:volume;modes();break
 case 'loop':looping=!looping;if(playing)startMain(currentTime());modes();break
 case 'watch':watch();break
 case 'finish':exitStory(true);break
 case 'pauseStory':pauseStory();break
 case 'speed':
  if(story){const paused=story.paused;if(!paused)pauseStory()
   story.speed=story.speed===1?1.5:story.speed===1.5?2:1
   if(flight)flight.pause()
   if(!paused)pauseStory();toolbar()}break
 case 'accumulate':hearSoFar();break
 case 'back':case 'forward':step(a==='back'?-1:1);break
 case 'unselect':p.range=null;if(playing)startMain(currentTime());render();break
 case 'scanRange':replaceAfterCheck(()=>runAnalysis(p.target,p.refs,p.range));break
 case 'snap':snap=!snap;toolbar();break
 case 'fitTimeline':setZoom(1);break
 case 'focusPlacement':focusPlacement();break
 case 'in':case 'out':setZoom(zoom*(a==='in'?2:.5));break
 case 'undo':case 'redo':historyStep(a==='redo');break
 case 'reset':commit(()=>{p.clips=structuredClone(p.baseline);allCopies=false});break
 case 'split':if(c)split(c);break
 case 'dup':if(c)duplicate(c);break
 case 'delete':if(c)commit(()=>{p.clips=p.clips.filter(a=>a!==c);allCopies=false});break
 case 'reverse':case 'mute':case 'solo':if(c){updateCut({[a]:!c[a]});if(a==='reverse'&&!playing)preview(getSel())}break
 case 'confirm':if(c)updateCut({confirmed:!c.confirmed});break
 case 'detail':showDetails=true;inspector();break
 case 'hear':preview(c,'raw');break
 case 'compare':preview(c,'compare');break
 }
}
document.addEventListener('click',e=>{
 const el=(e.target as HTMLElement).closest('button') as HTMLElement
 if(!el)return
 if(el.dataset.act){
  if(dialog.classList.contains('detailsView')&&['delete','compare','confirm'].includes(el.dataset.act)){showDetails=false;dialog.close()}
  if(el.classList.contains('trackbtn'))changeMode(el.dataset.act.slice(5),true)
  else act(el.dataset.act)
 }else if((e as MouseEvent).detail===0){
  if(el.dataset.clip)pick(p.clips.find(c=>c.id===el.dataset.clip))
  if(el.dataset.cut)pickCut(getSlice(el.dataset.cut))
 }
})
let drag=null
function onLaneDown(ev){
 if(busy||story||ev.button!==0)return
 const el=ev.target.closest('.piece')
 if(ev.currentTarget.id==='source'&&!el){
  const rail=ev.currentTarget,r=rail.getBoundingClientRect()
  const at=sourceAxis.lo+clamp((ev.clientX-r.left)/r.width,0,1)*sourceAxis.width
  rail.setPointerCapture(ev.pointerId)
  drag={kind:'sourcePan',r,time:at,startX:ev.clientX,startY:ev.clientY,left:sourceAxis.lo,moved:false}
  return
 }
 const r=$('target').getBoundingClientRect()
 const time=clamp((ev.clientX-r.left)/r.width,0,1)*viewWidth()+viewStart
 const captured=el||ev.currentTarget
 captured.setPointerCapture(ev.pointerId)
 drag={startX:ev.clientX,startY:ev.clientY,r,time,el,kind:el?.dataset.clip?'clip':el?'cut':'loop',clip:p.clips.find(a=>a.id===el?.dataset.clip),moved:false}
}
for(const lane of ['target','source','ruler','rebuild'])$(lane).addEventListener('pointerdown',onLaneDown)
function dragEnd(ev,cancel=false){
 if(!drag)return
 const {el,moved,kind,clip,time,ghost,at,to}=drag
 drag=null;ghost?.remove()
 if(cancel)return
 if(kind==='sourcePan'){
  if(!moved){
   const was=playing
   if(mode!=='source')changeMode('source')
   else if(audition)stopPreview(false)
   pos=time
   if(was)startMain(time)
   updateCursors()
  }
  return
 }
 if(kind==='loop'){
   if(!moved){
     const c=clipAt(time)
     if(c)pick(c,false)
     seek(time);return
   }
   const left=snapTo(Math.min(time,to)),right=Math.min(projectEnd(),snapTo(Math.max(time,to)))
   if(right-left>.025){p.range=[left,right];looping=true;if(mode==='source')changeMode('target');seek(left)}
   render();return
 }
 if(moved){
   const r=$('rebuild').getBoundingClientRect()
   if(ev.clientY<r.top-28||ev.clientY>r.bottom+28||at===undefined)return
   const other=p.clips.find(c=>c!==clip&&Math.abs(c.at-at)<.025)
   commit(()=>{
    if(clip){if(other)other.at=clip.at;clip.at=at;selected=clip.id;clip.edited=true}
    else {
      const n={id:id(),slice:el.dataset.cut,at,rate:1,reverse:false,pitch:0,gain:1,score:0,edited:true}
      if(other)p.clips=p.clips.filter(k=>k!==other)
      p.clips.push(n);selected=n.id
    }
    allCopies=false
   })
   if(!playing)preview(getSel())
 }else if(clip)pick(clip)
 else if(el)pickCut(getSlice(el.dataset.cut))
}
window.addEventListener('pointermove',ev=>{
 if(!drag)return
 const {startX,startY,r,time,el,kind,clip}=drag
 const dx=ev.clientX-startX
 if(!drag.moved&&Math.abs(dx)+Math.abs(ev.clientY-startY)<5)return
 drag.moved=true
 if(kind==='sourcePan'){
  moveSource(drag.left-dx*sourceAxis.width/r.width)
  requestArrange()
  return
 }
 const to=drag.to=clamp((ev.clientX-r.left)/r.width,0,1)*viewWidth()+viewStart
 if(kind==='loop'){
   if(!drag.ghost){
    drag.ghost=document.createElement('div');drag.ghost.className='dragregion';$('target').appendChild(drag.ghost)
   }
   drag.ghost.style.left=pct(xAt(Math.min(time,to)));drag.ghost.style.width=pct(Math.abs(time-to)/viewWidth())
   return
 }
 const at=drag.at=clamp(snapTo(clip?clip.at+dx/r.width*viewWidth():to),0,Math.max(0,projectEnd()-.01))
 const rr=$('rebuild').getBoundingClientRect()
 if(!drag.ghost){
   const g=drag.ghost=el.cloneNode(true)
   g.className='piece flying';g.removeAttribute('data-clip');g.removeAttribute('data-cut')
   const s=getSlice(el.dataset.cut||clip.slice)
   g.style.width=Math.min(r.width,r.width*(clip?duration(clip):s.end-s.start)/viewWidth())+'px';g.style.height=rr.height-12+'px'
   document.body.appendChild(g)
   waveform(g.querySelector('canvas'),clip?rendered(clip):cutAudio(s),colorOf(s.id))
 }
 drag.ghost.style.left=r.left+xAt(at)*r.width+'px'
 drag.ghost.style.top=(clip?rr.top+6:ev.clientY-rr.height/2)+'px'
})
window.addEventListener('pointerup',ev=>dragEnd(ev))
window.addEventListener('pointercancel',ev=>dragEnd(ev,true))
function setDial(key,v){
 const [_,min,max,step]=knobDefs[key]
 const value=clamp(Math.round(v/step)*step,min,max)
 updateCut({[key]:key==='gain'?10**(value/20):value})
 if(!playing)preview(getSel())
}
$('inspector').addEventListener('pointerdown',ev=>{
 const d=ev.target.closest('[data-dial]')
 if(!d)return
 ev.preventDefault()
 const key=d.dataset.dial,input=d.querySelector('input'),[_,min,max,step]=knobDefs[key],start=ev.clientY,startX=ev.clientX,v=+input.value
 d.setPointerCapture(ev.pointerId)
 d.onpointermove=e=>{
   const n=clamp(v+Math.round(((start-e.clientY+e.clientX-startX)/145)*(max-min)/step)*step,min,max)
   input.value=n
   const f=(n-min)/(max-min)
   d.firstChild.style.setProperty('--turn',f*270-135+'deg')
   d.firstChild.style.setProperty('--arc',f*270+'deg')
   d.querySelector('strong').textContent=knobLabel(key,+n.toFixed(3))
 }
 d.onpointercancel=()=>{d.onpointermove=null;d.onpointerup=null;inspector()}
 d.onpointerup=()=>{d.onpointermove=null;d.onpointerup=null;if(+input.value!==v)setDial(key,+input.value)}
})
$('inspector').addEventListener('dblclick',ev=>{
 const d=ev.target.closest('[data-dial]');if(d)setDial(d.dataset.dial,d.dataset.dial==='rate'?1:0)
})
document.addEventListener('input',e=>{
 const el=e.target as any
 if(el.id==='volume'){volume=+el.value;muted=false;if(bus)bus.gain.value=volume;modes()}
 if(el.id==='zoom'){setZoom(2**+el.value,false);el.style.setProperty('--value',pct(+el.value/+el.max))}
 if(el.id==='scrub'&&story){
   const was=story.paused;story.paused=true;story.scrubbing=true;jumpStory(+el.value);story.scrubbing=false;story.manualPause=was
 }
})
document.addEventListener('change',e=>{
 const el=e.target as any
 if(el.id==='copies'){allCopies=el.checked;return}
 if(el.id==='zoom')drawArrange()
 if(el.id==='scrub'&&story&&story.paused)pauseStory()
 if(el.closest('[data-dial]'))setDial(el.closest('[data-dial]').dataset.dial,+el.value)
 if(el.dataset.field){
   const key=el.dataset.field,c=getSel(),s=getSlice(c.slice)
   let val=clamp(+el.value,0,+el.max)
   if(key!=='at')val/=1000
   if(key.startsWith('trim')){
    const counterparts=p.clips.filter(k=>k.id===c.id||(allCopies&&k.slice===c.slice))
    val=Math.max(0,Math.min(val,s.end-s.start-.01-Math.max(...counterparts.map(k=>k[key==='trimStart'?'trimEnd':'trimStart']||0))))
   }
   if(key==='at')commit(()=>{c.at=val;editClip(c)})
   else updateCut({[key]:val})
 }
})
document.addEventListener('keydown',e=>{
 if(e.defaultPrevented||dialog.open||cratePanel.open||busy||(e.target as HTMLElement).matches('input, textarea, select'))return
 if(e.code==='Space'&&e.target.closest?.('#deck button,#crate button,.voiceSwitch button,[data-voice],#sampleScope button,#rhythmScope,#patternScreen button,.scopeKeys button,.monitorGlass button,#fxScreen button,#fxSteps button,#devices button,.matrixControls button'))return
 let key=e.key.toLowerCase()
 if(typeof sourceMapOpen==='function'&&sourceMapOpen()&&page==='map'){
  if((e.metaKey||e.ctrlKey)&&key==='z'&&mapEditing){e.preventDefault();timeHistory(e.shiftKey);return}
  if(!e.metaKey&&!e.ctrlKey&&['s','c','d','m','r','delete','backspace','[',']'].includes(key))return
 }
 if(e.metaKey||e.ctrlKey){
   if(key==='z'){e.preventDefault();historyStep(e.shiftKey)}else if(key==='s'){e.preventDefault();act('save')}
   return
 }
 if(key==='escape'&&story){exitStory();return}
 if(key===' '||key==='arrowright'||key==='arrowleft'){
   e.preventDefault();act(key===' '?'play':key==='arrowright'?'forward':'back');return
 }
 if(story)return
 if(key==='['||key===']'){
   const all=ordered(),n=all.indexOf(getSel())
   pick(all[(n+(key==='['?-1:1)+all.length)%all.length]);return
 }
 if(/^[1-9]$/.test(key)&&p.slices[+key-1])return hitPad(p.slices[+key-1])
 const operation=({'?':'help',l:'loop',g:'snap',c:'manual',s:'split',d:'dup',m:'mute',r:'reverse',delete:'delete',backspace:'delete'})[key]
 if(operation){e.preventDefault();act(operation)}
})
$$('[data-i]').forEach(b=>b.outerHTML=svg(b.dataset.i,b.dataset.i==='CircleHelp'?21:18))
let resizeTimer
window.onresize=()=>{clearTimeout(resizeTimer);resizeTimer=setTimeout(()=>{layoutTracks();updateCursors()},80)}
