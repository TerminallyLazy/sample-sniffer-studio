import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes as strip} from 'node:module'
import {makeDemo} from './fixture.js'

const read=file=>readFileSync(new URL(file,import.meta.url),'utf8')
const src=file=>read('../src/'+file)
const catalog=JSON.parse(src('assets/fingerprints.json'))
const groups=JSON.parse(src('assets/collections.json'))
const state=src('state.ts')
const collection=src('collections.ts')
const api=Function([
 read('../bridge/signature-titles.mjs').replace(/^export /gm,''),
 src('recordingCodec.js'),src('landmarks.js'),strip(src('collectionIndex.ts')),strip(src('transferPack.ts')),
 strip(src('recordingCatalog.ts').split('const soundCatalog=')[0]),
 strip(state.slice(state.indexOf('const esc='),state.indexOf('function btn('))),
 strip(state.slice(state.indexOf('function timecode('),state.indexOf('const id='))),
 strip(collection.slice(collection.indexOf('function titleFingerprintAttribution'),collection.indexOf('async function openTitleLibrary'))),
 strip(src('transferDesk.ts')),
 'return {indexTitleGroups,selectSignatures,transferSummary,transferCoverage,transferFilter,transferRequest,transferLengthConflict,readTransferPack,makeTransferRecord,makeLandmarks,expandSignature,titleFingerprintAttribution}'
].join('\n'))()
const index=api.indexTitleGroups(groups)
const selection=api.selectSignatures(index,[catalog])
const {rows,summary}=api.transferCoverage(index,selection)

test('Enabled playlist coverage counts unique videos and keeps alternate clocks independent',()=>{
 assert.equal(summary.videos,1464)
 assert.equal(summary.full,0)
 assert.equal(summary.uploads,0)
 assert.equal(summary.withLandmarks,0)
 assert.equal(summary.nearLength+summary.partial,selection.coverage.coveredVideos)
 assert.equal(summary.titlesOnly,selection.coverage.titlesOnly)
 assert.equal(summary.otherLength,selection.coverage.differentLength)
 assert.equal(summary.excluded,0)
 assert.equal(api.transferFilter(rows,{filter:'missing'}).length,summary.videos)
 assert.equal(api.transferFilter(rows,{filter:'title'}).length,summary.titlesOnly)
 assert.equal(new Set(rows.map(r=>r.video)).size,rows.length)
 for(const row of rows){
  const record=selection.videos.get(row.video)||selection.related.get(row.video)
  if(!record){assert.equal(row.status,'title');continue}
  const prints=[record,record.alternate].filter(Boolean)
  const spans=prints.map(r=>Math.min(r.seconds,r.frames*1365/11025))
  assert.equal(row.status,prints.some((r,i)=>spans[i]+4>=r.seconds)?'near':'partial')
  assert.equal(row.version,'metadata')
  assert(spans.some(seconds=>Math.abs(row.measured-seconds)<.01))
  assert(!('signature' in row))
 }
})

test('Playlist, channel, version and search filters select the same uploads as the archive request',()=>{
 const owner=api.transferFilter(rows,{list:'@SoulHawk'})
 const listed=api.indexTitleGroups(groups.filter(g=>g.key==='@soulhawk'))
 assert.deepEqual(owner.map(r=>r.video),[...listed.videos.keys()])
 const channel=api.transferFilter(rows,{channel:'@Soulhawk'})
 assert.deepEqual(channel,rows.filter(r=>r.channel==='Soulhawk'))
 const [row]=api.transferFilter(rows,{channel:'Soulhawk',filter:'partial'})
 for(const query of [row.video,'https://youtu.be/'+row.video+'?t=4','https://www.youtube.com/watch?v='+row.video]){
  assert.deepEqual(api.transferFilter(rows,{query}),[row])
 }
 const scope=api.transferFilter(rows,{channel:row.channel,list:row.lists[0],query:row.artist,filter:'partial'})
 assert(scope.includes(row))
 assert(scope.every(r=>r.channel===row.channel&&r.lists.includes(row.lists[0])&&r.status==='partial'))
 assert.equal(api.transferFilter(rows,{filter:'other'}).length,summary.otherLength)
 const request=api.transferRequest([...rows,...rows])
 assert.equal(request.format,'studio-request-1')
 assert.equal(request.entries.length,1464)
 assert.match(request.date,/^\d{4}-\d\d-\d\d$/)
 for(const entry of request.entries){
  assert.deepEqual(Object.keys(entry).sort(),['artist','channel','seconds','title','video'])
  assert.equal(entry.title,index.videos.get(entry.video).row.title)
  assert.equal(entry.seconds,index.videos.get(entry.video).row.seconds)
 }
 const title=rows.find(r=>r.status==='title')
 const only=api.transferRequest([{...title,file:'/private/clip',version:'upload',catalog:'Ignored'}])
 assert.equal(only.entries[0].artist,'Unknown artist')
 assert(!/private|Ignored|version|signature/.test(JSON.stringify(only)))
 const clean=api.transferRequest([{...title,title:'Clip https://example.org/page',artist:'https://example.org/artist'}])
 assert.equal(clean.entries[0].title,'Clip')
 assert.equal(clean.entries[0].artist,'Unknown artist')
 assert.throws(()=>api.transferRequest([]),/No videos/)
 assert.throws(()=>api.transferRequest(Array.from({length:6001},(_,i)=>({...row,video:String(i).padStart(11,'0')}))),/6,000/)
})

