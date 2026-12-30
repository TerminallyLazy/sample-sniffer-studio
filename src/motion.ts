// The floating trace stays mounted while the rack repaints. Its history
// contains spans into the open project, never extra copies of recordings.
const motionDesk=$('motionDesk')
let motionSteps:MotionFrame[]=[],motionDeck:MotionFrame[]=[],motionIndex=-1,motionCut=-1
const motionMeasured=new Map<AudioAsset,MotionFrame>()
let motionBrowsing=false
let motionVoice=null,motionTick=0,motionDrag=null,motionPosition=null,motionLast=null
const motionButton=(id,icon,label,text='')=>`<button id="${id}" aria-label="${label}" title="${label}">${icon?svg(icon,16):''}${text}</button>`
motionDesk.innerHTML=`<div class="motionBar" id="motionHandle">
 ${svg('GripVertical',16)}<strong id="motionTitle" role="status"></strong>
 ${motionButton('motionAll','Layers','Show full map','Full map')}
 <select id="motionRecord" aria-label="Choose source recording" hidden></select>
 ${motionButton('motionFollow','Radio','Follow activity','Follow')}
 ${motionButton('motionHelp','CircleHelp','Explain this trace')}
 ${motionButton('motionExpand','Maximize2','Expand trace')}
 ${motionButton('motionClose','X','Close sample trace')}</div>
 <div id="sourceMap" tabindex="0" aria-label="Passages across all source recordings"></div>
 <div id="motionCanvas"></div>
 <div id="motionCuts"></div>
 <div class="motionBar motionTransport">
 ${motionButton('motionSource','Play','Play source','Source')}
 ${motionButton('motionAB','ArrowLeftRight','Compare source then target','A / B')}
 ${motionButton('motionTarget','Play','Play target','Target')}
 ${motionButton('motionStop','Square','Stop audition')}
 <span class="spacer"></span>
 ${motionButton('motionHistory','','Review recent tests','Tests')}
 ${motionButton('motionPrev','ChevronLeft','Previous test')}<output id="motionIndex"></output>${motionButton('motionNext','ChevronRight','Next test')}
 ${motionButton('motionReplay','RotateCcw','Replay animation','Replay')}
 </div>`
