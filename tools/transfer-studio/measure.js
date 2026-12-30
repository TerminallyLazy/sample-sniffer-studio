'use strict'

// Web Audio has already decoded the entire file at the engine's native
// 11,025 Hz. Mix the channels in the worker, with no audio output device.
function measureRecording(engine,channels,rate){
 const length=channels[0].length
 const ptr=engine.audio_buffer(length)
 const pcm=new Int16Array(engine.memory.buffer,ptr,length)
 const left=channels[0],right=channels[1]||left
 for(let index=0;index<length;index++){
  const value=(left[index]+right[index])*.5
  pcm[index]=Math.round(Math.max(-1,Math.min(1,value))*32767)
 }
 const landmarks=makeLandmarks(pcm,rate)
 const frames=engine.measure(rate)
 const words=rejectSilence(new Uint32Array(engine.memory.buffer,engine.measured_words(),frames).slice())
 return {words,landmarks}
}

function rejectSilence(words){
 if(!words.some(word=>word!==words[0]))throw Error('No distinct sound in the recording.')
 return words
}

// One fingerprint step is 1365 / 11025 seconds, so 26 seconds advance
// exactly 210 steps at every supported input rate. Each 30-second window
// leaves four seconds of overlap for the analysis delay and the resampler.
// Discard duplicate frames at the start of the next window. Even at 96 kHz
// stereo the largest file slice is under 11 MiB, independent of duration.
async function measureWave(engine,file,{rate,samples,offset,block,seconds},progress){
 const expected=Math.floor((seconds*11025-engine.delay())/1365)
 const words=new Uint32Array(expected+1)
 const stream=createLandmarks(11025)
 const resample=landmarkResampler(rate)
 let written=0,first=0
 for(let start=0;start<samples;start+=26*rate){
  const end=Math.min(samples,start+30*rate)
  const buffer=await file.slice(offset+start*block,offset+end*block).arrayBuffer()
  if(buffer.byteLength!==(end-start)*block)throw Error('The WAV file ended early.')
  const input=new DataView(buffer)
  const ptr=engine.audio_buffer(end-start)
  const pcm=new Int16Array(engine.memory.buffer,ptr,end-start)
  for(let i=0,j=0;i<pcm.length;i++,j+=block){
   const left=input.getInt16(j,true)
   pcm[i]=block===2?left:(left+input.getInt16(j+2,true))*.5
  }
  // Split each four-second overlap in half. This gives the filter real
  // samples on both sides of every internal boundary without double-counting.
  const from=start?2*11025:0
  const until=end===samples?Math.round(pcm.length*11025/rate):28*11025
  stream.push(resample(pcm,from,until))
  const count=engine.measure(rate)
  const frame=new Uint32Array(engine.memory.buffer,engine.measured_words(),count)
  const overlap=written-first
  if(overlap<0||overlap>count||first+count>words.length)throw Error('Incomplete WAV measurement.')
  words.set(frame.subarray(overlap),written)
  written=first+count
  progress(end/samples)
  if(end===samples)break
  first+=210
 }
 if(Math.abs(expected-written)>1)throw Error('Incomplete WAV measurement.')
 return {words:rejectSilence(words.slice(0,written)),landmarks:stream.finish()}
}

let engine
self.onmessage=async({data})=>{
 try{
  if(data.binary){
   engine=new WebAssembly.Instance(new WebAssembly.Module(data.binary)).exports
   self.postMessage({ready:true})
   return
  }
  const result=data.wave?
   await measureWave(engine,data.file,data.wave,through=>self.postMessage({through})):
   measureRecording(engine,data.channels,data.rate)
  self.postMessage(result,[result.words.buffer])
 }catch(error){
  self.postMessage({error:error.message})
 }
}
