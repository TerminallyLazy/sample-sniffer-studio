import assert from 'node:assert/strict'
import test from 'node:test'
import {gzipSync} from 'node:zlib'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
import {credits} from '../bridge/credit-directory.mjs'
import {checkTool} from '../bridge/tools.mjs'
import {directoryEntry,lookupCatalogPrint} from '../bridge/public-signatures.mjs'
import {studioVersions} from '../bridge/server.mjs'

const read=path=>readFileSync(new URL('../src/'+path,import.meta.url),'utf8')
const ts=key=>stripTypeScriptTypes(read(key+'.ts'))
const creditData={gzip:gzipSync(JSON.stringify(credits)).toString('base64'),records:credits.reduce((n,[,list])=>n+list.length,0),artists:credits.length}
const code=ts('collectionIndex')+'\n'+ts('creditLibrary')+'\n'+ts('sourceActivity')
const functions=code+'\n'+ts('recordingCatalog').split('function readSignaturePack(')[0]
const {creditLibrary,signatureList,indexedCredits,catalogLeadIndex,signaturePage,songVideoIndex,indexTitleGroups,lookupTitles,referenceStatus}=Function('creditData',functions+
 '\nreturn {creditLibrary,signatureList,indexedCredits,catalogLeadIndex,signaturePage,songVideoIndex,indexTitleGroups,lookupTitles,referenceStatus}')(creditData)