function syncMotionButtons(){
 const split=motionDesk.classList.contains('docked')&&document.body.classList.contains('flowSplit')&&(page==='rack'||page==='studio')
 if(!motionDesk.hidden&&(!p.target.pcm.length||story||!split&&!isMap()&&(page!=='rack'||device!=='sniff')))hideMotion(false)
}
function pauseMotionFollow(){
 if(typeof setStudioFollow==='function'&&isFollowingStudio())setStudioFollow(false)
}
function hideMotion(manual=true){
 motionDesk.hidden=true;stopMotionAudio()
 if(manual){
   pauseMotionFollow()
   window.dispatchEvent(new CustomEvent('traceclosed'))
 }
}
function resetMotion(){
 hideMotion(false);motionSteps=[];motionDeck=[];motionIndex=motionCut=-1;motionLast=null;motionPosition=null;motionBrowsing=false
 motionMeasured.clear();resetSourceMap()
 motionDesk.classList.remove('wide')
 $('motionCanvas').replaceChildren()
 $('motionRecord').replaceChildren();delete $('motionRecord').dataset.options
}
function arrangeMotion(){
 if(motionDesk.hidden)return
 const wide=motionDesk.classList.contains('wide')
 if(!wide&&motionDesk.classList.contains('docked')){
   for(const key of ['width','left','top'])motionDesk.style.removeProperty(key)
   return
 }
 const surface=page==='rack'&&device==='sniff'&&$('labSong')?.closest('.labScope')?.getBoundingClientRect()
 const width=wide?Math.min(1530,innerWidth-28):Math.min(innerWidth-20,surface?.width?Math.max(740,surface.width+14):1060)
 motionDesk.style.width=width+'px'
 const x=wide?(innerWidth-width)/2:motionPosition?.x??(surface?surface.left+(surface.width-width)/2:(innerWidth-width)/2)
 const height=motionDesk.offsetHeight
 const y=wide?(innerHeight-height)/2:motionPosition?.y??(surface?surface.top+10:(innerHeight-height)/2-8)
 motionDesk.style.left=clamp(x,8,Math.max(8,innerWidth-width-8))+'px'
 motionDesk.style.top=clamp(y,8,Math.max(8,innerHeight-height-(wide?8:Math.min(85,innerHeight*.1))))+'px'
}
function showMotion(frameIndex=motionDeck.length-1,animate=true){
 if(!motionDeck[frameIndex])return
 const wasHidden=motionDesk.hidden
 stopMotionAudio()
 motionDesk.classList.remove('overview')
 caseShow('motionAll',!motionDesk.classList.contains('docked')&&hasSourceMap())
 caseShow('motionReplay',true)
 motionIndex=frameIndex
 const view=motionDeck[frameIndex]
 motionDesk.hidden=false
 const wide=motionDesk.classList.contains('wide')
 $('motionExpand').title=wide?'Restore size':'Expand trace'
 $('motionExpand').setAttribute('aria-label',$('motionExpand').title)
 $('motionExpand').innerHTML=svg(wide?'Minimize2':'Maximize2',16)
 motionCut=view.edges.length?0:-1
 caseText('motionTitle',view.label)
 caseShow('motionSource',!!view.source)
 caseShow('motionAB',!!view.source)
 const source=view.source?.asset
 const sourceRole=source===p.target?view.kind==='repeat'?'Repeat':'In mix':view.edges.length?'Source':'Candidate'
 $('motionSource').lastChild.textContent=sourceRole
 $('motionSource').title='Play '+sourceRole.toLowerCase()
 $('motionSource').setAttribute('aria-label',$('motionSource').title)
 fillMotionRecord(source)
 const prev=motionDeck[frameIndex-1]
 const entering=wasHidden||prev&&prev.source?.asset!==view.source?.asset
 $('motionCuts').innerHTML=view.edges.map((e,i)=>`<button data-cut-number="${i}" aria-label="Select ${e.passage||e.windowOnly?'passage':'cut'} ${e.passage??i+1}">${String(e.passage??i+1).padStart(2,'0')}</button>`).join('')+'<output id="motionTimes"></output>'
 caseShow('motionCuts',!!view.edges.length)
 arrangeMotion()
 drawMotionSVG($('motionCanvas'),view,animate&&!reduced.matches,motionCut)
 for(const b of $$('#motionCuts button')){
  const edge=$('motionCanvas').querySelector('[data-motion-edge="'+b.dataset.cutNumber+'"]')
  if(edge)b.style.setProperty('--edge',edge.style.color)
 }
 selectMotionCut(motionCut)
 updateMotionBar()
 arrangeMotion()
 if(entering&&animate&&!reduced.matches&&!motionDesk.classList.contains('docked'))motionDesk.animate(
   [{opacity:.45,transform:'translateY(12px) scale(.974)'},{opacity:1,transform:'none'}],
   {duration:350,easing:'cubic-bezier(.16,.82,.26,1)'})
}
function selectMotionCut(i){
 const e=motionDeck[motionIndex]?.edges[i]
 if(!e)return
 motionCut=i
 setMotionSVGSelection($('motionCanvas'),i)
 for(const b of $$('#motionCuts button'))b.setAttribute('aria-pressed',String(+b.dataset.cutNumber===i))
 const speed=e.rate??(e.sourceEnd-e.sourceStart)/(e.targetEnd-e.targetStart)
 caseText('motionTimes',timecode(e.sourceStart,3)+' → '+timecode(e.targetStart,3)+
  (e.reverse?' · Reverse':'')+(Math.abs(speed-1)>.0005?' · '+Number(speed.toFixed(3))+'×':'')+(e.pitch?' · '+e.pitch+' st':''))
}
function refreshMotionFollow(){
 const on=typeof isFollowingStudio==='function'&&isFollowingStudio()
 const b=$('motionFollow')
 b.setAttribute('aria-pressed',String(on))
 b.title=on?'Pause following':'Follow activity'
 b.setAttribute('aria-label',b.title)
 b.lastChild.textContent=on?'Following':'Follow'
}
function updateMotionBar(){
 if(typeof syncWorkspaceControls==='function')syncWorkspaceControls()
 refreshMotionFollow()
 if(sourceMapOpen())return
 $('motionPrev').disabled=motionIndex<=0
 $('motionNext').disabled=motionIndex>=motionDeck.length-1
 caseText('motionIndex',(motionIndex+1)+' / '+motionDeck.length)
 for(const id of ['motionPrev','motionNext','motionIndex'])caseShow(id,motionDeck.length>1)
 for(const id of ['motionPrev','motionNext']){
   const b=$(id)
   b.title=(id==='motionPrev'?'Previous ':'Next ')+(motionBrowsing?'test':motionDeck[motionIndex]?.kind==='linked'?'passage group':'group of cuts')
   b.setAttribute('aria-label',b.title)
 }
 caseShow('motionHistory',motionSteps.length>0)
 const b=$('motionHistory')
 b.textContent=motionBrowsing?'Cuts':'Tests'
 b.title=motionBrowsing?'Show source cuts':'Review recent tests'
 b.setAttribute('aria-label',b.title)
}
function fillMotionRecord(source?:AudioAsset){
 const b=$('motionRecord')
 const refs=p.refs.filter(a=>a.pcm?.length&&a.pcm!==p.target.pcm&&a.id!==p.target.id)
 const rows=source===p.target||!refs.length?[p.target,...refs]:refs
 caseShow('motionRecord',!!refs.length)
 if(b.hidden)return
 const options=(motionDesk.classList.contains('docked')?'':'<option value="">All sources · '+refs.length+'</option>')+rows.map(a=>'<option value="'+esc(a.id)+'">'+esc(a===p.target?'From this mix':a.name)+'</option>').join('')
 if(b.dataset.options!==options){b.innerHTML=options;b.dataset.options=options}
 b.value=source?.id||''
 b.title='Switch source · '+(source||p.target).name
}
function motionGroup(input:MotionFrame[]){
 const last=input.at(-1)
 if(!last?.source||!last.verified)return last
 // Combine only non-overlapping measured hits from the very same recording.
 const edges=[]
 for(const f of input.slice().reverse()){
  if(!f?.verified||f.source?.asset!==last.source.asset||f.target.asset!==last.target.asset)continue
  for(const e of f.edges){
   if(edges.length===8||edges.some(k=>e.targetStart<k.targetEnd&&k.targetStart<e.targetEnd))continue
   edges.push(e)
  }
 }
 if(edges.length<=1)return last
 edges.sort((a,b)=>a.targetStart-b.targetStart)
 return {...last,edges,source:{asset:last.source.asset,start:Math.min(...edges.map(e=>e.sourceStart)),end:Math.max(...edges.map(e=>e.sourceEnd))},
  target:{asset:last.target.asset,start:edges[0].targetStart,end:edges.at(-1).targetEnd},
  label:last.kind==='repeat'?'Repeated passages':'Aligned passages'}
}
function addMotionFrame(view){
 if(!view)return
 if(view.verified&&view.source&&view.kind!=='linked')motionMeasured.set(view.source.asset,view)
 motionSteps.push(view)
 if(motionSteps.length>40)motionSteps.shift()
 if(!motionDesk.hidden)updateMotionBar()
}
function queueMotion(detail){
 let candidate=motionFrame(p,detail,motionLast)
 if(!candidate)return
 // An agent trial can include local hits plus multiple distinct recordings.
 // Give external placements priority and never connect two different sources
 // through the same upper waveform.
 if(p.refs.length&&candidate.source?.asset===p.target&&candidate.kind!=='repeat'){
   for(const a of p.refs){
     const other=motionFrame(p,{...detail,recording:a.id},motionLast)
     if(other?.source?.asset===a){candidate=other;break}
   }
 }
 if(detail.kind==='audition'&&typeof getSourceLinks==='function'){
   const heard=motionAudition(p,detail,candidate,getSourceLinks(p))
   if(heard!==candidate){motionLast=heard;addMotionFrame(heard);return}
 }
 motionLast=candidate
 const prior=candidate.source&&motionMeasured.get(candidate.source.asset)
 addMotionFrame(candidate.verified&&prior?motionGroup([prior,candidate]):candidate)
}
function referenceArrived(a){
 if(!a?.pcm.length||!p.refs.includes(a)||!p.target.pcm.length)return
 const target=motionLast?.target?.asset===p.target?motionLast.target:{asset:p.target,start:0,end:secs(p.target)}
 motionLast={kind:'listen',label:'Reference loaded',source:{asset:a,start:0,end:secs(a)},target,edges:[],verified:false}
 addMotionFrame(motionLast)
 const s=reviewSession
 if(s?.activity&&s.project===p&&!s.stopping){
   s.activity.scan?.controller.abort()
   startQuickScan(s,[a],motionLast)
 }
}
function addScanFrames(results,arrival=null){
 const frames=results.map(result=>motionFrame(p,{kind:'localPair',result})).filter(Boolean)
 if(!frames.length)return
 for(const view of frames.slice().reverse()){
   const prior=view.source&&motionMeasured.get(view.source.asset)
   addMotionFrame(view.verified&&prior?motionGroup([prior,view]):view)
 }
}
function showScanFrame(result){
 const view=motionFrame(p,{kind:'localPair',result})
 if(!view)return labAction('hearAB')
 pauseMotionFollow()
 const group=motionGroup([...motionSteps,view])
 addMotionFrame(group)
 showTests()
 if(view.edges.length)selectMotionCut(group.edges.findIndex(e=>e.id===view.edges[0].id))
 playMotion('ab')
}
function lastMotionFrame(){return motionSteps.at(-1)}
function showTests(frame=lastMotionFrame()){
 if(!frame||frame.target.asset!==p.target)return
 motionDeck=motionSteps.includes(frame)?motionSteps.slice():[frame,...motionSteps]
 motionBrowsing=true
 showMotion(motionDeck.indexOf(frame))
}
function motionFocus(assetId?:string,clipId?:string){
 if(busy||story||motionVoice||!p.target.pcm.length)return
 if(!assetId&&!clipId&&hasSourceMap())return showSourceMap()
 const links=traceData(p,getSourceLinks(p),linkIndex).links
 // Linked recordings always use the continuous map. Discrete pages are
 // retained only for unlinked edit groups and the history of individual tests.
 const match=links.find(m=>(!assetId||m.asset===assetId)&&(!clipId||m.clip===clipId))
 if(match)return showSourceMap(match.asset,clipId)
 const mixCut=clipId&&p.clips.find(c=>c.id===clipId&&getSlice(c.slice)?.asset===p.target.id)
 if(assetId===p.target.id||!assetId&&mixCut){
  showSourceMap()
  if(mixCut&&sourceMapOpen()){
   const at=mixCut.at+duration(mixCut)/2
   const hit=mapModel.links.find(m=>m.at<=at&&at<m.at+m.duration)
   if(hit)selectMapPassage(hit.number-1)
  }
  return
 }
 const rows=motionSources(p,links,[...motionMeasured.values()])
 const matches=f=>f.edges.some(e=>e.id===clipId)
 const requested=rows.find(row=>row.asset.id===assetId)
 const row=requested||(clipId&&rows.find(r=>r.pages.some(matches)))||rows[0]
 if(!row)return
 if(links.some(m=>m.asset===row.asset.id))return showSourceMap(row.asset.id)
 motionBrowsing=false
 motionDeck=row.pages
 const i=clipId?motionDeck.findIndex(matches):-1
 const j=i<0?0:i
 const cut=clipId?motionDeck[j].edges.findIndex(e=>e.id===clipId):-1
 showMotion(j)
 if(cut>=0)selectMotionCut(cut)
}
function showSourceTrace(assetId?:string){motionFocus(assetId||undefined)}
function showLiveMotion(view=lastMotionFrame()){
 if(busy||story||motionVoice)return
 if(!view||view.target.asset!==p.target)return showSourceTrace()
 if(view.source?.asset&&view.source.asset!==p.target&&!p.refs.includes(view.source.asset))return showSourceTrace()
 if(isFollowingStudio()&&p.refs.length&&view.source?.asset===p.target&&view.kind!=='repeat')return motionFocus(undefined,view.edges[0]?.id)
 showTests(view)
}
function openMotion(){
 if(!p.target.pcm.length)return notify('Choose a song to start tracing.')
 pauseMotionFollow()
 stopMotionAudio()
 showSourceTrace()
}
function selectManualCut(index){
 pauseMotionFollow()
 stopMotionAudio()
 selectMotionCut(index)
 const view=motionDeck[motionIndex],edge=view?.edges[index]
 if(edge&&view.kind==='linked'&&mapProject===p){
  const hit=mapModel?.links.find(m=>m.asset===view.source.asset.id&&m.clip===edge.id)
  if(hit)mapSelectedKey=sourceKeyFor(hit)
 }
 if(edge&&['linked','placed'].includes(view.kind)&&typeof focusLinkedCut==='function')focusLinkedCut(edge.id,view.source.asset.id)
}
function motionPlayhead(lane,time){
 if(sourceMapOpen())mapPlayhead(lane,time)
 else setMotionSVGPlayhead($('motionCanvas'),lane,time)
}
function stopMotionAudio(){
 cancelAnimationFrame(motionTick)
 if(motionVoice){
   const voice=motionVoice;motionVoice=null;stopVoice(voice)
   for(const lane of ['source','target'])motionPlayhead(lane,null)
 }
 for(const id of ['motionSource','motionTarget','motionAB'])$(id).classList.remove('sounding')
 $('motionStop').disabled=true
}
function playMotion(mode){
 const view=motionDeck[motionIndex]
 if(!view||busy||story)return
 pauseMotionFollow()
 stopMotionAudio();stopSniff();stopMain();stopPattern();stopPreview(false);modes()
 const edge=view.edges[motionCut]
 const play=lane=>{
   const section=view[lane]
   if(!section)return
   const start=edge?edge[lane+'Start']:section.start
   const end=Math.min(start+30,edge?edge[lane+'End']:section.end)
   const raw=section.asset.pcm.subarray(frame(start),frame(end))
   let signal=raw,backwards=false
   if(mode==='ab'&&edge&&lane==='source'){
     backwards=edge.reverse
     const slice={asset:section.asset.id,id:'motion',start,end}
     signal=renderClip([section.asset],[slice],{slice:'motion',reverse:edge.reverse,rate:edge.rate??(end-start)/(edge.targetEnd-edge.targetStart),pitch:edge.pitch??0,gain:1})
   }
   if(mode==='ab'&&lane==='source'&&edge?.polarity===-1)signal=signal.map(v=>-v)
   const n=motionVoice=fireSignal([signal])
   if(!n)return
   const begin=context.currentTime
   const mark=()=>{
    if(motionVoice!==n)return
    const k=clamp((context.currentTime-begin)*44100/signal.length,0,1)
    motionPlayhead(lane,backwards?end-(end-start)*k:start+(end-start)*k)
    motionTick=requestAnimationFrame(mark)
   }
   mark()
   const control=$(lane==='source'?'motionSource':'motionTarget')
   control.classList.add('sounding')
   $('motionStop').disabled=false
   n.addEventListener('ended',()=>{
    if(motionVoice!==n)return
    control.classList.remove('sounding')
    motionPlayhead(lane,null)
    motionVoice=null
    if(mode==='ab'&&lane==='source')play('target')
    else stopMotionAudio()
   },{once:true})
 }
 play(mode==='ab'?'source':mode)
}
window.addEventListener('studio-evidence',(e:any)=>queueMotion(e.detail))
window.addEventListener('studio-investigation',(e:any)=>{
 const data=e.detail
 if(data.kind==='ready')refreshMotionFollow()
 if(data.kind==='control'&&(data.action==='audition'||data.action==='trace'&&data.target?.startsWith('clip:'))){
  queueMotion({kind:'listen',clip:data.target.replace(/^clip:/,'')})
 }else if(data.kind==='listen'||data.kind==='proposal')queueMotion(data)
})
$('motionAll').onclick=()=>{pauseMotionFollow();stopMotionAudio();showSourceMap();fullSourceMap()}
$('motionRecord').onchange=e=>{
 pauseMotionFollow();stopMotionAudio();showSourceTrace(e.target.value)
}
$('motionHistory').onclick=()=>{
 pauseMotionFollow();stopMotionAudio()
 if(motionBrowsing)showSourceTrace(motionDeck[motionIndex]?.source?.asset.id)
 else showTests()
}
$('motionFollow').onclick=()=>{setStudioFollow(!isFollowingStudio());refreshMotionFollow()}
$('motionClose').onclick=()=>hideMotion()
$('motionReplay').onclick=()=>{pauseMotionFollow();const i=motionCut;showMotion(motionIndex);selectMotionCut(i)}
$('motionPrev').onclick=()=>{pauseMotionFollow();showMotion(motionIndex-1)}
$('motionNext').onclick=()=>{pauseMotionFollow();showMotion(motionIndex+1)}
$('motionHelp').onclick=traceGuide
$('motionExpand').onclick=()=>{
 const big=motionDesk.classList.toggle('wide')
 const b=$('motionExpand')
 b.innerHTML=svg(big?'Minimize2':'Maximize2',16)
 b.title=big?'Restore size':'Expand trace';b.setAttribute('aria-label',b.title)
 arrangeMotion()
}
$('motionStop').onclick=stopMotionAudio
$('motionSource').onclick=()=>playMotion('source')
$('motionTarget').onclick=()=>playMotion('target')
$('motionAB').onclick=()=>playMotion('ab')
$('motionCuts').onclick=e=>{
 const hit=e.target.closest('[data-cut-number]')
 if(hit)selectManualCut(+hit.dataset.cutNumber)
}
$('motionCanvas').onclick=e=>{
 const edge=e.target.closest('[data-motion-edge]'),lane=e.target.closest('[data-motion-lane]')
 if(edge){selectManualCut(+edge.dataset.motionEdge);playMotion('ab')}
 else if(lane)playMotion(lane.dataset.motionLane)
}
$('motionHandle').onpointerdown=e=>{
 if(e.target.closest('button,select')||motionDesk.matches('.docked,.wide'))return
 const r=motionDesk.getBoundingClientRect()
 e.currentTarget.setPointerCapture(e.pointerId)
 motionDrag=[r.left-e.clientX,r.top-e.clientY]
}
$('motionHandle').onpointermove=e=>{
 if(!motionDrag)return
 motionPosition={x:motionDrag[0]+e.clientX,y:motionDrag[1]+e.clientY}
 arrangeMotion()
}
$('motionHandle').onlostpointercapture=()=>motionDrag=null
new ResizeObserver(()=>{
 if(motionDesk.hidden||sourceMapOpen()||!motionDeck[motionIndex])return
 const canvas=$('motionCanvas'),box=canvas.firstElementChild?.viewBox.baseVal
 if(box&&box.width===Math.max(310,canvas.clientWidth)&&box.height===Math.max(215,canvas.clientHeight))return
 drawMotionSVG(canvas,motionDeck[motionIndex],false,motionCut)
}).observe($('motionCanvas'))
window.addEventListener('resize',arrangeMotion)
motionDesk.addEventListener('keydown',e=>{if(e.code==='Space'&&e.target.closest('button'))e.stopPropagation()})
window.addEventListener('keydown',e=>{
 if(e.key==='Escape'&&!motionDesk.hidden&&!dialog.open&&!cratePanel.open&&!e.target?.matches?.('input[data-time]')){
   e.preventDefault();e.stopImmediatePropagation();hideMotion()
 }
},true)
