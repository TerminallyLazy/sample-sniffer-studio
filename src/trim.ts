// Coordinates are integer sample frames, including both ends of the viewport.
// The end of the audio region is exclusive, like Float32Array.subarray.
function zoneRange(z,i=padIndex):Region{
 const q=p.groove.padParams[i]
 return [frame(z.start+(q.trimStart||0)),frame(z.end-(q.trimEnd||0))]
}
function trimGesture(kind,initial,from,to,limit):Region{
 const [a,b]=initial
 if(kind==='in')return [clamp(a+to-from,0,b-1),b]
 if(kind==='out')return [a,clamp(b+to-from,a+1,limit)]
 if(kind==='move'){
   const n=clamp(to-from,-a,limit-b)
   return [a+n,b+n]
 }
 const l=Math.min(from,to,limit-1)
 return [l,Math.max(l+1,from,to)]
}
function trimQuiet(pcm,start,end){
 // Retain a short lead-in and release. A completely silent pad can be
 // moved onto the next attack without changing the other fifteen zones.
 const audible=i=>Math.abs(pcm[i])>.001
 let l=start,r=end
 while(l<r&&!audible(l))l++
 if(l===r){
   while(l<pcm.length&&!audible(l))l++
   if(l===pcm.length)return null
   r=Math.min(pcm.length,Math.max(l+1,Math.max(start,l-88)+end-start))
 }
 const ceiling=r
 while(r>l&&!audible(r-1))r--
 return [Math.max(start,l-88),Math.min(ceiling,r+88)]
}
function trimSurface(id){
 const edge=(key,label)=>`<span role="slider" class="cutGrip ${key}" tabindex="0" id="${id}${key}" aria-label="${label}" title="${label} · Drag or use arrows · Shift for single samples"><i></i></span>`
 return `<canvas id="${id}" tabindex="-1" aria-label="Sample waveform" title="Drag to select · Shift-drag to move · Click to audition"></canvas>${edge('in','Trim start')}${edge('out','Trim end')}`
}
function bindTrimSurface(id,asset,initial,options){
 const c=$(id),limit=asset.pcm.length,handles=[$(id+'in'),$(id+'out')]
 let range=initial,view=[0,limit],drag=null
 const inside=()=>view[0]<=range[0]&&range[1]<=view[1]
 const at=n=>(n-view[0])/(view[1]-view[0])
 const draw=()=>{
   if(!inside())view=[0,limit]
   const [a,b]=range,marks=(options.marks?.()||[]).filter(t=>t>view[0]&&t<view[1]).map(at)
   displayWave(c,asset.pcm.subarray(...view),at(a),at(b),marks)
   handles.forEach((h,i)=>{
     h.style.left=pct(at(range[i]))
     h.setAttribute('aria-valuemin',String(i?a+1:0))
     h.setAttribute('aria-valuemax',String(i?limit:b-1))
     h.setAttribute('aria-valuenow',String(range[i]))
     h.setAttribute('aria-valuetext',timecode(range[i]/44100,5))
   })
   options.draw?.(range,at,view[1]-view[0]<limit)
 }
 const set=(next,focus=false)=>{
   range=next
   if(focus){
     const pad=Math.ceil((range[1]-range[0])/8)
     view=[Math.max(0,range[0]-pad),Math.min(limit,range[1]+pad)]
   }else view=[0,limit]
   draw()
 }
 const toggleZoom=()=>set(range,view[1]-view[0]===limit)
 const commit=()=>{
   if(options.commit(range)===false){range=initial;draw()}
   else initial=range
 }
 const pointerDown=e=>{
   if(drag||e.button!==0||e.isPrimary===false||!limit||busy||story)return
   const target=e.currentTarget,box=c.getBoundingClientRect(),x=e.clientX
   const a=at(range[0])*box.width,b=at(range[1])*box.width
   const d0=Math.abs(x-box.left-a),d1=Math.abs(x-box.left-b)
   const near=Math.min(d0,d1)<(e.pointerType==='touch'?12:6)
   const kind=target===handles[0]?'in':target===handles[1]?'out':e.shiftKey?'move':near?(d0<d1?'in':'out'):'draw'
   const locate=f=>Math.round(view[0]+clamp((f.clientX-box.left)/box.width,0,1)*(view[1]-view[0]))
   const from=locate(e),before=range
   e.preventDefault()
   target.focus?.({preventScroll:true})
   target.setPointerCapture(e.pointerId)
   drag=e.pointerId
   let moved=false
   const move=f=>{
     if(drag!==f.pointerId||!moved&&Math.abs(f.clientX-x)<2)return
     if(!moved)options.begin?.()
     moved=true
     range=trimGesture(kind,before,from,locate(f),limit)
     options.change?.(range)
     draw()
   }
   const finish=f=>{
     if(drag!==f.pointerId)return
     if(f.type==='pointerup')move(f)
     drag=null
     target.onpointermove=target.onpointerup=target.onpointercancel=target.onlostpointercapture=null
     if(f.type!=='pointerup'){range=before;options.change?.(range);draw();return}
     if(moved)commit()
     else if(target===c)options.tap?.()
   }
   target.onpointermove=move
   target.onpointerup=target.onpointercancel=target.onlostpointercapture=finish
 }
 c.onpointerdown=pointerDown
 handles.forEach((h,i)=>{
   h.onpointerdown=pointerDown
   h.onkeydown=e=>{
     const k=e.key
     if(!['ArrowLeft','ArrowDown','ArrowRight','ArrowUp','Home','End','Enter',' '].includes(k))return
     e.preventDefault();e.stopPropagation()
     if(k==='Enter'||k===' '){if(!e.repeat)options.tap?.();return}
     const delta=(e.shiftKey?1:e.altKey?441:44)*(['ArrowLeft','ArrowDown'].includes(k)?-1:1)
     const to=k==='Home'?0:k==='End'?limit:range[i]+delta
     const next=trimGesture(i?'out':'in',range,range[i],to,limit)
     if(next[i]===range[i])return
     options.begin?.();range=next;options.change?.(range);draw();commit()
   }
 })
 return {draw,set,toggleZoom,at,update(next){range=initial=next;draw()},get range(){return range}}
}

