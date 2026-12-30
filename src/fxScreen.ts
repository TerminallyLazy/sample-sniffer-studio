// FX–05. The screen follows mixChannel's signal order, including the two
// *parallel* returns. Only the L/R bars are measurements of the output.
const fxStages={
 drive:{name:'Drive',ink:'#ffbe66',hint:'Rounds off wave peaks. More drive adds grit.'},
 filter:{name:'Filter',ink:'#80acff',hint:'Cuts highs above the dot. At 20 kHz the filter is off.'},
 compression:{name:'Compression',ink:'#ff6379',hint:'Tames peaks above the dot. More lowers the threshold.'},
 delay:{name:'Delay',ink:'#ffbe66',hint:''},
 reverb:{name:'Reverb',ink:'#48edb7',hint:'Blends room reflections with the dry sound.'},
 pan:{name:'Pan',ink:'#80acff',hint:'Moves the sound left or right. C keeps both sides equal.'},
 level:{name:'Level',ink:'#f2f2e8',hint:'Sets the output gain. L and R show peaks after the fader.'}
}
let fxEditing=false
function fxValue(key,value){
 if(key==='pan')return Math.abs(value)<.005?'C':(value<0?'L ':'R ')+Math.round(Math.abs(value)*100)
 if(key==='filter')return value<1000?Math.round(value)+' Hz':+(value/1000).toFixed(2)+' kHz'
 return Math.round(value*100)+'%'
}
function fxPosition(key,value){
 const [lo,hi]=fxRange[key]
 return key==='filter'?Math.log(value/lo)/Math.log(hi/lo):(value-lo)/(hi-lo)
}
function fxStepValue(c,key,s){return c.auto[key][s]??c[key]}

// These are parameter diagrams. Drive applies the actual shaper to a sine.
function fxGraph(key,v){
 const f=(n:number)=>+n.toFixed(2)
 const point=(x,y)=>'<circle cx="'+f(x)+'" cy="'+f(y)+'" r="3" fill="#070b10" stroke-width="2.1"/>'
 const curve=(fn,n=56)=>Array.from({length:n+1},(_,i)=>
   (i?'L':'M')+fn(i/n).map(f).join(' ')).join('')
 const axes='<path class="fxGhost" d="M14 69H80M14 30V69M47 31V67M14 50H80M14 31H80M80 31V69"/>'
 if(key==='drive'){
   const shape=x=>x*(1-v)+v*Math.tanh((1+6*v)*x)/Math.tanh(1+6*v)
   const coords=t=>[37+46*t,50-17*shape(Math.sin(2*Math.PI*t))]
   return '<path opacity=".6" d="M14 63V38Q14 33 20 32L22 29 24 32Q30 33 30 38V63ZM17 68H27M19 68v4m6-4v4"/>'+
     '<path d="M17 57h10m-9-4v-9h8v9m-8-13h8M22 40v-5"/>'+
     '<path stroke-width="3" stroke="#ff546c" stroke-opacity="'+f(.18+.82*v)+'" d="M21 47v6M24 47v6"/>'+
     '<path class="fxGhost" d="M37 50h46M60 30v40"/><path d="'+curve(coords)+'"/>'
 }
 if(key==='filter'){
   const warp=x=>Math.tan(Math.PI*x/44100)
   const knee=Math.log(v/20)/Math.log(1000)
   const response=t=>{
     const r=warp(20*1000**t)/warp(v)
     const db=v>=20000?0:20*Math.log10(Math.hypot(1-r*r,1.414*r))
     return [14+66*t,Math.min(69,33+db)]
   }
   const d=curve(response,80)
   let stripes=''
   for(let i=0;i<=12;i++){
     const [x,y]=response(i/12)
     if(y<66)stripes+='M'+f(x)+' 69V'+f(y+3)
   }
   return axes+'<path opacity=".38" d="'+stripes+'"/>'+
     '<path d="'+d+'"/><path opacity=".65" stroke-dasharray="1 4" d="M'+f(14+66*knee)+' 69V30"/>'+point(...response(knee))
 }
 if(key==='compression'){
   const knee=.62-.5*v,top=v?1-(1-knee)*(.5+.44*v):1
   const x=f(14+66*knee),y=f(69-38*knee),out=f(69-38*top)
   return axes+'<path opacity=".43" stroke-dasharray="3 4" d="M14 69L80 31"/>'+
     '<path d="M14 69L'+x+' '+y+'L80 '+out+'"/>'+point(x,y)+
     (out>39?'<path d="M76 29v'+(out-35)+'m-3-3l3 3 3-3"/>':'')
 }
 if(key==='delay'){
   let bars='<path d="M84 35V11" stroke="#f2f2e8"/><path opacity=".4" d="M79 35H139"/>'
   for(let i=0;i<4;i++){
     const x=96+i*12,h=24*.69*.34**i
     bars+='<path opacity=".42" stroke-dasharray="1 3" d="M'+x+' 35v-24"/>'+
       '<path stroke-width="3" d="M'+x+' 35v-'+f(h*v)+'"/>'
   }
   return bars
 }
 if(key==='reverb'){
   // Stereo room icon. The expanding inner mesh encodes the return amount.
   let room='<path stroke-opacity=".52" d="M85 20l24-10 24 10v11l-24 10-24-10ZM85 20l24 10 24-10m-24 10v11"/>'
   for(let i=0;i<4;i++)room+='<path opacity="'+f(1-.18*i)+'" transform="translate(109 '+f(27-i*(1+v*3.3))+') scale('+f(.24+v*(.76-i*.08))+')" d="M-24 0L0-10 24 0 0 10Z" vector-effect="non-scaling-stroke"/>'
   return room
 }
 if(key==='pan'){
   const angle=v*1.28,x=f(47+29*Math.sin(angle)),y=f(61-29*Math.cos(angle))
   const ticks=Array.from({length:13},(_,i)=>'<path transform="rotate('+((i-6)*12.2)+' 47 61)" d="M47 27v'+(i%3?2:5)+'"/>').join('')
   return '<path opacity=".52" d="M19 53A29 29 0 0 1 75 53"/>'+ticks+
     '<path d="M47 61L'+x+' '+y+'"/>'+point(x,y)+'<circle cx="47" cy="61" r="3" fill="currentColor"/>'+
     '<text class="fxPole" x="19" y="68">L</text><text class="fxPole" x="75" y="68">R</text>'
 }
 return ['L','R'].map((side,i)=>{
   const y=40+20*i
   return '<text class="fxPole" x="16" y="'+(y+4)+'">'+side+'</text>'+
     '<path opacity=".28" stroke-width="8" stroke-dasharray="2.6 1.4" stroke-linecap="butt" d="M24 '+y+'h64"/>'+
     '<path id="fxPeak'+i+'" stroke="#48edb7" stroke-width="8" stroke-dasharray="2.6 1.4" stroke-linecap="butt" d="M24 '+y+'h0"/>'
 }).join('')
}

