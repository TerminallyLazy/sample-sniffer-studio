import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const read = name => readFileSync(new URL('../src/'+name+'.js',import.meta.url),'utf8')
const {groove:audio,snifferDSP} = Function(read('dsp')+'\n'+read('groove')+'\nreturn {groove,snifferDSP}')()
const hz=44100
const frame=t=>Math.round(hz*t)
const rms=x=>Math.sqrt(x.reduce((s,n)=>s+n*n,0)/(x.length||1))
const sine=(frequency,length=1)=>Float32Array.from({length:frame(length)},(_,i)=>.41*Math.sin(i*2*Math.PI*frequency/hz))
function song(pcm=sine(440)){
 const p={
  target:{id:'target',name:'Target',pcm},refs:[],bpm:120,
  slices:[{id:'a',asset:'target',start:0,end:pcm.length/hz}],
  clips:[{id:'c1',slice:'a',at:0,gain:1,pitch:0,rate:1,fade:0,reverse:false}]
 }
 p.groove=audio.create(p)
 return p
}
function frequency(buffer,t1,t2){
 const c=[]
 for(let i=Math.max(1,frame(t1));i<Math.min(buffer.length,frame(t2));i++){
  if(buffer[i-1]<0&&buffer[i]>=0)c.push(i-1+buffer[i-1]/(buffer[i-1]-buffer[i]))
 }
 assert.ok(c.length>=2)
 return hz*(c.length-1)/(c.at(-1)-c[0])
}
const compare=(a,b,epsilon=1e-6)=>{
 assert.equal(a.length,b.length)
 let error=0
 for(let i=0;i<a.length;i++)error=Math.max(error,Math.abs(a[i]-b[i]))
 assert.ok(error<=epsilon,'Peak error '+error)
}

test('Empty production state and legacy projects preserve the dry reconstruction on both channels',()=>{
 const p=song(), dry=snifferDSP.mix([p.target],p.slices,p.clips,0,2)
 for(const g of [p.groove,undefined]){
  p.groove=g
  const pair=audio.render(p,0,2)
  compare(pair[0],dry,0);compare(pair[1],dry,0)
  compare(audio.mono(pair),dry,0)
  pair[0][1]=1
  assert.notEqual(pair[0][1],pair[1][1])
  assert.notEqual(pair[0][1],p.target.pcm[1])
 }
})

test('Project restore validates every lane, preserves valid virtual pads and copies only bounded numeric fields',()=>{
 const p=song(),g=p.groove
 assert.equal(g.padMap[0],'a')
 assert.ok(g.padMap.slice(1).every(x=>x===''))
 assert.equal(g.enabled,false);assert.ok(!audio.hasSequence(g))
 g.padMap[1]='asr17';g.padMap[2]='__proto__';g.padMap[3]='<b></b>'
 g.padParams[0]={gain:99,reverse:1,pitch:Infinity,rate:-25,trimStart:20,trimEnd:900}
 g.notes[1]=[12,40,40,40,105,57,'60',NaN]
 g.notes[5]=[42,43,44,45,46,47,48,49,50,51,52,53,54]
 g.drums[0]=[Infinity,99,-42];g.pads[2]=[null,.3]
 g.channels.hats.auto.level[3]=-2;g.channels.hats.pan=NaN
 g.channels.synth.auto.pan=[-2,2,null,'x']
 g.kit='bad';g.swing=1;g.synth.wave='eval';g.unknown=true
 const copy=audio.clean(g,p)
 assert.equal(copy.padMap[1],'asr17')
 assert.ok(!copy.padMap[2]&&!copy.padMap[3])
 assert.equal(copy.padParams[0].gain,2)
 assert.equal(copy.padParams[0].reverse,false)
 assert.equal(copy.padParams[0].pitch,0)
 assert.equal(copy.padParams[0].rate,.25)
 assert.ok(copy.padParams[0].trimStart+copy.padParams[0].trimEnd<1)
 assert.deepEqual(copy.notes[1],[40,57]);assert.equal(copy.notes[5].length,12)
 assert.equal(copy.drums.length,8);assert.equal(copy.pads.length,16)
 assert.ok(copy.drums.every(row=>row.length===16))
 assert.deepEqual(copy.drums[0].slice(0,3),[0,1,0])
 assert.equal(copy.channels.hats.auto.level[3],0)
 assert.deepEqual(copy.channels.synth.auto.pan.slice(0,4),[-1,1,null,null])
 assert.equal(copy.kit,'808');assert.equal(copy.swing,.75);assert.equal(copy.synth.wave,'saw')
 assert.ok(!('unknown' in copy))
 g.pads[2][1]=0;assert.equal(copy.pads[2][1],.3)
 assert.deepEqual(audio.clean(JSON.parse(JSON.stringify(copy)),p),copy)
 assert.equal(audio.hit(p,'pad',1)[0].length,0)
})

