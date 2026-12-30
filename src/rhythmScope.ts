// A playable line drawing. Each instrument has its own hit area, hinge and voice.
const rdColors=['#ffbe66','#ff546c','#80acff','#80acff','#ff546c','#48edb7','#f2f2e8','#48edb7']
function rhythmKit(selected:number){
 const part=(i:number,x:number,y:number,w:number,h:number,art:string)=>{
   const name=groove.voices[i]
   return `<g transform="translate(${x} ${y})" style="color:${rdColors[i]}" data-rd-voice="${i}" role="button" tabindex="0" aria-pressed="${i===selected}" aria-label="Play ${name.toLowerCase()} on kit"><title>${name}</title>
     <rect class="rdZone" x="${-w/2}" y="${-h/2}" width="${w}" height="${h}" rx="4"/>
     <g class="rdHit">${art}</g></g>`
 }
 const shell=(r,h)=>`
   <path class="rdShell" d="M${-r} 0a${r} 8 0 0 1 ${r*2} 0v${h}a${r} 8 0 0 1 ${-r*2} 0Z"/>
   <ellipse rx="${r}" ry="8" class="rdHead"/>
   <path d="M${-r} ${h-3}a${r} 8 0 0 0 ${r*2} 0" opacity=".7"/>
   ${[-.84,-.32,.32,.84].map(a=>`<path d="M${a*r} ${8*Math.sqrt(1-a*a)}v${h-3}"/>`).join('')}
   <ellipse rx="${r-4}" ry="5" stroke-width="1"/>`
 const hat=(i,x,y,tilt,gap)=>part(i,x,y,59,36,`
   <g transform="rotate(${tilt})">
    <path d="M-26 ${gap}Q0 ${gap+12} 26 ${gap}" class="rdShell"/>
    <ellipse cy="${gap}" rx="26" ry="3" class="rdShell"/>
    <path d="M-27 0Q-23 -2 -6 -4Q0 -11 6 -4Q24 -2 27 0Q0 8 -27 0Z" class="rdHead"/>
    <path d="M-20 0Q0 3 20 0M0 -7V-13M-3 -10H3"/>
   </g>`)
 const bolts=Array.from({length:8},(_,n)=>`<g transform="rotate(${45*n+22.5})"><path d="M0 -34v5" stroke-width="3"/></g>`).join('')
 return `<svg class="rdKit" viewBox="0 0 216 144" role="group" aria-label="Play the kit" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
   <g stroke="#a7bed8" opacity=".71" stroke-width="1.5">
    <path d="M3 138H213M32 27V133M19 132L32 110L45 132M29 105H35M183 22V131M168 133L183 107L199 133M180 101H186"/>
    <path d="M48 90V135M35 136L48 113L61 136M131 57V90M157 103L150 135M194 103L201 135M174 106V130"/>
    <path d="M72 115L58 137H65M136 110L146 137H138M124 48V62"/>
   </g>
   ${hat(2,32,25,10,3)}
   ${hat(3,183,20,-10,13)}
   ${part(4,86,26,43,46,`
    <path d="M-14 13L-18 2Q-19 -4 -14 -2L-11 1L-13 -8Q-13 -12 -9 -10L-6 -3L-6 -15Q-5 -18 -2 -15L1 -3L2 -12Q4 -16 6 -12L6 -2L9 -8Q12 -11 13 -7L10 5L4 14Z" opacity=".7"/>
    <path class="rdHead" d="M-3 20L-12 10L-16 0Q-15 -4 -11 -1L-6 4L-7 -6Q-5 -10 -3 -7L0 1L2 -10Q4 -13 6 -9L5 2L10 -7Q13 -10 14 -6L10 4L16 -1Q20 -2 19 2L13 13L7 19Z"/>
    <path d="M-17 -15l-3 -4M9 -17l2 -5M18 -11l4 -3M-9 11L-1 6" stroke-width="1.7"/>`)}
   ${part(7,131,36,40,46,`<g transform="rotate(24)">
     <path class="rdShell" d="M-15 10L-8 -12Q0 -16 8 -12L15 10Z"/>
     <ellipse cy="10" rx="15" ry="5" fill="#080b0d"/><path d="M-4 -14v-5h8v5M5 -8l4 11M0 7v5"/>
     <circle cy="12" r="2" fill="currentColor"/></g>`)}
   ${part(5,174,75,57,51,`<g transform="translate(0 -7)">${shell(25,30)}</g>`)}
   ${part(1,46,82,55,36,`<g transform="translate(0 -5) rotate(7)">${shell(24,15)}</g>`)}
   ${part(6,53,54,49,26,`<path d="M-19 -5L18 10M22 -8L-9 11" stroke-width="2.9"/>
     <circle cx="-10" cy="11" r="1.6"/><circle cx="19" cy="10" r="1.6"/>`)}
   ${part(0,103,98,79,81,`
     <path class="rdShell" d="M-16 -32L-6 -38A36 36 0 1 1 29 25L20 30"/>
     <path d="M18 -31L29 -36M31 -18L43 -24M34 5L47 0"/>
     <circle r="36" class="rdHead"/><circle r="29"/>${bolts}
     <path d="M-13 5l5 -12M-5 5l5 -12M3 5l5 -12" stroke-width="4.2" stroke-linecap="butt"/>
     <circle cx="15" cy="14" r="4" fill="#080b0d"/>`)}
 </svg>`
}

