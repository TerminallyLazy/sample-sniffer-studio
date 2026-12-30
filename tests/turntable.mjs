import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'

const read=f=>readFileSync(new URL('../src/'+f,import.meta.url),'utf8')
const source=read('state.ts')
const state=stripTypeScriptTypes(source.slice(source.indexOf('const clamp='),source.indexOf('const id=')))
const open=new Function('$','window','document','test','AudioWorkletNode','OfflineAudioContext','URL',[
 state,read('vinyl.js'),`
 const clearTimeout=window.clearTimeout
 const {bus,dialog,cratePanel,reduced}=test
 let {page,busy,playing,pattern,mode,story,audition}=test
 const recordDeckVisible=()=>test.shown
 const audio=()=>test.ctx,notify=msg=>test.notifications.push(msg),svg=t=>t
 const modes=()=>{},updateCursors=()=>{}
 const exitStory=()=>{story=false},stopSniff=()=>{test.stoppedSniff=true},patternPlaying=()=>pattern
 const stopMain=()=>{playing=false},stopPattern=()=>{pattern=false},stopPreview=()=>{audition=false}
 const localAudition={release(){test.released=true}},receiveStudioFiles=(files,role)=>{test.files={files,role}}
 `,stripTypeScriptTypes(read('turntable.ts')),`
 return {phono,transport:()=>({playing,story,pattern,audition})}
 `
].join('\n'))

// Use the actual worklet source and fallback callbacks with a manual output
// clock. All media stays in memory as short stereo calibration signals.
const settle=()=>new Promise(r=>setImmediate(r))
const tone=(n=2,f=401)=>Float32Array.from({length:n*44100},(_,i)=>Math.sin(i*2*Math.PI*f/44100)*.08)
const record=()=>({title:'Calibration',asset:{pcm:tone()}})
const file=task=>({title:'Stereo',file:{arrayBuffer:task}})
const ptr=(x,y,t=0,pointerId=2)=>({clientX:x,clientY:y,timeStamp:t,pointerId,button:0,preventDefault(){}})
// Normalized positions on the neutral Blender render, around the gimbal.
const grip=(angle,x=.614589,y=.714315)=>{
 const a=angle*Math.PI/180,dx=x-.856,dy=y-.217
 return ptr(200*(.856+dx*Math.cos(a)-dy*Math.sin(a)),200*(.217+dx*Math.sin(a)+dy*Math.cos(a)))
}
function setup(options={}){
 const timers=new Map(),nodes=[],els={},win=new EventTarget(),doc=new EventTarget()
 const s={page:'studio',mode:'target',shown:true,playing:false,story:false,audition:false,pattern:false,
   reduced:{matches:false},dialog:{},cratePanel:{},bus:{},notifications:[],...options}
 let i=0,blob,Processor
 const $=id=>{
  const flags=new Set()
  return els[id]??={id,value:'0',width:200,height:200,attrs:{},style:{setProperty(k,v){this[k]=v}},
   setAttribute(k,v){this.attrs[k]=v},removeAttribute(k){delete this.attrs[k]},
   classList:Object.assign(flags,{toggle(k,on){on?flags.add(k):flags.delete(k)},remove:k=>flags.delete(k)}),
   getBoundingClientRect:()=>({left:0,top:0,width:200,height:200}),setPointerCapture(k){this.pointer=k},
   getContext:()=>({clearRect(){},fillRect(){}}),querySelector:$,click(){this.clicked=true}}
 }
 win.setTimeout=fn=>{timers.set(++i,fn);return i}
 win.clearTimeout=k=>timers.delete(k)
 class AudioNode{
  constructor(){nodes.push(this)}
  connect(target){this.target=target}
  disconnect(){this.target=null}
 }
 class WorkletNode extends AudioNode{
  constructor(){
   if(s.fail==='node')throw Error('Inactive worklet')
   super()
   this.sent=[]
   this.port={postMessage:data=>{this.sent.push(data);this.worklet.port.onmessage({data})},close:()=>{this.closed=true}}
   this.worklet=new Processor()
   this.worklet.port.postMessage=data=>this.port.onmessage({data})
  }
 }
 class Decoder{
  async decodeAudioData(channels){
   return {duration:channels[0].length/44100,numberOfChannels:channels.length,getChannelData:n=>channels[n]}
  }
 }
 const urls={createObjectURL(b){blob=b;return 'local:vinyl'},revokeObjectURL(){blob=null}}
 s.ctx={sampleRate:48000,createScriptProcessor:()=>new AudioNode()}
 if(!s.fallback)s.ctx.audioWorklet={async addModule(){
  if(s.fail==='load')throw Error('Module unavailable')
  const payload=await blob.text()
  const ProcessorBase=class{constructor(){this.port={}}}
  Function('registerProcessor','AudioWorkletProcessor','sampleRate',payload)((name,p)=>{Processor=p},ProcessorBase,48000)
 }}
 const {phono,transport}=open($,win,doc,s,WorkletNode,Decoder,urls)
 const press=(key,opts={})=>{
  const e={key,code:key===' '?'Space':key,target:els.platter,preventDefault(){this.handled=true},...opts}
  els.deck.onkeydown(e)
  return !!e.handled
 }
 const cue=v=>{els.deckCue.value=String(v);els.deckCue.oninput()}
 const tick=(frames=128)=>{
  const n=nodes.at(-1)
  const result=[new Float32Array(frames),new Float32Array(frames)]
  if(n.worklet)n.worklet.process([], [result])
  else n.onaudioprocess({outputBuffer:{getChannelData:i=>result[i]}})
  phono.draw()
  return result
 }
 const flush=async()=>{for(const [k,fn] of [...timers]){timers.delete(k);fn()}await settle()}
 return {s,els,$,win,doc,nodes,phono,transport,press,tick,cue,flush}
}

