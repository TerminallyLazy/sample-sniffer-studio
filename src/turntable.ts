// The turntable is a cue deck. It reads the selected sleeve independently of
// the edit cursor. A playing Rebuild can provide a backing track for scratching.
const phono=(()=>{
 const deck=$('deck'),disc=$('platter'),start=$('deckStart'),pitch=$('deckPitch')
 const rpm=$('deckSpeed'),seek=$('deckCue'),time=$('deckTime'),peaks=$('deckPeaks')
 const sources=new WeakMap()
 let current=null,medium=null,player=null,loading=null,turn=null,arm=null,preload=0
 let serial=0,barrier=0,duration=0,position=0,velocity=0,ready=false,power=false,slow=true,rev=0,tuning=0
 let pendingCue=0,pendingJog=0,failedWarm=false,hasPeaks=false
 let actual=false,dirty=true,leaving=false,previous='',previousTime=''
 const audible=()=>power||!!turn||actual
 const available=()=>recordDeckVisible()&&!document.hidden&&!busy&&!dialog.open&&!cratePanel.open
 const rate=()=>(slow?1:1.35)*(1+Number(pitch.value)/100)
 // tools/deck.py renders the start of the record at 0°. The cartridge
 // follows the gimbal from a radius of .320 to .199 in deck coordinates.
 const armSweep=14
 const cuePart=()=>duration?clamp(position/duration,0,1):pendingCue
 // Measure a drag around the same pivot as #arm. Keeping the original
 // grip angle lets the user pick up the lift, shell or tip without a jump.
 function gripAngle(e,r){
  return Math.atan2(.856-(e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height-.217)*180/Math.PI
 }
 function send(type:string,data={}){
  const msg={type,...data,serial:++serial}
  // A fast mouse can produce new moves before the audio thread has
  // acknowledged the last one. Keep those positions, but never jump back
  // across a cue or revive an old transport state.
  if(type!=='turn'&&type!=='speed')barrier=serial
  if(player)player.send(msg)
  dirty=true
 }
 function clock(m){
  if(m.serial<barrier)return
  barrier=m.serial
  actual=!m.idle;position=m.seconds;velocity=m.rate;dirty=true
  if(!m.power&&power){power=false;buttons()}
 }
 function buttons(){
  const text=power?'Stop turntable':'Start turntable'
  start.title=text
  start.setAttribute('aria-label',text);start.setAttribute('aria-pressed',String(power))
  start.innerHTML=svg(power?'Pause':'Play',16)
  disc.setAttribute('aria-pressed',String(power))
  deck.classList.toggle('running',power)
  deck.classList.toggle('touching',!!turn)
  dirty=true
  if(!leaving)modes()
 }
 function draw(){
  if(!dirty||!recordDeckVisible())return
  dirty=false
  const part=cuePart()
  const degrees=(position*200)%360
  if(!reduced.matches||turn||arm||!actual)deck.style.setProperty('--rotation',degrees.toFixed(2)+'deg')
  deck.style.setProperty('--arm',(medium?armSweep*part:-19).toFixed(3)+'deg')
  deck.style.setProperty('--cue',pct(part))
  deck.style.setProperty('--pitch',pct(.5-Number(pitch.value)/16))
  const lit=!!(power||turn||actual)
  deck.classList.toggle('lit',lit)
  deck.classList.toggle('reverse',velocity<-.02)
  $('lamp').classList.toggle('lit',lit)
  const tt=timecode(position)
  const label=tuning?(+pitch.value>0?'+':'')+(+pitch.value).toFixed(1)+' %':tt
  if(label!==previousTime){time.textContent=previousTime=label}
  const frame=Math.round(part*1000)
  if(previous!==String(frame)){
   previous=seek.value=String(frame)
   seek.setAttribute('aria-valuetext',duration?timecode(position,1)+' / '+timecode(duration,1):Math.round(part*100)+'%')
  }
 }
 function waveform(buffer){
  const canvas=peaks.getContext('2d'),w=peaks.width,h=peaks.height
  canvas.clearRect(0,0,w,h)
  hasPeaks=!!buffer
  if(!buffer)return
  const src=buffer[0],other=buffer[1]||src,size=src.length/w,skip=Math.max(1,Math.floor(size/320))
  const bars=new Float32Array(w)
  let max=.0001
  for(let i=0;i<w;i++){
   const end=Math.floor((i+1)*size)
   for(let k=Math.floor(i*size);k<end;k+=skip)bars[i]=Math.max(bars[i],Math.abs(src[k]),Math.abs(other[k]))
   max=Math.max(max,bars[i])
  }
  canvas.fillStyle='#96f6d9'
  for(let i=0;i<w;i++){
   const v=Math.max(1,bars[i]*h*.92/max)
   canvas.fillRect(i,(h-v)/2,1,v)
  }
 }
 async function read(item,revision){
  if(item.file){
   try{
    if(item.file.size>190*1024*1024)throw Error('Choose a smaller recording.')
    const encoded=await item.file.arrayBuffer()
    if(revision!==rev)return
    const decoder=new OfflineAudioContext(2,1,44100)
    const buffer=await decoder.decodeAudioData(encoded)
    if(buffer.duration<.08||buffer.duration>1080)throw Error('Choose a recording between 0.08 seconds and 18 minutes.')
    return Array.from({length:Math.min(2,buffer.numberOfChannels)},(_,i)=>buffer.getChannelData(i))
   }catch(error){if(!item.asset?.pcm?.length)throw error}
  }
  return [item.asset.pcm]
 }
 async function init(ctx){
  if(!ctx.audioWorklet||typeof AudioWorkletNode==='undefined')return false
  if(!sources.has(ctx)){
   const code='const engine='+vinylEngine.toString()+';'+`
    registerProcessor('studio-vinyl',class extends AudioWorkletProcessor{
     constructor(){
      super()
      this.motor=engine(sampleRate,m=>this.port.postMessage(m))
      this.port.onmessage=e=>this.motor.command(e.data)
     }
     process(inputs,outputs){
      const out=outputs[0]
      return this.motor.render(out[0],out[1])
     }
    })`
   sources.set(ctx,(async()=>{
    let url=''
    try{
     url=URL.createObjectURL(new Blob([code],{type:'text/javascript'}))
     await ctx.audioWorklet.addModule(url)
     return true
    }catch{return false}
    finally{if(url)URL.revokeObjectURL(url)}
   })())
  }
  return sources.get(ctx)
 }
 function output(ctx,useWorklet,revision){
  if(useWorklet){
   let node
   try{node=new AudioWorkletNode(ctx,'studio-vinyl',{numberOfInputs:0,numberOfOutputs:1,outputChannelCount:[2]})}
   catch(error){
    if(!ctx.createScriptProcessor)throw error
    sources.set(ctx,Promise.resolve(false))
    return output(ctx,false,revision)
   }
   node.port.onmessage=e=>{if(revision===rev)clock(e.data)}
   node.onprocessorerror=()=>{
    if(revision!==rev)return
    sources.set(ctx,Promise.resolve(false));unload();buttons()
    notify('Record interrupted. Tap to restart.')
   }
   node.connect(bus)
   return {send:m=>node.port.postMessage(m),close:()=>{
    node.port.onmessage=node.onprocessorerror=null
    node.port.postMessage({type:'close'});node.port.close();node.disconnect()
   }}
  }
  // WebKit versions without worklet support still use the identical DSP.
  const motor=vinylEngine(ctx.sampleRate,clock)
  if(!ctx.createScriptProcessor)throw Error('This browser cannot play the turntable.')
  const node=ctx.createScriptProcessor(256,0,2)
  node.onaudioprocess=e=>motor.render(e.outputBuffer.getChannelData(0),e.outputBuffer.getChannelData(1))
  node.connect(bus)
  return {send:motor.command,close:()=>{node.onaudioprocess=null;node.disconnect()}}
 }
 function load(warm=false){
  if(ready||loading||!medium||!available())return
  const revision=rev,item=current
  clearTimeout(preload);preload=0
  deck.setAttribute('aria-busy','true')
  loading=(async()=>{
   const ctx=audio()
   const [channels,ok]=await Promise.all([read(item,revision),init(ctx)])
   if(revision!==rev)return
   if(!available()){unload();buttons();return}
   duration=channels[0].length/44100;previous=''
   // A gesture while the file was decoding sets the needle position only.
   // Replaying delayed angular deltas here would cause a phantom scratch.
   position=clamp(duration*pendingCue+pendingJog,0,duration)
   pendingCue=pendingJog=0
   waveform(channels)
   player=output(ctx,ok,revision)
   send('load',{channels});send('speed',{rate:rate()})
   ready=true;failedWarm=false
   if(position)send('seek',{seconds:position})
   if(power)send('play')
   if(turn)send('down')
   dirty=true;draw()
  })().catch(error=>{
   if(revision!==rev)return
   const wanted=power||turn||pendingCue||pendingJog||!warm
   failedWarm=true;unload();buttons()
   if(wanted)notify(error.name==='EncodingError'?'The turntable needs a decodable audio file.':error.message||'Choose a local recording.')
  }).finally(()=>{
   if(revision===rev){loading=null;deck.removeAttribute('aria-busy')}
  })
 }
 function unload(){
  ++rev;barrier=++serial;clearTimeout(preload);preload=0;player?.close()
  player=loading=arm=turn=null;power=ready=actual=false
  pendingCue=pendingJog=duration=position=velocity=0;previous='';dirty=true
  deck.removeAttribute('aria-busy');deck.classList.remove('lifting')
  waveform(null)
 }
 function select(item){
  const next=item?.file||(item?.asset?.pcm?.length?item.asset.pcm:null)
  current=item
  if(next!==medium){
   const playingHere=audible()
   unload();medium=next;failedWarm=false
   if(playingHere)buttons()
  }
  deck.classList.toggle('empty',!medium)
  disc.title=medium?'Scratch '+item.title+' · Tap to start or stop':'Choose a recording for the turntable'
  disc.setAttribute('aria-label',medium?'Scratch '+item.title:'Choose a record')
  seek.disabled=!medium
  // The project already has decoded audio. Show its cue strip before the
  // first gesture, even when the device has suspended Web Audio.
  if(!hasPeaks&&item?.asset?.pcm?.length)waveform([item.asset.pcm])
  // Do not wake the audio hardware merely because a saved crate was restored.
  if(available()&&medium&&!ready&&!loading&&!preload&&!failedWarm&&window.navigator?.userActivation?.hasBeenActive!==false){
   preload=window.setTimeout(()=>{preload=0;if(available())load(true)},120)
  }
  dirty=true;draw()
 }
 function leave(){
  if(!player&&!loading&&!preload&&!audible()&&!arm)return
  const was=audible()
  leaving=true;unload();buttons();leaving=false
  if(was)modes()
 }
 function stop(){
  if(!audible()&&!arm)return
  arm=turn=null;power=actual=false;velocity=0;deck.classList.remove('lifting');send('stop');buttons()
 }
 function claim(){
  if(!available())return false
  if(!medium){$(page==='rack'?'targetFile':'deckFile').click();return false}
  if(loading||ready){
   try{audio()}catch{notify('Audio is unavailable. Try the record again.');return false}
  }
  if(story)exitStory(false)
  if(page==='rack')stopSniff()
  if(patternPlaying())stopPattern()
  if(audition)stopPreview(false)
  if(playing&&mode!=='rebuild'){stopMain();modes();updateCursors()}
  localAudition.release()
  load()
  return true
 }
 function toggle(){
  if(!available())return
  if(!power&&!claim())return
  power=!power
  send(power?'play':'pause');buttons()
 }
 function cue(fraction){
  if(!medium||!available())return
  if(!ready){
   pendingCue=clamp(fraction,0,1);pendingJog=0
   load();dirty=true;draw();return
  }
  position=duration*clamp(fraction,0,1)
  send('seek',{seconds:position});draw()
 }
 function jog(seconds){
  if(!medium||!available())return
  if(ready)return cue((position+seconds)/duration)
  pendingJog+=seconds
  if(!pendingCue)pendingJog=Math.max(0,pendingJog)
  if(pendingCue===1)pendingJog=Math.min(0,pendingJog)
  load()
 }
 function coords(e,r){
  return {x:(e.clientX-r.left)*2/r.width-1,y:(e.clientY-r.top)*2/r.height-1}
 }
 disc.onpointerdown=e=>{
  if(e.button||turn||arm||!available()||!medium)return
  e.preventDefault()
  if(!claim())return
  const r=disc.getBoundingClientRect(),t=e.timeStamp
  if(!r.width||!r.height)return
  try{disc.setPointerCapture(e.pointerId)}catch{return}
  turn={id:e.pointerId,r,point:coords(e,r),t,start:t,x:e.clientX,y:e.clientY,moved:false,threshold:e.pointerType==='touch'?4:2}
  send('down');buttons()
 }
 function move(e){
  const t=turn
  if(!t||t.id!==e.pointerId)return
  const list=e.getCoalescedEvents?.()
  const points=list?.length?list:[e]
  if(!t.moved&&!points.some(q=>Math.hypot(t.x-q.clientX,t.y-q.clientY)>=t.threshold))return
  t.moved=true
  // A short back-and-forth stroke can start and finish inside a single
  // display frame. Preserve those reversals even if the net travel is zero.
  let delta=0,last=t.t
  function push(){
   if(!delta)return
   if(!ready)jog(delta)
   else send('turn',{delta,dt:Math.max(.0005,(last-t.t)/1000)})
   t.t=last;delta=0
  }
  for(const q of points){
   const next=coords(q,t.r)
   const step=turnDistance(t.point.x,t.point.y,next.x,next.y)
   if(step*delta<0||last-t.t>=4)push()
   delta+=step
   last=q.timeStamp??e.timeStamp
   t.point=next
  }
  push()
 }
 disc.onpointermove=move
 function release(e,cancel=false){
  if(arm&&(!e||arm.id===e.pointerId)){arm=null;deck.classList.remove('lifting')}
  const t=turn
  if(!t||e&&t.id!==e.pointerId)return
  turn=null
  if(!cancel&&!t.moved&&e.timeStamp-t.start<245){
   power=!power;send(power?'play':'pause')
  }
  send('up');buttons()
 }
 disc.onpointerup=e=>{move(e);release(e)}
 disc.onlostpointercapture=disc.onpointercancel=e=>release(e,true)
 disc.onclick=e=>{if(!medium||e.detail===0)toggle()}
 const stylus=deck.querySelector('.headshell')
 stylus.onpointerdown=e=>{
  if(e.button||!medium||arm||turn||!available())return
  e.preventDefault()
  load()
  const r=deck.getBoundingClientRect()
  if(!r.width||!r.height)return
  try{stylus.setPointerCapture(e.pointerId)}catch{return}
  arm={id:e.pointerId,r,angle:gripAngle(e,r),part:cuePart()}
  deck.classList.add('lifting')
 }
 stylus.onpointermove=e=>{
  if(!arm||arm.id!==e.pointerId)return
  cue(arm.part+(gripAngle(e,arm.r)-arm.angle)/armSweep)
 }
 stylus.onpointerup=stylus.onpointercancel=stylus.onlostpointercapture=e=>release(e,true)
 // A Sniff repaint can detach and reattach the shared deck while a finger
 // is down. The browser may then deliver the release to the document.
 for(const event of ['pointerup','pointercancel','lostpointercapture']){
  document.addEventListener(event,e=>{if(turn||arm)release(e,true)})
 }
 window.addEventListener('blur',()=>release(null,true))
 document.addEventListener('visibilitychange',()=>{if(document.hidden)release(null,true)})
 start.onclick=toggle
 seek.oninput=()=>cue(+seek.value/1000)
 rpm.onclick=()=>{
  slow=!slow
  rpm.setAttribute('aria-pressed',String(!slow))
  rpm.title=slow?'Switch to 45 rpm':'Switch to 33⅓ rpm'
  send('speed',{rate:rate()})
 }
 pitch.oninput=()=>{
  clearTimeout(tuning)
  tuning=window.setTimeout(()=>{tuning=0;dirty=true},1100)
  pitch.setAttribute('aria-valuetext',pitch.value+' percent')
  send('speed',{rate:rate()});draw()
 }
 pitch.ondblclick=()=>{pitch.value='0';pitch.oninput()}
 deck.onkeydown=e=>{
  if(e.ctrlKey||e.altKey||e.metaKey)return
  if(e.code==='Space'&&e.target!==rpm){
   e.preventDefault()
   if(!e.repeat)toggle()
  }else if(e.target===disc&&(e.key==='ArrowLeft'||e.key==='ArrowRight'||e.key==='Home'||e.key==='End')){
   e.preventDefault()
   if(e.key==='Home'||e.key==='End')cue(e.key==='Home'?0:1)
   else jog((e.key==='ArrowLeft'?-1:1)*(e.shiftKey?5:.1))
  }
 }
 $('deckFile').onchange=e=>{
  const files=Array.from(e.target.files) as File[]
  e.target.value=''
  if(files.length)receiveStudioFiles(files,'crate')
 }
 return {stop,select,leave,draw,toggle,get active(){return audible()},get on(){return power}}
})()
