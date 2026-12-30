import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
import {makeNoise,mix} from './signals.js'

const read=name=>readFileSync(new URL('../src/'+name,import.meta.url))
const script=name=>read(name).toString()
const api=Function([
 ...['dsp','forensics','recordingCodec','landmarks','landmarkWorker','recordingScan'].map(n=>script(n+'.js')),
 ...['landmarkPass','recordingCatalog','transferPack'].map(n=>stripTypeScriptTypes(script(n+'.ts').split('const soundCatalog=')[0])),
 'return {planOverlappingSounds,sharedPeakContext,combineWindowChecks,compareLandmarkChannels,mergeLandmarkPass,placeSelection,recordingPlan,makeTransferRecord,makeLandmarks,scanRecordingIndex}'
].join('\n'))()
const records=[{seconds:20},{seconds:40},{seconds:90}]
const hit={start:4,end:7,sourceStart:14,sourceEnd:17,pitch:0,rate:1,reverse:false,frames:24,layer:'mix'}
const mark={...hit,landmark:true,peaks:118,frames:40}
const base={passes:6,comparisons:803,groups:[{id:1,cues:[hit]}],searched:3}
const peaks={passes:2,comparisons:202,searched:2,ids:[1,2],groups:[{id:0,cues:[mark]}]}

test('One lead per clock, independent overlapping sources, valid repeats and bounded times',()=>{
 const separate={...mark,start:12,end:15}
 const more={...peaks,groups:[{id:0,cues:[mark,separate,{...mark,start:20,end:29},{...mark,sourceEnd:45}]},
   {id:1,cues:[{...mark,reverse:true}]},{id:100,cues:[mark]}]}
 const merged=api.mergeLandmarkPass(base,more,records,24)
 assert.equal(merged.searched,3)
 assert.equal(merged.landmarkSearched,2)
 assert.equal(merged.passes,8)
 assert.equal(merged.comparisons,1005)
 assert.equal(merged.groups.length,2)
 assert.deepEqual(merged.groups[0].cues,[{...hit,landmarkSupport:true,peaks:118},separate])
 assert.deepEqual(merged.groups[1].cues,[{...mark,reverse:true}])
 assert.deepEqual(base.groups[0].cues,[hit])
 assert.equal(api.mergeLandmarkPass({...base,searched:0,groups:[]},peaks,records,24).searched,2)
})

test('A repeated sound on a distant source clock remains one ambiguous lead in a window',()=>{
 const other={...mark,sourceStart:31,sourceEnd:34}
 const result=api.mergeLandmarkPass(base,{...peaks,groups:[{id:0,cues:[other]}]},records,24)
 const placed=api.placeSelection({candidates:result.groups},15,39)
 const [cue]=placed.candidates[0].cues
 assert.equal(placed.candidates[0].cues.length,1)
 assert.equal(cue.landmarkSupport,undefined)
 assert.equal(cue.sourceStart,14)
 assert.equal(cue.alternateTiming.sourceStart,31)
 assert.equal(cue.alternateTiming.start,19)
 assert.equal(cue.alternateTiming.end,22)
 assert.equal(cue.alternateTiming.landmark,true)
})

test('Independent rate estimates keep the shared measured interval and report both clocks',()=>{
 // Blind reversed noise cuts. Their known rates were 1.173 and 1.
 for(const [primary,secondary] of [
  [[544.828,546.931,19.995,22.224,1.059,3],[544.95,547.112,19.675,22.214,1.174,2.782,33,122]],
  [[585.372,586.992,13.31,14.795,.917,0],[585.506,588.485,11.838,14.813,.998,-.026,36,129]]
 ]){
  const cue=([start,end,sourceStart,sourceEnd,rate,pitch])=>({start,end,sourceStart,sourceEnd,rate,pitch,reverse:true})
  const merged=api.mergeLandmarkPass({...base,groups:[{id:1,cues:[{...hit,...cue(primary),layer:'tempo'}]}]},
   {...peaks,groups:[{id:0,cues:[{...mark,...cue(secondary),frames:secondary[6],peaks:secondary[7]}]}]},records,600)
  const c=merged.groups[0].cues[0]
  assert.equal(c.landmark,true)
  assert.equal(c.rate,secondary[4])
  assert.equal(c.alternateTiming.rate,primary[4])
  assert.equal(c.landmarkSupport,undefined)
  assert.equal(c.start,secondary[0])
  assert.equal(c.end,primary[1])
  assert(Math.abs(c.sourceEnd-c.sourceStart-(c.end-c.start)*c.rate)<.01)
 }
})

