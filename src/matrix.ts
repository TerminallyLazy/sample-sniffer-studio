// The front-panel symbols are drawn on the same 24-unit grid as the OLED icons.
function deviceIcon(name:string){
 const marks={
  pads:'<path d="M2 2h7v7H2zM14 2h7v7h-7zM2 14h7v7H2z"/><rect x="14" y="14" width="7" height="7" fill="currentColor" rx="1"/>',
  keys:'<path d="M2 20V4h20v16zM7 20v-7m5 7V4m5 16v-7"/><path d="M7 5v8m10-8v8" stroke-width="3.8"/>',
  drums:'<ellipse cx="12" cy="12" rx="10" ry="4"/><path d="M2 12v5a10 4 0 0 0 20 0v-5M6 15v5m12-5v5M3 2l8 8M21 2l-8 8"/>',
  synth:'<path d="M1 14Q5 -5 9 12T17 12Q19 4 23 9M1 21h22"/>',
  grid:'<path d="M2 4h3m4 0h3m6 0h4M2 12h3m10 0h7M2 20h10m6 0h4" stroke-width="3"/><path d="M14 2v20" stroke="#f2f2e8" stroke-width="1"/>',
  mixer:'<path d="M4 2v20M12 2v20M20 2v20"/><path d="M1 8h6m2 8h6m2-11h6" stroke-width="4"/>',
  fx:'<path d="M2 15V8l6 4v-2l7-6v16l-7-6v-2zM18 8q4 4 0 8M21 5q5 7 0 14"/>'
 }
 return '<svg viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linejoin="round" aria-hidden="true">'+marks[name]+'</svg>'
}

