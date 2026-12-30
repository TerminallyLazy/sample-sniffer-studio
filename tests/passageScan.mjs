import {makeNoise,mix} from './signals.js'
import {makeDemo} from './fixture.js'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
import {test} from 'node:test'

const hz=44100
const read=file=>readFileSync(new URL('../src/'+file,import.meta.url),'utf8')
const {continuousPhases,scan,traceData,traceReport,timelineCoverage,traceBatch,traceListeningMedia}=Function([
 read('dsp.js'),read('forensics.js'),read('passageScan.js'),read('reconcile.js'),
 stripTypeScriptTypes(read('traceData.ts')),stripTypeScriptTypes(read('perception.ts')),
 `const secs=a=>a.pcm.length/44100,frame=t=>Math.round(44100*t)
 const toB64=b=>Buffer.from(b).toString('base64')
 return {continuousPhases:passageScan.continuousPhases,traceData,traceReport,timelineCoverage,traceBatch,traceListeningMedia,scan:(target,refs,windows=[],progress,cache,save)=>reconcileChops(target,refs,windows,progress,passageScan,cache,save)}`
].join('\n'))()
const near=(actual,want,delta=.022)=>assert.ok(Math.abs(actual-want)<=delta,actual+' differs from '+want)

test('A continuous phase path stays one passage while genuine edits and loop restarts stay separate',()=>{
 // Observations either side of a foreground sound in a 0.96x transfer.
 const a={asset:'take',at:4205023/hz,duration:103988/hz,sourceStart:34.009569160997735,
  sourceEnd:36.27326530612245,rate:.9599991924939876,pitch:0,reverse:false,polarity:1,
  observations:118,phaseEvidence:21.40231101108255,method:'phase',clip:'one'}
 const b={...a,at:97.71,duration:2.3780045351473924,sourceStart:a.sourceEnd,
  sourceEnd:38.55614512471655,rate:.960002607558813,observations:116,phaseEvidence:16.488793768398153,clip:'two'}
 const original=structuredClone([a,b])
 const joined=continuousPhases([a,b])
 assert.equal(joined.length,1)
 const [track]=joined
 near(track.at+track.duration,b.at+b.duration,1e-9)
 assert.equal(track.sourceStart,a.sourceStart)
 assert.equal(track.sourceEnd,b.sourceEnd)
 assert.equal(track.observations,234)
 near(track.rate,.96,.00001)
 assert.deepEqual([a,b],original)
 const reversed=continuousPhases([{...a,reverse:true,at:0,sourceStart:b.sourceStart,sourceEnd:b.sourceEnd,duration:b.duration,rate:b.rate},
   {...b,reverse:true,at:b.duration,sourceStart:a.sourceStart,sourceEnd:a.sourceEnd,duration:a.duration,rate:a.rate}])
 assert.equal(reversed.length,1)
 near(reversed[0].rate,track.rate,1e-9)
 for(const changed of [
  {at:b.at+1/hz},{sourceStart:b.sourceStart+1/hz},{sourceStart:a.sourceStart,sourceEnd:a.sourceEnd},
  {method:'spectral'},{reverse:true},{rate:1.01},{sourceEnd:b.sourceEnd+.01},{pitch:2},
  {polarity:-1},{asset:'other'},{nativeOffset:42}
 ])assert.equal(continuousPhases([a,{...b,...changed}]).length,2)
})

