import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'

const ts=name=>stripTypeScriptTypes(readFileSync(new URL('../src/'+name+'.ts',import.meta.url),'utf8'))
function part(file,first,last){
 const text=ts(file)
 return text.slice(text.indexOf(first),text.indexOf(last,text.indexOf(first)))
}
// Exercise the real selector, preference handling and investigation lifecycle.
// The two investigator boundaries only record which one was called. There is
// no sharing API, network, real account or media in this harness.
const fixture=Function('host','saved','mac',`
 const location=host?{protocol:'https:',hostname:'studio.test'}:{protocol:'http:',hostname:'127.0.0.1'}
 const onReviewHost=host,analysisDefaults={stemFission:false,limitMinutes:0,autoSources:true}
 const storage=new Map(saved?[['sniffer.engine.v1',saved]]:[])
 const localStorage={getItem:key=>storage.get(key),setItem:(key,val)=>storage.set(key,val)}
 const calls=[],offers=[],findings=[],events=[],input={value:'',addEventListener(){},setAttribute(){},removeAttribute(){}}
 const elements=Object.fromEntries(['analysisEngine','analysisStem','analysisModelState','analysisRequestSize','analysisChatHint',
  'macOptions','browserScanOptions','analysisOnlineName','findAgent'].map(k=>[k,{...input}]))
 const $=id=>elements[id],request={...input,value:'Check this cue'},lookup={closest:()=>({})}
 const p={target:{pcm:new Float32Array(1),name:'Target'},refs:[],clips:[],slices:[]}
 const trackClues=new WeakMap(),clues={catalog:{status:'complete',searched:0,candidates:[]}}
 trackClues.set(p.target.pcm,clues)
 const busy=false,reviewSession=null,reviewBusy=false,story=false,page='studio',dialog={open:false}
 const saveInvestigationFinding=f=>findings.push(f),id=()=>1,linkCountText=()=>''
 const nothing=()=>{},investigationBar=nothing,agentStatus=nothing,sniffLog=nothing,indicateInvestigation=nothing
 const notify=addRunStep=>events.push(addRunStep),addRunStep=notify,syncSourceLinks=nothing
 let studioRun,problem,output='test report'
 const beginStudioRun=()=>{studioRun={mode:'running',model:studioBridge.browser?'Browser':'Codex'}}
 const endStudioRun=(mode,line,resume)=>{events.push(mode);Object.assign(studioRun,{mode,resume})}
 function offerChatReview(...args){offers.push(args);events.push('offer')}
 const task=async (...args)=>{calls.push(args);if(problem)throw problem;return output}
 const studioBridge={
  available:!host,codexAvailable:mac,codexRunning:false,get browser(){return useBrowserInvestigator()},
  runBrowser:(...args)=>task('browser',...args),runCodex:(...args)=>task('mac',...args)
 }
 ${ts('modelClient')}
 ${part('sourceLinks','function newLinkIndex','function stopIndex')}
 linkIndex=newLinkIndex(p)
 ${part('investigator/run','function browserOfflineRequest','function browserSubjects')}
 ${part('investigate','async function launchInvestigation','const investigationLimits')}
 function choose(value){
  const engine=elements.analysisEngine
  engine.value=studioBridge.browser?'browser':'codex'
  bindAnalysisEngine({linkedSong:false,syncLookup:nothing,lookup,request,onlineBox:{checked:true}})
  engine.value=value;engine.onchange()
 }
 const start=(chat=true,directions='Listen at 0:12',online=true)=>launchInvestigation(directions,online,false,null,false,0,true,chat)
 return {field:analysisEngineField,choose,start,calls,offers,findings,events,elements,storage,linkIndex,p,clues,
  get run(){return studioRun},get browser(){return studioBridge.browser},
  fail:e=>problem=e,output:value=>output=value,reset:()=>studioRun={mode:'idle'}}
`)
const setup=(host=true,saved='',mac=true)=>fixture(host,saved,mac)

