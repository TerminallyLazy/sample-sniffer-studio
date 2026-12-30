// Master EQ is part of the signal path. The fader and mute control monitoring.
let toneNodes:BiquadFilterNode[]=[], vuEnergy=0, meterTime=0
function createToneChain(ctx,source,tone){
 let prev=source
 return ['low','high'].map((band,i)=>{
   const filter=ctx.createBiquadFilter()
   filter.type=i?'highshelf':'lowshelf';filter.frequency.value=i?4600:160
   filter.gain.value=tone?.[band]||0
   prev.connect(filter);prev=filter
   return filter
 })
}
async function masterRender(signal){
 if(!p.tone?.low&&!p.tone?.high)return signal
 const ctx=new OfflineAudioContext(1,signal.length,44100)
 const src=ctx.createBufferSource();src.buffer=ctx.createBuffer(1,signal.length,44100)
 src.buffer.copyToChannel(signal,0)
 createToneChain(ctx,src,p.tone)[1].connect(ctx.destination);src.start()
 return (await ctx.startRendering()).getChannelData(0)
}
function drawGauge(){
 const coords=(angle,r)=>[130+r*Math.sin(angle*Math.PI/180),152-r*Math.cos(angle*Math.PI/180)].map(n=>n.toFixed(2)).join(' ')
 let face='<svg viewBox="0 0 260 119" preserveAspectRatio="xMidYMid meet" xmlns="http://www.w3.org/2000/svg"><g fill="#2b2117" font-family="Arial,sans-serif" font-size="12" font-weight="bold" text-anchor="middle">'
 const arc=(r,l,h,col,width)=>'<path d="M'+coords(l,r)+' A '+r+' '+r+' 0 0 1 '+coords(h,r)+'" fill="none" stroke="'+col+'" stroke-width="'+width+'"/>'
 face+=arc(110,-54,21,'#302016',2)+arc(112,21,54,'#bb3315',6)+arc(98,-54,54,'#392617',1)
 for(let i=0;i<=30;i++){
   let a=-54+3.6*i
   face+='<path d="M'+coords(a,98)+' L'+coords(a,i%5===0?91:94)+'" stroke="#3a271b" stroke-width=".9"/>'
 }
 for(let n of [-20,-10,-7,-5,-3,-2,-1,0,1,2,3]){
   const a=vuAngle(n),l=![1,-1,-2,-7].includes(n),ink=n>0?'#ad2d0e':'#2b1c13'
   face+='<path d="M'+coords(a,110)+' L'+coords(a,l?122:117)+'" stroke="'+ink+'" stroke-width="'+(l?1.8:1.1)+'"/>'
   if(l)face+='<g transform="translate('+coords(a,132)+') rotate('+a+')"><text y="4" fill="'+ink+'">'+(n>0?'+':'')+n+'</text></g>'
 }
 face+='<text x="130" y="85" font-weight="700" font-size="19" letter-spacing="1">VU</text><text x="130" y="100" font-size="9" letter-spacing="1.4">−18 dBFS</text></g><path id="pointer" d="M128.7 152L129.5 9L130.5 9L131.3 152Z" fill="#211711" transform="rotate(-54 130 152)"/></svg>'
 $('gauge').innerHTML=face
}
function vuAngle(db){
 return clamp(-54+75*10**(db/20),-54,54)
}
function readMeter(active){
 const now=performance.now(),dt=Math.min((now-meterTime)/1000,.08);meterTime=now
 let energy=0
 if(active)for(let i=0;i<bins.length;i++)energy+=bins[i]*bins[i]/bins.length
 vuEnergy+=(energy-vuEnergy)*(1-Math.exp(-dt/(energy>vuEnergy?.09:.17)))
 const db=10*Math.log10(Math.max(1e-10,vuEnergy))
 $('pointer').setAttribute('transform','rotate('+vuAngle(db+18)+' 130 152)')
 $('gauge').setAttribute('title','Output RMS '+(db<-75?'−∞':db.toFixed(1))+' dBFS')
}
function updateMaster(){
 if(typeof syncMonitorLevel==='function')syncMonitorLevel()
 const level=muted?0:volume
 $('level').textContent=level>0?(20*Math.log10(level)).toFixed(1)+' dB':'−∞ dB'
 $('volume').value=volume
 $('output').style.setProperty('--level',String(volume))
 $('output').classList.toggle('muted',muted)
 $('muteMaster').setAttribute('aria-pressed',String(muted))
}
function drawTone(){
 $('eq').innerHTML=['low','high'].map((band,i)=>{
  const value=p.tone?.[band]||0
  if(toneNodes[i])toneNodes[i].gain.setTargetAtTime(value,context.currentTime,.01)
  return '<label class="eqDial" title="'+(i?'Treble · 4.6 kHz':'Bass · 160 Hz')+' · Double-click to reset"><span class="knob" style="--turn:'+(value*11.25)+'deg"><i></i></span><span class="band">'+(i?'High':'Low')+'</span><output>'+value+' dB</output><input type="range" min="-12" max="12" step=".5" value="'+value+'" data-tone="'+band+'" aria-label="'+(i?'High shelf':'Low shelf')+'"></label>'
 }).join('')
}
function setTone(band,value){
 if(busy||!Number.isFinite(value))return
 if(!p.tone)p.tone={low:0,high:0}
 p.tone[band]=clamp(Math.round(value*2)/2,-12,12);dirty=true
 const el=document.querySelector('[data-tone="'+band+'"]')
 el.value=p.tone[band]
 el.parentElement.querySelector('.knob').style.setProperty('--turn',p.tone[band]*11.25+'deg')
 el.parentElement.querySelector('output').textContent=p.tone[band]+' dB'
 if(context)toneNodes[band==='low'?0:1].gain.setTargetAtTime(p.tone[band],context.currentTime,.01)
 toolbar()
}
$('eq').oninput=e=>setTone(e.target.dataset.tone,+e.target.value)
$('eq').ondblclick=e=>{const d=e.target.closest('label');if(d)setTone(d.querySelector('input').dataset.tone,0)}
$('eq').onpointerdown=e=>{
 const d=e.target.closest('.eqDial');if(!d)return
 e.preventDefault();const y=e.clientY,x=e.clientX,el=d.querySelector('input'),v=+el.value
 d.setPointerCapture(e.pointerId)
 d.onpointermove=ev=>setTone(el.dataset.tone,v+(y-ev.clientY+ev.clientX-x)/6)
 d.onlostpointercapture=d.onpointerup=()=>{d.onpointermove=null}
}
let padPage=0,lastPadClip=null
function padMarkup(){
 const sel=getSel(),slices=p.slices
 if(lastPadClip!==sel){padPage=Math.max(0,Math.floor(slices.findIndex(s=>s.id===sel?.slice)/4));lastPadClip=sel}
 const total=Math.ceil(slices.length/4)
 padPage=clamp(padPage,0,Math.max(0,total-1))
 $('samplerLabel').innerHTML=total>1?'<button data-bank="-1" aria-label="Previous pads">'+svg('ChevronLeft',15)+'</button> BANK '+(padPage+1)+' / '+total+' <button data-bank="1" aria-label="Next pads">'+svg('ChevronRight',15)+'</button>':''
 return Array.from({length:4},(_,i)=>{
   const s=slices[4*padPage+i]
   if(!s)return '<button class="mpad" disabled aria-label="Empty pad"></button>'
   return '<button class="mpad" data-pad="'+s.id+'" style="--pad:'+colorOf(s.id)+'" aria-label="Play pad '+s.id+'" aria-pressed="'+(s.id===sel?.slice)+'" title="Trigger '+s.id+' ('+(4*padPage+i+1)+')"><b>'+s.id+'</b><small>'+String(padPage*4+i+1).padStart(2,'0')+'</small></button>'
 }).join('')
}
function drawChopWave(){
 const cv=$('chopWave'),c=getSel()
 if(cv&&c)waveform(cv,rendered(c),colorOf(c.slice),0,rendered(c).length,1.48)
}
const padVoices=new Set()
function stopPads(){
 for(const voice of padVoices){voice.stop();voice.disconnect()}
 padVoices.clear()
}
function hitPad(s){
 if(!s||busy||story)return
 const c=getSel()?.slice===s.id?getSel():ordered().find(k=>k.slice===s.id)
 if(c&&getSel()!==c)pick(c,false)
 const signal=c?rendered(c):cutAudio(s)
 if(!signal.length)return
 if(p.groove?.mono!==false){stopPads();if(typeof stopPadVoices==='function')stopPadVoices()}
 const ctx=audio(),v=ctx.createBufferSource()
 v.buffer=ctx.createBuffer(1,signal.length,44100);v.buffer.copyToChannel(signal,0);v.connect(bus)
 if(padVoices.size>=12){const oldest=padVoices.values().next().value;oldest.stop();padVoices.delete(oldest)}
 padVoices.add(v);v.onended=()=>{v.disconnect();padVoices.delete(v)}
 v.start()
 const b=document.querySelector('[data-pad="'+s.id+'"]')
 if(b){b.classList.add('pressed');clearTimeout(b._release);b._release=setTimeout(()=>b.classList.remove('pressed'),160)}
}
$('sampler').addEventListener('click',e=>{
 const pad=e.target.closest('[data-pad]'),bank=e.target.closest('[data-bank]')
 if(pad)hitPad(getSlice(pad.dataset.pad))
 if(bank&&$('pads')){padPage+=+bank.dataset.bank;$('pads').innerHTML=padMarkup()}
})
function deskMetadata(){
 return {rack:typeof rackMetadata==='function'?rackMetadata():undefined,windows:windowIDs,trace:typeof traceState==='function'?traceState():undefined,targetView:spectral?'spectrogram':'waveform',limits:{volume:[0,1],muted:[0,1],low:[-12,12],high:[-12,12]},visible:visibleWindows().map(win=>win.id),pads:p.slices.slice(0,128).map(s=>s.id),mix:{volume,muted:+muted,low:p.tone?.low||0,high:p.tone?.high||0}}
}
function deskAction({action,target,value}){
 if(busy||story||moving)throw Error('Finish the current operation first.')
 if(action==='rack')applyRackCommand({target})
 else if(action==='focus'&&windowIDs.includes(target))openDesk($(target))
 else if(action==='tile'){if(typeof traceControl==='function')traceControl('studio');tileDesk(true)}
 else if(action==='trace'){
   if(typeof traceControl!=='function')throw Error('Trace map unavailable.')
   const clip=typeof target==='string'?target.replace(/^clip:/,''):''
   if(value!==undefined||!(['map','studio','fit','isolate','all'].includes(target)||p.clips.some(c=>c.id===clip)))throw Error('Choose a trace action or an existing clip ID.')
   traceControl(target)
 }
 else if(action==='pad'&&getSlice(target))hitPad(getSlice(target))
 else if(action==='mix'&&Number.isFinite(value)){
   if(target==='volume'&&value>=0&&value<=1){volume=value;if(bus)bus.gain.value=muted?0:value;modes()}
   else if(target==='muted'&&(value===0||value===1)){if(muted!==!!value)act('muteMaster')}
   else if(['low','high'].includes(target)&&Math.abs(value)<=12)setTone(target,value)
   else throw Error('Invalid mixer setting.')
 }else throw Error('Unknown studio action or target.')
 return deskMetadata()
}
studioBridge.attach(deskMetadata,deskAction)
drawGauge();drawTone();updateMaster()