function fxStage(key,channel){
 const {name,ink}=fxStages[key],v=channel[key],[lo,hi]=fxRange[key]
 const label=key==='compression'?'Comp':name
 const split=key==='delay'||key==='reverb'
 const wire=split?
   '<g transform="'+(key==='delay'?'':'translate(0 50) scale(1 -1)')+'"><path d="M0 50H145M10 50V25H21M143 25H154V41M163 50H168"/><circle cx="10" cy="50" r="2.5" fill="currentColor"/><path d="M145 50a9 9 0 0 1 18 0M150 50h8M154 50v-4"/></g>':
   '<path d="'+(key==='drive'?'M2 50H10':'M0 50H10')+(key==='level'?'':'M84 50H94')+'"/>'
 const x=split?48:47,top=split?20:14,w=label.length*8+10
 return `<button type="button" role="slider" aria-label="${name} on signal path" aria-valuemin="${lo}" aria-valuemax="${hi}" aria-valuenow="${v}" aria-valuetext="${fxValue(key,v)}" aria-orientation="vertical" aria-describedby="fxHint" data-fx-stage="${key}" style="--phosphor:${ink}" title="${name} · Drag up or down · Double-click to reset" class="${key===fxParam?'selected':''}">
   <svg aria-hidden="true" viewBox="0 0 ${split?'168 50':'94 100'}"><g class="fxWires">${wire}</g>
   <rect class="fxCaption" x="${x-w/2}" y="${top-12}" width="${w}" height="16" rx="2"/>
   <text class="fxName" x="${x}" y="${top}">${label.toUpperCase()}</text>
   <text class="fxAmount" x="${x}" y="${split?39:94}">${fxValue(key,v)}</text>
   <g class="fxPlot">${fxGraph(key,v)}</g></svg></button>`
}

