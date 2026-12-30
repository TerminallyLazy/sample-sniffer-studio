import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
import {makeDemo} from './fixture.js'
import {encodePrint,lookupPublicPrint,directoryRecordings} from '../bridge/public-signatures.mjs'
import {signaturePairs,catalogKeys,publicSegments,publicCreditSpans} from '../bridge/signature-titles.mjs'
import {makeNoise,mix} from './signals.js'

const src=file=>readFileSync(new URL('../src/'+file,import.meta.url),'utf8')
const read=file=>JSON.parse(readFileSync(new URL(file,import.meta.url),'utf8'))
const database=read('../src/assets/fingerprints.json')
const controls=read('./alternateSignatures.json').queries
const original=read('./originalSignature.json')
const code=['dsp','forensics','passageScan','recordingCodec','recordingScan'].map(n=>src(n+'.js')).join('\n')
const catalog=stripTypeScriptTypes(src('recordingCatalog.ts').split('const soundCatalog=')[0])
const names=readFileSync(new URL('../bridge/signature-titles.mjs',import.meta.url),'utf8').replace(/^export /gm,'')
const api=Function([code,names,stripTypeScriptTypes(src('collectionIndex.ts')),catalog,
 'return {snifferDSP,recordingRates,originalSupport,audibleBlocks,audiblePart,measureStereoSide,stereoListeningLane,auditionStereoLead,recordingPlan,groupRecordingHits,combineWindowChecks,finishRecordingScan,mergeRecordingMeasures,placeSelection,readSignaturePack,selectSignatures,indexTitleGroups,lookupTitles,expandSignature,scanRecordingIndex,repeatingLayer,passageScan,combineRecordingCues,longRecordingAlignment}'].join('\n'))()
const wasm=new WebAssembly.Module(readFileSync(new URL('../src/assets/signatures.wasm',import.meta.url)))
const start=()=>new WebAssembly.Instance(wasm).exports
const decode=r=>api.expandSignature(r.signature,r.frames)
const put=(w,frames)=>{
 const ptr=w.word_buffer(frames.length)
 new Uint32Array(w.memory.buffer,ptr,frames.length).set(frames)
}
const search=(w,q)=>{
 put(w,q);w.use_signature()
 const n=w.search(1),out=new Uint32Array(w.memory.buffer,w.words(),n)
 return Array.from({length:n/6},(_,i)=>Array.from(out.subarray(i*6,i*6+6)))
}
const hz=44100

test('Only active uploads with usable fingerprints count, with the current video and identical prints excluded',()=>{
 const groups=read('../src/assets/collections.json'),index=api.indexTitleGroups(groups)
 const data=api.readSignaturePack(database)
 assert.equal(data.records.length,database.records.length)
 const {coverage,rows,videos}=api.selectSignatures(index,[data])
 assert.equal(rows.length,database.records.length+database.records.filter(r=>r.alternate).length)
 assert.equal(coverage.coveredVideos+coverage.titlesOnly,coverage.videos)
 assert.equal(coverage.videos,1464)
 assert(coverage.coveredVideos>0&&coverage.titlesOnly>0&&coverage.partial>0)
 for(const r of rows)for(const id of r.videos)assert(index.videos.has(id))
 const id='kpWIar7Rhz8'
 assert.equal(videos.get(id).print,59234821)
 const skip=api.selectSignatures(index,[data],id)
 assert(!skip.rows.some(r=>r.print===59234821))
 const off=api.selectSignatures(api.indexTitleGroups([]),[data])
 assert.equal(off.coverage.available,0)
 const independent={...rows[0],videos:[],related:undefined}
 assert.equal(api.selectSignatures(api.indexTitleGroups([]),[{records:[independent]}]).coverage.independent,1)
})

test('A different length stays in scope only with its playlist and never supplies a timed upload',()=>{
 const index=api.indexTitleGroups(read('../src/assets/collections.json'))
 const records=api.readSignaturePack(database).records
 const item=records.find(r=>r.related?.length&&!r.videos.length)
 assert(item)
 const id=item.related[0]
 const {videos,related,coverage}=api.selectSignatures(index,[{records:[item]}])
 assert.equal(videos.size,0)
 assert.equal(related.get(id).print,item.print)
 assert.equal(coverage.similarLength,0)
 assert.equal(coverage.differentLength,item.related.length)
 assert.equal(coverage.titlesOnly+coverage.differentLength,coverage.videos)
 assert.equal(api.selectSignatures(index,[{records:[item]}],id).rows.length,0)
 assert.equal(api.selectSignatures(api.indexTitleGroups([]),[{records:[item]}]).rows.length,0)
 const closer=records.find(r=>r.print!==item.print&&r.videos.length)
 const both=api.selectSignatures(index,[{records:[item,{...closer,videos:[id]}]}])
 assert(both.videos.has(id)&&!both.related.has(id))
 for(const related of [[],[id,'file:///private']])
  assert.throws(()=>api.readSignaturePack({...database,records:[{...item,related}]}))
})

test('Independent AcoustID credits retain the submission without treating all missing MusicBrainz IDs as the same recording',()=>{
 const index=api.indexTitleGroups(read('../src/assets/collections.json'))
 const ids=[100254852,100254853]
 const data=api.readSignaturePack({...database,records:database.records.filter(r=>ids.includes(r.print))})
 assert.equal(data.records.length,2)
 const here=data.records.find(r=>r.print===100254852)
 assert.equal(here.mbid,undefined)
 assert.deepEqual(here.submission,{date:'2025-11-01',track:81719883,meta:390966853})
 const {rows}=api.selectSignatures(index,[data],here.videos[0])
 assert.deepEqual(rows.filter(r=>!r.alternateOf).map(r=>r.print),[100254853])
 for(const submission of [undefined,null,{...here.submission,track:-1},{...here.submission,date:'2025-02-30'},{...here.submission,fingerprintDate:'unknown'}])
  assert.throws(()=>api.readSignaturePack({...database,records:[{...here,submission}]}))
})

test('Reject truncated, incompatible and out-of-bounds catalog data before loading',()=>{
 const item=database.records[0]
 for(const change of [{signature:item.signature.slice(0,-3)},{frames:900000},{print:-7},
     {signature:'AQAAC34'},{mbid:'not an id'},{videos:['file:///private']}])
  assert.throws(()=>api.readSignaturePack({...database,records:[{...item,...change}]}))
 assert.throws(()=>api.readSignaturePack({...database,records:[item,item]}))
})

