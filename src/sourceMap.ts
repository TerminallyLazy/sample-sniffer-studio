// The overview and timing editor share one source-to-target projection.
let mapModel=null,mapSelected=-1,mapProject=null,mapSelectedKey='',mapAsList=false
const mapRoot=$('sourceMap')
const mapWidth=1600
function sourceMapOpen(){return !motionDesk.hidden&&motionDesk.classList.contains('overview')}
let mapEditing=false,mapFocusing=false
let mapAxis=null,mapSolo='',mapRedraw=0
const mapSelection=()=>mapModel?.links[mapSelected]
function mapClock(view){
 const digits=view.width<3?3:view.width<30?2:1
 return Array.from({length:9},(_,i)=>`<span style="left:${pct(i/8)}">${timecode(view.lo+view.width*i/8,digits)}</span>`).join('')
}
function mapRowInfo(row){
 return row.links.length?row.links.length+(row.links.length===1?' passage':' passages')+' · '+row.seconds.toFixed(2)+'s':row.state==='checking'?'':row.state
}
function mapLabel(row){
 const a=row.asset,state=mapRowInfo(row)
 return `<button class="mapLabel" data-row="${row.index}" title="${esc(a.name)}">
  <strong>${esc(a.name)}</strong>
  <span><i>${String(row.index+1).padStart(2,'0')}</i><small>${esc(state||'Checking')}</small>${svg('ChevronRight',13)}</span></button>`
}
function mapWave(pcm,axis){
 return motionPath(pcm,Math.max(0,frame(axis.lo)),Math.min(pcm.length,frame(axis.hi)),mapWidth)
}
function mapRail(index){
 const target=index===-1
 return `<div class="mapRail" ${target?'id="targetRail"':''} data-rail="${index}">
   <svg viewBox="0 0 1600 100" preserveAspectRatio="none" aria-hidden="true"></svg>
   <div class="mapNeedle" hidden></div><div class="mapHead" hidden></div>
   ${target?'<div class="mapClock"></div>':'<span class="sourceLength"></span>'}
  </div>`
}
function mapLane(row){
 return `<div class="mapLane" data-lane="${row.index}" style="--row:${row.color}">${mapLabel(row)}${mapRail(row.index)}</div>`
}
function mapBank(rows,below=false){
 if(!rows.length)return ''
 return `<div class="mapBank${below?' below':''}">
   <div class="bankSources">${rows.map(mapLane).join('')}</div>
   <svg class="mapGap" viewBox="0 0 1600 100" preserveAspectRatio="none" aria-hidden="true"></svg>
  </div>`
}
// Fingerprint alignments are leads, separate from the editable PCM links.
// They share the target clock with the waveform but never count towards
// verified coverage, source playback, exports of audio or clip placement.
function mapLeadRows(){
 return typeof trackClues==='undefined'?[]:trackClues.get(p.target.pcm)?.catalog?.candidates||[]
}
function drawMapLeads(){
 const section=$('mapPrints')
 if(!section||!mapModel||!mapAxis)return
 $('mapPrintHighlight')?.remove()
 const rows=mapLeadRows()
 section.hidden=!rows.length||!!mapSolo||mapEditing||mapAsList
 if(section.hidden)return
 const toggle=$('toggleMapPrints'),body=$('mapPrintLanes')
 body.hidden=toggle.getAttribute('aria-expanded')!=='true'
 const n=rows.reduce((s,r)=>s+r.cues.length,0)
 $('mapPrintInfo').textContent=n+(n===1?' possible passage':' possible passages')+' · select to inspect'
 if(body.hidden)return
 const {lo,hi,width}=mapAxis
 const time=t=>timecode(t,1)
 const scroll=body.scrollTop
 body.innerHTML=rows.map((c,i)=>{
  const label=esc(c.artist+' — '+c.title),visible:number[]=[]
  const bars=c.cues.map((q,j)=>{
   const start=Math.max(lo,q.start),end=Math.min(hi,q.end)
   if(end<=start)return ''
   visible.push(j)
   const channel=q.layer==='left'?'Left':q.layer==='right'?'Right':q.layer==='side'?'Center reduced':''
   const cue='Song '+time(q.start)+' to '+time(q.end)+(q.archiveClock?' · Archive ':q.secondary?' · Print B ':' · Catalog ')+time(q.sourceStart)+' to '+time(q.sourceEnd)+
    (q.archiveObservation?' · Archive '+time(q.archiveObservation.sourceStart)+' to '+time(q.archiveObservation.sourceEnd):'')+(channel?' · '+channel:'')+(q.reverse?' · Reverse':'')+(q.agreement?' · Two fingerprints agree':'')
   return `<button type="button" class="mapLeadMarker" data-print-row="${i}" data-print-cue="${j}"
    style="left:${pct((start-lo)/width)};width:${pct((end-start)/width)}" aria-label="${label} · ${cue}" title="${label} · ${cue}"><span aria-hidden="true">${channel?'<em>'+(q.layer==='side'?'L − R':channel)+' · </em>':''}${q.reverse?'← ':''}${time(q.start)}</span></button>`
  }).join('')
  const version=c.possibleSameRecording?' · Possible same recording':''
  return `<div class="mapPrintLine">
    <button type="button" class="mapPrintTitle" data-print-row="${i}" data-print-cue="${visible[0]??0}"
      title="${label}${version}" aria-label="Inspect ${label}${version}">
      <b>${esc(c.title)}</b><small>${esc(c.artist)}</small>
    </button>
    <div class="mapPrintRail">${bars}</div>
   </div>`
 }).join('')
 body.scrollTop=scroll
}
function previewMapLead(event:Event){
 const marker=(event.target as Element).closest<HTMLElement>('.mapLeadMarker')
 if(!marker||!sourceMapOpen())return
 let preview=$('mapPrintHighlight')
 if(event.type==='pointerout'||event.type==='focusout'){
  if(!marker.matches(':hover,:focus-visible'))preview?.remove()
  return
 }
 if(!preview){
  preview=document.createElement('div')
  preview.id='mapPrintHighlight'
  preview.setAttribute('aria-hidden','true')
  $('targetRail').append(preview)
 }
 preview.style.setProperty('--print-accent',getComputedStyle(marker).getPropertyValue('--print-accent'))
 preview.style.left=marker.style.left
 preview.style.width=marker.style.width
}
function inspectMapLead(row?:string,cue?:string){
 stopMotionAudio()
 showInvestigationFindings()
 dialog.querySelector('[data-research="sound"]')?.click()
 if(row!==undefined&&cue!==undefined)focusSoundCue(+row,+cue)
}
function mapStages(data){
 const linked=data.rows.filter(r=>r.links.length)
 const half=Math.ceil(linked.length/2)
 const waiting=data.rows.filter(r=>!r.links.length).map(r=>`<div style="--row:${r.color}">${mapLabel(r)}</div>`).join('')+creditRows(p)
 return `<div id="mapStages">
   ${mapTable(data)}
   <div id="mapLanes">
    ${mapBank(linked.slice(0,half))}
    <div id="mapTarget" class="mapLane">
     <div class="mapLabel" role="group" aria-label="Target"><strong title="${esc(p.target.name)}">${esc(p.target.name)}</strong><small>${timecode(data.length,2)}</small></div>
     ${mapRail(-1)}
    </div>
    ${mapBank(linked.slice(half),true)}
    <section id="mapPrints" hidden aria-label="Fingerprint leads on the song timeline">
     <button type="button" id="toggleMapPrints" aria-expanded="${!linked.length}" aria-controls="mapPrintLanes">
      ${svg('ChevronRight',14)} Fingerprint leads <small id="mapPrintInfo"></small>
     </button>
     <div id="mapPrintLanes" hidden></div>
    </section>
   </div>
   ${waiting?' <div id="mapWaiting">'+waiting+'</div>':''}
   <div id="mapOverview" hidden>
    <svg viewBox="0 0 1600 100" preserveAspectRatio="none" aria-hidden="true"><path fill="#84b9d9" d="${motionPath(p.target.pcm,0,p.target.pcm.length,mapWidth)}"/></svg>
    <div id="mapWindow"></div>
    <input type="range" id="mapPan" aria-label="Pan across target" min="0" max="100000" step="1">
   </div>
  </div>`
}
function passageBox(axis,m,source){
 return mapLanding(axis,source?{at:m.sourceStart,duration:m.sourceEnd-m.sourceStart}:m)
}
// The colours live inside the sampled waveform. Keep the unassigned portions
// neutral and divide simultaneous target hits between their respective layers.
function mapDrawing(asset,axis,links,row=-1){
 const source=row!==-1,id=source?'ref'+row:'mix'
 const bounds=links.map(m=>({m,...passageBox(axis,m,source)}))
 const stripes=source?null:targetStripes(links)
 const blocks=[],tints=[]
 for(const {m,left,width} of bounds){
  if(!width)continue
  const x=left*mapWidth,w=Math.max(.72,width*mapWidth)
  const spans=source?[{start:frame(m.sourceStart),end:frame(m.sourceEnd),level:0,depth:1}]:stripes.get(m)
  let regions=''
  for(const {start,end,level,depth} of spans){
   const part=mapLanding(axis,{at:start/44100,duration:(end-start)/44100})
   if(!part.width)continue
   const region=`x="${part.left*mapWidth}" width="${Math.max(.72,part.width*mapWidth)}" y="${level*100/depth}" height="${100/depth}"`
   regions+=`<rect ${region}/>`
   tints.push(`<rect fill="${m.color}" ${region}/>`)
  }
  blocks.push(`<g class="mapBand" data-passage="${m.number}" fill="${m.color}">
    ${regions}<path stroke="${m.color}" d="M${x},0v100"/>
    <rect class="mapPort" x="${x}" width="${w}" y="${source!==m.below?97:0}" height="3"/>
   </g>`)
 }
 return `<defs><path id="wave-${id}" d="${mapWave(asset.pcm,axis)}"/><clipPath id="mask-${id}"><use href="#wave-${id}"/></clipPath></defs>
  <use href="#wave-${id}" class="mapTrace"/>
  ${blocks.join('')}
  <g clip-path="url(#mask-${id})" pointer-events="none">${tints.join('')}</g>`
}
// Project the two independent recording clocks onto the actual measured
// edges of their rails. This also works for several sources in a single bank.
function mapCurve(below,x,u){
 return below?`M${x},100 C${x},54 ${u},46 ${u},0`:`M${x},0 C${x},46 ${u},54 ${u},100`
}
function drawMapRoutes(){
 if(!sourceMapOpen()||!mapModel||mapAsList||!$('targetRail'))return
 const target=$('targetRail').getBoundingClientRect()
 for(const bank of mapRoot.querySelectorAll('.mapBank:not([hidden])')){
  const gap=bank.querySelector('.mapGap'),bounds=gap.getBoundingClientRect()
  if(!bounds.width)continue
  const below=bank.classList.contains('below'),paths=[]
  const project=(rect,t)=>mapWidth*(rect.left-bounds.left+rect.width*t)/bounds.width
  for(const src of bank.querySelectorAll('.mapLane:not([hidden]) .mapRail')){
   const row=mapModel.rows[+src.dataset.rail],rect=src.getBoundingClientRect()
   for(const m of row.links){
    if(!mapVisible(mapAxis,m))continue
    const a=passageBox(row.axis,m,true),b=mapLanding(mapAxis,m)
    if(!a.width||!b.width)continue
    const x=project(rect,a.left+a.width/2),u=project(target,b.left+b.width/2)
    if(x<0||x>mapWidth)continue
    const d=mapCurve(below,x,u)
    paths.push(`<path class="route${m.adjusted?' adjusted':''}" data-passage="${m.number}" d="${d}" stroke="${m.color}"><title>${m.number} · ${timecode(m.sourceStart,3)} → ${timecode(m.at,3)}</title></path>`)
   }
  }
  gap.style.setProperty('--density',paths.length>90?'.43':paths.length>20?'.57':'.81')
  gap.innerHTML=paths.join('')+'<g class="pickedRoute"></g>'
 }
 mapPaintSelection()
}
const mapSizes=new ResizeObserver(drawMapRoutes)
function mapPaintSelection(){
 const m=mapSelection()
 if(!m)return
 for(const node of mapRoot.querySelectorAll('.pickedRoute'))node.replaceChildren()
 const path=mapRoot.querySelector('.route[data-passage="'+m.number+'"]')
 if(path){
  const picked=path.cloneNode(true)
  picked.removeAttribute('data-passage')
  path.parentNode.querySelector('.pickedRoute').appendChild(picked)
 }
 for(const rail of mapRoot.querySelectorAll('.mapRail')){
  const row=+rail.dataset.rail,source=row!==-1,n=rail.querySelector('.mapNeedle')
  n.hidden=true
  if(source&&row!==m.row||!mapVisible(mapAxis,m))continue
  const box=passageBox(source?mapModel.rows[m.row].axis:mapAxis,m,source)
  n.hidden=false;n.style.left=pct(box.left);n.style.width=pct(box.width)
  if(mapEditing)paintEditHandles(n,source,m)
  else n.replaceChildren()
 }
}
function drawMapView(){
 cancelAnimationFrame(mapRedraw);mapRedraw=0
 if(!sourceMapOpen()||!mapModel)return
 const {length,rows}=mapModel
 $('mapLanes').dataset.hover='';$('mapLanes').classList.remove('followLink')
 const zoomed=mapAxis.scale>1.00001
 if(!zoomed)mapFocusing=false
 const focused=mapFocusing&&mapSelection()
 mapRoot.classList.toggle('zoomed',zoomed)
 mapRoot.classList.toggle('solo',!!mapSolo)
 const visible=mapModel.links.filter(m=>(!mapSolo||m.asset===mapSolo)&&mapVisible(mapAxis,m))
 for(const bank of mapRoot.querySelectorAll('.mapBank')){
  let count=0
  const below=bank.classList.contains('below')
  for(const lane of bank.querySelectorAll('[data-lane]')){
   const row=rows[+lane.dataset.lane]
   lane.hidden=!!mapSolo&&mapSolo!==row.asset.id
   if(lane.hidden)continue
   count++
   const label=lane.querySelector('button')
   label.setAttribute('aria-pressed',String(!!mapSolo))
   label.title=(mapSolo?'Show all sources':'Isolate '+row.asset.name)+(row.layeredSeconds>.001?' · '+row.layeredSeconds.toFixed(2)+' s with other sources':'')
   const links=row.links.filter(m=>mapVisible(mapAxis,m))
   for(const m of links)m.below=below
   row.axis=focused&&focused.row===row.index&&mapVisible(mapAxis,focused)?
    mapFocusedSource(secs(row.asset),mapAxis,focused):mapSourceWindow(secs(row.asset),mapAxis,links)
   lane.querySelector('.mapRail>svg').innerHTML=mapDrawing(row.asset,row.axis,links,row.index)
   const {lo,hi,scale}=row.axis
   lane.querySelector('.sourceLength').textContent=scale>1?timecode(lo,2)+' – '+timecode(hi,2):timecode(hi,1)
  }
  bank.hidden=!count;bank.classList.toggle('multiple',count>1)
 }
 $('targetRail').querySelector('svg').innerHTML=mapDrawing(p.target,mapAxis,visible)
 $('targetRail').querySelector('.mapClock').innerHTML=mapClock(mapAxis)
 drawMapLeads()
 $('mapOverview').hidden=!zoomed
 if(zoomed){
  $('mapWindow').style.left=pct(mapAxis.lo/length)
  $('mapWindow').style.width=pct(mapAxis.width/length)
  $('mapPan').style.setProperty('--grip',pct(mapAxis.width/length))
  $('mapPan').value=String(Math.round(100000*mapAxis.lo/(length-mapAxis.width)))
  $('mapPan').setAttribute('aria-valuetext',timecode(mapAxis.lo)+' – '+timecode(mapAxis.hi))
 }
 $('mapZoomLevel').textContent=Number(mapAxis.scale.toFixed(mapAxis.scale<10?1:0))+'×'
 $('mapZoomOut').disabled=!zoomed
 $('mapZoomIn').disabled=mapAxis.width<=.20001
 $('mapFit').disabled=!zoomed&&!mapSolo
 if(mapAsList)mapPaintSelection()
 else drawMapRoutes()
 syncMapSteps()
}
function viewMapPart(axis,defer=false){
 mapAxis=axis
 if(!defer)drawMapView()
 else if(!mapRedraw)mapRedraw=requestAnimationFrame(drawMapView)
}
function fullSourceMap(){
 mapSolo=''
 if(mapAsList)setMapList(false)
 viewMapPart(mapSpan(mapModel.length))
 mapRoot.querySelector('.mapLane.selected')?.scrollIntoView({block:'nearest'})
}
function zoomMap(factor,anchor?:number,defer=false){
 const m=mapSelection()
 if(anchor===undefined){
  const focus=m&&mapRatio(mapAxis,m.at+m.duration/2)
  anchor=focus>0&&focus<1?focus:.5
 }
 viewMapPart(mapZoomAt(mapModel.length,mapAxis,factor,anchor),defer)
}
function mapTable(data){
 return `<div id="mapTable" hidden><table><thead><tr><th>No.</th><th>Recording</th><th>Source time</th><th>Target time</th><th>Speed</th></tr></thead><tbody>${data.links.map(m=>{
  const r=data.rows[m.row]
  return `<tr data-passage="${m.number}" style="--row:${m.color}">
    <td><button aria-label="Select passage ${m.number}">${String(m.number).padStart(2,'0')}</button>${m.adjusted?'<small title="Edited timing">✎</small>':''}</td>
    <td title="${esc(r.asset.name)}">${esc(r.asset.name)}</td>
    <td>${timecode(m.sourceStart,3)} – ${timecode(m.sourceEnd,3)}</td>
    <td>${timecode(m.at,3)} – ${timecode(m.at+m.duration,3)}</td>
    <td>${m.reverse?'← ':''}${Number(m.rate.toFixed(3))}×${m.pitch?' · '+m.pitch+' st':''}</td></tr>`
 }).join('')}</tbody></table></div>`
}
function lastCrateScan(){
 const local=typeof localScans!=='undefined'&&localScans.get(p)
 if(local?.run===studioRun)return local.stats
 if(studioRun.project!==p||!studioRun.crateSearch?.finished||studioRun.mode==='local')return
 return studioRun.crateSearch
}
function mapStats(data){
 if(data.pending)return `<span>Checking ${data.rows.length} ${data.rows.length===1?'recording':'recordings'}</span><progress max="100" value="${data.percent}"></progress><b>${data.percent}%</b>`
 if(data.problem)return esc(data.problem)
 const waiting=missingCredits(p).length,search=lastCrateScan()
 const possible=mapLeadRows().length
 const clues=typeof trackClues!=='undefined'&&trackClues.get(p.target.pcm)
 const open=clues?.pairs.length?orderSoundPairs(clues.pairs,data.links,clues.catalog?.candidates).filter(pair=>pair.needsLead).length:0
 const repeats=open?'<span class="soundLeadStat"><button id="mapRepeats" title="Review repeated phrases without a lead">'+open+(open===1?' repeat with gaps':' repeats with gaps')+' '+svg('ChevronRight',13)+'</button></span>':''
 const leads=possible?'<span class="soundLeadStat"><button id="mapSoundLeads" title="Open approximate fingerprint matches in Evidence">'+possible+(possible===1?' sound lead':' sound leads')+' '+svg('ChevronRight',13)+'</button></span>':''
 const edited=data.links.filter(m=>m.adjusted).length
 const limited=search&&(search.unavailable||search.unreadable||search.overflow||search.folderUnavailable)
 const notice=limited?'<span class="limitedScan" title="'+search.unavailable+' Crates unavailable · '+search.unreadable+' unreadable · '+search.overflow+' over capacity'+(search.folderUnavailable?' · Source folder unavailable':'')+'">Partial audio scan</span>':''
 if(!data.rows.length)return leads+repeats+notice+(waiting?'<span>'+waiting+' '+(waiting===1?'reference':'references')+'</span>':'<span>No verified passages</span>')
 const total=Number((data.length-data.seconds).toFixed(2))
 return notice+`<span class="matchedCount"><b>${data.sources} of ${data.rows.length}</b> matched</span>${leads}${repeats}
 ${data.peak?`<span class="peakStat"><button id="mapPeak" title="Go to the busiest overlap at ${timecode(data.peak.start,3)} · ${data.overlap.toFixed(2)} s layered in total"><b>${data.peak.rows.length}</b> layers <em>at ${timecode(data.peak.start,2)}</em> ${svg('ChevronRight',13)}</button></span>`:''}
 <span><b>${data.links.length}</b> ${data.links.length===1?'passage':'passages'}</span>
 <span><b>${data.seconds.toFixed(2)} s</b> mapped</span>
 ${data.overlap>.001?`<span><b>${data.overlap.toFixed(2)} s</b> layered</span>`:''}
 <span>${total} s unmapped</span>${edited?`<span>${edited} edited</span>`:''}${waiting?'<span>'+waiting+' awaiting audio</span>':''}${data.partial?'<span>Partial scan</span>':''}`
}
function mapProgress(){
 if(!sourceMapOpen()||!mapModel||!$('mapStats'))return
 $('mapStats').innerHTML=mapStats({...mapModel,pending:linkIndex.pending,percent:linkIndex.percent,problem:linkIndex.problem})
 drawMapLeads()
}
function showSourceMap(assetId?:string,clipId?:string){
 if(!p.target.pcm.length||!hasSourceMap()||busy||story)return
 stopMotionAudio()
 mapSizes.disconnect()
 if(mapProject!==p){mapProject=p;resetPassageHistory();mapEditing=false;mapSelectedKey='';mapAsList=false;mapAxis=null;mapSolo=''}
 mapModel=passageData(p,getSourceLinks(p),linkIndex)
 const data=mapModel,has=!!data.links.length
 if(!has||assetId)mapEditing=false
 mapRoot.classList.toggle('targetOnly',!has)
 mapRoot.classList.toggle('editing',mapEditing)
 mapRoot.classList.toggle('asList',mapAsList&&has)
 const focus=assetId&&data.links.find(m=>m.asset===assetId&&(!clipId||m.clip===clipId))
 if(focus){
  mapSelectedKey=sourceKeyFor(focus);mapSolo=assetId;mapAsList=false
  mapFocusing=!!clipId
  mapAxis=clipId?mapFocalWindow(data.length,focus):mapSpan(data.length)
 }
 if(!mapAxis)mapAxis=mapSpan(data.length)
 if(!data.rows.some(r=>r.asset.id===mapSolo&&r.links.length))mapSolo=''
 const offsets=[...mapRoot.querySelectorAll('.bankSources')].map(b=>b.scrollLeft)
 motionDesk.hidden=false
 motionDesk.classList.add('overview')
 motionBrowsing=false
 motionDeck=[];motionCut=motionIndex=-1
 caseText('motionTitle','Source map')
 caseShow('motionRecord',false)
 caseShow('motionAll',false)
 caseShow('motionSource',has)
 caseShow('motionAB',has)
 caseShow('motionTarget',true)
 caseShow('motionCuts',false)
 for(const id of ['motionHistory','motionPrev','motionIndex','motionNext','motionReplay'])caseShow(id,false)
 $('motionSource').lastChild.textContent='Source'
 $('motionSource').title='Play source passage'
 $('motionSource').setAttribute('aria-label','Play source passage')
 mapRoot.innerHTML=`<div id="mapSummary">
   <div id="mapStats" role="status">${mapStats(data)}</div>
   ${mapEditing?traceTimingTools():''}
   <div id="mapZoom" role="group" aria-label="Map zoom">
    <button id="mapZoomOut" aria-label="Zoom out" title="Zoom out (−)">${svg('Minus',15)}</button>
    <output id="mapZoomLevel" aria-label="Map scale">1×</output>
    <button id="mapZoomIn" aria-label="Zoom in" title="Zoom in (+)">${svg('Plus',15)}</button>
    <button id="mapFit" title="Fit all sources and the entire song (0)">Full map</button>
   </div>
  </div>
  ${mapStages(data)}
  <div id="mapNote" hidden></div>
  <div id="mapInspector"><button id="mapPrevious" aria-label="Previous passage" title="Previous passage">${svg('ChevronLeft',16)}</button>
   <output id="mapNumber"></output><button id="mapNext" aria-label="Next passage" title="Next passage">${svg('ChevronRight',16)}</button>
   <div id="mapDetail"></div><button id="mapInspect" title="Focus both recordings (F)" aria-label="Zoom to selected passage">${svg('ZoomIn',16)} Focus</button>
  </div>`
 mapSelected=has?Math.max(0,data.links.findIndex(m=>sourceKeyFor(m)===mapSelectedKey)):-1
 drawMapView()
 for(const [i,bank] of Array.from(mapRoot.querySelectorAll('.bankSources')).entries()){
  bank.scrollLeft=offsets[i]||0
  bank.addEventListener('scroll',drawMapRoutes,{passive:true})
  mapSizes.observe(bank)
 }
 mapSizes.observe($('targetRail'))
 if(!has){
  motionDeck=[{kind:'listen',target:{asset:p.target,start:0,end:data.length},source:null,edges:[],label:'Target',verified:false}]
  motionIndex=0
  mapSelected=-1
  $('mapInspector').textContent=data.pending||data.problem||!data.rows.length?'':'No verified passages'
 }else selectMapPassage(mapSelected,false)
 setMapList(mapAsList&&has)
 arrangeMotion()
}
function setMapList(show){
 if(show&&mapEditing){mapEditing=false;mapAsList=true;return showSourceMap()}
 mapAsList=show
 $('mapZoom').hidden=show
 if(show&&(mapSolo||mapAxis.scale>1)){
  mapSolo='';viewMapPart(mapSpan(mapModel.length))
 }
 $('mapTable').hidden=!show
 mapRoot.classList.toggle('asList',show)
 drawMapLeads()
 if(show)mapPaintSelection()
 else drawMapRoutes()
 syncWorkspaceControls()
 mapRoot.querySelector(show?'tr.selected':'.mapLane.selected')?.scrollIntoView({block:'nearest',inline:'nearest'})
}
function resetSourceMap(){
 mapSizes.disconnect();resetPassageHistory();mapEditing=false;mapFocusing=false
 cancelAnimationFrame(mapRedraw);mapRedraw=0;mapAxis=null;mapSolo=''
 mapProject=mapModel=null;mapSelected=-1;mapSelectedKey='';mapAsList=false
 motionDesk.classList.remove('overview')
 mapRoot.replaceChildren()
}
function selectMapPassage(index,scroll=true,layers?:any[]){
 const data=mapModel,m=data.links[index]
 if(!m)return
 stopMotionAudio()
 const changed=mapSelected!==index
 mapSelected=index;mapSelectedKey=sourceKeyFor(m)
 const row=data.rows[m.row],a=row.asset
 const edge={id:m.clip,label:'Passage '+m.number,sourceStart:m.sourceStart,sourceEnd:m.sourceEnd,
   targetStart:m.at,targetEnd:m.at+m.duration,rate:m.rate,pitch:m.pitch,gain:m.gain,reverse:!!m.reverse,polarity:m.polarity}
 motionDeck=[{kind:'linked',target:{asset:p.target,start:0,end:data.length},source:{asset:a,start:0,end:secs(a)},
   edges:[edge],label:m.adjusted?'Edited passage':'Aligned passage',verified:!m.adjusted}]
 motionIndex=motionCut=0
 for(const node of mapRoot.querySelectorAll('.selected'))node.classList.remove('selected')
 const lane=mapRoot.querySelector('[data-lane="'+row.index+'"]')
 const tr=mapRoot.querySelector('tr[data-passage="'+m.number+'"]')
 lane.classList.add('selected');tr?.classList.add('selected')
 mapRoot.style.setProperty('--focus',m.color)
 const axis=scroll&&!mapAsList?mapReveal(data.length,mapAxis,m):mapAxis
 if(mapSolo&&mapSolo!==a.id){mapSolo=a.id;viewMapPart(axis)}
 else if(axis!==mapAxis||changed&&mapFocusing)viewMapPart(axis)
 else mapPaintSelection()
 syncMapSteps()
 const details=$('mapDetail')
 const times=(lo,hi)=>timecode(lo,3)+' – '+timecode(hi,3)
 const stack=layers??passageLayers(data.links,m)
 const other=stack.filter(layer=>layer!==m)
 if(mapEditing)passageFields(details,m)
 else details.innerHTML=`<strong title="${esc(a.name)}">${esc(a.name)}</strong><span title="Source time">${times(m.sourceStart,m.sourceEnd)}</span>
  <i>→</i><span title="Target time">${times(m.at,m.at+m.duration)}</span>
  <small>${m.adjusted?'Edited · ':''}${m.method==='spectral'?'Approx. · ':''}${Number(m.rate.toFixed(3))}×${m.reverse?' · Reverse':''}${m.pitch?' · '+m.pitch+' st':''}${m.polarity<0?' · Inverted':''}</small>`
 if(other.length){
  const next=stack[(stack.indexOf(m)+1)%stack.length]
  const button=document.createElement('button')
  button.dataset.layer=String(next.number)
  button.title='Also mapped here · '+other.map(layer=>data.rows[layer.row].asset.name).join(' · ')
  button.textContent='+'+other.length+(other.length===1?' layer':' layers')
  button.onclick=()=>{
   pauseMotionFollow()
   selectMapPassage(next.number-1,true,stack)
  }
  details.append(button)
 }
 details.title=a.name+' · '+times(m.sourceStart,m.sourceEnd)+' → '+p.target.name+' · '+times(m.at,m.at+m.duration)
 const label=$('mapNote'),review=mapEditing?null:traceReview(row)
 label.hidden=!review
 if(review){
  label.dataset.assessment=review.assessment
  label.innerHTML='<b>'+esc(review.reviewer||'Astra')+' · '+esc(review.assessment)+'</b><button data-passage="'+review.passage+
   '" title="Select the reviewed passage">Checked at '+timecode(review.target[0],2)+'</button> '+esc(review.cue)
 }
 if(mapEditing)syncTraceTimingTools()
 if(scroll)(mapAsList?tr:lane)?.scrollIntoView({block:'nearest',inline:'nearest'})
}
function mapPlayhead(lane,seconds){
 if(!sourceMapOpen())return
 const source=lane==='source',m=mapModel?.links[mapSelected]
 if(source&&!m)return
 const rail=source?mapRoot.querySelector('[data-rail="'+m.row+'"]'):$('targetRail')
 const head=rail?.querySelector('.mapHead')
 if(head){
  const axis=source?mapModel.rows[m.row].axis:mapAxis
  head.hidden=!Number.isFinite(seconds)||seconds<axis.lo||seconds>axis.hi
  if(!head.hidden)head.style.left=pct(mapRatio(axis,seconds))
 }
}
function exportSourceMap(){
 if(linkIndex.pending)return
 const data=traceData(p,getSourceLinks(p),linkIndex)
 if(!data.links.length&&!hasResearch(p))return
 const summary=traceReport(data,0,data.links.length)
 const layers=data.layers.map(({start,end,rows})=>({targetStart:start,targetEnd:end,rows}))
 const listeningNotes=data.rows.map(traceReview).filter(Boolean)
 const run=studioRun.project===p&&studioRun.mode==='complete'&&studioRun.report
 const astraReport=run&&run.map===traceSignature(data)?run.text:null
 const edited=passageData(p,getSourceLinks(p),linkIndex).links.filter(m=>m.adjusted).map(m=>({
  asset:m.asset,measured:m.from.map(f=>f/44100),edited:passageBounds(m).map(f=>f/44100)
 }))
 const report={target:p.target.name,...summary,...sourceResearchData(p,data.links),layers,...(listeningNotes.length&&{listeningNotes}),...(astraReport&&{astraReport}),
  ...(astraReport&&studioRun.lookup&&{sourceLookup:studioRun.lookup}),
  ...(edited.length&&{manualEdits:{columns:['sourceStart','sourceEnd','targetStart','targetEnd'],units:'seconds',changes:edited}}),gaps:data.gaps,crateSearch:lastCrateScan(),...(p.credits?.length&&{credits:p.credits})}
 const filename='Sample Sniffer - '+p.target.name.replace(/[^a-z0-9 _-]/gi,'').slice(0,90)+' - passages.json'
 download(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}),filename)
 return filename
}
function syncMapSteps(){
 const m=mapSelection()
 if(!m)return
 const links=mapSolo?mapModel.rows[m.row].links:mapModel.links
 const at=mapSolo?m.local:m.number
 $('mapNumber').textContent=at+' / '+links.length
 $('mapPrevious').disabled=at===1;$('mapNext').disabled=at===links.length
}
function stepMap(direction){
 const m=mapSelection()
 if(!m)return
 const next=mapSolo?mapModel.rows[m.row].links[m.local-1+direction]:mapModel.links[mapSelected+direction]
 if(next)selectMapPassage(next.number-1)
}
function focusMapSelection(){
 const m=mapSelection()
 if(!m)return
 setMapList(false)
 mapFocusing=true
 viewMapPart(mapFocalWindow(mapModel.length,m))
}
let skipMapClick=false
mapRoot.addEventListener('click',event=>{
 if(!sourceMapOpen())return
 const el=event.target as HTMLElement,button=el.closest('button')
 if(el.closest('#mapOverview,[data-time]')||skipMapClick&&!button)return
 pauseMotionFollow()
 if(button?.id==='mapPrevious')return stepMap(-1)
 if(button?.id==='mapNext')return stepMap(1)
 if(button?.id==='mapZoomIn')return zoomMap(2)
 if(button?.id==='mapZoomOut')return zoomMap(.5)
 if(button?.id==='mapFit')return fullSourceMap()
 if(button?.id==='mapSoundLeads')return inspectMapLead()
 if(button?.id==='mapRepeats'){
  stopMotionAudio()
  showInvestigationFindings()
  if($('reviewRepeats'))$('reviewRepeats').click()
  else dialog.querySelector('[data-research="repeats"]')?.click()
  return
 }
 if(button?.id==='toggleMapPrints'){
  button.setAttribute('aria-expanded',String(button.getAttribute('aria-expanded')!=='true'))
  drawMapLeads()
  return
 }
 if(button?.dataset.printRow!==undefined)return inspectMapLead(button.dataset.printRow,button.dataset.printCue)
 if(button?.id==='mapPeak'){
  const {peak,rows}=mapModel
  const at=(peak.start+peak.end)/2
  const stack=peak.rows.map(id=>rows[id-1].links.find(m=>frame(m.at)<=Math.floor(at*44100)&&frame(m.at+m.duration)>Math.floor(at*44100)))
  fullSourceMap()
  selectMapPassage(stack[0].number-1,true,stack)
  viewMapPart(mapFocalWindow(mapModel.length,{at:peak.start,duration:peak.end-peak.start}))
  return
 }
 if(button?.id==='mapInspect')return focusMapSelection()
 if(button?.dataset.row!==undefined){
  const row=mapModel.rows[+button.dataset.row]
  if(!row.links.length){stopMotionAudio();return motionFocus(row.asset.id)}
  mapSolo=mapSolo?'':row.asset.id
  const m=mapSelection()
  const pick=m?.row===row.index?m:row.links.find(hit=>mapVisible(mapAxis,hit))||row.links[0]
  viewMapPart(mapReveal(mapModel.length,mapAxis,pick))
  selectMapPassage(pick.number-1)
  return
 }
 const rail=el.closest<HTMLElement>('[data-rail]')
 const chosen=el.closest<HTMLElement>('[data-passage]')
 if(rail){
  const row=mapModel.rows[+rail.dataset.rail],bounds=rail.getBoundingClientRect()
  const x=clamp((event.clientX-bounds.left)/bounds.width,0,1)
  // A hit on a source always uses that recording's clock, even below
  // the target. Cycle reused source regions and overlapping layers.
  const axis=row?row.axis:mapAxis,time=axis.lo+x*axis.width
  const candidates=(row?row.links:mapModel.links).filter(m=>(!mapSolo||m.asset===mapSolo)&&mapVisible(mapAxis,m))
  const distance=m=>row?Math.max(0,m.sourceStart-time,time-m.sourceEnd):Math.max(0,m.at-time,time-m.at-m.duration)
  const matches=candidates.filter(m=>distance(m)===0)
  if(matches.length){
   const previous=matches.findIndex(m=>m.number===mapSelected+1)
   const exact=chosen&&matches.find(m=>m.number===+chosen.dataset.passage)
   const hit=previous<0&&exact?exact:matches[(previous+1)%matches.length]
   return selectMapPassage(hit.number-1,true,passageLayers(mapModel.links,hit,mapHitTime(hit,!!row,time)))
  }
  const nearest=candidates.reduce((best,m)=>!best||distance(m)<distance(best)?m:best,null)
  if(nearest&&distance(nearest)<axis.width*5/bounds.width)return selectMapPassage(nearest.number-1)
 }
 if(chosen){
  if(!mapAsList)mapRoot.focus({preventScroll:true})
  selectMapPassage(+chosen.dataset.passage-1)
 }
})
let mapDrag=null
mapRoot.addEventListener('pointerdown',event=>{
 skipMapClick=false
 if(!sourceMapOpen()||mapAsList||event.button!==0||!event.isPrimary)return
 const el=event.target as HTMLElement,rail=el.closest<HTMLElement>('.mapRail')
 if(!rail||el.closest('#mapOverview'))return
 if(mapEditing&&startPassageDrag(event,rail))return
 mapRoot.focus({preventScroll:true})
 if(mapAxis.scale<=1)return
 mapDrag={id:event.pointerId,x:event.clientX,axis:mapAxis,width:rail.clientWidth,rail}
})
mapRoot.addEventListener('pointermove',event=>{
 if(!mapDrag||event.pointerId!==mapDrag.id||!sourceMapOpen())return
 const dx=event.clientX-mapDrag.x
 if(!skipMapClick&&Math.abs(dx)<5)return
 if(!skipMapClick){
  skipMapClick=true
  pauseMotionFollow()
  mapDrag.rail.setPointerCapture(event.pointerId)
  mapRoot.classList.add('panning')
 }
 const {axis,width}=mapDrag
 viewMapPart(mapSpan(mapModel.length,axis.lo-dx*axis.width/width,axis.width),true)
})
function endMapDrag(event){
 if(!mapDrag||event.pointerId!==mapDrag.id)return
 mapDrag=null;mapRoot.classList.remove('panning')
}
window.addEventListener('pointerup',endMapDrag)
window.addEventListener('pointercancel',endMapDrag)
mapRoot.addEventListener('input',event=>{
 const control=event.target as HTMLInputElement
 if(control.id!=='mapPan'||!sourceMapOpen())return
 pauseMotionFollow()
 viewMapPart(mapSpan(mapModel.length,(mapModel.length-mapAxis.width)*(Number(control.value)/100000),mapAxis.width),true)
})
mapRoot.addEventListener('wheel',event=>{
 if(!sourceMapOpen()||mapAsList)return
 const rail=(event.target as Element).closest('.mapRail')
 if(!rail)return
 const box=rail.getBoundingClientRect()
 if(event.ctrlKey||event.metaKey){
  event.preventDefault();pauseMotionFollow()
  const delta=event.deltaY*(event.deltaMode===1?15:1)
  zoomMap(Math.exp(-clamp(delta*.02,-.6,.6)),(event.clientX-box.left)/box.width,true)
 }else if(mapAxis.scale>1&&(event.shiftKey||Math.abs(event.deltaX)>Math.abs(event.deltaY))){
  event.preventDefault();pauseMotionFollow()
  viewMapPart(mapSpan(mapModel.length,mapAxis.lo+(event.deltaX||event.deltaY)*mapAxis.width/box.width,mapAxis.width),true)
 }
},{passive:false})
function mapKey(e){
 if(!sourceMapOpen()||e.ctrlKey||e.metaKey||e.altKey||(e.target as HTMLElement).matches('[data-time]'))return
 if((e.target as HTMLElement).id==='mapPan'&&['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)){
  e.preventDefault();e.stopPropagation();pauseMotionFollow()
  viewMapPart(mapSpan(mapModel.length,mapAxis.lo+mapAxis.width*(['ArrowLeft','ArrowDown'].includes(e.key)?-.1:.1),mapAxis.width))
  return
 }
 if(!['ArrowRight','ArrowLeft','+','=','-','0','f','F'].includes(e.key))return
 e.preventDefault();e.stopPropagation();pauseMotionFollow()
 if(e.key==='ArrowLeft'||e.key==='ArrowRight')return stepMap(e.key==='ArrowLeft'?-1:1)
 if(e.key==='0')return fullSourceMap()
 if(e.key.toLowerCase()==='f')return focusMapSelection()
 if(mapAsList)setMapList(false)
 zoomMap(e.key==='-'?.5:2)
}
mapRoot.addEventListener('keydown',mapKey)

// Highlight both ends without changing the selection or stopping playback.
function followMapLink(event){
 if(!sourceMapOpen()||mapAsList||mapDrag||passageDrag||event.pointerType==='touch')return
 const to=event.type==='pointerout'?event.relatedTarget:event.target
 const id=to?.closest?.('#mapLanes [data-passage]')?.dataset.passage
 const lanes=$('mapLanes')
 if(!lanes||lanes.dataset.hover===(id||''))return
 lanes.dataset.hover=id||''
 lanes.classList.toggle('followLink',!!id)
 for(const el of lanes.querySelectorAll('.lit'))el.classList.remove('lit')
 if(id)for(const el of lanes.querySelectorAll('[data-passage="'+id+'"]'))el.classList.add('lit')
}
for(const name of ['pointerover','pointerout','focusin','focusout'])mapRoot.addEventListener(name,previewMapLead)
mapRoot.addEventListener('pointerover',followMapLink)
mapRoot.addEventListener('pointerout',followMapLink)