test('Five sources, reversed and sped-up cuts, simultaneous layers and a sixth unrelated recording without an arrangement',()=>{
 const noise=makeNoise()
 const refs=Array.from({length:5},(_,i)=>({id:'rec'+i,name:'Same title',pcm:noise(7)}))
 const target={id:'t',pcm:noise(28).map(v=>v*.025)}
 const expected=[]
 for(const [i,ref] of refs.entries()){
  const plan=[[.45+i*2,1.117,1.08,1],[11.2+i*1.8,3.51,.65,[1.265,-.725,-1.12,.825,1.43][i]],[21.8+i*.2,4.5,1.35,1],[24.2,2.22,1,1]]
  for(const [at,start,d,rate] of plan){
   mix(target.pcm,at,ref.pcm,start,d,rate)
   expected.push({asset:ref.id,at,start,d,rate})
  }
 }
 refs.push({id:'other',name:'Extra',pcm:noise(8)})
 const original=target.pcm.slice(),progress=[]
 const result=scan(target,refs,[],v=>progress.push(v))
 assert.deepEqual(target.pcm,original)
 assert.equal(result.truncated,false)
 assert.equal(result.scannedSeconds,28)
 assert.deepEqual(result.checkedReferences,refs.map(a=>a.id))
 assert.deepEqual(progress,[...progress].sort((a,b)=>a-b))
 assert.equal(progress.at(-1),1)
 assert.deepEqual(result.edits,[])
 assert.equal(result.matches.length,expected.length)
 for(const {asset,at,start,d,rate} of expected){
  const hit=result.matches.find(m=>m.asset===asset&&Math.abs(m.at-at)<.05)
  assert(hit,'Missing '+asset+' at '+at)
  assert(hit.windowOnly&&hit.method==='phase')
  near(hit.at+hit.duration,at+d)
  near(hit.sourceStart,start)
  near(hit.sourceEnd,start+d*Math.abs(rate))
  near(hit.rate,Math.abs(rate),.002)
  assert.equal(hit.reverse,rate<0)
 }
 const data=traceData({target,refs},result.matches,result)
 assert.equal(data.sources,5)
 assert.deepEqual(data.rows.map(r=>r.links.length),[4,4,4,4,4,0])
 assert.equal(data.rows[5].state,'no verified passage')
 assert.equal(data.links.filter(m=>m.at<=24.5&&m.at+m.duration>24.5).length,5)
 const report=traceReport(data)
 assert(report.ready)
 assert.equal(report.passageCount,20)
 assert.equal(report.peakLayers,5)
 assert.deepEqual(report.peakOverlap.rows,[1,2,3,4,5])
 assert.equal(report.passages.filter(p=>p[5]<0).length,2)
 assert.equal(report.nextOffset,null)
 near(report.layeredSeconds,2.75,.04)
 near(report.mappedSeconds,5*1.73+2.15+1,.04)
})
test('A new source joins a cached scan without losing repeats, layers, or duplicate checks',()=>{
 const noise=makeNoise(),a={id:'a',pcm:noise(4)},b={id:'b',pcm:noise(4)}
 const song={id:'target',pcm:noise(6).map(v=>v*.02)}
 mix(song.pcm,.4,a.pcm,1.3,1,1)
 mix(song.pcm,3,a.pcm,1.3,1,1)
 mix(song.pcm,3,b.pcm,.45,1,1)
 const spans=[{id:'one',at:.4,duration:1},{id:'two',at:3,duration:1}]
 const cache=[],extra=[]
 const first=scan(song,[a],spans,undefined,[],data=>cache.push(data))
 assert.equal(first.matches.length,2)
 const added=scan(song,[a,b],spans,undefined,cache,data=>extra.push(data))
 assert.deepEqual(extra.map(x=>x.id),['b'])
 assert.deepEqual(added,scan(song,[a,b],spans))
 assert.equal(added.matches.length,3)
 assert(!added.edits.some(m=>m.clip==='two'))
 const next=scan(song,[a,b,{...a,id:'same'}],spans,undefined,[...cache,...extra])
 assert.deepEqual(next.ambiguousReferences.sort(),['a','same'])
 assert.deepEqual(next.matches.map(m=>m.asset),['b'])
 const shifted=spans.map(c=>({...c,at:c.at+.1,duration:.8}))
 const tracks=[...cache,...extra].map(({id,tracks})=>({id,tracks}))
 assert.deepEqual(scan(song,[a,b],shifted,undefined,tracks),scan(song,[a,b],shifted))
})
test('A late, polarity-inverted repeat survives a long clip and more than 128 cuts. Copies are never a second layer',()=>{
 const noise=makeNoise(),ref={id:'a',name:'Take',pcm:noise(6)}
 const target={id:'song',pcm:new Float32Array(22*hz)}
 mix(target.pcm,1,ref.pcm,.422,.6,1,-.8)
 mix(target.pcm,20.6,ref.pcm,.422,.6,1,-.5)
 const duplicate={id:'different',pcm:target.pcm.map(x=>x*-.33)}
 const placements=Array.from({length:200},(_,i)=>({id:'cut'+i,at:i*.1,duration:.1}))
 placements.push({id:'long',at:16,duration:6})
 const result=scan(target,[ref,duplicate],placements)
 assert.equal(result.checked,201)
 assert.deepEqual(result.ignoredReferences,['different'])
 assert.equal(result.truncated,false)
 assert.equal(result.matches.length,2)
 for(const [i,m] of result.matches.entries()){
   near(m.at,i?20.6:1);near(m.sourceStart,.422)
   assert.equal(m.reverse,false)
   assert.equal(m.polarity,-1)
   assert.equal(m.asset,'a')
 }
 const twin={...ref,id:'other',pcm:ref.pcm.slice()}
 const tied=scan(target,[twin,ref])
 assert.deepEqual(tied.matches,[])
 assert.deepEqual(tied.ambiguousReferences.sort(),['a','other'])
})
test('Astra pages the same ordered occurrences as the map, with gaps and layer times counted once',()=>{
 const take=(id,n)=>({id,name:id,pcm:{length:n*hz}})
 const target=take('mix',400),refs=[take('a',200),take('b',200)]
 const links=Array.from({length:399},(_,i)=>({at:i,asset:refs[i%2].id,sourceStart:3,sourceEnd:3.5,duration:.5,rate:1,windowOnly:true}))
 const invalid=[{...links[0],at:400},{...links[0],asset:'mix'},{...links[0],asset:'deleted'},{...links[0],sourceEnd:201},{...links[0],at:NaN}]
 const data=traceData({target,refs},[...invalid,...links.reverse()],{checkedReferences:['a','b']})
 const a=traceReport(data),b=traceReport(data,a.nextOffset),c=traceReport(data,b.nextOffset)
 assert.equal(a.passageCount,399)
 assert.equal(a.mappedSeconds,199.5)
 assert.equal(a.gapCount,399)
 assert.equal(c.nextOffset,null)
 assert.deepEqual([...a.passages,...b.passages,...c.passages].map(row=>row[1]),Array.from({length:399},(_,i)=>i))
 for(const change of [{pending:true},{partial:true},{problem:'Failed'}])assert.equal(traceReport({...data,...change}).ready,false)
 const overlaps=[{at:1,duration:3},{at:2,duration:3},{at:3,duration:4},{at:7,duration:1}]
 assert.deepEqual(timelineCoverage(overlaps,9),{seconds:7,overlap:3,gaps:[[0,1],[8,9]]})
 const adjacent=[{asset:'same',at:0,duration:2},{asset:'same',at:1,duration:2},{asset:'other',at:1.5,duration:1}]
 assert.deepEqual(timelineCoverage(adjacent,4),{seconds:3,overlap:1,gaps:[[3,4]]})
})

