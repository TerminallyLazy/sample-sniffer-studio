import {readFileSync} from 'node:fs'
import {test} from 'node:test'
import assert from 'node:assert/strict'

const source=readFileSync(new URL('../src/landmarks.js',import.meta.url),'utf8')
const {createLandmarks,makeLandmarks,validateLandmarks,searchLandmarks}=
 Function(source+'\nreturn {createLandmarks,makeLandmarks,validateLandmarks,searchLandmarks}')()

const hz=11025
// Noise through two slowly changing resonators, independent of any title or music.
function noise(seconds,seed){
 const pcm=new Int16Array(Math.round(hz*seconds))
 const draw=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
 let a,b,x=0,y=0,s=0,t=0
 for(let i=0;i<pcm.length;i++){
  if(!(i%1200)){a=1.91*Math.cos(.24+draw());b=1.94*Math.cos(.89+draw()*1.5)}
  const input=draw()-.5,u=a*x-.912025*y+input,v=b*s-.9409*t+input
  y=x;x=u;t=s;s=v
  pcm[i]=Math.max(-32767,Math.min(32767,1400*x+2100*s))
 }
 return pcm
}
const record=pcm=>({seconds:pcm.length/hz,landmarks:makeLandmarks(pcm,hz)})
function add(target,source,at,from,length,ratio,gain=1){
 const sr=target instanceof Int16Array?hz:4*hz
 for(let j=0;j<Math.round(length*sr);j++){
  const p=hz*(from+(j/sr-(ratio<0?length:0))*ratio)
  const i=Math.floor(p),f=p-i
  target[Math.round(at*sr)+j]+=gain*((1-f)*source[i]+f*source[i+1])/(sr===hz?1:32768)
 }
}

test('The same compact measurement survives arbitrary streaming boundaries and includes the tail',()=>{
 const pcm=noise(131.137,9717)
 const {landmarks,seconds}=record(pcm)
 assert.match(landmarks,/^[a-zA-Z0-9_-]+$/)
 assert(landmarks.length<74*seconds+32)
 assert.equal(validateLandmarks(landmarks,Math.round(seconds*1000)/1000),true)
 const stream=createLandmarks(hz)
 for(let i=0;i<pcm.length;i+=379)stream.push(pcm.subarray(i,i+379))
 assert.equal(stream.finish(),landmarks)
 assert.throws(()=>stream.push(pcm))
 assert.throws(()=>stream.finish())
 pcm.fill(0,130*hz)
 assert.notEqual(makeLandmarks(pcm,hz),landmarks)
})

test('Reject damaged, noncanonical or incomplete prints without guessing the source duration',()=>{
 const {landmarks,seconds}=record(noise(10,6263))
 const raw=Buffer.from(landmarks,'base64url')
 const bad=mutate=>{
  const data=Buffer.from(raw)
  mutate(data)
  return data.toString('base64url')
 }
 const repeat=bad(data=>data[7]=data[8]=5)
 const wrongHeader=bad(data=>data[0]++)
 const badOrder=bad(data=>{data[5]=1;data[6]=0})
 const shortened=raw.subarray(0,-4).toString('base64url')
 for(const text of [null,'',landmarks+'=',landmarks+'!',landmarks+'AAAA',wrongHeader,repeat,badOrder,shortened]){
  assert.throws(()=>validateLandmarks(text,seconds))
 }
 const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
 assert.notEqual(landmarks.length%4,0)
 const alias=landmarks.slice(0,-1)+alphabet[alphabet.indexOf(landmarks.at(-1))+1]
 assert.deepEqual(Buffer.from(alias,'base64url'),raw)
 assert.throws(()=>validateLandmarks(alias,seconds))
 for(const n of [NaN,Infinity,0,-1,seconds+.01,7201])assert.throws(()=>validateLandmarks(landmarks,n))
 assert.throws(()=>createLandmarks(44100))
 assert.throws(()=>createLandmarks(hz).finish())
 assert.throws(()=>makeLandmarks(new Float32Array(hz),hz))
 assert.throws(()=>searchLandmarks(new Float32Array(hz),hz,[{landmarks:repeat,seconds}]))
})