function fxScreen(){
 const c=p.groove.channels[mixerBus]
 if(fxEditing){
   const [lo,hi]=fxRange[fxParam],freq=fxParam==='filter'
   return `<div class="autoStrip" id="fxSteps"><div>
     <button type="button" id="fxReturn" class="cap coal">Signal path</button>
     <select id="autoParam" aria-label="Automation parameter">${Object.keys(fxStages).map(key=>`<option value="${key}" ${key===fxParam?'selected':''}>${fxStages[key].name}</option>`).join('')}</select>
     ${ink('clearAuto','Reset','',false,'Reset '+fxStages[fxParam].name.toLowerCase()+' automation')}</div>`+
   c.auto[fxParam].map((v,i)=>{
     const held=v??c[fxParam]
     return `<label><output>${held.toFixed(freq?0:2)}</output><input type="range" title="Double-click to release step" aria-label="${fxParam} step ${i+1}" class="lever ${v!==null?'written':''}" data-level="${mixerBus}" data-point="${i}" min="${lo}" max="${hi}" step="${freq?10:.01}" value="${held}"><b>${padNo(i)}</b></label>`
   }).join('')+'</div>'
 }
 return `<div id="fxScreen" role="group" aria-label="${busTitle[mixerBus]} signal path">
   <div class="fxPath">${Object.keys(fxStages).map(k=>fxStage(k,c)).join('')}</div>
   <div class="fxGuide"><div><strong></strong><span></span><button id="fxHelp" type="button" aria-label="Explain effects and automation" title="Explain effects and automation">?</button></div><p id="fxHint"></p>
   <button id="fxWrite" type="button" title="Edit 16 steps · Colored bars override the knob">Automation<svg aria-hidden="true" viewBox="0 0 98 20"></svg></button></div>
 </div>`
}

function fxStepMap(c,key){
 return c.auto[key].map((v,i)=>{
   const y=17-14*fxPosition(key,v??c[key])
   const x=2+6*i
   return '<path stroke-width="4" stroke="'+(v==null?'#839198':'currentColor')+'" d="M'+x+' 19V'+y.toFixed(1)+'"/>'
 }).join('')+'<rect id="fxTick" x="-6" width="5" height="20" fill="white" opacity=".9"/>'
}

function fxReadSettings(screen,s){
 const c=p.groove.channels[mixerBus]
 for(const b of screen.querySelectorAll('[data-fx-stage]')){
   const key=b.dataset.fxStage,v=fxStepValue(c,key,s)
   b.classList.toggle('written',c.auto[key][s]!=null)
   if(b.getAttribute('aria-valuenow')===String(v))continue
   b.setAttribute('aria-valuenow',v)
   b.setAttribute('aria-valuetext',fxValue(key,v))
   b.querySelector('.fxAmount').textContent=fxValue(key,v)
   if(key!=='level')b.querySelector('.fxPlot').innerHTML=fxGraph(key,v)
 }
 const muted=c.mute||!c.solo&&groove.channels.some(k=>p.groove.channels[k].solo)
 const active=screen.querySelector('.fxGuide span')
 active.textContent=muted?'Muted':s>=0?'Step '+padNo(s):busTitle[mixerBus]
 const tick=$('fxTick')
 if(tick)tick.setAttribute('x',6*s)
 screen.dataset.step=s
}
function refreshFxScreen(){
 const c=p.groove.channels[mixerBus]
 const screen=$('fxScreen')
 if(!screen){
   // Moving a dial changes every unwritten step in the corresponding lane.
   for(const range of $$('[data-point]') as HTMLInputElement[]){
     const i=+range.dataset.point
     if(c.auto[fxParam][i]!=null)continue
     range.value=c[fxParam]
     range.previousElementSibling.textContent=c[fxParam].toFixed(fxParam==='filter'?0:2)
   }
   return
 }
 for(const b of screen.querySelectorAll('[data-fx-stage]'))b.classList.toggle('selected',b.dataset.fxStage===fxParam)
 const {name,ink,hint}=fxStages[fxParam]
 screen.style.setProperty('--focusInk',ink)
 screen.querySelector('.fxGuide strong').textContent=name
 $('fxHint').textContent=fxParam==='delay'?'Adds echoes every '+Math.round(45000/p.bpm)+' ms, a dotted eighth note.':hint
 $('fxWrite').setAttribute('aria-label','Edit '+name.toLowerCase()+' automation')
 $('fxWrite').querySelector('svg').innerHTML=fxStepMap(c,fxParam)
 fxReadSettings(screen,+(screen.dataset.step??-1))
}