test('Two separate measurements locate the same passage in an unseen submission without doubling the recording count',()=>{
 const selected=api.readSignaturePack(database)
 const query=controls.find(q=>selected.records.some(r=>r.print===q.reference&&r.alternate))
 assert(query)
 const primary=selected.records.find(r=>r.print===query.reference)
 const index=api.indexTitleGroups(read('../src/assets/collections.json'))
 const {rows,coverage}=api.selectSignatures(index,[{records:[primary]}])
 assert.deepEqual(rows.map(r=>r.print),[primary.print,primary.alternate.print])
 assert.equal(coverage.alternatePrints,1)
 const plain={...primary,alternate:undefined}
 const upgraded=api.selectSignatures(index,[{records:[plain]},{records:[primary]}])
 assert.deepEqual(upgraded.rows.map(r=>r.print),rows.map(r=>r.print))
 assert.equal(plain.alternate,undefined)
 const different={...primary,acoustid:query.print+'-other'}
 assert.equal(api.selectSignatures(index,[{records:[plain]},{records:[different]}]).coverage.alternatePrints,0)
 assert.equal(coverage.coveredVideos,primary.videos.length+(primary.related?.length||0))
 assert(!rows.some(r=>r.print===query.print))
 const self=api.selectSignatures(index,[{records:[primary]}],primary.videos[0])
 assert.equal(self.rows.length,0)
 const w=start()
 for(const r of rows){put(w,decode(r));w.add_reference()}
 w.seal()
 const measured=new Map(),hop=1365/11025,centre=w.delay()/22050
 for(const [id,a,b,n,error,margin] of search(w,decode(query))){
  if(!measured.has(id))measured.set(id,{id,cues:[]})
  measured.get(id).cues.push({start:centre+a*hop,end:centre+(a+n)*hop,sourceStart:centre+b*hop,sourceEnd:centre+(b+n)*hop,
   frames:n,rate:1,pitch:0,reverse:false,difference:error/100,margin:margin/100})
 }
 assert.equal(measured.size,2)
 const raw=Array.from(measured.values()),result=api.groupRecordingHits(raw,rows)
 assert.equal(result.length,1)
 assert.equal(result[0].second.print,primary.alternate.print)
 assert(result[0].cues.some(c=>c.agreement&&c.agreement.to-c.agreement.from>30))
 const placed=api.placeSelection({candidates:result},55,600)
 const local=result[0].cues.find(c=>c.agreement),cue=placed.candidates[0].cues.find(c=>c.agreement)
 assert(Math.abs(cue.start-local.start-55)<.001)
 assert(Math.abs(cue.agreement.from-local.agreement.from-55)<.001)
 assert(Math.abs(cue.agreement.observation.end-local.agreement.observation.end-55)<.001)
 assert.equal(cue.sourceStart,local.sourceStart)
 assert.equal(cue.agreement.observation.sourceStart,local.agreement.observation.sourceStart)
 assert.equal(placed.candidates[0].possibleSameRecording,false)
 assert.equal(api.recordingPlan(rows).combine({groups:raw,searched:2}).work.newLeads,1)
 // A disagreement after adjusting the second clock must not count twice.
 const wrong=api.groupRecordingHits(raw,[rows[0],{...rows[1],lag:rows[1].lag+40}])
 assert(!wrong[0].cues.some(c=>c.agreement))
 const only=api.groupRecordingHits([measured.get(1)],rows)
 assert.equal(only[0].id,1)
 assert(!only[0].cues.some(c=>c.agreement))
})

test('A standalone second print retains its own playlist without splitting a paired recording into two sources',()=>{
 const primary=api.readSignaturePack(database).records.find(r=>r.videos.length&&r.alternate)
 const a=primary.videos[0],b='PrintedTwic'
 const other={...primary,...primary.alternate,alternate:undefined,videos:[b],related:undefined}
 const index=api.indexTitleGroups([{lists:[{id:'pair',count:2,rows:[
  {id:a,title:primary.title,channel:'',seconds:primary.seconds},{id:b,title:'Copy',channel:'',seconds:other.seconds}
 ]}]}])
 for(const entries of [[primary,other],[other,primary]]){
  const packs=entries.map(item=>({records:[item]}))
  const selected=api.selectSignatures(index,packs)
  assert.equal(selected.coverage.coveredVideos,2)
  assert.equal(selected.coverage.available,2)
  assert.equal(selected.coverage.alternatePrints,1)
  assert.equal(selected.rows[1].alternateOf,primary.print)
  assert.equal(api.selectSignatures(index,packs,b).rows.length,0)
  assert.equal(api.selectSignatures(index,packs,a).rows.length,0)
 }
 // An incoming pack with a different ID behind the same print must not
 // get to relabel it, expand its playlist scope or override an accepted pair.
 const conflict={...primary,acoustid:database.records.find(r=>r.acoustid!==primary.acoustid).acoustid,videos:[b],related:undefined}
 const renamed=api.selectSignatures(index,[{records:[primary]},{records:[conflict]}])
 assert.equal(renamed.coverage.coveredVideos,1)
 assert.equal(renamed.coverage.alternatePrints,1)
 assert.deepEqual(other.videos,[b])
 assert(!primary.videos.includes(b))
})

test('An alternate measurement needs a different print, a matching duration and evidence on one stable clock',()=>{
 const item=database.records.find(r=>r.alternate)
 const second=item.alternate
 const load=change=>api.readSignaturePack({...database,records:[{...item,alternate:{...second,...change}}]}).records[0]
 assert.equal(load({lag:999}).alternate.lag,second.lag)
 for(const v of [{print:item.print},{signature:item.signature,frames:item.frames},{seconds:2},{frames:3},
    {signature:controls.find(c=>c.reference!==item.print&&c.frames===second.frames).signature}])
  assert.throws(()=>load(v))
})

test('Sixteen independent AcoustID submissions align without supplying titles or a source recording',()=>{
 const w=start(),ids=database.records.map(r=>r.print)
 for(const row of database.records){put(w,decode(row));w.add_reference()}
 w.seal()
 // Only public non-audio measurements. None of these query prints belongs
 // to the index. All clocks below are measured in Chromaprint frames.
 const series=new Uint32Array(controls.length*156)
 const found=new Set()
 for(const [i,c] of controls.entries()){
  assert(!ids.includes(c.print))
  const q=decode(c),from=51+19*i
  const best=search(w,q).sort((a,b)=>b[3]-a[3])[0]
  assert.equal(ids[best[0]],c.reference)
  series.set(q.subarray(from,from+104),i*156+20)
 }
 for(const [id,q,s] of search(w,series)){
  const i=Math.floor(q/156),item=controls[i]
  if(item?.reference===ids[id] && Math.abs((q-i*156-20)-(s-51-19*i))<=10)found.add(ids[id])
 }
 assert.equal(found.size,controls.length)
})

test('PCM is interoperable with Chromaprint and anonymous audio matches past two minutes without mutating the mix',()=>{
 const demo=makeDemo(),pcm=new Float32Array(12*hz)
 demo.refs.forEach((r,i)=>pcm.set(r.pcm,i*4*hz))
 // Measured independently using libchromaprint 1.6.2 on the three original
 // project fixture takes concatenated as signed 16-bit, 44.1 kHz mono.
 const w=start(),ptr=w.audio_buffer(pcm.length)
 new Int16Array(w.memory.buffer,ptr,pcm.length).set(Int16Array.from(pcm,x=>Math.max(-32767,Math.min(32767,x*32767))))
 const n=w.measure(hz),actual=new Uint32Array(w.memory.buffer,w.measured_words(),n)
 const reference=decode(original)
 assert.equal(actual.length,reference.length)
 let changes=0
 for(let i=0;i<n;i++){
  let delta=actual[i]^reference[i]
  while(delta){changes++;delta&=delta-1}
 }
 assert(changes/n<.25)
 const song=makeNoise()(142).map(x=>x*.005)
 mix(song,2.09,pcm,.7,7,1,.8)
 mix(song,128.4,pcm,1.4,7,-(2**(2/12)),.7)
 const before=song.slice(),report=api.scanRecordingIndex(start(),[{...original,seconds:12}],song,[],()=>{})
 assert.deepEqual(song,before)
 assert.equal(report.groups.length,1)
 const cues=report.groups[0].cues
 assert(cues.some(c=>!c.reverse&&c.start<4&&c.end>7))
 assert(cues.some(c=>c.reverse&&Math.abs(c.rate-1.122)<.01&&c.start>127&&c.start<131&&c.end>133))
})

test('Short cuts align their filter centers on both clocks with and without an overlapping drum part',()=>{
 const demo=makeDemo(),pcm=new Float32Array(12*hz)
 demo.refs.forEach((r,i)=>pcm.set(r.pcm,4*i*hz))
 const drums=demo.target.pcm.map((v,i)=>v-demo.clean.pcm[i])
 for(const [duration,offset,at,drumPart] of [[1.25,2.52788,3.081084,false],[1.5,3.15685,1.108355,false],[2,.64097,1.529271,true]]){
  const input=new Float32Array(11*hz)
  if(drumPart)for(let i=0;i<input.length;i++)input[i]=drums[(i+Math.floor(.25299*hz))%drums.length]
  mix(input,at,pcm,offset,duration,1,.74)
  const {groups}=api.scanRecordingIndex(start(),[{...original,seconds:12}],input,[],()=>{})
  assert.equal(groups.length,1)
  const [cut]=groups[0].cues
  assert(cut.centred&&!cut.reverse&&cut.rate===1)
  assert(Math.abs(cut.sourceStart-cut.start-(offset-at))<.06)
  assert(cut.start>=at-.1&&cut.end<=at+duration+.1&&cut.end-cut.start>.9)
 }
})