test('808 and 909 instruments produce distinct, finite, repeatable one-shots with tunable kick envelopes',()=>{
 const p=song(),g=p.groove
 for(let n=0;n<8;n++){
  g.kit='808'
  const original=audio.hit(p,'drum',n)[0]
  assert.ok(rms(original)>.005,audio.voices[n])
  assert.equal(Math.abs(original.at(-1)),0)
  assert.ok(original.every(v=>Math.abs(v)<=1))
  compare(audio.hit(p,'drum',n)[0],original,0)
  const remember=original[27]
  original[27]=999
  assert.equal(audio.hit(p,'drum',n)[0][27],remember)
  g.kit='909'
  const other=audio.hit(p,'drum',n)[0]
  assert.ok(rms(other)>.005)
  assert.notEqual(other[27],remember,audio.voices[n]+' kit switch')
 }
 const kick=audio.hit(p,'drum',0)[0]
 assert.ok(Math.abs(frequency(kick,.2,.45)-52)<.1)
 g.tune[0]=12;g.decay[0]=1.8
 const raised=audio.hit(p,'drum',0)[0]
 assert.ok(Math.abs(frequency(raised,.2,.45)-104)<.1)
 assert.ok(raised.length>kick.length)
})

test('Swing and tempo share a sample-accurate grid across late bars and cropped renders',()=>{
 const p=song(),g=p.groove
 g.swing=.37;p.bpm=137.095;g.enabled=true
 g.drums[6][1]=.8;g.drums[6][12]=1
 for(const n of [0,1,2,3,15,16,17,18,33,101,137,1025,4050]){
  const t=audio.stepTime(p,n)
  assert.equal(audio.step(p,t),n&15)
  if(n)assert.equal(audio.step(p,t-1/hz),(n-1)&15)
 }
 const [sum]=audio.render(p,0,4*audio.bar(p),true)
 const first=frame(audio.stepTime(p,1))
 assert.equal(rms(sum.subarray(0,first)),0)
 const [rim]=audio.hit(p,'drum',6,.8)
 compare(sum.subarray(first,first+rim.length),rim)
 const offset=frame(audio.stepTime(p,16*3+1))
 compare(sum.subarray(offset,offset+rim.length),rim)
 const start=1.16462,end=5.55
 const [crop]=audio.render(p,start,end,true)
 compare(crop,sum.subarray(frame(start),frame(end)),0)
})

test('Closed hats choke the open hat without muting other instruments',()=>{
 const p=song(),g=p.groove
 g.drums[3][0]=1;g.drums[2][1]=1;g.drums[0][0]=1
 const [hat]=audio.render(p,0,.8,true,'hats')
 const [closed]=audio.hit(p,'drum',2)
 const at=frame(audio.stepTime(p,1))
 compare(hat.subarray(at,at+closed.length),closed)
 assert.equal(rms(hat.subarray(at+closed.length)),0)
 assert.ok(rms(audio.render(p,0,.8,true)[0].subarray(at+closed.length))>.01)
})

