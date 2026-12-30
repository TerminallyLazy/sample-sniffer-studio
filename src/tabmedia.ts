// The picker is always opened by a user gesture. Meter the chosen tab until
// Start, and keep the PCM path independent of the optional video encoder.
type TabCaptureOptions={
 preferCurrentTab?:boolean,video?:boolean,maxSeconds?:number,signal?:AbortSignal,
 onMeter?:(level:number,seconds:number)=>void,onEnd?:()=>void
}
type TabTake={pcm:Float32Array,video?:File,reason:string}

// This same processor runs on the audio thread or on the compatibility path.
// Only peak values leave the processor while it is armed, before Start.
function tabPCMProcessor(send,rate){
 let active=false,done=false,remaining=0,peak=0,ticks=0,frames=0
 let block=new Float32Array(4096),used=0
 function flush(){
  if(!used)return
  const pcm=used===block.length?block:block.slice(0,used)
  block=new Float32Array(4096);used=0
  send({pcm},[pcm.buffer])
 }
 function finish(reason){
  if(done)return
  done=true;flush();send({reason,frames})
 }
 function command(message){
  if(message.type==='stop')finish('stopped')
  if(message.type==='start'&&!active&&!done){
   active=true;remaining=message.frames;peak=ticks=0
  }
 }
 function process(channels,size){
  if(done)return false
  const count=channels.length
  for(let i=0;i<size;i++){
   let x=0
   for(let j=0;j<count;j++)x+=channels[j][i]
   x=count?x/count:0
   if(!Number.isFinite(x))x=0
   peak=Math.max(peak,Math.abs(x))
   if(active){
    block[used++]=x;frames++
    if(used===block.length)flush()
    if(!--remaining){finish('limit');return false}
   }
   if(++ticks>=rate/30){send({peak,frames});ticks=peak=0}
  }
  return true
 }
 return {command,process}
}

async function tabAudioTap(context,receive){
 if(context.audioWorklet&&typeof AudioWorkletNode!=='undefined'){
  let url=''
  try{
   const code=`const makeProcessor=${tabPCMProcessor.toString()};
    registerProcessor('studio-tab',class extends AudioWorkletProcessor{
     constructor(){
      super()
      this.tap=makeProcessor((packet,transfer)=>this.port.postMessage(packet,transfer||[]),sampleRate)
      this.port.onmessage=event=>this.tap.command(event.data)
     }
     process(inputs,outputs){
      return this.tap.process(inputs[0],outputs[0][0].length)
     }
    })`
   url=URL.createObjectURL(new Blob([code],{type:'text/javascript'}))
   await context.audioWorklet.addModule(url)
   const node=new AudioWorkletNode(context,'studio-tab',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[1]})
   node.port.onmessage=e=>receive(e.data)
   node.onprocessorerror=()=>receive({reason:'interrupted'})
   return {node,command:msg=>node.port.postMessage(msg),close:()=>{node.onprocessorerror=null;node.port.close()}}
  }catch(err){
   if(!context.createScriptProcessor)throw err
  }finally{if(url)URL.revokeObjectURL(url)}
 }
 const node=context.createScriptProcessor(1024,2,1)
 const tap=tabPCMProcessor(receive,context.sampleRate)
 node.onaudioprocess=e=>{
  const input=e.inputBuffer
  const channels=Array.from({length:input.numberOfChannels},(_,i)=>input.getChannelData(i))
  tap.process(channels,input.length)
  e.outputBuffer.getChannelData(0).fill(0)
 }
 return {node,command:tap.command,close:()=>{node.onaudioprocess=null}}
}

function tabVideoRecorder(stream){
 if(typeof MediaRecorder==='undefined')return
 for(const mimeType of ['video/webm;codecs=vp8,opus','video/webm','video/mp4']){
  try{
   if(!MediaRecorder.isTypeSupported(mimeType))continue
   return new MediaRecorder(stream,{mimeType,videoBitsPerSecond:600000,audioBitsPerSecond:128000})
  }catch{}
 }
}

