import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const file=readFileSync(new URL('../src/vinyl.js',import.meta.url),'utf8')
const {vinylEngine,turnDistance}=new Function(file+';return {vinylEngine,turnDistance}')()
// The worklet receives just this function's source, without module bindings.
const motor=new Function('return '+vinylEngine.toString())()
const tone=(hz,phase=0)=>Float32Array.from({length:44100*3},(_,i)=>.45*Math.sin(2*Math.PI*hz*i/44100+phase))
const channels=[tone(660),tone(660,Math.PI/2)]
const rms=x=>Math.sqrt(x.reduce((a,s)=>a+s*s,0)/x.length)
const jump=x=>x.reduce((a,s,i)=>i?Math.max(a,Math.abs(s-x[i-1])):a,0)
function near(value,target,tolerance=1/44100){
 assert.ok(Math.abs(value-target)<tolerance,`${value} outside ${target} ± ${tolerance}`)
}

function deck(rate=48000,source=channels,block=128){
 let state,serial=0
 const player=motor(rate,m=>{state=m})
 const send=(type,fields={})=>player.command({type,...fields,serial:++serial})
 function run(seconds,advance=()=>{}){
  const n=Math.ceil(rate*seconds/block)*block
  const left=new Float32Array(n),right=new Float32Array(n)
  for(let i=0;i<n;i+=block){
   advance(i/rate)
   assert.equal(player.render(left.subarray(i,i+block),right.subarray(i,i+block)),true)
  }
  assert.equal(state.serial,serial)
  return [left,right]
 }
 send('load',{channels:source});run(.001)
 return {player,send,run,get state(){return state}}
}

// A quadrature pair measures instantaneous speed AND direction of the
// actual audio. Position reports alone can hide pitch jitter and silence.
function checkSpeed([left,right],rate,wanted,from,to,limit=.004){
 let worst=0,total=0
 const first=Math.floor(from*rate),last=Math.floor(to*rate)
 assert.ok(rms(left.subarray(first,last))>.25)
 for(let i=first;i<last;i++){
  const cross=left[i]*right[i-1]-left[i-1]*right[i]
  const dot=left[i]*left[i-1]+right[i]*right[i-1]
  const speed=Math.atan2(cross,dot)*rate/(2*Math.PI*660)
  total+=speed
  worst=Math.max(worst,Math.abs(speed-wanted))
 }
 near(total/(last-first),wanted,.001)
 assert.ok(worst<limit,`Peak audio speed error ${worst} at ${rate} Hz`)
}

test('The vinyl advances 1.8 seconds per revolution and crosses the angular seam in both directions',()=>{
 const point=t=>[Math.cos(t),Math.sin(t)]
 near(turnDistance(-.55,-.55,.55,-.55),.45)
 near(turnDistance(.55,-.55,-.55,-.55),-.45)
 for(const direction of [-1,1]){
  let total=0
  for(let i=0;i<72;i++){
   const step=direction*Math.PI/36
   total+=turnDistance(...point(i*step),...point((i+1)*step))
  }
  near(total,direction*1.8)
 }
 const jog=turnDistance(-.3,0,.3,0)
 assert.ok(jog>0&&jog<.25)
 near(turnDistance(.3,0,-.3,0),-jog)
 near(turnDistance(0,0,0,0),0)
})

for(const rate of [44100,48000,96000]){
 test(`Scratching stays in tune across UI frames and audio quanta at ${rate} Hz`,()=>{
  for(const [speed,hz,block,jitter] of [[1,60,128,0],[-1.42,60,128,0],[1,120,128,0],[-1,120,256,.002]]){
   const d=deck(rate,channels,block)
   d.send('seek',{seconds:1.5});d.send('down')
   let next=0,frame=0
   const audio=d.run(.36,t=>{
    if(t<next)return
    const dt=1/hz+jitter*Math.sin(2.1*frame++)
    d.send('turn',{delta:speed*dt,dt});next+=dt
   })
   checkSpeed(audio,rate,speed,.13,.35)
   const [held]=d.run(.12)
   near(d.state.seconds,1.5+next*speed)
   assert.equal(d.state.rate,0)
   assert.equal(rms(held.subarray(-512)),0)
   d.send('up');d.run(.02)
   assert.equal(d.state.idle,true)
  }
 })
}

