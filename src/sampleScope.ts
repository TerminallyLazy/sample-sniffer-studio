// SS–16 and SK–16 share a display mode, but a new recording always opens on Wave.
const sampleMapOpen = new WeakSet<AudioAsset>()
const sampleInks = ['#80acff','#48edb7','#ffbe66','#ff546c']

// Printed routing diagram shown only before loading a recording.
function samplerIntro(keys:boolean){
 const shell='<path d="M0 0H94V80H0Z" stroke="#f2f2e8" fill="#070b10"/>'
 const face=(x:number,parts:string)=>`
  <g transform="translate(${x} 4)">
   <path d="M-56 53.6 38 85.56 94 31.96v6L38 91.56l-94-31.96zM38 85.56v6" stroke="#80acff" fill="#192338"/>
   <g transform="matrix(1 .34 -.7 .67 0 0)" stroke-width="1.95">${shell}${parts}</g>
  </g>`
 const platter=face(58,`
  <circle cx="38" cy="39" r="33" stroke="#80acff" stroke-width="2.8"/>
  <circle cx="38" cy="39" r="30" stroke="#f2f2e8" stroke-dasharray=".8 3.2"/>
  ${seqArray(5,i=>`<circle cx="38" cy="39" r="${13+3.45*i}" stroke="#80acff" stroke-width="1" opacity=".74"/>`).join('')}
  <g class="ssGroove">
    <path d="M19 20A27 27 0 0 1 38 12M57 58A27 27 0 0 1 38 66" stroke="#f2f2e8"/>
    <circle cx="38" cy="39" r="9" stroke="#ffbe66" fill="#ffbe66"/>
    <circle cx="38" cy="39" r="1.45" fill="#070b10"/><path d="M34 34q4-3 8 0" stroke="#070b10" stroke-width="1.5"/>
  </g>
  <circle cx="76" cy="14" r="6" stroke="#f2f2e8"/><circle cx="76" cy="14" r="2" fill="#ff546c"/>
  <path d="M76 5V41L57 53" stroke="#070b10" stroke-width="6"/><path d="M76 5V41L57 53" stroke="#f2f2e8" stroke-width="2.6"/>
  <path d="M54 54 61 50" stroke="#ff546c" stroke-width="5"/>
  <path d="M86 32V70M79 49h11" stroke="#80acff"/><path d="M81 49h9" stroke="#48edb7" stroke-width="4"/>
  <circle cx="8" cy="71" r="3.6" fill="#48edb7"/><path d="M68 71h7" stroke="#ff546c" stroke-width="4"/>`)
 const padFace=seqArray(16,i=>{
   const x=i%4*13.6+35,y=54-16.1*Math.floor(i/4),color=sampleInks[Math.floor(i/4)]
   return `<rect x="${x}" y="${y}" width="10.5" height="12" rx="1.35" stroke="${color}" fill="${i%5===0?color:'#070b10'}" stroke-width="1.5"/>`
 }).join('')
 const keyFace=`<g transform="translate(6 37)" stroke="#f2f2e8" stroke-width="1.6">
  <rect width="82" height="36"/>${seqArray(9,i=>`<path d="M${8.2*(i+1)} 0v36"/>`).join('')}
  ${[2,3,5,6,7,9].map(n=>`<rect x="${n*8.2-2.6}" width="5.2" height="20" fill="#80acff" stroke="#080c10"/>`).join('')}
  </g>${sampleInks.map((c,i)=>`<circle cx="${40+i*14}" cy="19" r="4.4" stroke="${c}"/>`).join('')}`
 const surface=face(283,`
  <rect x="6" y="6" width="22" height="22" rx="1.1" stroke="#80acff"/>
  <path d="M9 18h3l2-6 2 10 3-8 2 4h4" stroke="#48edb7"/>
  ${keys?keyFace:`${padFace}<circle cx="12" cy="38" r="4" stroke="#ff546c"/><circle cx="24" cy="38" r="4" stroke="#f2f2e8"/>
  <path d="M9 50h17M9 57h17M9 64h17" stroke="#80acff"/><path d="M35 73h53" stroke="#f2f2e8" stroke-dasharray="2 6"/>`}`)
 return `<svg class="ssIntro" viewBox="0 0 381 100" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round" fill="none" aria-hidden="true">
  ${platter}${surface}
  <path stroke="#f2f2e8" d="M139 50H156M235 50H258"/>
  <circle cx="139" cy="50" r="2.5" fill="#f2f2e8"/><circle cx="258" cy="50" r="2.5" fill="#f2f2e8"/>
  ${sampleInks.map((c,i)=>`<g stroke="${c}" transform="translate(${156+i*20} 50)">
  <path d="M0-28v56" stroke-dasharray="1 4" opacity=".7"/>
  <path d="M-3-30H3L0-26Z" fill="${c}"/>
  <path d="M0 0H2L4 ${-10-i*3} 7 ${11+i*2} 10 -7 13 6 16 0H20"/></g>`).join('')}
 </svg>`
}