test('The empty deck opens the appropriate chooser and ignores unavailable or unplayable sleeves',async()=>{
 for(const page of ['studio','rack']){
  const {phono,els,$,flush,nodes,s}=setup({page})
  phono.select({title:'Unavailable',link:{},asset:{pcm:new Float32Array(0)}})
  assert.equal(els.deckCue.disabled,true)
  phono.toggle()
  assert.ok($(page==='rack'?'targetFile':'deckFile').clicked)
  assert.equal(phono.active,false)
  s.shown=false
  phono.select(record());phono.toggle();await flush()
  assert.equal(nodes.length,0)
 }
})

test('Only the visible, settled selection is decoded, including after rapid sleeve changes',async()=>{
 const {s,phono,nodes,flush}=setup()
 let reads=0
 const next=file(async()=>{reads++;return [tone()]})
 phono.select(next);phono.select(record());await flush()
 assert.equal(reads,0)
 phono.select(next);s.shown=false;await flush()
 assert.equal(reads,0)
 s.shown=true;phono.select(next);phono.select(next);await flush()
 assert.equal(reads,1)
 assert.equal(nodes[0].target,null)
 assert.equal(nodes.at(-1).target,s.bus)
 assert.equal(phono.active,false)
})

for(const branch of ['worklet','fallback','load','node']){
 test('The selected sleeve reaches the master in stereo via '+branch,async()=>{
  const {s,nodes,phono,transport,tick,els}=setup({playing:true,mode:'rebuild',fallback:branch==='fallback',fail:branch})
  const channels=[tone(),tone(2,670)]
  phono.select(file(async()=>channels))
  phono.toggle();await settle()
  const node=nodes[0]
  assert.equal(node.target,s.bus)
  assert.equal(!!node.worklet,branch==='worklet')
  assert.equal(transport().playing,true)
  const [a,b]=tick(4800)
  assert.ok(a.some(x=>Math.abs(x)>.01)&&b.some(x=>Math.abs(x)>.01))
  assert.ok(b.some((x,i)=>Math.abs(a[i]-x)>.02))
  assert.equal(els.deckStart.attrs['aria-pressed'],'true')
  phono.leave()
  assert.equal(phono.active,false)
  assert.equal(node.target,null)
  if(node.worklet)assert.equal(node.closed,true)
  else assert.equal(node.onaudioprocess,null)
  assert.equal(channels[0].length,88200)
 })
}

test('Sniff hands off comparisons, target and pattern playback to the shared record deck',async()=>{
 const {s,els,phono,transport,tick}=setup({page:'rack',playing:true,audition:true,pattern:true})
 phono.select(record());els.deckStart.onclick();await settle();tick(4800)
 assert.equal(phono.on,true)
 assert.ok(s.stoppedSniff&&s.released)
 assert.deepEqual(transport(),{playing:false,pattern:false,audition:false,story:false})
 assert.ok(Number(els.deckCue.value)>0)
 phono.stop()
 assert.equal(phono.on,false)
})

