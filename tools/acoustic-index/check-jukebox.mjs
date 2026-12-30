// Local, read-only verification of the National Jukebox catalog.
// This accepts a metadata package, published collection listings and
// optional local copies of the listed public domain transfers. No HTTP.
import {existsSync,readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import {join} from 'node:path'
import assert from 'node:assert/strict'
const root=process.argv[2]
if(!root)throw Error('Pass a directory with bulk-metadata.jsonl, bulk-manifest.json, jazz.html and blues.html.')
const resource=f=>readFileSync(new URL('../../src/'+f,import.meta.url))
const input=f=>readFileSync(join(root,f),'utf8')
const catalog=JSON.parse(resource('assets/jukebox.json'))
const metadata=new Map(input('bulk-metadata.jsonl').trim().split('\n').map(line=>{
 const item=JSON.parse(line)
 return [item.Recording_take_id,item]
}))
const manifest=new Map(JSON.parse(input('bulk-manifest.json')).rows.map(entry=>[entry[1],entry]))
const listings=new Map(),tracks=[],remeasured=[],longer=[]
for(const genre of ['jazz','blues']){
 const html=input(genre+'.html')
 assert(html.includes('identified to be in the public domain')&&html.includes('published prior to 1923'))
 for(const [,id] of html.matchAll(/<h4>.*?<\/h4>\s*<p><a href="https?:\/\/www\.loc\.gov\/item\/jukebox-(\d+)\/"/g)){
  if(!listings.has(id))listings.set(id,[])
  listings.get(id).push(genre)
 }
}
const hash=(alg,b)=>createHash(alg).update(b).digest('hex')
const decode=Function(resource('recordingCodec.js')+'\nreturn expandSignature')()
const module=new WebAssembly.Module(resource('assets/signatures.wasm'))
const reader=new WebAssembly.Instance(module).exports
const loaded=new Set(),prints=new Set(),takes=new Set()
function compare(item,bytes,words){
 // Require this exact file before decoding. Feed ffmpeg only the local
 // bytes, then check the independent reader that ships with Studio.
 assert.equal(bytes.length,item.bytes)
 assert.equal(hash('sha256',bytes),item.sha256)
 const mp3=spawnSync('ffmpeg',['-nostdin','-v','error','-protocol_whitelist','pipe','-f','mp3','-i','pipe:0',
  '-ac','1','-ar','44100','-f','s16le','pipe:1'],{input:bytes,maxBuffer:48*1024*1024})
 assert.equal(mp3.status,0,mp3.error?.message||mp3.stderr?.toString())
 const samples=mp3.stdout
 assert(Math.abs(samples.length/88200-item.secs)<.002)
 const dest=reader.audio_buffer(samples.length/2)
 new Uint8Array(reader.memory.buffer,dest,samples.length).set(samples)
 const count=reader.measure(44100)
 assert(Math.abs(count-words.length)<=2)
 const measured=new Uint32Array(reader.memory.buffer,reader.measured_words(),count)
 let differences=0
 const n=Math.min(words.length,count)
 for(let i=0;i<n;i++)for(let bits=words[i]^measured[i];bits;bits&=bits-1)differences++
 // The two resamplers need not be bit-identical.
 const mean=differences/n
 assert(mean<1,'Recheck '+item.id+' mean difference '+mean)
 return {id:item.id,comparedFrames:n,meanDifference:+mean.toFixed(5)}
}
for(const r of catalog.transfers){
 const {id,title,date,label,number,matrix,take,signature,frames}=r
 const source=metadata.get(id)
 assert(source&&source.Digitized&&source.Source_collection==='National Jukebox')
 const record=manifest.get(source.Id)
 assert.deepEqual(listings.get(id),r.genre)
 assert(date===source.Date&&Number(date.slice(0,4))<1923)
 assert.equal(source.Url,'https://www.loc.gov/item/jukebox-'+id+'/')
 assert.equal(record[0],'jukebox-'+id+'_1.mp3')
 assert.equal(source.Recording_label,label)
 assert.equal(source.Recording_matrix_number.trim().split(/\s+/)[0],matrix)
 assert.equal(source.Recording_take_number,take)
 assert.equal(source.Recording_catalog_number,number)
 assert(source.Preview_url.some(page=>page.includes(':'+r.file+':'+r.file+'/')))
 // The descriptive metadata drops the opening quote on the Joe Turner medley.
 const displayTitle=id==='19795'?"'"+source.Title:source.Title
 assert.equal(title.normalize('NFC'),displayTitle.normalize('NFC'))
 const identity=[label,matrix,take].join('/')
 assert(!takes.has(identity)&&!loaded.has(id)&&!prints.has(signature))
 loaded.add(id);takes.add(identity);prints.add(signature)
 const words=decode(signature,frames)
 assert(new Set(words).size>=20)
 assert(Math.abs(r.secs-frames*1365/11025)<4)
 const [size,digest]=r.prefix||[r.bytes,record[2]]
 assert.equal(size,record[3])
 assert.equal(digest,record[2])
 assert.match(r.sha256,/^[0-9a-f]{64}$/)
 if(r.prefix){
  assert(size<r.bytes)
  longer.push({id,listedBytes:size,transferBytes:r.bytes})
 }
 const path=join(root,id+'.mp3')
 if(existsSync(path)){
  const bytes=readFileSync(path)
  assert.equal(hash('md5',bytes.subarray(0,size)),digest)
  remeasured.push(compare(r,bytes,words))
 }
 tracks.push({id,artist:r.artist,title,page:source.Url,date,identity,frames,seconds:r.secs,
  sha256:r.sha256,manifestBytes:size,manifestMD5:digest})
}
assert.equal(listings.size,191)
if(!process.argv.includes('--subset'))assert.deepEqual(loaded,new Set(listings.keys()))
for(const claim of catalog.records){
 const r=catalog.transfers.find(t=>t.id===claim.archive.id)
 for(const key of ['title','date','label','matrix','take','number','file'])assert.equal(r[key],claim.archive[key])
}
console.log(JSON.stringify({catalog:hash('sha256',resource('assets/jukebox.json')),
 source:catalog.transferSource,collections:catalog.collection,listed:listings.size,measured:tracks.length,
 seconds:+tracks.reduce((n,r)=>n+r.seconds,0).toFixed(3),frames:tracks.reduce((n,r)=>n+r.frames,0),
 longer,remeasured,tracks},null,2))
