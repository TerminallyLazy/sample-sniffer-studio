// SNIFFER_ARCHIVE_SCALE=1 node --test tests/fullTransferScan.mjs
// Scale mode borrows only playlist durations for the generated controls.
// Set SNIFFER_ARCHIVE_SCALE=mixed to also index Studio's existing prints.
// Set SNIFFER_ARCHIVE_SCALE=dual for full contributor packs with both methods.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'

const read=name=>readFileSync(new URL('../src/'+name,import.meta.url))
const api=Function([
 ...['dsp.js','forensics.js','recordingCodec.js','recordingScan.js','landmarks.js'].map(file=>read(file).toString()),
 ...['transferPack.ts','collectionIndex.ts','recordingCatalog.ts','landmarkPass.ts'].map(file=>
  stripTypeScriptTypes(read(file).toString().split('const soundCatalog=')[0])),
 'return {makeTransferRecord,readTransferPack,exportTransferPack,indexTitleGroups,selectSignatures,scanRecordingIndex,makeLandmarks,searchLandmarks,mergeLandmarkPass}'
].join('\n'))()
const wasm=new WebAssembly.Module(read('assets/signatures.wasm'))
const engine=()=>new WebAssembly.Instance(wasm).exports
const hz=11025

// Filter random pressure fluctuations through two changing formants. Each
// burst has independent colour and length and no repeating rhythmic grid.
function bursts(pcm,seed){
 const random=()=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return (seed>>>0)/4294967296}
 for(let i=0;i<pcm.length;){
  const end=Math.min(pcm.length,i+800+Math.floor(2600*random()))
  const a=1.92*Math.cos(.17+1.05*random()),b=1.88*Math.cos(.76+1.46*random())
  let x=0,y=0,u=0,v=0
  for(;i<end;i++){
   const noise=random()-.5
   const first=a*x-.9216*y+noise,second=b*u-.8836*v+noise
   y=x;x=first;v=u;u=second
   pcm[i]=Math.max(-32767,Math.min(32767,1700*x+2300*u))
  }
 }
 return pcm
}

// Only the mixture goes to the detector. Its normal 44.1 kHz input has a
// separate interference bed and different sample spacing from the archive.
function overlay(mix,source,at,from,rate,gain){
 for(let i=0;i<8*hz*4;i++){
  const t=from*hz+(rate<0?i-8*hz*4:i)*rate/4,j=Math.floor(t),f=t-j
  mix[at*4*hz+i]+=gain*((1-f)*source[j]+f*source[j+1])/32768
 }
}