test('A cue, jog and quick scratch during decode place the needle silently at the final position',async()=>{
 const h=setup(),{phono,els:{platter,deck,deckCue},tick,nodes}=h
 const source=Promise.withResolvers()
 phono.select(file(()=>source.promise));h.cue(340);h.cue(500)
 assert.equal(deckCue.value,'500')
 assert.equal(deck.attrs['aria-busy'],'true')
 assert.ok(h.press('ArrowRight'))
 platter.onpointerdown(ptr(100,20))
 platter.onpointermove(ptr(180,100,35))
 platter.onpointerup(ptr(180,100,40))
 source.resolve([tone()]);await settle()
 assert.equal(deck.attrs['aria-busy'],undefined)
 assert.equal(nodes[0].sent.at(-1).type,'seek')
 assert.ok(Math.abs(nodes[0].sent.at(-1).seconds-1.55)<1e-6)
 assert.equal(deckCue.value,'775')
 assert.ok(tick(512)[0].every(x=>x===0))
 assert.equal(phono.active,false)
})

test('No delayed scratch plays under a stationary hand when the decoder finishes',async()=>{
 const {phono,els:{platter},tick,nodes}=setup()
 const source=Promise.withResolvers()
 phono.select(file(()=>source.promise))
 platter.onpointerdown(ptr(100,20));platter.onpointermove(ptr(180,100,20))
 source.resolve([tone()]);await settle()
 assert.deepEqual(nodes[0].sent.slice(-2).map(m=>m.type),['seek','down'])
 assert.ok(tick(4800)[0].every(x=>x===0))
 platter.onpointermove(ptr(100,180,120))
 assert.ok(tick(1024)[0].some(x=>Math.abs(x)>.01))
 platter.onpointerup(ptr(100,180,135))
 assert.equal(phono.on,false)
})

test('Selecting another sleeve, leaving, or opening a dialog cancels a pending start',async()=>{
 for(const action of ['replace','leave','dialog']){
  const {s,phono,nodes,els}=setup()
  const first=Promise.withResolvers()
  phono.select(file(()=>first.promise));phono.toggle()
  if(action==='replace'){phono.select(record());phono.toggle()}
  if(action==='leave')phono.leave()
  if(action==='dialog')s.dialog.open=true
  first.resolve([tone()]);await settle()
  assert.equal(phono.on,action==='replace')
  assert.equal(nodes.length,action==='replace'?1:0)
  assert.equal(els.deck.attrs['aria-busy'],undefined)
 }
})

test('A decode error clears the motor and allows a clean retry',async()=>{
 const {s,els,phono,nodes}=setup()
 let bad=true
 phono.select(file(async()=>{if(bad)throw new DOMException('Unreadable','EncodingError');return [tone()]}))
 phono.toggle();await settle()
 assert.equal(phono.on,false)
 assert.equal(els.deck.attrs['aria-busy'],undefined)
 assert.match(s.notifications.join(' '),/decodable/)
 bad=false;phono.toggle();await settle()
 assert.equal(nodes.length,1)
 nodes[0].onprocessorerror()
 assert.equal(nodes[0].target,null)
 assert.equal(phono.on,false)
 phono.toggle();await settle()
 assert.ok(nodes.at(-1).onaudioprocess)
})

test('A coalesced reversal completes a scratch, never a tap, even with zero net rotation',async()=>{
 const {phono,els:{platter,deckTime},nodes,cue,tick,flush}=setup()
 phono.select(record());await flush();cue(500)
 platter.onpointerdown(ptr(100,20))
 platter.onpointermove({...ptr(100,20,24),getCoalescedEvents:()=>[ptr(115,22,12),ptr(100,20,24)]})
 platter.onpointerup(ptr(100,20,26))
 const moves=nodes[0].sent.filter(m=>m.type==='turn')
 assert.equal(moves.length,2)
 assert.ok(moves[0].delta>0&&moves[1].delta<0)
 assert.ok(moves.every(m=>m.dt===.012))
 assert.equal(phono.on,false)
 const samples=tick(4800)[0]
 assert.ok(samples.some(v=>Math.abs(v)>.01))
 assert.equal(deckTime.textContent,'00:01.00')
})