test('All four instruments remain traceable through a busy mix and a short drum cut',()=>{
 const demo=makeDemo(),refs=demo.refs.slice()
 refs.push({id:'kit',name:'Drums',pcm:demo.target.pcm.map((x,i)=>x-demo.clean.pcm[i])})
 const target={id:'edit',pcm:new Float32Array(hz*5)}
 for(const [i,start] of [.5,.1,1,1].entries())mix(target.pcm,.5,refs[i].pcm,start,2.25,1,i===3?.95:.36)
 mix(target.pcm,3.5,refs[3].pcm,2.5,.12,1,.86)
 refs.splice(1,0,{id:'other',name:'Unrelated',pcm:makeNoise()(3)})
 const result=scan(target,refs),data=traceData({target,refs},result.matches,result)
 const report=traceReport(data)
 assert.deepEqual(report.peakOverlap.rows,[1,3,4,5])
 near(report.layeredSeconds,2.25,.065)
 near(report.peakOverlap.targetEnd-report.peakOverlap.targetStart,2.25,.065)
 assert.equal(data.rows[1].links.length,0)
 assert.ok(data.rows[4].links.some(m=>Math.abs(m.at-3.5)<.06&&m.duration<.2))
})

test('A shorter piece of a fully explained take cannot become an independent layer',()=>{
 const noise=makeNoise(),a={id:'master',name:'Original',pcm:noise(4)},b={id:'excerpt',name:'Another file',pcm:noise(3)}
 b.pcm.set(a.pcm.subarray(hz,2*hz),hz)
 const target={id:'song',pcm:new Float32Array(4*hz)}
 mix(target.pcm,.25,a.pcm,.5,2.75,1,.64)
 assert.ok(scan(target,[b]).matches.length)
 assert.deepEqual(scan(target,[a,b]).matches.map(m=>m.asset),['master'])
})