test('The searchable MusicBrainz directory and helper agree on public recording IDs and durations',async()=>{
 const rows=await creditLibrary.load()
 assert.equal(rows.length,creditData.records)
 assert.equal(new Set(rows.map(x=>x.mbid)).size,creditData.records)
 assert.equal(await creditLibrary.load(),rows)
 for(const entry of rows.filter((r,i)=>i%367===0)){
  const {mbid,artist,title,seconds}=entry
  const picked=await directoryEntry(mbid)
  if(!seconds){assert(!picked);continue}
  assert.deepEqual(picked,{mbid,artist,title,seconds})
 }
 const results=creditLibrary.filter(rows,"latimore lifted")
 const exact=results.find(x=>x.mbid==='554a7a6e-24bb-4ce1-a91d-9c4812a1611e')
 assert.equal(exact.title,'I Get Lifted')
 assert.equal(creditLibrary.filter(rows,exact.mbid)[0],exact)
 assert(!results.some(r=>r.signature||r.pcm))
 const untimed=rows.find(r=>!r.seconds)
 assert(untimed)
 for(const row of [{recordingId:untimed.mbid},{recordingId:'unknown'},{recordingId:exact.mbid,title:exact.title},
  {recordingId:exact.mbid,seconds:2},{recordingId:exact.mbid,id:'01234567890'}]){
  await assert.rejects(lookupCatalogPrint(row,new AbortController().signal),e=>e.status===400)
 }
})
test('The inspector exposes searchable titles and measured catalog groups separately',()=>{
 const scope={rows:JSON.parse(read('assets/fingerprints.json')).records}
 const lookup=indexedCredits(scope)
 const r=scope.rows.find(x=>x.mbid&&x.artist&&x.title)
 assert(lookup.get(r.mbid))
 assert(signatureList(scope,r.mbid).includes(r))
 assert(signatureList(scope,r.artist+' '+r.title).includes(r))
 assert(!signatureList(scope,'__an_unknown_string_x3g1974').length)
 const archive=JSON.parse(read('assets/jukebox.json')).transfers
 assert(!signatureList({rows:archive}).length)
})
test('This song preserves the original cue index across catalogs, aliases and alternate fingerprints',()=>{
 const records=JSON.parse(read('assets/fingerprints.json')).records
 const paired=records.find(r=>r.alternate&&r.mbid&&r.videos.length)
 const take=JSON.parse(read('assets/jukebox.json')).transfers[0]
 const page='https://www.loc.gov/item/jukebox-'+take.id+'/'
 const matches=catalogLeadIndex([
  {print:'jukebox-'+take.id,page,transfer:{page}},
  {print:paired.alternate.print,page:signaturePage(paired.alternate),mbid:paired.mbid,alternateOf:signaturePage(paired),
   videos:paired.videos.map(id=>({id})),otherLengths:(paired.related||[]).map(id=>({id}))}
 ])
 assert.deepEqual(matches.count,{acoustid:1,musicbrainz:1,youtube:1,jukebox:1})
 assert.deepEqual(matches.origins,[['jukebox'],['acoustid','musicbrainz','youtube']])
 assert.equal(matches.position('jukebox',take),0)
 assert.equal(matches.position('acoustid',paired),1)
 assert.equal(matches.position('acoustid',paired.alternate),1)
 assert.equal(matches.position('musicbrainz',paired),1)
 for(const id of paired.videos)assert.equal(matches.position('youtube',{id}),1)
 for(const key of Object.keys(matches.count))assert.equal(matches.position(key,{title:paired.title,artist:paired.artist}),undefined)
 assert.equal(catalogLeadIndex().position('acoustid',paired),undefined)
})
function evidenceFixture(change=null){
 return Function('creditData','change',[
  functions,read('recordingCodec.js'),ts('transferPack'),ts('recordingEvidence'),
  ts('state').split('const id=')[0],
  ts('recordingCatalog').match(/function underCue[\s\S]*?\n}/)[0],
  `const icons={},p={},catalogChanges=()=>change,studioBridge={},linkBlocked=()=>false
   return {readTransferPack,signatureDetail,recordingEvidence}`
 ].join('\n'))(creditData,change)
}
test('Contributor files use their own provenance and clock even when the upload has the same duration',()=>{
 // Exercise the import with a real full measurement and a disposable ID.
 const {artist,title,signature,frames,secs:seconds}=JSON.parse(read('assets/jukebox.json')).transfers[0]
 const video='Control0001',lib=evidenceFixture()
 for(const version of ['recording','upload']){
  const {records:[row]}=lib.readTransferPack({name:'<Test> & archive',format:'studio-transfers-1',date:'2026-01-02',
   records:[{video,title,artist,frames,seconds,signature,version}]})
  assert(!signatureList({rows:[row]}).length)
  const info=lib.signatureDetail(row)
  assert.equal(info.videoPage,'https://www.youtube.com/watch?v='+video)
  assert(!info.track&&!info.fingerprint)
  const hit={...row,page:info.videoPage,videos:[{id:video,page:info.videoPage}],origin:'contributor catalog',
   fingerprintSeconds:info.measuredSeconds,cues:[{start:1,end:5,sourceStart:138,sourceEnd:142,rate:1,pitch:0,frames:32,difference:1}]}
  const leads=catalogLeadIndex([hit])
  assert.equal(leads.position('transfers',row),0)
  assert.equal(leads.position('youtube',{id:video}),0)
  assert.equal(leads.count.acoustid,0)
  const target={pcm:new Float32Array(6*44100)}
  const report={available:1,searched:1,transferPrints:1,coveredVideos:1,titlesOnly:0,partial:0,
   excludedVideos:0,status:'complete',candidates:[hit]}
  const html=lib.recordingEvidence(report,target)
  assert.match(html,/&lt;Test&gt; &amp; archive/)
  assert.match(html,/02:18\.0/)
  assert.equal(html.includes('&amp;t=138s'),version==='upload')
  assert.doesNotMatch(html,/AcoustID|acoustid\.org|In Trace|undefined|Research fingerprint/)
  const cue=hit.cues[0]
  const peak={...cue,landmark:true,peaks:81,difference:undefined}
  const render=(cue,options={})=>lib.recordingEvidence({...report,landmarkPrints:1,landmarkSearched:1,...options,
   candidates:[{...hit,cues:[cue]}]},target)
  const peaks=render(peak)
  assert.match(peaks,/81 matching peaks across 32 frames/)
  assert.doesNotMatch(peaks,/features differ|In Trace|undefined/)
  assert.match(render({...peak,maskedPeaks:true}),/Overlapping sounds/)
  const together=render({...cue,landmarkSupport:true,peaks:74})
  assert.match(together,/1 fingerprint checked/)
  assert.match(together,/Peak checks 1 of 1/)
  assert.match(together,/Two methods<\/b> · 32 aligned frames/)
  assert.match(together,/74 matching peaks/)
  const alternateTiming={start:1,end:5,sourceStart:9.8,sourceEnd:14.28,rate:1.12,pitch:2,reverse:true,landmark:true,peaks:75}
  const conflict=render({...cue,alternateTiming},{reductions:[{depth:1,searched:1,reducedSeconds:4,landmarkSearched:1},
   {depth:2,searched:1,reducedSeconds:3,landmarkProblem:'<interrupted>'}]})
  assert.equal(conflict.match(/class="soundAlignment"/g)?.length,1)
  assert.match(conflict,/Timing differs<\/b> · Sound peaks · File 00:09\.8–00:14\.3 · Reverse · 1\.120× · \+2\.0 st · Confirm in Trace/)
  assert.match(conflict,/1 fingerprint checked · 1 peak check/)
  assert.match(conflict,/1 fingerprint checked · &lt;interrupted&gt;/)
  const unavailable=render(cue,{landmarkProblem:'<out of memory>',landmarkSearched:0})
  assert.match(unavailable,/Peak checks 0 of 1/)
  assert.match(unavailable,/&lt;out of memory&gt;/)
 }
})
test('Peak-only archive observations keep the archive clock beside a public fingerprint',()=>{
 const {records,transfers}=JSON.parse(read('assets/jukebox.json'))
 const record=records[0],item=transfers.find(r=>r.id===record.archive.id)
 const page='https://www.loc.gov/item/jukebox-'+item.id+'/'
 const transfer={...item,page},archiveFingerprint={page,seconds:item.secs}
 const cue={start:1,end:4,sourceStart:21,sourceEnd:24,rate:1,pitch:0,frames:29,difference:1}
 const peak={...cue,landmark:true,archiveClock:true,sourceStart:122,sourceEnd:125,peaks:74,difference:undefined}
 const base={artist:item.artist,title:item.title,videos:[],transfer,archiveFingerprint}
 const target={pcm:new Float32Array(6*44100)}
 const report={status:'complete',archivePrints:1,landmarkPrints:1,archiveLandmarks:1,landmarkSearched:1,coveredVideos:0,titlesOnly:0,partial:0}
 const lib=evidenceFixture()
 const only={...base,page,seconds:item.secs,cues:[peak]}
 const html=lib.recordingEvidence({...report,searched:1,available:1,candidates:[only]},target)
 assert.match(html,/Archive · <b>Sound peaks<\/b> · 74 matching peaks/)
 assert.match(html,/02:02\.0/)
 assert.doesNotMatch(html,/AcoustID|features differ|contributor file|In Trace|undefined/)
 const paired={...base,page:signaturePage(record),seconds:record.seconds,fingerprintSeconds:110,cues:[{...cue,archiveObservation:peak}]}
 const pair=lib.recordingEvidence({...report,searched:2,available:2,candidates:[paired]},target)
 assert.equal(pair.match(/features differ on average/g)?.length,1)
 assert.match(pair,/00:21\.0/)
 assert.match(pair,/02:02\.0/)
 assert.match(pair,/Archive · <b>Sound peaks<\/b> · 74 matching peaks/)
 const retry=evidenceFixture({changed:true,retryPeaks:true,pending:1})
 const failed=retry.recordingEvidence({...report,searched:1,available:1,landmarkProblem:'Interrupted',landmarkSearched:0,candidates:[]},target)
 assert.match(failed,/Retry sound peaks/)
 assert.doesNotMatch(failed,/new fingerprint|catalog changed/)
})
test('Source activity separates file fingerprints, public prints and direct matches',()=>{
 const catalog={status:'complete',available:7,searched:7,archivePrints:2,transferPrints:4,uploadPrints:3,
  archiveLandmarks:2,transferLandmarks:3,landmarkPrints:5,landmarkSearched:5,candidates:[]}
 const project={target:{pcm:new Float32Array(1)},refs:[]}
 const readSummary=Function('creditData','project','catalog','change',functions+`
  const titleLibrary={active:()=>({videos:new Map(),lists:new Map()})},publicJukebox={enabled:true},
   sourceFolder={connected:false},catalogChanges=()=>change,
   soundCatalog={select:()=>({coverage:catalog})},trackClues=new WeakMap([[project.target.pcm,{catalog}]])
  return sourceSummary(project)`)
 const summary=readSummary(creditData,project,catalog)
 const find=id=>summary.providers.find(r=>r.id===id)
 for(const [id,n] of [['acoustid',1],['jukebox',2],['transfers',4]]){
  assert.equal(find(id).available,n)
  assert.equal(find(id).checked,n)
 }
 assert.equal(find('transfers').declaredUploads,3)
 assert.equal(find('transfers').landmarkPrints,3)
 assert.equal(find('transfers').landmarkSearched,3)
 assert.equal(find('jukebox').landmarkSearched,2)
 assert.equal(summary.landmarkSearched,5)
 assert.equal(summary.linked,0)
 assert.equal(summary.leads,0)
 assert.equal(summary.checked,7)
 const partial=readSummary(creditData,project,{...catalog,landmarkProblem:'Interrupted',landmarkSearched:3},{changed:true,retryPeaks:true})
 assert.equal(partial.landmarkSearched,3)
 assert.equal(partial.stale,false)
 assert.equal(partial.retryPeaks,true)
 for(const row of partial.providers.filter(r=>r.landmarkPrints))assert.equal(row.landmarkSearched,undefined)
 const archive=readSummary(creditData,project,{status:'complete',available:2045,searched:2045,archivePrints:191,
  archiveLandmarks:191,landmarkPrints:191,landmarkSearched:191,candidates:[]})
 assert.equal(archive.providers.find(r=>r.id==='jukebox').landmarkSearched,191)
 assert.equal(archive.providers.find(r=>r.id==='transfers').landmarkSearched,0)
 assert.equal(archive.checked,2045)
})
test('Video leads outside the playlists are searchable only in this song',()=>{
 const group=JSON.parse(read('assets/collections.json'))[0]
 const index=indexTitleGroups([group])
 const original=index.videos.size
 const existing=index.videos.values().next().value.row
 const video={id:'rsAsf0aTxQ0',title:'A public recording',channel:'First archive'}
 const other={id:'rsAsf0aTxQ1',title:'Alternate transfer',channel:'Second archive',seconds:137}
 const extended=songVideoIndex(index,[{videos:[video,existing,video],otherLengths:[other]}],[{...video,seconds:180}])
 assert.equal(extended.videos.size,original+2)
 assert.equal(index.videos.size,original)
 assert.equal(extended.videos.get(existing.id),index.videos.get(existing.id))
 const [item]=lookupTitles(extended,'https://youtu.be/'+video.id,'',true)
 assert.equal(item.seconds,180)
 assert(item.researchOnly)
 assert.deepEqual(item.playlists,[])
 assert.equal(lookupTitles(extended,other.id,'',true)[0].seconds,137)
 assert(!lookupTitles(extended,video.id,group.lists[0].id,true).length)
 assert(!lookupTitles(index,video.id,'',true).length)
})
test('Catalog comparison status distinguishes measurable passages from a finished negative or an interruption',()=>{
 const index={checkedReferences:['a'],ignoredReferences:['b'],ambiguousReferences:['c']}
 const match={asset:'a',at:2,sourceStart:5}
 assert.equal(referenceStatus(index,'a',[]).label,'No match')
 assert.equal(referenceStatus({...index,partial:true},'a',[]).label,'Partial scan')
 assert.equal(referenceStatus({...index,pending:true},'a',[]).label,'Comparing…')
 assert.equal(referenceStatus({...index,problem:'Unable to compare'},'a',[]).label,'Check failed')
 assert.equal(referenceStatus(index,'b',[match]).label,'Skipped')
 assert.equal(referenceStatus(index,'c',[match]).label,'Ambiguous')
 assert.equal(referenceStatus(index,'d',[match]).label,'Unchecked')
 assert.deepEqual(referenceStatus(index,'a',[match]),{label:'In Trace',matches:[match]})
})
test('Astra must select exactly one playlist or directory ID. Read-only catalog views never grant a lookup',()=>{
 const revision='current',recordingId='554a7a6e-24bb-4ce1-a91d-9c4812a1611e',videoId='01234567890'
 for(const view of ['catalog','directory','sources','tools']){
  assert.doesNotThrow(()=>checkTool('inspect_sound',{view},true))
  assert.throws(()=>checkTool('inspect_sound',{view,recordingId},true))
 }
 for(const view of ['catalog','directory'])assert.doesNotThrow(()=>checkTool('inspect_sound',{view,query:'Latimore'},true))
 for(const args of [{revision,recordingId},{revision,videoId}])assert.doesNotThrow(()=>checkTool('find_fingerprint',args,true))
 for(const args of [{revision},{revision,recordingId,videoId},{recordingId},{revision,recordingId:'unknown'},{revision,recordingId,query:'title'}])
  assert.throws(()=>checkTool('find_fingerprint',args,true))
})
test('Fixed companion checks return tool versions or explicit failures with no paths',async()=>{
 const checks=await studioVersions()
 assert(checks.companion>=24)
 assert.deepEqual(checks.tools.map(x=>x.name),['yt-dlp','ffmpeg','deno','codex'])
 for(const item of checks.tools){
  assert(Boolean(item.version)!==Boolean(item.problem))
  assert(!JSON.stringify(item).includes('/'))
 }
})
