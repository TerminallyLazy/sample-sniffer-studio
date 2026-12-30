let spectral=false
const palette=['#55e6ff','#ffb35f','#c19aff','#5af2b1','#7fb9ff','#fa91bf','#a2df75','#c8cede']
function colorOf(s:string){return palette[Math.max(0,p.slices.findIndex(a=>a.id===s))%palette.length]}
const reduced=window.matchMedia('(prefers-reduced-motion: reduce)')
let sourceAsset,sourceStart=0,sourceEnd=0,sourceKey='',lastActive='',lastStoryIndex=-1
const peaks=new WeakMap()
function waveform(canvas:HTMLCanvasElement,audio:Float32Array,color:string,start=0,end=audio.length,amp=1){
 if(!canvas)return
 const w=canvas.offsetWidth,h=canvas.offsetHeight
 if(w<=0||h<=0)return
 const d=clamp(window.devicePixelRatio||1,2,3)
 canvas.width=Math.ceil(w*d);canvas.height=Math.ceil(h*d)
 const g=canvas.getContext('2d')!
 g.scale(d,d);g.fillStyle=color;g.globalAlpha=.55;g.fillRect(0,h/2,w,.8);g.globalAlpha=1
 const size=(end-start)/w
 let rows=peaks.get(audio)
 if(!rows){rows=new Map();peaks.set(audio,rows)}
 const key=[w,start,end].join()
 let vals=rows.get(key)
 if(!vals){
   vals=[]
   for(let x=0;x<w;x++){
     let l=Math.max(0,Math.floor(start+x*size)),r=Math.min(audio.length,Math.ceil(start+(x+1)*size))
     let mx=0,sum=0,step=Math.max(1,Math.floor((r-l)/384))
     for(let i=l;i<r;i+=step){let a=Math.abs(audio[i]);if(a>mx)mx=a;sum+=a*a}
     const rms=l<r?Math.sqrt(sum*step/(r-l)):0
     vals.push(mx*.58+rms*.84)
   }
   if(rows.size>45)rows.clear()
   rows.set(key,vals)
 }
 for(let i=0;i<w;i++){
   let half=Math.max(.45,Math.min(.99,vals[i]*amp)*h*.5)
   g.fillRect(i,h/2-half,1.1,2*half)
 }
}
function speaker(name:string,label:string,detail:string,icon:string,extra=''){
 return `<button class="trackbtn ${mode===name?'active':''}" data-act="mode-${name}" title="Listen to ${label.toLowerCase()}">${svg(icon,20)}<span>${label}</span></button><div class="tracksub" title="${esc(detail)}">${esc(detail)}</div>${extra}`
}
function sourceView(assetId?:string,force=false){
 const c=story?story.list[story.index]:getSel()
 const a=getAsset(assetId||getSlice(c?.slice)?.asset)||p.refs[0]||p.target
 const k=a.id+'-'+c?.slice+'-'+mode
 if(k===sourceKey&&!force)return
 const changed=sourceAsset!==a
 sourceKey=k;sourceAsset=a
 const cuts=p.slices.filter(s=>s.asset===a.id)
 sourceStart=cuts.length?Math.min(...cuts.map(s=>s.start)):0
 sourceEnd=cuts.length?Math.max(...cuts.map(s=>s.end)):secs(a)||1
 const selectedCut=getSlice(c?.slice)
 if(changed&&selectedCut?.asset===a.id)moveSource(slicePlacement(c,selectedCut).src,.5)
 else moveSource(changed?sourceStart:sourceAxis.lo)
 const {lo,hi}=sourceAxis
 const fromMix=a===p.target
 const title=fromMix&&cuts.length?'Mix cuts':'Source'
 const sub=fromMix?'':a.name
 $('sourceInfo').innerHTML=speaker('source',title,fromMix?(cuts.length?cuts.length+' slices':'No source loaded'):sub,'Disc3',btn('sources','FolderPlus','','icon addsource','Source recordings ('+p.refs.length+')'))+axisReadout(sourceAxis)
 const el=$('source')
 const levels=intervalRows(cuts,s=>s.start,s=>s.end)
 const visible=cuts.map(s=>({s,part:timelinePart(sourceAxis,s.start,s.end)})).filter(v=>v.part)
 const widths=el.clientWidth
 const uses=new Map()
 for(const clip of p.clips)uses.set(clip.slice,(uses.get(clip.slice)||0)+1)
 el.innerHTML=`<canvas class="wave under"></canvas>`+visible.map(({s,part})=>{
   const {level,depth}=levels.get(s)
   const n=uses.get(s.id)||0
   const active=s.id===c?.slice
   const info=`${s.id} · ${timecode(s.start,3)} – ${timecode(s.end,3)} · ${n} ${n===1?'use':'uses'}`
   return `<button class="piece cut${part.width*widths<14?' fine':''}${active?' related':''}" style="--c:${colorOf(s.id)};left:${pct(part.left)};width:${pct(part.width)};top:${pct(level/depth)};height:${pct(1/depth)}" data-cut="${s.id}" data-slice="${s.id}" title="${info}" aria-label="Hear source ${info}" aria-pressed="${active}"><canvas class="wave"></canvas><span class="letter">${s.id}</span>${part.width*widths>118?`<span class="cuttime">${timecode(s.start,3)}</span>`:''}</button>`
 }).join('')
 waveform(el.querySelector('.under'),a.pcm,'#8c99a4',frame(lo),frame(hi),1.25)
 el.querySelectorAll('[data-cut]').forEach((b,i)=>{
  const {s,part}=visible[i]
  waveform(b.querySelector('canvas'),a.pcm,colorOf(s.id),frame(part.lo),frame(part.hi),1.47)
 })
 drawPan($('sourcePan'),sourceAxis,sourceStart,sourceEnd)
}
function axisReadout(axis){
 if(!p.target.pcm.length)return ''
 return `<small class="axisReadout">${timecode(axis.lo,2)} – ${timecode(axis.hi,2)}</small>`
}
function drawGrid(){
 const inc=beat(), w=viewWidth(), ruler=$('ruler')
 let spacing=inc
 while(spacing/w*ruler.clientWidth<45&&spacing<1e6)spacing*=2
 while(spacing/w*ruler.clientWidth>290)spacing/=2
 if(spacing<inc&&spacing/w*ruler.clientWidth<82)spacing*=2
 const useTime=spacing<inc-.00001
 let ticks='',lines=''
 const phase=p.beatOffset||0
 for(let j=Math.max(0,Math.floor((viewStart-phase+.00000001)/spacing));phase+j*spacing<viewStart+w-.00001;j++){
   let t=phase+j*spacing,left=pct(xAt(t)), b=j*spacing/inc
   let label=(Math.floor((b+.00001)/4)+1)+'.'+(1+Math.floor((b+.00001)%4))
   const bar=Math.abs(b/4-Math.round(b/4))<.00001
   ticks+=`<div class="tick ${bar?'bar':''}" style="left:${left};width:${pct(spacing/w)}"><span>${useTime?timecode(t,w<1?3:2):label}</span></div>`
   lines+=`<i class="gridline ${bar?'bar':''}" style="left:${left}"></i>`
 }
 ruler.innerHTML=ticks
 const area=p.range?`<div class="region" style="left:${pct(xAt(p.range[0]))};width:${pct((p.range[1]-p.range[0])/w)}"></div>`:''
 ruler.insertAdjacentHTML('beforeend',area)
 $('beatInfo').innerHTML=p.range?btn('unselect','X','Clear loop','hint'):`<span class="rlabel">${useTime?'TIME':'BARS / BEATS'}</span>`
 return {lines,area}
}
function layoutTracks(){
 const c=story?story.list[story.index]:getSel(), list=story?(story.step==='whole'&&story.proposal?story.proposal:story.list.slice(0,story.landed)):p.clips
 const axis=timelineAxis()
 syncArrangeZoom()
 drawPan($('trackPan'),axis,0,projectEnd())
 sourceView(undefined,true)
 const {lines,area}=drawGrid()
 $('targetInfo').innerHTML=speaker('target','Target',p.target.name,'AudioLines')+axisReadout(axis)
 $('rebuildInfo').innerHTML=speaker('rebuild','Rebuild',list.length+' chop'+(list.length===1?'':'s'),'Layers')
 const blocks=list.map(k=>({k,part:timelinePart(axis,k.at,k.at+duration(k))})).filter(v=>v.part)
 const box=(k,part)=>`--c:${colorOf(k.slice)};left:${pct(part.left)};width:${pct(part.width)}`
 $('target').innerHTML=lines+area+'<canvas class="targetwave"></canvas>'+blocks.map(({k,part})=>`<i class="marker ${k.slice===c?.slice?'related':''}" data-slice="${k.slice}" style="${box(k,part)}"></i>`).join('')
 const cv=$('target').querySelector('canvas')
 if(spectral&&p.target.pcm.length&&cv.offsetWidth){
   cv.classList.add('spectrum')
   paintSpectrum(cv,p.target.pcm,frame(viewStart),frame(viewStart+viewWidth()))
   $('target').insertAdjacentHTML('beforeend','<span class="freqAxis"><i>16k</i><i>800</i><i>40 Hz</i></span>')
 }else waveform(cv,p.target.pcm,'#b0d7ed',frame(viewStart),frame(viewStart+viewWidth()),1.51)
 const solo=list.some(k=>k.solo)
 const lane=$('rebuild'),laneWidth=lane.clientWidth
 lane.innerHTML=lines+area+blocks.map(({k,part})=>{
   let extra=k.reverse?svg('FlipHorizontal2',14):''
   if(k.rate!==1)extra+=+k.rate.toFixed(2)+'×'
   if(k.pitch)extra+=(k.pitch>0?'+':'')+k.pitch+' st'
   if(k.mute)extra=svg('VolumeX',14)
   else if(k.solo)extra=svg('Headphones',14)
   const chosen=k.id===c?.id
   return `<button class="piece clip${part.width*laneWidth<14?' fine':''} ${chosen?'selected':''} ${k.slice===c?.slice?'related':''} ${k.mute||(solo&&!k.solo)?'quiet':''}" style="${box(k,part)}" data-slice="${k.slice}" data-clip="${k.id}" aria-label="Chop ${k.slice} at ${timecode(k.at)}" aria-pressed="${chosen}" title="${k.slice} · ${timecode(k.at)}${k.reverse?' · Reversed':''} · Drag to move"><canvas class="wave"></canvas><span class="letter">${k.slice}</span><span class="changes">${extra}${k.confirmed?svg('Check',13):''}</span></button>`
 }).join('')
 lane.querySelectorAll('[data-clip]').forEach((el,i)=>{
   const {k,part}=blocks[i],pcm=rendered(k)
   waveform(el.querySelector('canvas'),pcm,colorOf(k.slice),frame(part.lo-k.at),Math.min(pcm.length,frame(part.hi-k.at)),1.47)
 })
 lastActive=''
}
function modes(){
 if(typeof updateGalleryPlayback==="function"&&!$("gallery").hidden)updateGalleryPlayback()
 if(typeof syncTraceModes==="function")syncTraceModes()
 updateMaster()
 for(const b of $$('#rackMonitor button'))b.setAttribute('aria-pressed',String('mode-'+mode===b.dataset.act))
 const cycling=typeof patternPlaying==='function'&&patternPlaying()
 const deckOn=typeof phono!=='undefined'&&phono.on&&!playing&&!story&&!audition
 $('modes').innerHTML=['target','rebuild','source'].map((m,i)=>btn('mode-'+m,'',['Target','Rebuild','Source'][i],'choice '+(mode===m?'active':''),'Listen to '+m)).join('')
 $('loop').classList.toggle('active',looping)
 $('loop').setAttribute('aria-pressed',String(looping))
 $('play').innerHTML=svg(deckOn||cycling||playing||audition||(story&&!story.paused)?'Pause':'Play',22)
 $('play').setAttribute('aria-label',deckOn?'Stop turntable playback':cycling?'Stop pattern':playing||audition||(story&&!story.paused)?'Pause':'Play')
 $('muteMaster').innerHTML=svg(muted||volume===0?'VolumeX':'Volume2',19)
 $('volume').style.setProperty('--value',pct(muted?0:volume))
 $('watch').innerHTML=story?svg('X')+'Exit breakdown':svg('Clapperboard',19)+'Replay cuts'
 $('watch').disabled=!p.events.length||busy
 $('total').textContent=timecode(cycling?cycleLength:audition?.labRef?secs(audition.labRef):mode==='source'?sourceEnd-sourceStart:mode==='target'?secs(p.target):projectEnd())
}
function toolbar(){
 const off=!getSel(),tools=$('toolbar')
 if(story?.scrubbing){$('stepCount').textContent=(story.index+1)+' / '+story.list.length;return}
 if(story){
   tools.innerHTML=`<div class="replayTitle">${svg('Clapperboard')}Replay analysis</div>${btn('back','StepBack','','icon','Previous chop')}<input type="range" id="scrub" min="0" max="${story.list.length-1}" step="1" value="${story.index}" style="--value:${pct(story.index/Math.max(1,story.list.length-1))}" aria-label="Breakdown step">${btn('forward','StepForward','','icon','Next chop')}<span id="stepCount"></span><div class="spacer"></div>${btn('speed','FastForward',story.speed+'×','hint','Playback speed')}${btn('finish','SkipForward','Finish','btn compact')}`
   $('stepCount').textContent=(story.index+1)+' / '+story.list.length
   return
 }
 tools.innerHTML=btn('undo','Undo2','','icon','Undo (⌘ Z)',!undoStack.length)+btn('redo','Redo2','','icon','Redo (⇧ ⌘ Z)',!redoStack.length)+btn('reset','RotateCcw','','icon','Restore detected arrangement',!dirty)+'<b class="sep"></b>'+btn('manual','Plus','','icon','Create chop (C)')+btn('split','Scissors','','icon','Split at cursor or center (S)',off)+btn('dup','Copy','','icon','Duplicate (D)',off)+btn('delete','Trash2','','icon','Delete selected chop',off)+'<b class="sep"></b>'+btn('spectrum','AudioWaveform',spectral?'Waveform':'Spectrum','hint spectrumToggle '+(spectral?'active':''),spectral?'Show target waveform':'Show target spectrogram · 40 Hz to 16 kHz')+'<div class="spacer"></div><button data-act="focusPlacement" id="cutReadout" aria-label="Focus selected chop"></button><div class="spacer"></div>'+(p.range?btn('scanRange','ScanLine','Analyze loop','hint'):btn('sources','Library',p.refs.length?p.refs.length+' reference'+(p.refs.length===1?'':'s'):'Add sources','hint evidenceBtn','Manage source recordings'))+btn('snap','Magnet','Snap','hint '+(snap?'active':''),'Snap to quarter beats (G)')
 arrangeReadout()
}
const knobDefs={pitch:['Pitch',-12,12,1],rate:['Speed',.25,2.5,.05],gain:['Gain',-24,12,.5]}
const db=v=>Math.round(20*Math.log10(Math.max(.001,v))*2)/2
function dial(key,value){
 const [name,min,max,step]=knobDefs[key], frac=clamp((value-min)/(max-min),0,1)
 return `<label class="dial" data-dial="${key}" title="Drag up or down to change ${name.toLowerCase()}. Double click to reset."><span class="knob" style="--turn:${frac*270-135}deg;--arc:${frac*270}deg"><i></i></span><div><span>${name}</span><strong>${knobLabel(key,value)}</strong></div><input type="range" aria-label="${name}" min="${min}" max="${max}" step="${step}" value="${value}"></label>`
}
function knobLabel(k,v){return k==='rate'?v.toFixed(2)+'×':(v>0?'+':'')+v+(k==='pitch'?' st':' dB')}
function inspector(){
 const el=$('inspector'),c=getSel()
 $('samplerLabel').innerHTML=''
 if(story){showStory();return}
 if(!c){el.innerHTML='<div class="empty row">'+svg('Scissors')+(p.baseline.length?'Restore the detected chops or drag one from Source.':p.target.pcm.length?'Select a region to chop.':'Drop a song')+'<div class="spacer"></div>'+(p.baseline.length?btn('reset','RotateCcw','Restore','btn'):p.target.pcm.length?btn('manual','Scissors','Chop','btn'):btn('import','Upload','Import','btn'))+'</div>';return}
 const copies=p.clips.filter(k=>k.slice===c.slice)
 el.style.setProperty('--c',colorOf(c.slice))
 el.innerHTML=`<div class="samplerFace">
 <div class="padSide">
 <button data-act="hear" class="chopScreen" title="Hear unprocessed source · ${c.slice}">
 <span class="row"><b>CHOP ${c.slice}</b><span class="spacer"></span>${Math.round(duration(c)*1000)} ms<span>·</span>${copies.length} use${copies.length>1?'s':''}</span>
 <canvas id="chopWave"></canvas></button>
 <div id="pads">${padMarkup()}</div></div>
 <div class="controlSide">
 <div class="dials row">${dial('pitch',c.pitch)}${dial('rate',c.rate)}${dial('gain',db(c.gain))}</div>
 <div class="row toggles">${btn('reverse','FlipHorizontal2','Reverse','btn compact '+(c.reverse?'lit':''))}${btn('mute','VolumeX','Mute','btn compact '+(c.mute?'lit':''),'Mute chop (M)')}${btn('solo','Headphones','Solo','btn compact '+(c.solo?'lit':''),'Solo chop')}${btn('detail','SlidersHorizontal','','icon framed '+(showDetails?'lit':''),'Trim, compare and review match')}</div>
 </div></div>`
 drawChopWave()
 if(showDetails){
   openDialog('Chop '+esc(c.slice)+' · Edit and compare','<div id="details"></div>')
   dialog.classList.add('detailsView');details()
 }
}
function details(){
 const c=getSel();if(!c)return
 const s=getSlice(c.slice),a=getAsset(s.asset),others=p.clips.filter(k=>k.slice===c.slice&&k.id!==c.id)
 const trim=(prop,label,range)=>`<label>${label} (ms)<input type="number" data-field="${prop}" min="0" step="1" max="${range}" value="${Math.round((c[prop]??(prop==='fade'?.003:0))*1000)}"></label>`
 const max=Math.max(0,(s.end-s.start-.01)*1000)
 $('details').innerHTML=`<div class="evidence"><div><strong>${s.asset===p.target.id?'From this mix':(c.confirmed?'Confirmed':c.status==='manual'?'Manual chop':!c.score?'Added chop':'Likely match')+' · '+esc(a.name)}</strong> &nbsp; ${timecode(s.start,3)} – ${timecode(s.end,3)}
 <div class="explain">${s.asset===p.target.id?'Source unknown. This chop uses audio from the finished mix.':(c.score?'Audio similarity '+Math.round(100*c.score)+'% at detection. ':'No detection score. ')+(others.length?'Also used at '+others.slice(0,5).map(k=>timecode(k.at)).join(', ')+'.':'Used once in this arrangement.')}</div></div>
 <div class="row">${btn('compare','Ear','Listen along','btn compact')}${s.asset!==p.target.id?btn('confirm','Check',c.confirmed?'Unconfirm':'Confirm','btn compact'):''}${btn('delete','X','Reject','btn compact')}</div></div>
 ${(c.alternatives||[]).map((alt,i)=>{const s=getSlice(alt.slice);return btn('alt-'+i,'AudioLines','Try '+esc(getAsset(s.asset).name)+' · '+timecode(s.start)+' · '+Math.round(alt.score*100)+'%','btn compact')}).join(' ')}
 <div class="trim row">${trim('trimStart','Trim left',max)}${trim('trimEnd','Trim right',max)}${trim('fade','Fade',200)}<label>Start time (s)<input type="number" data-field="at" min="0" max="${projectEnd()+8}" step=".001" value="${+c.at.toFixed(3)}"></label>
 <label class="all"><input type="checkbox" id="copies" ${allCopies?'checked':''}>Edit all copies</label></div>`
}
function render(){
 if(typeof syncSourceLinks==='function')syncSourceLinks()
 if(window.studioReady)drawCrate()
 $('title').textContent=p.target.name
 document.querySelector('.cover').classList.add('custom')
 if(typeof syncMusic==='function')syncMusic();else $('meta').innerHTML=`${+p.bpm.toFixed(1)}<small>BPM</small><span>4/4</span>`
 layoutTracks();toolbar();inspector();modes();renderTrace();if(typeof paintRack==="function"&&page==="rack"&&!busy)paintRack()
 $('status').innerHTML=busy||!p.target.pcm.length?'':isMix()?
  svg('Info',15)+'Source unknown · '+btn('sources','','Add source recordings','hint'):
  svg('CircleCheck',15)+studioCount(p.slices.length,'source slice')+' &nbsp;·&nbsp; '+btn('sources','',studioCount(p.refs.length,'recording')+' searched','hint')
 updateCursors()
}
