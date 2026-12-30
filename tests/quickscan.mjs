import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
import {makeDemo} from './fixture.js'

const read=file=>readFileSync(new URL('../src/'+file,import.meta.url),'utf8')
const scan=Function([read('dsp.js'),read('forensics.js'),stripTypeScriptTypes(read('quickscan.ts')),'return quickScan'].join('\n'))()
const sr=44100
function passage(){
 const pcm=new Float32Array(sr*8)
 for(let j=0;j<sr/2;j++){
   const t=j/sr
   pcm[sr+j]=.5*Math.sin(2*Math.PI*(180*t+600*t*t))*(.6+.4*Math.cos(53*t))
 }
 return {target:{id:'take',name:'Song',pcm},refs:[]}
}

test('An isolated phrase cannot match itself. Its next occurrence has both original song timestamps.',async()=>{
 const project=passage()
 const once=await scan(project)
 assert.equal(once.kind,'repeat')
 assert.ok(once.tested>0)
 assert.deepEqual(once.results,[])
 project.target.pcm.copyWithin(5*sr,sr,1.5*sr)
 const snapshot=structuredClone(project),progress=[]
 const again=await scan(project,{onProgress:f=>progress.push(f)})
 const best=again.results[0]
 assert.equal(best.start,5)
 assert.equal(best.duration,.5)
 assert.equal(best.asset,'take')
 assert.equal(best.sourceStart,1)
 assert.equal(best.sourceEnd,1.5)
 assert.equal(best.scoreLabel,'Aligned')
 assert.ok(best.correlation>.99)
 assert.equal(progress[0],0)
 assert.equal(progress.at(-1),1)
 assert.deepEqual(progress,[...progress].sort((x,y)=>x-y))
 assert.deepEqual(snapshot,project)
})

test('Reverse cuts in a layered mix resolve to a reference, excluding a renamed copy',async()=>{
 const project=makeDemo()
 project.refs.unshift({id:'copy',name:'Renamed',pcm:project.target.pcm.slice()})
 const before=structuredClone(project)
 const scanResult=await scan(project)
 assert.equal(scanResult.kind,'reference')
 assert.ok(scanResult.results.length>0&&scanResult.results.length<=3)
 const [best]=scanResult.results
 assert.equal(best.asset,'velvet')
 assert.equal(best.start,1.5)
 assert.ok(Math.abs(best.sourceStart-1.5)<.001)
 assert.equal(best.reverse,true)
 assert.ok(best.correlation>.9)
 assert.ok(scanResult.results.every((row,i,a)=>row.asset!=='copy'&&(!i||a[i-1].score>=row.score)))
 assert.deepEqual(project,before)
 assert.deepEqual((await scan({...project,refs:[project.refs[0]]})).results,[])
})

test('Short captures, silence and steady tones and chords produce no candidates',async()=>{
 for(const pcm of [new Float32Array(6000),new Float32Array(sr*3),Float32Array.from({length:sr*2},(_,i)=>.5*Math.sin(2*Math.PI*220*i/sr)),
  Float32Array.from({length:sr*2},(_,i)=>.5*Math.sin(2*Math.PI*220*i/sr)+.25*Math.sin(2*Math.PI*440*i/sr))]){
   const out=await scan({target:{id:'x',pcm},refs:[]})
   assert.deepEqual(out.results,[])
 }
})

test('A canceled investigation cannot deliver progress or results into a replacement track',async()=>{
 const abort=new AbortController(),project=makeDemo(),progress=[]
 const request=scan(project,{signal:abort.signal,onProgress:v=>{
   progress.push(v)
   if(v>0)abort.abort()
 }})
 await assert.rejects(request,{name:'AbortError'})
 assert.ok(progress.length>=2&&progress.at(-1)<1)
 await assert.rejects(scan(project,{signal:abort.signal}),{name:'AbortError'})
})

test('Distant active probes stay comparable across a long silent gap',async()=>{
 const source=passage().target.pcm.subarray(sr,1.5*sr)
 const pcm=new Float32Array(45*sr)
 pcm.set(source,0);pcm.set(source,44*sr)
 const {results}=await scan({target:{id:'song',pcm},refs:[]})
 assert.equal(results[0].sourceStart,0)
 assert.equal(results[0].start,44)
})