test('An interrupted peak pass retains Chromaprint findings and retries only the affected records',()=>{
 const rows=records.map((r,i)=>({...r,print:i+1,...(i?{landmarks:'indexed'}:{})}))
 const first=api.mergeLandmarkPass(base,{problem:'Interrupted'},rows,24)
 const prior=api.recordingPlan(rows).combine(first)
 assert.equal(first.landmarkProblem,'Interrupted')
 assert.equal(prior.groups.length,1)
 assert.equal(prior.updated.size,1)
 const next=api.recordingPlan(rows,prior.updated)
 assert.deepEqual(next.fresh,rows.slice(1))
 assert.equal(next.reused,1)
})

test('A reduced foreground can reveal peaks but cannot send the reduced audio out of the worker',()=>{
 const engine=()=>new WebAssembly.Instance(new WebAssembly.Module(read('assets/signatures.wasm'))).exports
 const hz=11025,n=hz*15,w=engine(),ptr=w.audio_buffer(n)
 const audio=new Int16Array(w.memory.buffer,ptr,n)
 // Independent time-varying noise resonances, no music or title hints.
 let seed=32091
 const uniform=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
 let a,b,x=0,y=0,s=0,t=0
 for(let i=0;i<n;i++){
  if(!(i%1800)){a=1.94*Math.cos(.2+uniform());b=1.93*Math.cos(.8+uniform()*1.5)}
  const noise=uniform()-.5,u=a*x-.9409*y+noise,v=b*s-.931225*t+noise
  y=x;x=u;t=s;s=v
  audio[i]=Math.min(32767,Math.max(-32767,1700*x+2200*s))
 }
 const quieter=Float32Array.from({length:4*n},(_,i)=>audio[i>>>2]/32768)
 const landmarks=api.makeLandmarks(audio,hz)
 const frames=w.measure(hz)
 const record=api.makeTransferRecord({title:'Control',artist:'Unlabelled',version:'recording',seconds:15,video:'NoiseTest01',
  words:new Uint32Array(w.memory.buffer,w.measured_words(),frames),landmarks})
 const front=makeNoise()(15),song=new Float32Array(14*44100)
 mix(song,0,front,.5,14,1,2.7)
 const link={at:0,duration:14,rate:1,sourceStart:.5,sourceEnd:14.5,reverse:false,polarity:1}
 const checks=[]
 const scan=()=>api.scanRecordingIndex(engine(),[{...record,landmarks:undefined},record],song,[],p=>checks.push(p),null,null,null,[{link,pcm:front}])
 assert.equal(scan().reducedSeconds,0)
 mix(song,3.1,quieter,2.5,8,-1,.3)
 const before=song.slice()
 const result=scan()
 assert.deepEqual(song,before)
 assert(result.reducedSeconds>4)
 assert.deepEqual(result.reducedPeaks?.ids,[1])
 assert(checks.some(p=>p.layer==='underPeaks'))
 const c=result.reducedPeaks.groups[0]?.cues[0]
 assert(c?.reverse&&c.layer==='under'&&c.end-c.start>4)
 assert(Math.abs(c.sourceEnd-(13.6-c.start))<.2)
 assert(!('samples' in result||'samples' in result.reducedPeaks))
})

test('A stereo difference can reveal a short sound masked by the center without double counting',()=>{
 const hz=11025,noise=makeNoise()
 const raw=noise(14)
 const ref=Int16Array.from({length:14*hz},(_,i)=>Math.max(-32767,Math.min(32767,32768*(raw[i*4]+raw[i*4+1]+raw[i*4+2]+raw[i*4+3])/4)))
 const descriptor={seconds:14,landmarks:api.makeLandmarks(ref,hz)}
 const side=new Int16Array(hz*4*8),mid=noise(8)
 for(let j=0;j<1.75*hz*4;j++){
  const r=hz*9+j/4,i=Math.floor(r)
  side[4*hz*3+j]=.15*(ref[i]*(1-r+i)+ref[i+1]*(r-i))
 }
 const checks=[]
 const result=api.compareLandmarkChannels(mid,[descriptor],side,p=>checks.push(p))
 assert.equal(result.stereo,true)
 assert.equal(result.searched,1)
 assert.equal(result.passes,4)
 assert.deepEqual(checks.filter(c=>c.percent===100).map(c=>c.layer),['mix','side'])
 const c=result.groups.flatMap(g=>g.cues)
 assert(c.length&&c.every(x=>x.layer==='side'&&Math.abs(x.start-3)<.2&&Math.abs(x.sourceStart-9)<.2))
 const combined=api.mergeLandmarkPass({groups:[],passes:1,comparisons:0,searched:1},{...result,ids:[0]},[descriptor],8)
 assert.equal(combined.searched,1)
 assert.equal(combined.landmarkSearched,1)
 assert.equal(combined.groups[0].cues.length,1)
 const mono=api.compareLandmarkChannels(mid,[descriptor],null,()=>{})
 assert.equal(mono.passes,2)
 assert.deepEqual(mono.groups,[])
})

