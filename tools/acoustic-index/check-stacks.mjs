// Local integration test for stacked archive recordings, with no requests
// to a catalog, assistant or audio service. No test audio is saved.
import {readFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {stripTypeScriptTypes} from 'node:module'
import {createHash} from 'node:crypto'
import {join} from 'node:path'
import assert from 'node:assert/strict'

const folder=process.argv[2]
if(!folder)throw Error('Supply a directory of National Jukebox MP3s named by recording ID.')
const read=name=>readFileSync(new URL('../../src/'+name,import.meta.url))
const hash=data=>createHash('sha256').update(data).digest('hex')
const archive=JSON.parse(read('assets/jukebox.json'))
const playlist=JSON.parse(read('assets/fingerprints.json'))
const hz=44100,frames=t=>Math.round(t*hz)
const cuts=[
 ['129854',130.57,1],['188857',130.04,1.08],['313413',147.09,-1],['19795',139.94,1.015],
 ['38191',144.72,.91],['37845',138.84,-1.12],['40562',149.70,1],['119704',123.50,.90],
 ['20378',172.66,1.125],['131021',141.93,-1],['34377',155.83,1.03],['130221',131.86,.97]
]
const song=new Float32Array(60*hz),audio=new Map(),truth=[]
for(const [index,[id,offset,speed]] of cuts.entries()){
 const transfer=archive.transfers.find(x=>x.id===id)
 const bytes=readFileSync(join(folder,id+'.mp3'))
 assert.equal(hash(bytes),transfer.sha256,'Unexpected transfer '+id)
 const raw=execFileSync('ffmpeg',['-v','error','-nostdin','-i','pipe:0','-ac','1','-ar',String(hz),'-f','s16le','pipe:1'],{input:bytes,maxBuffer:64*1024*1024})
 const pcm=Float32Array.from(new Int16Array(raw.buffer,raw.byteOffset,raw.length/2),x=>x/32768)
 audio.set(id,pcm)
 const depth=Math.floor(index/4),slot=index%4
 const from=2+slot*14+depth*(1+.05*slot),duration=[12,10,7.5][depth]
 const source=offset+1.09+.18*slot,n=frames(duration),first=frames(from)
 const part=Float32Array.from({length:n},(_,j)=>{
  const t=frames(source)+(speed<0?n-1-j:j)*Math.abs(speed),k=Math.floor(t),f=t-k
  return (pcm[k]*(1-f)+pcm[k+1]*f)*Math.min(1,j/1323,(n-1-j)/1323)
 })
 const rms=Math.sqrt(part.reduce((s,x)=>s+x*x,0)/n+1e-15)
 assert(rms>0)
 const gain=10**(-5*depth/20)/rms
 for(let j=0;j<n;j++)song[first+j]+=part[j]*gain
 truth.push({id,depth,source,from,duration,speed})
}
const peak=song.reduce((s,x)=>Math.max(s,Math.abs(x)),0)
const target={id:'mix',pcm:song.map(x=>Math.round(x*29000/peak)/32768)}
const module=new WebAssembly.Module(read('assets/signatures.wasm'))
const catalog=read('recordingCatalog.ts').toString()
const source=['dsp','forensics','recordingCodec','recordingScan','passageScan','reconcile'].map(f=>read(f+'.js').toString())
const {scan,phase,compare,segments}=Function('frame',[...source,
 stripTypeScriptTypes(catalog.slice(catalog.indexOf('function foregroundSegments('),catalog.indexOf('function underCue('))),
 'return {scan:scanRecordingIndex,phase:passageScan,compare:reconcileChops,segments:foregroundSegments}'
].join('\n'))(frames)
const rows=[...playlist.records,...archive.records].flatMap(r=>[r,...(r.alternate?[r.alternate]:[])])
for(const r of archive.transfers)rows.push({...r,seconds:r.secs})
const records=rows.map(({signature,seconds,frames})=>({signature,seconds,frames}))
const refs=[],matched=[],cache=[],seen=new Set(),found=[]
const staged=compare.library(target,[],[],phase)
const noop=()=>{}
for(let depth=0;depth<3;depth++){
 const quiet=depth?segments(matched,new WeakMap(),depth):null
 if(depth)assert(quiet.length)
 // The search receives only numerical features and the mono recording.
 const result=scan(new WebAssembly.Instance(module).exports,records,target.pcm,depth?[]:phase.repeats(target.pcm),noop,null,null,null,quiet)
 assert.equal(result.searched,records.length)
 const batch=[]
 for(const hit of result.groups){
  const id=rows[hit.id].id
  assert(audio.has(id),'Unexpected lead '+rows[hit.id].title)
  if(seen.has(id))continue
  batch.push(id)
  const a={id,pcm:audio.get(id)}
  const check=staged(a,noop,true)
  assert.equal(check.state,'matched',id)
  seen.add(id);cache.push(check.take)
  matched.push({a,tracks:check.take.tracks});refs.push(a)
 }
 assert.deepEqual(new Set(batch),new Set(truth.filter(q=>q.depth===depth).map(q=>q.id)))
 found.push(batch.length)
}
function inspect(saved){
 const {matches}=compare(target,refs,[],noop,phase,saved)
 assert.equal(matches.length,12)
 let seconds=0
 const clocks=[]
 for(const q of truth){
  const m=matches.find(m=>m.asset===q.id)
  assert(m&&m.method==='phase')
  assert.equal(m.reverse,q.speed<0)
  assert(Math.abs(m.rate-Math.abs(q.speed))<.003)
  const from=Math.max(m.at,q.from),end=Math.min(m.at+m.duration,q.from+q.duration)
  assert(end-from>q.duration-.2,'Incomplete waveform '+q.id)
  for(const t of [from,end]){
   const expected=q.source+(q.speed<0?q.duration:0)*Math.abs(q.speed)+(t-q.from)*q.speed
   const observed=m.reverse?m.sourceEnd-(t-m.at)*m.rate:m.sourceStart+(t-m.at)*m.rate
   assert(Math.abs(expected-observed)<.01,'Source clock '+q.id)
   clocks.push(observed)
  }
  seconds+=end-from
 }
 return {seconds,clocks}
}
const added=inspect(cache),fresh=inspect([])
for(const [i,c] of added.clocks.entries())assert(Math.abs(fresh.clocks[i]-c)<.01)
assert(Math.abs(fresh.seconds-added.seconds)<.01)
console.log(JSON.stringify({fingerprints:records.length,found,passages:seen.size,expectedSeconds:118,
 incremental:added.seconds,fresh:fresh.seconds,target:hash(target.pcm)},null,2))
