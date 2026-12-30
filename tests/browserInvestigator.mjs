import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes as strip} from 'node:module'
const text=file=>readFileSync(new URL('../src/'+file,import.meta.url),'utf8')
const ts=file=>strip(text(file+'.ts'))
const context=Function('timecode','studioCount','browserModels','secs','requestedSoundExport',ts('investigator/run')+`
return {browserPassages,browserSubjects,browserToolAllowed,browserOfflineRequest,browserTrace,
 browserRows,browserListeningPlan,browserReport,investigateInBrowser}`)(
 n=>'t'+n,(n,s)=>n+' '+s+(n===1?'':'s'),{classify:async()=>[]},a=>a.seconds,()=>false)
const signal=new AbortController().signal
test('Browser tool plan separates two cues, spans, explicit selection and invalid times',()=>{
 const read=q=>context.browserPassages(q,[10,14],60)
 assert.deepEqual(read('Check the vocals at 0:12 and 00:48.5').times,[{start:12,duration:6},{start:48.5,duration:6}])
 assert.deepEqual(read('between 0:15 and 0:40').times,[{start:15,duration:12},{start:27,duration:12},{start:39,duration:1}])
 assert.deepEqual(read('listen to this passage').times,[{start:10,duration:4}])
 assert.deepEqual(read('at 1:15').times,[])
 assert.ok(read('at 1:15').problems.length)
 const topics=context.browserSubjects('Tell me the tempo and if anything overlaps. Listen under the voice.',[['speed',.62],['stereo',.28]])
 assert.deepEqual([...topics].sort(),['instrumental','layers','music','overlap','sources','speed'])
 assert(context.browserSubjects('Solo the vocal. Show the bass content.',[]).has('vocals'))
 assert(context.browserOfflineRequest("Don't fetch anything externally. Offline only."))
 assert(context.browserOfflineRequest('No archive lookups.'))
 assert(!context.browserOfflineRequest('Where does the lead recur?'))
})
test('Browser tools are restricted to measured analysis and explicitly scoped downloads',()=>{
 for(const key of ['import_youtube','acquire_audio','record_finding','control_studio','edit_clips','stage_chops','run_code','resolve_sources']){
  assert.equal(context.browserToolAllowed(key,{queries:['unsafe']}),false,key)
 }
 assert.equal(context.browserToolAllowed('resolve_sources',{revision:'x'}),true)
 assert.equal(context.browserToolAllowed('export_sound_map',{scope:'command_tool'}),false)
 assert.equal(context.browserToolAllowed('export_sound_map',{scope:'passages'}),true)
 assert.equal(context.browserToolAllowed('inspect_sound',{view:'leads'}),true)
 assert.equal(context.browserToolAllowed('inspect_sound',{view:'tools'}),false)
})
test('Follow every page of a source map, dropping media buffers and rejecting incomplete revisions',async()=>{
 const call=async(name,{offset})=>({ready:true,mapRevision:'r',passageCount:13,passages:offset?[[13]]:Array.from({length:12},(_,i)=>[i+1]),
  nextOffset:offset?null:12,audio:'not in report',chart:'not in report'})
 const report=await context.browserTrace(call,signal)
 assert.equal(report.passages.length,13)
 assert.equal(report.passages[12][0],13)
 assert.equal(report.audio,undefined)
 await assert.rejects(context.browserTrace(async(n,a)=>({...await call(n,a),mapRevision:String(a.offset)}),signal),/changed/)
 await assert.rejects(context.browserTrace(async(n,a)=>({...await call(n,a),nextOffset:0}),signal),/advancing/)
 await assert.rejects(context.browserTrace(async(n,a)=>({...await call(n,a),nextOffset:null}),signal),/Incomplete/)
 await assert.rejects(context.browserTrace(async()=>({ready:false,status:'Blocked'}),signal),/Blocked/)
 await assert.rejects(context.browserTrace(call,AbortSignal.abort()),/abort/i)
})
test('A complete investigation follows 14 leads, checks backing and stereo, and re-traces after a catalog match',async()=>{
 const row=[1,2,3,9,10,-1,0,1,'phase']
 const map={ready:true,mapRevision:'map',revision:'r',passageCount:1,passages:[row],
  matchedReferences:1,targetSeconds:10,mappedSeconds:1,sources:[{title:'Confirmed',passages:1,example:row}]}
 const list=Array.from({length:14},(_,i)=>({recording:i,artist:'Artist',title:'Lead '+i,first:2}))
 const seen=[],heard=[]
 let traces=0,lookups=0
 const run=async(name,args={})=>{
  assert.ok(context.browserToolAllowed(name,args),name)
  if(name==='inspect_studio')return {music:{bpm:100,key:'C'}}
  if(name==='trace_sources'){traces++;return map}
  if(name==='inspect_sound'){
   if(args.view==='overview')return {actualChecks:2067,scanStatus:'complete',originalLookup:true,stereo:true,stemFission:{status:'complete',layers:['instrumental'],device:'webgpu',added:1}}
   if(args.view==='leads')return {rows:list.slice(args.offset,args.offset+12),nextOffset:args.offset===0?12:null}
   if(args.view==='cues')seen.push(args.recording)
   return {rows:[]}
  }
  if(name==='resolve_sources'){
   assert.deepEqual(args,{revision:lookups?'r2':'r'})
   lookups++
   return {finished:lookups===2,revision:'r2',requiresMapReview:true,requests:2,checked:3,added:1}
  }
  if(name==='search_by_sound')return {windowCheck:{searched:2067,totalCandidates:1}}
  if(name==='listen_layer'){
   heard.push(args.layer)
   const spectrum={rmsDbfs:-19}
   return {comparisons:[{name:'Mix',start:1,end:7,spectrum},{name:args.layer,spectrum}]}
  }
  throw Error('Unexpected action '+name)
 }
 const output=await context.investigateInBrowser({target:{seconds:10},refs:[]},
  'Check the backing, stereo, tempo and speed at 0:01',run,signal,()=>{})
 assert.deepEqual(seen,list.map(x=>x.recording))
 assert.deepEqual(heard,['instrumental','left','right','side'])
 assert.equal(lookups,2)
 assert.equal(traces,2)
 assert.match(output,/Confirmed · t2 → t10 · 1× reverse/)
 assert.match(output,/1 matched recording · 1 passage/)
 assert.match(output,/14 unverified fingerprint leads/)
 assert.match(output,/Artist — Lead 13/)
 assert.match(output,/100 BPM/)
 assert.match(output,/3 checked by sound/)
})
test('The archive lookup can only use public titles from the bundled catalog',()=>{
 const query=Function(ts('discovery')+'\nreturn browserSourceQueries')()
 const source={print:71,mbid:'abc',acoustid:'def',artist:'Library',title:'Public title'}
 const row={...source,title:'local name',artist:'private data',cues:[{}]}
 assert.deepEqual(query([row,row],[source]),['Library Public title'])
 for(const diff of [{transfer:{}},{print:'custom'},{mbid:'wrong'},{possibleSameRecording:true},{cues:[]}]){
  assert.deepEqual(query([{...row,...diff}],[source]),[])
 }
})
test('Direct WAV decoder preserves channel order and boundaries and defers unsupported formats',()=>{
 const code=ts('files')
 const decode=Function(code.slice(code.indexOf('function readStudioWave'),code.indexOf('async function readFiles'))+'\nreturn readStudioWave')()
 const wav=Buffer.alloc(44+4410*6)
 wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8)
 wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(2,22)
 wav.writeUInt32LE(44100,24);wav.writeUInt32LE(44100*6,28);wav.writeUInt16LE(6,32);wav.writeUInt16LE(24,34)
 wav.write('data',36);wav.writeUInt32LE(wav.length-44,40)
 wav.writeIntLE(-8388608,44,3);wav.writeIntLE(4194304,47,3);wav.writeIntLE(-4194304,wav.length-3,3)
 const buffer=()=>wav.buffer.slice(wav.byteOffset,wav.byteOffset+wav.length)
 const audio=decode(buffer())
 assert.equal(audio.length,4410)
 assert.equal(audio.getChannelData(0)[0],-1)
 assert.equal(audio.getChannelData(1)[0],.5)
 assert.equal(audio.getChannelData(1).at(-1),-.5)
 assert.equal(decode(buffer().slice(0,-1)),undefined)
 wav.writeUInt32LE(48000,24)
 assert.equal(decode(buffer()),undefined)
})
