import {test} from 'node:test'
import assert from 'node:assert/strict'
import {stripTypeScriptTypes} from 'node:module'
import {readFileSync} from 'node:fs'
const code=readFileSync(new URL('../src/spectrum.ts',import.meta.url),'utf8')
const spec=Function(stripTypeScriptTypes(code)+';return spectralView;')()
const sine=hz=>Float32Array.from({length:44100},(_,i)=>.5*Math.sin(2*Math.PI*hz*i/44100))
const width=32
function peak(data,x){
 const bins=data.filter((_,i)=>i%width===x)
 const max=Math.max(...bins)
 return {db:max*84/255-84,hz:16000*Math.pow(1/400,(bins.indexOf(max)+.5)/144)}
}
test('Target spectrum maps silent samples to the lowest color',()=>{
 const data=spec.analyse(new Float32Array(44100),0,44100,width)
 assert.equal(data.length,width*144)
 assert.ok(data.every(n=>n===0))
})
test('Log frequency peaks preserve pitch and level on the target timeline',()=>{
 const pcm=new Float32Array(88200)
 pcm.set(sine(440));pcm.set(sine(1000),44100)
 const data=spec.analyse(pcm,0,pcm.length,width)
 for(const [x,freq] of [[7,440],[24,1000]]){
   const {hz,db}=peak(data,x)
   assert.ok(Math.abs(hz/freq-1)<.055,'Peak near '+freq+' Hz, measured '+hz)
   assert.ok(Math.abs(db+6)<2.5,'Expected a half-scale sine, measured '+db+' dBFS')
 }
})
test('Selecting a shorter range excludes the previous tone',()=>{
 const pcm=new Float32Array(88200)
 pcm.set(sine(1800));pcm.set(sine(300),44100)
 const data=spec.analyse(pcm,44100,88200,width)
 for(let x=1;x<width-1;x++)assert.ok(Math.abs(peak(data,x).hz-300)<20)
})
