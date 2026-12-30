// Timing corrections have their own undo history. Audition the adjusted
// windows immediately, but keep the arrangement and measured evidence intact.
let passageUndo=[],passageRedo=[],passageDrag=null
function resetPassageHistory(){passageUndo=[];passageRedo=[];passageDrag=null}
function setMapEditing(on){
 if(busy||story||!p.target.pcm.length)return
 pauseMotionFollow()
 if(!sourceMapOpen())openStudioTrace()
 if(!sourceMapOpen())return
 mapEditing=!!on&&!!mapModel.links.length
 if(mapEditing){mapAsList=false;mapSolo=''}
 showSourceMap()
 mapRoot.focus({preventScroll:true})
}
function traceTimingTools(){
 const control=(id,icon,title)=>`<button id="${id}" title="${title}" aria-label="${title}">${svg(icon,16)}</button>`
 return `<div class="traceTimingTools" role="group" aria-label="Timing changes">
  ${control('passageUndo','Undo2','Undo timing change')}
  ${control('passageRedo','Redo2','Redo timing change')}
  ${control('passageReset','RotateCcw','Restore measured timing')}</div>`
}
function syncTraceTimingTools(){
 $('passageUndo').disabled=!passageUndo.length
 $('passageRedo').disabled=!passageRedo.length
 $('passageReset').disabled=!mapSelection()?.adjusted
}
const passageLabels=['Source start','Source end','Target start','Target end']
function passageFields(el,m){
 const field=i=>`<input data-time="${i}" aria-label="${passageLabels[i]}" spellcheck="false" inputmode="decimal" title="${passageLabels[i]} · ↑ ↓ 1 ms · Shift 10 ms">`
 // Keep the fields mounted when a blur commits a time. A click or Tab
 // into the adjacent field should still put the caret there.
 if(!el.querySelector('.clockPair'))el.innerHTML=`<strong></strong>
  <span class="clockPair">${field(0)} – ${field(1)}</span><i>→</i>
  <span class="clockPair">${field(2)} – ${field(3)}</span><small></small>`
 const times=passageBounds(m)
 for(const input of el.querySelectorAll('[data-time]')){
  input.value=input.defaultValue=timecode(times[+input.dataset.time]/44100,3)
 }
 el.querySelector('strong').textContent=mapModel.rows[m.row].asset.name
 el.querySelector('small').textContent=(m.adjusted?'Edited · ':'')+Number(m.rate.toFixed(3))+'×'+(m.reverse?' · Reverse':'')
 el.querySelector('[data-layer]')?.remove()
}
function editPosition(seconds){
 const match=/^(?:(\d{1,3}):)?(\d+(?:[.,]\d{1,6})?)$/.exec(seconds.trim())
 if(!match)return NaN
 const s=Number(match[2].replace(',','.'))
 if(match[1]&&s>=60)return NaN
 return frame(Number(match[1]||0)*60+s)
}
function writePassage(m,next){
 stopMotionAudio()
 p.traceEdits=next
 dirty=true
 mapSelectedKey=m.origin
 const data=passageData(p,getSourceLinks(p),linkIndex)
 const hit=data.links.find(l=>l.origin===m.origin)
 if(!hit||data.links.length!==mapModel.links.length)return showSourceMap()
 mapModel=data
 if(mapSolo&&hit.asset!==mapSolo)mapSolo=''
 mapSelected=hit.number-1
 $('mapStats').innerHTML=mapStats(data)
 $('mapTable').outerHTML=mapTable(data)
 const label=mapRoot.querySelector('[data-row="'+hit.row+'"] small')
 if(label)label.textContent=mapRowInfo(data.rows[hit.row])
 viewMapPart(mapReveal(data.length,mapAxis,hit))
 selectMapPassage(hit.number-1,false)
}
function changePassage(m,to){
 const old=passageBounds(m)
 if(old.every((v,i)=>v===to[i]))return
 const [s,e,a,b]=to
 const speed=(e-s)/(b-a)
 if(!to.every(Number.isSafeInteger)||s<0||a<0||s>=e||a>=b||e>mapModel.rows[m.row].asset.pcm.length||b>p.target.pcm.length||speed<.125||speed>8){
  notify('Check the time range and speed (0.125× – 8×).')
  showSourceMap();return
 }
 const previous=p.traceEdits||[]
 const next=revisedPassages(previous,m,to)
 passageUndo.push({key:m.origin,previous,next})
 if(passageUndo.length>80)passageUndo.shift()
 passageRedo=[]
 writePassage(m,next)
}
function timeHistory(redo){
 const from=redo?passageRedo:passageUndo,to=redo?passageUndo:passageRedo
 const step=from.at(-1)
 if(!step)return
 const m=mapModel.links.find(l=>l.origin===step.key)
 if(!m)return notify('The original passage is unavailable.')
 to.push(from.pop())
 writePassage(m,redo?step.next:step.previous)
}
function paintEditHandles(n,source,m){
 const axis=source?mapModel.rows[m.row].axis:mapAxis
 const start=source?m.sourceStart:m.at,end=source?m.sourceEnd:m.at+m.duration
 n.innerHTML=`<span data-grip="move" title="Move ${source?'source':'target'} range"></span>`+
  (start>=axis.lo?'<span data-grip="start" title="Trim start"></span>':'')+
  (end<=axis.hi?'<span data-grip="end" title="Trim end"></span>':'')
}
function startPassageDrag(event,rail){
 const part=event.target.closest('[data-grip]')?.dataset.grip,m=mapSelection()
 if(!part||!m)return false
 const source=+rail.dataset.rail!==-1,row=mapModel.rows[m.row]
 const axis=source?row.axis:mapAxis
 const initial=passageBounds(m)
 passageDrag={pointer:event.pointerId,m,part,rail,source,axis,initial,to:initial,x:event.clientX,
  limit:(source?row.asset:p.target).pcm.length,scale:axis.width/rail.getBoundingClientRect().width}
 event.preventDefault()
 rail.setPointerCapture(event.pointerId)
 return true
}
function previewPassage(d){
 const [s,e,a,b]=d.to
 const box=mapLanding(d.axis,d.source?{at:s/44100,duration:(e-s)/44100}:{at:a/44100,duration:(b-a)/44100})
 const n=d.rail.querySelector('.mapNeedle')
 n.style.left=pct(box.left);n.style.width=pct(box.width)
 for(const field of mapRoot.querySelectorAll('[data-time]'))field.value=timecode(d.to[+field.dataset.time]/44100,3)
 const line=mapRoot.querySelector('.pickedRoute path')
 if(!line)return
 const span=line.closest('.mapGap').getBoundingClientRect()
 const pos=el=>{const b=el.getBoundingClientRect();return mapWidth*(b.left+b.width/2-span.left)/span.width}
 const x=pos(mapRoot.querySelector('[data-rail="'+d.m.row+'"] .mapNeedle')),u=pos($('targetRail').querySelector('.mapNeedle'))
 line.setAttribute('d',mapCurve(d.m.below,x,u))
}
mapRoot.addEventListener('pointermove',e=>{
 const d=passageDrag
 if(!d||e.pointerId!==d.pointer||!d.rail.isConnected)return
 const dx=e.clientX-d.x
 if(!skipMapClick&&Math.abs(dx)<3)return
 if(!skipMapClick){stopMotionAudio();pauseMotionFollow();mapRoot.classList.add('trimming')}
 skipMapClick=true
 d.to=passageMove(d.initial,d.source?'source':'target',d.part,frame(dx*d.scale),d.limit)
 previewPassage(d)
})
function finishPassageDrag(event){
 const d=passageDrag
 if(!d||d.pointer!==event.pointerId)return
 passageDrag=null;mapRoot.classList.remove('trimming')
 if(!d.rail.isConnected||!mapEditing||!sourceMapOpen()||d.m!==mapSelection()||!skipMapClick)return
 if(event.type==='pointerup')changePassage(d.m,d.to)
 else showSourceMap()
}
window.addEventListener('pointerup',finishPassageDrag)
window.addEventListener('pointercancel',finishPassageDrag)
mapRoot.addEventListener('click',e=>{
 if(!mapEditing)return
 const btn=(e.target as HTMLElement).closest('button')
 if(btn?.id==='passageUndo'||btn?.id==='passageRedo')timeHistory(btn.id==='passageRedo')
 if(btn?.id==='passageReset'&&mapSelection())changePassage(mapSelection(),mapSelection().from)
})
mapRoot.addEventListener('change',e=>{
 const field=e.target as HTMLInputElement
 if(field.dataset.time===undefined||!mapEditing||!mapSelection()||field.defaultValue===field.value)return
 const m=mapSelection(),values=passageBounds(m)
 values[+field.dataset.time]=editPosition(field.value)
 changePassage(m,values)
})
mapRoot.addEventListener('keydown',e=>{
 const field=e.target as HTMLInputElement
 if(field.dataset.time===undefined||!mapEditing||!mapSelection())return
 const i=+field.dataset.time,m=mapSelection()
 if(e.key==='Enter'){e.preventDefault();mapRoot.focus()}
 else if(e.key==='Escape'){field.value=timecode(passageBounds(m)[i]/44100,3);mapRoot.focus()}
 else if(e.key==='ArrowUp'||e.key==='ArrowDown'){
  e.preventDefault()
  const next=editPosition(field.value)/44100+(e.key==='ArrowUp'?1:-1)*(e.shiftKey ? .01 : .001)
  if(Number.isFinite(next))field.value=timecode(Math.max(0,next),3)
 }
})