function updatePadRange(index,zone,[a,b]){
 if(busy||story||padIndex!==index||zone!==padZone()||a<0||a>=b||b>getAsset(zone.asset).pcm.length)return false
 if(b-a>frame(300)){notify('Select up to 5 minutes per pad. Use Chop for a longer section.');return false}
 const before=zoneRange(zone,index)
 if(before[0]===a&&before[1]===b)return true
 if(!p.groove.padParams[index].loop)stopPadVoices(index)
 rackEdit(()=>{
   Object.assign(zone,{start:a/44100,end:b/44100,cropped:true})
   Object.assign(p.groove.padParams[index],{trimStart:0,trimEnd:0})
 },false)
 refreshPadLoops(index)
 return true
}
function wirePadWave(){
 const z=padZone(),a=z&&getAsset(z.asset),c=$('signalLCD'),index=padIndex
 if(!c||!a)return
 if(c.editor?.zone===z){c.editor.draw();return}
 const editor=bindTrimSurface('signalLCD',a,zoneRange(z),{
   marks:()=>p.program.banks[p.program.bank].zones.filter(s=>s?.asset===a.id&&s!==z).map(s=>frame(s.start)),
   draw:([l,r],at,zoomed)=>{
     // The voice reports its playhead relative to the untrimmed legacy zone.
     const from=at(l-frame(p.groove.padParams[index].trimStart||0))
     const to=at(r+frame(p.groove.padParams[index].trimEnd||0))
     Object.assign($('cursorBound').style,{left:pct(from),width:pct(to-from)})
     $('padIn').textContent='IN '+timecode(l/44100,3)
     $('padOut').textContent='OUT '+timecode(r/44100,3)
     $('padLength').textContent=Math.round((r-l)/44.1)+' ms'
     const zoom=$('padZoom')
     zoom.title=zoomed?'Show full source':'Zoom to selection'
     zoom.setAttribute('aria-label',zoom.title)
     zoom.innerHTML=svg(zoomed?'ZoomOut':'ZoomIn',16)
   },
   commit:range=>updatePadRange(index,z,range),
   tap:()=>triggerGear('pad',pitched?7:index)
 })
 c.editor={draw:editor.draw,zone:z}
 $('padZoom').onclick=editor.toggleZoom
 editor.draw()
}

// The larger editor is a draft until Apply. Preview, live slicing and WAV
// export all read the exact same in/out frames as the grips.
function zoneMarkup(a,lo,hi,chop,trim,z,bank){
 const options=assets().map(x=>`<option value="${esc(x.id)}" ${x===a?'selected':''}>${esc(x.name)}</option>`).join('')
 return `<div class="zoneForm">
   <div class="cutTools"><select id="zoneAsset" aria-label="Recording" ${trim?'disabled':''}>${options}</select>
     <button class="btn compact" id="zoneAll">Select all</button>
     <button class="btn compact" id="zoneQuiet">Trim silence</button>
     <button class="btn compact" id="zoneZoom" aria-label="Zoom to selection">${svg('ZoomIn')}</button>
   </div>
   <div class="cutView">${trimSurface('zoneDisplay')}<i hidden id="zoneCursor"></i></div>
   <div class="cutBounds">
    <label>In · s<input id="zoneIn" type="number" min="0" step=".001" value="${lo}"></label>
    <label>Out · s<input id="zoneOut" type="number" min="0" step=".001" value="${hi}"></label>
    <output id="zoneDuration"></output>
   </div>
   ${chop?`<div><label>Division<select id="zoneMethod"><option value="even">Equal slices</option><option value="manual">Tap cuts live</option><option value="peaks">Snap to attacks</option><option value="beat">One beat per pad</option><option value="find">Detected cuts</option></select></label><label>Pads<select id="zoneCount"><option>16</option><option>8</option><option>4</option><option>2</option></select></label></div>
   <div id="liveChops" class="liveChop"><button class="btn compact" id="chopRun">Tap cuts live</button><button disabled id="chopMark" class="btn compact markBeat">Cut · Space</button><output id="chopStats"></output></div>`:''}
   <output id="zoneError" role="status" hidden></output>
   <div class="cutActions"><button class="btn" id="zoneListen" title="Audition selection · Space">${svg('Play',15)}Audition</button>
   <button class="btn" id="zoneWav" title="Download selection as WAV">${svg('Download',16)}WAV</button>
   ${!chop&&z?'<button class="btn" id="zoneClear">Unassign</button>':''}
   <button class="btn primary" id="zoneApply">${chop?'Replace bank '+'ABCD'[bank]:trim?'Crop to '+padTag(padIndex):'Assign pad'}</button></div>
 </div>`
}
