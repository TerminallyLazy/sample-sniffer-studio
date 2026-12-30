import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {signatureDurationFits} from '../bridge/signature-titles.mjs'

const read=file=>JSON.parse(readFileSync(new URL(file,import.meta.url),'utf8'))
const catalog=read('../src/assets/fingerprints.json')
const archive=read('../src/assets/jukebox.json')
const uploads=new Map()
for(const group of read('../src/assets/collections.json'))for(const list of group.lists)
 for(const row of list.rows)if(!uploads.has(row.id))uploads.set(row.id,row.seconds)

test('Each bundled upload has one credit and timing class or one recorded gap',()=>{
 const used=new Set(),tags=new Set()
 for(const row of catalog.records){
  assert(row.videos.length||row.related?.length)
  assert(row.mbid||row.submission)
  if(row.submission){
   const {date,meta,track,fingerprintDate=date}=row.submission
   assert(fingerprintDate<=date)
   const credit=[date,meta,track].join('/')
   assert(!tags.has(credit),'Repeated contributor credit '+credit)
   tags.add(credit)
  }
  for(const id of [...row.videos,...(row.related||[])]){
   assert(uploads.has(id),'Unknown upload '+id)
   assert(!used.has(id),'Repeated upload '+id)
   assert.equal(signatureDurationFits(uploads.get(id),row.seconds),row.videos.includes(id),id)
   used.add(id)
  }
 }
 for(const [id,reason] of Object.entries(catalog.gaps)){
  assert(uploads.has(id)&&!used.has(id),'Unexpected gap '+id)
  assert(reason?.trim())
  used.add(id)
 }
 assert.equal(used.size,uploads.size)
})

test('Held-out measurements stay out of primary and alternate indexes',()=>{
 const prints=new Set(),signatures=new Set()
 for(const row of [...catalog.records,...archive.records]){
  for(const sample of row.alternate?[row,row.alternate]:[row]){
   assert(!prints.has(sample.print),'Repeated measurement '+sample.print)
   assert(!signatures.has(sample.signature),'Repeated fingerprint '+sample.print)
   prints.add(sample.print)
   signatures.add(sample.signature)
  }
 }
 for(const row of archive.transfers)signatures.add(row.signature)
 for(const query of read('alternateSignatures.json').queries){
  assert(prints.has(query.reference),'Reference missing for '+query.print)
  assert(!prints.has(query.print),'Query indexed as a source '+query.print)
  assert(!signatures.has(query.signature),'Query data indexed under another name '+query.print)
 }
})