test('Pads and chromatic recording share trim, reverse, playback rate, gains and semitone mapping',()=>{
 const p=song(),g=p.groove
 Object.assign(g.padParams[0],{trimStart:.1,trimEnd:.3,reverse:true,gain:.75,pitch:5,rate:1.5})
 const [hit]=audio.hit(p,'pad',0,.8,7)
 const expected=snifferDSP.cut([p.target],p.slices,{slice:'a',trimStart:.1,trimEnd:.3,reverse:true,gain:.75,rate:3,pitch:0,fade:.001})
 compare(hit,expected.map(v=>v*.8))
 assert.equal(hit.length,frame(.2))
 assert.ok(Math.abs(frequency(hit,.01,.19)-1320)<1)
 g.pads[0][4]=.8;g.padPitch[0][4]=7
 const only=audio.render(p,0,1,true)
 compare(only[0].subarray(frame(.5),frame(.7)),hit)
 compare(audio.render(p,0,1)[0],p.target.pcm)
 g.enabled=true;g.channels.samples.mute=true
 compare(audio.render(p,0,1)[0],only[0])
})

test('Sine A4 has concert pitch and gated polyphonic steps are the normalized sum of played notes',()=>{
 const p=song(),g=p.groove
 Object.assign(g.synth,{wave:'sine',detune:0,gate:2,attack:.005,release:.07})
 const a=audio.hit(p,'synth',69,1,0,.25)[0]
 assert.ok(Math.abs(frequency(a,.04,.225)-440)<.5)
 const c=audio.hit(p,'synth',72,1,0,.25)[0]
 g.notes[0]=[69,72]
 const [chord]=audio.render(p,0,.32,true)
 compare(chord,a.map((x,i)=>(x+c[i])/Math.sqrt(2)))
 for(const wave of ['triangle','saw','square']){
   g.synth.wave=wave
   const [v]=audio.hit(p,'synth',69)
   assert.ok(v.every(Number.isFinite)&&rms(v)>.01)
   assert.notEqual(v[112],a[112])
 }
})

test('Independent solo, mute, pan and level route the same audio in full mixes and stems',()=>{
 const p=song(),g=p.groove
 g.drums[0][0]=.6;g.enabled=true
 const {samples,kick}=g.channels
 samples.pan=-1;kick.pan=1;samples.level=.35;kick.level=.9
 const [left,right]=audio.render(p,0,1)
 compare(left,p.target.pcm.map(v=>v*.35));assert.ok(rms(right)>.04)
 const stem=audio.render(p,0,1,false,'kick')
 compare(stem[1],right);assert.equal(rms(stem[0]),0)
 kick.solo=true
 assert.equal(rms(audio.render(p,0,1)[0]),0)
 compare(audio.render(p,0,1)[1],right)
 kick.mute=true
 assert.equal(rms(audio.render(p,0,1)[1]),0)
 assert.equal(audio.hit(p,'drum',0)[0].length,0)
})

test('Absolute step automation drives level, pan and drive without altering knob state',()=>{
 const p=song(new Float32Array(hz).fill(.2))
 const c=p.groove.channels.samples
 c.auto.pan[0]=-1;c.auto.pan[1]=1;c.auto.level[1]=.4
 c.auto.level[2]=0;c.auto.drive[3]=1
 const [l,r]=audio.render(p,0,1)
 assert.equal(l[0],Math.fround(.2));assert.equal(r[0],0)
 const second=frame(.125)
 assert.equal(l[second],0);assert.ok(Math.abs(r[second]-.08)<1e-6)
 assert.equal(l[frame(.25)],0);assert.equal(r[frame(.25)],0)
 assert.ok(l[frame(.375)]>.8);assert.equal(r[frame(.375)],l[frame(.375)])
 assert.equal(l[frame(.5)],Math.fround(.2));assert.equal(c.level,1);assert.equal(c.pan,0)
})

test('Filter, dynamics and saturation change the actual PCM and stay finite',()=>{
 const p=song(sine(8000)), c=p.groove.channels.samples
 const dry=rms(p.target.pcm)
 c.filter=240
 assert.ok(rms(audio.render(p,0,1)[0])<dry*.01)
 c.filter=20000;c.compression=1
 assert.ok(rms(audio.render(p,0,1)[0])<dry*.64)
 c.compression=0;c.drive=.8
 const [driven]=audio.render(p,0,1)
 assert.ok(rms(driven)>dry*1.45)
 assert.ok(driven.every(v=>Math.abs(v)<=1))
})