test('All 128 source rows receive actual paired audio exactly once, across pages of repeats',()=>{
 const noise=makeNoise(),target={id:'mix',pcm:noise(4)}
 const refs=Array.from({length:128},(_,i)=>({id:'r'+i,name:'Take',pcm:noise(.22)}))
 const links=Array.from({length:521},(_,i)=>({asset:refs[i%128].id,at:.2+Math.floor(i/128)*.5,
  duration:.1,sourceStart:.06,sourceEnd:.16,reverse:i%2===1,rate:1,windowOnly:true}))
 const data=traceData({target,refs},links,{checkedReferences:refs.map(r=>r.id)})
 const rows=[],passages=[]
 let offset=0
 do{
  const page=traceBatch(data,offset),report=traceReport(data,offset,page.limit)
  assert.ok(page.rows.length<=4&&page.limit<=192&&page.limit>0)
  const media=traceListeningMedia(data,target,page.rows)
  for(const check of media.sourceChecks){
   rows.push(check.row)
   const ref=refs[check.row-1]
   assert.equal(check.asset,ref.id)
   const wav=Buffer.from(media.audio[check.wav[1]-1],'base64')
   assert.equal(wav.toString('ascii',0,4),'RIFF')
   assert.equal(wav.length,44+hz*.1*2)
   const y=ref.pcm[Math.round(hz*.06)]
   assert.equal(wav.readInt16LE(44),Math.round(y*(y<0?32768:32767)))
  }
  passages.push(...report.passages)
  offset=report.nextOffset
 }while(offset!=null)
 assert.deepEqual(rows,refs.map((_,i)=>i+1))
 assert.deepEqual(passages,traceReport(data,0,links.length).passages)
 assert.equal(new Set(data.rows.map(r=>r.color)).size,128)
 assert.equal(data.peak.rows.length,128)
 near(data.overlap,.5)
})

test('A shared narrow note with independent detail is no evidence for a short cut on another record',()=>{
 const noise=makeNoise(),duration=.084,take={id:'song',pcm:noise(1)},other={id:'other',pcm:noise(1)}
 const samples=Math.round(hz*duration)
 for(let i=0;i<samples;i++){
  const t=i/hz
  const value=.41*Math.sin(Math.PI*2*(543+38*Math.sin(t*33))*t)+.09*Math.sin(Math.PI*2*(1080+60*Math.sin(t*33))*t)
  take.pcm[i+hz*.2]+=value
  other.pcm[i+hz*.3]+=value
 }
 const clip={id:'one',at:.2,duration}
 assert.deepEqual(scan(take,[other],[clip]).matches,[])
 const right={id:'right',pcm:other.pcm.slice()}
 right.pcm.set(take.pcm.subarray(hz*.2,hz*.2+samples),hz*.3)
 const hits=scan(take,[right],[clip]).matches
 assert.equal(hits.length,1)
 near(hits[0].sourceStart,.3)
})

test('Timing refinement rejects a duplicate under a reversed transfer and keeps a real quieter layer',()=>{
 const noise=makeNoise(),pcm=noise(3),quiet=noise(1)
 const main={at:0,duration:2,asset:'main',sourceStart:.5-4/hz,sourceEnd:2.5-4/hz,rate:1,reverse:true,polarity:1}
 const cut={at:.5,duration:.45,asset:'short',sourceStart:.3,sourceEnd:.75,rate:1,reverse:false}
 const song=new Float32Array(2*hz)
 mix(song,0,pcm,.5,2,-1,.62)
 const copy=quiet.slice()
 copy.set(song.subarray(hz*.5,hz*.95),.3*hz)
 const audio=new Map([['main',pcm],['short',copy]])
 const dsp=Function(read('dsp.js')+';return snifferDSP')()
 const fit=dsp.fitLayer(main,pcm,song,hz*.5,hz*.45)
 assert(fit&&fit.leftOver<1e-7)
 assert(dsp.explainedByLayer(cut,main,song,audio))
 mix(song,.5,quiet,.3,.45,1,.012)
 audio.set('short',quiet)
 const f=dsp.fitLayer(main,pcm,song,hz*.5,hz*.45)
 assert(f.leftOver<.002&&f.leftOver>1e-7)
 assert(!dsp.explainedByLayer(cut,main,song,audio))
})