test('A focused listening check can fill an uncovered time without moving a whole-song result or leaking to a replacement catalog',()=>{
 const demo=makeDemo(),raw=new Float32Array(12*hz)
 demo.refs.forEach((r,i)=>raw.set(r.pcm,i*4*hz))
 const rows=[{...original,print:1,seconds:12}]
 const phrase=raw.slice(3*hz,7*hz)
 const {groups}=api.scanRecordingIndex(start(),rows,phrase,[],()=>{})
 assert.equal(groups.length,1)
 const focus=at=>{
  const {cues}=api.placeSelection({candidates:groups},at,at+4).candidates[0]
  return {start:at,end:at+4,matches:[{...rows[0],cues}]}
 }
 const after=focus(136),again=focus(136.05)
 const before=structuredClone(groups)
 const result=api.combineWindowChecks(rows,groups,[focus(0),after,again],200)
 assert.deepEqual(groups,before)
 assert.equal(result.length,1)
 assert.equal(result[0].cues.length,2*groups[0].cues.length)
 assert.equal(result[0].cues[0].window,undefined)
 const last=result[0].cues.at(-1)
 assert(last.start>=136&&last.end<=140)
 assert.deepEqual(last.window,{start:136,end:140})
 assert.equal(last.sourceStart,groups[0].cues.at(-1).sourceStart)
 assert.deepEqual(api.combineWindowChecks([],[],[after],200),[])
 assert.deepEqual(api.combineWindowChecks([{...rows[0],signature:database.records[0].signature}],[],[after],200),[])
 assert.equal(api.combineWindowChecks([{...rows[0],title:'Updated label'}],[],[after],200).length,1)
})

test('Reversed cuts survive small changes in transfer speed with no forward occurrence',()=>{
 const demo=makeDemo(),raw=new Float32Array(12*hz),song=new Float32Array(24*hz)
 demo.refs.forEach((r,i)=>raw.set(r.pcm,i*4*hz))
 const moves=[{at:1.21,rate:-.978},{at:12.39,rate:-1.043}]
 const from=.8,duration=8.75
 for(const {at,rate} of moves)mix(song,at,raw,from,duration,rate,.72)
 const index=[{...original,seconds:12},...database.records.slice(-9)]
 const memo={},search=api.scanRecordingIndex(start(),index,song,[],()=>{},memo)
 assert.deepEqual(search.groups.map(g=>g.id),[0])
 for(const {at,rate} of moves){
  const cue=search.groups[0].cues.find(c=>c.start<at+4&&c.end>at+4)
  assert(cue?.reverse&&cue.layer==='mix')
  assert(Math.abs(cue.rate+rate)<.008)
  assert(Math.abs(cue.sourceStart-(from+(at+duration-cue.end)*-rate))<.35)
  assert(Math.abs(cue.sourceEnd-(from+(at+duration-cue.start)*-rate))<.35)
 }
 assert(memo.output.fine.length>0)
 assert.deepEqual(api.scanRecordingIndex(start(),index,{length:song.length},null,()=>{},{input:memo.output}),search)
})

test('Portable, vector and split searches return the same measurements and times',()=>{
 const portable=new WebAssembly.Module(readFileSync(new URL('../src/assets/signatures-scalar.wasm',import.meta.url)))
 const demo=makeDemo(),raw=new Float32Array(12*hz)
 demo.refs.forEach((r,i)=>raw.set(r.pcm,i*4*hz))
 const song=new Float32Array(11*hz)
 mix(song,1.231,raw,.503,8,1.122,.75)
 const index=[{...original,seconds:12},...database.records.slice(0,6)]
 const run=(w,part=null)=>{
  const memo={}
  const result=api.scanRecordingIndex(w,index,song,[],()=>{},memo,part)
  return {result,grids:memo.output}
 }
 const complete=run(start())
 assert(complete.result.groups.length)
 assert.deepEqual(run(new WebAssembly.Instance(portable).exports),complete)
 const main=run(start(),'main'),timing=run(start(),'tempo')
 assert(!main.grids.tempo&&!timing.grids.mix)
 assert.deepEqual({...main.grids,...timing.grids},complete.grids)
 const joined=api.finishRecordingScan(index,11,[main.result,timing.result])
 assert.deepEqual(joined,complete.result)
 const halves=['forward','reverse','tempo'].map(k=>run(start(),k))
 assert.deepEqual(api.finishRecordingScan(index,11,halves.map(s=>s.result)),complete.result)
 assert.deepEqual(api.mergeRecordingMeasures(halves.map(s=>s.grids)),complete.grids)
 const replay=api.scanRecordingIndex(start(),index,{length:song.length},null,()=>{},
  {input:{...main.grids,...timing.grids}})
 assert.deepEqual(replay,complete.result)
})

test('Isolating a short sample from a longer song preserves both clocks and excludes the surrounding material',()=>{
 const demo=makeDemo(),originals=new Float32Array(12*hz)
 demo.refs.forEach((r,i)=>originals.set(r.pcm,i*4*hz))
 const at=3.081084,duration=1.25,source=2.52788
 const whole=new Float32Array(hz*11)
 mix(whole,at,originals,source,duration,1,.74)
 const cut=whole.slice(Math.round(at*hz),Math.round((at+duration)*hz)),before=cut.slice()
 const report=api.scanRecordingIndex(start(),[{...original,seconds:12}],cut,[],()=>{})
 assert.deepEqual(cut,before)
 assert.equal(report.searched,1)
 assert.equal(report.groups.length,1)
 const [c]=api.placeSelection({candidates:report.groups},at,at+duration).candidates[0].cues
 assert(c.start>=at&&c.end<=at+duration&&c.end-c.start>.9)
 assert(Math.abs(c.sourceStart-c.start-(source-at))<.07)
 const blank=whole.slice(0,cut.length)
 assert.deepEqual(api.scanRecordingIndex(start(),[{...original,seconds:12}],blank,[],()=>{}).groups,[])
})

test('Searching each side of a repeat separately locates a short cut lost in the surrounding audio',()=>{
 const demo=makeDemo(),raw=new Float32Array(12*hz)
 demo.refs.forEach((r,i)=>raw.set(r.pcm,i*4*hz))
 const song=new Float32Array(hz*9),bed=demo.clean.pcm,at=1.2,again=5.35,duration=1.615
 // Put a different excerpt on each side of the same cut. The assessor
 // gets only the mixed song. No repeat boundary is provided.
 for(const t of [at,again]){
  const scale=t===at?.795:1.233
  for(let i=-.65*hz;i<Math.round((duration+.65)*hz);i++){
   if(i<0||i>=Math.round(duration*hz))
    song[Math.round(t*hz)+i]=.98*bed[Math.floor((3*hz+i)*scale)%bed.length]
  }
  mix(song,t,raw,1.129,duration,1,.74)
 }
 const pairs=api.passageScan.repeats(song),rows=[{...original,seconds:12}],memo={}
 const scan=api.scanRecordingIndex(start(),rows,song,pairs,()=>{},memo)
 assert.equal(scan.groups.length,1)
 const [a,b]=scan.groups[0].cues
 for(const [cue,time] of [[a,at],[b,again]]){
  assert.equal(cue.layer,'phrase')
  assert(cue.start>=time&&cue.end<=time+duration)
  assert(Math.abs(cue.sourceStart-cue.start-(1.129-time))<.05)
 }
 const replay=data=>api.scanRecordingIndex(start(),rows,{length:song.length},null,()=>{},{input:data})
 assert.deepEqual(replay(structuredClone(memo.output)),scan)
 const {cuts,...whole}=memo.output
 assert.deepEqual(replay(whole).groups,[])
 // Leaving the timing in place but removing one observation must not
 // copy the first lead across both appearances.
 const oneSide=structuredClone(memo.output)
 for(const [,other] of oneSide.cuts)for(const grid of other.phases)grid.fill(0)
 assert.deepEqual(replay(oneSide).groups,[])
})

