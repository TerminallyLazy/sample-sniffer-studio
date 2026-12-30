// node tools/acoustic-index/benchmark-landmarks.mjs [--seed 729] [--native] [--scale] [--layers] [--baseline|--combined]
// No recording files. In scale mode the only playlist data used to generate
// the controls is the duration of each distinct entry.
// Default runs peaks alone. --native starts at 44.1 kHz, --baseline checks
// only Chromaprint, --combined uses Studio's conflict and cue merging rules.
// --layers superimposes two cuts from different references at the same time.
// Each breakdown reports [correct, planted]. These are noise controls only.
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
import {parseArgs} from 'node:util'
import assert from 'node:assert/strict'

const {values:{seed:input,scale,native,layers,baseline,combined}}=parseArgs({options:{
 seed:{type:'string',default:'729'},scale:{type:'boolean'},native:{type:'boolean'},layers:{type:'boolean'},
 baseline:{type:'boolean'},combined:{type:'boolean'}
}})
assert.ok(!baseline||!combined,'Select a single detector mode.')
const seed=Number(input)
assert.ok(Number.isSafeInteger(seed)&&seed>0&&seed<=0xffffffff,'Use a positive 32-bit seed.')
const read=name=>readFileSync(new URL('../../src/'+name,import.meta.url),'utf8')
const hz=11025,sr=44100,sourceHz=native?sr:hz,ratio=sourceHz/hz
function detector(){
 const peaks=!baseline&&Function(read('landmarks.js')+'\nreturn {makeLandmarks,searchLandmarks}')()
 if(!baseline&&!combined)return {
  encode:pcm=>({landmarks:peaks.makeLandmarks(pcm,hz)}),search:pcm=>peaks.searchLandmarks(pcm,sr,records)
 }
 // Exercise the existing production matcher on the very same fixtures.
 const api=Function([...['dsp.js','forensics.js','recordingCodec.js','recordingScan.js'].map(read),
  stripTypeScriptTypes(read('transferPack.ts')),stripTypeScriptTypes(read('landmarkPass.ts')),
  'return {encodeTransferWords,scanRecordingIndex,mergeLandmarkPass}'].join('\n'))()
 const wasm=new WebAssembly.Module(readFileSync(new URL('../../src/assets/signatures.wasm',import.meta.url)))
 const engine=()=>new WebAssembly.Instance(wasm).exports
 const w=engine()
 return {
  encode(pcm){
   const ptr=w.audio_buffer(pcm.length)
   new Int16Array(w.memory.buffer,ptr,pcm.length).set(pcm)
   const frames=w.measure(hz)
   return {frames,signature:api.encodeTransferWords(new Uint32Array(w.memory.buffer,w.measured_words(),frames)),
    ...(combined?{landmarks:peaks.makeLandmarks(pcm,hz)}:{})}
  },
  search(pcm){
   const primary=api.scanRecordingIndex(engine(),records,pcm,[],()=>{})
   if(!combined)return primary
   const secondary=peaks.searchLandmarks(pcm,sr,records)
   return api.mergeLandmarkPass(primary,{...secondary,ids:records.map((_,i)=>i)},records,pcm.length/sr)
  }
 }
}
const {encode,search}=detector()
function checkAll(pcm){
 const result=search(pcm)
 assert.equal(result.searched,records.length,'Incomplete catalog search.')
 if(combined)assert.equal(result.landmarkSearched,records.length,'Incomplete peak search.')
 for(const {id,cues} of result.groups)for(const c of cues){
  assert.ok(c.start>=0&&c.end>c.start&&c.end<=pcm.length/sr+.001,'Out-of-range query cue.')
  assert.ok(c.sourceStart>=0&&c.sourceEnd>c.sourceStart&&c.sourceEnd<=records[id].seconds+.001,'Out-of-range reference cue.')
 }
 return result
}
function random(seed){
 return ()=>{
  seed=seed+0x6d2b79f5|0
  let x=Math.imul(seed^seed>>>15,1|seed)
  x=x+Math.imul(x^x>>>7,61|x)^x
  return ((x^x>>>14)>>>0)/4294967296
 }
}
// The large run can exceed 2^32 samples across tracks. Keep a separate
// four-word state per carrier so tracks cannot share a substring by
// starting at nearby positions of one short stream.
function longNoise(key){
 const init=random(key),word=()=>init()*4294967296|0
 let a=word(),b=word(),c=word(),d=word()
 return ()=>{
  const t=(a+b+d)|0
  d=d+1|0
  a=b^(b>>>9)
  b=c+(c<<3)|0
  c=((c<<21)|(c>>>11))+t|0
  return (t>>>0)/4294967296
 }
}
const draw=random(seed)
function shuffle(list){
 for(let i=list.length-1;i>0;i--){
  const j=Math.floor(draw()*(i+1)),v=list[i]
  list[i]=list[j];list[j]=v
 }
 return list
}
function durations(){
 const entries=new Map()
 for(const group of JSON.parse(read('assets/collections.json')))for(const list of group.lists)
  for(const row of list.rows)if(!entries.has(row.id))entries.set(row.id,row.seconds)
 return [...entries.values()]
}