test('Delay follows the beat. Stereo reverb and echo tails survive range renders',()=>{
 const p=song(new Float32Array(hz));p.target.pcm[0]=.6
 const c=p.groove.channels.samples
 c.delay=1
 const [delay]=audio.render(p,0,1)
 const at=frame(3*15/p.bpm)
 assert.equal(rms(delay.subarray(1,at)),0)
 assert.ok(delay[at]>.2)
 c.reverb=.66
 const [l,r]=audio.render(p,0,1.6)
 assert.ok(rms(l.subarray(1600,4000))>0)
 assert.notEqual(l[1493],r[1493])
 const [x,y]=audio.render(p,.372,.8)
 compare(x,l.subarray(frame(.372),frame(.8)),0)
 compare(y,r.subarray(frame(.372),frame(.8)),0)
})

test('Each preset plays without loaded pads and can be cleared without losing mix settings',()=>{
 const p=song(),g=p.groove
 g.channels.pads.level=.42
 const signatures=new Set()
 for(const name of ['pulse','break','acid']){
  assert.equal(audio.preset(g,name),g);assert.ok(g.enabled&&audio.hasSequence(g))
  const [data]=audio.render(p,0,audio.bar(p),true)
  const level=rms(data);assert.ok(level>.05);signatures.add(level)
 }
 assert.equal(signatures.size,3)
 audio.preset(g,'empty');assert.ok(!g.enabled&&!audio.hasSequence(g))
 assert.equal(rms(audio.render(p,0,audio.bar(p),true)[0]),0)
 assert.equal(g.channels.pads.level,.42)
 assert.throws(()=>audio.preset(g,'missing'))
})

test('Stereo WAV interleaves signed PCM samples without folding pan to mono',()=>{
 const pair=[Float32Array.of(-2,.5,0),Float32Array.of(0,-.5,1)]
 const pcm=new DataView(audio.wav(pair))
 assert.equal(pcm.byteLength,56);assert.equal(pcm.getUint16(22,true),2)
 assert.equal(pcm.getUint32(24,true),hz);assert.equal(pcm.getUint32(28,true),4*hz)
 assert.equal(pcm.getUint32(40,true),12)
 assert.deepEqual(Array.from({length:6},(_,i)=>pcm.getInt16(44+2*i,true)),[-32768,0,16384,-16384,0,32767])
 assert.throws(()=>audio.wav([new Float32Array(2),new Float32Array(1)]))
 assert.throws(()=>audio.render(song(),1,0))
 assert.throws(()=>audio.render(song(),0,1,false,'missing'))
})

test('Only layering uses the detected beat phase, including swing, playback and cropped automation',()=>{
 const p=song(new Float32Array(hz).fill(.2)),g=p.groove
 p.beatOffset=.083;p.bpm=136.931
 g.enabled=true;g.swing=.32;g.drums[0][0]=1;g.drums[0][3]=.6
 g.channels.samples.auto.level[0]=0
 g.channels.samples.auto.level[15]=0
 const origin=frame(p.beatOffset)
 const [samples]=audio.render(p,0,1,false,'samples')
 assert.equal(samples[origin-1],Math.fround(.2))
 assert.equal(samples[origin],0)
 g.channels.samples.mute=true
 const [plain]=audio.render(p,0,3,true)
 const [layer]=audio.render(p,0,3.15)
 assert.equal(rms(layer.subarray(0,origin)),0)
 compare(plain,layer.subarray(origin,origin+plain.length),0)
 const [crop]=audio.render(p,1,3)
 compare(crop,layer.subarray(hz,3*hz),0)
 for(let s=0;s<32;s++){
  const at=(origin+frame(audio.stepTime(p,s)))/hz
  assert.equal(audio.songStep(p,at),s&15)
  assert.equal(audio.songStep(p,at-1/hz),(s-1)&15)
  assert.equal(audio.step(p,audio.stepTime(p,s)),s&15)
 }
})