test('Short cuts jump past two minutes, reverse and change speed under unrelated noise',()=>{
 const sources=[noise(8,56),noise(145,7701),noise(8,995),noise(12,7700)]
 const target=new Float32Array(44100*10)
 add(target,noise(11,2391),0,0,10,1,.18)
 const cuts=[[1,.3875,134.187,.75,1],[2,2.128,3.176,1.5,-1],[3,4.378,4.1,1.9,2**(1/12)],[1,7.921,8.3,1.25,-.933]]
 for(const [id,...cut] of cuts)add(target,sources[id],...cut)
 const before=target.slice(),progress=[]
 const result=searchLandmarks(target,44100,sources.map(record),fraction=>progress.push(fraction))
 assert.deepEqual(target,before)
 assert.equal(progress.at(-1),1)
 assert(progress.every((v,i)=>v>0&&v<=1&&(!i||v>progress[i-1])))
 assert.equal(result.searched,sources.length)
 assert(result.passes>0&&result.comparisons>0)
 assert.deepEqual(result.groups.map(g=>g.id),[1,2,3])
 assert.equal(result.groups.flatMap(g=>g.cues).length,cuts.length)
 for(const [id,at,from,length,rate] of cuts){
  const group=result.groups.find(g=>g.id===id)
  assert.equal(group.possibleSameRecording,false)
  const c=group.cues.find(c=>Math.abs(c.start-at)<.06)
  assert(c?.landmark&&c.layer==='mix')
  assert.equal(c.reverse,rate<0)
  assert(Math.abs(c.rate-Math.abs(rate))<.01)
  assert(Math.abs(c.pitch-12*Math.log2(Math.abs(rate)))<.12)
  assert(Math.abs(c.end-at-length)<.06)
  assert(Math.abs(c.sourceStart-from)<.06&&Math.abs(c.sourceEnd-from-length*Math.abs(rate))<.06)
  assert(c.frames>5&&c.frames*2<=c.peaks&&c.peaks<=c.frames*4)
 }
})

test('Different source clocks can explain a repeat without replacing the direct hit',()=>{
 const other=noise(24,8814)
 other.fill(0,2*hz,5*hz)
 add(other,other,2,17,1.6,-1.1)
 const clip=new Float32Array(44100*1.6)
 add(clip,other,0,17.06,1.6,1)
 const records=[record(other)]
 const [group]=searchLandmarks(clip,44100,records).groups
 assert.equal(group.possibleSameRecording,false)
 const [direct,repeat]=group.cues
 assert(!direct.reverse&&Math.abs(direct.sourceStart-direct.start-17.06)<.02)
 assert(repeat.reverse&&Math.abs(repeat.rate-1/1.1)<.01&&repeat.sourceStart>2&&repeat.sourceEnd<3.6)
 const full=Float32Array.from(other,x=>x/32768)
 assert.equal(searchLandmarks(full,hz,records).groups[0].possibleSameRecording,true)
})

test('Silence, a fixed harmonic spectrum and unrelated sound never become sample evidence',()=>{
 const silence=new Int16Array(6*hz)
 const stationary=Int16Array.from(silence,(_,i)=>Math.round(2000*(
  Math.sin(i*.16)+Math.sin(i*.32)+Math.sin(i*.48)+Math.sin(i*.64)+Math.sin(i*.8))))
 const records=[silence,stationary,noise(26,79)].map(record)
 for(const input of [silence,stationary,noise(8,909)]){
  const result=searchLandmarks(Float32Array.from(input,x=>x/32768),hz,records)
  assert.deepEqual(result.groups,[])
 }
})

test('Ignoring the first cut’s peaks can locate an independent overlapping layer by sound',()=>{
 const front=noise(12,3027),back=noise(12,2882)
 const target=new Float32Array(44100*5)
 add(target,front,.43,4.6,3.6,1,.8)
 add(target,back,.75,2.3,2.75,-1.12,.45)
 const result=searchLandmarks(target,44100,[front,back,noise(8,191)].map(record))
 assert.equal(result.passes,4)
 assert.deepEqual(result.groups.map(g=>g.id),[0,1])
 const [first,second]=result.groups.map(g=>g.cues[0])
 assert(first.start<.5&&first.end>3.9&&!first.maskedPeaks)
 assert(second.maskedPeaks&&second.landmark&&second.layer==='mix')
 assert(second.reverse&&Math.abs(second.rate-1.12)<.015)
 assert(second.start>.65&&second.end<3.6&&second.end-second.start>2)
 assert(Math.abs(second.sourceEnd-(2.3+1.12*(3.5-second.start)))<.04)
 assert(Math.abs(second.sourceStart-(2.3+1.12*(3.5-second.end)))<.04)
})

test('A brief shared passage does not imply that another recording was layered into a continuous cut',()=>{
 const front=noise(16,1072),echo=noise(10,862)
 echo.fill(0,2*hz,3*hz)
 add(echo,front,2.05,5.6,.83,1)
 const target=new Float32Array(44100*5)
 add(target,front,.18,4.15,4.5,1)
 const [continuous,shared]=[front,echo].map(record)
 const short=searchLandmarks(target,44100,[shared]).groups[0].cues[0]
 assert(short.start>1.5&&short.end<2.55&&short.peaks>=26)
 for(const records of [[continuous,shared],[shared,continuous]]){
  const result=searchLandmarks(target,44100,records)
  assert.equal(result.passes,4)
  assert.deepEqual(result.groups.map(g=>g.id),[records.indexOf(continuous)])
  assert(result.groups[0].cues[0].end-result.groups[0].cues[0].start>4)
 }
})