test('A full transfer finds several anonymous sounds past two minutes on their own source clocks',t=>{
 const mixed=process.env.SNIFFER_ARCHIVE_SCALE==='mixed'
 const dual=process.env.SNIFFER_ARCHIVE_SCALE==='dual'
 const scale=mixed||dual||process.env.SNIFFER_ARCHIVE_SCALE==='1'
 const lengths=scale?[...api.indexTitleGroups(JSON.parse(read('assets/collections.json'))).videos.values()]
  .map(({row})=>row.seconds):[171,180,156,193,147,165,159,133]
 const longest=lengths.indexOf(Math.max(...lengths))
 const ids=lengths.map((v,i)=>v>=150&&i!==longest?i:-1).filter(i=>i>=0).slice(0,3).concat(longest)
 const mix=new Float32Array((scale?142:41)*4*hz)
 const w=engine(),start=performance.now(),expected=[]
 const records=lengths.map((seconds,i)=>{
  const n=seconds*hz,addr=w.audio_buffer(n)
  const source=bursts(new Int16Array(w.memory.buffer,addr,n),Math.imul(i+1,0x9e3779b9))
  const j=ids.indexOf(i)
  if(j>=0){
   const from=seconds-13,at=scale&&j===3?130:1+10*j,rate=[1,-1,1.05946,1][j]
   overlay(mix,bursts(new Int16Array(10*hz),1978+j),at,1,1,.16)
   overlay(mix,source,at,from,rate,.78)
   expected.push({i,from,at,rate})
  }
  const landmarks=dual?api.makeLandmarks(source,hz):undefined
  const frames=w.measure(hz),words=new Uint32Array(w.memory.buffer,w.measured_words(),frames)
  return api.makeTransferRecord({title:'Control',artist:'Anonymous',version:'upload',seconds,landmarks,
   video:'Control'+String(i).padStart(4,'0'),words})
 })
 const measured=performance.now()
 const pack=api.readTransferPack({format:'studio-transfers-1',name:'Test',date:'2026-01-01',records})
 const titles=records.map(({video,title,seconds})=>({id:video,title,seconds,channel:''}))
 const index=api.indexTitleGroups([{lists:[{id:'controls',count:titles.length,rows:titles}]}])
 const {rows,coverage}=api.selectSignatures(index,[pack])
 assert.equal(coverage.transferPrints,lengths.length)
 assert.equal(coverage.uploadPrints,lengths.length)
 assert.equal(coverage.partial,0)
 const bytes=Buffer.byteLength(JSON.stringify(api.exportTransferPack(pack)))
 if(dual){
  assert.equal(coverage.landmarkPrints,lengths.length)
  assert.ok(bytes<=28*1024*1024,'The generated dual catalog no longer fits in a single pack.')
 }
 const anonymous=rows.map(({signature,frames,seconds})=>({signature,frames,seconds}))
 if(mixed){
  const publicCatalog=JSON.parse(read('assets/fingerprints.json'))
  const jb=JSON.parse(read('assets/jukebox.json'))
  const extra=publicCatalog.records.concat(jb.records).flatMap(r=>r.alternate?[r,r.alternate]:[r]).concat(jb.transfers)
  anonymous.push(...extra.map(({signature,frames,seconds,secs})=>({signature,frames,seconds:seconds??secs})))
 }
 const prepared=performance.now()
 let result=api.scanRecordingIndex(engine(),anonymous,mix,[],()=>{})
 const primary=performance.now()
 if(dual){
  const peaks=api.searchLandmarks(mix,4*hz,rows.map(({seconds,landmarks})=>({seconds,landmarks})))
  result=api.mergeLandmarkPass(result,{...peaks,ids:rows.map((_,i)=>i)},anonymous,mix.length/(4*hz))
  assert.equal(result.landmarkSearched,lengths.length)
  for(const {i} of expected)assert.ok(peaks.groups.some(g=>g.id===i),'Missing peak match '+i)
 }
 const end=performance.now()
 if(scale)t.diagnostic(JSON.stringify({controls:records.length,generatedSeconds:lengths.reduce((n,v)=>n+v,0),
  longest:Math.max(...lengths),totalFrames:anonymous.reduce((n,r)=>n+r.frames,0),controlBytes:bytes,
  ...(dual?{peakMs:Math.round(end-primary),peakSearched:result.landmarkSearched}:{}),
  generationMs:Math.round(measured-start),validationMs:Math.round(prepared-measured),scanMs:Math.round(end-prepared),
  searched:result.searched,passes:result.passes,comparisons:result.comparisons,hits:result.groups}))
 assert.equal(result.searched,anonymous.length)
 assert.equal(expected.length,4)
 for(const {i,from,at,rate} of expected){
  const hit=result.groups.find(r=>r.id===i)
  assert.ok(hit&&!hit.possibleSameRecording,'Missing control '+i)
  const cue=hit.cues.find(c=>c.start<at+4&&c.end>at+4)
  assert.ok(cue&&cue.sourceStart>120&&cue.end-cue.start>4,JSON.stringify(hit))
  assert.equal(cue.reverse,rate<0)
  assert.ok(Math.abs(cue.rate-Math.abs(rate))<.01)
  const lo=from+(rate<0?at+8-cue.end:cue.start-at)*Math.abs(rate)
  const hi=from+(rate<0?at+8-cue.start:cue.end-at)*Math.abs(rate)
  assert.ok(Math.abs(cue.sourceStart-lo)<.2&&Math.abs(cue.sourceEnd-hi)<.2,JSON.stringify(cue))
 }
 assert.equal(result.groups.length,expected.length)
})