test('Pointer capture, abort, remount and blur release the correct hand without toggling playback',async()=>{
 const {phono,els:{platter,deck},win,doc,nodes,flush,tick}=setup()
 phono.select(record());await flush()
 platter.onpointerdown(ptr(100,20))
 assert.equal(platter.pointer,2)
 platter.onpointermove(ptr(180,100,30,3));platter.onpointerup(ptr(180,100,32,3))
 assert.ok(deck.classList.has('touching'))
 assert.equal(nodes[0].sent.at(-1).type,'down')
 platter.onpointercancel(ptr(100,20,35));platter.onlostpointercapture(ptr(100,20,36))
 assert.equal(nodes[0].sent.filter(m=>m.type==='up').length,1)
 assert.equal(phono.on,false)
 platter.onpointerdown(ptr(100,20,38))
 doc.dispatchEvent(Object.assign(new Event('lostpointercapture'),{pointerId:2}))
 assert.equal(deck.classList.has('touching'),false)
 platter.onpointerdown(ptr(100,20,50));win.dispatchEvent(new Event('blur'))
 assert.ok(!deck.classList.has('touching'))
 assert.equal(phono.on,false)
 platter.onpointerdown(ptr(100,20,100));platter.onpointerup(ptr(100,20,440))
 assert.equal(phono.on,false)
 platter.onpointerdown(ptr(100,20,500));platter.onpointerup(ptr(100,20,540));platter.onclick({detail:1})
 assert.equal(phono.on,true)
 tick(1200)
 platter.onpointerdown(ptr(100,20,600));platter.onpointerup(ptr(100,20,920))
 assert.equal(phono.on,true)
})

test('The waveform, stylus, keyboard and motor use one playback position',async()=>{
 const {phono,els,nodes,press,flush,tick}=setup()
 phono.select(record());await flush()
 const arm=els['.headshell']
 arm.onpointerdown(grip(0));arm.onpointermove(grip(7));arm.onpointerup(grip(7))
 assert.equal(els.deckCue.value,'500')
 assert.equal(els.deckTime.textContent,'00:01.00')
 assert.equal(els.deck.classList.has('lifting'),false)
 assert.ok(press('ArrowLeft'));assert.equal(els.deckTime.textContent,'00:00.90')
 assert.ok(press('ArrowRight',{shiftKey:true}));assert.equal(els.deckCue.value,'1000')
 assert.ok(press('Home'));assert.equal(els.deckCue.value,'0')
 assert.ok(press('End'));assert.equal(els.deckCue.value,'1000')
 assert.ok(press(' ',{repeat:true}));assert.equal(phono.on,false)
 assert.ok(press(' '));assert.equal(phono.on,true)
 tick(2400)
 assert.ok(+els.deckCue.value<100)
 assert.equal(press(' ',{target:els.deckSpeed}),false)
 els.deckSpeed.onclick()
 const last=()=>nodes[0].sent.at(-1)
 assert.equal(last().rate,1.35)
 els.deckPitch.value='4';els.deckPitch.oninput()
 assert.ok(Math.abs(last().rate-1.404)<1e-8)
 assert.equal(els.deckTime.textContent,'+4.0 %')
 els.deckPitch.ondblclick();assert.equal(last().rate,1.35)
 await flush();phono.draw()
 assert.ok(!els.deckTime.textContent.includes('%'))
 tick(99000);phono.draw()
 assert.equal(phono.on,false)
 assert.equal(els.deckCue.value,'1000')
})

test('Stale cursor reports cannot overwrite a later seek or motor stop',async()=>{
 const {phono,els,nodes,cue,flush}=setup()
 phono.select(record());await flush();phono.toggle()
 const node=nodes[0],serial=node.sent.at(-1).serial
 cue(600)
 node.port.onmessage({data:{power:false,idle:true,seconds:.01,rate:0,serial}})
 phono.draw()
 assert.equal(els.deckCue.value,'600')
 assert.equal(phono.on,true)
 const previous=node.sent.at(-1)
 phono.stop()
 node.port.onmessage({data:{power:true,idle:false,seconds:.2,rate:1,serial:previous.serial}})
 phono.draw()
 assert.equal(phono.active,false)
 assert.equal(els.deckCue.value,'600')
})

test('Reduced motion preserves hand control and prevents autonomous disc spin',async()=>{
 const {phono,els:{deck,platter},cue,tick,flush}=setup({reduced:{matches:true}})
 phono.select(record());await flush();cue(500)
 const mark=deck.style['--rotation']
 phono.toggle();tick(4800)
 assert.equal(deck.style['--rotation'],mark)
 platter.onpointerdown(ptr(100,20));platter.onpointermove(ptr(80,21,30));tick(2400)
 assert.notEqual(deck.style['--rotation'],mark)
 phono.stop()
})