test('An octave shift needs more than a short narrow-filter coincidence, even in reverse',()=>{
 // This grid comes from an edit of the test fixture over drums. It shares
 // 11 centred observations with an unrelated catalog transfer.
 const words=Uint32Array.of(1797038094,1746772014,1745264678,1745256486,1745207394,1744855138,
  1744855266,1812074914,1816268706,1824656050,1820396178,1820408466,
  1837329043,1837353601,1837160129,1821413891,1817219603,1813025315)
 const row=database.records.find(r=>r.print===84505536)
 const w=start()
 put(w,decode(row));w.add_reference();w.seal()
 put(w,words);w.use_signature()
 assert(w.search_centred()>0)
 const mix=[],samples=15*hz
 mix[api.recordingRates().indexOf(-.5)]=words
 const replay=()=>api.scanRecordingIndex(start(),[row],{length:samples},null,()=>{},{input:{mix,samples}})
 assert.deepEqual(replay().groups,[])
 mix[api.recordingRates().indexOf(-.5)]=decode(row).subarray(290,330)
 const confirmed=replay().groups[0].cues[0]
 assert(confirmed.reverse&&confirmed.rate===.5&&confirmed.frames>=30)
})

test('Eight centred frames at a changed speed must also peak across the original observations',()=>{
 // Two measurements of public-domain National Jukebox edits. The first
 // is a mixed passage at a reversed fifth. Its eight centred frames
 // line up with an unrelated print, but the raw timing is ambiguous.
 const mixed=Uint32Array.of(704680030,704680010,704745546,704831610,704831594,704799978,721559018,
  692195050,683870970,679676634,679697098,679500491,679504777,683732377,675340425)
 const slowed=Uint32Array.of(1635695204,1628354916,1628350564,1628211300,1628215396,1628371044,3775297636,
  1665546468,1674976212,1739791060,1739668181,1672559334,1670396646,1669343846,1669605942)
 const replay=(record,words,rate)=>{
  const w=start()
  put(w,decode(record));w.add_reference();w.seal()
  put(w,words);w.use_signature()
  assert.equal(w.search_centred(),6)
  assert.equal(new Uint32Array(w.memory.buffer,w.words(),6)[3],8)
  const mix=[],samples=15*hz
  mix[api.recordingRates().indexOf(rate)]=words
  return api.scanRecordingIndex(start(),[record],{length:samples},null,()=>{},{input:{mix,samples}}).groups
 }
 const unrelated=database.records.find(r=>r.print===13254058)
 assert.deepEqual(replay(unrelated,mixed,-(2**(7/12))),[])
 const transfer=read('../src/assets/jukebox.json').transfers.find(t=>t.id==='20378')
 const [match]=replay({...transfer,seconds:transfer.secs},slowed,2**(-1/12))
 const [cue]=match.cues
 assert(cue.centred&&cue.frames===8&&cue.pitch===-1&&!cue.reverse)
 assert(Math.abs(cue.sourceStart-(start().delay()/22050+1393*1365/11025))<.001)
})

test('Subsecond transformed cuts need independent timing or close agreement on the short filters',()=>{
 // Two unrelated intervals from the scaled noise benchmark (seed 417983).
 // The centred index proposes both, even with different carriers.
 for(const [pitch,reverse,words,source] of [
  [6,true,
   [4085122479,4059830687,4059835278,4043058062,4110298046,4122896302,3585995742,4121744142,
    4155278094,4138510142,4138511663,4138249509,4142578724,3060438068,3056304148],
   [4047383726,4051581326,4059969934,4038990734,4106042266,3585881530,3585872346,3589063498,
    3622609674,3601376026,1453891885,1453892908,1454093364,3597308980,3593110564]],
  [2,false,
   [3559434243,4096441603,4096450338,4117419554,4150968882,4142580418,4142646210,4143567299,
    4143568343,4135116007,4130925799,4114116079,4097469918,4101687262,4105880286,4105814910],
   [4097496320,4097496321,4097492787,4117676579,4159361650,4138394306,4138447810,4139352531,
    4139286771,3864564967,3860376815,3860393071,3879397467,2772060505,2688159737,2959804025]]
 ]){
  const w=start(),layer=[],samples=15*hz
  put(w,source);w.add_reference();w.seal()
  put(w,words);w.use_signature()
  assert.equal(w.search_centred(),6)
  assert.equal(new Uint32Array(w.memory.buffer,w.words(),6)[3],words.length-7)
  layer[api.recordingRates().indexOf((reverse?-1:1)*2**(pitch/12))]=Uint32Array.from(words)
  const row={frames:source.length,seconds:15,signature:encodePrint(source)}
  const scan=api.scanRecordingIndex(start(),[row],{length:samples},null,()=>{},{input:{mix:layer,samples}})
  assert.deepEqual(scan.groups,[])
 }
 // A real reverse cut with a larger average error still has a distinct
 // timing peak at the correct offset on the seven narrow classifiers.
 const source=new Float32Array(12*hz),song=new Float32Array(9*hz)
 makeDemo().refs.forEach((r,i)=>source.set(r.pcm,4*i*hz))
 mix(song,2.33918,source,7.09982,1.25,-(2**(3/12)),.72557)
 const {groups}=api.scanRecordingIndex(start(),[{...original,seconds:12}],song,[],()=>{})
 const cue=groups[0].cues[0]
 assert(cue.reverse&&cue.centred&&cue.pitch===3&&cue.frames===9&&cue.difference>3.1&&cue.end-cue.start<1)
 assert(Math.abs(cue.sourceStart-7.09982-(2.33918+1.25-cue.end)*cue.rate)<.1)
})

test('A subsecond lead in the drum-reduced layer must also fit the short filters of the original mix',()=>{
 // Filtered noise immediately after a sped-up cut. Drum reduction creates
 // a ten-frame coincidence, despite no source recording in this interval.
 const mix=[],sustained=[],samples=12*hz
 const index=api.recordingRates().indexOf(2**(5.5/12))
 mix[index]=Uint32Array.of(2644324630,2631427342,2623072526,3160127758,3160054047,3168508477,
  2845415980,2881000972,2868417036,2855830044,2922947116,2923008620,2922038244,2922005732,
  2921923744,2926118032,2934576257)
 sustained[index]=Uint32Array.of(2677874950,2631427342,2623072526,3088824590,3092945678,3101334047,
  3097139772,2845349388,2885202444,2855834172,2854789740,2871628396,2938815460,2938782948,
  2922054816,2934641808,2930390145)
 const record=database.records.find(r=>r.alternate?.print===13145201).alternate
 const w=start(),source=decode(record)
 put(w,source);w.add_reference();w.seal()
 put(w,sustained[index]);w.use_signature()
 assert.equal(w.search_centred(),6)
 const [,q,s,n]=new Uint32Array(w.memory.buffer,w.words(),6)
 assert.equal(n,10)
 assert(api.originalSupport(mix[index],source,q,s,n,1))
 const replay=()=>api.scanRecordingIndex(start(),[record],{length:samples},null,()=>{},
  {input:{mix,sustained,samples}}).groups
 assert.deepEqual(replay(),[])
 // Keep the same proposed cut and supply the original short features.
 // Perturb five wide-filter bits to avoid an exact full-band match.
 mix[index]=source.slice(s,s+n+7).map(word=>word^0x1f000000)
 const [hit]=replay()
 assert(hit.cues.some(c=>c.layer==='sustained'&&c.pitch===5.5&&c.end-c.start<1))
})

