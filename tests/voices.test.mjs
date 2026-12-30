import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'

const read=f=>readFileSync(new URL('../src/'+f,import.meta.url),'utf8')
const ts=f=>stripTypeScriptTypes(read(f+'.ts'))
const hz=44100
const mount=Function('document','ctx',[
 read('dsp.js'),read('groove.js'),ts('state'),ts('transport'),ts('engine'),
 `context=ctx;bus={}
 const page='rack',nothing=()=>{},resetSniff=nothing,stopSniff=nothing,updateSteps=nothing,
       refreshVoice=nothing,flashKey=nothing,paintRack=nothing,modes=nothing
 let syncs=0
 function syncPadLeds(){syncs++}
 p.target={id:'song',name:'Test',pcm:Float32Array.from({length:44100*8},(_,i)=>.2*Math.cos(i/40))}
 bootRack()
 return {p,triggerGear,writeStep,isPadLooping,stopPadVoices,stopMain,stopPattern,panicVoices,
   padZone,linkProgram,bootRack,tickRack,readRackFields,
   levels(){pitched=true},keys(){device='keys'},
   get active(){return currentVoices.size},get syncs(){return syncs}}
 `
].join('\n'))

// The source nodes are controllable so delayed onended events can be replayed
// after a replacement note is already sounding. Samples and timing use the DSP.
function setup(){
 const cursor={style:{}},document={getElementById:id=>id==='gearHead'?cursor:{},querySelectorAll:()=>[]}
 const ctx={
   currentTime:0,state:'running',
   createBuffer(n,frames,rate){
     const samples=Array.from({length:n},()=>new Float32Array(frames))
     return {duration:frames/rate,copyToChannel:(v,i)=>samples[i].set(v),getChannelData:i=>samples[i]}
   },
   createBufferSource(){
     return {playbackRate:{},connect(g){this.output=g},disconnect(){this.closed=true},start(...args){this.args=args},stop(t){this.stopAt=t}}
   },
   createGain(){
     return {connect(){},disconnect(){this.closed=true},gain:{
       setValueAtTime(v,t){this.value=v},cancelScheduledValues(){},
       linearRampToValueAtTime(v,t){this.value=v;this.ramp=[v,t]}
     }}
   }
 }
 const rack=mount(document,ctx),g=rack.p.groove
 return {rack,ctx,cursor,g,pad:(i,v)=>rack.triggerGear('pad',i,v)}
}

test('One shots run the full region after release. Pads and sampler keys share mono choke and de-click.',()=>{
 const {rack,ctx,g,pad}=setup()
 assert.equal(g.mono,true)
 assert.equal(g.padParams[0].loop,false)
 const n=pad(0)
 assert.equal(n.loop,false)
 assert.equal(n.buffer.duration,.5)
 assert.deepEqual(n.args,[0])
 ctx.currentTime=.2
 pad(0,0)
 assert.equal(n.stopAt,undefined)
 rack.keys()
 const next=pad(1)
 assert.equal(n.stopAt,ctx.currentTime+.004)
 assert.deepEqual(n.output.gain.ramp,[0,n.stopAt])
 assert.equal(n.closed,undefined)
 n.onended()
 assert(n.closed&&n.output.closed)
 assert.equal(rack.active,1)
 ctx.currentTime=.7
 next.onended()
 assert.equal(rack.active,0)
})

test('Loop toggle and Poly retrigger only release the same physical pad, panic clears all instruments',()=>{
 const {rack,g,pad}=setup()
 g.mono=false;g.padParams[0].loop=true
 const loop=pad(0)
 assert(rack.isPadLooping(0))
 assert(loop.loop&&loop.loopStart===0&&loop.loopEnd===.5)
 assert.equal(rack.syncs,1)
 const hit=pad(1)
 const replacement=pad(1)
 assert.notEqual(hit.stopAt,undefined)
 assert.equal(loop.stopAt,undefined)
 assert.equal(rack.active,2)
 assert.equal(pad(0),undefined)
 assert(!rack.isPadLooping(0))
 assert.equal(rack.syncs,2)
 const again=pad(0)
 loop.onended()
 assert(rack.isPadLooping(0))
 const drum=rack.triggerGear('drum',1)
 rack.stopPadVoices()
 assert.notEqual(replacement.stopAt,undefined)
 assert.notEqual(again.stopAt,undefined)
 assert.equal(drum.stopAt,undefined)
 rack.panicVoices()
 assert.equal(rack.active,0)
 assert(!rack.isPadLooping(0))
})

