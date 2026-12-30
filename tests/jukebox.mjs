import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes as strip} from 'node:module'
import {catalogName,catalogKeys,signatureDurationFits} from '../bridge/signature-titles.mjs'
const src=file=>readFileSync(new URL('../src/'+file,import.meta.url),'utf8')
const data=JSON.parse(src('assets/jukebox.json'))
const javascript=[src('recordingCodec.js'),strip(src('collectionIndex.ts')),strip(src('jukebox.ts')),
 strip(src('catalog.ts')),strip(src('recordingCatalog.ts').split('const soundCatalog=')[0]),
 strip(src('recordingCatalog.ts').slice(src('recordingCatalog.ts').indexOf('function recordingHits('),src('recordingCatalog.ts').indexOf('async function searchRecordingCatalog('))),
 'return {publicJukebox,recordingHits,placeSelection,recordingPlan,expandSignature,readSignaturePack,indexTitleGroups,selectSignatures,catalogLocation}'].join('\n')
const {publicJukebox:archive,recordingHits,placeSelection,recordingPlan,expandSignature,readSignaturePack,indexTitleGroups,selectSignatures,catalogLocation}=
 Function('jukeboxSignatures','catalogName','catalogKeys','signatureDurationFits','localStorage',javascript)(
  data,catalogName,catalogKeys,signatureDurationFits,undefined)
const index=indexTitleGroups([]),pack=readSignaturePack(data)
const records=selectSignatures(index,[pack])
test('National Jukebox measurements have independent catalog clocks and do not count as playlist entries',()=>{
 assert.equal(records.coverage.coveredVideos,0)
 assert.equal(records.coverage.independent,data.records.length)
 assert.equal(records.rows.length,data.records.reduce((n,r)=>n+1+Number(!!r.alternate),0))
 assert.equal(new Set(records.rows.map(r=>r.print)).size,records.rows.length)
 const numbers=new Set(),titles=new Set(),fingerprints=new Set(JSON.parse(src('assets/fingerprints.json')).records.flatMap(r=>[r.print,r.alternate?.print]))
 for(const row of records.rows){
  const info=archive.identify(row)
  assert(info&&Number(info.date.slice(0,4))<1923)
  assert(!fingerprints.has(row.print))
  assert.match(info.page,/^https:\/\/www\.loc\.gov\/item\/jukebox-\d+\/$/)
  assert(!('archive' in row))
  if(row.alternateOf)continue
  const id=info.label+info.matrix+'-'+info.take
  assert(!numbers.has(id))
  numbers.add(id)
  titles.add(info.title)
 }
 assert(titles.size>=8)
})
test('Only the bundled Library of Congress transfers can be opened as archive audio',()=>{
 const row=data.records[0],f=row.archive.file
 const url='https://tile.loc.gov/storage-services/service/mbrsrs/mbrsjukebox/'+f+'/'+f+'.mp3'
 assert.doesNotThrow(()=>catalogLocation(url,false,true))
 for(const other of [url+'?another',url.replace(f,'dlc_OTHER'),url.replace('https:','http:'),url.replace('tile.','www.'),'https://www.loc.gov/item/jukebox-1/']){
  assert.throws(()=>catalogLocation(other,false,true))
 }
 assert.throws(()=>catalogLocation(url,false))
 assert.equal(archive.identify({...row,signature:data.records[1].signature}),undefined)
 assert.equal(archive.identify({...row,mbid:data.records[1].mbid}),undefined)
 assert.equal(archive.identify({...row,acoustid:data.records[1].acoustid}),undefined)
})
test('A whole-song duplicate, inactive recording, absent passage or prior comparison cannot request a transfer',()=>{
 const row=records.rows[0],transfer=archive.identify(row)
 const candidate={...row,transfer,cues:[{start:2,end:6}]}
 const report={status:'complete',candidates:[candidate,candidate]}
 const project={target:{},refs:[]}
 const get=other=>archive.pending(project,{status:'complete',candidates:[{...candidate,...other}]})
 assert.equal(archive.pending(project,report).length,1)
 assert.equal(archive.pending(project,report,new Set([transfer.page])).length,0)
 assert.equal(get({possibleSameRecording:true}).length,0)
 assert.equal(get({cues:[]}).length,0)
 assert.equal(get({transfer:{page:'https://example.org'}}).length,0)
 assert.equal(archive.pending({...project,refs:[{source:transfer}]},report).length,0)
 assert.equal(archive.pending({...project,target:{source:transfer}},report).length,0)
 assert.equal(archive.pending({...project,backing:[{source:transfer}]},report).length,0)
 const excluded=new Set(['page:'+transfer.page])
 assert.equal(archive.pending({...project,excluded},report).length,0)
 excluded.clear()
 assert.equal(archive.pending({...project,excluded},report).length,1)
 archive.set(false)
 assert.equal(archive.pending(project,report).length,0)
 assert.equal(archive.identify(row),undefined)
 archive.set(true)
})

