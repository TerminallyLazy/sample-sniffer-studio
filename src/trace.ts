// Trace and the hardware desk share one set of clips, one transport and one undo history.
const mapView=$('traceView'),field=$('field'),original=$('originalPlate'),beatPlate=$('beatPlate')
let page='rack',isolate=false,hoverID='',traceLive='',traceProject=null,traceMedia=null,traceMarks=[],traceCuts=[],traceFrom=0,traceTo=1,traceSpan=4
let world={k:1,x:0,y:0},handAction=null,traceWheel=null,dragRemote=null
const isMap=()=>page==='map'
function floatAgent(force?){
 const el=$('remote'),open=force??el.hidden
 el.hidden=!open
 if(open){el.appendChild($('agentbody'));($('audioMonitor')?.hidden===false?$('holdScope'):$('prompt')).focus({preventScroll:true});$('messages').scrollTop=$('messages').scrollHeight}
 else $('agent').appendChild($('agentbody'))
 $('agentLaunch').setAttribute('aria-pressed',String(open))
}
$('closeRemote').onclick=()=>floatAgent(false)
$('remote').querySelector('.remoteCap').onpointerdown=e=>{
 if(e.target.closest('button'))return
 const r=$('remote').getBoundingClientRect()
 e.currentTarget.setPointerCapture(e.pointerId);dragRemote=[r.left-e.clientX,r.top-e.clientY]
}
$('remote').querySelector('.remoteCap').onpointermove=e=>{
 if(!dragRemote)return
 const el=$('remote')
 Object.assign(el.style,{left:px(clamp(e.clientX+dragRemote[0],0,innerWidth-el.offsetWidth)),top:px(clamp(e.clientY+dragRemote[1],0,innerHeight-el.offsetHeight)),bottom:'auto',right:'auto'})
}
$('remote').querySelector('.remoteCap').onlostpointercapture=()=>dragRemote=null
function switchPage(name){
 if(!['map','gallery','studio','rack'].includes(name))return
 if(name!=='rack'&&typeof leaveRack==='function')leaveRack()
 if(name==='rack'&&story)exitStory(false)
 if(typeof leaveActivityDock==='function'&&name!=='map')leaveActivityDock()
 const before=page,prev=before==='rack'?$('equipment'):before==='map'?$('mapRoom'):before==='studio'?workArea:$('gallery')
 closeWheel()
 if(name==='studio'&&!$('remote').hidden)floatAgent(false)
 if(name==='gallery'&&story)exitStory(false)
 if(before==='map'&&name!=='map')resetTrace()
 if(before==='studio'&&name!=='studio'&&typeof phono!=='undefined')phono.leave()
 page=name
 if(typeof syncMotionButtons==='function')syncMotionButtons()
 for(const id of ['map','gallery','studio','rack'])document.body.classList.toggle(id+'Mode',id===page)
 $('gallery').hidden=page!=='gallery'
 for(const b of $$('#tabs button'))b.setAttribute('aria-pressed',String(b.dataset.page===name))
 if(name==='rack')paintRack()
 syncTab()
 const next=name==='rack'?$('equipment'):name==='map'?$('mapRoom'):name==='studio'?workArea:$('gallery')
 if(prev!==next&&!reduced.matches)next.animate([{opacity:.6,transform:'translateY(6px)'},{opacity:1,transform:'none'}],{duration:210,easing:'cubic-bezier(.18,.76,.16,1)'})
 if(name==='gallery')renderGallery(true)
 if(name==='map'){renderTrace();updateCursors()}
 if(name==='studio'){syncDesk();layoutTracks();drawChopWave();updateCursors()}
 $('agentLaunch').setAttribute('aria-pressed',String(name==='studio'?!$('agent').hidden:!$('remote').hidden))
}
for(const b of $$('[data-page]'))b.onclick=()=>{
 if(b.dataset.page==='map'&&!busy&&!story&&typeof openStudioTrace==='function'&&hasSourceMap())return openStudioTrace()
 switchPage(b.dataset.page)
}
function traceState(){return {active:isMap(),isolated:isMap()&&isolate,clip:getSel()?.id||''}}
function placeWorld(ease=false){
 field.classList.toggle('settle',!!ease&&!reduced.matches)
 field.style.transform='translate3d('+world.x+'px,'+world.y+'px,0) scale('+world.k+')'
 $('mapRatio').textContent=Math.round(world.k*100)+'%'
}
function zoomTrace(k,x=mapView.clientWidth*.5,y=mapView.clientHeight*.5,ease=false){
 k=clamp(k,.34,5)
 world={k,x:x-(x-world.x)*k/world.k,y:y-(y-world.y)*k/world.k};placeWorld(ease)
}
function fitTrace(){
 world={k:1,x:0,y:0}
 for(const w of [original,beatPlate])w.style.transform=''
 placeWorld(true)
}
function traceControl(target){
 if(target==='studio'){switchPage('studio');return}
 if(!isMap())switchPage('map')
 if(target==='map')return
 if(typeof sourceMapOpen==='function'&&sourceMapOpen()){
  if(target==='fit'||target==='all')return fullSourceMap()
  const m=mapSelection()
  if(target==='isolate'){
   if(m){mapSolo=m.asset;drawMapView()}
   return
  }
  const id=target.replace(/^clip:/,'')
  if(!p.clips.some(c=>c.id===id))throw Error('Unknown chop')
  return openStudioTrace(undefined,id)
 }
 if(target==='fit'){fitTrace();isolate=false;drawProjection();return}
 if(['all','isolate'].includes(target))isolate=target==='isolate'
 else {
   const c=p.clips.find(c=>c.id===target.replace(/^clip:/,''))
   if(!c)throw Error('Unknown chop')
   isolate=true;fitTrace();pick(c,false)
   if(!playing)seek(c.at)
 }
 drawProjection()
}
for(const el of $$('[data-tm]'))el.onclick=()=>{
 const op=el.dataset.tm
 if(op==='fit')return traceControl('fit')
 if(op==='isolate')return traceControl(isolate?'all':'isolate')
 zoomTrace(world.k*(op==='in'?1.23:1/1.23),undefined,undefined,true)
}
function displayRecord(el,asset,label,kind){
 const box=el.querySelector('.discBox'),ref=asset||p.target
 const key=[ref.id,ref.name,label,kind].join('/')
 if(box.dataset.ref===key)return
 box.dataset.ref=key
 const title=esc(ref.name)
 box.innerHTML='<div class="meta row">'+label+'</div><button class="diskholder" data-cue="'+kind+'" title="Play '+title+'" aria-label="Play '+title+'"><span class="vinyl"></span><span class="sleeve fileArt">'+esc(ref.name.substring(0,2).toUpperCase())+'</span><i class="cue">'+svg('Play',18)+'</i></button>'+
 '<button class="name" data-act="'+(kind==='source'?'sources':'project')+'" title="'+title+'">'+title+svg('ChevronDown',14)+'</button><button class="grip" aria-label="Move '+kind+' deck" title="Drag this deck in space">'+svg('GripVertical',18)+'</button>'
}
function traceTransform(c){
 if(c.mute)return svg('VolumeX',14)
 return (c.reverse?svg('FlipHorizontal2',15):'')+(c.rate!==1?+c.rate.toFixed(2)+'×':'')+(c.pitch?(c.pitch>0?'+':'')+c.pitch+' st':'')
}
function projectClip(c,span){
 const end=Math.min(span,c.at+duration(c)),x=clamp(c.at/span,0,1),w=Math.max(0,end/span-x)
 return {sid:c.slice,id:c.id,c,x,w,mid:x+w*.5,quiet:!!c.mute}
}
function plateContents(plate,marks,chosen,focus,lo,hi){
 const upper=plate===original,land=plate.querySelector('.land'),w=land.clientWidth
 let segments=upper?Math.min(8,Math.max(2,Math.round((hi-lo)/beat()*2))):Math.round((hi-lo)/beat())
 if(segments<1||segments>16)segments=8
 while(segments>1&&w/segments<82)segments=Math.floor(segments/2)
 land.querySelector('.ticks').innerHTML=Array.from({length:segments+1},(_,i)=>{
  const t=lo+(hi-lo)*i/segments
  return '<i style="left:'+pct(i/segments)+'">'+timecode(t)+'</i>'
 }).join('')
 const solo=focus&&chosen?chosen.slice:null
 const style=m=>'--c:'+colorOf(m.sid)+';opacity:'+(solo&&m.sid!==solo?.16:m.quiet?.42:1)
 const flags=m=>(upper?chosen?.slice===m.sid:chosen?.id===m.id)?' chosen':''
 const map=m=>upper?'data-orig="'+m.sid+'"':'data-beat="'+m.id+'"'
 land.querySelector('.hits').innerHTML=marks.map(m=>{
  const label=upper?'Slice '+m.sid+' at '+timecode(m.s.start):'Chop '+m.sid+' at '+timecode(m.c.at)
  return '<button class="traceHit'+flags(m)+'" '+map(m)+' aria-label="'+esc(label)+'" aria-pressed="'+!!flags(m)+'" style="'+style(m)+';left:'+pct(m.x)+';width:'+pct(m.w)+'"><span class="flag">'+m.sid+'</span><span class="fx">'+(upper?'':traceTransform(m.c))+'</span></button>'
 }).join('')+(!upper&&p.range?'<div class="traceRange" style="left:'+pct(p.range[0]/hi)+';width:'+pct((p.range[1]-p.range[0])/hi)+'"></div>':'')
 land.querySelector('.dots').innerHTML=marks.filter(m=>m.w*w>14).map(m=>'<span class="pin'+flags(m)+'" '+map(m)+' style="'+style(m)+';left:'+pct(m.mid)+'"></span>').join('')
}
function anchored(plate){
 const el=plate.querySelector('.glassLane'),rect=el.getBoundingClientRect(),base=field.getBoundingClientRect(),scale=base.width/field.clientWidth
 return {x:(rect.left-base.left)/scale,y:((plate===original?rect.bottom:rect.top)-base.top)/scale,w:rect.width/scale}
}
function routeMap(){
 if(!isMap())return
 if(!field.clientWidth)return tracePaint.layout([],'')
 const src=anchored(original),dst=anchored(beatPlate),chosen=story?story.list[story.index]:getSel()
 const byID=new Map(traceCuts.map(m=>[m.sid,m])),paths=[],used=new Set()
 for(const m of traceMarks){
   const s:any=byID.get(m.sid)
   if(!s||(isolate&&chosen&&m.sid!==chosen.slice)||used.has(m.id)||!(m.w>0))continue
   const shift=((m.c.trimStart||0)-(m.c.trimEnd||0))*.5/(traceTo-traceFrom)
   const d=linkCurve(src.x+(s.mid+shift)*src.w,src.y,dst.x+m.mid*dst.w,dst.y)
   if(!d.every(Number.isFinite)||Math.hypot(d[0]-d[6],d[1]-d[7])<.5)continue
   paths.push({id:m.id,sid:m.sid,at:m.c.at,quiet:m.quiet,col:colorOf(m.sid),d})
   used.add(m.id)
 }
 tracePaint.layout(paths,chosen?.id)
}
function syncTraceModes(){
 if(!isMap())return
 for(const b of $$('#listenMode button'))b.classList.toggle('active',b.dataset.act==='mode-'+mode)
 $('mapWatch').innerHTML=story?svg('X')+'Exit breakdown':svg('Clapperboard',18)+'Replay cuts'
 $('mapWatch').disabled=busy||!p.events.length
 $('mapWatch').hidden=!story&&!p.events.length
 const live=audition?(audition.step==='raw'?'source':audition.step==='target'?'target':'rebuild'):playing||story&&!story.paused?mode:''
 for(const el of $$('[data-cue]'))el.classList.toggle('liveDisk',el.dataset.cue===live)
}
function mapHint(c){
 const output=$('mapHint')
 if(busy){output.textContent='Reading the track…';return}
 if(story){output.textContent=({target:'Listening to the target',raw:'Lifting the source slice',clip:'Placing the chop',intro:'Playing the source phrase',whole:'Playing the rebuild'})[story.step]+(story.step!=='whole'&&story.step!=='intro'?'  ·  '+c.slice+'  /  '+timecode(c.at):'');return}
 if(p.range){output.innerHTML='<b>'+timecode(p.range[0])+' – '+timecode(p.range[1])+'</b><button data-act="scanRange">Analyze loop</button><button data-act="unselect">Clear</button>';return}
 if(!c){output.innerHTML=p.refs.length?'':'<button data-act="sources">Add reference</button>';return}
 const uses=p.clips.filter(k=>k.slice===c.slice).length
 output.innerHTML='<span style="color:'+colorOf(c.slice)+'">CHOP '+c.slice+'</span> <b>'+timecode(getSlice(c.slice).start)+'</b> → <b>'+timecode(c.at)+'</b> &nbsp;·&nbsp; '+uses+(uses===1?' hit':' hits')+'<button data-tm-focus>'+ (isolate?'Show all':'Isolate')+'</button>'
 output.querySelector('[data-tm-focus]').onclick=()=>traceControl(isolate?'all':'isolate')
}
function resetTrace(){
 traceMedia=null;traceMarks=[];traceCuts=[];hoverID='';traceLive=''
 tracePaint.clear()
 $('traceTip').hidden=true
 for(const plate of [original,beatPlate]){
   plate.querySelector('.hand').hidden=true
   for(const part of ['.hits','.dots','.ticks'])plate.querySelector(part).innerHTML=''
   film(plate.querySelector('.display'))
 }
}
function drawProjection(){
 if(!isMap())return
 if(!p.target.pcm.length)return resetTrace()
 const c=story?story.list[story.index]:getSel()
 const orig=getAsset(sourceAsset?.id)||getAsset(getSlice(c?.slice)?.asset)||p.target
 if(!c)isolate=false
 // Include the current comparison once, from target audition through its
 // source and rendered phases. Whole playback may contain an edited proposal.
 const list=story?story.step==='whole'?(story.proposal||story.list):
   story.list.slice(0,story.step==='intro'?0:story.index+1):p.clips
 const valid=orig===sourceAsset&&sourceEnd>sourceStart&&sourceStart>=0&&frame(sourceEnd)<=orig.pcm.length
 traceFrom=valid?sourceStart:0;traceTo=valid?sourceEnd:secs(orig)
 traceSpan=Math.max(projectEnd(),story?lengthOf(story.proposal||story.list):0)
 traceMedia=orig;traceLive='';hoverID='';$('traceTip').hidden=true
 const solo=isolate&&c?c.slice:null
 const sourceSlices=p.slices.filter(s=>s.asset===orig.id&&frame(s.end)>frame(s.start))
 traceCuts=sourceSlices.map(s=>{const x=(s.start-traceFrom)/(traceTo-traceFrom),w=(s.end-s.start)/(traceTo-traceFrom);return {sid:s.id,s,x,w,mid:x+w/2}})
 const someSolo=list.some(k=>k.solo)
 traceMarks=list.map(k=>{const m=projectClip(k,traceSpan);m.quiet=m.quiet||someSolo&&!k.solo;return m})
   .filter(m=>frame(m.w*traceSpan)>0)
 const rebuild=mode==='rebuild'&&!busy
 displayRecord(original,orig,orig===p.target?'Mix cuts':'Source','source')
 displayRecord(beatPlate,p.target,rebuild?'Rebuild':'Target',rebuild?'rebuild':'target')
 plateContents(original,traceCuts,c,isolate,traceFrom,traceTo)
 plateContents(beatPlate,traceMarks,c,isolate,0,traceSpan)
 tracePaint.track(original,orig.pcm,traceFrom,traceTo,traceCuts,solo)
 let signal=p.target.pcm
 if(rebuild){
   if(story)signal=renderMix(assets(),p.slices,list,0,traceSpan)
   else signal=p.program&&typeof stereoMix==='function'?stereoMix():mix()
 }
 tracePaint.track(beatPlate,signal,0,traceSpan,traceMarks,solo)
 routeMap();mapHint(c);syncTraceModes()
}
function renderTrace(){
 if(typeof syncMotionButtons==='function')syncMotionButtons()
 if(!isMap())return
 $('mapLoad').hidden=!!p.target.pcm.length||busy
 if(traceProject!==p){
   traceProject=p;isolate=false;resetTrace();fitTrace()
 }
 investigationBar()
 $('traceSpin').hidden=!busy
 if(busy)$('traceProgress').textContent=$('loadText')?.textContent||'Analyzing…'
 if(!p.target.pcm.length)return resetTrace()
 // Imports, canceled scans and local analysis can all land here without
 // going through the Trace tab. Keep the legacy clip projection for replay.
 if(!busy&&!story&&typeof dockStudioTrace==='function'&&!dialog.open){
  if(!document.body.classList.contains('activityDock'))dockStudioTrace({view:'trace'})
  if(document.body.classList.contains('activityDock'))return
 }
 $('mapEdits').hidden=!!story
 $('quickEdit').style.visibility=story?'hidden':''
 $('tracePlay').innerHTML=story?'<button data-act="back" aria-label="Previous chop">'+svg('StepBack',17)+'</button>'+(story.index+1)+' / '+story.list.length+'<button data-act="forward" aria-label="Next chop">'+svg('StepForward',17)+'</button><button data-act="speed">'+story.speed+'×</button><button data-act="finish">Finish</button>':''
 $('evidenceCount').textContent=story||!p.clips.length?'':p.clips.length+(p.clips.length===1?' cut':' cuts')
 $('mapRoom').classList.toggle('noCuts',!p.clips.length&&!story)
 $('mapEdits').querySelector('[data-act=undo]').disabled=!undoStack.length
 $('mapEdits').querySelector('[data-act=redo]').disabled=!redoStack.length
 $('mapEdits').querySelector('[data-act=snap]').setAttribute('aria-pressed',String(snap))
 for(const b of $$('#quickEdit button'))b.disabled=busy||!!story||b.dataset.act!=='manual'&&!getSel()
 drawProjection();refreshStrip()
}
// The clock from updateCursors already includes story speed and any paused
// offset. Source auditions run forward through the full, untrimmed recording.
// Rebuild time instead traverses the audible trimmed clip, possibly reversed.
function tracePhase(clip,slice,t,srcTime,raw=false){
 const length=raw?slice.end-slice.start:duration(clip)
 if(!(length>0))return null
 const f=raw?(srcTime-slice.start)/length:(t-clip.at)/length
 if(!Number.isFinite(f))return null
 return clamp(!raw&&clip.reverse?1-f:f,0,1)
}
function tracePulse(id,sid,phase=0){
 tracePaint.pulse(id,phase)
 const mark=(id||sid)?id+'|'+sid:''
 if(traceLive===mark)return
 traceLive=mark
 for(const el of $$('#field .playingNow'))el.classList.remove('playingNow')
 if(mark)for(const el of $$('#field [data-orig],#field [data-beat]'))if(el.dataset.orig===sid||el.dataset.beat===id)el.classList.add('playingNow')
}
function restoreTraceSource(){
 if(mode==='source')return
 const selectedAsset=getSlice(getSel()?.slice)?.asset
 if(selectedAsset&&selectedAsset!==traceMedia?.id){
   sourceView(selectedAsset,true)
   drawProjection()
 }
 original.querySelector('.hand').hidden=true
}
function traceHead(t,srcTime,c,sid){
 if(!isMap()||!traceMedia||typeof sourceMapOpen==='function'&&sourceMapOpen())return
 if(!playing&&!story&&!audition&&traceLive)restoreTraceSource()
 if(sourceAsset!==traceMedia&&sourceAsset&&getAsset(sourceAsset.id)===sourceAsset)drawProjection()
 const left=original.querySelector('.hand'),right=beatPlate.querySelector('.hand')
 left.hidden=!(srcTime>=traceFrom&&srcTime<=traceTo&&traceTo>traceFrom)
 right.hidden=!(t>=0&&t<=traceSpan&&traceSpan>0)
 if(!left.hidden)left.style.left=pct((srcTime-traceFrom)/(traceTo-traceFrom))
 if(!right.hidden)right.style.left=pct(t/traceSpan)
 if(!(playing||story||audition)||!sid)return tracePulse('','')
 const step=story?.step||audition?.step
 const raw=step==='raw'||step==='intro'||!step&&mode==='source'
 let clip=c
 if(raw){
   const chosen=story?.list[story.index]||audition?.c||getSel()
   clip=chosen?.slice===sid?chosen:traceMarks.find(m=>m.sid===sid)?.c
 }
 const s=getSlice(sid)
 if(!s||s.asset!==traceMedia.id)return tracePulse('','')
 if(!clip||clip.slice!==sid)return tracePulse('',sid)
 const marker=traceMarks.find(m=>m.id===clip.id&&m.sid===sid)
 if(!marker||(marker.quiet&&mode==='rebuild'&&!audition&&step!=='clip'))return tracePulse('','')
 const phase=tracePhase(clip,s,t,srcTime,raw)
 if(phase===null)return tracePulse('','')
 tracePulse(clip.id,sid,phase)
}
function tickTrace(now){
 if(!isMap())return
 tickStrip()
 if(traceLive&&!playing&&!audition&&!story){
   tracePulse('','')
   restoreTraceSource()
 }
 if(busy&&$('loadText')&&$('traceProgress').textContent!==$('loadText').textContent)$('traceProgress').textContent=$('loadText').textContent
}
new ResizeObserver(()=>{if(isMap()&&!document.body.classList.contains('activityDock')&&field.clientWidth){tracePaint.air();drawProjection();refreshStrip();if(p.target.pcm.length)updateCursors()}}).observe(field)
window.addEventListener('resize',()=>{if(!$('remote').hidden)$('remote').removeAttribute('style')})
function closeWheel(){traceWheel=null;$('wheelMenu').hidden=true}
function dialMenu(c,x,y){
 if(story||!c)return
 pick(c,false)
 const ring=$('wheelMenu')
 traceWheel=c.id
 ring.style.setProperty('--c',colorOf(c.slice))
 ring.innerHTML='<strong>'+c.slice+'</strong>'+[['compare','Ear','Compare'],['reverse','FlipHorizontal2','Reverse'],['dup','Copy','Duplicate'],['delete','Trash2','Delete'],['solo','Headphones','Solo'],['split','Scissors','Split']].map(([op,ic,title],i)=>{
   const a=i*Math.PI/3
   return '<button data-act="'+op+'" style="left:'+pct(.5+.37*Math.sin(a))+';top:'+pct(.5-.37*Math.cos(a))+'">'+svg(ic,19)+title+'</button>'
 }).join('')
 ring.hidden=false;ring.style.left=px(clamp(x,133,innerWidth-133));ring.style.top=px(clamp(y,133,innerHeight-133))
}
document.addEventListener('pointerdown',e=>{if(traceWheel&&!e.target.closest('#wheelMenu'))closeWheel()},true)
$('wheelMenu').onclick=closeWheel
function dropHit(hit,at){
 const clip=hit.clip
 const other=p.clips.find(c=>c!==clip&&Math.abs(c.at-at)<.02)
 commit(()=>{
  if(clip){
    if(other){other.at=clip.at;other.edited=true}
    clip.at=at;clip.edited=true;selected=clip.id
  }else{
    const c={id:id(),slice:hit.source.id,at,rate:1,reverse:false,pitch:0,gain:1,score:0,edited:true}
    if(other)p.clips.splice(p.clips.indexOf(other),1)
    p.clips.push(c);selected=c.id
  }
  allCopies=false
 })
 if(!playing){seek(at);preview(getSel())}
}
const fingers=new Map()
function eventPoint(e){const r=mapView.getBoundingClientRect();return {x:e.clientX-r.left,y:e.clientY-r.top}}
const timeHere=(el,x)=>{const r=el.querySelector('.glassLane').getBoundingClientRect();return clamp((x-r.left)/r.width,0,1)}
function connectionUnder(el){
 const m=el.closest('[data-orig],[data-route],[data-beat]')
 if(!m)return null
 const sid=m.dataset.orig
 return sid?(getSel()?.slice===sid?getSel():ordered().find(c=>c.slice===sid)):p.clips.find(c=>c.id===(m.dataset.route||m.dataset.beat))
}
const tip=$('traceTip')
function pointInfo(text,x,y){
 const r=mapView.getBoundingClientRect()
 tip.hidden=false;tip.textContent=text;tip.style.left=px(clamp(x-r.left+12,5,r.width-tip.offsetWidth-6));tip.style.top=px(clamp(y-r.top-44,4,r.height-tip.offsetHeight))
}
function hoverLink(c){
 const id=c?.id||''
 if(hoverID===id)return
 hoverID=id;tracePaint.highlight(id)
 for(const el of $$('#field .burn'))el.classList.remove('burn')
 if(c)for(const el of $$('#field [data-orig],#field [data-beat]'))if(el.dataset.beat===id||el.dataset.orig===c.slice)el.classList.add('burn')
}
mapView.oncontextmenu=e=>{
 e.preventDefault()
 const c=connectionUnder(e.target)
 if(c)dialMenu(c,e.clientX,e.clientY)
}
mapView.onpointerdown=e=>{
 if(busy||e.button===2||e.target.closest('.diskholder,.name,#traceSpin'))return
 const point=eventPoint(e),upper=e.target.closest('#originalPlate'),item=e.target.closest('button.traceHit'),path=e.target.closest('[data-route]'),w=e.target.closest('.tracePlate')
 if(e.button!==0&&e.button!==1)return
 e.preventDefault()
 fingers.set(e.pointerId,point)
 mapView.setPointerCapture(e.pointerId)
 if(fingers.size>1){
   clearTimeout(handAction?.timer);handAction?.ghost?.remove()
   const [a,b]=Array.from(fingers.values())
   handAction={kind:'pinch',world:{...world},d:Math.hypot(a.x-b.x,a.y-b.y),x:(a.x+b.x)/2,y:(a.y+b.y)/2}
   return
 }
 const clip=connectionUnder(e.target)
 const kind=e.button===1?'pan':w&&e.target.closest('.grip,.discBox')?'deck':story?'pan':path?'path':item?'clip':w?'time':'pan'
 let source=item&&upper?getSlice(item.dataset.orig):null
 handAction={kind,start:point,item,clip:source?null:clip,source,w,world:{...world},x:e.clientX,y:e.clientY,index:e.pointerId,upper:!!upper}
 if(w){
   const m=new DOMMatrix(getComputedStyle(w).transform==='none'?undefined:getComputedStyle(w).transform)
   handAction.tx=m.e;handAction.ty=m.f
 }
 if(kind==='clip'&&clip&&!upper)handAction.timer=setTimeout(()=>{
  if(handAction?.index===e.pointerId&&!handAction.moved){handAction.kind='hold';dialMenu(clip,e.clientX,e.clientY)}
 },480)
 tip.hidden=true
}
mapView.onpointermove=e=>{
 if(!handAction){
  if(story||e.pointerType==='touch'||busy)return
  const c=connectionUnder(e.target)
  hoverLink(c)
  if(c){
   const s=getSlice(c.slice)
   pointInfo(c.slice+'  ·  '+timecode(s.start)+' → '+timecode(c.at)+(e.target.closest('[data-route]')?'   /   Compare':e.target.closest('#beatPlate')?'   /   Hold to edit':'   /   Drag to place'),e.clientX,e.clientY)
  }else tip.hidden=true
  return
 }
 const a=handAction
 if(!fingers.has(e.pointerId))return
 const point=eventPoint(e);fingers.set(e.pointerId,point)
 if(a.kind==='pinch'){
    if(fingers.size<2)return
    const [f,b]=Array.from(fingers.values())
    world={...a.world};zoomTrace(world.k*Math.hypot(f.x-b.x,f.y-b.y)/Math.max(1,a.d),a.x,a.y)
    world.x+=(f.x+b.x)/2-a.x;world.y+=(f.y+b.y)/2-a.y;placeWorld();return
 }
 const dx=e.clientX-a.x,dy=e.clientY-a.y
 if(!a.moved&&Math.hypot(dx,dy)<5)return
 a.moved=true;clearTimeout(a.timer)
 if(a.kind==='deck'){
  a.w.style.transform='translate('+(a.tx+dx/world.k)+'px,'+(a.ty+dy/world.k)+'px)'
  routeMap()
 }else if(a.kind==='pan'){
  world.x=a.world.x+dx;world.y=a.world.y+dy;placeWorld()
 }else if(a.kind==='clip'){
  const r=beatPlate.querySelector('.glassLane').getBoundingClientRect()
  if(!a.ghost){
   const chip=a.ghost=document.createElement('div')
   chip.className='airChop';chip.style.setProperty('--c',colorOf(a.source?.id||a.clip.slice));chip.innerHTML='<canvas></canvas><b></b>';document.body.appendChild(chip)
   const pcm=a.source?cutAudio(a.source):rendered(a.clip)
   waveform(chip.querySelector('canvas'),pcm,colorOf(a.source?.id||a.clip.slice),0,pcm.length,1.45)
  }
  a.at=clamp(snapTo(a.clip?a.clip.at+dx/r.width*traceSpan:timeHere(beatPlate,e.clientX)*traceSpan),0,Math.max(0,traceSpan-.01))
  a.valid=e.clientY>r.top-36&&e.clientY<r.bottom+42&&e.clientX>=r.left-40&&e.clientX<=r.right+40
  a.ghost.querySelector('b').textContent=(a.source?.id||a.clip.slice)+'   '+timecode(a.at)
  Object.assign(a.ghost.style,{left:px(a.valid?r.left+a.at/traceSpan*r.width:e.clientX-54),top:px(a.valid?r.top+4:e.clientY-28),opacity:a.valid?1:.74})
 }else if(a.kind==='time'&&!a.upper){
  const first=timeHere(beatPlate,a.x),last=timeHere(beatPlate,e.clientX)
  a.range=[Math.min(first,last),Math.max(first,last)].map(r=>Math.min(traceSpan,snapTo(r*traceSpan)))
  if(!a.ghost){a.ghost=document.createElement('span');a.ghost.className='traceRange';beatPlate.querySelector('.glassLane').appendChild(a.ghost)}
  a.ghost.style.left=pct(a.range[0]/traceSpan);a.ghost.style.width=pct((a.range[1]-a.range[0])/traceSpan)
 }
}
function endTraceInput(e){
 fingers.delete(e.pointerId)
 const a=handAction
 if(!a)return
 if(a.kind==='pinch'&&fingers.size>0)return
 clearTimeout(a.timer);a.ghost?.remove()
 handAction=null;hoverLink(null)
 if(e.type!=='pointerup'||story||busy)return
 if(a.kind==='clip'){
   if(a.moved){if(a.valid)dropHit(a,a.at);return}
   if(a.source)pickCut(a.source)
   else if(a.clip)pick(a.clip)
 }else if(a.kind==='path'&&a.clip){pick(a.clip,false);preview(a.clip,'compare')}
 else if(a.kind==='time'){
  if(a.range&&a.range[1]-a.range[0]>.025){p.range=a.range;looping=true;seek(a.range[0]);render()}
  else if(a.upper){
   changeMode('source');const t=traceFrom+timeHere(original,e.clientX)*(traceTo-traceFrom);startMain(t)
  }else seek(timeHere(beatPlate,e.clientX)*traceSpan)
 }
}
mapView.onpointerup=mapView.onpointercancel=mapView.onlostpointercapture=endTraceInput
mapView.onpointerleave=()=>{hoverLink(null);tip.hidden=true}
mapView.onclick=e=>{
 const el=e.target.closest('[data-cue]')
 if(el){if(mode===el.dataset.cue&&playing)togglePlay();else changeMode(el.dataset.cue,true)}
 if(e.detail===0){
  const m=e.target.closest('button.traceHit')
  if(m){if(m.dataset.orig)pickCut(getSlice(m.dataset.orig));else pick(connectionUnder(m))}
 }
}
mapView.addEventListener('wheel',e=>{
 e.preventDefault()
 const m=eventPoint(e)
 if(e.ctrlKey||e.metaKey||e.deltaMode!==0||Math.abs(e.deltaY)>=55)zoomTrace(world.k*Math.exp(-e.deltaY*(e.ctrlKey?.009:.0025)),m.x,m.y)
 else{world.x-=e.deltaX;world.y-=e.deltaY;placeWorld()}
},{passive:false})
document.addEventListener('keydown',e=>{
 if(dialog.open||cratePanel.open||e.ctrlKey||e.metaKey||e.altKey)return
 if(e.key==='Escape'&&!$('remote').hidden){floatAgent(false);return}
 if(e.target.matches('input,textarea,select'))return
 const k=e.key.toLowerCase()
 if(k==='t'&&page!=='studio'){switchPage('studio');tileDesk(true);return}
 if(!isMap())return
 if(!story&&typeof sourceMapOpen==='function'&&sourceMapOpen()){
  if(k==='i')return traceControl(mapSolo?'all':'isolate')
  if(!e.defaultPrevented&&['f','+','=','-','0'].includes(k))mapKey(e)
  return
 }
 if(k==='f')traceControl('fit')
 if(k==='i'&&!story)traceControl(isolate?'all':'isolate')
 if(k==='escape'){
   if(traceWheel)closeWheel()
   else if(isolate)traceControl('all')
   else fitTrace()
 }
 if(k==='+'||k==='=')zoomTrace(world.k*1.24,undefined,undefined,true)
 if(k==='-')zoomTrace(world.k/1.24,undefined,undefined,true)
})
document.addEventListener('click',e=>{
 if(e.target.closest('[data-act=snap]'))$('mapEdits').querySelector('[data-act=snap]').setAttribute('aria-pressed',String(snap))
 if(e.target.closest('[data-act=speed]')&&story)renderTrace()
})