// Colour independent noise with moving resonances and random transients.
// Changing the carrier seed alone creates a difficult negative control.
function texture(seconds,key,other=false){
 const shape=random(key),noise=(scale?longNoise:random)(key^(other?0x678f213b:0x98c5d701))
 const pcm=new Int16Array(Math.ceil(seconds*sourceHz))
 const r=.97**(1/ratio),s=.955**(1/ratio)
 for(let i=0;i<pcm.length;){
  const end=Math.min(pcm.length,i+ratio*(260+Math.floor(shape()*2340)))
  const a=2*r*Math.cos((.15+1.15*shape())/ratio),b=2*s*Math.cos((.93+1.48*shape())/ratio)
  const gain=(520+shape()*1120)/ratio**1.5,decay=(.996+.004*shape())**(1/ratio)
  let x=0,y=0,u=0,v=0,impulse=1
  for(;i<end;i++){
   const excitation=noise()-.5
   const first=a*x-r*r*y+excitation,second=b*u-s*s*v+excitation
   y=x;x=first;v=u;u=second
   pcm[i]=Math.max(-32767,Math.min(32767,(x+1.25*u)*gain*(.46+impulse)+(native?540*excitation:0)))
   impulse*=decay
  }
 }
 return pcm
}
// Native mode leaves the 44.1 kHz mixture intact and filters the references
// before decimation, with a symmetric 161-tap Blackman-windowed sinc.
function reference(pcm){
 if(!native)return pcm
 const half=80,fc=4750/sr
 const kernel=Float64Array.from({length:half+1},(_,i)=>{
  const x=Math.PI*i
  return i?Math.sin(2*fc*x)/x*(.42+.5*Math.cos(x/half)+.08*Math.cos(2*x/half)):2*fc
 })
 const out=new Int16Array(pcm.length/4)
 for(let i=0;i<out.length;i++){
  const j=i*4,limit=Math.min(j,pcm.length-1-j,half)
  let value=pcm[j]*kernel[0]
  for(let k=1;k<=limit;k++)value+=kernel[k]*(pcm[j-k]+pcm[j+k])
  for(let k=limit+1;k<=half;k++)value+=kernel[k]*((pcm[j-k]||0)+(pcm[j+k]||0))
  out[i]=Math.max(-32767,Math.min(32767,Math.round(value)))
 }
 return out
}
const sample=(a,t)=>{
 const j=Math.floor(t),f=t-j
 return ((1-f)*a[j]+f*a[j+1])/32768
}
function bed(seconds,key){
 const pcm=texture(seconds+.1,key)
 const values=new Float32Array(sr*seconds)
 for(let i=0;i<values.length;i++)values[i]=sample(pcm,i*sourceHz/sr)
 return values
}
function overlay(mix,pcm,{at,from,rate,duration,mask}){
 const n=Math.round(duration*sr),offset=Math.round(at*sr)
 const cut=new Float32Array(n)
 let noise=0,signal=0
 for(let i=0;i<n;i++){
  cut[i]=sample(pcm,from*sourceHz+(rate<0?i-n:i)*rate*sourceHz/sr)
  noise+=mix[offset+i]**2
  signal+=cut[i]**2
 }
 const level=mask==='clean'?0:Math.sqrt(signal/noise)*10**(-mask/20)
 const volume=.9/(1+level)
 for(let i=0;i<n;i++)mix[i+offset]=volume*(cut[i]+level*mix[i+offset])
}

