// Recompute public catalog coverage using the same selector as the browser.
// Offline only. The report contains links and counts, no target or library data.
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes as strip} from 'node:module'
import assert from 'node:assert/strict'
import {catalogName,catalogKeys,signatureDurationFits} from '../bridge/signature-titles.mjs'

const file=name=>readFileSync(new URL('../src/'+name,import.meta.url),'utf8')
const read=name=>JSON.parse(file('assets/'+name+'.json'))
const groups=read('collections'),pack=read('fingerprints')
const {indexTitleGroups,readSignaturePack,selectSignatures,signatureDuration,partialSignature}=
 Function('catalogName','catalogKeys','signatureDurationFits',[
  file('recordingCodec.js'),strip(file('collectionIndex.ts')),strip(file('recordingCatalog.ts').split('const soundCatalog=')[0]),
  'return {indexTitleGroups,readSignaturePack,selectSignatures,signatureDuration,partialSignature}'
 ].join('\n'))(catalogName,catalogKeys,signatureDurationFits)

const clean=readSignaturePack(pack),index=indexTitleGroups(groups)
const result=selectSignatures(index,[clean])
const direct=new Map()
for(const item of clean.records){
 assert(item.videos.length>0||item.related?.length,'A built-in print must have at least one playlist entry')
 const {mbid,acoustid,print,frames}=item
 assert(frames>0&&(mbid||item.submission)&&acoustid&&print)
 for(const id of [...item.videos,...(item.related||[])]){
  assert(index.videos.has(id),'Unknown upload '+id)
  assert(!direct.has(id),'Two editions selected for '+id)
  const close=signatureDurationFits(index.videos.get(id).row.seconds,item.seconds)
  assert.equal(close,item.videos.includes(id),'Misclassified recording length for '+id)
  direct.set(id,item)
 }
}
assert.equal(result.coverage.available,clean.records.length+result.coverage.alternatePrints)
assert.equal(result.coverage.alternatePrints,clean.records.filter(r=>r.alternate).length)
assert.equal(result.coverage.excludedVideos,0)
assert.equal(result.coverage.independent,0)
assert.equal(result.coverage.coveredVideos,result.coverage.similarLength+result.coverage.differentLength)
assert.equal(result.related.size,result.coverage.differentLength)
assert.equal(result.coverage.videos,result.coverage.coveredVideos+result.coverage.titlesOnly)
const reasons={},entries=[]
for(const [id,{row,origins}] of index.videos){
 const item=result.videos.get(id)||result.related.get(id)
 const reason=result.related.has(id)?'other-length':item?'fingerprint':pack.gaps?.[id]||'unchecked'
 const source=item?{
  artist:item.artist,title:item.title,recording:item.mbid?'https://musicbrainz.org/recording/'+item.mbid:'https://acoustid.org/track/'+item.acoustid,
  ...(item.submission?{submission:item.submission}:{}),
  fingerprint:'https://acoustid.org/fingerprint/'+item.print,
  ...(item.alternate?{alternate:{fingerprint:'https://acoustid.org/fingerprint/'+item.alternate.print,
   offsetSeconds:+(item.alternate.lag*1365/11025).toFixed(3),measured:+signatureDuration(item.alternate).toFixed(2)}}:{}),
  ...(item.edition?{edition:{...item.edition,page:'https://musicbrainz.org/release/'+item.edition.id}}:{}),
  duration:item.seconds,measured:+signatureDuration(item).toFixed(2),partial:partialSignature(item),
  association:result.related.has(id)?'different length':direct.has(id)?'catalog':'metadata alias'
 }:undefined
 entries.push({id,title:row.title,channel:row.channel,seconds:row.seconds,
  lists:[...origins.values()].map(l=>l.title),reason,source})
 reasons[reason]=(reasons[reason]||0)+1
}
const collections=groups.map(g=>{
 const item=selectSignatures(indexTitleGroups([g]),[clean])
 return {name:g.title,lists:g.lists.length,...item.coverage}
})
const lists=[...index.lists].map(([id,title])=>{
 const selected=groups.flatMap(g=>g.lists.filter(l=>l.id===id))
 return {id,title,...selectSignatures(indexTitleGroups([{lists:selected}]),[clean]).coverage}
})
console.log(JSON.stringify({date:clean.date,source:pack.data,license:pack.license,changes:pack.changes,
 ...result.coverage,submissionCredits:clean.records.filter(r=>r.submission).length,reasons,collections,lists,entries},null,2))
