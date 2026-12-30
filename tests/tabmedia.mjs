import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'

const studioCode=stripTypeScriptTypes(readFileSync(new URL('../src/tabmedia.ts',import.meta.url),'utf8'))
const openEngine=new Function('navigator','AudioContext','AudioWorkletNode','MediaRecorder','window','URL',studioCode+'\nreturn openTabCapture')

function fixture({audio=true,display='browser',worklet=true,failVideo=false,delayed=false,video=true}={}){
 const rate=44100,win=new EventTarget(),tracks=[],state={tracks,win,recorders:0,contexts:0,modules:0}
 class Track extends EventTarget{
  constructor(kind){super();this.kind=kind;this.readyState='live';this.label='Synthetic listening tab';tracks.push(this)}
  stop(){this.readyState='ended'}
  end(){this.stop();this.dispatchEvent(new Event('ended'))}
  getSettings(){return {displaySurface:display}}
  getCaptureHandle(){return {handle:'the-studio'}}
 }
 const picture=new Track('video'),sound=audio?new Track('audio'):null
 const stream={getTracks:()=>tracks,getVideoTracks:()=>[picture],getAudioTracks:()=>sound?[sound]:[]}
 const navigator={mediaDevices:{
  getDisplayMedia(opts){
   state.constraints=opts
   return delayed?new Promise(resolve=>{state.choose=()=>resolve(stream)}):Promise.resolve(stream)
  },
  getUserMedia(){assert.fail('No microphone access is required')}
 }}
 const URL={createObjectURL(blob){state.module=blob;return 'test:processor'},revokeObjectURL(){state.module=null}}
 class FakeProcessor{
  constructor(){this.port={postMessage:message=>state.port.onmessage({data:message})}}
 }
 class Node{
  connect(){}disconnect(){}
 }
 class WorkletNode extends Node{
  constructor(){
   super()
   state.port=this.port={postMessage:data=>state.processor.port.onmessage({data}),close:()=>{state.portClosed=true}}
   state.processor=new state.Processor()
  }
 }
 class Context{
  constructor({sampleRate}){
   this.sampleRate=sampleRate
   this.state='running'
   this.destination={}
   state.contexts++
   if(worklet)this.audioWorklet={addModule:async()=>{
    state.modules++
    const code=await state.module.text()
    new Function('registerProcessor','AudioWorkletProcessor','sampleRate',code)((name,klass)=>{state.Processor=klass},FakeProcessor,rate)
   }}
  }
  createScriptProcessor(){state.fallback=new Node();return state.fallback}
  createMediaStreamSource(selected){assert.equal(selected,stream);return new Node()}
  async resume(){}
  async close(){this.state='closed';state.contexts--}
 }
 class Recorder{
  static isTypeSupported(type){return type.startsWith('video/webm')}
  state='inactive'
  constructor(selected,opts){
   assert.equal(selected,stream)
   state.recorders++;state.recorder=this;this.mimeType=opts.mimeType
  }
  start(){this.state='recording';state.videoStarted=true}
  stop(){
   this.state='inactive'
   queueMicrotask(()=>{
    if(failVideo)this.onerror()
    else this.ondataavailable({data:new Blob(['video-data'])})
    this.onstop()
   })
  }
 }
 state.feed=(length,a=.25,b=.75)=>{
  while(length>0){
   const n=Math.min(length,128)
   const input=[new Float32Array(n).fill(a),new Float32Array(n).fill(b)],silent=new Float32Array(n)
   if(state.processor)state.processor.process([input],[[silent]])
   else state.fallback.onaudioprocess({inputBuffer:{length:n,numberOfChannels:2,getChannelData:i=>input[i]},outputBuffer:{getChannelData:()=>silent}})
   assert.ok(silent.every(v=>v===0),'capture must not echo to the output')
   length-=n
  }
 }
 state.done=()=>{
  assert.ok(tracks.every(t=>t.readyState==='ended'))
  assert.equal(state.contexts,0)
  if(state.processor)assert.ok(state.portClosed)
 }
 state.open=openEngine(navigator,Context,WorkletNode,video?Recorder:undefined,win,URL)
 return state
}

