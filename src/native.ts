// Native effects are opt-in exports. No project data can request a plug-in
// load, and editing a parameter never causes another native process to run.
function nativeInputs(channel:string){
 const sources:any[]=[]
 const hasPattern=groove.hasSequence(p.groove)
 const add=(title:string,kind:string,duration:number,bus='')=>{
   let [start,end]=kind==='pattern'?[0,duration]:region()
   end=Math.min(end,duration)
   if(frame(start)>=frame(end)){start=0;end=duration}
   sources.push({title,kind,duration,bus,start,end:Math.min(start+120,end)})
 }
 if(p.clips.length||hasPattern&&p.groove.enabled)add('Rebuild','mix',projectEnd())
 if(hasPattern)add('Pattern · 1 bar','pattern',groove.bar(p))
 if(channel==='samples'&&p.clips.length)add('Chops channel','mix',projectEnd(),channel)
 if(channel!=='samples'&&hasPattern)add(busTitle[channel]+' channel · 1 bar','pattern',groove.bar(p),channel)
 add('Target recording','target',secs(p.target))
 return sources
}

async function nativeInput(source,start:number,end:number,trim=0){
 const from=frame(start),to=frame(end)
 if(!Number.isFinite(from+to)||from<0||to<=from||to>frame(source.duration)||to-from>120*44100)
   throw Error('Set a range of up to 120 seconds within this recording.')
 let pair
 if(source.kind==='pattern'){
   const bar=groove.cycle(rackProject(),source.bus)
   pair=await Promise.all(bar.map(ch=>masterRender(ch.subarray(from,to))))
 }else if(source.kind==='target'){
   const raw=p.target.pcm.subarray(from,to)
   pair=[raw,raw]
 }else pair=await renderBounce(start,end,false,source.bus)
 if(!pair.some(ch=>ch.some(v=>v!==0)))throw Error('This range is silent. Check the channel, mute and solo settings.')
 const gain=10**(trim/20)
 return groove.wav(trim?pair.map(lane=>lane.map(v=>v*gain)):pair)
}

async function nativeRequest(data,signal:AbortSignal){
 const mark=document.querySelector('meta[name="sniffer-bridge"]') as HTMLMetaElement|null
 if(!studioBridge.available||!mark?.content)throw Error('Open the local studio to use installed plug-ins.')
 const response=await fetch('/bridge/vst',{method:'POST',headers:{
   'Content-Type':'application/json','X-Studio-Nonce':mark.content
 },body:JSON.stringify(data),redirect:'error',signal})
 const reply=await response.json()
 if(!response.ok)throw Error(reply.error||'Could not reach the local plug-in host.')
 return reply
}

// Rectify the exact interleaved PCM sent to the preview player. Calibrate the
// moving coil at −18 dBFS RMS for a sine. Store one reading per 20 ms.
function nativeLevels(wav:ArrayBuffer){
 const data=new Int16Array(wav,44),frames=Math.ceil(data.length/1764)
 const lanes=[new Float32Array(frames),new Float32Array(frames)]
 for(let k=0;k<frames;k++){
   const first=k*1764,end=Math.min(first+1764,data.length)
   let l=0,r=0
   for(let i=first;i<end;i+=2){l+=Math.abs(data[i]);r+=Math.abs(data[i+1])}
   const scale=2*10**.9*Math.PI/(2*Math.SQRT2*32768*(end-first))
   for(let ch=0;ch<2;ch++){
     const prev=lanes[ch][k-1]||0,target=(ch?r:l)*scale
     lanes[ch][k]=prev+(target-prev)*(target>prev ? .23 : .095)
   }
 }
 return lanes
}