test('Looping a bar preserves sustained voices and echoes across its seam at any tempo',()=>{
 const p=song(),g=p.groove
 g.notes[15]=[69];g.synth.gate=4;g.synth.detune=0;g.synth.wave='sine'
 g.channels.synth.delay=.6;g.channels.synth.reverb=.32
 const [loopL,loopR]=audio.cycle(p,'synth')
 assert.ok(rms(loopL.subarray(0,frame(.15)))>.08)
 assert.equal(rms(audio.render(p,0,.15,true,'synth')[0]),0)
 const [steadyL,steadyR]=audio.render(p,8,10,true,'synth')
 compare(loopL,steadyL);compare(loopR,steadyR)
 p.bpm=139.855
 const [odd]=audio.cycle(p,'synth')
 assert.equal(odd.length,frame(audio.bar(p)))
 assert.ok(Math.abs(odd.at(-1)-odd[0])<.03)
})

test('A half-sample timing tie always lights the same step as the rendered hit',()=>{
 const p=song()
 p.groove.swing=.35
 for(const bpm of [22,78,98,120,143,196,239]){
  p.bpm=bpm
  for(let n=0;n<400;n++){
   const t=audio.stepTime(p,n)
   assert.equal(audio.step(p,t),n&15)
   assert.equal(audio.step(p,t-1/hz),(n-1)&15)
   assert.ok(Math.abs(t-(n+(n%2 ? .35 : 0))*15/bpm)<=.50001/hz)
  }
 }
})

test('Channel meters report independent 20 ms stereo peaks after pan, automation and FX, excluding pre-roll',()=>{
 const p=song(),g=p.groove,meter={}
 g.enabled=true;g.drums[0][0]=1
 g.channels.samples.level=.45;g.channels.samples.reverb=.35
 g.channels.samples.auto.pan[3]=-.75
 g.channels.kick.pan=1
 const start=.10123,end=.61728
 const out=audio.render(p,start,end,false,'',false,meter)
 const plain=audio.render(p,start,end)
 compare(out[0],plain[0],0);compare(out[1],plain[1],0)
 function check(bus,stem){
  for(let side=0;side<2;side++){
    const expected=new Float32Array(Math.ceil(stem[side].length/882))
    for(let n=0;n<expected.length;n++){
      expected[n]=stem[side].subarray(882*n,882*(n+1)).reduce((peak,v)=>Math.max(peak,Math.abs(v)),0)
    }
    compare(meter[bus][side],expected)
  }
 }
 for(const bus of audio.channels)check(bus,audio.render(p,start,end,false,bus))
 assert.ok(meter.kick[1][0]>.05)
 assert.ok(meter.kick[0].every(x=>x===0))
 g.channels.kick.mute=true
 g.drums[1][15]=.4
 g.channels.snare.delay=.75
 audio.cycle(p,'',meter)
 assert.equal(meter.samples[0].length,100)
 assert.ok(meter.samples[0].every(x=>x===0))
 assert.ok(meter.kick[1].every(x=>x===0))
 check('snare',audio.cycle(p,'snare'))
})

test('Sampler defaults to one-shot and shared choke, preserving explicit loop and poly settings on restore',()=>{
 const p=song(),g=p.groove
 assert.equal(g.mono,true)
 assert.ok(g.padParams.every(pad=>pad.loop===false))
 g.mono=false
 g.padParams[0].loop=true
 assert.deepEqual(audio.clean(JSON.parse(JSON.stringify(g)),p),g)
 const invalid=audio.clean({mono:0,padParams:[{loop:'yes'}]},p)
 assert.equal(invalid.mono,true)
 assert.equal(invalid.padParams[0].loop,false)
})