test('Opposing turns delivered together both sound, then settle at the original cue',()=>{
 const d=deck()
 d.send('seek',{seconds:1});d.send('down')
 d.send('turn',{delta:.02,dt:.02});d.send('turn',{delta:-.02,dt:.02})
 d.send('up')
 const audio=d.run(.12)
 // The DC blocker is still settling over these brief, four-cycle strokes.
 // Check average speed to 0.1% while allowing that transient per sample.
 checkSpeed(audio,48000,1,.016,.022,.08)
 checkSpeed(audio,48000,-1,.036,.042,.08)
 near(d.state.seconds,1);assert.ok(d.state.idle)
 assert.ok(jump(audio[0])<.05)
})

test('The motor restores 45 rpm and pitch after release, then brakes and resumes',()=>{
 const d=deck()
 d.send('play')
 checkSpeed(d.run(.35),48000,1,.23,.34)
 d.send('speed',{rate:1.35*1.04})
 checkSpeed(d.run(.29),48000,1.404,.21,.28)
 d.send('down')
 d.send('turn',{delta:-.036,dt:.02})
 const [stopped]=d.run(.08)
 assert.equal(rms(stopped.subarray(-512)),0)
 assert.ok(d.state.power&&d.state.hand)
 d.send('up')
 checkSpeed(d.run(.31),48000,1.404,.23,.30)
 d.send('pause');d.run(.22)
 assert.ok(d.state.idle)
 const at=d.state.seconds
 assert.equal(rms(d.run(.04)[0]),0)
 d.send('play');d.run(.1)
 assert.ok(d.state.seconds>at)
 d.send('stop');d.run(.015);assert.ok(d.state.idle)
 d.send('close')
 assert.equal(d.player.render(new Float32Array(128),new Float32Array(128)),false)
})

test('Fast playback low-passes above Nyquist without detuning the other channel or altering the source',()=>{
 const source=[tone(950),tone(16000)],copies=source.map(x=>x.slice())
 const d=deck(48000,source)
 d.send('speed',{rate:2});d.send('play')
 const [left,right]=d.run(.45).map(x=>x.subarray(14400))
 near(rms(left),.45/Math.SQRT2,.002)
 assert.ok(rms(right)<rms(left)*.001)
 d.send('down')
 const [,grab]=d.run(.01)
 assert.ok(grab.every(s=>Math.abs(s)<.001),'grabbing the disc must not bypass the low-pass filter')
 d.send('up');d.run(.28)
 d.send('down');d.send('up')
 const [,tap]=d.run(.001)
 assert.ok(tap.subarray(0,96).every(s=>Math.abs(s)<.001),'a quick re-grab must finish the same fade')
 assert.deepEqual(source,copies)
})

test('Needle drops, immediate grabs and fast swipes across the ends do not click or wrap the recording',()=>{
 const source=tone(115).map(x=>.38+.4*x)
 const d=deck(48000,[source])
 d.send('play')
 const [before]=d.run(.5)
 d.send('seek',{seconds:2.79});d.send('down');d.send('turn',{delta:.04,dt:.018})
 const [after,dual]=d.run(.06)
 near(d.state.seconds,2.83)
 assert.deepEqual(after,dual)
 assert.ok(jump([before.at(-1),...after])<.015)
 d.send('turn',{delta:.85,dt:.01});d.send('up')
 const [end]=d.run(.1)
 near(d.state.seconds,3);assert.ok(d.state.idle)
 assert.ok(jump(end)<.045)
 // A platter tap sends a grab and release around play, even at the end.
 d.send('down');d.send('play');d.send('up');d.run(.075)
 assert.ok(d.state.seconds>0&&d.state.seconds<.08&&d.state.rate<=1)
 d.send('down');d.send('turn',{delta:-.5,dt:.02});d.run(.07)
 near(d.state.seconds,0)
 assert.equal(d.state.rate,0)
})

test('A stalled UI cannot build up a long queue of stale scratches',()=>{
 const d=deck()
 d.send('seek',{seconds:.5});d.send('down')
 for(let i=0;i<200;i++)d.send('turn',{delta:.001,dt:.01})
 d.send('up');d.run(.10)
 near(d.state.seconds,.7);assert.ok(d.state.idle)
})