test('Only the Site request selector offers ChatGPT and the default remains This browser',()=>{
 const a=setup()
 const select=a.field(true)
 assert.match(select,/browser" selected>This browser.*chat">Astra in ChatGPT.*codex">GPT-6\.3 Astra · Mac/)
 assert.match(select,/ChatGPT opens separately.*plugin enabled on your account/)
 assert.doesNotMatch(a.field(),/Astra in ChatGPT/)
 assert.doesNotMatch(setup(false).field(true),/Astra in ChatGPT/)
 assert.match(setup(true,'',false).field(true),/Astra in ChatGPT/)
 a.choose('chat')
 assert.equal(a.elements.analysisChatHint.hidden,false)
 assert.equal(a.elements.findAgent.textContent,'Analyze for ChatGPT')
 assert.equal(a.elements.browserScanOptions.hidden,false)
 assert.equal(a.elements.macOptions.hidden,true)
 assert.equal(a.storage.has('sniffer.engine.v1'),false)
 assert.deepEqual([a.calls,a.offers],[[],[]])
 a.choose('browser')
 assert.equal(a.elements.analysisChatHint.hidden,true)
 assert.equal(a.elements.findAgent.textContent,'Investigate')
})

test('A one-time ChatGPT request runs browser analysis first, waits for link settlement and restores Mac',async()=>{
 const a=setup(true,'codex')
 a.choose('chat')
 assert.equal(a.browser,false)
 assert.equal(a.elements.browserScanOptions.hidden,false)
 let finish
 a.linkIndex.pending=true
 a.linkIndex.done=new Promise(resolve=>finish=()=>{a.linkIndex.pending=false;resolve()})
 const pending=a.start()
 await new Promise(resolve=>setImmediate(resolve))
 assert.equal(a.run.mode,'finishing')
 assert.equal(a.browser,true)
 assert.equal(a.calls[0][0],'browser')
 assert.equal(a.calls[0][2].autoSources,true)
 assert.equal(a.findings[0].confidence,'Measurements')
 assert.deepEqual(a.offers,[])
 finish()
 await pending
 assert.deepEqual(a.offers,[['Listen at 0:12',true]])
 assert.deepEqual(a.events.slice(-2),['complete','offer'])
 assert.equal(a.browser,false)
 assert.equal(a.storage.get('sniffer.engine.v1'),'codex')
 await a.start(false)
 assert.equal(a.calls[1][0],'mac')
 assert.equal(a.offers.length,1)
})

test('Resume retains the requested handoff and respects offline input without silently sharing',async()=>{
 const a=setup(true,'codex')
 a.fail(Error('Temporary interruption'))
 await a.start(true,'Offline only')
 assert.deepEqual(a.offers,[])
 assert.equal(a.browser,false)
 a.fail(null)
 await a.run.resume()
 assert.deepEqual(a.calls.map(row=>row[0]),['browser','browser'])
 assert.deepEqual(a.offers,[['Offline only',false]])
 const b=setup()
 await b.start(false)
 assert.equal(b.calls[0][0],'browser')
 assert.deepEqual(b.offers,[])
 await b.start(true,'Check the mix',false)
 assert.deepEqual(b.offers,[['Check the mix',false]])
})

test('Stopped, failed, stale and incomplete investigations cannot prompt a live review',async()=>{
 for(const mutate of [
  a=>a.fail(Object.assign(Error('Stopped'),{code:'CANCELED'})),
  a=>a.output(''),a=>a.clues.catalog.status='error',a=>a.clues.error='Audio scan unavailable',
  a=>a.linkIndex.partial=true,a=>a.linkIndex.problem='Could not compare',a=>a.linkIndex.target=null
 ]){
  const a=setup()
  mutate(a)
  await a.start()
  assert.deepEqual(a.offers,[])
 }
 for(const change of [a=>a.run.mode='stopped',a=>a.reset(),a=>a.p.target.pcm=new Float32Array(1)]){
  const a=setup(true,'codex')
  const pending=a.start()
  change(a)
  await pending
  assert.deepEqual(a.offers,[])
  assert.equal(a.browser,false)
 }
 const local=setup(false)
 await local.start()
 assert.deepEqual([local.calls,local.offers],[[],[]])
})
