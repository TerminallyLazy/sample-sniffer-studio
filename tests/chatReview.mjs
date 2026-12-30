// SPDX-License-Identifier: MIT
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes as strip} from 'node:module'
import {calibrationProject} from '../scripts/plugin-fixture.mjs'

const read=path=>readFileSync(new URL('../src/'+path,import.meta.url),'utf8')
const code=[read('dsp.js'),...['sourceLinks','traceData','browserReview'].map(f=>strip(read(f+'.ts')))]
const frame=seconds=>Math.round(seconds*44100)
const setup=Function('p','frame','onReviewHost',code.join('\n')+`
 const secs=a=>a.pcm.length/44100,trackClues=new WeakMap(),stemEstimates=new WeakMap()
 const writes=[],notices=[],files=[],buttons={copyReview:{},copyAnalysis:{},saveReviewWav:{}}
 const $=id=>buttons[id],svg=()=>'',notify=text=>notices.push(text)
 const navigator={clipboard:{writeText:text=>writes.push(text)}}
 const download=(blob,name)=>files.push({blob,name}),getInvestigationFindings=()=>[]
 let reviewSession
 linkIndex=newLinkIndex(p)
 linkIndex.refs=p.refs.slice()
 linkIndex.buffers=p.refs.map(a=>a.pcm)
 return {p,index:linkIndex,buttons,writes,files,notices,matchedReviewRows,reviewReel,reviewSoundEvidence,
  chatReviewOptions,bindChatReview,live(session){reviewSession=session;bindLiveReview(session)}}
`)
function setupReview(host=true){
 const env=setup(calibrationProject(),frame,host)
 // Known boundaries in the calibration session. Its second group of cuts
 // must appear in the timing data but never duplicate an audio pair.
 const cuts=[['surf',.5,.5],['shingle',3,.5,true],['undertow',5.5,.5],
  ['surf',8,0,true],['shingle',9,.8],['undertow',11.5,1,true]]
 env.index.matches=cuts.map(([asset,at,from,reverse=false])=>({
  asset,at,sourceStart:from,sourceEnd:from+2,duration:2,reverse,rate:1,score:at<8?1:.8
 }))
 return env
}

test('Manual review keeps both clocks and exports exactly one PCM16 A/B pair per source',async()=>{
 const a=setupReview(false)
 const rows=a.matchedReviewRows(),evidence=a.reviewSoundEvidence()
 assert.equal(rows.length,3)
 assert.equal(evidence.totalPassages,6)
 assert.equal(evidence.passages[1][5],-1)
 const guide=a.reviewReel(rows)
 assert.equal(guide.wav,undefined)
 const lines=guide.index.split('\n').filter(s=>s.startsWith('Row '))
 assert.equal(lines.length,3)
 assert.match(lines[1],/Shingle · A at 3\.950s \(mix 3\.200s\), B at 5\.800s \(source 0\.700s\) · reversed in mix/)
 const question='Private request for my comparison.'
 a.bindChatReview(question)
 assert.equal(a.files.length+a.writes.length,0)
 await a.buttons.copyAnalysis.onclick()
 assert.equal(a.writes[0],question+'\n\n'+guide.index)
 a.buttons.saveReviewWav.onclick()
 const [{blob,name}]=a.files,bytes=Buffer.from(await blob.arrayBuffer())
 assert.equal(name,'Sample-Sniffer-AB.wav')
 assert.equal(blob.type,'audio/wav')
 assert.equal(bytes.toString('ascii',0,4),'RIFF')
 assert.equal(bytes.readUInt32LE(4),bytes.length-8)
 assert.equal(bytes.toString('ascii',8,16),'WAVEfmt ')
 assert.equal(bytes.readUInt32LE(16),16)
 assert.equal(bytes.readUInt16LE(20),1)
 assert.equal(bytes.readUInt16LE(22),1)
 assert.equal(bytes.readUInt32LE(24),44100)
 assert.equal(bytes.readUInt32LE(28),88200)
 assert.equal(bytes.readUInt16LE(32),2)
 assert.equal(bytes.readUInt16LE(34),16)
 assert.equal(bytes.toString('ascii',36,40),'data')
 assert.equal(bytes.readUInt32LE(40),bytes.length-44)
 assert.equal(bytes.length,44+2*frame(11.35))
 assert.equal(bytes.includes(Buffer.from(question)),false)
 // Check the actual A/B samples, including the original forward source
 // behind a reversed cut, and silence between clips and between rows.
 const at=i=>bytes.readInt16LE(44+2*i)
 const [surf,shingle,undertow]=a.p.refs
 for(const [offset,asset,from] of [[0,a.p.target,.7],[1.85,surf,.7],[3.95,a.p.target,3.2],
  [5.8,shingle,.7],[7.9,a.p.target,5.7],[9.75,undertow,.7]]){
  for(const i of [0,100,30700,frame(1.6)-1]){
   const sample=asset.pcm[frame(from)+i]
   assert.equal(at(frame(offset)+i),Math.round(sample*(sample<0?32768:32767)))
  }
 }
 for(const [start,end] of [[1.6,1.85],[3.45,3.95],[5.55,5.8],[7.4,7.9],[9.5,9.75]])
  assert(bytes.subarray(44+2*frame(start),44+2*frame(end)).every(x=>x===0))
})

test('Pending, incomplete, failed and stale comparisons cannot export an A/B file',()=>{
 const a=setupReview()
 for(const state of [{pending:true},{partial:true},{problem:'Stopped'}]){
  Object.assign(a.index,{pending:false,partial:false,problem:''},state)
  assert.equal(a.reviewSoundEvidence(),undefined)
  assert.deepEqual(a.matchedReviewRows(),[])
  assert.deepEqual(a.reviewReel([],true),{index:''})
  assert.doesNotMatch(a.chatReviewOptions(),/id="saveReviewWav"/)
 }
 a.index.problem=''
 assert.match(a.chatReviewOptions(),/id="saveReviewWav"/)
 a.bindChatReview('Only this take')
 a.p.refs[0].pcm=a.p.refs[0].pcm.slice()
 assert.deepEqual(a.matchedReviewRows(),[])
 a.buttons.copyAnalysis.onclick()
 a.buttons.saveReviewWav.onclick()
 assert.equal(a.files.length+a.writes.length,0)
 assert.equal(a.notices.length,2)
})

test('Live copy keeps the request and public archive choice scoped to an unexpired session',async()=>{
 const a=setupReview()
 const session={code:'test-only',directions:'Check this reversal.',expires:Date.now()+60000,investigation:{onlineAudio:false}}
 a.live(session)
 assert.deepEqual(a.writes,[])
 const first=a.buttons.copyReview.onclick
 await first()
 assert.match(a.writes[0],/Check this reversal\./)
 assert.match(a.writes[0],/Use only the recordings shared/)
 assert.doesNotMatch(a.writes[0],/look for reference audio/)
 const next={...session,directions:'',investigation:{onlineAudio:true}}
 a.live(next)
 await first()
 assert.equal(a.writes.length,1)
 await a.buttons.copyReview.onclick()
 assert.match(a.writes[1],/public archives/)
 assert.doesNotMatch(a.writes[1],/Check this reversal/)
 next.stopping=true
 await a.buttons.copyReview.onclick()
 next.stopping=false
 next.expires=Date.now()-1
 await a.buttons.copyReview.onclick()
 assert.equal(a.writes.length,2)
})
