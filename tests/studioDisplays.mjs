import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'

const read=file=>readFileSync(new URL('../src/'+file,import.meta.url),'utf8')
const ts=file=>stripTypeScriptTypes(read(file+'.ts'))
const engine=ts('engine')
const create=Function([
 'const clamp=(v,l,h)=>Math.min(h,Math.max(l,v))',
 read('groove.js'),ts('matrix'),ts('mixScreen'),ts('monitor'),ts('signalLens'),ts('spectrum'),
 engine.slice(engine.indexOf('function writeStep('),engine.indexOf('// Long dry samples')),
 'const p={groove:groove.create({slices:[]})}',
 'return {g:p.groove,stereoSnapshot,monitorDb,monitorHz,bandPeaks,mixerValue,spectralView,lensPoint,passageBounds,gridRows,gridState,gridMark}'
].join('\n'))

test('Stereo readings separate level from correlation, including silence and polarity reversal',()=>{
 const {stereoSnapshot,monitorDb}=create()
 const a=[.75,-.5,0,.25]
 assert.deepEqual(stereoSnapshot(a,a.map(x=>x/2)),{left:.75,right:.375,correlation:1})
 assert.equal(stereoSnapshot(a,a.map(x=>-x)).correlation,-1)
 assert.equal(stereoSnapshot(a,[0,0,0,0]).correlation,null)
 assert.equal(monitorDb(.5),'−6.0')
 assert.equal(monitorDb(0),'−∞')
})

test('Spectrum reads both channels and reports the actual bass bin even when several bands share it',()=>{
 const {bandPeaks,monitorHz}=create()
 const a=new Float32Array(2048).fill(-Infinity),b=a.slice(),m={}
 b[4]=-22
 let result=bandPeaks(a,b,48000,m)
 assert.equal(m.peakHz,46.875)
 assert.equal(Math.max(...result),-22)
 a[85]=-10
 result=bandPeaks(a,b,48000,m)
 assert.ok(Math.abs(monitorHz(result.indexOf(-10))-1000)<50)
 assert.equal(m.peakHz,85*48000/4096)
})

test('Mixer honors zero automation values and separates a muted channel from a solo cut',()=>{
 const {g,mixerValue}=create(),kick=g.channels.kick
 kick.pan=-.9
 kick.auto.pan[5]=0;kick.auto.level[5]=0
 assert.deepEqual(mixerValue(g,'kick',5),{gain:'−∞ dB',pan:0,muted:false,auto:true})
 assert.equal(mixerValue(g,'kick',6).pan,-.9)
 g.channels.hats.solo=true
 assert.equal(mixerValue(g,'kick',5).gain,'CUT')
 kick.mute=true
 assert.equal(mixerValue(g,'kick',5).gain,'MUTE')
})

test('Grid strokes are idempotent, share pad choke and respect eight-note synth polyphony',()=>{
 const {g,gridRows,gridState,gridMark}=create()
 assert.deepEqual(gridRows('pad',10,0),[8,9,10,11,12,13,14,15])
 assert.equal(gridRows('synth',1,96)[0],96)
 for(const kind of ['pad','drum']){
  assert.equal(gridMark(g,kind,1,0,true),true)
  assert.equal(gridMark(g,kind,1,0,true),false)
  assert.equal(gridState(g,kind,1,0),1)
  gridMark(g,kind,3,0,true)
  assert.equal(gridState(g,kind,1,0),kind==='drum'?1:0)
  assert.equal(gridMark(g,kind,3,0,false),true)
  assert.equal(gridMark(g,kind,3,0,false),false)
 }
 for(let i=0;i<9;i++)assert.equal(gridMark(g,'synth',60+i,3,true),i<8)
 assert.equal(g.notes[3].length,8)
 gridMark(g,'synth',65,3,false)
 assert.equal(gridState(g,'synth',65,3),0)
})

test('Sniff clamps both drag directions, four-second maximum and short clips',()=>{
 const {passageBounds}=create()
 assert.deepEqual(passageBounds(9,2,10),[5,4])
 assert.deepEqual(passageBounds(2,9,10),[2,4])
 assert.deepEqual(passageBounds(.01,.02,.03),[0,.03])
 assert.deepEqual(passageBounds(4.25,3.5,10),[3.5,.75])
})

test('Sniff reads a known 1 kHz tone from the actual spectrogram at half amplitude',()=>{
 const {spectralView,lensPoint}=create()
 const pcm=Float32Array.from({length:44100},(_,i)=>.5*Math.sin(2*Math.PI*1000*i/44100))
 const data=spectralView.analyse(pcm,0,pcm.length,8)
 const row=Math.floor(data.indexOf(Math.max(...data))/8)
 const q=lensPoint(data,.5,(row+.5)/144,1)
 assert.ok(Math.abs(q.hz-1000)<35)
 assert.ok(Math.abs(q.db+6.02)<2)
 assert.equal(q.seconds,4.5/8)
 assert.equal(lensPoint(new Uint8Array(144),1,1,3).db,-84)
})