test('One continuous peak clock resolves overlapping primary observations without joining a real gap',()=>{
 const a={...hit,start:83.912,end:84.902,sourceStart:3721.652,sourceEnd:3722.643,frames:8,difference:3.75}
 const b={...hit,start:84.562,end:85.924,sourceStart:3722.271,sourceEnd:3723.633,frames:11,difference:3.55}
 const cue={...mark,start:83.756,end:85.789,sourceStart:3721.516,sourceEnd:3723.548,rate:.999,pitch:-.011,frames:28,peaks:108}
 const trial=(x,y)=>api.mergeLandmarkPass({...base,groups:[{id:1,cues:[x,y]}]},
  {...peaks,groups:[{id:0,cues:[cue]}]},[{},{seconds:3725}],150).groups[0].cues
 const [c,...extra]=trial(a,b)
 assert.equal(extra.length,0)
 assert.equal(c.start,cue.start)
 assert.equal(c.sourceEnd,cue.sourceEnd)
 assert.equal(c.landmarkSupport,true)
 assert.equal(c.timingMethod,'peaks')
 assert.equal(c.frames,11)
 const gap=trial({...a,end:84.45,sourceEnd:3722.18},{...b,start:84.96,sourceStart:3722.68})
 assert.equal(gap.length,2)
 assert.equal(gap[0].end,84.45)
 assert.equal(gap[1].start,84.96)
})

test('Catalog changes reconsider shared peaks and discard stale windows, keeping independent work',()=>{
 const solo={print:1,seconds:22},front={print:2,landmarks:'front',seconds:31}
 const quieter={print:3,landmarks:'back',seconds:29}
 const first=api.planOverlappingSounds([solo,quieter],null).combine({searched:2,landmarkSearched:1,groups:[]})
 const next=api.planOverlappingSounds([solo,quieter,front],first.updated)
 assert.deepEqual(next.fresh,[quieter,front])
 assert.equal(next.reused,1)
 assert.equal(next.removed,0)
 const hits=[{id:0,cues:[{...mark,maskedPeaks:true}]},{id:1,cues:[mark]}]
 const combined=next.combine({searched:2,landmarkSearched:2,groups:hits})
 assert.equal(combined.work.rechecked,1)
 assert.equal(combined.work.newLeads,2)
 assert.equal(api.planOverlappingSounds([front,solo,quieter],combined.updated).fresh.length,0)
 const drop=api.planOverlappingSounds([solo,quieter],combined.updated)
 assert.equal(drop.reused,1)
 assert.equal(drop.removed,1)
 assert.deepEqual(drop.fresh,[quieter])
 const change=drop.combine({searched:1,landmarkSearched:1,groups:[]})
 assert.equal(change.work.newLeads,0)
 assert.deepEqual(change.groups,[])
 const matches=[{...quieter,cues:hits[0].cues}]
 const window={start:0,end:12,matches,peakContext:api.sharedPeakContext([front,quieter],matches)}
 assert.equal(api.combineWindowChecks([front,quieter],[],[window],22).length,1)
 assert.equal(api.combineWindowChecks([quieter],[],[window],22).length,0)
 assert.equal(api.combineWindowChecks([{...front,landmarks:'replaced'},quieter],[],[window],22).length,0)
})

test('Weak short shifts require a second clock only when both recordings were checked',()=>{
 const weak={start:17.861,end:19.109,sourceStart:19.043,sourceEnd:20.033,
  rate:.794,pitch:-4,reverse:false,layer:'mix',frames:8,centred:true,difference:3.38,margin:8.75}
 const reverse={...weak,start:49.178,end:50.356,sourceStart:12.481,sourceEnd:13.471,
  pitch:-3,reverse:true,rate:.841,difference:3}
 const primary={...base,groups:[{id:0,cues:[weak]},{id:1,cues:[weak,reverse]},{id:2,cues:[reverse]}]}
 const check=(extra={},input=primary)=>api.mergeLandmarkPass(input,{...peaks,groups:[],...extra},records,60)
 assert.deepEqual(check().groups,[primary.groups[0]])
 const witness={...weak,landmark:true,frames:13,peaks:47}
 const supported=check({groups:[{id:0,cues:[witness]}]})
 assert.deepEqual(supported.groups.map(g=>g.id),[0,1])
 assert.deepEqual(supported.groups[1].cues,[{...weak,landmarkSupport:true,peaks:47}])
 for(const problem of [{passes:0},{searched:1},{problem:'Stopped'},{landmarkProblem:'Partial'}])
  assert.deepEqual(check(problem).groups,primary.groups)
 const clear=[{...weak,difference:1.9},{...weak,frames:10},{...weak,rate:1,pitch:0}]
 assert.deepEqual(check({},{...base,groups:[{id:1,cues:clear}]}).groups[0].cues,clear)
 assert.equal(primary.groups[1].cues.length,2)
})