for(const worklet of [true,false]){
 test('Tab capture gates PCM to the take and preserves a partial final block · '+(worklet?'worklet':'fallback'),async()=>{
  const h=fixture({worklet}),meters=[]
  const tab=await h.open({onMeter:(x,elapsed)=>meters.push([x,elapsed])})
  assert.equal(h.constraints.selfBrowserSurface,'exclude')
  assert.equal(h.constraints.surfaceSwitching,'exclude')
  assert.equal(h.constraints.systemAudio,'exclude')
  assert.equal(h.recorders,0)
  assert.equal(h.modules,Number(worklet))
  assert.equal(tab.handle,'the-studio')
  assert.equal(tab.label,'Synthetic listening tab')
  h.feed(4410,1,1)
  assert.equal(tab.seconds,0)
  assert.deepEqual(meters.at(-1),[1,0])
  tab.start()
  assert.equal(tab.recording,true)
  assert.throws(()=>tab.start())
  h.feed(4410)
  assert.equal(meters.at(-1)[0],.5)
  const pending=tab.stop()
  assert.equal(tab.recording,false)
  assert.equal(tab.stop(),pending)
  const take=await pending
  assert.equal(take.reason,'stopped')
  assert.equal(take.pcm.length,4410)
  assert.equal(tab.seconds,.1)
  assert.ok(take.pcm.every(v=>v===.5))
  assert.equal(take.video,undefined)
  h.done()
 })
}
test('Limit is sample exact and completion fires once with an optional matching video',async()=>{
 const h=fixture()
 let calls=0
 const tab=await h.open({preferCurrentTab:true,video:true,maxSeconds:.11,onEnd:()=>calls++})
 assert.equal(h.constraints.selfBrowserSurface,'include')
 assert.equal(h.constraints.preferCurrentTab,true)
 assert.equal(h.videoStarted,undefined)
 assert.equal(tab.video,true)
 tab.start()
 assert.equal(h.videoStarted,true)
 h.feed(4900)
 const take=await tab.stop()
 assert.equal(take.reason,'limit')
 assert.equal(take.pcm.length,4851)
 assert.equal(calls,1)
 assert.equal(take.video.type,'video/webm')
 assert.equal(await take.video.text(),'video-data')
 h.done()
})
test('A final video event can arrive after the browser marks the video recorder inactive',async()=>{
 const h=fixture(),tab=await h.open({video:true})
 tab.start();h.feed(5000)
 h.recorder.stop()
 h.tracks[0].end()
 const take=await tab.stop()
 assert.equal(take.reason,'ended')
 assert.equal(await take.video.text(),'video-data')
 h.done()
})
test('Browser share ending finalizes once and video failure does not discard sound',async()=>{
 for(const options of [{failVideo:true},{video:false}]){
  let count=0
  const h=fixture(options),tab=await h.open({video:true,onEnd:()=>count++})
  tab.start();h.feed(7800)
  h.tracks[0].end();h.tracks[1].end()
  const take=await tab.stop()
  assert.equal(take.reason,'ended')
  assert.equal(take.video,undefined)
  assert.equal(take.pcm.length,7800)
  assert.equal(count,1)
  h.done()
 }
})
test('Screens, windows and a tab without audio are refused and released before recording',async()=>{
 for(const opts of [{display:'monitor'},{display:'window'},{audio:false}]){
  const h=fixture(opts)
  await assert.rejects(h.open({video:true}),/tab/)
  assert.equal(h.recorders,0)
  h.done()
 }
})
test('Cancel, page exit and abort all release sharing without returning a partial recording',async()=>{
 for(const reason of ['cancel','pagehide','signal','pending']){
  const h=fixture({delayed:reason==='pending'}),controller=new AbortController()
  const pending=h.open({video:true,signal:controller.signal})
  if(reason==='pending'){
   controller.abort()
   h.choose()
   await assert.rejects(pending,{name:'AbortError'})
  }else{
   const tab=await pending
   tab.start();h.feed(8000)
   if(reason==='cancel')tab.cancel()
   else if(reason==='pagehide')h.win.dispatchEvent(new Event('pagehide'))
   else controller.abort()
   await assert.rejects(tab.stop(),{name:'AbortError'})
  }
  h.done()
 }
})
test('Empty or silent takes cannot enter the studio as successful samples',async()=>{
 for(const length of [0,2048,5100]){
  const h=fixture(),tab=await h.open()
  tab.start();h.feed(length,0,0)
  await assert.rejects(tab.stop(),length<3528?/too short/:/No sound/)
  h.done()
 }
})
