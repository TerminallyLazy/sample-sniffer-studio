import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
import {transferStudioPage} from '../tools/transfer-studio/build.mjs'

const source=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8')
const page=transferStudioPage()
const script=page.match(/<script>([\s\S]*?)<\/script>/)[1]
const css=page.match(/<style>([\s\S]*?)<\/style>/)[1]
const policy=page.match(/Content-Security-Policy" content="([^"]+)"/)[1]
const moduleBytes=Buffer.from(script.match(/const fingerprintEngine="([^"]+)"/)[1],'base64')
const {measureRecording:measure,measureWave,landmarkResampler,makeLandmarks}=new Function('self',[
 source('src/landmarks.js'),source('tools/transfer-studio/resample.js'),source('tools/transfer-studio/measure.js'),
 'return {measureRecording,measureWave,landmarkResampler,makeLandmarks}'
].join('\n'))({})
const {readRecordingRequest,fileMatches,checkDuration,catalogText,makeTransferRecord,expandSignature,fitsCatalog,fileIssue,waveInfo}=new Function([
 source('src/recordingCodec.js'),source('src/landmarks.js'),stripTypeScriptTypes(source('src/transferPack.ts')),
 source('tools/transfer-studio/request.js'),source('tools/transfer-studio/wave.js'),
 'return {readRecordingRequest,fileMatches,checkDuration,catalogText,makeTransferRecord,expandSignature,fitsCatalog,fileIssue,waveInfo}'
].join('\n'))()
const entry={video:'Noise_01-Xa',title:'Filtered noise',artist:'Signal lab',seconds:137}
const request=entries=>({format:'studio-request-1',name:'Archive',date:'2026-12-30',entries})

test('The archive tool pins all executable code and styles, with no network dependencies',()=>{
 for(const content of [script,css]){
  const hash=createHash('sha256').update(content).digest('base64')
  assert.ok(policy.includes("'sha256-"+hash+"'"))
 }
 assert.match(policy,/default-src 'none'/)
 assert.match(policy,/connect-src 'none'/)
 assert.match(policy,/worker-src blob:/)
 assert.match(policy,/media-src blob:/)
 assert.doesNotMatch(policy,/unsafe-inline|https?:/)
 assert.doesNotMatch(script,/\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon|localStorage|\.innerHTML\b/)
 assert.doesNotMatch(css,/url\((?!data:)/)
 assert.ok(WebAssembly.validate(moduleBytes))
 assert.ok(page.includes('rusty-chromaprint')&&page.includes('SIL OPEN FONT LICENSE'))
})

test('A request cannot silently select a local file, recording version or fingerprint',()=>{
 const data=readRecordingRequest(request([{...entry,version:'upload',file:'private.wav',record:{},signature:'untrusted'}]))
 assert.deepEqual(data.entries,[{...entry,channel:''}])
 assert.throws(()=>readRecordingRequest(request([entry,entry])),/more than once/)
 assert.throws(()=>readRecordingRequest(request([{...entry,video:'broken'}])),/video ID/)
 assert.throws(()=>readRecordingRequest(request([{...entry,title:'https://example.test/audio'}])),/plain text/)
 assert.throws(()=>readRecordingRequest(request(Array(6001).fill(entry))),/6,000/)
})

test('Folder matching uses an unambiguous, case-sensitive ID and preserves explicit choices',()=>{
 const entries=Array.from({length:1464},(_,i)=>({...entry,video:'noise_'+String(i).padStart(5,'0')}))
 const files=entries.map(row=>({name:row.video+'.flac'}))
 files[0].name='Title [noise_00000].WAV'
 files[1].name='NOISE_00001.wav'
 files[2].name='noise_00002.txt'
 entries[3].file={name:'custom.wav'}
 files.push({name:'noise_00004.m4a'})
 const {pairs,ignored}=fileMatches(entries,files)
 assert.equal(ignored,5)
 assert.equal(pairs.length,1460)
 assert.deepEqual(pairs[0],[entries[0],files[0]])
 assert.deepEqual(pairs[1],[entries[5],files[5]])
 assert.equal(entries[3].file.name,'custom.wav')
})

test('Incomplete transfers, unknown runtimes and oversized recordings cannot be cataloged',()=>{
 const same={...entry,version:'upload'}
 checkDuration(same,135)
 assert.throws(()=>checkDuration(same,134.99),/expected/)
 checkDuration({...entry,version:'recording'},130)
 assert.throws(()=>checkDuration({...entry,version:'recording'},120),/expected/)
 assert.throws(()=>checkDuration({...entry,seconds:0},137),/video duration/)
 assert.throws(()=>checkDuration(entry,7201),/2 hours/)
 checkDuration({...same,seconds:3725},3725)
 assert.match(fileIssue({name:'archive.mp3',size:130*1024*1024}),/WAV/)
 assert.equal(fileIssue({name:'archive.wav',size:130*1024*1024}),undefined)
 assert.throws(()=>checkDuration(entry,4),/at least/)
 assert.equal(fitsCatalog([{record:{frames:6000000},bytes:10}],{frames:1}),false)
 assert.equal(fitsCatalog([{record:{frames:1},bytes:28*1024*1024}],{frames:1}),false)
})

// Deterministically vary a noise filter. No music, user files or network.
function noise(length){
 const pcm=new Float32Array(length)
 let seed=22,smooth=0,volume=0
 function random(){
  seed^=seed<<13
  seed^=seed>>>17
  seed^=seed<<5
  return seed/2147483648
 }
 for(let i=1;i<length;i++){
  if(i%2785===0){smooth=.99*Math.abs(random());volume=Math.abs(random())}
  pcm[i]=smooth*pcm[i-1]+(1-smooth)*random()*volume
 }
 return pcm
}

test('The shipped worker measures past two minutes and returns only successful recording descriptors',()=>{
 const engine=new WebAssembly.Instance(new WebAssembly.Module(moduleBytes)).exports
 const rate=11025,pcm=noise(rate*entry.seconds)
 const {words,landmarks}=measure(engine,[pcm,pcm],rate)
 assert.ok(words.length>1075)
 assert.ok(landmarks.length>9000)
 const record=makeTransferRecord({...entry,version:'recording',words,landmarks})
 assert.deepEqual(expandSignature(record.signature,record.frames),words)
 const output=catalogText(request([{...entry,record,file:{name:'private.wav'}},{error:'skip'}]),'2026-12-30')
 assert.deepEqual(JSON.parse(output),{format:'studio-transfers-1',name:'Archive · Noise_01-Xa',date:'2026-12-30',records:[record]})
 assert.throws(()=>catalogText(request([{error:'skip'}]),'2026-12-30'),/Measure at least one/)
 assert.throws(()=>measure(engine,[new Float32Array(rate*10)],rate),/No distinct/)
})

function wav(rate,channels,seconds){
 const samples=Math.floor(rate*seconds),block=channels*2
 const input=noise(samples)
 const header=Buffer.alloc(44)
 header.write('RIFF')
 header.writeUInt32LE(samples*block+36,4)
 header.write('WAVEfmt ',8)
 header.writeUInt32LE(16,16)
 header.writeUInt16LE(1,20)
 header.writeUInt16LE(channels,22)
 header.writeUInt32LE(rate,24)
 header.writeUInt32LE(rate*block,28)
 header.writeUInt16LE(block,32)
 header.writeUInt16LE(16,34)
 header.write('data',36)
 header.writeUInt32LE(samples*block,40)
 const data=Buffer.alloc(samples*block),mono=new Int16Array(samples)
 for(let i=0;i<samples;i++){
  const value=Math.round(input[i]*31000)
  data.writeInt16LE(value,block*i)
  if(channels===2)data.writeInt16LE(0,block*i+2)
  mono[i]=value/channels
 }
 return {file:new File([header,data],'noise.wav'),mono}
}

test('Aligned PCM16 windows preserve every frame, including seams and the end of the file',async()=>{
 const engine=new WebAssembly.Instance(new WebAssembly.Module(moduleBytes)).exports
 const signal=new AbortController().signal
 for(const [rate,channels] of [[11025,1],[44100,2],[48000,2]]){
  const {file,mono}=wav(rate,channels,56.25)
  const info=await waveInfo(file,signal)
  const steps=[]
  const result=await measureWave(engine,file,info,through=>steps.push(through))
  assert.equal(steps.length,3)
  assert.equal(steps.at(-1),1)
  const ptr=engine.audio_buffer(mono.length)
  new Int16Array(engine.memory.buffer,ptr,mono.length).set(mono)
  const frames=engine.measure(rate)
  assert.deepEqual(result.words,new Uint32Array(engine.memory.buffer,engine.measured_words(),frames))
  const resampled=landmarkResampler(rate)(mono,0,Math.round(mono.length*11025/rate))
  assert.ok(result.landmarks===makeLandmarks(resampled,11025))
  await assert.rejects(waveInfo(file.slice(0,-1),signal),/invalid WAV/)
 }
})
