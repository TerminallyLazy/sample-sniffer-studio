import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes as strip} from 'node:module'

const src=name=>readFileSync(new URL('../src/'+name+'.ts',import.meta.url),'utf8')
const shared=strip(src('state').split('const id=')[0])
const {stemToolState,recordingEvidence}=Function([
 shared,strip(src('sourceDesk')),strip(src('recordingEvidence')),strip(src('soundTools')),
 strip(src('recordingCatalog').match(/function underCue[\s\S]*?\n}/)[0]),
 'const p={},icons={},catalogChanges=()=>null;return {stemToolState,recordingEvidence}'
].join('\n'))()

test('Existing preferences gain the second pass, and switching it off survives a reload',()=>{
 const source=src('investigate')
 const load=Function('localStorage','const syncWorkspaceControls=()=>{};'+
  strip(source.slice(source.indexOf('const investigationLimits='),source.indexOf('function analysisLimitField(')))+
  '\nreturn {analysisDefaults,saveAnalysisDefaults}')
 const settings=new Map([['sniffer.search.v1','{"credits":false,"limitMinutes":10}']])
 const storage={getItem:k=>settings.get(k),setItem:(k,v)=>settings.set(k,v)}
 const {analysisDefaults,saveAnalysisDefaults}=load(storage)
 assert.equal(analysisDefaults.stemFission,true)
 analysisDefaults.stemFission=false
 saveAnalysisDefaults(analysisDefaults.credits,analysisDefaults.limitMinutes)
 assert.deepEqual(load(storage).analysisDefaults,analysisDefaults)
 assert.equal(analysisDefaults.credits,false)
 assert.equal(analysisDefaults.limitMinutes,10)
 settings.set('sniffer.search.v1','{"stemFission":"false"}')
 assert.equal(load(storage).analysisDefaults.stemFission,true)
})

test('Mac setup and hardware status work with an offline, older or current helper',()=>{
 assert.match(stemToolState(null,true),/Offline/)
 assert.match(stemToolState({companion:27},true),/Update helper.*Connect-Sample-Sniffer.zip/)
 const data={companion:28,stemFission:{model:'v1-Small',ready:false}}
 assert.match(stemToolState(data,true),/Set Up Stem Fission.command.*Get Mac helper/)
 assert.doesNotMatch(stemToolState(data,false),/href=/)
 Object.assign(data.stemFission,{ready:true,device:'mps'})
 assert.match(stemToolState(data,true),/v1-Small · GPU/)
 Object.assign(data.stemFission,{active:true,device:'cpu'})
 assert.match(stemToolState(data,false),/Running · CPU/)
})

const target={pcm:new Float32Array(44100*4)}
const report={status:'complete',coveredVideos:0,titlesOnly:0,archivePrints:1,searched:1,available:1,candidates:[]}
const pass={status:'complete',searched:1,layers:['instrumental','vocals'],added:0,cues:0}
test('Sound evidence keeps an empty or interrupted second pass distinct from a missed sample',()=>{
 const render=stemFission=>recordingEvidence({...report,stemFission},target)
 assert.match(render(pass),/Stem Fission · No new leads/)
 assert.match(render({status:'disabled'}),/Stem Fission · Off/)
 assert.match(render({status:'unavailable',problem:'<setup>'}),/Stem Fission · Unavailable[\s\S]*&lt;setup&gt;/)
 assert.match(render({...pass,status:'partial',added:1}),/Stem Fission · Incomplete · 1 new lead/)
 assert.doesNotMatch(render(undefined),/Stem Fission/)
})

test('A stem lead compares against the original and retains the detector layer, clock and method',()=>{
 const cue={stem:'instrumental',layer:'sustained',start:1,end:3,sourceStart:4,sourceEnd:6,rate:1,pitch:0,frames:12,difference:1}
 const hit={title:'Record',artist:'Artist',videos:[],page:'',seconds:50,fingerprintSeconds:45}
 const render=cue=>recordingEvidence({...report,stemFission:{...pass,cues:1},candidates:[{...hit,cues:[cue]}]},target)
 const html=render(cue)
 assert.match(html,/Stem Fission · 1 new passage/)
 assert.match(html,/>Mix</)
 assert.match(html,/data-audition-stem="instrumental".*Backing/)
 assert.match(html,/Vocals reduced<\/b> · 12 aligned frames/)
 assert.match(html,/Transient peaks reduced/)
 assert.match(html,/00:04\.0 – 00:06\.0/)
 assert.doesNotMatch(html,/In Trace|undefined/)
 assert.match(render({...cue,stem:'vocals'}),/data-audition-stem="vocals".*Vocals/)
 assert.doesNotMatch(render({...cue,stem:'unknown'}),/data-audition-stem=/)
 const unavailable=recordingEvidence({...report,stemFission:{status:'disabled'},candidates:[{...hit,cues:[cue]}]},target)
 assert.match(unavailable,/Vocals reduced/)
 assert.doesNotMatch(unavailable,/data-audition-stem=/)
})

test('Switching back to the mix cancels a pending stem audition, including a late result',async()=>{
 const makeButton=dataset=>({
  dataset:{recording:'0',soundCue:'0',...dataset},isConnected:true,
  setAttribute(k,v){this[k]=v},removeAttribute(k){delete this[k]}
 })
 const mix=makeButton({}),stem=makeButton({auditionStem:'instrumental'})
 const dialog=new EventTarget()
 dialog.open=true
 dialog.querySelectorAll=selector=>selector==='[data-sound-cue]'?[mix,stem]:[]
 const calls=[],heard=[]
 const hearStemLayer=(target,catalog,layer,first,last,signal)=>new Promise(resolve=>{
  calls.push({layer,first,last,signal,resolve})
 })
 const bind=Function('target','dialog','heard','hearStemLayer',[
  shared,strip(src('research').slice(src('research').indexOf('function bindResearchPanels('))),
  `const p={target},document={getElementById:()=>null},getSourceLinks=()=>[],orderSoundPairs=()=>[],audio=()=>{}
   let sniffSound
   const hearSniff=pcm=>{heard.push(pcm);sniffSound=new EventTarget()},stopSniff=()=>{sniffSound=null}
   return bindResearchPanels`
 ].join('\n'))(target,dialog,heard,hearStemLayer)
 const catalog={candidates:[{cues:[{start:0,end:4,stem:'instrumental'}]}]}
 bind({pairs:[],catalog})
 const pending=stem.onclick()
 assert.equal(stem['aria-busy'],'true')
 await mix.onclick()
 assert(calls[0].signal.aborted)
 calls[0].resolve(new Float32Array(target.pcm.length))
 await pending
 assert.equal(heard.length,1)
 assert.equal(heard[0].buffer,target.pcm.buffer)
 const play=stem.onclick(),preview=new Float32Array(target.pcm.length)
 assert.deepEqual([calls[1].layer,calls[1].first,calls[1].last],['instrumental',0,target.pcm.length])
 calls[1].resolve(preview)
 await play
 assert.equal(heard[1],preview)
 assert.equal(stem['aria-pressed'],'true')
 dialog.dispatchEvent(new Event('close'))
 assert.equal(stem['aria-pressed'],'false')
})
