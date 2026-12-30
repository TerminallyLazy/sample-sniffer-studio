import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes as strip} from 'node:module'
import {encodePrint} from '../bridge/public-signatures.mjs'
import {catalogName,catalogKeys,signatureDurationFits} from '../bridge/signature-titles.mjs'
import {makeNoise} from './signals.js'

const src=name=>readFileSync(new URL('../src/'+name,import.meta.url),'utf8')
const wasm=new WebAssembly.Module(readFileSync(new URL('../src/assets/signatures.wasm',import.meta.url)))
const engine=()=>new WebAssembly.Instance(wasm).exports
const jukebox=JSON.parse(src('assets/jukebox.json'))
const archive=Function('jukeboxSignatures','localStorage',strip(src('jukebox.ts'))+'\nreturn publicJukebox')(jukebox,{getItem:()=>'off'})
const create=Function('indexedDB','builtInSignatures','catalogName','catalogKeys','signatureDurationFits','titleLibrary','publicJukebox',[
 ...['dsp','forensics','passageScan','recordingCodec','recordingScan','landmarks'].map(n=>src(n+'.js')),
 ...['transferPack','collectionIndex','recordingCatalog','sourceActivity','soundTools'].map(n=>strip(src(n+'.ts'))),
 strip(src('research.ts').split('function saveSourceVideos')[0]),
 'const trackClues=new WeakMap()',
 'return {expandSignature,makeTransferRecord,readTransferPack,exportTransferPack,soundCatalog,selectSignatures,indexTitleGroups,scanRecordingIndex,recordingHits,compactCatalogReport,recordingPlan,inspectSoundEvidence,trackClues,makeLandmarks,landmarkStatus,combineWindowChecks}'
].join('\n'))
// Isolate browser storage. All validation, persistence decisions, catalog
// selection and signal comparisons run through the Studio implementation.
function open(storage=new Map()){
 const db={
  close(){},
  transaction(){
   const tx={objectStore:()=>({
    getAll:()=>({result:structuredClone([...storage.values()])}),
    put:(value,key)=>storage.set(key,structuredClone(value)),
    delete:key=>storage.delete(key)
   })}
   queueMicrotask(()=>tx.oncomplete())
   return tx
  }
 }
 const indexedDB={open(){
  const request={result:db}
  queueMicrotask(()=>request.onsuccess())
  return request
 }}
 return create(indexedDB,{records:[]},catalogName,catalogKeys,signatureDurationFits,{active:()=>index},archive)
}
const api=open(),hz=44100
function measure(audio,rate=hz){
 const w=engine(),p=w.audio_buffer(audio.length)
 const samples=new Int16Array(w.memory.buffer,p,audio.length)
 for(let i=0;i<samples.length;i++)samples[i]=audio[i]*32767
 const n=w.measure(rate)
 return new Uint32Array(w.memory.buffer,w.measured_words(),n).slice()
}
const noise=makeNoise(),audio=noise(141.5),words=measure(audio)
const first={video:'test-A12345',title:'Signal',artist:'Control',seconds:audio.length/hz,version:'upload',words}
const a=api.makeTransferRecord(first)
const b=api.makeTransferRecord({...first,video:'test-B12345',seconds:12,version:'recording',words:measure(noise(12))})
const raw={format:'studio-transfers-1',name:'Controls',date:'2026-01-01',records:[a,b]}
const file=pack=>new File([JSON.stringify(pack)],'catalog.json')
const index=api.indexTitleGroups([{lists:[{id:'enabled',count:3,rows:[
 {id:a.video,title:'Control - Signal',channel:'Control',seconds:142},
 {id:b.video,title:'Control - Signal',channel:'Control',seconds:50},
 {id:'test-C12345',title:'Control - Signal',channel:'Control',seconds:142}
]}]}])

