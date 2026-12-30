import { makeDemo } from './fixture.js'
import {test} from 'node:test'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const read=n=>readFileSync(new URL('../src/'+n,import.meta.url),'utf8')
const {forensics,renderClip}=Function([read('dsp.js'),read('forensics.js'),
  'return {forensics,renderClip}'].join('\n'))()
const {inspect,isolate,rank}=forensics
const hz=44100
const close=(a,b,tolerance)=>assert(Math.abs(a-b)<tolerance,a+' vs '+b)
const demo=makeDemo()
test('Spectral peaks, energy fractions and audible frequency filters agree on a three-tone signal',()=>{
 const signal=Float32Array.from({length:hz},(_,i)=>[91,440,5900].reduce((x,f)=>x+.25*Math.sin(2*Math.PI*f*i/hz),0))
 const original=signal.slice()
 const spectrum=inspect(signal)
 for(const f of [91,440,5900])assert(spectrum.peaksHz.some(peak=>Math.abs(peak-f)<1))
 close(spectrum.centroidHz,(91+440+5900)/3,2)
 close(spectrum.rmsDbfs,10*Math.log10(3*.25*.25*.5),.02)
 for(const band of ['bass','mid','high']){
   close(spectrum.bands[band],1/3,.01)
   const filtered=inspect(isolate(signal,band))
   assert(filtered.bands[band]>.99,JSON.stringify(filtered))
 }
 assert.deepEqual(signal,original)
 assert.equal(isolate(signal,'full'),signal)
 assert.throws(()=>isolate(signal,'vocals'))
 const quiet=inspect(new Float32Array(400))
 assert.equal(quiet.rmsDbfs,-120)
 assert.deepEqual(quiet.peaksHz,[])
 assert.equal(quiet.centroidHz,0)
})
test('Independent search identifies a reversed passage under live percussion and rejects a drum-only gap',async()=>{
 const events=[]
 const match=await rank(demo,{start:1.5,duration:.5},row=>events.push(row.asset))
 assert.deepEqual(events,demo.refs.map(a=>a.id))
 const top=match.results[0]
 assert.equal(top.asset,'velvet')
 assert.equal(top.reverse,true)
 close(top.sourceStart,1.5,.001)
 assert(top.correlation>.9&&top.spectral>.9)
 assert.equal(top.scoreLabel,'Aligned')
 const gap=await rank(demo,{start:2.5,duration:.5})
 assert(!gap.results.some(x=>x.scoreLabel==='Aligned'))
})
test('Rendered varispeed and independent pitch shifts are distinguished with source timings and gain',async()=>{
 const ref=demo.refs[0],start=1.01375
 for(const [rate,pitch,reverse] of [[1.25,0,true],[2**(3/12),0,false],[1,-4,true],[1,3,false]]){
   const slice={id:'test',asset:ref.id,start,end:start+.5*rate}
   const pcm=renderClip([ref],[slice],{slice:'test',rate,pitch,reverse,gain:.66,fade:0})
   const project={target:{id:'T',pcm},refs:[ref]}
   const result=(await rank(project,{start:0,duration:.5})).results[0]
   close(result.sourceStart,start,.0001)
   close(result.sourceEnd,slice.end,.0001)
   close(result.gain,.66,.02)
   close(result.rate,rate,.00001)
   assert.equal(result.pitch,pitch)
   assert.equal(result.reverse,reverse)
   assert(result.correlation>.98)
   const wrong=(await rank(project,{start:0,duration:.5,asset:ref.id,sourceStart:.03,rate,pitch,reverse})).results[0]
   close(wrong.sourceStart,.03,.0001)
   assert(wrong.correlation<.7)
 }
})
test('Exclude self, handle ties, empty audio, invalid ranges, cancellation and impossible placements',async()=>{
 const ref=demo.refs[0],dup={...ref,id:'B',name:'Duplicate'}
 const project={target:{id:'T',pcm:ref.pcm.subarray(0,hz/2)},refs:[ref,dup]}
 const options={start:0,duration:.5,rate:1,reverse:false}
 const tied=await rank(project,options)
 assert.equal(tied.ambiguous,true)
 assert.equal(tied.results.length,2)
 assert.equal(tied.results[0].score,tied.results[1].score)
 assert.deepEqual((await rank({...project,refs:[project.target]},options)).results,[])
 for(const args of [{duration:.01},{duration:5},{start:-1},{sourceStart:0},{rate:9},{reverse:'false'},{asset:'absent'}]){
   await assert.rejects(rank(project,{...options,...args}))
 }
 const quiet=await rank({...project,target:{id:'T',pcm:new Float32Array(hz)}},options)
 assert(quiet.results.every(row=>row.sourceStart===null&&row.score===0))
 const outside=await rank(project,{...options,asset:ref.id,sourceStart:ref.pcm.length/hz-.1})
 assert.equal(outside.results[0].scoreLabel,'No alignment')
 const abort=new AbortController()
 await assert.rejects(rank(project,{...options,signal:abort.signal},()=>abort.abort()),/canceled/)
})

