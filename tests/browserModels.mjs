import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
const read=f=>readFileSync(new URL('../src/'+f,import.meta.url))
const script=f=>read(f).toString('utf8')
test('The two public weight manifests account for every byte and every tensor',()=>{
 for(const [name,bytes] of [['stems',504718880],['investigator',24534076]]){
  const manifest=JSON.parse(script(name+'/manifest.json')),keys=new Set()
  let total=0
  for(const [sha,size,list] of manifest.shards){
   assert.match(sha,/^[a-f0-9]{64}$/)
   assert.ok(size>0&&size<=9*1024*1024)
   total+=size
   let offset=0
   for(const [label,length,n,k] of list){
    assert(!keys.has(label));keys.add(label)
    assert.equal(length%4,0)
    if(k){
     assert(k<=4096&&k%32===0&&n%8===0)
     assert.equal(length,k*n*9/8)
    }
    offset+=length
   }
   assert.equal(offset,size)
  }
  assert.equal(total,bytes)
 }
})
test('The release route serves only verified model parts and is read-only by default',async()=>{
 const bytes=read('stems/cpu.wasm'),digest=createHash('sha256').update(bytes).digest('hex')
 const stored=new Map(),env={BUCKET:{
  async put(key,body){stored.set(key,{body,size:body.byteLength});return true},
  async get(key){return stored.get(key)},
  async head(key){return stored.has(key)?{size:bytes.length}:null}
 }}
 const run=Function('studioWeights',script('modelHost.mjs')+'\nreturn modelAsset')({[digest]:bytes.length})
 const origin='https://example.com'
 function call(method,body,hash=digest){
  const path='/models/'+hash
  return run(new Request(origin+path,{method,body,headers:{origin,'content-length':String(body?.length||0),'content-type':'application/octet-stream'}}),env,path)
 }
 assert.equal((await call('GET')).status,404)
 assert.equal((await call('PUT',bytes)).status,405)
 env.SNIFFER_MODEL_SEED='private-release'
 assert.equal((await call('PUT',bytes.subarray(1))).status,413)
 assert.equal((await call('PUT',Buffer.alloc(bytes.length))).status,422)
 assert.equal((await call('PUT',bytes,'a'.repeat(64))).status,404)
 assert.equal(stored.size,0)
 assert.equal((await call('PUT',bytes)).status,201)
 delete env.SNIFFER_MODEL_SEED
 assert.equal((await call('PUT',bytes)).status,405)
 assert.equal((await call('HEAD')).headers.get('content-length'),String(bytes.length))
 assert.deepEqual(Buffer.from(await (await call('GET')).arrayBuffer()),bytes)
})
test('Browser and native clocks agree across partial and overlapping windows',async()=>{
 const {separateSong,mixtureSpectrum,reconstruct}=Function(script('stems/audio.js')+'\nreturn {separateSong,mixtureSpectrum,reconstruct}')()
 for(const n of [22050,176420,352800,352801,151*44100+13]){
  const x=Float32Array.from({length:n},(_,i)=>Math.sin(i*.315))
  let count=0
  const result=await separateSong(x,async y=>{count++;return y},()=>{})
  assert.equal(count,Math.ceil(n/176400)+(n>352800?1:0))
  assert(result.every((v,i)=>Math.abs(v-x[i])<2e-6))
  if(n===352800){
   const fft=mixtureSpectrum(x),mask=new Float32Array(fft.length*2)
   for(let j=0;j<mask.length;j+=8)mask[j]=1
   assert(reconstruct(fft,mask,n).every((v,i)=>Math.abs(v-x[i])<2e-6))
  }
 }
})
test('Scalar graph operations agree with the CPU SIMD kernels',async()=>{
 const open=Function(script('stems/cpu.js')+'\nreturn openStemCPU')()
 const cpu=await open(read('stems/cpu.wasm'))
 const x=Float32Array.from({length:32},(_,i)=>(i-4)/100)
 const w=Int8Array.from({length:32*8},(_,i)=>i%247-123)
 const scale=Float32Array.of(.2,.8,.7,.01,.65,.42,.33,1)
 const out=cpu.alloc(8),inBuf=cpu.upload(x)
 cpu.run('linear',out,[inBuf,cpu.upload(w),cpu.upload(scale),cpu.upload(x)],[1,32,8])
 const result=cpu.read(out,8)
 for(let j=0;j<8;j++){
  const ref=x.reduce((s,a,i)=>s+a*w[i*8+j]/127*scale[j],x[j])
  assert(Math.abs(ref-result[j])<1e-5)
 }
})

test('The downloadable source includes a runnable worker, build inputs and licenses, with no checkpoint or local paths',async()=>{
 const {browserSourceZip}=await import('../scripts/browser-source.mjs')
 const zip=browserSourceZip(),files=[]
 for(let at=0;zip.readUInt32LE(at)===0x04034b50;){
  const start=at+30,length=zip.readUInt16LE(at+26)
  files.push(zip.subarray(start,start+length).toString())
  at=start+length+zip.readUInt16LE(at+28)+zip.readUInt32LE(at+18)
 }
 assert(files.length>=25)
 for(const file of ['LICENSE','README.md','tools/browser-stems/example.mjs','tools/browser-stems/kernels.c',
  'src/stems/cpu.wasm','src/investigator/encoder.js','src/stems/worker.js','src/assets/minilm-license.txt','src/assets/stem-fission-license.txt']){
  assert.ok(files.includes('Browser-tools/'+file),file)
 }
 for(const path of files){
  assert.ok(path.startsWith('Browser-tools/'))
  assert.doesNotMatch(path,/\.env|\.pt$|\.safetensors|^\//)
 }
 assert(zip.length<1500000)
})