test('Portable transfer signatures match the public decoder and keep only the declared fields',()=>{
 assert.equal(a.signature,encodePrint(Array.from(words)))
 assert.deepEqual(api.expandSignature(a.signature,a.frames),words)
 const pack=api.readTransferPack(raw)
 assert.deepEqual(api.exportTransferPack(pack),raw)
 assert.deepEqual(pack.records[0].contributor,{name:raw.name,video:a.video,version:'upload'})
 assert.equal(pack.records[0].print,'transfer-'+a.video)
 assert.equal(pack.records[0].acoustid,undefined)
 assert.throws(()=>api.makeTransferRecord({...first,words:words.subarray(0,948)}),/length/)
 assert.throws(()=>api.makeTransferRecord({...first,words:new Uint32Array(words.length)}),/variation/)
 for(const edit of [{format:'studio-prints-1'},{date:'2026-02-29'},{name:'\x01lookup/key'},{audio:'extra'},
  {records:[]},{records:[a,a]},{records:[a,{...a,video:b.video}]}])
  assert.throws(()=>api.readTransferPack({...raw,...edit}))
 for(const edit of [{video:'https://example.org'},{title:'\u202eTest'},{artist:''},{seconds:'141.5'},
  {version:'verified'},{seconds:120},{seconds:7201},{frames:a.frames-1},{signature:a.signature+'='},
  {signature:encodePrint(Array(words.length).fill(0))},{signature:a.signature.slice(2)},
  {file:'/source.wav'},{url:'https://example.org'},{print:1},{acoustid:'borrowed'},{alternate:a}])
  assert.throws(()=>api.readTransferPack({...raw,records:[{...a,...edit}]}))
})

test('Enabled videos retain their own clocks, without inventing title aliases or excluding unrelated fingerprints',()=>{
 const pack=api.readTransferPack(raw)
 const scope=api.selectSignatures(index,[pack])
 assert.equal(scope.coverage.coveredVideos,2)
 assert.equal(scope.coverage.titlesOnly,1)
 assert.equal(scope.coverage.transferPrints,2)
 assert.equal(scope.coverage.uploadPrints,1)
 assert(!('landmarkPrints' in scope.coverage))
 assert.equal(scope.coverage.partial,0)
 assert.equal(scope.coverage.archivePrints,undefined)
 assert.equal(scope.videos.get(a.video),scope.transfers.get(a.video))
 assert.equal(scope.related.get(b.video),scope.transfers.get(b.video))
 assert.equal(api.selectSignatures(api.indexTitleGroups([]),[pack]).rows.length,0)
 const skip=api.selectSignatures(index,[pack],a.video)
 assert.deepEqual([...skip.excluded],[a.video])
 assert.deepEqual([...skip.transfers.keys()],[b.video])
 assert.equal(skip.coverage.uploadPrints,0)
 const publicRow={...b,videos:[a.video],artist:'Other',title:'Other',print:77,acoustid:'public'}
 const both=[{records:[publicRow]},pack]
 const all=api.selectSignatures(index,both)
 assert.equal(all.coverage.available,3)
 assert.equal(all.coverage.coveredVideos,2)
 assert.equal(all.videos.get(a.video).contributor.version,'upload')
 const self=api.selectSignatures(index,both,a.video)
 assert(self.self.has(publicRow.acoustid))
 assert.equal(self.rows.length,0,'An identical measurement under a different ID cannot be a second source')
})