test('A sped-up two-second sample under drums is placed on the song and recording clocks',()=>{
 const demo=makeDemo(),pcm=new Float32Array(12*hz)
 demo.refs.forEach((r,i)=>pcm.set(r.pcm,4*i*hz))
 const drums=demo.target.pcm.map((v,i)=>v-demo.clean.pcm[i])
 const input=Float32Array.from({length:11*hz},(_,i)=>drums[(i+Math.round(.262*hz))%drums.length])
 const speed=2**(3/12),at=2.0258,offset=1.875
 mix(input,at,pcm,offset,2,speed,.74)
 const {groups}=api.scanRecordingIndex(start(),[{...original,seconds:12}],input,[],()=>{})
 assert.equal(groups.length,1)
 const [cut]=groups[0].cues
 assert(cut.centred&&!cut.reverse&&cut.pitch===3)
 assert(Math.abs(cut.rate-speed)<.002&&cut.start>=at-.1&&cut.end<=at+2.1)
 assert(Math.abs(cut.sourceStart-(cut.start-at)*speed-offset)<.06)
 assert(Math.abs(cut.sourceEnd-(cut.end-at)*speed-offset)<.06)
})

test('A stereo difference exposes a quieter panned source without changing playback samples or reusing another file',()=>{
 const demo=makeDemo(),originalAudio=new Float32Array(hz*12)
 demo.refs.forEach((r,i)=>originalAudio.set(r.pcm,i*4*hz))
 const n=originalAudio.length
 const center=Float32Array.from({length:n},(_,i)=>demo.target.pcm[(i+hz)%demo.target.pcm.length]*.65)
 const left=Float32Array.from(center,(v,i)=>v+originalAudio[i]*.17)
 const right=Float32Array.from(center,(v,i)=>v+originalAudio[i]*.045)
 const pcm=Float32Array.from(left,(v,i)=>(v+right[i])*.5)
 const before=pcm.slice()
 assert.equal(api.measureStereoSide(pcm,pcm,pcm),undefined)
 assert.equal(api.measureStereoSide(pcm,left,right.subarray(0,n-1)),undefined)
 assert.equal(api.measureStereoSide(center,left,right),undefined)
 const side=api.measureStereoSide(pcm,left,right)
 assert.equal(side.length,n)
 for(const [layer,channel] of [['left',left],['right',right]]){
  const lane=api.stereoListeningLane(pcm,side,layer)
  assert(lane.every((x,i)=>Math.abs(x-channel[i])<.000016))
 }
 const clip=side.subarray(1000,49000),span=pcm.subarray(1000,49000)
 const monitor=api.auditionStereoLead(span,clip,'side')
 assert.equal(monitor.length,span.length)
 assert(monitor.every(v=>Math.abs(v)<=.90001))
 assert(monitor.some(v=>Math.abs(v)>.001))
 assert.equal(Math.abs(monitor[0])+Math.abs(monitor.at(-1)),0)
 assert(monitor.every((v,i)=>Math.abs(v)<=Math.abs(clip[i])*4/32768+1e-6))
 assert.throws(()=>api.stereoListeningLane(pcm,clip,'left'),/timing/)
 const records=[{...original,seconds:12}],memo={}
 const scan=api.scanRecordingIndex(start(),records,pcm,[],()=>{},memo,null,side)
 assert(scan.stereo)
 const hit=scan.groups[0]?.cues.find(c=>c.layer==='side')
 assert(hit&&hit.frames>40&&Math.abs(hit.start-hit.sourceStart)<.2)
 assert.deepEqual(pcm,before)
 for(const layer of ['left','right','side'])assert(memo.output[layer]?.length)
 const again=api.scanRecordingIndex(start(),records,{length:n},undefined,()=>{},{input:structuredClone(memo.output)})
 assert.deepEqual(scan,again)
 const main=api.scanRecordingIndex(start(),records,pcm,[],()=>{},null,'main')
 const tempo=api.scanRecordingIndex(start(),records,pcm,[],()=>{},null,'tempo',side)
 assert.deepEqual(scan,api.finishRecordingScan(records,12,[main,tempo]))
 const grids=[]
 const parts=['forward','reverse','channels','tempo'].map(part=>{
  const cached={}
  const r=api.scanRecordingIndex(start(),records,pcm,[],()=>{},cached,part,part==='channels'?side:null)
  grids.push(cached.output)
  return r
 })
 assert.deepEqual(scan,api.finishRecordingScan(records,12,parts))
 assert.deepEqual(api.mergeRecordingMeasures(grids),memo.output)
})

test('Short filtered leads must also peak at the same frame in the unprocessed mix',()=>{
 const row=decode(original),s=20,n=9
 // The neighbouring offsets beat the distant controls on this passage.
 // Only one is the actual time of the source in the mix.
 for(const lag of [-1,0,1]){
  const mix=row.subarray(s+lag,s+lag+n)
  assert.equal(api.originalSupport(mix,row,0,s,n,1),lag===0)
 }
})

test('Drum reduction exposes a buried cut and checks the original mix at the same offset',()=>{
 const demo=makeDemo(),record=new Float32Array(12*hz)
 demo.refs.forEach((r,i)=>record.set(r.pcm,4*i*hz))
 const drums=demo.target.pcm.map((v,i)=>v-demo.clean.pcm[i])
 const input=Float32Array.from({length:11*hz},(_,i)=>drums[(i+Math.round(3.72*hz))%drums.length])
 const index=[{...original,seconds:12}]
 assert.deepEqual(api.scanRecordingIndex(start(),index,input,[],()=>{}).groups,[])
 const at=3.8289,offset=5.67173
 mix(input,at,record,offset,2,1,.7)
 const {groups}=api.scanRecordingIndex(start(),index,input,[],()=>{})
 const hit=groups[0]?.cues[0]
 assert(hit&&hit.layer==='sustained'&&hit.centred)
 assert(Math.abs((hit.sourceStart-offset)-(hit.start-at))<.06)
 assert(hit.start>=at-.1&&hit.end<=at+2.1)
})

test('Pitch and tempo can change independently under other sounds',()=>{
 const demo=makeDemo(),pcm=new Float32Array(12*hz)
 demo.refs.forEach((r,i)=>pcm.set(r.pcm,4*i*hz))
 const at=2.24,rate=1.13,semitones=-2,originalAt=1.17
 const shifted=api.snifferDSP.cut([{id:'record',pcm}],[{id:'s',asset:'record',start:0,end:12}],
   {slice:'s',rate,pitch:semitones-12*Math.log2(rate)})
 const song=Float32Array.from({length:12*hz},(_,i)=>{
  const j=i%demo.target.pcm.length
  return .61*(demo.target.pcm[j]-demo.clean.pcm[j])
 })
 mix(song,at,shifted,originalAt/rate,7.5,1,.78)
 const {groups}=api.scanRecordingIndex(start(),[{...original,seconds:12}],song,[],()=>{})
 const hit=groups[0]?.cues.find(c=>c.end-c.start>4.5)
 assert(hit&&!hit.reverse&&hit.pitch===semitones&&Math.abs(hit.rate-rate)<.035)
 assert(Math.abs(hit.sourceStart-originalAt-(hit.start-at)*rate)<.33)
 assert(Math.abs(hit.sourceEnd-originalAt-(hit.end-at)*rate)<.33)
})

test('A repeated overlay is reduced using lags measured in the target without access to the underlying layer',()=>{
 const demo=makeDemo(),source=new Float32Array(12*hz)
 demo.refs.forEach((r,i)=>source.set(r.pcm,i*4*hz))
 const song=Float32Array.from({length:16*hz},(_,i)=>demo.target.pcm[i%demo.target.pcm.length]*.65)
 mix(song,2.01,source,.171,6,1,.74)
 const pairs=api.passageScan.repeats(song)
 const report=api.scanRecordingIndex(start(),[{...original,seconds:12}],song,pairs,()=>{})
 assert(report.groups[0]?.cues.some(c=>c.layer==='residual'&&c.start<4.5&&c.end>6))
})

test('Silence, a stationary sound, and independent noise cannot earn a passage',()=>{
 const catalog=[...database.records.slice(0,16),{...original,seconds:12}]
 for(const input of [new Float32Array(hz*5),Float32Array.from({length:hz*6},(_,i)=>.3*Math.sin(i*.061)),makeNoise()(8)]){
  const result=api.scanRecordingIndex(start(),catalog,input,[],()=>{})
  assert.equal(result.searched,catalog.length)
  assert.equal(result.groups.length,0)
 }
})