function nativeNeedle(channel:string){
 const point=(angle,r)=>[120+r*Math.sin(angle*Math.PI/180),149-r*Math.cos(angle*Math.PI/180)].map(v=>v.toFixed(2)).join(' ')
 const angle=db=>-53+75*10**(db/20)
 const arc=(a,b,color,w)=>`<path d="M${point(a,101)} A101 101 0 0 1 ${point(b,101)}" fill="none" stroke="${color}" stroke-width="${w}"/>`
 let lines=arc(-53,22,'#332715',2)+arc(22,53,'#b13418',5)
 for(let i=0;i<=20;i++){
   const a=-53+i*3.75
   lines+=`<path d="M${point(a,100)} L${point(a,i%5===0?110:105)}" stroke="#332715" stroke-width="1.1"/>`
 }
 for(const db of [-20,-10,-7,-5,-3,-2,-1,0,1,2,3]){
   const a=angle(db),ink=db>0?'#b13418':'#302415'
   lines+=`<path d="M${point(a,99)} L${point(a,113)}" stroke="${ink}" stroke-width="1.65"/><text transform="translate(${point(a,123)}) rotate(${a})" fill="${ink}">${db>0?'+':''}${db}</text>`
 }
 return `<div class="vbGlass"><svg viewBox="0 0 240 114" aria-hidden="true"><g text-anchor="middle" font-family="Arial,sans-serif" font-weight="bold" font-size="12" fill="#362619">${lines}
   <text x="120" y="81" font-size="17" letter-spacing="1">VU</text>
   <text x="120" y="99" font-size="10" letter-spacing="2">${channel}</text></g>
   <path id="vb${channel}" d="M118 151 L119.35 32 L120.65 32 L122 151Z" fill="#211915" transform="rotate(-53 120 149)"/>
   </svg></div>`
}

function nativeDial(name,value,index){
 const trim=index<0
 return `<label class="vbDial" title="${esc(name)} · Drag or use arrow keys. Double-click to reset."><span>${esc(name)}</span>
 <i><b></b><input type="range" aria-label="${esc(name)}" min="${trim?-18:0}" max="${trim?6:1}" step="${trim ? .1 : .001}" value="${value}" ${trim?'id="vstTrim"':'data-param="'+index+'"'}></i><output></output></label>`
}

function nativeDialInput(control,change){
 const min=+control.min,max=+control.max,initial=control.value
 const update=()=>{
   const v=control.valueAsNumber
   const text=control.id==='vstTrim'?(v>0?'+':'')+v.toFixed(1)+' dB':(100*v).toFixed(1)+'%'
   control.parentElement.style.setProperty('--vbAngle',((v-min)/(max-min)*280-140)+'deg')
   control.setAttribute('aria-valuetext',text)
   control.parentElement.nextElementSibling.textContent=text
 }
 update()
 control.oninput=()=>{update();change(control.valueAsNumber)}
 control.ondblclick=()=>{control.value=initial;control.oninput()}
 control.onpointerdown=e=>{
   if(e.button!==0||!e.isPrimary)return
   e.preventDefault();control.focus({preventScroll:true})
   control.setPointerCapture(e.pointerId)
   const start=control.valueAsNumber
   control.onpointermove=m=>{
     const distance=e.clientY-m.clientY+m.clientX-e.clientX
     control.value=clamp(start+distance*(max-min)/(e.shiftKey?1000:165),min,max)
     control.oninput()
   }
   control.onlostpointercapture=()=>control.onpointermove=null
 }
}

