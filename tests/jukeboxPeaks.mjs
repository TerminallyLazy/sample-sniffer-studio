// Real public-domain National Jukebox references. No media or network in tests.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes as strip} from 'node:module'
import {measurePublicTransfer} from '../tools/acoustic-index/build-landmarks.mjs'

const read=name=>readFileSync(new URL('../src/'+name,import.meta.url),'utf8')
const catalog=JSON.parse(read('assets/jukebox.json'))
const data=JSON.parse(read('assets/jukebox-peaks.json'))
const {validateLandmarks}=Function(read('landmarks.js')+'\nreturn {validateLandmarks}')()

test('The spectral index covers each verified Jukebox transfer once, on its complete clock',()=>{
 assert.deepEqual(Object.keys(data).sort(),['format','records'])
 assert.equal(data.format,'studio-jukebox-peaks-1')
 assert.equal(data.records.length,catalog.transfers.length)
 assert.deepEqual(data.records.map(row=>row.id),catalog.transfers.map(row=>row.id))
 const hashes=new Set(),peaks=new Set()
 for(const [i,{id,sha256,landmarks}] of data.records.entries()){
  assert.deepEqual(Object.keys(data.records[i]).sort(),['id','landmarks','sha256'])
  const item=catalog.transfers[i]
  assert.equal(item.sha256,sha256,id)
  assert(Number(item.date.slice(0,4))<1923)
  assert(item.genre.some(genre=>genre==='jazz'||genre==='blues'))
  assert.equal(validateLandmarks(landmarks,item.secs),true,id)
  const bytes=Buffer.from(landmarks,'base64url')
  assert.equal(bytes.readUInt8(0),1)
  const samples=bytes.readUInt32LE(1)
  assert(Math.abs(samples/11025-item.secs)<=.001,id)
  assert.equal(bytes.length,5+4*(1+Math.floor((samples-1024)/800)),id)
  assert(new Set(bytes.subarray(5)).size>40,id)
  hashes.add(sha256)
  peaks.add(landmarks)
 }
 assert.equal(hashes.size,data.records.length)
 assert.equal(peaks.size,data.records.length)
})

test('Studio attaches spectral measurements only to archive files, without changing playlist coverage',()=>{
 const execute=Function('jukeboxSignatures','localStorage',[
  read('recordingCodec.js'),strip(read('jukebox.ts')),
  strip(read('recordingCatalog.ts').split('const soundCatalog=')[0]),
  'return selectSignatures({videos:new Map()},[publicJukebox.pack])'
 ].join('\n'))
 const before=execute(catalog)
 const observations=new Map(data.records.map(row=>[row.id,row.landmarks]))
 const withPeaks={...catalog,transfers:catalog.transfers.map(r=>({...r,landmarks:observations.get(r.id)}))}
 const after=execute(withPeaks)
 assert.deepEqual(after.rows.map(r=>r.print),before.rows.map(r=>r.print))
 assert.equal(after.coverage.coveredVideos,0)
 assert.equal(after.coverage.landmarkPrints,catalog.transfers.length)
 assert.equal(after.coverage.archiveLandmarks,catalog.transfers.length)
 assert.equal(after.coverage.transferLandmarks,0)
 for(const row of after.rows){
  if(typeof row.print==='number')assert.equal(row.landmarks,undefined)
  else assert.equal(row.landmarks,observations.get(row.print.slice('jukebox-'.length)))
 }
})

test('The public reindexer rejects incomplete and altered files before decoding',()=>{
 const row=catalog.transfers[0]
 assert.throws(()=>measurePublicTransfer(row,Buffer.alloc(1)),/file length/i)
 assert.throws(()=>measurePublicTransfer(row,Buffer.alloc(row.bytes)),/archive transfer/i)
})