test('A renamed copy of the target cannot outrank separate musical evidence',async()=>{
 const duplicate={...demo.target,id:'duplicate',name:'New title',pcm:demo.target.pcm.slice()}
 const found=await rank({...demo,refs:[duplicate,demo.refs[0]]},{start:0,duration:.5,rate:1})
 const [lead,copy]=found.results
 assert.equal(lead.asset,'velvet')
 assert.equal(copy.scoreLabel,'Same recording')
 assert.equal(copy.score,0)
 assert.equal(copy.correlation,1)
 assert(lead.spectrum.peaksHz.length)
 assert(Number.isFinite(lead.residualDbfs))
 assert(!('signal' in lead))
})

// Synthetic syllables with pitch glides and different harmonic strengths.
// Independently interpolate tape playback so no renderer metadata is shared.
function glidingPhrase(){
 let phase=0
 const pcm=Float32Array.from({length:hz*3},(_,i)=>{
   const t=i/hz,onset=t*5%1
   phase+=2*Math.PI*(174+22*Math.sin(12*t)+6*Math.cos(28*t)+18*Math.floor(t*5)%63)/hz
   const voice=.38*Math.sin(phase)+.13*Math.sin(2*phase)+.17*Math.sin(4*phase)+.09*Math.sin(7*phase)
   return (voice+.035*Math.sin(3289*t+56*Math.cos(58*t)))*Math.min(1,onset*23)*Math.exp(-onset*2.4)
 })
 return {id:'source',name:'Untitled',pcm}
}
test('Off-grid tape rates improve full-waveform agreement on forward and reversed glides',async t=>{
 const ref=glidingPhrase(),offset=Math.round(.5167*hz)
 for(const [rate,reverse,duration] of [[1.318,false,.5],[.9192,true,.42]]){
   const n=Math.round(duration*hz),size=Math.round(n*rate)
   const pcm=Float32Array.from({length:n},(_,j)=>{
     const at=offset+(reverse?size-1-rate*j:rate*j),i=Math.floor(at),f=at-i
     const beat=(j/hz)%.25
     const kick=.09*Math.sin(370*beat)*Math.exp(-beat*32)
     return .62*((1-f)*ref.pcm[i]+f*ref.pcm[i+1])+kick
   })
   const p={target:{id:'mix',pcm},refs:[ref]}
   const semitone=2**(Math.round(12*Math.log2(rate))/12)
   const coarse=(await rank(p,{duration,rate:semitone,reverse})).results[0]
   const found=(await rank(p,{duration})).results[0]
   close(coarse.rate,semitone,1e-6)
   close(found.sourceStart,offset/hz,2/hz)
   close(found.rate,rate,.00015)
   assert.equal(found.pitch,0)
   assert.equal(found.reverse,reverse)
   assert.equal(found.scoreLabel,'Aligned')
   assert.ok(found.correlation>.94&&found.correlation>coarse.correlation+.2)
   assert.ok(found.residualDbfs<coarse.residualDbfs)
   t.diagnostic(rate+'× signed correlation '+coarse.correlation+' to '+found.correlation)
 }
})

test('Subtracting a reversed dominant layer exposes a quieter source at the original target time',async()=>{
 const [a,b,c]=demo.refs
 const first=a.pcm.slice(0,hz/2).reverse(),second=b.pcm.subarray(hz,hz*1.5)
 const target={id:'mix',pcm:new Float32Array(hz*2)}
 target.pcm.set(first.map((v,i)=>.77*v+.15*second[i]),hz)
 const original=target.pcm.slice(),firstSource=a.pcm.slice()
 const project={target,refs:[a,b,c]}
 const opt={start:1,duration:.5,subtractAsset:a.id}
 const events=[]
 const layered=await rank(project,opt,row=>events.push(row.asset))
 const {subtracted,results}=layered
 assert.deepEqual(events,[b.id,c.id])
 assert.equal(layered.start,1)
 assert.equal(layered.duration,.5)
 assert.match(layered.caution,/remainder/)
 assert.equal(subtracted.asset,a.id)
 assert.equal(subtracted.reverse,true)
 assert.ok(subtracted.correlation>.95)
 close(subtracted.gain,.77,.005)
 assert.ok(!('signal' in subtracted))
 assert.equal(results[0].asset,b.id)
 assert.equal(results[0].scoreLabel,'Aligned')
 close(results[0].sourceStart,1,.0001)
 close(results[0].gain,.15,.005)
 assert.ok(results[0].correlation>.99)
 close(subtracted.residualDbfs,layered.spectrum.rmsDbfs,.02)
 const playback={asset:b.id,sourceStart:1,rate:1,pitch:0,reverse:false}
 const isolated=await rank(project,{...opt,...playback})
 const originalMix=await rank(project,{start:1,duration:.5,...playback})
 assert.equal(isolated.results.length,1)
 assert.equal(isolated.subtracted.reverse,true)
 assert.equal(isolated.results[0].reverse,false)
 assert.ok(isolated.results[0].correlation>originalMix.results[0].correlation+.6)
 assert.ok(!('subtracted' in originalMix))
 assert.deepEqual(target.pcm,original)
 assert.deepEqual(a.pcm,firstSource)
})