// Full-velocity dry one-shot, exactly as synthesized before routing. Using a dry
// project keeps the preview independent of mute, stereo pan and long FX tails.
function rhythmTrace(g,i){
 const {kit,tune,decay}=g
 const [signal]=groove.hit({bpm:120,groove:{kit,tune,decay}},'drum',i)
 const columns=150,dx=signal.length/columns
 let d=''
 for(let x=0;x<columns;x++){
   let hi=0,lo=0
   for(let j=Math.floor(x*dx);j<Math.floor((x+1)*dx);j++){
     hi=Math.max(hi,signal[j]);lo=Math.min(lo,signal[j])
   }
   d+='M'+x+' '+(32-31*hi).toFixed(1)+'V'+(32-31*lo).toFixed(1)
 }
 return {d,ms:Math.round(signal.length/44.1)}
}
function rhythmScope(){
 const name=groove.voices[drumIndex]
 return `<div id="rhythmScope" role="group" aria-label="Drum display" style="--rd-ink:${rdColors[drumIndex]}">
   <div class="rdPlay">${rhythmKit(drumIndex)}
    <div class="rdData"><strong>${name}</strong>
      <svg class="rdTrace" viewBox="0 0 150 64" preserveAspectRatio="none" aria-hidden="true">
       <path d="M0 32H150M37 0V64M75 0V64M112 0V64" stroke="#35414a" stroke-dasharray="2 3"/>
       <path id="rdWave" stroke="currentColor" stroke-width="1.15"/>
       <path id="rdCursor" d="M0 0V64" stroke="#fff" stroke-width="2"/>
      </svg>
      <div><span id="rdLength"></span> ms</div>
    </div>
    <button type="button" id="rdEdit" aria-label="Edit ${name.toLowerCase()} velocity" title="Edit velocity per step">
     Velocity<svg viewBox="0 0 320 26" preserveAspectRatio="none" aria-hidden="true">${Array.from({length:16},(_,i)=>`<g data-rd-index="${i}"><path d="M0 22V3" stroke="#30404a" stroke-dasharray="1 4"/><path class="rdStem"/><path class="rdMark" d="M-4 24H4"/></g>`).join('')}</svg>
    </button>
   </div>
   <div class="rdEditor" hidden>
    <div class="rdTop"><strong>${name}</strong><output id="rdValue">Velocity</output><button type="button" id="rdDone">Done</button></div>
    <div class="rdFaders">${Array.from({length:16},(_,i)=>`<label><input type="range" aria-label="${name} velocity step ${i+1}" min="0" max="100" step="1" data-rd-level="${i}"><span>${i+1}</span></label>`).join('')}</div>
   </div>
   <details><summary aria-label="Explain drum display">?</summary>
    <p>Tap an instrument to hear it. The trace shows a full hit before effects, in milliseconds.</p>
    <p>Each bar is a step. Swing delays even steps. Set hit strength in <b>Velocity</b>. Zero clears a hit.</p>
   </details>
 </div>`
}