test('Public lookup encodes the same measurements as Chromaprint and rejects media or another destination',async()=>{
 for(const r of [...database.records,...controls,original])
  assert.equal(encodePrint(Array.from(decode(r))),r.signature)
 const signal=new AbortController().signal
 const group=read('../src/assets/collections.json')
 const index=api.indexTitleGroups(group)
 const id='yrRT5H-Szco',entry=index.videos.get(id).row
 assert.equal(api.lookupTitles(index,'https://youtu.be/'+id,'',true)[0].id,id)
 assert.deepEqual(signaturePairs(entry)[0],['Johnny Adams','Your Love Is All I Need'])
 await assert.rejects(lookupPublicPrint({...entry,wav:'not a valid argument'},signal),e=>e.status===400)
 await assert.rejects(lookupPublicPrint({...entry,url:'https://example.org/'},signal),e=>e.status===400)
 await assert.rejects(lookupPublicPrint({...entry,seconds:-1},signal),e=>e.status===400)
})

test('The local credit directory resolves a playlist title and checks its duration before any network search',async()=>{
 const groups=read('../src/assets/collections.json')
 const {row}=api.indexTitleGroups(groups).videos.get('qT0uWNmyFUo')
 const pairs=signaturePairs(row)
 const [hit]=await directoryRecordings(row,pairs)
 assert.equal(hit.artist,'The Five Stairsteps')
 assert.equal(hit.title,"Don't Waste Your Time")
 assert.equal(hit.mbid,'d36fd568-97e6-42d2-b949-9a13d71e9598')
 assert(!('signature' in hit))
 assert(!(await directoryRecordings({...row,seconds:600},pairs)).some(r=>r.mbid===hit.mbid))
})

test('An alternate upload requires matching artist, title and duration, with ambiguous recordings left out',()=>{
 const item=database.records.find(r=>r.print===59234821)
 const row={id:'alternateId',title:item.title,channel:item.artist+' - Topic',seconds:item.seconds}
 const select=(video,rows=[item],target='')=>api.selectSignatures(api.indexTitleGroups([{lists:[{id:'alternate',count:1,rows:[video]}]}]),[{records:rows}],target)
 assert(catalogKeys(row).length)
 assert.equal(select(row).coverage.coveredVideos,1)
 assert.equal(select({...row,seconds:20}).coverage.coveredVideos,0)
 assert.equal(select({...row,channel:'Other artist - Topic'}).coverage.coveredVideos,0)
 assert.equal(select(row,[item,{...item,print:1}]).coverage.coveredVideos,0)
 assert.equal(select(row,[item],'alternateId').coverage.excludedVideos,1)
 assert.equal(item.videos.includes(row.id),false)
})


test('A loop behind changing layers can be found, without inventing a hit where the loop dropped out',()=>{
 const demo=makeDemo(),source=new Float32Array(12*hz),duration=4.1
 demo.refs.forEach((r,i)=>source.set(r.pcm,i*4*hz))
 const bed=Float32Array.from({length:hz*11},(_,i)=>demo.target.pcm[i%demo.target.pcm.length])
 const times=Array.from({length:5},(_,i)=>1.992+i*(duration+.594))
 function check(drop,sourceTime){
  const song=makeNoise()(1.992+times.length*(duration+.594)).map(x=>x*.00022)
  for(const [i,at] of times.entries()){
   if(drop)mix(song,at-.19,bed,.24,duration+.23,1,.3)
   else mix(song,at-.21,bed,(((i+1)*.5637%3.5)+sourceTime)%1.8,duration+.36,i%2?-.85:1.11,.5)
   if(!drop||i!==2)mix(song,at,source,sourceTime,duration,1,.67)
  }
  const report=api.scanRecordingIndex(start(),[{...original,seconds:12}],song,api.passageScan.repeats(song),()=>{})
  assert.equal(report.groups.length,1)
  const result=report.groups[0]
  assert(!result.possibleSameRecording)
  const found=times.map(t=>result.cues.some(h=>h.start<t+duration-.5&&h.end>t+.5))
  assert.deepEqual(found,[true,true,!drop,true,true])
  if(!drop)assert(result.cues.some(h=>h.layer==='common'))
 }
 check(false,.321)
 check(true,1.252)
})

test('Repeated use of a single phrase is distinct from a long match on both clocks',()=>{
 const cues=Array.from({length:30},(_,i)=>({start:i*4,end:i*4+4,sourceStart:1,sourceEnd:5}))
 assert.equal(api.longRecordingAlignment(cues,170,180),false)
 assert.equal(api.longRecordingAlignment([{start:1,end:103,sourceStart:4,sourceEnd:106}],170,180),true)
})


test('Cited title spans are limited to the matching public video metadata',()=>{
 const video={title:'President John F. Kennedy Inaugural Address January 20, 1961. Jfk Inauguration Speech.',channel:'John F. Kennedy - Topic'}
 const item={artist:'John F. Kennedy',title:'Inaugural Address (January 20, 1961)'}
 const spans=publicCreditSpans(video,item)
 assert.deepEqual(publicSegments(video,spans),['john f kennedy','inaugural address january 20 1961'])
 for(const change of [{artist:'Unknown'},{title:'Another recording'},{title:''}])
  assert.equal(publicCreditSpans(video,{...item,...change}),undefined)
 for(const bad of [undefined,[],[-1,4,5,9],[0,0,1,3],[0,9,0,9],[10,24,25,700],[10,24,25,57],['10',24,25,58]])
  assert.equal(publicSegments(video,bad),undefined)
})


test('An incremental check measures only changed records, remaps IDs and drops removed positives and negatives',()=>{
 const [a,b,c]=database.records
 const hit={id:1,cues:[{start:3}],possibleSameRecording:false}
 const prior=api.recordingPlan([a,b,c]).combine({searched:3,groups:[hit]})
 const renamed={...b,artist:'A revised credit',videos:[]}
 const mixed=api.recordingPlan([renamed,{...c,signature:a.signature}],prior.updated)
 assert.deepEqual(mixed.fresh,[{...c,signature:a.signature}])
 const result=mixed.combine({searched:1,groups:[]})
 assert.deepEqual(result.work,{compared:1,reused:1,removed:2,newLeads:0})
 assert.deepEqual(result.groups,[{...hit,id:0}])
 assert(!result.updated.has(a.print))
 const removed=api.recordingPlan([a,c],prior.updated).combine({searched:0,groups:[]})
 assert.deepEqual(removed.groups,[])
 assert.deepEqual(removed.work,{compared:0,reused:2,removed:1,newLeads:0})
 for(const change of [{acoustid:b.acoustid},{frames:0},{seconds:a.seconds+1}]){
  assert.equal(api.recordingPlan([{...a,...change}],prior.updated).fresh.length,1)
 }
 assert.equal(api.recordingPlan([a]).combine({searched:0,groups:[]}).updated.size,0)
})

test('Snapshots replay every measured layer against a new catalog without sending the target a second time',()=>{
 const demo=makeDemo(),source=new Float32Array(12*hz)
 demo.refs.forEach((r,i)=>source.set(r.pcm,i*4*hz))
 const song=Float32Array.from({length:16*hz},(_,i)=>demo.target.pcm[i%demo.target.pcm.length]*.65)
 mix(song,2.01,source,.171,6,1,.74)
 const pairs=api.passageScan.repeats(song),before=song.slice()
 const memo={},records=[{...original,seconds:12}]
 const first=api.scanRecordingIndex(start(),database.records.slice(0,2),song,pairs,()=>{},memo)
 assert.equal(first.searched,2)
 assert(!('measures' in first))
 const stored=structuredClone(memo.output)
 assert.equal(stored.samples,song.length)
 for(const layer of ['mix','sustained','residual','common','fine','fineShared','tempo']){
  assert(stored[layer].every(x=>x instanceof Uint32Array))
 }
 const next=api.scanRecordingIndex(start(),records,{length:song.length},undefined,()=>{},{input:stored})
 const fresh=api.scanRecordingIndex(start(),records,song,pairs,()=>{})
 assert.equal(next.groups.length,1)
 assert.deepEqual(next,fresh)
 const snapshots=[]
 const splits=['forward','reverse','tempo'].map(part=>{
  const captured={}
  const r=api.scanRecordingIndex(start(),records,song,pairs,()=>{},captured,part)
  snapshots.push(captured.output)
  return r
 })
 assert.deepEqual(api.finishRecordingScan(records,song.length/hz,splits),fresh)
 assert.deepEqual(api.mergeRecordingMeasures(snapshots),stored)
 // Saturate common buckets with other catalog positions. The alignment
 // of a given record must not depend on how many copies exist.
 const crowded=api.scanRecordingIndex(start(),Array(55).fill(records[0]),{length:song.length},undefined,()=>{},{input:stored})
 assert.equal(crowded.groups.length,55)
 for(const group of crowded.groups)assert.deepEqual(group.cues,next.groups[0].cues)
 assert.deepEqual(song,before)
 assert.throws(()=>api.scanRecordingIndex(start(),records,{length:1},undefined,()=>{},{input:stored}),/changed/)
})