// Every lane uses the same clockwise time axis. A pad's bar is relative to
// its own recording. Only cuts from the named recording appear on the vinyl.
function sampleSlot(i:number){
 const key=pitched?padIndex:i,z=padZone(key),a=z&&getAsset(z.asset)
 if(!a?.pcm.length)return null
 const [first,last]=zoneRange(z,key)
 return {a,first,last,start:first/a.pcm.length,end:last/a.pcm.length}
}
function sampleBankMap(asset:AudioAsset){
 const buttons=[],arcs=[]
 const active=pitched?7:padIndex
 for(const i of orderPads){
   const row=Math.floor(i/4),color=sampleInks[row],slot=sampleSlot(i)
   const label=pitched?(i>7?'+':'')+String(i-7):device==='keys'?pitchName(47+i):padNo(i)
   const id=pitched?`${padTag(padIndex)} at ${i-7} semitones`:
     device==='keys'?`${label} · ${padTag(i)}`:padTag(i)
   const hint=slot?`Play ${id} · ${slot.a.name} · ${timecode(slot.first/44100,3)} – ${timecode(slot.last/44100,3)}`:
     'Assign '+padTag(pitched?padIndex:i)
   const bar=slot?`<span class="ssTrack"><i style="left:${pct(slot.start)};width:${pct(slot.end-slot.start)}"></i></span>`:''
   buttons.push(`<button type="button" data-sample-key="${i}" style="--row:${color}" ${i===active?'aria-current="true"':''}
     title="${esc(hint)}" aria-label="${esc(hint)}" class="${slot?'':'ssVacant'}"><span>${slot?label:'+'}</span>${bar}</button>`)
   if(!slot||slot.a!==asset||(pitched&&i!==active))continue
   const radius=27+row*8,span=slot.end-slot.start
   // A hairline gap between adjacent zones preserves visible cut boundaries.
   const arc=`<circle cx="56" cy="56" r="${radius}" transform="rotate(${360*slot.start-90} 56 56)" pathLength="1"
     stroke="${i===active?'#f2f2e8':color}" stroke-width="${i===active?6:4}" stroke-dasharray="${span-Math.min(.004,span*.05)} 1" />`
   if(i===active)arcs.push(arc+`<circle transform="rotate(${360*slot.start} 56 56)" cx="56" cy="${56-radius}" r="3.5" fill="#f2f2e8"/>`)
   else arcs.unshift(arc)
 }
 const tracks=sampleInks.map((color,j)=>{
   const y=98-j*28,r=27+j*8
   const x=56+Math.sqrt(r*r-Math.min(18,Math.abs(y-56))**2)
   const lead=56+clamp(y-56,-18,18)
   return `<g stroke="${color}">
     <circle cx="56" cy="56" r="${r}" opacity=".52" stroke-width="1.25"/>
     <path opacity=".65" d="M${x} ${lead}H${x+10}L131 ${y}H146" stroke-width="1.35"/>
     <circle cx="146" cy="${y}" r="2.6" fill="${color}"/>
   </g>`
 }).join('')
 return `<section id="sampleMap" aria-label="${pitched?'16 levels':device==='keys'?'Key map':'Pad map'}">
  <svg viewBox="0 0 150 112" fill="none" aria-hidden="true">
    ${tracks}${arcs.join('')}
    <path d="M56 0V13" stroke="#f2f2e8" stroke-width="1.5"/>
    <circle cx="56" cy="56" r="20" stroke="#8292a4" stroke-width="1" stroke-dasharray="2 3"/>
    <text x="56" y="61.5" fill="#f2f2e8" text-anchor="middle" font-size="16">${padTag(padIndex)}</text>
    <path id="ssNeedle" visibility="hidden" d="M56 1V35" stroke="#f2f2e8" stroke-width="2.6" stroke-linecap="round"/>
  </svg>
  <div class="ssKeys">${buttons.join('')}</div>
 </section>`
}