test('Direct archive measurements cover the full sides, including records with no AcoustID contribution',()=>{
 const {rows,coverage}=selectSignatures(index,[archive.pack])
 const transfers=rows.filter(r=>typeof r.print==='string')
 assert.equal(coverage.coveredVideos,0)
 assert.equal(coverage.independent,data.transfers.length)
 assert.equal(coverage.archivePrints,transfers.length)
 assert.equal(coverage.available,records.rows.length+data.transfers.length)
 assert.equal(coverage.alternatePrints,data.records.filter(r=>r.alternate).length)
 assert.equal(coverage.partial,records.coverage.partial)
 assert.equal(new Set(transfers.map(r=>r.signature)).size,data.transfers.length)
 const ids=new Set()
 for(const row of transfers){
  const info=archive.identify(row)
  assert(info)
  assert.equal(info.seconds,row.seconds)
  assert.equal(info.page,'https://www.loc.gov/item/'+row.print+'/')
  assert(!ids.has(info.page))
  ids.add(info.page)
  const frames=expandSignature(row.signature,row.frames)
  assert(new Set(frames).size>20)
  assert(Math.abs(frames.length*1365/11025-row.seconds)<4)
  assert.equal(archive.identify({...row,frames:1}),undefined)
  assert.equal(archive.identify({...row,seconds:1}),undefined)
 }
 for(const row of records.rows)assert(ids.has(archive.identify(row).page))
 const only=transfers.find(r=>!r.acoustid)
 assert(only&&!only.mbid)
 const cue={start:1,end:5,sourceStart:121,sourceEnd:125}
 const [hit]=recordingHits({groups:[{id:0,cues:[cue]}]},[only],index)
 assert.equal(hit.page,archive.identify(only).page)
 assert.equal(hit.recording,hit.page)
 assert(hit.cues[0].archiveClock)
 assert.equal(archive.pending({target:{},refs:[]},{status:'complete',candidates:[hit]}).length,1)
 assert.throws(()=>readSignaturePack({...data,records:[only]}))
})
test('Two contributor clocks and the archive clock retain their timing under a single source',()=>{
 const {rows}=selectSignatures(index,[archive.pack])
 const a=rows.find(r=>r.alternate),b=rows.find(r=>r.alternateOf===a.print)
 const full=rows.find(r=>r.archiveOf===a.print)
 const one={start:1,end:5,sourceStart:52,sourceEnd:56,pitch:0,rate:1,reverse:false}
 const offset=b.lag*1365/11025
 const two={...one,sourceStart:52+offset,sourceEnd:56+offset}
 const three={...one,start:1.2,sourceStart:50,sourceEnd:53.8}
 const late={...one,start:10,end:14,sourceStart:125,sourceEnd:129}
 const groups=[[one],[two],[three,late]].map((cues,id)=>({id,cues}))
 const list=[a,b,full]
 const data=recordingPlan(list).combine({searched:3,groups})
 assert.equal(data.work.compared,3)
 assert.equal(data.work.newLeads,1)
 const hits=recordingHits(data,list,index)
 assert.equal(hits.length,1)
 assert.equal(hits[0].cues.length,2)
 const shifted=placeSelection({candidates:hits},10,30).candidates[0]
 const [shared,last]=shifted.cues
 assert.equal(shared.archiveObservation.start,11.2)
 assert.equal(shared.archiveObservation.sourceStart,50)
 assert.equal(shared.agreement.observation.start,11)
 assert.equal(shared.agreement.observation.sourceStart,two.sourceStart)
 assert.equal(last.start,20)
 assert.equal(last.sourceStart,125)
 assert(last.archiveClock)
 assert.equal(archive.pending({target:{},refs:[]},{status:'complete',candidates:hits}).length,1)
 assert.equal(archive.pending({target:{},refs:[]},{status:'complete',candidates:[{...hits[0],possibleSameRecording:true}]}).length,0)
})