test('Loop period uses the entire trimmed, transposed and reversed zone without silence or effect tails',()=>{
 const pcm=Float32Array.from({length:hz},(_,i)=>.22+.17*i/hz)
 const p=song(pcm),g=p.groove,pad=g.padParams[0]
 Object.assign(pad,{trimStart:.15,trimEnd:.2,loop:true,reverse:true,rate:1.25,pitch:4})
 const length=frame(.65/2.5)
 assert.equal(audio.padFrames(p,0,8),length)
 assert.equal(audio.padFrames(p,1,8),0)
 const [dry]=audio.hit(p,'pad',0,1,8)
 assert.equal(dry.length,length)
 assert.ok(dry[0]>.2&&Math.abs(dry[0]-dry.at(-1))<1e-6)
 assert.ok(dry[512]>dry.at(-512))
 Object.assign(g.channels.pads,{pan:-.4,delay:.6,reverb:.5,filter:7500})
 const wet=audio.hit(p,'pad',0,1,8)
 for(const side of wet){
  assert.equal(side.length,length)
  assert.ok(Math.abs(side[0]-side.at(-1))<.01)
  assert.ok(side.every(Number.isFinite))
 }
 assert.ok(wet[0][0]>dry[0])
 pad.loop=false
 assert.ok(audio.hit(p,'pad',0,1,8)[0].length>length)
 assert.equal(audio.padFrames(p,0,8),length)
 const long=song(new Float32Array(6*hz))
 Object.assign(long.groove.padParams[0],{pitch:-24,rate:.25})
 assert.equal(audio.padFrames(long,0,-24),384*hz)
})

test('Mono chokes loops and one-shots across pads. Poly preserves overlap but same-pad retriggers always replace.',()=>{
 const p=song(new Float32Array(hz).fill(.25)),g=p.groove
 g.enabled=true;g.channels.samples.mute=true
 g.padMap[1]='a'
 g.pads[0][0]=1;g.pads[1][4]=1;g.pads[0][8]=.5;g.pads[0][12]=1
 g.padPitch[0][8]=12
 Object.assign(g.padParams[1],{gain:.5,trimEnd:.9})
 const [shot]=audio.render(p,0,2,true,'pads')
 assert.equal(shot[frame(.55)],.125)
 assert.equal(shot[frame(.7)],0)
 Object.assign(g.padParams[0],{loop:true,trimEnd:.96})
 const [mono]=audio.render(p,0,4,true,'pads')
 assert.equal(mono[frame(.48)],.25)
 assert.equal(mono[frame(.55)],.125)
 assert.equal(mono[frame(.7)],0)
 assert.equal(mono[frame(1.44)],.125)
 assert.equal(mono[frame(1.73)],.25)
 compare(audio.render(p,0,4)[0],mono,0)
 compare(audio.cycle(p,'pads')[0],mono.subarray(2*hz),0)
 g.drums[0][0]=1;g.notes[0]=[45,55]
 const kick=audio.cycle(p,'kick')[0],synth=audio.cycle(p,'synth')[0]
 g.mono=false
 const [poly]=audio.render(p,0,4,true,'pads')
 assert.equal(poly[frame(.55)],.375)
 assert.equal(poly[frame(.7)],.25)
 assert.equal(poly[frame(1.44)],.125)
 assert.equal(poly[frame(1.73)],.25)
 compare(audio.cycle(p,'kick')[0],kick,0)
 compare(audio.cycle(p,'synth')[0],synth,0)
 g.mono=true;g.pads[1][0]=1
 const [tie]=audio.render(p,0,.4,true,'pads')
 assert.equal(tie[frame(.05)],.125)
 assert.equal(tie[frame(.2)],0)
})

test('Loop phase and choke survive a crop starting several periods after the triggering step',()=>{
 const p=song(sine(517,.031)),g=p.groove
 p.bpm=139.855;g.swing=.27;g.padParams[0].loop=true;g.pads[0][11]=.88
 const [full]=audio.render(p,0,6,true,'pads')
 const start=3.5647,end=5.9871
 const [crop]=audio.render(p,start,end,true,'pads')
 assert.ok(rms(crop)>.1)
 compare(crop,full.subarray(frame(start),frame(end)),0)
 assert.ok(rms(audio.cycle(p,'pads')[0].subarray(0,frame(.3)))>.1)
})