test('A search excludes the current upload and its aliases, including targets with only a title',()=>{
 const sample=rows.find(r=>r.status==='title')
 for(const target of [sample.video,rows[0].video]){
  const choice=api.selectSignatures(index,[catalog],target)
  const report=api.transferCoverage(index,choice)
  assert(report.summary.excluded>0)
  assert.equal(report.summary.excluded,choice.coverage.excludedVideos)
  assert.equal(report.summary.titlesOnly,choice.coverage.titlesOnly)
  assert.equal(report.rows.find(r=>r.video===target).status,'excluded')
  const request=api.transferRequest(report.rows)
  const missing=api.transferFilter(report.rows,{filter:'missing'})
  assert.equal(request.entries.length,summary.videos-report.summary.excluded)
  assert.deepEqual(request.entries.map(r=>r.video),missing.map(r=>r.video))
  assert(request.entries.every(r=>!choice.excluded.has(r.video)))
 }
})

// Use the existing twelve-second Studio fixture, measured independently
// in recordingSearch.mjs. No external library, service, or audio request.
test('Full files, declared uploads and edition conflicts retain their distinct provenance',()=>{
 // Compare against the playlist runtime, as the two archive builders do.
 const file=seconds=>({seconds,contributor:{version:'recording'}})
 assert.equal(api.transferLengthConflict(file(189),200),false)
 assert.equal(api.transferLengthConflict(file(211.5),200),true)
 const original=JSON.parse(read('./originalSignature.json'))
 const words=api.expandSignature(original.signature,original.frames)
 const pcm=new Int16Array(12*11025)
 makeDemo().refs.forEach(({pcm:input},i)=>{
  for(let j=0;j<input.length;j+=4){
   const mean=(input[j]+input[j+1]+input[j+2]+input[j+3])/4
   pcm[i*4*11025+j/4]=Math.max(-32767,Math.min(32767,mean*32767))
  }
 })
 const peaks=api.makeLandmarks(pcm,11025)
 const video='testclip_01'
 const pack=version=>api.readTransferPack({format:'studio-transfers-1',date:'2026-01-01',name:'Bench <A>',
  records:[api.makeTransferRecord({video,title:'Studio test',artist:'Fixture',seconds:12,version,words,
   ...(version==='upload'?{landmarks:peaks}:{})})]})
 for(const [version,seconds,different] of [['upload',12,false],['recording',12,false],['recording',42,true],['upload',15,true]]){
  const list=api.indexTitleGroups([{key:'room',lists:[{id:'a',title:'Test',owner:'Bench',count:1,
   rows:[{id:video,title:'Studio test',channel:'Fixture',seconds}]}]}])
  const chosen=api.selectSignatures(list,[pack(version)])
  const report=api.transferCoverage(list,chosen)
  assert.equal(report.summary.full,1)
  assert.equal(report.summary.nearLength,0)
  assert.equal(report.summary.uploads,Number(version==='upload'))
  assert.equal(report.summary.withLandmarks,Number(version==='upload'))
  assert.equal(api.transferFilter(report.rows,{filter:'peaks'}).length,report.summary.withLandmarks)
  assert(!JSON.stringify(report).includes(peaks))
  assert(!JSON.stringify(api.transferRequest(report.rows)).includes(peaks))
  assert.equal(report.summary.otherLength,Number(different))
  assert.equal(api.transferFilter(report.rows,{filter:'missing'}).length,0)
  assert.equal(api.transferFilter(report.rows,{filter:version}).length,1)
  assert.equal(report.rows[0].otherLength,different)
  assert.equal(report.rows[0].version,version)
  assert.equal(report.rows[0].catalog,'Bench <A>')
  const transfer=chosen.transfers.get(video)
  const markup=api.titleFingerprintAttribution(transfer,transfer,seconds)
  assert.match(markup,/Bench &lt;A&gt;/)
  assert.equal(markup.includes('Sound peaks'),version==='upload')
  assert.doesNotMatch(markup,/acoustid|musicbrainz|undefined|<A>/i)
  assert.equal(markup.includes('Different length'),different)
  const target=api.transferCoverage(list,api.selectSignatures(list,[pack(version)],video))
  assert.equal(target.summary.excluded,1)
  assert.equal(target.summary.full,0)
  assert.throws(()=>api.transferRequest(target.rows),/No videos/)
 }
})