test('Refreshing local checks keeps independent research separate without counting it twice or retaining the song itself',()=>{
 const code=src('recordingCatalog.ts').split('const catalogStamps=')[1].split('function currentRecordingScan(')[0]
 const scope={rows:[],videos:new Map()}
 const api=Function('soundCatalog','titleLibrary','signatureDuration','partialSignature',
  stripTypeScriptTypes('const catalogStamps='+code)+'\nreturn {rememberPublicChecks,withPreviousResearch}')(
  {select:()=>scope},{active:()=>({})},r=>r.seconds,()=>false)
 const report={publicChecks:[{}],publicSearch:{searched:1}},row=database.records[0],lead={print:row.print,origin:'public research'}
 api.rememberPublicChecks({},report,[row],[lead])
 const next={available:0,searched:0,partial:0,signatureSeconds:0,status:'empty',candidates:[]}
 const kept=api.withPreviousResearch({},report,next)
 assert.equal(kept.searched,1)
 assert.equal(kept.status,'complete')
 assert.deepEqual(kept.candidates,[lead])
 assert.equal(kept.publicChecks,report.publicChecks)
 scope.rows=[row]
 const merged=api.withPreviousResearch({},kept,{...next,searched:1,candidates:[{print:row.print}]})
 assert.equal(merged.searched,1)
 assert.equal(merged.candidates.length,1)
 assert.equal(merged.publicSearch.retained,0)
 scope.rows=[];scope.videos.set('target',row)
 const exclude=api.withPreviousResearch({youtube:{id:'target'}},merged,next)
 assert.equal(exclude.searched,0)
 assert.deepEqual(exclude.candidates,[])
})

test('Brief ambiguous cross-record coincidences do not survive adjacent-frame and resampling checks',()=>{
 // Numeric descriptors only. These single-window candidates were present
 // in the full catalog sweep before the short-match safeguards.
 const records=new Map(database.records.map(row=>[row.print,row]))
 for(const [first,second,stride] of [[26089891,97914016,0],[61822863,11683401,0],[48831996,96851520,0],
   [11691222,100076086,0],[102124542,98436317,0],[27570876,10557649,2**(-3.5/12)],[27570876,10557649,2**(-3/12)]]){
  const w=start()
  put(w,decode(records.get(second)));w.add_reference();w.seal()
  put(w,decode(records.get(first)));w.use_signature()
  const count=stride?w.search(stride):w.search_centred()
  assert.equal(count,0)
 }
})

test('Remeasuring time windows recovers strong pitch changes in the opposite direction from tempo',()=>{
 const demo=makeDemo(),reference=new Float32Array(12*hz),duration=7.5,offset=1.17
 demo.refs.forEach((r,i)=>reference.set(r.pcm,4*i*hz))
 const clips=[{pitch:-4,rate:1.199,at:1.687},{pitch:6,rate:.925,at:13.482}]
 const song=Float32Array.from({length:22*hz},(_,i)=>{
  const j=i%demo.target.pcm.length
  return .61*(demo.target.pcm[j]-demo.clean.pcm[j])
 })
 for(const {pitch,rate,at} of clips){
  const shifted=api.snifferDSP.cut([{id:'input',pcm:reference}],[{id:'s',asset:'input',start:0,end:12}],
   {slice:'s',rate,pitch:pitch-12*Math.log2(rate)})
  mix(song,at,shifted,offset/rate,duration,1,.78)
 }
 const memo={},record={...original,seconds:12}
 const data=api.scanRecordingIndex(start(),[record],song,[],()=>{},memo)
 assert.equal(data.groups.length,1)
 for(const {pitch,rate,at} of clips){
  const cue=data.groups[0].cues.find(c=>Math.abs(c.start-at)<2&&c.end-c.start>4)
  assert(cue&&cue.layer==='tempo'&&!cue.reverse)
  assert.equal(cue.pitch,pitch)
  assert(Math.abs(cue.rate-rate)<.035)
  assert(Math.abs(cue.sourceStart-offset-(cue.start-at)*rate)<.36)
  assert(Math.abs(cue.sourceEnd-offset-(cue.end-at)*rate)<.36)
 }
 assert.deepEqual(api.scanRecordingIndex(start(),[record],{length:song.length},null,()=>{},{input:memo.output}),data)
})

test('A measured foreground can expose a separate one-off recording underneath, with both clocks intact',()=>{
 const demo=makeDemo(),quieter=new Float32Array(hz*12)
 demo.refs.forEach((r,i)=>quieter.set(r.pcm,4*hz*i))
 const pcm=makeNoise()(15),foreground={at:0,duration:14,rate:1,sourceStart:.5,sourceEnd:14.5,reverse:false,polarity:1}
 const song=new Float32Array(hz*14)
 mix(song,0,pcm,.5,14,1,2.7)
 const sources=[{link:foreground,pcm}]
 const check=()=>api.scanRecordingIndex(start(),[{...original,seconds:12}],song,[],()=>{},null,null,null,sources)
 const alone=check()
 assert.equal(alone.reducedSeconds,0)
 assert.deepEqual(alone.groups,[])
 mix(song,3.1,quieter,.913,8,-1,.34)
 const before=song.slice()
 const masked=api.scanRecordingIndex(start(),[{...original,seconds:12}],song,[],()=>{})
 assert.deepEqual(masked.groups,[])
 const second=check()
 assert.equal(second.searched,1)
 const cue=second.groups[0]?.cues.find(h=>h.layer==='under'&&h.reverse)
 assert(cue&&cue.frames>=16&&cue.end-cue.start>3)
 assert(Math.abs((11.1-cue.start+.913)-cue.sourceEnd)<.2)
 assert(Math.abs((11.1-cue.end+.913)-cue.sourceStart)<.2)
 assert(second.reducedSeconds>4&&second.reducedSeconds<9)
 assert(!('samples' in second))
 assert.deepEqual(song,before)
 // An incorrect clock must not create a plausible reduction.
 assert.equal(api.scanRecordingIndex(start(),[{...original,seconds:12}],song,[],()=>{},null,null,null,
    [{link:{...foreground,reverse:true},pcm}]).reducedSeconds,0)
})

test('An interval entirely in a silent gap remains silent when the next catalog is checked',()=>{
 const pcm=new Float32Array(11*hz)
 pcm.fill(.12,hz,2*hz)
 pcm.fill(-.5,7*hz,9*hz)
 const mask=api.audibleBlocks(pcm)
 assert.equal(api.audiblePart(mask,2.2,6.9),0)
 assert.equal(api.audiblePart(mask,7.5,8.5),1)
 assert.equal(api.audiblePart(mask,1.5,2.5),.5)
})