function fxPlaybackStep(t,cycle,project,bus){
 if(cycle)return bus==='samples'?-1:groove.step(project,t)
 if(t<(project.beatOffset||0)||bus!=='samples'&&!project.groove.enabled)return -1
 return groove.songStep(project,t)
}
function tickFxScreen(peaks,bin,t){
 const screen=$('fxScreen'),steps=screen||$('fxSteps')
 if(!steps)return
 const s=peaks?fxPlaybackStep(t,patternPlaying(),p,mixerBus):-1
 if(!screen){
   if(steps.dataset.step!==String(s)){
     steps.dataset.step=s
     steps.querySelectorAll('label').forEach((label,i)=>label.classList.toggle('onStep',s===i))
   }
   return
 }
 if(screen.dataset.step!==String(s))fxReadSettings(screen,s)
 for(let i=0;i<2;i++){
   const peak=peaks?.[i]?.[bin]||0
   const width=4*Math.ceil(16*clamp(1+Math.log10(Math.max(1e-8,peak))/2.4,0,1))
   const bar=$('fxPeak'+i)
   if(bar.dataset.w!==String(width)){
     bar.setAttribute('d','M24 '+(40+20*i)+'h'+width)
     bar.dataset.w=width
   }
   bar.classList.toggle('over',peak>1)
 }
}

function fxHelpDialog(){
 openDialog('Effects & automation',`<div class="teGuide">
 <p>Select a channel. Tap an effect for details, drag up or down to adjust, or double-click to reset.</p>
 <p>Drive feeds the filter, then the compressor. Delay and reverb return to the dry signal at +.</p>
 <p>L and R show peaks. Red marks a level over full scale. The needle shows the average.</p>
 <p>In <b>Automation</b>, set a value per step. Color marks overrides, gray follows the knob and an underline marks the active override.</p>
 <p>Double-click a fader to release it. <b>Reset</b> clears the lane. Choose <b>Signal path</b> to return.</p></div>`)
}

function bindFxScreen(){
 const flip=()=>{
   fxEditing=!fxEditing
   paintRack()
   $(fxEditing?'autoParam':'fxWrite')?.focus({preventScroll:true})
 }
 if($('fxReturn')){
   $('fxReturn').onclick=flip
   return
 }
 const screen=$('fxScreen')
 if(!screen)return
 $('fxWrite').onclick=flip
 $('fxHelp').onclick=fxHelpDialog
 const select=key=>{
   if(fxParam!==key){fxParam=key;refreshFxScreen()}
 }
 // The hardware knobs and their software controls edit the same base value.
 const c=p.groove.channels[mixerBus]
 for(const [id,{k}] of gearBindings){
   const knob=$(id)
   knob.onfocus=()=>select(k)
   if(!knob.dataset.fxBound){
     knob.dataset.fxBound='1'
     knob.addEventListener('pointerdown',()=>select(k))
   }
 }
 for(const button of screen.querySelectorAll('[data-fx-stage]') as NodeListOf<HTMLButtonElement>){
   const key=button.dataset.fxStage,[lo,hi,reset]=fxRange[key],inc=key==='filter'?10:.01
   const set=(raw,remember=true,dragging=false)=>{
     const value=clamp(+(Math.round(raw/inc)*inc).toFixed(3),lo,hi)
     if(value===c[key])return false
     rackEdit(()=>c[key]=value,false,remember)
     if(key!=='pan'&&key!=='level')bindGear()
     if(!dragging&&mixerBus==='pads')refreshPadLoops()
     return true
   }
   button.onfocus=button.onclick=()=>select(key)
   button.ondblclick=()=>set(reset)
   button.onkeydown=e=>{
     if(!['ArrowLeft','ArrowDown','ArrowRight','ArrowUp','Home','End'].includes(e.key))return
     e.preventDefault();e.stopPropagation()
     const dir=e.key==='ArrowRight'||e.key==='ArrowUp'?1:-1
     set(e.key==='Home'?lo:e.key==='End'?hi:c[key]+dir*inc)
   }
   button.onpointerdown=e=>{
     if(e.button!==0||!e.isPrimary)return
     select(key)
     const pos=fxPosition(key,c[key])
     let remember=true
     button.setPointerCapture(e.pointerId)
     button.onpointermove=m=>{
       const dist=e.clientY-m.clientY+m.clientX-e.clientX
       if(remember&&Math.abs(dist)<3)return
       const x=clamp(pos+dist/(m.shiftKey?800:165),0,1)
       if(set(key==='filter'?lo*(hi/lo)**x:lo+x*(hi-lo),remember,true))remember=false
     }
     button.onlostpointercapture=()=>{
       button.onpointermove=null
       if(!remember&&mixerBus==='pads')refreshPadLoops()
     }
   }
 }
 refreshFxScreen()
}
