import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {makeDemo} from './fixture.js'
const read=n=>readFileSync(new URL('../src/'+n+'.js',import.meta.url),'utf8')
const {renderClip,reconcileChops}=Function([read('dsp'),read('forensics'),read('reconcile'),
  'return {renderClip,reconcileChops}'].join('\n'))()
const hz=44100
const near=(actual,want,margin)=>assert.ok(Math.abs(actual-want)<margin,actual+' differs from '+want)
const place=(id,at,duration=.5)=>({id,at,duration})

// Construct the mix independently of the editor's renderer. Distinctive
// changing formants and attacks let us assert the *location* of the sample.
function phrase(seconds=4,label='source',offset=0){
 let phase=0
 const pcm=Float32Array.from({length:hz*seconds},(_,i)=>{
   const t=i/hz,onset=t*5%1
   phase+=2*Math.PI*(174+offset+22*Math.sin(12*t)+6*Math.cos(28*t)+18*Math.floor(t*5)%63)/hz
   const voice=.38*Math.sin(phase)+.13*Math.sin(2*phase)+.17*Math.sin(4*phase)+.09*Math.sin(7*phase)
   return (voice+.035*Math.sin(3289*t+56*Math.cos(58*t)))*Math.min(1,onset*23)*Math.exp(-onset*2.4)
 })
 return {id:label,name:'Untitled',pcm}
}
function play(ref,source,rate,reverse=false,drum=.18,duration=.5){
 const len=Math.round(duration*hz),size=Math.round(len*rate)
 return Float32Array.from({length:len},(_,j)=>{
   const at=Math.round(source*hz)+(reverse?size-1-rate*j:rate*j),i=Math.floor(at),f=at-i
   const beat=(j/hz)%.25
   const kick=drum*Math.sin(370*beat)*Math.exp(-beat*32)
   return .62*((1-f)*ref.pcm[i]+f*ref.pcm[i+1])+kick
 })
}

test('A shuffled varispeed phrase is linked by placement to two actual source recordings under drums',()=>{
 const a=phrase(3,'record-a'),b=phrase(4,'record-b',123)
 const target={id:'song',name:'Untitled',pcm:new Float32Array(3*hz)}
 const plan=[[a,.5167,1.318,false],[b,1.01375,1,true],[a,.5167,1.318,false],[a,1.1757,1.318,false]]
 const placements=plan.map(([ref,offset,rate,reverse],i)=>{
   const at=i*.5+.5
   target.pcm.set(play(ref,offset,rate,reverse),Math.round(at*hz))
   return place('beat-'+i,at)
 })
 placements.push(place('gap',0))
 const original=target.pcm.slice(),progress=[]
 const {matches,checked,truncated}=reconcileChops(target,[b,a],placements,p=>progress.push(p))
 assert.deepEqual(target.pcm,original)
 assert.equal(checked,5)
 assert.equal(truncated,false)
 assert.equal(progress[0],0)
 assert.equal(progress.at(-1),1)
 assert.deepEqual(progress,[...progress].sort((x,y)=>x-y))
 assert.equal(matches.length,4)
 for(const [i,[ref,offset,rate,reverse]] of plan.entries()){
   const m=matches[i],c=placements[i]
   assert.equal(m.clip,c.id)
   assert.equal(m.asset,ref.id)
   assert.equal(m.at,c.at)
   assert.equal(m.duration,c.duration)
   assert.equal(m.pitch,0)
   assert.equal(m.reverse,reverse)
   near(m.rate,rate,.0002)
   near(m.sourceStart,offset,.00015)
   near(m.sourceEnd,offset+.5*rate,.0002)
   assert(m.correlation>.84&&m.spectral>.8&&m.score>.8)
 }
})

test('Render-based verification distinguishes independent pitch changes and reversed recordings from tape speed',()=>{
 const ref=makeDemo().refs[0],start=1.01375
 for(const [rate,pitch,reverse] of [[1.25,0,true],[1,-4,true],[1,3,false]]){
   const slice={id:'test',asset:ref.id,start,end:start+.5*rate}
   const pcm=renderClip([ref],[slice],{slice:'test',rate,pitch,reverse,gain:.66,fade:0})
   const [m]=reconcileChops({id:'T',pcm},[ref],[place('once',0)]).matches
   assert(m&&m.correlation>.97)
   near(m.sourceStart,start,.0001)
   near(m.rate,rate,.00001)
   assert.equal(m.pitch,pitch)
   assert.equal(m.reverse,reverse)
   near(m.gain,.66,.01)
 }
})

test('Exclude the same upload, renamed gain-scaled mix copies and ambiguous candidates',()=>{
 const ref=phrase(3),target={id:'T',pcm:play(ref,.5167,1.318),youtube:{id:'abcdefghijk'}}
 const copy={id:'duplicate',pcm:new Float32Array(hz)}
 copy.pcm.set(target.pcm.map(x=>x*.3),125)
 const same={...ref,id:'renamed',youtube:target.youtube}
 const placements=[place('a',0)]
 const result=reconcileChops(target,[copy,same,target,ref],placements)
 assert.deepEqual(result.ignoredReferences,['duplicate','renamed','T'])
 assert.equal(result.matches[0].asset,ref.id)
 assert.deepEqual(reconcileChops(target,[ref,{...ref,id:'tied',pcm:ref.pcm.slice()}],placements).matches,[])
 assert.deepEqual(reconcileChops(target,[],placements).matches,[])
})

test('Refuse gaps, unrelated music, static notes and out-of-range target positions',()=>{
 const {target,refs}=makeDemo()
 const probes=[place('snare',2.5),place('otherSong',1),place('bad',-1),place('past',3.9),place('tiny',.1,.01)]
 const result=reconcileChops(target,refs.slice(1),probes)
 assert.deepEqual(result.matches,[])
 assert.equal(result.checked,2)
 assert(result.truncated)
 const pcm=Float32Array.from({length:hz},(_,i)=>.5*Math.sin(2*Math.PI*220*i/hz)+.22*Math.sin(2*Math.PI*440*i/hz))
 assert.deepEqual(reconcileChops({id:'tone',pcm},[{id:'note',pcm:pcm.slice(0,hz*.65)}],[place('x',0)]).matches,[])
 const many=Array.from({length:500},(_,i)=>place(String(i),0))
 const silent=reconcileChops({id:'silent',pcm:new Float32Array(hz)},[refs[0]],many)
 assert.deepEqual(silent.matches,[])
 assert.equal(silent.checked,many.length)
 assert.equal(silent.truncated,false)
})