test('An untouched page does not wake the audio hardware, and a failed warm-up only retries on demand',async()=>{
 const {win,s,phono,nodes,flush}=setup()
 let reads=0
 const item=file(async()=>{reads++;if(reads===1)throw Error('Failed warm-up');return [tone()]})
 win.navigator={userActivation:{hasBeenActive:false}}
 phono.select(item);await flush()
 assert.equal(reads,0)
 win.navigator.userActivation.hasBeenActive=true
 phono.select(item);await flush()
 phono.select(item);await flush()
 assert.equal(reads,1)
 assert.deepEqual(s.notifications,[])
 phono.toggle();await settle()
 assert.equal(reads,2)
 assert.equal(nodes[0].target,s.bus)
})

test('High-rate hand motion accepts intermediate clock frames without accepting earlier playback states',async()=>{
 const {phono,nodes,els:{platter,deckTime},flush}=setup()
 phono.select(record());await flush()
 platter.onpointerdown(ptr(100,20))
 platter.onpointermove(ptr(120,22,5))
 const node=nodes[0],serial=node.sent.at(-1).serial
 platter.onpointermove(ptr(130,24,10))
 node.port.onmessage({data:{power:false,idle:false,seconds:.07,rate:1,serial}})
 phono.draw()
 assert.equal(deckTime.textContent,'00:00.07')
 node.port.onmessage({data:{power:false,idle:false,seconds:.02,rate:1,serial:serial-1}})
 phono.draw()
 assert.equal(deckTime.textContent,'00:00.07')
 phono.stop()
})

test('A failed touch capture leaves no stuck hand and the next gesture can start immediately',async()=>{
 const {phono,els:{platter},flush}=setup()
 phono.select(record());await flush()
 const capture=platter.setPointerCapture
 platter.setPointerCapture=()=>{throw new DOMException('Lost','NotFoundError')}
 platter.onpointerdown(ptr(100,20))
 assert.equal(phono.active,false)
 platter.setPointerCapture=capture
 platter.onpointerdown({...ptr(100,20,40),pointerType:'touch'})
 platter.onpointerup(ptr(101,23,80))
 assert.equal(phono.on,true)
})

test('Restored PCM can be inspected before a gesture without waking the audio hardware',async()=>{
 const {phono,els,win,nodes,flush}=setup()
 win.navigator={userActivation:{hasBeenActive:false}}
 let bars=0
 els.deckPeaks.getContext=()=>({fillRect(){bars++},clearRect(){bars=0}})
 const medium=record()
 phono.select(medium);await flush()
 assert.equal(nodes.length,0)
 assert.equal(bars,els.deckPeaks.width)
 phono.select(medium);await flush()
 assert.equal(bars,els.deckPeaks.width)
 phono.select(null)
 assert.equal(bars,0)
})

test('The stylus stays over the grooves throughout the sweep and follows the cue strip',async()=>{
 const {phono,els,cue,flush}=setup()
 phono.select(null)
 assert.equal(parseFloat(els.deck.style['--arm']),-19)
 phono.select(record());await flush()
 let previous=Infinity
 for(let k=0;k<=50;k++){
  cue(k*20)
  const angle=parseFloat(els.deck.style['--arm'])
  const radial=({clientX,clientY})=>Math.hypot(clientX/200-.42,clientY/200-.46)
  const radius=radial(grip(angle))
  assert(radius<previous)
  assert(Math.abs(radius-(.32022-.12161*k/50))<.0005)
  // Check both edges of the red lip, the rear of the shell and the lift.
  for(const [x,y] of [[.597158,.709627],[.632019,.719003],[.625866,.591712],[.666329,.602594],[.710831,.664477]]){
   const r=radial(grip(angle,x,y))
   assert(r>.13&&r<.36)
  }
  previous=radius
 }
})

test('Dragging the cartridge or its finger lift holds the cue under the original grip',async()=>{
 const {phono,els,cue,flush}=setup()
 phono.select(record());await flush()
 const arm=els['.headshell']
 for(const point of [[.614589,.714315],[.710831,.664477],[.62,.676]]){
  cue(500)
  arm.onpointerdown(grip(7,...point))
  for(const [a,expected] of [[7,'500'],[10.5,'750'],[18,'1000'],[3.5,'250'],[-2,'0']]){
   arm.onpointermove(grip(a,...point))
   assert.equal(els.deckCue.value,expected)
  }
  arm.onpointerup(grip(0,...point))
 }
})