// The grid writes the existing pattern. Each gesture snapshots just once.
function prepareGrid(){
 if(stepVoice==='pad'&&!p.groove.padMap.some(Boolean))stepVoice='drum'
 pitched=false
}
function gridRows(kind:string,pad:number,note:number){
 const start=kind==='pad'?8*Math.floor(pad/8):kind==='drum'?0:Math.min(84,12*Math.floor(note/12))
 const count=kind!=='synth'?8:start===84?13:12
 return Array.from({length:count},(_,i)=>kind==='synth'?start+count-1-i:start+i)
}
function gridState(g,kind:string,index:number,s:number){
 return kind==='synth'?+g.notes[s].includes(index):kind==='drum'?g.drums[index][s]:g.pads[index][s]
}
function gridMark(g,kind,index,s,insert){
 const value=gridState(g,kind,index,s)
 if(!!value===insert)return false
 if(kind==='synth'&&insert&&g.notes[s].length>=8)return false
 writeStep(s,kind,index)
 return true
}
function gridName(index:number){
 return stepVoice==='drum'?groove.voices[index]:stepVoice==='pad'?padTag(index):pitchName(index)
}
function gridSelection(){
 return stepVoice==='pad'?padIndex:stepVoice==='drum'?drumIndex:noteIndex
}
function patternGrid(){
 const kind=stepVoice,g=p.groove,rows=gridRows(kind,padIndex,noteIndex)
 const key=kind==='drum'?g.kit:kind==='synth'?pitchName(rows.at(-1))+' – '+pitchName(rows[0]):padTag(rows[0])+' – '+padTag(rows.at(-1))
 const modes=[['drum','Drums'],['pad','Pads'],['synth','Synth']].map(([id,name])=>
  `<button class="cap ${kind===id?'down':''}" data-grid-kind="${id}" aria-label="Edit ${name.toLowerCase()} sequence" aria-pressed="${kind===id}">${name}</button>`).join('')
 const range=kind==='drum'?['808','909'].map(id=>ink('kit-'+id,id,'',id===g.kit)).join(''):
  [-1,1].map(n=>`<button class="cap" data-grid-shift="${n}" aria-label="${n<0?'Lower':'Higher'} ${kind==='pad'?'pads':'octave'}" ${n<0?Math.min(...rows)<=(kind==='pad'?0:24)?'disabled':'':Math.max(...rows)>=(kind==='pad'?15:96)?'disabled':''}>${svg(n<0?'ChevronDown':'ChevronUp',16)}</button>`).join('')
 const lanes=rows.map((idx,lane)=>{
  const name=gridName(idx),blank=kind==='pad'&&!padZone(idx)
  const color=kind==='synth'?[1,3,6,8,10].includes(idx%12)?'blue':'mint':['amber','red','blue','blue','red','mint','paper','mint'][lane]
  return `<div class="matrixLane ${color}" data-row="${idx}">
   <button class="matrixListen" data-hear="${idx}" aria-label="${blank?'Assign':'Play'} ${name}" title="${blank?'Assign':'Audition'} ${name}">${svg(blank?'Plus':'Play',14)}${name}</button>
   ${seqArray(16,s=>`<button data-column="${s}" aria-label="${name} step ${s+1}" ${blank?'disabled':''}><i></i></button>`).join('')}
  </div>`
 }).join('')
 return `<div class="voiceTop">${plate('SQ–16','Pattern editor')}<div class="bankStrip matrixControls">${modes}<i></i>${range}<button class="cap" id="gridGuide" aria-label="How to edit a pattern">${svg('CircleHelp',17)}</button></div></div>
 <div id="patternScreen" data-part="${kind}">
 <div class="matrixScroll">
 <div class="matrixRuler"><b>${key}</b>${seqArray(16,s=>`<span data-count="${s}">${padNo(s)}</span>`).join('')}</div>
 ${lanes}</div>
 <div class="matrixReadout"><b id="gridItem"></b><div class="matrixMini" aria-label="All parts">${['drum','pad','synth'].map(part=>`<button data-grid-kind="${part}" aria-label="Show ${part} sequence">${seqArray(16,s=>'<i></i>').join('')}</button>`).join('')}</div>
 <output id="gridBeat"></output></div></div>`
}
function syncPatternGrid(){
 const screen=$('patternScreen')
 if(!screen)return
 const kind=stepVoice,g=p.groove
 for(const row of screen.querySelectorAll('[data-row]')){
  const i=Number(row.dataset.row)
  row.classList.toggle('matrixSelected',gridSelection()===i)
  for(const cell of row.querySelectorAll('[data-column]')){
    const s=+cell.dataset.column,v=gridState(g,kind,i,s)
    if(cell.dataset.hit===String(v))continue
    cell.dataset.hit=String(v)
    cell.setAttribute('aria-pressed',String(!!v))
    cell.style.setProperty('--hit',String(v))
    cell.title=gridName(i)+' · '+padNo(s)+(v&&kind!=='synth'?' · '+Math.round(v*100)+'%':'')
  }
 }
 for(const track of screen.querySelectorAll('[data-grid-kind]')){
  const name=track.dataset.gridKind
  ;[...track.children].forEach((el,s)=>el.classList.toggle('written',name==='synth'?!!g.notes[s].length:(name==='drum'?g.drums:g.pads).some(row=>row[s])))
 }
 $('gridItem').textContent=kind==='pad'&&!padZone(gridSelection())?'Choose + to assign a sample':gridName(gridSelection())+'  ·  '+(kind==='synth'?'Note':kind==='drum'?g.kit:'Bank '+'ABCD'[p.program.bank])
}
function lightPatternGrid(s:number){
 const screen=$('patternScreen');if(!screen)return
 for(const col of screen.querySelectorAll('.current'))col.classList.remove('current')
 if(s>=0)for(const col of screen.querySelectorAll('[data-column="'+s+'"],[data-count="'+s+'"]'))col.classList.add('current')
 $('gridBeat').textContent=s<0?'16 steps':'Beat '+(1+Math.floor(s/4))+'  ·  '+padNo(s)
}
function bindPatternGrid(){
 const screen=$('patternScreen');if(!screen)return
 const kind=stepVoice
 const pick=i=>{
  if(kind==='pad')padIndex=i
  if(kind==='synth')noteIndex=i
  if(kind==='drum')drumIndex=i
 }
 for(const btn of $$('#unit [data-grid-kind]')){
  btn.onclick=()=>{stepVoice=btn.dataset.gridKind;paintRack()}
 }
 for(const btn of $$('#unit [data-grid-shift]')){
   btn.onclick=()=>{pick(clamp(gridSelection()+(kind==='pad'?8:12)*Number(btn.dataset.gridShift),kind==='pad'?0:24,kind==='pad'?15:95));paintRack()}
 }
 $('gridGuide').onclick=()=>openDialog('Pattern grid',`<div class="teGuide">
 <p>Each step lasts a sixteenth note. Press the black play key to loop one bar.</p>
 <p>Tap a row name to listen. Drag from an empty step to draw or a lit one to erase. Undo restores the stroke.</p>
 <p>Color shows the voice. Brighter hits are louder. Select a strip to edit drums, pads or synth.</p>
 <p><b>Choke</b> replaces other pads on a step. <b>Layer</b> adds the bar to the rebuild.</p></div>`)
 for(const el of screen.querySelectorAll('[data-hear]'))el.onclick=()=>{
   const i=+el.dataset.hear
   if(kind==='pad'&&!padZone(i)){pick(i);updateSteps();programDialog('assign');return}
   triggerGear(kind,i)
 }
 let drag=null
 function mark(cell){
   const i=Number(cell.parentElement.dataset.row),s=Number(cell.dataset.column),g=p.groove
   if(cell.disabled||!!gridState(g,kind,i,s)===drag.insert)return
   if(kind==='synth'&&drag.insert&&g.notes[s].length>=8){notify('Each step can play eight synth notes.');return}
   pick(i)
   rackEdit(()=>gridMark(g,kind,i,s,drag.insert),false,drag.first)
   drag.first=false;updateSteps()
 }
 function begin(cell){
   drag={insert:cell.getAttribute('aria-pressed')!=='true',first:true,previous:cell}
   mark(cell)
 }
 const scroll=screen.querySelector('.matrixScroll')
 scroll.onpointerdown=e=>{
   const cell=e.target.closest('[data-column]')
   if(!cell||cell.disabled||e.button!==0||!e.isPrimary)return
   scroll.setPointerCapture(e.pointerId)
   begin(cell)
 }
 scroll.onpointermove=e=>{
   if(!drag||!scroll.hasPointerCapture(e.pointerId))return
   const cell=document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-column]')
   if(!cell||!scroll.contains(cell))return
   const last=drag.previous
   if(last===cell)return
   // On a fast sweep a browser can skip one or more buttons between events.
   if(cell.parentElement===last.parentElement){
     const a=+last.dataset.column,b=+cell.dataset.column,d=Math.sign(b-a)
     for(let i=a+d;d&&i!==b;i+=d)mark(cell.parentElement.querySelector('[data-column="'+i+'"]'))
   }
   drag.previous=cell
   mark(cell)
 }
 scroll.onlostpointercapture=()=>{drag=null}
 scroll.onclick=e=>{
   const cell=e.target.closest('[data-column]')
   if(cell&&!e.detail){begin(cell);drag=null}
 }
 scroll.onkeydown=e=>{
   const cell=e.target.closest('[data-column]')
   if(!cell||!e.key.startsWith('Arrow'))return
   e.preventDefault();e.stopPropagation()
   const lane=cell.parentElement
   const row=e.key==='ArrowUp'?lane.previousElementSibling:e.key==='ArrowDown'?lane.nextElementSibling:lane
   const s=+cell.dataset.column+(e.key==='ArrowRight'?1:e.key==='ArrowLeft'?-1:0)
   row?.querySelector('[data-column="'+s+'"]')?.focus()
 }
 lightPatternGrid(lastLit)
}