async function openTabCapture(options:TabCaptureOptions={}){
 const {signal,onMeter,onEnd,preferCurrentTab=false}=options
 const limit=options.maxSeconds??1080
 if(!Number.isFinite(limit)||limit<.08||limit>1080)throw Error('Choose a capture between 80 ms and 18 minutes.')
 const canceled=()=>new DOMException('Tab capture canceled.','AbortError')
 if(signal?.aborted)throw canceled()
 if(!navigator.mediaDevices?.getDisplayMedia||typeof AudioContext==='undefined')throw Error('Open Sample Sniffer in desktop Chrome or Edge to share tab audio.')
 const ctx=new AudioContext({sampleRate:44100,latencyHint:'interactive'})
 const rate=ctx.sampleRate
 let stream:MediaStream,source,tap,recorder:MediaRecorder|undefined
 let state='arming',frames=0,peak=0,blocks:Float32Array[]=[]
 let result:Promise<TabTake>|undefined,aborted=false,tapEnded=false
 let drainSound=()=>{},drainVideo=()=>{},videoBytes=0,videoParts:Blob[]=[]
 let videoStarted=false,videoEnded=false
 function stopSharing(){
  for(const t of stream?.getTracks()||[]){
   t.removeEventListener('ended',ended)
   t.stop()
  }
 }
 function close(){
  signal?.removeEventListener('abort',cancel)
  window.removeEventListener('pagehide',cancel)
  stopSharing()
  source?.disconnect()
  tap?.node.disconnect();tap?.close()
  if(ctx.state!=='closed')void ctx.close().catch(()=>{})
 }
 function dropVideo(){
  const r=recorder
  recorder=undefined;videoParts=[]
  if(r&&r.state!=='inactive')try{r.stop()}catch{}
  drainVideo()
 }
 function cancel(){
  if(aborted||state==='closed')return
  aborted=true;state='closed';blocks=[]
  dropVideo();drainSound();close()
 }
 function ended(){if(state==='ready'||state==='recording')void finish('ended',true)}
 function receive(packet){
  if(aborted||state==='closed')return
  if(packet.pcm){
   blocks.push(packet.pcm)
   for(const x of packet.pcm)peak=Math.max(peak,Math.abs(x))
  }
  if(packet.frames!==undefined)frames=packet.frames
  if(packet.peak!==undefined&&(state==='ready'||state==='recording'))onMeter?.(Math.min(packet.peak,1),frames/rate)
  if(packet.reason){
   tapEnded=true;drainSound()
   if(state==='recording'||state==='ready')void finish(packet.reason,true)
  }
 }
 function start(){
  if(state!=='ready'||aborted||ctx.state!=='running')throw Error('Share a playing browser tab again.')
  state='recording'
  // One finalized WebM lets Chrome write its seek table for timed stills.
  if(recorder)try{recorder.start();videoStarted=true}catch{dropVideo()}
  tap.command({type:'start',frames:Math.round(limit*rate)})
 }
 function finish(reason='stopped',automatic=false):Promise<TabTake>{
  if(result)return result
  if(aborted)return Promise.reject(canceled())
  state='finishing'
  const audioDone=new Promise<void>(resolve=>{
   if(tapEnded)return resolve()
   const timeout=setTimeout(resolve,500)
   drainSound=()=>{clearTimeout(timeout);resolve()}
   try{tap.command({type:'stop'})}catch{drainSound()}
  })
  const movieDone=new Promise<void>(resolve=>{
   if(!recorder||!videoStarted||videoEnded)return resolve()
   const timeout=setTimeout(()=>dropVideo(),3000)
   drainVideo=()=>{clearTimeout(timeout);resolve()}
   // Chrome can set state to inactive on share end before the last data event.
   if(recorder.state!=='inactive')try{recorder.stop()}catch{dropVideo()}
  })
  stopSharing()
  result=Promise.all([audioDone,movieDone]).then(()=>{
   if(aborted)throw canceled()
   frames=blocks.reduce((n,b)=>n+b.length,0)
   if(frames<Math.ceil(.08*rate))throw Error('The take was too short. Start sampling while the track is playing.')
   if(peak<.00001)throw Error('No sound reached the sampler. Check the player volume and share the tab with audio enabled.')
   const pcm=new Float32Array(frames)
   let offset=0
   for(const b of blocks){pcm.set(b,offset);offset+=b.length}
   const take:TabTake={pcm,reason}
   if(recorder&&videoParts.length){
    const type=recorder.mimeType.split(';')[0]
    take.video=new File(videoParts,'Tab take.'+(type==='video/mp4'?'mp4':'webm'),{type})
   }
   return take
  }).finally(()=>{blocks=[];videoParts=[];state='closed';close()})
  // The natural end can fire before the caller has had a chance to await stop().
  if(automatic){result.catch(()=>{});queueMicrotask(()=>{if(!aborted)onEnd?.()})}
  return result
 }
 signal?.addEventListener('abort',cancel,{once:true})
 window.addEventListener('pagehide',cancel,{once:true})
 try{
  const ready=ctx.resume().catch(()=>{})
  stream=await navigator.mediaDevices.getDisplayMedia({
   video:{displaySurface:'browser',width:{ideal:960,max:1280},frameRate:{ideal:10,max:15}},
   audio:{suppressLocalAudioPlayback:false,restrictOwnAudio:false,echoCancellation:false,noiseSuppression:false,autoGainControl:false},
   preferCurrentTab,selfBrowserSurface:preferCurrentTab?'include':'exclude',
   monitorTypeSurfaces:'exclude',surfaceSwitching:'exclude',systemAudio:'exclude'
  } as any)
  if(aborted){stopSharing();throw canceled()}
  const screenTrack=stream.getVideoTracks()[0]
  if(screenTrack?.getSettings().displaySurface!=='browser')throw Error('Select a browser tab in the sharing window. Windows and screens cannot be sampled.')
  if(!stream.getAudioTracks().length)throw Error('Select the tab and turn on “Also share tab audio” in the sharing window.')
  let timer
  try{await Promise.race([ready,new Promise(resolve=>{timer=setTimeout(resolve,2500)})])}
  finally{clearTimeout(timer)}
  if(aborted)throw canceled()
  if(ctx.state!=='running'||rate!==44100)throw Error('Could not start the 44.1 kHz audio sampler. Try desktop Chrome or Edge.')
  source=ctx.createMediaStreamSource(stream)
  tap=await tabAudioTap(ctx,receive)
  if(aborted){tap.close();throw canceled()}
  if(stream.getTracks().some(t=>t.readyState==='ended'))throw Error('Tab sharing stopped before the sampler opened.')
  if(options.video===true){
   recorder=tabVideoRecorder(stream)
   if(recorder){
    recorder.ondataavailable=e=>{
     if(!recorder||!e.data.size||state==='closed')return
     videoBytes+=e.data.size
     if(videoBytes>180*1024*1024)dropVideo()
     else videoParts.push(e.data)
    }
    recorder.onerror=dropVideo
    recorder.onstop=()=>{videoEnded=true;drainVideo()}
   }
  }
  for(const t of stream.getTracks())t.addEventListener('ended',ended)
  // The processor never copies the signal to its output. This prevents a
  // second monitor path and feedback when the player is in this tab.
  source.connect(tap.node);tap.node.connect(ctx.destination)
  state='ready'
  let handle=''
  try{handle=(screenTrack as any).getCaptureHandle?.()?.handle||''}catch{}
  return {start,stop:()=>finish(),cancel,handle,label:screenTrack.label||'',get seconds(){return frames/rate},
   get recording(){return state==='recording'},get video(){return !!recorder}}
 }catch(err){
  const wasCanceled=aborted
  cancel()
  if(wasCanceled)throw canceled()
  if(err.name==='NotAllowedError')throw Error('Tab sharing was declined. Choose the track’s browser tab and include tab audio to sample it.')
  throw err
 }
}
