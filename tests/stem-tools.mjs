import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes as strip} from 'node:module'
import {checkTool} from '../bridge/tools.mjs'
import {makeNoise} from './signals.js'

const source=file=>readFileSync(new URL('../src/'+file,import.meta.url),'utf8')
const layers=['instrumental','vocals']
const controls=Function('hearStemLayer','studioChart','analysisDefaults',[
 source('dsp.js'),source('forensics.js'),
 strip(source('state.ts').match(/^const frame=.*$/m)[0]),
 strip(source('agent.ts').match(/^const toB64=.*$/m)[0]),
 strip(source('recordingCatalog.ts').match(/function underCue\(cue\)[\s\S]*?\n}/)[0]),
 strip(source('sourceActivity.ts')),strip(source('soundTools.ts')),
 'const trackClues=new WeakMap(),titleLibrary={active:()=>null},publicJukebox={enabled:true}',
 'const soundCatalog={select:()=>({coverage:{available:41}})},catalogChanges=()=>({changed:false})',
 'return {trackClues,listenToLayer,inspectSoundEvidence,encodeWav}'
].join('\n'))

function setup(hear,chart){
 const options={stemFission:true},api=controls(hear,chart,options)
 const project={target:{pcm:makeNoise()(2)}},run={clues:{ready:true}}
 const pass={status:'complete',model:'v1-Small',device:'mps',layers,searched:41,added:1,cues:2,seconds:2}
 const report={status:'complete',searched:41,landmarkSearched:3,stemFission:pass,candidates:[]}
 api.trackClues.set(project.target.pcm,{catalog:report,pairs:[]})
 const inspect=(view,fields={})=>api.inspectSoundEvidence(project,run,{view,...fields})
 const listen=(layer,signal=new AbortController().signal)=>
  api.listenToLayer(project,run,{layer,start:.25,duration:.5},signal,()=>true)
 return {api,project,run,pass,report,options,inspect,listen}
}

test('Stem layer previews require a bounded song interval and a live investigation',()=>{
 for(const layer of layers){
  const input={layer,start:.25,duration:12}
  checkTool('listen_layer',input,true)
  assert.throws(()=>checkTool('listen_layer',input,false))
  for(const wrong of [{layer},{...input,start:-1},{...input,duration:12.001},{...input,duration:0},
    {...input,layer:'drums'},{...input,cue:0},{...input,asset:'reference'}])
   assert.throws(()=>checkTool('listen_layer',wrong,true))
 }
 for(const view of ['leads','cues'])checkTool('inspect_sound',{view,filter:'stems',...(view==='cues'&&{recording:1})},true)
 for(const view of ['catalog','overview','coverage','playlists'])
  assert.throws(()=>checkTool('inspect_sound',{view,filter:'stems'},true))
})

test('Astra can inspect stem leads across source clocks without doubling counts or sharing samples',()=>{
 const {pass,report,inspect,run}=setup()
 const plain={start:.1,end:.2,layer:'mix',sourceStart:4}
 const vocal={...plain,stem:'vocals',start:.25,end:.75,sourceStart:11}
 const backing={...plain,stem:'instrumental',start:1,end:1.5,sourceStart:52}
 const row={print:32,artist:'A',title:'A',videos:[],cues:[plain]}
 report.candidates=[row,{...row,print:42,cues:[plain,{...vocal,archiveObservation:backing},{...plain,agreement:{observation:vocal}}]}]
 report.stemFission={...pass,pcm:new Float32Array([1]),path:'private'}
 const summary=inspect('overview')
 assert.deepEqual(summary.stemFission,pass)
 assert.equal(summary.actualChecks,41)
 assert.equal(summary.landmarkSearched,3)
 assert.equal(summary.recordings,2)
 assert.deepEqual(inspect('checks').stemFission,pass)
 const hits=inspect('leads',{filter:'stems'})
 assert.equal(hits.total,1)
 assert.equal(hits.rows[0].recording,1)
 assert.equal(hits.rows[0].placements,2)
 assert.deepEqual(hits.rows[0].stems,['vocals','instrumental'])
 const selections=inspect('cues',{recording:1,filter:'stems'})
 assert.deepEqual(selections.rows.map(c=>c.cue),[1,2])
 const [first,last]=selections.rows
 assert.equal(first.sourceStart,11)
 assert.equal(first.archiveObservation.sourceStart,52)
 assert.deepEqual(first.hearStems,[{layer:'vocals',start:.25,duration:.5},{layer:'instrumental',start:1,duration:.5}])
 assert.deepEqual(last.hearStems,[first.hearStems[0]])
 for(const params of first.hearStems)checkTool('listen_layer',params,true)
 for(const data of [summary,hits,selections])assert.doesNotMatch(JSON.stringify(data),/pcm|private/)
 run.clues.ready=false
 assert(!inspect('overview').stemFission)
})

test('Both Stem Fission previews preserve the original mix as WAV 1 and chart the same part of WAV 2',async()=>{
 const noise=makeNoise(),pcm={vocals:noise(2),instrumental:noise(2)}
 let selected
 const {api,project,report,listen}=setup((target,catalog,layer,first,last,signal)=>{
  assert.equal(target,project.target)
  assert.equal(catalog,report)
  assert(!signal.aborted)
  return pcm[layer].subarray(first,last)
 },(part,start)=>{selected={part,start}})
 const clip=source=>source.subarray(11025,33075)
 const wav=source=>Buffer.from(api.encodeWav(clip(source))).toString('base64')
 const original=wav(project.target.pcm)
 for(const layer of layers){
  const data=await listen(layer)
  assert.deepEqual(data.audio,[original,wav(pcm[layer])])
  assert.deepEqual(data.comparisons.map(c=>[c.wav,c.start,c.end]),[[1,.25,.75],[2,.25,.75]])
  assert.deepEqual(selected,{part:clip(pcm[layer]),start:.25})
  assert.doesNotMatch(JSON.stringify(data.comparisons),/pcm/)
 }
})

test('No layer audio returns on a disabled, canceled, stale or incomplete check',async()=>{
 let calls=0,change
 const {pass,project,options,listen}=setup(()=>{
  calls++
  if(change)project.target={pcm:makeNoise()(2)}
  return new Float32Array(2)
 })
 options.stemFission=false
 await assert.rejects(listen('vocals'),/unavailable/)
 options.stemFission=true
 for(const status of ['disabled','unavailable','skipped','error']){
  pass.status=status
  await assert.rejects(listen('vocals'),/unavailable/)
 }
 pass.status='partial'
 pass.layers=['instrumental']
 await assert.rejects(listen('vocals'),/unavailable/)
 await assert.rejects(listen('instrumental',AbortSignal.abort()),{name:'AbortError'})
 assert.equal(calls,0)
 await assert.rejects(listen('instrumental'),/Incomplete/)
 change=true
 await assert.rejects(listen('instrumental'),/changed/)
 assert.equal(calls,2)
})
