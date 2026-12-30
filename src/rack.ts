// One instrument at a time, one shared pad program and sequencer.
const ink=(act,label,cls='',on=false,title='')=>`<button type="button" data-gear="${act}" class="cap ${cls}${on?' down':''}" ${title?'title="'+esc(title)+'" aria-label="'+esc(title)+'"':''}>${label}</button>`
const busTitle={samples:'Chops',pads:'Sampler',synth:'Synth',kick:'Kick',snare:'Snare',hats:'Hats',perc:'Perc'}
const fxRange={level:[0,2,1],pan:[-1,1,0],filter:[60,20000,20000],drive:[0,1,0],compression:[0,1,0],delay:[0,1,0],reverb:[0,1,0]}
const pitchName=n=>['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'][n%12]+(Math.floor(n/12)-1)
function syncTab(){
 if(typeof syncWorkspaceControls==='function')syncWorkspaceControls()
 if(page==='rack'){
   $('labPage').setAttribute('aria-pressed',String(device==='sniff'))
   document.querySelector('[data-page="rack"]').setAttribute('aria-pressed',String(device!=='sniff'))
 }
}
function selectDevice(next){
 if(!Object.hasOwn(rackNames,next))return
 if(device==='sniff'&&next!=='sniff'){
  if(typeof returnRecordDock==='function')returnRecordDock()
  stopSniff('navigate')
 }
 if(['pads','keys'].includes(device)&&!['pads','keys'].includes(next))stopPadVoices()
 device=next
 if(['pads','keys','drums','synth'].includes(next)){
   stepVoice=next==='synth'?'synth':next==='drums'?'drum':'pad'
   mixerBus=stepVoice==='pad'?'pads':stepVoice==='synth'?'synth':['kick','snare','hats','hats','perc','perc','perc','perc'][drumIndex]
 }
 if(device==='grid')prepareGrid()
 if(page!=='rack')switchPage('rack');else {paintRack();syncTab()}
 if(!reduced.matches)$('unit').animate([{opacity:.55,transform:'translateY(3px)'},{opacity:1,transform:'none'}],{duration:140})
}
function leaveRack(){
 if(typeof returnRecordDock==='function')returnRecordDock()
 if(device==='sniff')stopSniff('navigate')
 stopPadVoices();captureHits=false
}
$('labPage').onclick=()=>selectDevice('sniff')
;(document.querySelector('[data-page="rack"]') as HTMLElement).onclick=()=>selectDevice(device==='sniff'?'pads':device)
$('devices').innerHTML=Object.entries(rackNames).slice(0,-1).map(([k,v])=>`<button data-device="${k}">${deviceIcon(k)}${v}</button>`).join('')
$('devices').onclick=e=>{const tab=e.target.closest('[data-device]');if(tab)selectDevice(tab.dataset.device)}
function plate(model,sub){
 return `<div class="plate"><div><strong>${model}</strong><i class="slashMark"></i></div><span>${sub}</span><div class="spacer"></div><i class="perfs" aria-hidden="true"></i></div>`
}
const bankStrip=()=>`<div class="bankStrip"><label>Bank</label>${Array.from('ABCD',(k,i)=>ink('bank-'+i,k,'',i===p.program.bank,'Bank '+k)).join('')}<div class="spacer"></div>${ink('levels','16 levels','',pitched,'Play the selected pad at 16 pitches')}${ink('full','Full level','',fullLevel,'Ignore velocity') }</div>`
const orderPads=[12,13,14,15,8,9,10,11,4,5,6,7,0,1,2,3]
function buildPads(drums=false){
 return `<div class="mpGrid ${drums?'beatGrid':''}">${(drums?[4,5,6,7,0,1,2,3]:orderPads).map(i=>{
 const set=drums||padZone(i)||pitched,hit=(drums?'drum':'pad')+'-'+i
 return `<button class="rubber ${set?'':'vacant'}" data-voice="${hit}" aria-label="${drums?groove.voices[i]:'Pad '+padTag(i)} · ${keyLabels[i].toUpperCase()}"><b>${drums?groove.voices[i]:pitched?(i>7?'+':'')+(i-7):padNo(i)}</b><kbd>${keyLabels[i]}</kbd><i></i></button>`
 }).join('')}</div>`
}
function keyboard(synth=false){
 let white=0
 const keys=seqArray(synth?25:16,i=>{
   const n=(synth?octaveBase:47)+i,black=[1,3,6,8,10].includes(n%12),hit=synth?'synth-'+n:'pad-'+i
   const pos=white-(black?.31:0)
   if(!black)white++
   return `<button class="ivory ${black?'ebony':''}" style="left:calc(100% * ${pos} / var(--whites))" aria-label="${pitchName(n)}${synth?'':' · '+padTag(i)}" data-voice="${hit}"><b>${synth?(n%12===0?pitchName(n):''):padNo(i)}</b><kbd>${esc(pianoLabels[i]||'')}</kbd></button>`
 }).join('')
 return `<div class="piano" style="--whites:${white}">${keys}</div>`
}
function gearDisplay(){return sampleScope()}
function displayWave(c,pcm,start=0,end=1,marks=[],hue='#ff6328'){
 if(!c||!c.clientWidth)return
 if(c.id==='signalLCD')hue='#48edb7'
 const dpr=Math.min(2,devicePixelRatio||1),w=c.width=Math.round(c.clientWidth*dpr),h=c.height=Math.round(c.clientHeight*dpr)
 const ctx=c.getContext('2d'),a=w*start,b=w*end
 ctx.fillStyle='#ffffff12'
 for(let i=0;i<=64;i++)ctx.fillRect(w*i/64,0,1,i%4?h*.05:h)
 for(let i=1;i<4;i++)ctx.fillRect(0,h*i/4,w,1)
 ctx.fillStyle=hue+'27';ctx.fillRect(a,0,b-a,h)
 const dx=pcm.length/w
 let max=.025
 const peaks=seqArray(w,i=>{
   let lo=0,hi=0
   for(let j=Math.floor(i*dx);j<Math.min(pcm.length,(i+1)*dx);j+=Math.max(1,Math.floor(dx/240))){lo=Math.min(lo,pcm[j]);hi=Math.max(hi,pcm[j])}
   max=Math.max(max,-lo,hi);return [lo,hi]
 })
 peaks.forEach(([lo,hi],i)=>{
   ctx.fillStyle=i>=a&&i<=b?hue:'#e1e8da'
   ctx.fillRect(i,h*(.5-.46*hi/max),1,Math.max(1,h*.46*(hi-lo)/max))
 })
 ctx.fillStyle='#0d1819bb'
 for(const f of marks)ctx.fillRect(w*f,0,Math.max(dpr,1),h)
 ctx.fillStyle=hue
 for(const x of [a,b-dpr]){ctx.fillRect(x,0,dpr,h);ctx.fillRect(x+(x===a?0:-6*dpr),0,7*dpr,3*dpr)}
}
function drawGear(){wirePadWave()}
function padPlate(model){
 const mode=(act,title,label,selected)=>`<button type="button" data-gear="${act}" class="cap${selected?' down':''}" aria-pressed="${selected}" title="${title}">${label}</button>`
 const loop=p.groove.padParams[padIndex].loop===true
 return `<div class="plate padPlate"><div><strong>${model}</strong><i class="slashMark"></i></div><div class="spacer"></div><div class="voiceSwitch">${mode('once','Play to the end on one hit','One shot',!loop)}${mode('holdLoop','Hit once to loop, again to stop','Loop',loop)}${mode('choke','Cut the previous sample on each pad or key hit','Choke',p.groove.mono!==false)}${ink('stopPads',svg('Square',14),'coal',false,'Stop pads and keys')}</div></div>`
}
function syncPadLeds(){
 if(!['pads','keys'].includes(device)||!p.program)return
 const loop=p.groove.padParams[padIndex].loop===true
 for(const [name,on] of [['once',!loop],['holdLoop',loop],['choke',p.groove.mono!==false]]){
   const b=document.querySelector('[data-gear="'+name+'"]')
   if(b){b.classList.toggle('down',!!on);b.setAttribute('aria-pressed',String(on))}
 }
 for(const b of $$('[data-voice^="pad-"]')){
   const i=+b.dataset.voice.split('-')[1],cfg=p.groove.padParams[pitched?padIndex:i]
   b.classList.toggle('repeating',!!cfg.loop)
   b.classList.toggle('sounding',isPadLooping(i))
 }
}
function editCaps(){
 const z=padZone(),g=p.groove
 return `<div class="editCaps">${ink('chop',svg('Scissors',16)+'Chop','tangerine')}${ink('trim','Trim')}${ink('assign','Assign')}${ink('reverse','Reverse','',g.padParams[padIndex].reverse)}${ink('place','Place '+svg('Plus',14),'coal',false,'Place chop at the playhead')}</div>`
}
const gearBindings=new Map()
function dial(label,obj,k,lo,hi,reset,tint='',inc=.01,unit=''){
 const key='rotary'+gearBindings.size
 const format=x=>unit==='%'?Math.round(x*100)+'%':unit==='pan'?Math.abs(x)<.005?'C':(x>0?'R':'L')+Math.round(Math.abs(x*100)):unit==='Hz'?x>=1000?(x/1000).toFixed(1)+' kHz':Math.round(x)+' Hz':+x.toFixed(3)+unit
 gearBindings.set(key,{obj,k,lo,hi,inc,reset,format})
 return `<div class="rotary ${tint}"><div class="dialTicks"><button role="slider" aria-label="${label}" id="${key}" aria-valuemin="${lo}" aria-valuemax="${hi}" title="Drag up or down · Double-click to reset"><i></i></button></div><label>${label}</label><output></output></div>`
}
function bindGear(){
 for(const [key,{obj,k,lo,hi,inc,reset,format}] of gearBindings){
   const b=$(key);if(!b)continue
   const log=hi===20000,scale=x=>log?Math.log(x/lo)/Math.log(hi/lo):(x-lo)/(hi-lo)
   const draw=()=>{
     b.style.setProperty('--angle',(scale(obj[k])*280-140)+'deg')
     b.setAttribute('aria-valuenow',obj[k]);b.setAttribute('aria-valuetext',format(obj[k]))
     b.parentElement.parentElement.querySelector('output').textContent=format(obj[k])
   }
   let remember=true,changed=false
   const refreshLoop=()=>{
     if(!changed)return
     changed=false
     if(obj===p.groove.channels.pads)refreshPadLoops()
     else if(obj===p.groove.padParams[padIndex])refreshPadLoops(padIndex)
   }
   const move=x=>{
     const next=clamp(+(Math.round(x/inc)*inc).toFixed(4),lo,hi)
     if(next===obj[k])return
     rackEdit(()=>obj[k]=next,false,remember);changed=true;remember=false;draw()
   }
   draw()
   b.onpointerdown=e=>{
     remember=true;const v=scale(obj[k]),x=e.clientX,y=e.clientY
     b.setPointerCapture(e.pointerId)
     b.onpointermove=f=>{const a=clamp(v+(y-f.clientY+f.clientX-x)/(f.shiftKey?800:165),0,1);move(log?lo*(hi/lo)**a:lo+a*(hi-lo))}
     b.onlostpointercapture=()=>{b.onpointermove=null;refreshLoop()}
   }
   b.ondblclick=()=>{remember=true;move(reset);refreshLoop()}
   b.onkeydown=e=>{
     if(!['Home','End','ArrowDown','ArrowUp','ArrowLeft','ArrowRight'].includes(e.key))return
     e.stopPropagation();e.preventDefault();remember=true;move(e.key==='Home'?lo:e.key==='End'?hi:obj[k]+(e.key==='ArrowUp'||e.key==='ArrowRight'?1:-1)*inc);refreshLoop()
   }
 }
 for(const b of $$('[data-level]') as HTMLInputElement[]){
   const x=p.groove.channels[b.dataset.level],auto=b.dataset.point,arr=auto?x.auto[fxParam]:x,key=auto||'level'
   let remember=true
   b.oninput=()=>{
     rackEdit(()=>arr[key]=+b.value,false,remember);remember=false
     b.previousElementSibling.textContent=(+b.value).toFixed(auto&&fxParam==='filter'?0:2)
     b.classList.add('written')
   }
   b.onchange=()=>{remember=true}
   if(auto)b.ondblclick=()=>rackEdit(()=>arr[key]=null)
 }
}
function padControls(){
 const g=p.groove,x=g.padParams[padIndex]
 return `<div class="knobBank">${dial('Pitch',x,'pitch',-24,24,0,'orange',1,' st')+dial('Speed',x,'rate',.25,2.5,1,'ivoryCap',.01,'×')+dial('Filter',g.channels.pads,'filter',60,20000,20000,'blueCap',10,'Hz')+dial('Gain',x,'gain',0,2,1,'',.01,'%')}</div>`
}
function instrumentBody(){
 const g=p.groove,s=g.synth
 if(device==='pads')return `<div class="leftDeck">${padPlate('SS–16')}<div id="knobPanel">${gearDisplay()+padControls()+editCaps()}</div></div><div class="rightDeck">${bankStrip()+buildPads()}</div>`
 if(device==='keys')return `<div class="voiceTop">${padPlate('SK–16')}${bankStrip()}</div><div class="keySetup" id="knobPanel">${gearDisplay()+`<div>${padControls()+editCaps()}</div>`}</div>${keyboard()}`
 if(device==='drums')return `<div class="voiceTop">${plate('RD–'+g.kit,'Rhythm composer')}<div class="bankStrip">${['808','909'].map(k=>ink('kit-'+k,k,'',g.kit===k)).join('')}${ink('preset-pulse','Pulse')+ink('preset-break','Break')}</div></div><div class="drumBody">${buildPads(true)}<div id="knobPanel">${drumPanel()}</div></div>`
 if(device==='synth')return `<div class="voiceTop">${plate('SY–01','Polyphonic synthesizer')}<div class="bankStrip">${['saw','sine','square','triangle'].map(k=>ink('wave-'+k,k,'',s.wave===k)).join('')}${ink('preset-acid','Acid loop','coal')}</div></div><div class="synthLine">${synthScope()}${ink('low','−', '',false,'Octave down')}<strong>C${octaveBase/12-1}</strong>${ink('high','+', '',false,'Octave up')}<div class="knobBank">${dial('Attack',s,'attack',.001,1,.008,'orange',.001,' s')+dial('Release',s,'release',.02,2,.22,'',.01,' s')+dial('Cutoff',s,'cutoff',60,20000,3200,'blueCap',10,'Hz')+dial('Resonance',s,'resonance',0,1,.2,'ivoryCap',.01,'%')+dial('Detune',s,'detune',0,30,7,'',1,' ct')+dial('Gate',s,'gate',.1,4,.8,'',.1,'×')}</div></div>${keyboard(true)}`
 if(device==='grid')return patternGrid()
 return device==='mixer'?mixerBody():fxBody()
}
function drumPanel(){
 const g=p.groove,i=drumIndex
 return `${rhythmScope()}<div class="knobBank">${dial('Tune',g.tune,i,-12,12,0,'orange',1,' st')+dial('Decay',g.decay,i,.2,2,1,'blueCap',.01,'×')+dial('Swing',g,'swing',0,.75,0,'',.01,'%')}</div>`
}
function mixerBody(){
 return `<div class="voiceTop">${plate('MX–07','Stereo mixer')}<div class="bankStrip">${ink('scope','Monitor')+ink('mixInfo',svg('CircleHelp',18),'',false,'Reading mixer levels')+ink('resetSolo','Clear solo')+ink('exportBus','Export channel','coal')}</div></div><div class="busRow">${groove.channels.map((key,i)=>{
   const b=p.groove.channels[key]
   return `<section>${channelScreen(key,i)}<div class="meterBars" id="meter-${key}" aria-hidden="true"><i></i><i></i></div>${dial('Pan',b,'pan',-1,1,0,i<2?'orange':i<6?'':'blueCap',.01,'pan')}<div class="panBtns">${ink('mute-'+key,'M','',b.mute,'Mute '+busTitle[key])+ink('solo-'+key,'S','',b.solo,'Solo '+busTitle[key])}</div><output>${b.level.toFixed(2)}</output><input aria-label="${busTitle[key]} level" type="range" class="lever" min="0" max="2" step=".01" data-level="${key}" value="${b.level}">${ink('effect-'+key,'FX','coal',false,busTitle[key]+' effects')}</section>`
 }).join('')}</div>`
}
// The dial is linear in amplitude with 0 VU at −18 dBFS. Keep the printed
// scale and pivot in the same coordinate system as the post-fader meter tap.
function fxGauge(){
 const xy=(a,r)=>[126+r*Math.sin(a*Math.PI/180),154-r*Math.cos(a*Math.PI/180)].map(n=>n.toFixed(2)).join(' ')
 const line=(a,from,to,stroke,width)=>'<path d="M'+xy(a,from)+' L'+xy(a,to)+'" stroke="'+stroke+'" stroke-width="'+width+'"/>'
 const arc=(a,b,r,stroke,width)=>'<path d="M'+xy(a,r)+' A'+r+' '+r+' 0 0 1 '+xy(b,r)+'" fill="none" stroke="'+stroke+'" stroke-width="'+width+'"/>'
 const label=(a,r,text,color)=>'<text transform="translate('+xy(a,r)+') rotate('+a+')" y="4" fill="'+color+'">'+text+'</text>'
 const ink='#251a10',red='#ac2610'
 let marks=arc(-49,19,112,ink,2.2)+arc(19,48,114,red,6)+arc(-49,19,101,ink,1.15)
 for(let i=0;i<=20;i++)marks+=line(-49+i*3.4,101,i%5?97:93,ink,i%5?.9:1.5)
 for(const db of [-20,-10,-7,-5,-3,-2,-1,0,1,2,3]){
   const a=-49+68*10**(db/20),c=db>0?red:ink,major=db!==-7&&db!==-2
   marks+=line(a,111,major?122:118,c,major?2:1.35)
   if(major)marks+=label(a,134,db>0?'+'+db:db,c)
 }
 return '<div class="fxGauge"><div id="fxMeter" role="meter" aria-label="'+busTitle[mixerBus]+' post-fader level" aria-valuemin="-75" aria-valuemax="12" aria-valuenow="-75" aria-valuetext="−∞ dBFS">'+
 '<svg viewBox="0 0 252 124" aria-hidden="true" xmlns="http://www.w3.org/2000/svg"><g font-family="Arial,sans-serif" text-anchor="middle" font-weight="700" font-size="13.4">'+marks+
 '<text x="126" y="84" font-size="21" fill="'+ink+'" letter-spacing=".8">VU</text>'+
 '<text x="126" y="101" font-size="10" fill="#6b472c" letter-spacing="1.25">−18 dBFS</text></g>'+
 '<g id="fxNeedle" transform="rotate(-49 126 154)"><path d="M124.2 154 L125.45 11 L126.55 11 L127.8 154Z" fill="#20170f"/></g>'+
 '<path d="M68 124 Q126 101 184 124Z" fill="#2d231b"/><path d="M78 124 Q126 106 174 124Z" fill="#100f0f"/></svg></div>'+
 '<div class="fxLegend"><i></i>'+busTitle[mixerBus]+' out<i></i></div></div>'
}
function fxProcessor(channel){
 const handles='<div class="fxEar" aria-hidden="true"><i></i></div>'
 const dials=['filter','drive','compression','delay','reverb'].map((k,i)=>
   dial(k,channel,k,...fxRange[k],['orange','','ivoryCap','blueCap',''][i],i?.01:10,i?'%':'Hz')).join('')
 return '<section class="fxHardware" aria-label="'+busTitle[mixerBus]+' channel effects">'+handles+
   fxGauge()+'<div class="fxVent" aria-hidden="true"></div><div class="knobBank">'+dials+'</div>'+handles+'</section>'
}
function fxBody(){
 const b=p.groove.channels[mixerBus]
 return `<div class="voiceTop">${plate('FX–05','Channel effects')}<div class="bankStrip">${ink('vst','VST3','coal')+ink('exportBus','Export channel')}</div></div><div class="busSelect">${groove.channels.map(k=>ink('bus-'+k,busTitle[k],'',mixerBus===k)).join('')}</div>${fxProcessor(b)}${fxScreen()}`
}

