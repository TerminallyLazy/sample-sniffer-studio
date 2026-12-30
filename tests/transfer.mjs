import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {makeNoise,mix} from './signals.js'
// Exercise the frequency check in isolation at a known genuine phase anchor.
// The full detector also has to find that anchor in production.
const load=name=>readFileSync(new URL('../src/'+name+'.js',import.meta.url),'utf8')
const {checkDrift}=Function(load('forensics')+'\n'+load('passageScan').replace('return {features,','return {checkDrift,features,')+';return passageScan')()
const hz=44100
const anchor={at:1,duration:1,sourceStart:1,sourceEnd:2,phaseEvidence:9,rate:1,observations:41}
test('Changing transfer quality and a splice preserve two distinct source clocks',()=>{
 const noise=makeNoise(),ref={id:'recording',pcm:noise(14)},x=noise(11).map(v=>v*.08)
 mix(x,1,ref.pcm,1,1,1)
 // Uneven level and alternating polarity destroy a single phase fit.
 for(const [from,end,offset] of [[2,4.6,0],[5.3,8,1.23]]){
  for(let j=Math.round(from*hz);j<Math.round(end*hz);j++){
   x[j]+=ref.pcm[j+Math.round(offset*hz)]*(Math.floor(j/2347)%2?-.79:.73)
  }
 }
 const matches=checkDrift([anchor],x,ref).filter(m=>m.method==='spectral')
 assert(matches.some(m=>m.at<2.4&&m.duration>=2&&Math.abs(m.at-m.sourceStart)<.04))
 assert(matches.some(m=>m.at>=5.2&&m.duration>=2&&Math.abs(m.sourceStart-m.at-1.23)<.04))
 assert(matches.every(m=>m.polarity===0&&m.windowOnly&&m.rate>.96&&m.rate<1.04))
 assert(!matches.some(m=>m.at<4.9&&m.at+m.duration>4.9))
})
test('An anchor cannot turn a shared beat into extra links or seed a different take',()=>{
 const noise=makeNoise(),ref={id:'recording',pcm:noise(12)},x=noise(12)
 for(let i=0;i<x.length;i++){
  const pulse=.02+Math.exp(-(i%(hz*.375))/(hz*.033))
  x[i]*=pulse;ref.pcm[i]*=pulse
 }
 x.set(ref.pcm.subarray(hz,2*hz),hz)
 assert.deepEqual(checkDrift([],x,ref),[])
 assert.deepEqual(checkDrift([anchor],x,ref),[anchor])
 assert.deepEqual(checkDrift([anchor],new Float32Array(x.length),ref),[anchor])
})