function sampleScope(){
 const loaded=!!p.target.pcm.length
 if(!loaded)return `<div id="sampleScope" class="vfd ssEmpty" data-drop-role="song">
   ${samplerIntro(device==='keys')}
   <div class="ssLoad"><span>Drop a song</span><button type="button" data-gear="loadSong">Load song</button></div>
 </div>`
 const map=sampleMapOpen.has(p.target),slot=sampleSlot(padIndex),a=slot?.a||p.target
 const hasWave=!!slot&&!map,name=slot||map?a.name:'Unassigned'
 const help=map?(pitched?
   '16 Levels plays one cut at different pitches. Numbers shift the pad in semitones. Tap 0 for its current pitch.':
   'Tap to play or + to assign. Each ring maps one row, clockwise from the top. White marks the selected cut. Bars locate cuts in their own recordings.'):
   'Drag across the wave to crop this pad. Move IN and OUT to fine-tune. Tap the wave to play. Map shows every slot.'
 const view=map?sampleBankMap(a):hasWave?
   `<div class="waveSlot cutView">${trimSurface('signalLCD')}<div id="cursorBound"><i id="gearHead" hidden></i></div></div>`:
   '<div class="ssLoad"><button type="button" data-gear="assign">Assign sample</button></div>'
 const bounds=slot?`<div class="ssTimes">
  <button id="padIn" data-gear="trim-in" title="Edit start">IN ${timecode(slot.first/44100,3)}</button>
  <button id="padOut" data-gear="trim-out" title="Edit end">OUT ${timecode(slot.last/44100,3)}</button>
  <b id="padLength">${Math.round((slot.last-slot.first)/44.1)} ms</b></div>`:''
 return `<div id="sampleScope" class="vfd padScope" data-drop-role="song">
   <div class="ssHead">
     <b>${padTag(padIndex)}</b><strong title="${esc(name)}">${esc(name)}</strong>
     <span>${timecode(secs(a))}</span>${hasWave?'<button id="padZoom"></button>':''}
     <button type="button" id="ssPage" title="${map?'Show waveform':'Show playable map'}">${map?'Wave':'Map'}</button>
     ${map||hasWave?`<button type="button" id="ssHelp" aria-label="Explain ${map?'map':'waveform'}" aria-expanded="false" aria-controls="ssGuide">?</button>`:''}
   </div>
   ${view}${bounds}
   <p id="ssGuide" hidden>${help}</p>
 </div>`
}