test('16 Levels assigns key identities independently and wraps a reversed trimmed loop at its pitched period',()=>{
 const {rack,g,pad,ctx,cursor}=setup()
 Object.assign(g.padParams[0],{loop:true,reverse:true,trimStart:.05,trimEnd:.15,pitch:5})
 g.mono=false;rack.levels()
 const high=pad(14),low=pad(2)
 assert.equal(high.buffer.duration,.15)
 assert.equal(low.buffer.duration,.3)
 assert(rack.isPadLooping(14)&&rack.isPadLooping(2))
 pad(2)
 assert.equal(low.stopAt,.004)
 ctx.currentTime=.15*3.25
 rack.tickRack(100)
 assert.equal(cursor.hidden,false)
 assert.equal(cursor.style.left,'55.00000%')
 rack.stopMain()
 rack.tickRack(120)
 assert.equal(rack.active,0)
 assert.equal(cursor.hidden,true)
})

test('Mono step recording replaces an earlier pad at that step. Poly leaves simultaneous hits.',()=>{
 const {rack,g}=setup()
 rack.writeStep(3,'pad',2,.9,6)
 rack.writeStep(3,'pad',0,.8,-4)
 assert.equal(g.pads[2][3],0)
 assert.equal(g.padPitch[2][3],0)
 assert.equal(g.pads[0][3],.8)
 g.mono=false
 rack.writeStep(3,'pad',2,.7,3)
 assert.equal(g.pads[0][3],.8)
 assert.equal(g.pads[2][3],.7)
})

test('Changing banks or reloading the project ends loops, preserves explicit cropped zones and ignores late endings',()=>{
 const {rack,g,pad}=setup()
 g.padParams[0].loop=true
 rack.padZone(0).cropped=true
 assert.equal(rack.readRackFields(rack.p,rack.p).program.banks[0].zones[0].cropped,true)
 const old=pad(0)
 rack.p.program.bank=1;rack.linkProgram()
 assert.equal(rack.active,0)
 rack.p.program.bank=0;rack.linkProgram()
 const replacement=pad(0)
 old.onended()
 assert(rack.isPadLooping(0))
 rack.bootRack()
 assert.equal(rack.active,0)
 assert.equal(replacement.stopAt,.004)
})

test('Slow long one shots reuse a native-rate buffer, preserve the source and follow their true playback time',()=>{
 const {rack,g,pad,ctx,cursor}=setup()
 rack.padZone(0).end=8
 Object.assign(g.padParams[0],{rate:.25,pitch:-24,reverse:true})
 const before=rack.p.target.pcm.slice()
 const first=pad(0),second=pad(0)
 assert.equal(first.buffer,second.buffer)
 assert.equal(second.buffer.duration,8)
 assert.equal(second.playbackRate.value,1/16)
 assert.deepEqual(rack.p.target.pcm,before)
 ctx.currentTime=96
 rack.tickRack(200)
 assert.equal(cursor.style.left,'25.00000%')
 ctx.currentTime=128
 rack.tickRack(250)
 assert.equal(cursor.hidden,true)
})

test('Native-rate loops have a seamless join and full duration, with separate gain and no changes to the source',()=>{
 const {rack,g,pad,ctx,cursor}=setup()
 rack.padZone(0).end=8
 Object.assign(g.padParams[0],{rate:.25,pitch:-24,loop:true,gain:.6})
 const source=rack.p.target.pcm,before=source.slice()
 const voice=pad(0,.5)
 const signal=voice.buffer.getChannelData(0)
 assert.equal(signal[0],signal.at(-1))
 assert.equal(voice.loopEnd,8)
 assert.equal(voice.output.gain.value,.3)
 assert.equal(voice.playbackRate.value,1/16)
 ctx.currentTime=160
 rack.tickRack(250)
 assert.equal(cursor.style.left,'25.00000%')
 assert.deepEqual(source,before)
 rack.stopPattern()
 assert(!rack.isPadLooping(0))
})