test('Peak descriptors share a source clock, survive storage and invalidate only the affected comparisons',async()=>{
 const next=makeNoise(),rate=11025
 function withPeaks(video){
  const pcm=next(3),seconds=pcm.length/rate
  const landmarks=api.makeLandmarks(Int16Array.from(pcm,v=>v*32767),rate)
  return api.makeTransferRecord({...first,version:'recording',video,seconds,words:measure(pcm,rate),landmarks})
 }
 const one=withPeaks(b.video),two=withPeaks('test-C12345')
 const mixed={...raw,records:[a,one,two]}
 const store=new Map()
 await open(store).soundCatalog.add(file(mixed))
 assert.deepEqual(store.get(raw.name),mixed)
 const loaded=open(store).soundCatalog
 await loaded.ready
 const {coverage,rows}=loaded.select(index)
 assert.equal(coverage.landmarkPrints,2)
 assert.equal(coverage.transferLandmarks,2)
 assert.equal(coverage.archiveLandmarks,0)
 assert.equal(coverage.transferPrints,3)
 assert.equal(coverage.available,3)
 assert.equal(loaded.select(index,one.video).coverage.landmarkPrints,1)
 // Exercise the same count rules for an independent archive entry that
 // has no playlist links, using only the locally measured noise.
 const standalone={records:[{...one,print:'archive-control',videos:[]}]}
 const independent=api.selectSignatures(index,[standalone]).coverage
 assert.equal(independent.landmarkPrints,1)
 assert.equal(independent.archiveLandmarks,1)
 assert.equal(independent.transferLandmarks,0)
 assert.equal(independent.coveredVideos,0)
 const archiveReport=api.compactCatalogReport({...independent,status:'complete',searched:1,landmarkSearched:1,scope:'',candidates:[]})
 assert.equal(archiveReport.acoustidPrintsSearched,0)
 assert.equal(archiveReport.transferPrintsSearched,0)
 assert.equal(archiveReport.landmarkSearched,1)
 for(const landmarks of [null,'',one.landmarks.slice(1),api.makeLandmarks(new Int16Array(rate*7),rate)])
  assert.throws(()=>api.readTransferPack({...raw,records:[{...one,landmarks}]}))
 assert.throws(()=>api.makeTransferRecord({...first,landmarks:one.landmarks}),/landmark/i)

 // Upgrade just the second row of a previously checked catalog.
 const {landmarks,...legacy}=rows[1]
 const old=[rows[0],legacy,rows[2]]
 const before=api.recordingPlan(old).combine({searched:3,groups:[],landmarkSearched:1})
 const upgrade=api.recordingPlan(rows,before.updated)
 assert.deepEqual(upgrade.fresh,[rows[1]])
 assert.deepEqual(api.combineWindowChecks(rows,[],[{matches:[{...legacy,cues:[]}]}],12),[])
 const interrupted={searched:1,groups:[],landmarkProblem:'Peak search interrupted'}
 const partial=upgrade.combine(interrupted)
 assert.equal(partial.landmarkSearched,1)
 assert.equal(partial.updated.size,2)
 const summary=api.compactCatalogReport({...coverage,...api.landmarkStatus(coverage,interrupted,partial.landmarkSearched),
  candidates:[],searched:3,status:'complete',scope:''})
 assert.equal(summary.landmarkProblem,interrupted.landmarkProblem)
 assert.equal(summary.landmarkSearched,1)
 assert.equal(summary.transferPrintsSearched,3)
 assert.equal(summary.acoustidPrintsSearched,0)
 assert.match(summary.scope,/landmarkSupport/)
 assert(!JSON.stringify(summary).includes(landmarks))
 const retry=api.recordingPlan(rows,partial.updated)
 assert.deepEqual(retry.fresh,[rows[1]])
 for(const n of [0,1]){
  const result=retry.combine({searched:1,groups:[],landmarkSearched:n})
  const cached=api.recordingPlan(rows,result.updated).combine({searched:0,groups:[]})
  assert.equal(cached.landmarkSearched,1+n)
  assert.equal(cached.work.reused,3)
  assert.deepEqual(api.recordingPlan(old,result.updated).fresh,[legacy])
 }
})