test('Underneath uses only phase-aligned sample ranges, and requires the same loaded source',()=>{
 const read=src('recordingCatalog.ts')
 const helpers=stripTypeScriptTypes(read.slice(read.indexOf('function foregroundSegments('),read.indexOf('async function checkUnderSources(')))
 const trail=new WeakMap()
 const {foregroundSegments,previewForeground,hearUnderSource}=Function('snifferDSP','windowTrail','frame',
   helpers+'\nreturn {foregroundSegments,previewForeground,hearUnderSource}')(api.snifferDSP,trail,x=>Math.round(hz*x))
 const noise=makeNoise(),a={id:'outside',name:'Never transferred',pcm:noise(12)},quiet=noise(10)
 const link={asset:a.id,method:'phase',phaseEvidence:11,observations:60,at:.82,duration:6,
   sourceStart:2.25,sourceEnd:8.25,rate:1,reverse:false,polarity:1}
 const track={pcm:new Float32Array(hz*9)}
 mix(track.pcm,link.at,a.pcm,2.25,6,1,.9)
 mix(track.pcm,1.3,quiet,1,5,1,.27)
 const before=track.pcm.slice(),replay=new WeakMap(),rejects=[{method:'spectral'},{asset:'another'},{pitch:2},{phaseEvidence:3},{duration:.8}]
 assert.equal(foregroundSegments([{a,tracks:rejects.map(change=>({...link,...change}))}],replay).length,0)
 const segments=foregroundSegments([{a,tracks:[link,{...link,method:'joint',phaseEvidence:7}]}],replay)
 assert.equal(segments.length,1)
 assert.equal(segments[0].pcm.length,6*hz+32)
 assert.deepEqual(Object.keys(segments[0]).sort(),['link','pcm'])
 assert(!/outside|Never transferred/.test(JSON.stringify(segments[0].link)))
 assert.notEqual(segments[0].pcm.buffer,a.pcm.buffer)
 const cue={layer:'under',start:1.35,end:5.7,sourceStart:9.35,sourceEnd:13.7,reverse:false}
 const project={target:track,refs:[a]},report={}
 trail.set(report,{windows:[{under:true,replay,matches:[{cues:[cue]}]}]})
 const [from,to]=[hz*2+509,hz*4-280]
 const full=api.snifferDSP.reducedBlocks(track.pcm,segments).samples
 const part=hearUnderSource(project,report,{archiveObservation:cue},from,to)
 assert(part&&part.some(Boolean))
 assert.deepEqual(part,full.slice(from,to))
 assert.deepEqual(track.pcm,before)
 assert.equal(previewForeground(project,report,{agreement:{observation:cue}}).length,1)
 assert.equal(hearUnderSource(project,{...report},cue,from,to),undefined)
 assert.equal(hearUnderSource(project,report,{...cue,start:1.5},from,to),undefined)
 project.refs=[]
 assert.equal(hearUnderSource(project,report,cue,from,to),undefined)
 project.refs=[{...a,pcm:a.pcm.slice()}]
 assert.equal(hearUnderSource(project,report,cue,from,to),undefined)
})

test('Astra can report channel and playlist coverage without double counting or exposing disabled entries',()=>{
 const stuff=stripTypeScriptTypes(src('soundTools.ts'))
 const {enabledSoundLists,soundListCoverage}=Function(stripTypeScriptTypes(src('collectionIndex.ts'))+'\n'+stuff+
    '\nreturn {enabledSoundLists,soundListCoverage}')()
 const groups=read('../src/assets/collections.json'),index=api.indexTitleGroups(groups)
 const all=api.selectSignatures(index,[database]),a=enabledSoundLists(groups,new Set())
 const rows=soundListCoverage(a,index,all,all)
 const group=rows.find(r=>r.list==='@soulhawk'),lost=rows.find(r=>r.list===groups[1].key)
 assert.equal(group.videos,1313)
 assert.equal(lost.videos,162)
 assert.equal(group.videos+lost.videos-index.videos.size,11)
 assert.equal(rows.length,index.lists.size+1)
 for(const r of rows){
  assert.equal(r.videos,r.bySound+r.titleOnly+r.excluded)
  assert.equal(r.bySound,r.similarLength+r.differentLength)
 }
 const skip=enabledSoundLists(groups,new Set(['@soulhawk']))
 assert.deepEqual([...skip.keys()],[groups[1].key])
 const id=[...all.videos.keys()][0]
 const noSelf=api.selectSignatures(index,[database],id)
 assert(soundListCoverage(a,index,noSelf,all,id).some(r=>r.excluded))
 const titleOnly=[...index.videos.keys()].find(v=>!all.videos.has(v)&&!all.related.has(v))
 assert(titleOnly)
 const filtered=api.selectSignatures(index,[database],titleOnly)
 assert.equal(filtered.coverage.excludedVideos,1)
 assert.equal(filtered.coverage.titlesOnly,all.coverage.titlesOnly-1)
 assert.equal(filtered.coverage.coveredVideos,all.coverage.coveredVideos)
 assert(soundListCoverage(a,index,filtered,all,titleOnly).some(r=>r.excluded===1))
 assert.equal(api.selectSignatures(index,[database],'outsideList').coverage.excludedVideos,0)
})

test('Two distinct phase clocks expose a third layer. Replay needs both original sources and keeps the song unchanged',()=>{
 const read=src('recordingCatalog.ts')
 const helpers=stripTypeScriptTypes(read.slice(read.indexOf('function foregroundSegments('),read.indexOf('async function checkUnderSources(')))
 const trail=new WeakMap()
 const {foregroundSegments,hearUnderSource,previewForeground}=Function('snifferDSP','windowTrail','frame',
  helpers+'\nreturn {foregroundSegments,hearUnderSource,previewForeground}')(api.snifferDSP,trail,t=>Math.round(t*hz))
 const noise=makeNoise(),a={id:'a',pcm:noise(14)},b={id:'b',pcm:noise(14)},c=noise(14)
 const pcm=new Float32Array(hz*10)
 mix(pcm,0,a.pcm,.4,10,1,.9)
 mix(pcm,.2,b.pcm,.9,9.5,-1,.5)
 const clock=(a,at,from,duration,reverse)=>({a,tracks:[{asset:a.id,method:'phase',phaseEvidence:12,observations:90,
  pitch:0,at,duration,sourceStart:from,sourceEnd:from+duration,rate:1,reverse,polarity:1}]})
 const front=clock(a,0,.4,10,false),middle=clock(b,.2,.9,9.5,true),replay=new WeakMap()
 assert.equal(foregroundSegments([front,front],new WeakMap(),2).length,0)
 assert.equal(foregroundSegments([front,middle],new WeakMap(),3).length,0)
 const segments=foregroundSegments([front,front,middle],replay,2)
 assert.equal(segments.length,2)
 const empty=api.snifferDSP.reducedBlocks(pcm,segments)
 assert(!empty.weights.some(Boolean))
 mix(pcm,.5,c,.77,8.6,1,.21)
 const before=pcm.slice(),full=api.snifferDSP.reducedBlocks(pcm,segments)
 assert(full.weights.filter(Boolean).length>22)
 assert(!api.snifferDSP.reducedBlocks(pcm,[segments[0],segments[0]]).weights.some(Boolean))
 let diff=0,power=0
 for(let i=hz;i<8*hz;i++){
  const wanted=.21*c[i+Math.round(.27*hz)]
  power+=wanted*wanted;diff+=(full.samples[i]-wanted)**2
 }
 assert(diff<power*.06)
 const report={},cue={layer:'under',reducedLayers:2,start:1.4,end:5.7,sourceStart:8,sourceEnd:12.3,reverse:false}
 const spans=segments.map(({link:m})=>[m.at,m.at+m.duration])
 trail.set(report,{windows:[{under:true,depth:2,spans,replay,matches:[{cues:[cue]}]}]})
 const p={target:{pcm},refs:[b,a]}
 const from=hz*2+91,to=hz*4-102
 assert.deepEqual(hearUnderSource(p,report,cue,from,to),full.samples.slice(from,to))
 assert.equal(previewForeground(p,report,{...cue,reducedLayers:1}).length,0)
 for(const refs of [[a],[b],[a,{...b,pcm:b.pcm.slice()}]]){
  assert.equal(previewForeground({...p,refs},report,cue).length,0)
  assert.equal(hearUnderSource({...p,refs},report,cue,from,to),undefined)
 }
 assert.deepEqual(pcm,before)
})
