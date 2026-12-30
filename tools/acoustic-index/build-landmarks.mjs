// Rebuild the spectral-peak index from the verified National
// Jukebox transfers. This utility is never invoked by Studio or its build.
// Use the following inputs in <directory>, as in check-jukebox.mjs.
// https://data.labs.loc.gov/jukebox/metadata.jsonl → bulk-metadata.jsonl
// https://data.labs.loc.gov/jukebox/manifest.json → bulk-manifest.json
// https://citizen-dj.labs.loc.gov/loc-jukebox-jazz/use/ → jazz.html
// https://citizen-dj.labs.loc.gov/loc-jukebox-blues/use/ → blues.html
// node tools/acoustic-index/build-landmarks.mjs <directory> <output.json> [--fetch] [--resume]
// Without --fetch, the only input audio is <directory>/<take-id>.mp3.
// --fetch reads missing transfers only from the fixed Library URL in RAM.
import {createHash} from 'node:crypto'
import {existsSync,readFileSync,renameSync,writeFileSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {join,resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {parseArgs} from 'node:util'
import {setTimeout as wait} from 'node:timers/promises'
import assert from 'node:assert/strict'

const source=f=>new URL('../../src/'+f,import.meta.url)
const catalogBytes=readFileSync(source('assets/jukebox.json'))
const catalog=JSON.parse(catalogBytes)
const {makeLandmarks,validateLandmarks}=Function(readFileSync(source('landmarks.js'),'utf8')+
 '\nreturn {makeLandmarks,validateLandmarks}')()
const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
const format='studio-jukebox-peaks-1'
const rate=11025

// Require the original public-domain item lists and all of the metadata
// joins before making a request. No arbitrary URL can be supplied.
function audit(directory){
 const checker=fileURLToPath(new URL('check-jukebox.mjs',import.meta.url))
 const status=spawnSync(process.execPath,[checker,directory],{encoding:'utf8',maxBuffer:4*1024*1024})
 assert.equal(status.status,0,status.stderr||'National Jukebox metadata check failed.')
 const proof=JSON.parse(status.stdout)
 assert.equal(proof.catalog,digest(catalogBytes))
 assert.equal(proof.listed,catalog.transfers.length)
 assert.deepEqual(proof.tracks.map(row=>row.id),catalog.transfers.map(row=>row.id))
 for(const row of catalog.transfers){
  assert.match(row.id,/^\d{1,10}$/)
  assert.match(row.date,/^19(?:[01]\d|2[0-2])-\d\d-\d\d$/)
  assert.match(row.file,/^dlc_victor_\d+_\d+_[bc]\d+_\d+$/)
  assert(Number.isInteger(row.bytes)&&row.bytes>0&&row.bytes<=6e6)
  assert(Number.isFinite(row.secs)&&row.secs>0&&row.secs<=420)
  assert.match(row.sha256,/^[a-f0-9]{64}$/)
 }
}

let nextRequest=0
async function readTransfer(row){
 const {file}=row
 await wait(Math.max(0,nextRequest-Date.now()))
 nextRequest=Date.now()+7100
 const url='https://tile.loc.gov/storage-services/service/mbrsrs/mbrsjukebox/'+file+'/'+file+'.mp3'
 const response=await fetch(url,{redirect:'error',credentials:'omit',signal:AbortSignal.timeout(40000)})
 if(response.status!==200){
  if(response.status===429)nextRequest=Date.now()+Math.max(60000,Number(response.headers.get('retry-after'))*1000||0)
  await response.body?.cancel()
  throw Error('Library returned HTTP '+response.status)
 }
 const bytes=Buffer.alloc(row.bytes)
 let position=0
 for await(const data of response.body){
  if(position+data.length>bytes.length)throw Error('Transfer larger than expected.')
  bytes.set(data,position)
  position+=data.length
 }
 return bytes.subarray(0,position)
}

export function measurePublicTransfer(row,bytes){
 assert.equal(bytes.length,row.bytes,'The file length has changed.')
 assert.equal(digest(bytes),row.sha256,'The archive transfer has changed.')
 // As in check-jukebox.mjs, use an unseekable pipe to preserve the same
 // MP3 delay and end padding. Measure the entire archive clock.
 const decoded=spawnSync('ffmpeg',['-nostdin','-v','error','-protocol_whitelist','pipe','-f','mp3','-i','pipe:0',
  '-ac','1','-ar',String(rate),'-f','s16le','pipe:1'],{input:bytes,maxBuffer:16*1024*1024,timeout:30000})
 assert.equal(decoded.status,0,decoded.error?.message||'Could not decode the archive recording.')
 const raw=decoded.stdout
 assert(Math.abs(raw.length/(2*rate)-row.secs)<=.001,'The decoded duration differs from the listed file.')
 const landmarks=makeLandmarks(new Int16Array(raw.buffer,raw.byteOffset,raw.length/2),rate)
 assert.equal(validateLandmarks(landmarks,row.secs),true)
 return {id:row.id,sha256:row.sha256,landmarks}
}

async function main(){
 const {values,positionals}=parseArgs({allowPositionals:true,options:{fetch:{type:'boolean'},resume:{type:'boolean'}}})
 if(positionals.length!==2||!positionals[1].endsWith('.json'))throw Error('Pass a metadata directory and a new JSON output filename.')
 const [directory,output]=positionals.map(value=>resolve(value))
 const progress=output+'.in-progress'
 if(existsSync(output))throw Error('Choose a new output filename.')
 if(existsSync(progress)&&!values.resume)throw Error('Use --resume to continue this export.')
 if(spawnSync('ffmpeg',['-version'],{stdio:'ignore',timeout:10000}).status!==0)throw Error('Install FFmpeg before measuring the archive.')
 audit(directory)
 const measured=new Map()
 if(values.resume&&existsSync(progress)){
  const prior=JSON.parse(readFileSync(progress,'utf8'))
  assert(prior.format===format&&Array.isArray(prior.records),'Unrecognized Jukebox checkpoint.')
  const byId=new Map(catalog.transfers.map(r=>[r.id,r]))
  for(const {id,sha256,landmarks} of prior.records){
   const item=byId.get(id)
   assert(item&&item.sha256===sha256&&!measured.has(id),'Unknown, changed or duplicate transfer in checkpoint.')
   assert.equal(validateLandmarks(landmarks,item.secs),true)
   measured.set(id,{id,sha256,landmarks})
  }
 }
 const pack=()=>JSON.stringify({format,records:catalog.transfers.map(row=>measured.get(row.id)).filter(Boolean)})+'\n'
 const write=()=>{
  const temp=progress+'.'+process.pid
  writeFileSync(temp,pack(),{flag:'wx',mode:0o600})
  renameSync(temp,progress)
 }
 const failed=[]
 for(const row of catalog.transfers){
  if(measured.has(row.id))continue
  const name=join(directory,row.id+'.mp3')
  if(!existsSync(name)&&!values.fetch)throw Error('Missing local transfer '+row.id+'.')
  try{
   const input=existsSync(name)?readFileSync(name):await readTransfer(row)
   const record=measurePublicTransfer(row,input)
   measured.set(row.id,record)
  }catch(error){
   failed.push(row.id)
   console.error(new Date().toISOString(),row.id,error.message)
   continue
  }
  write()
  console.log(new Date().toISOString(),measured.size+'/'+catalog.transfers.length,row.id,row.secs,measured.get(row.id).landmarks.length)
 }
 if(failed.length)throw Error('Check unfinished transfers before using --resume: '+failed.join(', '))
 assert.equal(measured.size,catalog.transfers.length)
 write()
 renameSync(progress,output)
 console.log('Verified',measured.size,'complete public-domain transfers.',digest(readFileSync(output)))
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 main().catch(error=>{console.error(error.message);process.exitCode=1})
}