test('Astra reads a measured contributor passage beyond two minutes without public-database attribution',async()=>{
 await api.soundCatalog.add(file(raw))
 const {rows,coverage}=api.soundCatalog.select(index)
 const signal=audio.slice(125.3*hz,137*hz)
 const result=api.scanRecordingIndex(engine(),rows,signal,[],()=>{})
 assert.equal(result.searched,2)
 const candidates=api.recordingHits(result,rows,index)
 assert.equal(candidates.length,1)
 const [lead]=candidates,[cue]=lead.cues
 assert(cue.sourceStart>120&&Math.abs(cue.sourceStart-cue.start-125.3)<.08)
 assert.equal(lead.page,'https://www.youtube.com/watch?v='+a.video)
 assert.equal(lead.recording,lead.page)
 assert.equal(lead.transfer,undefined)
 assert.equal(lead.archiveFingerprint,undefined)
 assert.equal(lead.contributor.video,a.video)
 const catalog={...coverage,candidates,searched:result.searched,status:'complete',scope:''}
 const report=api.compactCatalogReport(catalog)
 assert.equal(report.acoustidPrintsSearched,0)
 assert.equal(report.transferPrintsSearched,2)
 assert.equal(report.candidates[0].videoPage,lead.page)
 assert(!('signature' in report.candidates[0]))
 assert.equal(report.candidates[0].origin,'contributor catalog')
 assert(!/acoustid\.org|loc\.gov|musicbrainz\.org/.test(JSON.stringify(report)))
 assert(!JSON.stringify(report).includes(a.signature))
 api.trackClues.set(signal,{catalog,pairs:[]})
 const inspect=args=>api.inspectSoundEvidence({target:{pcm:signal}},{clues:{ready:true}},args)
 const [entry]=inspect({view:'leads',query:'transfers'}).rows
 assert.deepEqual(entry.contributor,lead.contributor)
 const view=inspect({view:'cues',recording:entry.recording})
 assert.equal(view.videoPage,lead.page)
 assert.equal(view.rows[0].sourceStart,cue.sourceStart)
 assert(!('signature' in view))
 const {updated}=api.recordingPlan(rows).combine(result)
 assert.equal(api.recordingPlan(rows,updated).reused,2)
 assert.equal(api.recordingPlan([{...rows[0],signature:b.signature}],updated).reused,0)
})

test('The full playlist, public and archive catalogs keep unique video totals and independent fingerprint totals',()=>{
 const playlists=api.indexTitleGroups(JSON.parse(src('assets/collections.json')))
 const publicPack=JSON.parse(src('assets/fingerprints.json'))
 const builtIn=[publicPack,archive.pack]
 const before=api.selectSignatures(playlists,builtIn)
 const combined={videos:new Map([...playlists.videos,...index.videos])}
 const {rows,coverage}=api.selectSignatures(combined,[...builtIn,api.readTransferPack(raw)])
 assert.equal(coverage.videos,playlists.videos.size+index.videos.size)
 assert.equal(coverage.coveredVideos,before.coverage.coveredVideos+2)
 assert.equal(coverage.titlesOnly,before.coverage.titlesOnly+1)
 assert.equal(coverage.archivePrints,jukebox.transfers.length)
 assert.equal(coverage.available,before.rows.length+2)
 const result=api.scanRecordingIndex(engine(),rows,audio.slice(125.3*hz,137*hz),[],()=>{})
 const candidates=api.recordingHits(result,rows,combined)
 assert.equal(result.searched,rows.length)
 assert.equal(candidates.length,1)
 const report=api.compactCatalogReport({...coverage,candidates,searched:result.searched,status:'complete',scope:''})
 assert.equal(report.acoustidPrintsSearched,rows.filter(r=>typeof r.print==='number').length)
 assert.equal(report.transferPrintsSearched+report.acoustidPrintsSearched+report.archivePrints,report.searched)
 assert.equal(report.candidates[0].contributor.video,a.video)
})

test('Private catalogs survive a reload without becoming public lookups or allowing conflicting imports',async()=>{
 const store=new Map(),catalog=open(store).soundCatalog
 assert.equal(await catalog.add(file(raw)),2)
 assert(catalog.saved)
 assert.deepEqual(store.get(raw.name),raw)
 assert.equal(catalog.exportFound().records.length,0)
 assert.equal(catalog.select(index).coverage.transferPrints,2)
 const loaded=open(store).soundCatalog
 await loaded.ready
 assert.equal(loaded.select(index).coverage.transferPrints,2)
 assert.deepEqual(api.exportTransferPack(loaded.extra.get(raw.name)),raw)
 await assert.rejects(loaded.add(file({...raw,name:'Overlap'})),/overlap/)
 await assert.rejects(loaded.add(file({...raw,name:'Copy',records:[{...a,video:'test-C12345'}]})),/overlap/)
 await assert.rejects(loaded.add(file({...raw,name:'Invalid',records:[{...a,source:'url'}]})))
 assert.equal(store.size,1)
 await loaded.remove(raw.name)
 assert.equal(loaded.select(index).coverage.available,0)
 assert.equal(store.size,0)
})