// The cuts differ in source, absolute position, direction and sampling grid.
// Place them in random order with independent sound on both sides.
const lengths=scale?durations():[163,...Array(39).fill(30)]
const longest=lengths.indexOf(Math.max(...lengths))
const ids=shuffle(lengths.map((_,i)=>i).filter(i=>i!==longest))
ids.unshift(longest)
const keys=lengths.map((_,i)=>Math.imul(seed+i+1,0x9e3779b9))
const cuts=[]
for(let rep=0;rep<(scale?1:4);rep++)for(const duration of [.75,1,1.5,2])
 for(const rate of [1,-1,2**(1/12),.933,-1.173])for(const mask of ['clean',6,0,-6])
  cuts.push({duration,rate,mask})
shuffle(cuts)
const deep=cuts.find(c=>c.rate===1&&c.mask==='clean'&&c.duration===2)
const assignment=shuffle(cuts.filter(c=>c!==deep))
assignment.unshift(deep)
const byId=lengths.map(()=>[])
for(const [n,c] of assignment.entries()){
 const id=ids[n%ids.length]
 const from=lengths[id]-3.5*(1+byId[id].length)+draw()*.5
 assert.ok(from>0&&from+Math.abs(c.rate)*c.duration<lengths[id])
 Object.assign(c,{id,from})
 byId[id].push(c)
}
let total=1
for(const c of cuts){
 c.at=Math.round((total+.35+draw()*.5)*sr)/sr
 total=c.at+c.duration
}
const pairs=[]
if(layers)for(const length of [.75,1,1.5,2]){
 const subset=cuts.filter(c=>c.duration===length).sort((a,b)=>a.id-b.id)
 const half=subset.length/2
 for(let i=0;i<half;i++){
  const a=subset[i],b=subset[i+half]
  assert.ok(a.id<b.id)
  b.at=a.at
  // Encode in reference order so the second layer sees only the first.
  a.mask='clean'
  b.mask=i%2?6:0
  pairs.push([a,b])
 }
}
const mix=bed(Math.ceil(total+1),seed^0x74fed13a)
const start=performance.now()
const records=lengths.map((seconds,id)=>{
 const pcm=texture(seconds,keys[id])
 for(const cut of byId[id])overlay(mix,pcm,cut)
 return {seconds,...encode(reference(pcm))}
})
for(const [a,b] of pairs)a.mask=-b.mask
const prepared=performance.now()
const result=checkAll(mix)
const measured=performance.now()

