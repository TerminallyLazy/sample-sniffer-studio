import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes as strip } from 'node:module'

const read=file=>readFileSync(new URL('../src/'+file,import.meta.url),'utf8')
const ts=name=>strip(read(name+'.ts'))
const workScript=['music','analysis','worker'].map(name=>read(name+'.js')).join('\n')

// Run the browser's analysis entry point. Deliver its actual messages on
// demand so the test can cancel a job while its result is still queued.
class AnalysisWorker {
 postMessage(data){
  const scope={},messages=[]
  Function('self','postMessage',workScript)(scope,m=>messages.push(m))
  scope.onmessage({data})
  assert.ok(messages.at(-1).result,messages.at(-1).error)
  this.flush=()=>messages.forEach(data=>this.onmessage({data}))
 }
 terminate(){}
}
const catalog=ts('recordingCatalog')
const setup=Function('Worker','workScript',[
 read('dsp.js'),ts('state'),ts('sourceActivity'),ts('research'),ts('autoReferences'),
 catalog.slice(catalog.indexOf('let songMeasures='),catalog.indexOf('function planCatalogCheck')),
 `
 const document={getElementById:id=>id==='waitRack'?null:{}},icons={}
 const render=()=>{},silence=()=>{},drawTone=()=>{},setTimeout=()=>0
 let sourceKey=''
 const caches=[trackClues,sourceEvents,songMeasures,catalogHistory,folderMisses]
 function prime(target){
  const pairs=[]
  trackClues.set(target.pcm,{pairs,catalog:{status:'complete'}})
  noteSourceUse(target,'commons',{searches:1})
  songMeasures.set(target.pcm,{pairs})
  catalogHistory.set(target.pcm,{pairs,video:'',results:new Map()})
  rememberSearch(target.pcm,'[]').add('checked')
 }
 return {prime,has:target=>caches.map(cache=>cache.has(target.pcm)),
   current:()=>p,load:target=>{p={...empty(),target,credits:[{title:'Earlier'}]}},
   run(fresh,ready){runAnalysis({...p.target},[],null,ready,fresh);return worker},
   cancel:cancelWork}
 `
].join('\n'))
function fixture(){
 const app=setup(AnalysisWorker,workScript)
 const target={id:'song',name:'Take',pcm:Float32Array.from({length:44100},(_,i)=>i%11025===0 ? .6 : 0)}
 const other={...target,pcm:target.pcm.slice()}
 app.load(target)
 app.prime(target)
 app.prime(other)
 return {app,target,other}
}
test('Start fresh resets only this song’s search evidence before the next scan starts',()=>{
 const {app,target,other}=fixture()
 let ready=false
 const worker=app.run(true,()=>{
  ready=true
  assert.equal(app.current().target.pcm,target.pcm)
  assert.equal(app.current().credits,undefined)
  assert.ok(app.has(target).every(v=>!v))
  assert.ok(app.has(other).every(Boolean))
 })
 assert.ok(app.has(target).every(Boolean))
 worker.flush()
 assert.ok(ready)
})
test('Canceling a fresh analysis keeps prior results, as does an ordinary recheck',()=>{
 const {app,target}=fixture()
 const prior=app.current()
 const worker=app.run(true,()=>assert.fail('Canceled job completed'))
 app.cancel()
 worker.flush()
 assert.equal(app.current(),prior)
 assert.ok(app.has(target).every(Boolean))
 app.run(false,()=>{}).flush()
 assert.notEqual(app.current(),prior)
 assert.equal(app.current().credits,prior.credits)
 assert.ok(app.has(target).every(Boolean))
})