// Match the physical grid, whose lowest row begins at pad 01.
$('unit').addEventListener('keydown',e=>{
 const b=e.target.closest('[data-sample-key]')
 if(!b||e.altKey||e.ctrlKey||e.metaKey)return
 const offset={ArrowUp:4,ArrowDown:-4,ArrowLeft:-1,ArrowRight:1}[e.key]
 if(!offset)return
 e.preventDefault();e.stopPropagation()
 const i=Number(b.dataset.sampleKey),next=i+offset
 if(Math.abs(offset)===1&&Math.floor(i/4)!==Math.floor(next/4))return
 document.querySelector<HTMLElement>(`#sampleMap [data-sample-key="${next}"]`)?.focus({preventScroll:true})
})

// Strike on contact like the rubber pads. Native keyboard/AT activation
// emits a click with detail 0 and must play exactly once.
$('unit').addEventListener('pointerdown',e=>{
 const b=e.target.closest('[data-sample-key]')
 if(!b||e.button!==0||story||busy)return
 const n=Number(b.dataset.sampleKey)
 if(padZone(pitched?padIndex:n)){
   e.preventDefault()
   triggerGear('pad',n,e.pointerType==='pen'?e.pressure||1:1)
 }
})
$('unit').addEventListener('click',e=>{
 const b=e.target.closest('#sampleScope button')
 if(!b||story||busy)return
 if(b.id==='ssPage'){
   if(sampleMapOpen.has(p.target))sampleMapOpen.delete(p.target)
   else sampleMapOpen.add(p.target)
   refreshVoice()
   if(e.detail===0)$('ssPage').focus({preventScroll:true})
 }else if(b.id==='ssHelp'){
   const guide=$('ssGuide')
   guide.hidden=!guide.hidden
   b.setAttribute('aria-expanded',String(!guide.hidden))
 }else if(b.dataset.sampleKey!==undefined){
   const n=Number(b.dataset.sampleKey)
   if(!padZone(pitched?padIndex:n)){
     if(!pitched)padIndex=n
     refreshVoice();updateSteps();programDialog('assign')
     return
   }
   if(e.detail!==0)return
   triggerGear('pad',n)
   document.querySelector<HTMLElement>(`#sampleMap [data-sample-key="${n}"]`)?.focus({preventScroll:true})
 }
})

// The pattern is pre-rendered, so a step can only report a trigger. Continuous
// playheads come from live voice times, including reverse and repeated notes.
function sampleProgress(v:PadVoice,now:number){
 const elapsed=Math.max(0,now-v.start)/v.span
 if(!v.loop&&elapsed>=1)return null
 const phase=elapsed%1
 return {progress:v.from>v.to?1-phase:phase,position:v.from+(v.to-v.from)*phase}
}
function tickSampleScope(step:number){
 const map=$('sampleMap')
 if(!map)return
 if(!map.keys)map.keys=Array.from(map.querySelectorAll('[data-sample-key]'))
 if(map.step!==step){
   map.step=step
   for(const b of map.keys){
     const i=+b.dataset.sampleKey
     b.classList.toggle('ssStep',!pitched&&step>=0&&!!p.groove.pads[i][step])
   }
 }
 if(!map.running&&!livePads.size)return
 const head=$('ssNeedle')
 let pos=null
 for(const b of map.keys){
   const i=+b.dataset.sampleKey
   let hit=null
   for(const v of livePads.values())if(v.key===i){
     hit=sampleProgress(v,context.currentTime)
     if(hit&&v.pad===padIndex){
       const z=padZone(v.pad)
       const start=frame(z.start),length=frame(z.end)-start
       pos=(start+length*hit.position)/getAsset(z.asset).pcm.length
     }
   }
   if(!!hit!==!!b.live){
     b.live=!!hit;b.classList.toggle('ssLive',!!hit)
   }
   if(hit)b.style.setProperty('--progress',pct(hit.progress))
 }
 map.running=!!livePads.size
 const hidden=pos===null
 if(map.hiddenHead!==hidden){
   map.hiddenHead=hidden;head.setAttribute('visibility',hidden?'hidden':'visible')
 }
 if(!hidden)head.setAttribute('transform',`rotate(${360*pos} 56 56)`)
}
