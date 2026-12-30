import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes as strip} from 'node:module'

const source=name=>readFileSync(new URL('../src/'+name,import.meta.url),'utf8')
const code=[source('recordingCodec.js'),strip(source('recordingCatalog.ts').split('const soundCatalog=')[0]),
 strip(source('stemFission.ts')),
 'return {searchStemLayers,stemSections,mergeStemHits,hearStemLayer,currentStemSearch,separateStemWindows}'].join('\n')
const api=Function('analysisDefaults','studioBridge','runSignatureWorker',code)
const hz=44100,abort=()=>new AbortController().signal
const row=(print,extra={})=>({print,signature:'s'+print,seconds:90,frames:700,...extra})
const target=()=>({pcm:new Float32Array(hz*4).fill(.5)})
const cue=(start,length=2,extra={})=>({start,end:start+length,sourceStart:24,sourceEnd:24+length,rate:1,reverse:false,layer:'mix',...extra})
const group=(id,...cues)=>({id,cues,possibleSameRecording:false})
const quiet=()=>{}

test('Overlapping helper requests preserve the song clock across every seam and the final sample',async()=>{
 const {stemSections,separateStemWindows}=api()
 for(const n of [hz/2,4*hz,64*hz,64*hz+1,120*hz+1,152*hz,1080*hz,3600*hz]){
  let next=0
  for(const {from,to,first,last} of stemSections(n)){
   assert.equal(first,next)
   assert.equal(from%(4*hz),0)
   assert(to-from<=64*hz&&to-from>=hz/2)
   assert(first>=from&&last<=to&&first<last)
   assert(from===0||first-from===hz*4)
   assert(to===n||to-last===hz*4)
   next=last
  }
  assert.equal(next,n)
 }
 const pcm=new Float32Array(120*hz+17)
 for(let i=0;i<pcm.length;i++)pcm[i]=i/pcm.length
 const requests=[]
 const result=await separateStemWindows(pcm,{separate(piece){
  requests.push(piece.length)
  const out=piece.slice()
  if(piece.byteOffset)out.fill(-1,0,hz*4)
  if(piece.byteOffset+piece.byteLength!==pcm.byteLength)out.fill(-1,-hz*4)
  return out
 }},abort(),quiet)
 assert.deepEqual(requests,[64*hz,64*hz,8*hz+17])
 assert.deepEqual(result,pcm)
})

test('Mix timing wins across alternate prints. Independent overlaps and later edits survive only once',()=>{
 const {mergeStemHits}=api()
 const mix=[group(0,cue(2))]
 const controls=structuredClone(mix)
 const extra=cue(6,2,{layer:'sustained',reverse:true})
 const passes=[{layer:'instrumental',groups:[
   group(0,cue(1.8),extra),group(1,cue(2.3)),group(2,cue(2)),group(3,cue(4,.81)),group(4,cue(9,1,{landmarkSupport:true})),group(5,cue(2))
 ]},{layer:'vocals',groups:[group(0,cue(6.03)),group(2,cue(10))]}]
 const rows=[row(1),row(2,{alternateOf:1}),row(3),row(4),row(5),row('jukebox-7',{archiveOf:1})]
 const hits=mergeStemHits(mix,passes,rows,16)
 assert.deepEqual(mix,controls)
 assert.deepEqual(hits.map(h=>h.id),[0,2,4])
 assert.deepEqual(hits[0].cues,[cue(2),{...extra,stem:'instrumental'}])
 assert.deepEqual(hits[1].cues.map(c=>c.stem),['instrumental','vocals'])
 assert.equal(hits[2].cues[0].landmarkSupport,true)
})

test('One estimate serves both searches and A/B. Updates check new measurements and a new target separates afresh',async()=>{
 const settings={stemFission:true},requests=[],checked=[]
 const helper={async stemSession(){return {device:'mps',separate(pcm){requests.push(pcm.length);return new Float32Array(pcm.length).fill(.125)}}}}
 const {searchStemLayers,hearStemLayer,currentStemSearch}=api(settings,helper,async (pcm,pairs,rows,signal,progress,cache)=>{
  assert.deepEqual(pairs,[])
  assert.equal(cache,false)
  checked.push([pcm[0],rows.map(r=>r.print)])
  return {searched:rows.length,groups:[group(0,cue(1))]}
 })
 const song=target()
 const run=(rows,asset=song)=>searchStemLayers(asset,rows,[],abort(),quiet)
 const first=await run([row(1)])
 assert.equal(first.status,'complete')
 assert.equal(first.searched,1)
 assert.deepEqual(first.layers,['instrumental','vocals'])
 assert.equal(first.groups.length,1)
 const report={status:'complete',stemFission:first}
 assert.equal(currentStemSearch(song,report),true)
 const hear=layer=>hearStemLayer(song,report,layer,100,105,abort())
 const estimate=await hear('vocals')
 estimate.fill(5)
 assert.deepEqual(await hear('vocals'),new Float32Array(5).fill(.125))
 assert.deepEqual(await hear('instrumental'),new Float32Array(5).fill(.375))
 assert.equal(song.pcm[100],.5)
 const second=await run([row(1),row(2)])
 assert.equal(second.checks[0].reused,1)
 assert.equal(second.checks[1].compared,1)
 assert.deepEqual(second.groups.map(g=>g.id),[0,1])
 const repeat=await run([row(2)])
 assert.deepEqual(repeat.groups.map(g=>g.id),[0])
 assert.deepEqual(checked,[[.375,[1]],[.125,[1]],[.375,[2]],[.125,[2]]])
 assert.equal(requests.length,1)
 settings.stemFission=false
 assert.equal(currentStemSearch(song,report),false)
 assert.equal((await run([row(2)])).status,'disabled')
 await assert.rejects(hear('vocals'))
 settings.stemFission=true
 await run([row(1)],target())
 assert.equal(requests.length,2)
 assert.equal(currentStemSearch(song,report),false)
 await assert.rejects(hear('vocals'))
})

test('No helper, silence, failures and Stop have distinct results. No partial result enters the mix cache',async()=>{
 const mix=[group(0,cue(1))],rows=[row(1)],before=structuredClone(mix)
 const check=(a,asset=target(),signal=abort())=>a.searchStemLayers(asset,rows,mix,signal,quiet)
 const missing=api({}, {stemSession(){throw Error('Needs setup')}})
 assert.equal((await check(missing)).status,'unavailable')
 assert.equal((await check(missing,{pcm:new Float32Array(hz)})).status,'skipped')
 const helper={stemSession:()=>({device:'cpu',separate:pcm=>pcm.slice()})}
 const failed=api({},helper,()=>{throw Error('Offline')})
 assert.equal((await check(failed)).status,'error')
 const partial=api({},helper,pcm=>{if(pcm[0])throw Error('Stopped');return {searched:1,groups:[]}})
 const result=await check(partial)
 assert.equal(result.status,'partial')
 assert.deepEqual(result.layers,['instrumental'])
 assert.deepEqual(result.groups,mix)
 const controller=new AbortController()
 const stopped=api({}, {stemSession:()=>({device:'mps',separate:pcm=>{controller.abort();return pcm}})})
 await assert.rejects(check(stopped,target(),controller.signal),{name:'AbortError'})
 assert.deepEqual(mix,before)
})