test('Remainder rejects weak, invalid, duplicate and canceled probes, and keeps silence unranked',async()=>{
 const [a,b]=demo.refs
 const target={id:'mix',pcm:new Float32Array(hz)}
 target.pcm.set(a.pcm.subarray(0,hz/2))
 const duplicate={...target,id:'copy',pcm:target.pcm.slice()}
 const silent={id:'quiet',pcm:new Float32Array(hz)}
 const project={target,refs:[a,b,duplicate,silent]}
 const opts={duration:.5,subtractAsset:a.id}
 for(const bad of [null,1,'','absent',target.id,duplicate.id,silent.id])
   await assert.rejects(rank(project,{...opts,subtractAsset:bad}),/reference|alignment/)
 await assert.rejects(rank(project,{...opts,asset:a.id}),/another reference/)
 await assert.rejects(rank({...project,refs:[a]},opts),/another reference/)
 let active=true
 await assert.rejects(rank(project,{...opts,valid:()=>active},()=>{active=false}),/canceled/)
 const controller=new AbortController()
 controller.abort()
 await assert.rejects(rank(project,{...opts,signal:controller.signal}),/canceled/)
 const quiet=await rank(project,opts)
 assert.equal(quiet.spectrum.rmsDbfs,-120)
 assert.ok(quiet.results.every(r=>r.score===0&&r.sourceStart===null))
})

test('A real Trace clock proposes off-grid speeds for four-second subtraction, never supplies a score',async()=>{
 const [a,b,c]=demo.refs
 const long={...a,pcm:Float32Array.from({length:6*hz},(_,i)=>a.pcm[i%a.pcm.length])}
 const under={...b,pcm:Float32Array.from({length:6*hz},(_,i)=>b.pcm[i%b.pcm.length])}
 const track=(asset,sourceStart,rate,reverse)=>({method:'phase',asset:asset.id,at:1,duration:4,
  sourceStart,sourceEnd:sourceStart+rate*4,rate,reverse,pitch:0,polarity:1})
 const alignments=[track(long,.21,1.08,false),track(under,.452,.91,true)]
 const clips=alignments.map((m,i)=>renderClip([long,under],[{id:'s',asset:m.asset,start:m.sourceStart,end:m.sourceEnd}],
  {slice:'s',rate:m.rate,reverse:m.reverse,fade:0,gain:i?.23:.76}))
 const pcm=new Float32Array(6*hz)
 for(let i=0;i<4*hz;i++)pcm[hz+i]=clips[0][i]+clips[1][i]
 const project={target:{id:'target',pcm},refs:[long,under,c]}
 const opts={start:1,duration:4,alignments,subtractAsset:a.id,asset:b.id}
 const found=await rank(project,opts)
 assert(found.subtracted.correlation>.85)
 assert(found.results[0].correlation>.97)
 assert.equal(found.results[0].reverse,true)
 close(found.results[0].sourceStart,.452,2/hz)
 close(found.subtracted.rate,1.08,.000001)
 close(found.results[0].rate,.91,.000001)
 assert(!('alignments' in found))
 const fixed=await rank(project,{...opts,sourceStart:.1,rate:1,reverse:false})
 assert.equal(fixed.results[0].reverse,false)
 assert.equal(fixed.results[0].rate,1)
 assert(fixed.results[0].correlation<found.results[0].correlation-.25)
 const silent={...long,id:c.id,pcm:new Float32Array(long.pcm.length)}
 const bogus={...alignments[0],asset:silent.id,score:1,correlation:1,gain:1}
 await assert.rejects(rank({...project,refs:[long,under,silent]},
  {...opts,subtractAsset:silent.id,alignments:[bogus]}),/independent alignment/)
})