function paintRack(){
 if(!p.program||busy||page!=='rack')return
 gearBindings.clear();lastLit=-1
 $('bench').dataset.surface=device
 for(const b of $$('[data-device]'))b.setAttribute('aria-pressed',String(b.dataset.device===device))
 syncTab();syncMusic();syncRackHistory()
 if(typeof syncMotionButtons==='function')syncMotionButtons()
 if(device==='sniff'){paintSniff();return}
 $('unit').innerHTML=instrumentBody()
 $('stepRack').innerHTML=`<div class="seqPanel"><div class="laneTitle"><span>Sequencer</span><b id="stepName"></b></div>${ink('cycle',svg(cycleSource?'Square':'Play',16),'coal',false,cycleSource?'Stop pattern':'Play pattern')+ink('record','<i class="recDot"></i>','',false,'Record performance into 16 steps')}<div class="seqKeys">${seqArray(16,i=>`<button data-seq="${i}" class="cap" aria-label="Step ${i+1}"><i></i>${padNo(i)}</button>`).join('')}</div>${ink('layer','Layer','',p.groove.enabled,'Repeat pattern over rebuild and include in export')+ink('pattern','•••','',false,'Pattern, MIDI and project options')}</div>`
 if($('autoParam'))$('autoParam').onchange=e=>{fxParam=e.target.value;paintRack()}
 refreshVoice(false);updateSteps()
}
function refreshVoice(rebuild=true){
 if(rebuild&&$('knobPanel')){
   gearBindings.clear()
   $('knobPanel').innerHTML=device==='drums'?drumPanel():gearDisplay()+(device==='keys'?'<div>':'')+padControls()+editCaps()+(device==='keys'?'</div>':'')
 }
 for(const b of $$('[data-voice]')){
   const [k,i]=b.dataset.voice.split('-')
   b.classList.toggle('chosen',+i===(k==='pad'?padIndex:k==='drum'?drumIndex:noteIndex))
 }
 bindGear()
 if(device==='fx')bindFxScreen()
 if(device==='grid'&&rebuild===false)bindPatternGrid()
 if(device==='mixer')updateMixerScreen(-1)
 if(device==='pads'||device==='keys'){drawGear();syncPadLeds()}
 if(device==='drums')refreshRhythmScope()
}
function updateSteps(){
 if(!$('stepName')||!p.groove||page!=='rack')return
 const g=p.groove
 if(device==='grid')syncPatternGrid()
 $('stepName').textContent=stepVoice==='pad'?padTag(padIndex):stepVoice==='drum'?groove.voices[drumIndex]:pitchName(noteIndex)
 for(const b of $$('[data-seq]')){
   const i=+b.dataset.seq,on=stepVoice==='pad'?g.pads[padIndex][i]:stepVoice==='drum'?g.drums[drumIndex][i]:g.notes[i].includes(noteIndex)
   b.classList.toggle('lit',!!on);b.setAttribute('aria-pressed',String(!!on))
   b.classList.toggle('occupied',!on&&!!(g.notes[i].length||g.drums.some(l=>l[i])||g.pads.some(l=>l[i])))
 }
 for(const [name,on] of [['cycle',!!cycleSource],['record',captureHits],['layer',g.enabled]]){
   const b=document.querySelector('[data-gear="'+name+'"]')
   if(b&&name==='cycle'&&b.getAttribute('aria-pressed')!==String(!!on)){
     b.innerHTML=svg(on?'Square':'Play',16);b.title=on?'Stop pattern':'Play pattern';b.setAttribute('aria-label',b.title)
   }
   if(b){b.classList.toggle('down',!!on);b.setAttribute('aria-pressed',String(on))}
 }
}
function flashKey(k,n){
 const b=document.querySelector('[data-voice="'+k+'-'+n+'"]') as any
 if(!b)return
 if(k==='drum'&&typeof lightRhythm==='function')lightRhythm(n)
 clearTimeout(b.timer);b.classList.add('struck');b.timer=setTimeout(()=>b.classList.remove('struck'),130)
}
function programDialog(action,asset='',t=0){
 if(!p.target.pcm.length)return chooseStudioTrack('song')
 const z=padZone(),chop=action==='chop',trim=action==='trim',bank=p.program.bank
 if(!z&&trim)return programDialog('assign')
 const a=getAsset(asset||z?.asset)||p.target
 const useZone=!asset&&z&&(!chop||z.cropped)
 const [lo,hi]=useZone?zoneRange(z).map(v=>v/44100):[asset?t:0,asset&&!chop?Math.min(secs(a),t+beat()):secs(a)]
 const anchor=p,index=padIndex
 stopPadVoices()
 openDialog(chop?'Chop to bank '+'ABCD'[bank]:(trim?'Trim ':'Assign ')+padTag(index),zoneMarkup(a,lo,hi,chop,trim,z,bank))
 const src=()=>getAsset($('zoneAsset').value),left=$('zoneIn'),right=$('zoneOut')
 let preview=null,runStart=0,liveCuts=[],liveNode=null,redrawFrame=0,editor
 const message=text=>{$('zoneError').textContent=text;$('zoneError').hidden=!text}
 const valid=()=>{
   const l=left.valueAsNumber,r=right.valueAsNumber
   return Number.isFinite(l+r)&&l>=0&&frame(r)<=src().pcm.length&&frame(r)>frame(l)
 }
 const setBounds=([l,r])=>{
   left.value=+(l/44100).toFixed(6);right.value=+(r/44100).toFixed(6)
   message('')
 }
 const liveParts=(a,l,r)=>{
   const bounds=[l,...liveCuts.filter(v=>v>l&&v<r),r]
   return bounds.slice(1).map((end,i)=>({asset:a.id,start:bounds[i],end}))
 }
 const parts=()=>{
   const a=src(),l=left.valueAsNumber,r=right.valueAsNumber,m=chop?$('zoneMethod').value:'even',n=chop?+$('zoneCount').value:1
   if(!valid())return []
   if(m==='find')return p.slices.filter(z=>z.asset===a.id&&frame(z.end)>frame(l)&&frame(z.start)<frame(r)).slice(0,n).map(z=>({...z,start:Math.max(z.start,l),end:Math.min(z.end,r)}))
   if(m==='manual')return liveParts(a,l,r)
   if(m==='beat')return seqArray(n,i=>({asset:a.id,start:l+i*beat(),end:Math.min(r,l+(i+1)*beat())})).filter(z=>frame(z.end)>frame(z.start))
   return sliceGrid(a,l,r,n,m==='peaks')
 }
 const draw=()=>editor.draw()
 const cursor=t=>{$('zoneCursor').hidden=false;$('zoneCursor').style.left=pct(editor.at(frame(t)))}
 const halt=()=>{
   cancelAnimationFrame(redrawFrame)
   if(preview){const n=preview;preview=null;stopVoice(n)}
   if(liveNode){liveNode.onended=null;stopVoice(liveNode);liveNode=null}
   if(!$('zoneCursor'))return
   $('zoneCursor').hidden=true
   $('zoneListen').innerHTML=svg('Play',15)+'Audition'
   if(chop&&$('chopMark')){$('chopMark').disabled=true;$('chopRun').textContent=liveCuts.length?'Retake':'Tap cuts live'}
 }
 const clearTake=()=>{halt();message('');liveCuts=[];if(chop)$('chopStats').textContent=''}
 const bind=()=>{
   editor=bindTrimSurface('zoneDisplay',src(),[frame(+left.value),frame(+right.value)],{
     begin:clearTake,change:setBounds,commit:()=>true,tap:()=>$('zoneListen').click(),
     marks:()=>chop?parts().map(z=>frame(z.start)):[],
     draw:([l,r],at,zoomed)=>{
       $('zoneDuration').textContent=timecode((r-l)/44100,3)
       const zoom=$('zoneZoom')
       zoom.title=zoomed?'Show full source':'Zoom to selection'
       zoom.setAttribute('aria-label',zoom.title)
       zoom.innerHTML=svg(zoomed?'ZoomOut':'ZoomIn')
     }
   })
 }
 bind()
 if(chop){
   const clock=()=>+left.value+context.currentTime-runStart
   const run=()=>{
     if(!liveNode)return
     const t=clock()
     $('chopStats').textContent=(liveCuts.length+1)+' / 16 · '+timecode(t)
     cursor(t)
     redrawFrame=requestAnimationFrame(run)
   }
   $('chopRun').onclick=()=>{
     if(liveNode){halt();draw();return}
     clearTake();$('zoneMethod').value='manual';$('zoneCount').disabled=true;draw()
     const a=src(),l=+left.value,r=+right.value
     if(!parts().length||r-l<.02)return message('Select a longer region.')
     silence();modes();const ctx=audio()
     liveNode=fireSignal([a.pcm.subarray(frame(l),frame(r))])
     runStart=ctx.currentTime;liveNode.onended=()=>{halt();draw()}
     $('chopRun').textContent='Stop';$('chopMark').disabled=false;run()
   }
   const mark=()=>{
     if(!liveNode)return
     const v=frame(clock())/44100
     if(liveCuts.length>=15)return message('All 16 pads are mapped.')
     if(v-(liveCuts.at(-1)??+left.value)>.01&&+right.value-v>.01){
       liveCuts.push(v);draw()
       if(!reduced.matches)$('chopMark').animate([{transform:'scale(.92)'},{transform:'none'}],{duration:130})
     }
   }
   $('chopMark').onpointerdown=mark
   $('chopMark').onclick=e=>{if(!e.detail)mark()}
   const onSpace=e=>{if(liveNode&&e.code==='Space'){e.preventDefault();e.stopImmediatePropagation();if(!e.repeat)mark()}}
   window.addEventListener('keydown',onSpace,true)
   dialog.addEventListener('close',()=>window.removeEventListener('keydown',onSpace,true),{once:true})
 }
 $('zoneAsset').onchange=()=>{clearTake();setBounds([0,src().pcm.length]);bind();draw()}
 const adjust=()=>{
   clearTake()
   if(!valid()){$('zoneDuration').textContent='—';return}
   editor.update([frame(+left.value),frame(+right.value)])
 }
 left.oninput=right.oninput=adjust
 if(chop)$('zoneMethod').oninput=$('zoneCount').oninput=()=>{
   clearTake();$('zoneCount').disabled=$('zoneMethod').value==='manual';draw()
 }
 $('zoneZoom').onclick=()=>{if(valid())editor.toggleZoom()}
 $('zoneAll').onclick=()=>{
   clearTake();const all=[0,src().pcm.length];setBounds(all);editor.set(all)
 }
 $('zoneQuiet').onclick=()=>{
   if(!valid())return message('Set an end after the start, inside the recording.')
   clearTake()
   const next=trimQuiet(src().pcm,frame(+left.value),frame(+right.value))
   if(!next)return message('No sound from here to the end. Select all to search the full recording.')
   setBounds(next);editor.set(next,true)
 }
 const selection=()=>src().pcm.subarray(frame(+left.value),frame(+right.value))
 $('zoneWav').onclick=()=>{
   if(!valid())return message('Choose a valid region first.')
   const pcm=selection()
   download(new Blob([groove.wav([pcm,pcm])],{type:'audio/wav'}),src().name+' - '+padTag(index)+'.wav')
 }
 $('zoneListen').onclick=()=>{
   const was=preview;halt()
   if(was)return
   if(!valid())return message('Choose a valid region first.')
   const n=preview=fireSignal([selection()]),start=context.currentTime
   $('zoneListen').innerHTML=svg('Square',15)+'Stop'
   const run=()=>{
     const t=context.currentTime-start
     if(t>=n.buffer.duration||!currentVoices.has(n)){halt();return}
     cursor(+left.value+t);redrawFrame=requestAnimationFrame(run)
   }
   run()
 }
 const listenKey=e=>{
   if(e.code==='Space'&&!liveNode&&!e.target.matches('select,input')){
     e.preventDefault();e.stopImmediatePropagation();if(!e.repeat)$('zoneListen').click()
   }
 }
 dialog.addEventListener('keydown',listenKey)
 const resize=new ResizeObserver(draw);resize.observe($('zoneDisplay'))
 dialog.addEventListener('close',()=>{halt();resize.disconnect();dialog.removeEventListener('keydown',listenKey)},{once:true})
 const apply=list=>{
   halt();if(p!==anchor||p.program.bank!==bank||padIndex!==index)return dialog.close()
   rackEdit(()=>{
     const b=p.program.banks[bank]
     if(chop){b.zones=seqArray(16,()=>null);b.params=seqArray(16,blankPad);padIndex=0}
     list.forEach((s,i)=>{
       const j=i+padIndex
       b.zones[j]=s?{...s,id:zoneId(j)}:null
       if(!trim||!s)b.params[j]=blankPad()
       else{
         b.zones[j].cropped=true
         b.params[j].trimStart=b.params[j].trimEnd=0
       }
     })
     pitched=false;linkProgram()
   })
   dialog.close()
 }
 if($('zoneClear'))$('zoneClear').onclick=()=>apply([null])
 $('zoneApply').onclick=()=>{
   const cuts=parts()
   if(!cuts.length)return message(valid()?'No detected cuts in this section. Try equal slices.':'Set an end after the start, inside the recording.')
   if(cuts.some(x=>frame(x.end)-frame(x.start)>frame(300)))return message('Each pad holds up to 5 minutes. Shorten the selection.')
   apply(cuts)
 }
 setBounds([frame(lo),frame(hi)])
 editor.set([frame(lo),frame(hi)],!!(useZone&&z.cropped))
}
function stampPad(){
 const z=padZone(),cfg=p.groove.padParams[padIndex]
 if(!z)return programDialog('assign')
 const {loop,...voice}=cfg
 const slice={asset:z.asset,start:z.start,end:z.end,id:'P'+id()},at=currentTime(),rate=cfg.rate*2**(cfg.pitch/12)
 if(at>1800||p.slices.length>=4096||p.clips.length>=4096||(z.end-z.start)/rate>300)return notify('Choose a shorter sample or earlier position.')
 const c={...voice,id:id(),at,rate,pitch:0,slice:slice.id,edited:true,confirmed:false,score:0,status:'manual'}
 commit(()=>{p.slices=[...p.slices,slice];p.clips=[...p.clips,c].sort((a,b)=>a.at-b.at);selected=c.id;sourceKey=''})
 if(!playing)seek(at+duration(c))
 notify('Placed '+padTag(padIndex)+' at '+timecode(at)+' in Arrange.')
}
let midiHub=null
async function useMidi(){
 if(midiHub){for(const input of midiHub.inputs.values())input.onmidimessage=null;midiHub.onstatechange=null;midiHub=null;return notify('MIDI disconnected.')}
 try{
   midiHub=await (navigator as any).requestMIDIAccess()
   const bind=()=>{for(const input of midiHub.inputs.values())input.onmidimessage=({data:[cmd,n,v]})=>{
     if((cmd&240)!==144||!v||page!=='rack'||busy||dialog.open)return
     if(device==='synth')triggerGear('synth',clamp(n,24,96),v/127)
     else if(device==='drums')triggerGear('drum',(n+4)%8,v/127)
     else if(device==='pads'||device==='keys')triggerGear('pad',(n+12)%16,v/127)
   }}
   bind();midiHub.onstatechange=bind;notify('MIDI on · '+midiHub.inputs.size+' inputs · pads start at note 36.')
 }catch{notify('MIDI input unavailable. Check your browser and device permissions.')}
}
function patternMenu(){
 openDialog('Pattern & performance',`<p>Tap a pad or key and place hits on the steps. <b>Record</b> rounds live hits to the nearest step. <b>Layer</b> repeats the bar over the rebuild.</p><div class="dialogActions"><button class="btn" id="wipeLane">Clear voice</button><button class="btn" id="wipeSeq">Clear pattern</button><button class="btn" id="wavSeq">Export bar</button><button class="btn" id="bindMidi">${midiHub?'Disconnect':'Connect'} MIDI</button>${btn('undo','Undo2','Undo','btn')+(p.target.pcm.length?btn('save','Save','Save project','btn primary'):'')}</div>`)
 $('wipeLane').onclick=()=>{dialog.close();rackEdit(()=>{const g=p.groove;if(stepVoice==='synth')g.notes=g.notes.map(row=>row.filter(n=>n!==noteIndex));else if(stepVoice==='pad'){g.pads[padIndex].fill(0);g.padPitch[padIndex].fill(0)}else g.drums[drumIndex].fill(0)})}
 $('wipeSeq').onclick=()=>{dialog.close();stopPattern();rackEdit(()=>groove.preset(p.groove,'empty'))}
 $('wavSeq').onclick=()=>{dialog.close();bounceLane('',true)}
 $('bindMidi').onclick=()=>{dialog.close();useMidi()}
}
async function bounceLane(channel,bar=false){
 try{
   if(channel==='samples'&&!p.clips.length)return notify('Place a chop before exporting this channel.')
   if(!p.target.pcm.length)bar=true
   if((channel!=='samples'||bar)&&!groove.hasSequence(p.groove))return notify('Record a pattern first.')
   const range=bar?[0,groove.bar(p)]:region()
   const pair=await renderBounce(range[0],range[1],bar,channel)
   download(new Blob([groove.wav(pair)],{type:'audio/wav'}),p.target.name+' - '+(busTitle[channel]||'Pattern')+'.wav')
 }catch(e){notify(e.message)}
}
function busDialog(){
 openDialog('Export channel',`<p>Includes pan, effects and automation. Mute and solo settings apply.</p><div class="dialogActions">${groove.channels.map(k=>`<button class="btn" data-stem="${k}">${busTitle[k]}</button>`).join('')}</div>`)
 for(const b of $$('[data-stem]'))b.onclick=()=>{dialog.close();bounceLane(b.dataset.stem,b.dataset.stem!=='samples'&&!p.groove.enabled)}
}
function rackAction(action){
 if(device==='sniff')return labAction(action)
 const g=p.groove,[k,x]=action.split('-')
 if(!g||busy)return
 switch(k){
 case 'loadSong':return chooseStudioTrack('song')
 case 'cycle':if(cycleSource)stopPattern();else launchCycle();break
 case 'record':if(!cycleSource)launchCycle();captureHits=!captureHits;updateSteps();break
 case 'pattern':patternMenu();break
 case 'layer':rackEdit(()=>g.enabled=!g.enabled);changeMode('rebuild');notify(g.enabled?'Pattern added to rebuild and WAV.':'Pattern removed from rebuild.');break
 case 'stopPads':stopPadVoices();stopPads();break
 case 'choke':stopPadVoices();stopPads();rackEdit(()=>g.mono=g.mono===false,false);syncPadLeds();break
 case 'once':case 'holdLoop':{
   if(!padZone())return programDialog('assign')
   const loop=k==='holdLoop'
   if(loop!==!!g.padParams[padIndex].loop){
     stopPadVoices(padIndex);rackEdit(()=>g.padParams[padIndex].loop=loop,false);syncPadLeds()
   }
   break
 }
 case 'bank':stopPadVoices();rackEdit(()=>{p.program.bank=+x;padIndex=0;pitched=false;linkProgram()});break
 case 'levels':stopPadVoices();pitched=!pitched;paintRack();break
 case 'full':fullLevel=!fullLevel;paintRack();break
 case 'chop':case 'assign':case 'trim':
   programDialog(k)
   if(k==='trim'&&x)$(x==='in'?'zoneIn':'zoneOut')?.select()
   break
 case 'reverse':if(!padZone())return programDialog('assign')
   rackEdit(()=>{const a=g.padParams[padIndex];a.reverse=!a.reverse});refreshPadLoops(padIndex);break
 case 'place':stampPad();break
 case 'preset':rackEdit(()=>groove.preset(g,x));if(!cycleSource)launchCycle();mode='rebuild';modes();notify('Loaded '+x+' pattern. Undo restores the previous pattern.');break
 case 'kit':rackEdit(()=>g.kit=x);break
 case 'wave':rackEdit(()=>g.synth.wave=x);break
 case 'low':case 'high':octaveBase=clamp(octaveBase+(k==='low'?-12:12),24,72);paintRack();break
 case 'effect':mixerBus=x;selectDevice('fx');break
 case 'mute':case 'solo':rackEdit(()=>g.channels[x][k]=!g.channels[x][k]);break
 case 'scope':openStudioMonitor();break
 case 'mixInfo':mixerGuide();break
 case 'resetSolo':rackEdit(()=>groove.channels.forEach(k=>g.channels[k].solo=false));break
 case 'bus':mixerBus=x;paintRack();break
 case 'clearAuto':rackEdit(()=>g.channels[mixerBus].auto[fxParam].fill(null));break
 case 'exportBus':busDialog();break
 case 'vst':nativeDialog();break
 }
}
function playCap(b,velocity=1){
 const [k,n]=b.dataset.voice.split('-')
 triggerGear(k,+n,velocity)
}
$('case').addEventListener('pointerdown',e=>{
 const b=e.target.closest('[data-voice]')
 if(!b||e.button!==0)return
 playCap(b,e.pointerType==='pen'?e.pressure||1:e.pointerType==='touch'?1:clamp(.62+.38*(e.clientY-b.getBoundingClientRect().top)/b.clientHeight,.6,1))
})
$('case').addEventListener('click',e=>{
 const b=e.target.closest('button')
 if(!b||busy)return
 if(b.dataset.gear)rackAction(b.dataset.gear)
 if(b.dataset.seq!==undefined){rackEdit(()=>writeStep(+b.dataset.seq),false);updateSteps()}
 if(b.dataset.voice&&e.detail===0)playCap(b)
})
window.addEventListener('keydown',e=>{
 if(page!=='rack'||dialog.open||cratePanel.open||e.metaKey||e.altKey||e.ctrlKey||busy||!p.program||(e.target as Element).matches('select,input,textarea,[contenteditable]'))return
 const key=e.key.toLowerCase(),piano=device==='keys'||device==='synth',i=(piano?pianoLabels:keyLabels).indexOf(key)
 const consume=()=>{e.preventDefault();e.stopImmediatePropagation()}
 if(key==='escape'){silence();stopSniff();modes();return}
 if(key===' '&&e.target.closest?.('#sampleScope button,#rhythmScope,#patternScreen button,.scopeKeys button,.monitorGlass button,#fxScreen button,#fxSteps button,#devices button,.matrixControls button'))return
 if(key===' '&&livePads.size&&!cycleSource&&!playing){consume();stopPadVoices();return}
 if(key===' '&&e.target.closest?.('.cutGrip,.voiceSwitch button,[data-voice]'))return
 if(key===' '&&cycleSource){consume();stopPattern();return}
 if(i<0||!['keys','synth','drums','pads'].includes(device)||i>=(device==='drums'?8:device==='synth'?25:16))return
 consume()
 if(!e.repeat)triggerGear(device==='synth'?'synth':device==='drums'?'drum':'pad',device==='synth'?octaveBase+i:i)
},true)
new ResizeObserver(()=>{if(page!=='rack'||busy||!p.program)return;if(device==='sniff')drawSniff();else drawGear()}).observe($('unit'))


function syncRackHistory(){
 for(const b of $$('.rackHistory button') as HTMLButtonElement[])b.disabled=!(b.dataset.act==='undo'?undoStack:redoStack).length
}