// A correct hit needs the right recording and direction, rate within 3%,
// source timing within 120 ms at the shared midpoint, and at least 35% of
// the planted span. At least half the cue must lie inside that span.
const placed=new Map()
function score(id,cue){
 for(const cut of byId[id]){
  const {at,duration,rate,from}=cut
  const lo=Math.max(at,cue.start),hi=Math.min(at+duration,cue.end)
  if(hi-lo<.12)continue
  const t=(hi+lo)/2
  const found=cue.reverse?cue.sourceEnd-cue.rate*(t-cue.start):cue.sourceStart+cue.rate*(t-cue.start)
  const expected=from+rate*(t-at-(rate<0?duration:0))
  const error=Math.abs(found-expected)
  if(!!cue.reverse!==(rate<0)||!(Math.abs(cue.rate/Math.abs(rate)-1)<.03&&error<=.12))return 'misaligned'
  if(hi-lo<.5*(cue.end-cue.start))return 'overextended'
  if(hi-lo<.35*duration)return 'partial'
  if(cut.error!==undefined){
   const prior=placed.get(cut)
   return Math.min(cue.end,prior.end)>Math.max(cue.start,prior.start)?'duplicate':'additionalSpan'
  }
  placed.set(cut,cue)
  cut.error=error
  cut.overhang=Math.round(1000*Math.max(0,at-cue.start,cue.end-at-duration))
  return 'correct'
 }
 return 'unrelated'
}
const counts={correct:0,partial:0,overextended:0,unrelated:0,misaligned:0,duplicate:0,additionalSpan:0}
const unexpected=[]
for(const {id,cues} of result.groups)for(const cue of cues){
 const outcome=score(id,cue)
 counts[outcome]++
 if(!['correct','partial'].includes(outcome)&&unexpected.length<6){
  const truth=byId[id].find(c=>Math.min(c.at+c.duration,cue.end)-Math.max(c.at,cue.start)>=.12)
  unexpected.push({id,cue,outcome,truth,prior:placed.get(truth)})
 }
}
function negatives(query){
 const hits=checkAll(query).groups
 return {seconds:query.length/sr,groups:hits.length,cues:hits.reduce((n,h)=>n+h.cues.length,0),
  ...(hits.length?{examples:hits.slice(0,3).map(h=>({id:h.id,cue:h.cues[0]}))}:{})}
}
const independent=negatives(bed(60,seed^0x12a6c5ef))
const near=new Float32Array(60*sr)
for(let i=0;i<20;i++){
 const control=texture(3.1,keys[i],true)
 for(let n=0;n<3*sr;n++)near[i*3*sr+n]=sample(control,n*sourceHz/sr)
}
const sameColour=negatives(near)
const breakdown=(field,items=cuts)=>Object.fromEntries([...new Set(items.map(c=>c[field]))].sort().map(key=>{
 const subset=items.filter(c=>c[field]===key)
 return [key,[subset.filter(c=>c.error!==undefined).length,subset.length]]
}))
const errors=cuts.filter(c=>c.error!==undefined).map(c=>Math.round(c.error*1000)).sort((a,b)=>a-b)
const overhang=cuts.filter(c=>c.error!==undefined).map(c=>c.overhang).sort((a,b)=>a-b)
const stats=n=>n.length?{median:n[Math.floor(n.length/2)],p95:n[Math.ceil(.95*n.length)-1],max:n.at(-1)}:null
const simultaneous=layers?[0,6].map(differenceDb=>{
 const rows=pairs.filter(([,b])=>b.mask===differenceDb)
 const found=cut=>cut.error!==undefined
 return {differenceDb,pairs:rows.length,both:rows.filter(p=>p.every(found)).length,any:rows.filter(p=>p.some(found)).length}
}):undefined
console.log(JSON.stringify({input:'Generated nonmusical noise',seed,sourceHz,queryHz:sr,
 detector:baseline?'chromaprint':combined?'combined':'landmarks',records:records.length,
 passes:result.passes,comparisons:result.comparisons,searched:result.searched,landmarkSearched:result.landmarkSearched,
 seconds:lengths.reduce((a,b)=>a+b,0),descriptorBytes:records.reduce((n,r)=>n+(r.landmarks?.length||0)+(r.signature?.length||0),0),
 buildMs:Math.round(prepared-start),searchMs:Math.round(measured-prepared),querySeconds:mix.length/sr,
 trials:cuts.length,counts,clockErrorMs:stats(errors),edgeOverhangMs:stats(overhang),
 duration:breakdown('duration'),rate:breakdown('rate'),signalToNoiseDb:breakdown('mask'),
 cleanRate:breakdown('rate',cuts.filter(c=>c.mask==='clean')),
 simultaneous,independent,sameColour,deepControl:deep,unexpected},null,2))
