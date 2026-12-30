import { makeDemo } from './fixture.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = name => readFileSync(new URL('../src/' + name + '.js', import.meta.url), 'utf8')
const { musical, analyze } = Function([
  read('music'), read('analysis'), 'return { musical, analyze }'
].join('\n'))()

// Original test material, including late snares, swung hats, pitch sweeps,
// harmonic overtones, tuning offsets and both authentic cadences and loops.
const sr=44100,tau=Math.PI*2
function beatTrack(bpm,offset=0,style='basic',len=12) {
 const beat=60/bpm
 let seed=1
 const rand=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/2147483648-1)
 const pcm=new Float32Array(Math.ceil(sr*len))
 function event(at,type,amp) {
  for(let i=0,j=Math.round(at*sr);i<sr*.19&&j<pcm.length;i++,j++){
   const t=i/sr
   let x= Math.sin(tau*(49*t+2*(1-Math.exp(-t*48))))*Math.exp(-t*18)
   if(type==='hat')x=rand()*Math.exp(-t*80)
   if(type==='snare')x=(.65*rand()+.3*Math.sin(tau*185*t))*Math.exp(-t*27)
   pcm[j]+=x*amp
  }
 }
 for(let i=0,t=offset;t<len;i++,t+=beat){
  if(style==='basic')event(t,'hat',.5)
  if(style==='dance') {event(t,'kick',.65);event(t+beat*.5,'hat',.14);if(i%2)event(t,'snare',.30)}
  if(style==='hop') {
   if(i%4===0||i%4===2)event(t,'kick',.60)
   if(i%4===1)event(t+beat*.75,'kick',.43)
   if(i%4===2)event(t+beat*.5,'kick',.35)
   if(i%2)event(t+.009,'snare',.39)
   event(t,'hat',.115);event(t+beat*.556,'hat',.083)
  }
  if(style==='click')pcm[Math.round(t*sr)]=.8
  if(style==='kick')event(t,'kick',.42)
 }
 return pcm
}
function chordTrack(tonic,minor,bpm=100,length=12,drums=false,detune=0,kind=0){
 const beat=60/bpm
 const pcm=drums?beatTrack(bpm,.062,'hop',length):new Float32Array(sr*length)
 const chords=minor?[[0,3,7],[5,8,12],[7,11,14],[0,3,7]]:[[0,4,7],[5,9,12],[7,11,14],[0,4,7]]
 const loop=minor?[[0,3,7],[8,12,15],[3,7,10],[10,14,17]]:[[0,4,7],[7,11,14],[9,12,16],[5,9,12]]
 for(let i=0,t=.062;t<length;i++,t+=beat*2){
  const notes=(kind===0?chords:loop)[i%4]
  for(const [voice,m] of [notes[0]-12,...notes].entries()){
   const hz=440*2**((tonic+m-69+detune)/12)
   for(let n=0,j=Math.round(t*sr);n<2*beat*sr&&j<pcm.length;n++,j++){
    const x=tau*hz*n/sr
    pcm[j]+=(voice===0?.175:.10)*Math.min(1,n/220)*Math.exp(-2*n/(sr*beat))*(Math.sin(x)+.25*Math.sin(x*2)+.06*Math.sin(x*3)+.03*Math.sin(x*5))
   }
  }
 }
 return pcm
}

test('Tap tempo rejects bounce, tolerates missed taps, and resets after a pause', () => {
  assert.equal(musical.tap([]), null)
  assert.equal(musical.tap([202]), null)
  assert.equal(musical.tap([0, 625]), 96)
  assert.equal(musical.tap([0, 500, 520, 1005, 1495, 2500, 3000]), 120)
  assert.equal(musical.tap([0, 400, 800, 3100]), null)
  assert.equal(musical.tap([0, 400, 800, 3100, 3850, 4600]), 80)
})

test('Fractional, slow and fast tempi retain their grid phase', () => {
  const phase = .143
  for(const [style, bpm] of [['click', 45], ['click', 80], ['click', 128], ['click', 220], ['basic', 54], ['kick', 190],
    ['dance', 121.6], ['dance', 145], ['hop', 73.25], ['hop', 96], ['hop', 134]]) {
    const m = musical.analyze(beatTrack(bpm, phase, style, 10))
    const message = style+' at '+bpm+' returned '+JSON.stringify(m)
    assert.ok(Math.abs(m.bpm-bpm) < .3, message)
    assert.ok(Math.abs(m.beatOffset-phase) < .015, message)
    assert.ok(m.tempoConfidence > .5 && m.tempoConfidence <= 1, message)
    assert.equal(m.key, null, message)
  }
})

test('Long audio keeps absolute phase through sparse evidence and silence', t => {
  const pcm = new Float32Array(sr*180)
  // Different leading and trailing silence, with a quiet lead-in and a break.
  // Every active block starts on the same phase of a 100 BPM grid.
  const loop = beatTrack(100,.23,'hop',15)
  for (let i=1; i<11; i++) if(i!==5) pcm.set(i===1 ? loop.map(v=>v*.1) : loop, sr*15*i)
  const t0 = performance.now()
  const m = musical.analyze(pcm)
  t.diagnostic('180 s input analyzed in '+Math.round(performance.now()-t0)+' ms')
  assert.ok(Math.abs(m.bpm-100) < .02, JSON.stringify(m))
  assert.ok(Math.abs(m.beatOffset-.23) < .02)
})