function bindRhythm(screen){
 const main=screen.querySelector('.rdPlay'),editor=screen.querySelector('.rdEditor')
 function edit(show){
   main.hidden=show;editor.hidden=!show
   ;(show?editor.querySelector('input'):$('rdEdit')).focus({preventScroll:true})
 }
 $('rdEdit').onclick=()=>edit(true)
 $('rdDone').onclick=()=>edit(false)
 screen.onkeydown=e=>{
   if(e.key===' ')e.stopPropagation()
   if(e.key==='Escape'&&!editor.hidden)edit(false)
 }
 for(const v of screen.querySelectorAll('[data-rd-voice]')){
   const i=+v.dataset.rdVoice
   const play=keyboard=>{
     triggerGear('drum',i)
     // Choosing a different drum changes the rotary bindings and remounts this panel.
     if(keyboard)$('rhythmScope')?.querySelector('[data-rd-voice="'+i+'"]')?.focus({preventScroll:true})
   }
   v.onpointerdown=e=>{if(e.button===0){e.preventDefault();play(false)}}
   v.onclick=e=>{if(e.detail===0)play(true)}
   v.onkeydown=e=>{
     if(e.key!==' '&&e.key!=='Enter')return
     e.preventDefault();if(!e.repeat)play(true)
   }
 }
 for(const input of screen.querySelectorAll('[data-rd-level]')){
   const step=+input.dataset.rdLevel
   const read=()=>{$('rdValue').textContent='Step '+(step+1)+' · '+input.value+'%'}
   let remember=true
   input.onfocus=read
   input.onpointerdown=()=>{remember=true}
   input.oninput=()=>{
     rackEdit(()=>{p.groove.drums[drumIndex][step]=+input.value/100},false,remember)
     remember=false
     read();updateSteps()
   }
   input.onchange=()=>{remember=true}
 }
}

function refreshRhythmScope(){
 const screen=$('rhythmScope')
 if(!screen)return
 if(!screen.dataset.bound){bindRhythm(screen);screen.dataset.bound='1'}
 const g=p.groove,i=drumIndex,key=[g.kit,i,g.tune[i],g.decay[i]].join('/')
 if(screen.dataset.trace!==key){
   screen.dataset.trace=key
   const {d,ms}=rhythmTrace(g,i)
   $('rdWave').setAttribute('d',d)
   $('rdLength').textContent=ms
 }
 const tick=groove.stepTime(p,16)
 for(const group of screen.querySelectorAll('[data-rd-index]')){
   const step=+group.dataset.rdIndex,velocity=g.drums[i][step]
   const x=6+308*groove.stepTime(p,step)/tick
   group.setAttribute('transform','translate('+x+' 0)')
   group.querySelector('.rdStem').setAttribute('d',velocity?'M0 21V'+(21-velocity*19):'')
 }
 for(const input of screen.querySelectorAll('[data-rd-level]')){
   const v=Math.round(g.drums[i][+input.dataset.rdLevel]*100)
   input.value=v;input.style.setProperty('--rd-fill',v+'%')
   input.setAttribute('aria-valuetext',v?v+'%':'Off')
 }
 rhythmStep(lastLit)
}
function rhythmStep(step){
 const screen=$('rhythmScope')
 if(!screen)return
 for(const el of screen.querySelectorAll('[data-rd-index]'))el.classList.toggle('rdNow',+el.dataset.rdIndex===step)
 for(const el of screen.querySelectorAll('[data-rd-level]'))el.parentElement.classList.toggle('rdNow',+el.dataset.rdLevel===step)
}
function lightRhythm(i){
 const screen=$('rhythmScope')
 if(!screen)return
 const hit=screen.querySelector('[data-rd-voice="'+i+'"] .rdHit')
 if(!hit||reduced.matches)return
 hit.getAnimations().forEach(a=>a.cancel())
 const motion=i===2||i===3?'rotate(9deg)':i===6?'rotate(-18deg)':i===0?'scale(1.08)':'translateY(3px)'
 hit.animate([{transform:motion,filter:'brightness(2.2)'},{transform:'none',filter:'brightness(1)'}],{duration:190,easing:'ease-out'})
 if(i===drumIndex){
   const cursor=$('rdCursor')
   cursor.getAnimations().forEach(a=>a.cancel())
   cursor.animate([{transform:'translateX(0)',opacity:1},{transform:'translateX(150px)',opacity:.8}],{duration:+$('rdLength').textContent})
 }
}