function nativeDialog(){
 const sources=nativeInputs(mixerBus),project=p
 const local=studioBridge.available
 openDialog('VST3 bounce',`<div id="vstRoot">
  <div class="vbMeters">${nativeNeedle('LEFT')}${nativeNeedle('RIGHT')}</div>
  <div class="vbDisplay"><span id="vbMode">INPUT</span><span>44.1 kHz · 16 BIT</span><span id="vstDuration"></span></div>
  <fieldset id="vstForm">
   <div class="vbInputs"><label>Input<select id="vstSource">${sources.map((s,i)=>`<option value="${i}">${esc(s.title)}</option>`).join('')}</select></label>
    <div id="vstRange">
     <label>Start (s)<input id="vstIn" type="number" min="0" step="any"></label>
     <label>End (s)<input id="vstOut" type="number" min="0" step="any"></label>
    </div>
   </div>
   <div id="vstPlugins" hidden>
    <label>Installed effect<select id="vstEffect"></select></label>
    <button class="vbKey" id="vstInspect">Inspect</button>
   </div>
   <div id="vstParams" hidden></div>
   <button class="vbKey primary" id="vstBounce" hidden>${svg('AudioLines')}Bounce effect</button>
   <div class="vbDeck">
    ${nativeDial('Trim',0,-1)}
    <div class="vbTransport">
     <div class="vbSeek"><output id="vbTime">00:00.00</output><input aria-label="Preview position" type="range" id="vbPosition" min="0" max="1" step=".001" value="0"></div>
     <div class="vbKeys">
      <button class="vbKey" id="vstDry">Play input</button>
      <button class="vbKey" id="vstWet" hidden>B · Effect</button>
      <button class="vbKey" id="vstSave">Save input</button>
     </div>
    </div>
    <button class="vbToggle" id="vbRepeat" aria-pressed="false" title="Repeat preview">Loop<i></i></button>
   </div>
  </fieldset>
  <div class="vbNotice"><p id="vstStatus" role="status" aria-live="polite"></p><button class="vbKey" id="vstCancel" hidden>Cancel</button></div>
  <p id="vstHelp"></p>
 </div>`)
 const root=$('vstRoot'),form=$('vstForm'),source=$('vstSource'),start=$('vstIn'),end=$('vstOut')
 const effect=$('vstEffect'),params=$('vstParams'),bounce=$('vstBounce'),cancel=$('vstCancel')
 const status=$('vstStatus'),help=$('vstHelp'),save=$('vstSave'),a=$('vstDry'),b=$('vstWet')
 const trim=$('vstTrim'),position=$('vbPosition'),timer=$('vbTime'),repeat=$('vbRepeat'),mode=$('vbMode')
 const needles=[$('vbLEFT'),$('vbRIGHT')]
 let dry:Blob|null=null,wet:Blob|null=null,changes={},job:AbortController|null=null
 let current=null,url='',raf=0,duration=0
 const player=new Audio(),levels=new WeakMap()
 const selectedSource=()=>sources[+source.value]
 const active=()=>dialog.open&&$('vstRoot')===root&&project===p
 const clip=bytes=>{
   const blob=new Blob([bytes],{type:'audio/wav'})
   levels.set(blob,nativeLevels(bytes));return blob
 }
 function showTime(seconds){
   timer.textContent=timecode(seconds)
   position.value=duration?seconds/duration:0
   position.style.setProperty('--value',pct(position.valueAsNumber))
   position.setAttribute('aria-valuetext',timer.textContent)
 }
 function animate(){
   if(!current)return
   if(!active())return stop()
   showTime(player.currentTime)
   const pair=levels.get(current===a?dry:wet)
   needles.forEach((n,i)=>{
     const level=pair?.[i][Math.floor(player.currentTime*50)]||0
     n.setAttribute('transform','rotate('+Math.min(53,-53+75*level)+' 120 149)')
   })
   raf=requestAnimationFrame(animate)
 }
 position.oninput=()=>{
   const t=position.valueAsNumber*duration
   if(current)player.currentTime=t
   showTime(t)
 }
 repeat.onclick=()=>{player.loop=!player.loop;repeat.setAttribute('aria-pressed',String(player.loop))}
 function labels(){
   mode.textContent=current===b?'B · EFFECT':current===a?'A · INPUT':'STEREO'
   for(const el of [a,b])el.setAttribute('aria-pressed',String(current===el))
   a.innerHTML=svg(current===a?'Square':'Play',16)+(wet?'A · Input':current===a?'Stop input':'Play input')
   b.innerHTML=svg(current===b?'Square':'Play',16)+'B · Effect'
 }
 function stop(){
   cancelAnimationFrame(raf);showTime(0)
   for(const needle of needles)needle.setAttribute('transform','rotate(-53 120 149)')
   player.pause();player.removeAttribute('src');player.load()
   if(url)URL.revokeObjectURL(url)
   url='';current=null;labels()
 }
 player.onended=stop
 dialog.addEventListener('close',()=>{job?.abort();stop();dry=null;wet=null},{once:true})
 function clearOutput(){
   if(current===b)stop()
   wet=null;b.hidden=true;labels();bounce.classList.add('primary')
   save.innerHTML=svg('Download',15)+'Save input'
   save.classList.toggle('primary',help.classList.contains('setup'));status.textContent=''
 }
 function clearEffect(){
   changes={};params.hidden=true;params.innerHTML='';bounce.hidden=true
   clearOutput()
 }
 function resetRange(){
   stop();dry=null;clearOutput()
   const seconds=(frame(end.valueAsNumber)-frame(start.valueAsNumber))/44100
   duration=seconds>0&&seconds<=120?seconds:0
   position.disabled=!duration
   $('vstDuration').textContent=duration?timecode(duration):'MAX 120 s'
 }
 function choose(){
   const s=selectedSource()
   $('vstRange').hidden=s.kind==='pattern'
   start.max=end.max=s.duration.toFixed(5)
   start.value=s.start.toFixed(5);end.value=s.end.toFixed(5)
   resetRange()
 }
 choose();source.onchange=choose;start.oninput=end.oninput=resetRange;effect.onchange=clearEffect
 nativeDialInput(trim,resetRange)
 async function run(message,task){
   if(job||!active())return
   const controller=job=new AbortController()
   const check=()=>{if(!active()||controller.signal.aborted)throw Error('Canceled.')}
   status.textContent=message;form.disabled=true;cancel.hidden=false
   try{await task(controller.signal,check)}
   catch(error){if(active())status.textContent=controller.signal.aborted?'Canceled.':error.message}
   finally{form.disabled=false;cancel.hidden=true;job=null}
 }
 cancel.onclick=()=>job?.abort()
 async function input(check){
   if(!dry){
     const bytes=await nativeInput(selectedSource(),start.valueAsNumber,end.valueAsNumber,trim.valueAsNumber)
     check();dry=clip(bytes)
   }
   return dry
 }
 function showControls(list){
   clearEffect()
   params.hidden=!list.length
   params.innerHTML=(list.length>8?'<input type="search" aria-label="Filter controls" placeholder="Find a control">':'')+
     '<div class="vbBank">'+list.map((c,i)=>nativeDial(c.name,c.value,i)).join('')+'</div>'
   const filter=params.querySelector('[type=search]')
   if(filter)filter.oninput=()=>{for(const row of params.querySelectorAll('label'))row.hidden=!row.textContent.toLowerCase().includes(filter.value.toLowerCase())}
   for(const slider of params.querySelectorAll('[data-param]')){
     const c=list[+slider.dataset.param]
     nativeDialInput(slider,value=>{clearOutput();changes[c.key]=value})
   }
   bounce.hidden=false
   status.textContent=list.length?'Drag a knob to adjust. Hold Shift for fine control. Double-click to reset.':'This effect has no adjustable controls.'
 }
 $('vstInspect').onclick=()=>run('Loading effect…',async(signal,check)=>{
   const reply=await nativeRequest({action:'inspect',id:effect.value},signal)
   check();showControls(reply.params)
 })
 bounce.onclick=()=>run('Rendering audio…',async(signal,check)=>{
   stop()
   const original=await input(check),bytes=await original.arrayBuffer()
   check();status.textContent='Processing with '+effect.selectedOptions[0].textContent+'…'
   const result=await nativeRequest({action:'bounce',id:effect.value,wav:toB64(bytes),params:changes},signal)
   check()
   const raw=atob(result.wav),data=new Uint8Array(raw.length)
   if(raw.length!==bytes.byteLength||result.frames*4+44!==raw.length)throw Error('The effect returned incomplete audio.')
   for(let i=0;i<raw.length;i++)data[i]=raw.charCodeAt(i)
   wet=clip(data.buffer);b.hidden=false;labels();bounce.classList.remove('primary')
   save.innerHTML=svg('Download',15)+'Save WAV';save.classList.add('primary')
   status.textContent='Bounce ready. Switch A and B to compare at the same position.'
 })
 for(const button of [a,b])button.onclick=()=>run('',async(signal,check)=>{
   const at=current?player.currentTime:duration*position.valueAsNumber,again=current===button
   stop()
   if(again)return
   const item=button===a?await input(check):wet
   check();silence();modes()
   url=URL.createObjectURL(item);player.src=url
   player.muted=muted;player.volume=clamp(volume,0,1);player.currentTime=at>=duration?0:at
   current=button;labels()
   try{await player.play()}catch{stop();throw Error('Could not start playback. Try again.')}
   if(signal.aborted)stop()
   else animate()
 })
 save.onclick=()=>run('Preparing WAV…',async(_,check)=>{
   const item=wet||await input(check)
   check()
   const suffix=wet?effect.selectedOptions[0].textContent:'Input'
   download(item,project.target.name+' - '+selectedSource().title+' - '+suffix+'.wav')
   status.textContent='WAV ready. The source is unchanged.'
 })
 function setup(text){
   help.textContent=text;help.classList.add('setup')
   save.classList.add('primary')
 }
 if(!local){
   setup('Use the local studio to load VST3 effects. See VST.md in the desktop package for setup. You can preview and export the input here.')
   return
 }
 help.textContent='Only inspect effects you trust. Inspect and Bounce run native code on this computer.'
 run('Checking approved effects…',async(signal,check)=>{
   const {plugins}=await nativeRequest({action:'list'},signal)
   check();status.textContent=''
   if(!plugins.length){
     setup('Set SNIFFER_VST3 to trusted effect paths and restart the local studio. See VST.md for setup.')
     return
   }
   effect.innerHTML=plugins.map(({id,name})=>`<option value="${esc(id)}">${esc(name)}</option>`).join('')
   $('vstPlugins').hidden=false
 })
}