test('Major and minor keys through harmonic content, percussion and detuning', () => {
  for(const [root, key, detune, loop] of [
    [48,'C major',0,0], [54,'F♯ major',.23,1], [58,'B♭ major',-.22,0],
    [51,'D♯ minor',.26,0], [57,'A minor',.23,1], [50,'D minor',0,0]
  ]) {
    const pcm = chordTrack(root,key.endsWith('minor'),96,10,true,detune,loop)
    const m = musical.analyze(pcm)
    assert.equal(m.key,key,JSON.stringify(m))
    assert.ok(m.keyConfidence > 0 && m.keyConfidence <= 1)
    assert.equal(m.bpm,96)
    assert.equal(m.alternatives.key.length,2)
    assert.ok(!m.alternatives.key.includes(m.key))
  }
})

test('Silence, isolated tones, stationary noise and very short fragments do not force results', () => {
  let seed=42
  for(const pcm of [
    new Float32Array(0), new Float32Array(sr),
    beatTrack(120,0,'click',.28),
    Float32Array.from({length:sr*5},(_,k)=>.3*Math.sin(tau*440*k/sr)),
    Float32Array.from({length:sr*7},()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2147483648-1))
  ]) {
    assert.deepEqual(musical.analyze(pcm),{bpm:null,key:null,beatOffset:0,tempoConfidence:0,
      keyConfidence:0,alternatives:{bpm:[],key:[]}})
  }
  const sustained = Float32Array.from({length:sr*5},(_,k)=>
    [440,523.25,659.25].reduce((v,hz)=>v+.2*Math.sin(tau*hz*k/sr),0))
  const m=musical.analyze(sustained)
  assert.equal(m.key,'A minor')
  assert.equal(m.bpm,null)
})

const { target, refs:[source] } = makeDemo()
test('Demo mixtures identify their actual pulse from audio alone', () => {
  assert.equal(musical.analyze(source.pcm).key,'F minor')
  for(const pcm of [target.pcm, makeDemo(1).target.pcm, makeDemo(2).target.pcm]) {
    const m = musical.analyze(pcm)
    assert.equal(m.bpm,120)
    assert.equal(m.beatOffset,0)
  }
})

test('Trace suppresses delayed, attenuated, inverted and slightly noisy copies of the mix', () => {
  const pcm = new Float32Array(target.pcm.length + 971)
  pcm.set(target.pcm.map((v,i)=>-.58*v+.0003*Math.sin(i*7)),971)
  const padded=new Float32Array(target.pcm.length+sr)
  padded.set(target.pcm,sr/2)
  const copies = [{id:'delayed',pcm},{id:'clone',pcm:target.pcm.slice()},{id:'padded',pcm:padded}]
  const noSource = analyze(target,copies)
  assert.deepEqual(noSource.ignoredReferences,['delayed','clone','padded'])
  assert.equal(noSource.clips.length,0)
  const r = analyze(target,[...copies,source])
  assert.equal(r.clips.length,7)
  assert.ok(r.slices.every(s=>s.asset===source.id))
  assert.ok(r.clips.every(c=>!c.alternatives.length))
})

test('Trace preserves a nonzero grid phase and keeps attacks 20 ms apart distinct', () => {
  const pcm=new Float32Array(1.1*sr)
  pcm.set(source.pcm.subarray(sr,1.5*sr),.1*sr)
  pcm.set(source.pcm.subarray(1.02*sr,1.52*sr),.6*sr)
  const r=analyze({id:'query',pcm},[source],{bpm:120,beatOffset:.1})
  assert.deepEqual(r.clips.map(c=>c.at),[.1,.6])
  assert.equal(r.slices.length,2)
  assert.notEqual(r.clips[0].slice,r.clips[1].slice)
  for(const [i,s] of r.slices.entries())assert.ok(Math.abs(s.start-1-i*.02)<.001)
})

test('An unrelated sustained pitch alone cannot establish a sample source', () => {
  const wave=(name,seconds,angle)=>({id:name,pcm:Float32Array.from({length:seconds*sr},
    (_,i)=>.2*Math.sin(tau*440*i/sr+angle))})
  const r = analyze(wave('song',1,0),[wave('tone',2,.7)],{bpm:120})
  assert.equal(r.clips.length,0)
})

test('A drum-masked reversed sixteenth requires support from the actual source', () => {
  const {target,refs}=makeDemo(2)
  const r=analyze(target,refs)
  const hit=r.history.find(m=>m.type==='placement'&&m.at===2.75)
  assert.equal(hit?.asset,refs[0].id)
  assert.equal(hit.reverse,true)
  assert.ok(hit.waveform>.92)
  assert.ok(Math.abs(hit.start-2.75)<.001)
  assert.equal(analyze(target,refs.slice(1)).clips.length,0)
  assert.equal(analyze(target,refs,{bpm:120,beatOffset:0,start:2.75,end:2.875}).clips.length,0)
})
