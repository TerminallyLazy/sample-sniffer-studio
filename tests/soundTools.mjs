import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
import {gzipSync} from 'node:zlib'
import {credits} from '../bridge/credit-directory.mjs'
import {checkTool,tools,investigationTools} from '../bridge/tools.mjs'
import {transferCommandZip} from '../scripts/transfer-download.mjs'
import {transferStudioPage} from '../tools/transfer-studio/build.mjs'
import {makeNoise} from './signals.js'
const text=path=>readFileSync(new URL('../src/'+path,import.meta.url),'utf8')
const access=stripTypeScriptTypes(text('soundTools.ts'))
const requestedSoundExport=Function(access+'\nreturn requestedSoundExport')()

test('Only the active investigation has sound tools with typed, bounded inputs',()=>{
 const examples=[
  ['inspect_sound',{view:'overview'}],
  ['inspect_sound',{view:'cues',recording:0,offset:12}],
  ['inspect_sound',{view:'archive',query:'jazz'}],
  ['inspect_sound',{view:'archive',filter:'peaks'}],
  ['inspect_sound',{view:'collections'}],
  ['inspect_sound',{view:'coverage',list:'@soulhawk',channel:'Soulhawk',query:'Singing',offset:24}],
  ...['all','full','peaks','near','partial','title','other','upload','recording','missing','excluded'].map(filter=>['inspect_sound',{view:'coverage',filter}]),
  ...['all','peaks','both'].flatMap(filter=>[
   ['inspect_sound',{view:'leads',filter}],['inspect_sound',{view:'cues',recording:2,filter}]]),
  ['inspect_sound',{view:'playlists',list:'@soulhawk',filter:'title'}],
  ['inspect_sound',{view:'playlists',list:'@Soulhawk',filter:'full'}],
  ['inspect_sound',{view:'playlists',list:'@soulhawk',filter:'peaks'}],
  ['inspect_sound',{view:'repeats',filter:'gaps'}],
  ...['all','whole','part','second'].map(filter=>['inspect_sound',{view:'catalog',filter}]),
  ...['all','lookup','sound'].map(filter=>['inspect_sound',{view:'directory',filter}]),
  ['inspect_sound',{view:'guide',query:'monitor'}],
  ['listen_layer',{layer:'side',start:193,duration:12}],
  ['listen_layer',{layer:'left',start:0,duration:.65}],
  ['listen_layer',{layer:'right',start:75,duration:2}],
  ['listen_layer',{layer:'under',recording:0,cue:6}],
  ['listen_layer',{layer:'repeat',pair:27}],
  ['search_by_sound',{start:215.8,duration:.5}],
  ['find_fingerprint',{videoId:'kpWIar7Rhz8',revision:'current'}],
  ['update_sound_search',{revision:'current'}],
  ['export_sound_map',{revision:'current',scope:'selection'}],
  ['export_sound_map',{revision:'current',scope:'request',filter:'missing',list:'@soulhawk',channel:'Soulhawk',query:'Unknown'}],
  ['export_sound_map',{revision:'current',scope:'archive_tool'}],
  ['export_sound_map',{revision:'current',scope:'command_tool'}],
  ['export_sound_map',{revision:'current',scope:'passages'}]
 ]
 for(const [tool,args] of examples){
  assert.equal(investigationTools.filter(t=>t.name===tool).length,1)
  assert(!tools.some(t=>t.name===tool))
  assert.doesNotThrow(()=>checkTool(tool,args,true))
  assert.throws(()=>checkTool(tool,args,false))
  assert.throws(()=>checkTool(tool,{...args,file:'private.wav'},true))
 }
 assert.equal(investigationTools.find(t=>t.name==='find_fingerprint').annotations.openWorldHint,true)
 assert.equal(investigationTools.find(t=>t.name==='inspect_sound').annotations.readOnlyHint,true)
 for(const [tool,args] of [
  ['inspect_sound',{view:'cues'}],
  ['inspect_sound',{view:'leads',recording:2}],
  ['inspect_sound',{view:'checks',query:'a'}],
  ['inspect_sound',{view:'guide',list:'@soulhawk'}],
  ['inspect_sound',{view:'coverage',channel:' '}],
  ['inspect_sound',{view:'coverage',filter:'lookup'}],
  ['inspect_sound',{view:'coverage',filter:'sound'}],
  ['inspect_sound',{view:'coverage',filter:'both'}],
  ['inspect_sound',{view:'leads',filter:'missing'}],
  ['inspect_sound',{view:'cues',recording:1,filter:'full'}],
  ['inspect_sound',{view:'archive',filter:'title'}],
  ['inspect_sound',{view:'playlists',filter:'gaps'}],
  ['inspect_sound',{view:'repeats',filter:'sound'}],
  ['inspect_sound',{view:'playlists',filter:'part'}],
  ['inspect_sound',{view:'catalog',filter:'lookup'}],
  ['inspect_sound',{view:'directory',filter:'second'}],
  ['inspect_sound',{view:'tools',filter:'all'}],
  ['listen_layer',{layer:'repeat',pair:-1}],
  ['listen_layer',{layer:'under',recording:0}],
  ['listen_layer',{layer:'under',recording:0,cue:1,duration:2}],
  ['listen_layer',{layer:'side',start:0,duration:12.01}],
  ['listen_layer',{layer:'left',asset:'ref',start:0,duration:4}],
  ['listen_layer',{layer:'repeat',pair:0,recording:1}],
  ['search_by_sound',{start:0,duration:.49}],
  ['search_by_sound',{start:0,duration:45}],
  ['find_fingerprint',{videoId:'query/title',revision:'current'}],
  ['find_fingerprint',{videoId:'kpWIar7Rhz8',title:'user data',revision:'current'}],
  ['export_sound_map',{scope:'selection'}],
  ['export_sound_map',{revision:'current',scope:'audio'}],
  ['export_sound_map',{revision:'current',scope:'selection',filter:'all'}],
  ['export_sound_map',{revision:'current',scope:'passages',channel:'Soulhawk'}],
  ['export_sound_map',{revision:'current',scope:'passages',query:'title'}],
  ['export_sound_map',{revision:'current',scope:'passages',list:'@soulhawk'}],
  ['export_sound_map',{revision:'current',scope:'request',filter:'excluded'}],
  ['export_sound_map',{revision:'current',scope:'request',offset:24}],
  ['export_sound_map',{revision:'current',scope:'request',email:'test@example.org'}],
  ['export_sound_map',{revision:'current',scope:'archive_tool',list:'@soulhawk'}],
  ['export_sound_map',{revision:'current',scope:'command_tool',filter:'missing'}],
  ['export_sound_map',{revision:'current',scope:'command_tool',run:true}],
  ['update_sound_search',{revision:'current',web:true}]
 ])assert.throws(()=>checkTool(tool,args,true))
})

test('Catalog and directory filters precede paging and only returned lookup IDs are actionable',async()=>{
 const rows=JSON.parse(text('assets/fingerprints.json')).records
 const checked=new Set()
 const scope={rows,coverage:{}},project={target:{}},run={lookup:true}
 const creditData={gzip:gzipSync(JSON.stringify(credits)).toString('base64'),records:credits.reduce((n,[,list])=>n+list.length,0)}
 const scripts=['collectionIndex','sourceActivity','creditLibrary'].map(f=>stripTypeScriptTypes(text(f+'.ts')))
 const load=Function('soundCatalog','creditData',[
  'const titleLibrary={active:()=>null},publicJukebox={enabled:false}',
  ...scripts,stripTypeScriptTypes(text('recordingCatalog.ts').split('function readSignaturePack(')[0]),access,
  'return {inspectSoundEvidence,inspectDirectory,partialSignature,signaturePage}'
 ].join('\n'))
 const api=load({select:()=>scope,recentlyChecked:id=>checked.has(id)},creditData)
 const catalog=args=>api.inspectSoundEvidence(project,run,{view:'catalog',...args})
 assert.deepEqual(catalog({filter:'all'}),catalog({}))
 for(const filter of ['whole','part','second']){
  const expected=new Set(rows.filter(r=>filter==='second'?r.alternate:api.partialSignature(r)===(filter==='part')).map(api.signaturePage))
  let offset=0
  do{
   const page=catalog({filter,offset})
   assert.equal(page.total,expected.size+offset)
   for(const row of page.rows)assert(expected.delete(row.fingerprint))
   offset=page.nextOffset
  }while(offset!==null)
  assert.equal(expected.size,0)
 }
 const directory=(args,session=run)=>api.inspectDirectory(project,session,args,()=>true)
 const indexed=await directory({filter:'sound'})
 assert(indexed.total>0&&indexed.rows.every(r=>r.fingerprint&&!r.recordingId))
 const first=await directory({filter:'lookup'})
 assert(first.nextOffset>0&&first.rows.every(r=>r.recordingId===r.mbid&&!r.fingerprint))
 assert.deepEqual([...run.directoryRows],first.rows.map(row=>row.mbid))
 const offline={},more=await directory({filter:'lookup',offset:first.nextOffset},offline)
 assert(more.rows.length>0&&more.rows.every(r=>!r.recordingId&&!run.directoryRows.has(r.mbid)))
 assert(!offline.directoryRows)
 const query=more.rows[0].mbid
 checked.add('mb:'+query)
 assert.equal((await directory({query,filter:'lookup'})).total,0)
 assert.equal((await directory({query})).rows[0].mbid,query)
 assert(!run.directoryRows.has(query))
})

test('Downloads require an explicit producer request for the right map',()=>{
 for(const direction of ['','https://youtu.be/kpWIar7Rhz8?export=map','Trace all samples',
  'Save a WAV','Export my mix','What does export do?','How do I export the selection map?',
  'Do not export the JSON map','Find the sample without saving a map','Never download a map',
  'I don’t want to save the selection map.','Show me how to export the map.']){
   assert(!requestedSoundExport(direction,'selection'),direction)
   assert(!requestedSoundExport(direction,'passages'),direction)
   assert(!requestedSoundExport(direction,'request'),direction)
 }
 for(const direction of ['Export a selection map as JSON','Listen, then download the selected window map.']){
  assert(requestedSoundExport(direction,'selection'))
  assert(!requestedSoundExport(direction,'passages'))
  assert(!requestedSoundExport(direction,'request'))
 }
 for(const direction of ['Save the whole passage map as JSON','Please export the map']){
  assert(requestedSoundExport(direction,'passages'))
  assert(!requestedSoundExport(direction,'selection'))
  assert(!requestedSoundExport(direction,'request'))
 }
 for(const direction of ['Export the recording request as JSON','Download a fingerprint request for Soulhawk','Save the request file','Download the archive manifest','Save request','Save the request for my playlist']){
  assert(requestedSoundExport(direction,'request'),direction)
  assert(!requestedSoundExport(direction,'selection'))
  assert(!requestedSoundExport(direction,'passages'))
 }
 for(const direction of ['Download the recordings','Find missing recordings','How do I save a request file?','Can I save a request file?',
  'Do not export an archive request','Save these credits','https://example.org/download/archive-request','Export a map for my request']){
  assert(!requestedSoundExport(direction,'request'),direction)
 }
})

test('Astra requests each explicitly named offline tool once without reading project data',async()=>{
 const names={archive_tool:'Sample Sniffer Archive.html',command_tool:'Sample Sniffer Archive CLI.zip'}
 const downloads=[],studio=Buffer.from(transferStudioPage()),command=transferCommandZip()
 const invoke=Function('archiveStudioBase64','archiveCommandBase64','download',
  stripTypeScriptTypes(text('catalogSync.ts'))+'\n'+access+'\nreturn exportCoverageRequest')(
   studio.toString('base64'),command.toString('base64'),(blob,filename)=>downloads.push({blob,filename}))
 for(const direction of ['Search an archive','Save request','Export my map as JSON','Download the archive',
  'Explain how to download the command-line tool','Do not save the Archive tool','https://example.org/Download/Archive-Tool'])
  for(const scope of Object.keys(names))assert.throws(()=>invoke(null,{direction},{scope}),/explicit/,direction)
 const run={downloads:new Set(),direction:'Save request and Archive tool'}
 assert(requestedSoundExport(run.direction,'request'))
 assert.throws(()=>invoke(null,run,{scope:'command_tool'}),/explicit/)
 const html=invoke(null,run,{scope:'archive_tool'})
 assert(html.downloadRequested&&html.filename===names.archive_tool)
 assert.throws(()=>invoke(null,run,{scope:'archive_tool'}),/previous/)
 run.direction='Download the command-line archive tool'
 assert(!requestedSoundExport(run.direction,'archive_tool'))
 const cli=invoke(null,run,{scope:'command_tool'})
 assert(cli.downloadRequested&&cli.filename===names.command_tool)
 assert.throws(()=>invoke(null,run,{scope:'command_tool'}),/previous/)
 assert.deepEqual(downloads.map(item=>item.filename),Object.values(names))
 assert.deepEqual(downloads.map(item=>item.blob.type),['text/html','application/zip'])
 assert.deepEqual(Buffer.from(await downloads[0].blob.arrayBuffer()),studio)
 assert.deepEqual(Buffer.from(await downloads[1].blob.arrayBuffer()),command)
})

test('Astra can inspect every enabled video and request the same filtered set without audio',async()=>{
 const groups=JSON.parse(text('assets/collections.json')),pack=JSON.parse(text('assets/fingerprints.json'))
 const scripts=[readFileSync(new URL('../bridge/signature-titles.mjs',import.meta.url),'utf8').replace(/^export /gm,''),
  stripTypeScriptTypes(text('collectionIndex.ts')),stripTypeScriptTypes(text('recordingCatalog.ts').split('const soundCatalog=')[0]),
  stripTypeScriptTypes(text('transferDesk.ts')),access]
 const requests=[]
 const load=Function('groups','pack','download',[...scripts,
  'const index=indexTitleGroups(groups),current=selectSignatures(index,[pack])',
  'const titleLibrary={active:()=>index,groups:new Map(groups.map(g=>[g.key,g])),disabled:new Set()},publicJukebox={enabled:false}',
  'const soundCatalog={select:(idx,id)=>id?selectSignatures(idx,[pack],id):current}',
  'return {index,inspectSoundEvidence,exportCoverageRequest}'
 ].join('\n'))
 const {index,inspectSoundEvidence,exportCoverageRequest}=load(groups,pack,(blob,filename)=>requests.push({blob,filename}))
 const run={downloads:new Set(),direction:'Export a recording request as JSON for Soulhawk'}
 const project={target:{}}
 const inspect=args=>inspectSoundEvidence(project,run,{view:'coverage',...args})
 const shelf={available:true,added:0,unchanged:0,skipped:1,message:'1 catalog skipped.'}
 run.shelf={...shelf,path:'private',items:['private']}
 assert.deepEqual(inspect({}).shelf,shelf)
 assert.deepEqual(inspectSoundEvidence(project,run,{view:'overview'}).shelf,shelf)
 const seen=new Set()
 let offset=0
 do{
  const page=inspect({offset})
  assert.deepEqual(page.summary,page.active)
  assert.equal(page.total,index.videos.size)
  assert.equal(page.total,1464)
  assert.equal(page.summary.full,0)
  assert.equal(page.summary.videos,page.summary.nearLength+page.summary.partial+page.summary.titlesOnly)
  assert(page.rows.length>0&&page.rows.length<=24)
  for(const row of page.rows){
   assert(index.videos.has(row.video)&&!seen.has(row.video))
   seen.add(row.video)
   assert(!('signature' in row)&&!('pcm' in row)&&!('landmarks' in row))
  }
  offset=page.nextOffset
 }while(offset!==null)
 assert.deepEqual(seen,new Set(index.videos.keys()))
 assert.equal(inspect({filter:'missing'}).total,index.videos.size)
 assert.equal(inspect({filter:'full'}).total,0)
 assert.equal(inspect({filter:'peaks'}).total,0)
 assert.equal(inspect({filter:'near'}).total,inspect({}).summary.nearLength)
 const assigned=groups.find(g=>g.key==='@soulhawk')
 const playlistIds=new Set(assigned.lists.flatMap(l=>l.rows.map(v=>v.id)))
 assert.equal(inspect({list:'@Soulhawk'}).total,playlistIds.size)
 const local=inspectSoundEvidence(project,run,{view:'collections',query:'Soulhawk'}).rows.find(row=>row.list===assigned.key)
 assert.equal(local.videos,playlistIds.size)
 assert.equal(local.full,0)
 assert.equal(local.withLandmarks,0)
 assert.throws(()=>inspectSoundEvidence(project,run,{view:'playlists'}),/Find original recordings/)
 const row=inspect({list:'@soulhawk',filter:'title'}).rows[0]
 assert.equal(inspect({query:row.video}).rows[0].video,row.video)
 project.target.youtube={id:row.video}
 assert.equal(inspect({query:row.video}).rows[0].status,'excluded')
 assert.equal(inspect({query:row.video,filter:'missing'}).total,0)
 const filter={scope:'request',channel:'Soulhawk'}
 const all=inspect(filter)
 assert.equal(all.summary.excluded,1)
 assert.equal(all.summary.videos,[...index.videos.values()].filter(x=>x.row.channel==='Soulhawk').length)
 assert.throws(()=>exportCoverageRequest(project,{...run,direction:'Export my passage map as JSON'},filter),/explicit/)
 assert.throws(()=>exportCoverageRequest(project,run,{...filter,filter:'full'}),/No videos/)
 assert.equal(requests.length,0)
 const result=exportCoverageRequest(project,run,filter)
 assert(result.downloadRequested)
 assert.equal(result.entries,all.total-all.summary.excluded)
 assert.equal(result.excluded,all.summary.excluded)
 assert.throws(()=>exportCoverageRequest(project,run,filter),/previous/)
 assert.equal(requests.length,1)
 const request=JSON.parse(await requests[0].blob.text())
 assert.equal(requests[0].filename,result.filename)
 assert.equal(request.format,'studio-request-1')
 assert.equal(request.entries.length,result.entries)
 assert(request.entries.every(e=>e.video!==row.video&&e.channel==='Soulhawk'&&
  Object.keys(e).every(key=>['artist','video','title','seconds','channel'].includes(key))))
})

const openIndex=Function('builtInSignatures','jukeboxSignatures','titleLibrary',[
 'const localStorage={getItem:()=>null}',
 ...['dsp','forensics','passageScan','recordingCodec','recordingScan','landmarks'].map(f=>text(f+'.js')),
 readFileSync(new URL('../bridge/signature-titles.mjs',import.meta.url),'utf8').replace(/^export /gm,''),
 stripTypeScriptTypes(text('research.ts').split('function saveSourceVideos')[0]),
 ...['collectionIndex','jukebox','recordingCatalog','transferPack','transferDesk','landmarkPass','sourceActivity'].map(f=>stripTypeScriptTypes(text(f+'.ts'))),
 access,'const trackClues=new WeakMap()',
 'return {trackClues,publicJukebox,soundCatalog,indexTitleGroups,inspectSoundEvidence,makeTransferRecord,readTransferPack,makeLandmarks,scanRecordingIndex,searchLandmarks,mergeLandmarkPass,recordingHits}'
].join('\n'))

test('Every enabled archive measurement is accessible without exposing its fingerprint',()=>{
 const archive=JSON.parse(text('assets/jukebox.json'))
 const index={videos:new Map()}
 const api=openIndex({records:[]},archive,{active:()=>index})
 for(const filter of ['all','peaks']){
  const expected=archive.transfers.filter(t=>filter==='all'||t.landmarks)
  const rows=[]
  let offset=0
  do{
   const r=api.inspectSoundEvidence({target:{}},{},{view:'archive',filter,offset})
   assert.equal(r.withLandmarks,archive.transfers.filter(t=>t.landmarks).length)
   assert.equal(r.total,expected.length)
   assert.equal(r.offset,offset)
   assert(r.rows.length<=12)
   assert(r.rows.every(row=>!('signature' in row)&&!('landmarks' in row)))
   rows.push(...r.rows)
   offset=r.nextOffset
  }while(offset!==null)
  assert.deepEqual(rows.map(row=>[row.print,row.hasLandmarks]),expected.map(t=>['jukebox-'+t.id,!!t.landmarks]))
 }
})

test('Astra can separate peak-only observations from dual matches and retain both clocks',()=>{
 const pack={records:[]},groups=new Map()
 const api=openIndex(pack,{records:[],transfers:[]},{active:()=>index,groups,disabled:new Set()})
 const wasm=new WebAssembly.Module(readFileSync(new URL('../src/assets/signatures.wasm',import.meta.url)))
 const engine=()=>new WebAssembly.Instance(wasm).exports
 const hz=11025,seconds=22,video='Control0000',title='Control'
 const source=Int16Array.from(makeNoise()(seconds/4),v=>v*32767)
 const w=engine(),address=w.audio_buffer(source.length)
 new Int16Array(w.memory.buffer,address,source.length).set(source)
 const frames=w.measure(hz),words=new Uint32Array(w.memory.buffer,w.measured_words(),frames)
 const landmarks=api.makeLandmarks(source,hz)
 const record=api.makeTransferRecord({title,artist:'Anonymous',version:'upload',video,seconds,words,landmarks})
 Object.assign(pack,api.readTransferPack({format:'studio-transfers-1',name:title,date:'2026-01-01',records:[record]}))
 groups.set('@controls',{key:'@controls',source:{channel:'@controls'},title,
  lists:[{id:'controls',title,owner:title,rows:[{id:video,title,seconds,channel:title}]}]})
 const index=api.indexTitleGroups([...groups.values()])
 const {rows,coverage}=api.soundCatalog.select(index)
 // A seven-second insertion at 0s followed by a one-second insertion at 10s.
 const pcm=Float32Array.from({length:44100*11},(_,i)=>i<7*44100?source[3*hz+(i>>2)]/32768:
  i>=10*44100?source[5*hz+(i>>2)]/32768:0)
 const primary=api.scanRecordingIndex(engine(),rows,pcm,[],()=>{})
 const peaks=api.searchLandmarks(pcm,44100,rows)
 const result=api.mergeLandmarkPass(primary,{...peaks,ids:[0]},rows,11)
 const candidates=api.recordingHits(result,rows,index)
 const catalog={...coverage,searched:result.searched,landmarkSearched:result.landmarkSearched,candidates,status:'complete'}
 api.trackClues.set(pcm,{catalog,pairs:[]})
 const inspect=(view,opts={})=>api.inspectSoundEvidence({target:{pcm}},{clues:{ready:true}},{view,...opts})
 const totals=inspect('overview')
 assert.equal(totals.actualChecks,1)
 assert.equal(totals.landmarkSearched,1)
 assert.equal(inspect('coverage',{filter:'peaks'}).summary.withLandmarks,1)
 for(const filter of ['full','peaks']){
  const result=api.inspectSoundEvidence({target:{pcm}},{lookup:true},{view:'playlists',list:'@Controls',filter,query:video})
  assert.equal(result.total,1)
  assert.equal(result.rows[0].contributor.video,video)
  assert.equal(result.rows[0].hasLandmarks,true)
 }
 const [hit]=inspect('leads',{filter:'peaks'}).rows
 assert(hit.landmark&&hit.landmarkSupport)
 assert.equal(hit.placements,2)
 const [both,solo]=inspect('cues',{recording:0,filter:'peaks'}).rows
 assert(both.landmarkSupport&&both.peaks>=25&&Number.isFinite(both.difference))
 assert(solo.landmark&&solo.peaks>=25&&!('difference' in solo)&&!('margin' in solo))
 assert(Math.abs(solo.start-10)<.15&&Math.abs(solo.sourceStart-15)<.15)
 assert.deepEqual(inspect('cues',{recording:0,filter:'both'}).rows,[both])
 assert(!JSON.stringify(inspect('cues',{recording:0})).includes(landmarks))

 // A separate archive measurement can be nested inside an older catalog cue.
 const [plain]=primary.groups[0].cues
 const combined={...plain,sourceStart:1,archiveObservation:{...both,archiveClock:true}}
 catalog.candidates=[{...candidates[0],cues:[plain]},{...candidates[0],cues:[plain,combined]}]
 const archive=inspect('leads',{filter:'both'})
 assert.equal(archive.total,1)
 assert.equal(archive.rows[0].recording,1)
 assert.equal(archive.rows[0].placements,1)
 const [observation]=inspect('cues',{filter:'both',recording:1}).rows
 assert.equal(observation.cue,1)
 assert.equal(observation.sourceStart,1)
 assert.equal(observation.archiveObservation.sourceStart,both.sourceStart)
 // Conflicting clocks can attract attention without inflating evidence.
 const conflict={...plain,alternateTiming:{...peaks.groups[0].cues[0],sourceStart:1}}
 catalog.candidates=[{...candidates[0],cues:[conflict]}]
 const [disputed]=inspect('leads',{filter:'peaks'}).rows
 assert.equal(disputed.placements,1)
 assert(disputed.conflictingTiming&&!disputed.landmarkSupport)
 assert.equal(inspect('leads',{filter:'both'}).total,0)
 const timing=inspect('cues',{filter:'peaks',recording:0})
 assert.equal(timing.rows[0].alternateTiming.sourceStart,1)
 assert.match(timing.scope,/alternateTiming.*verify/)
 const overlapping={...both,maskedPeaks:true}
 catalog.candidates=[{...candidates[0],cues:[overlapping]}]
 assert.equal(inspect('leads',{filter:'peaks'}).rows[0].maskedPeaks,true)
 assert.match(inspect('cues',{filter:'peaks',recording:0}).scope,/maskedPeaks.*different recording/)
 catalog.landmarkProblem='Peak search interrupted'
 assert.equal(inspect('overview').landmarkProblem,catalog.landmarkProblem)
 assert.equal(inspect('leads').landmarkProblem,catalog.landmarkProblem)
})

test('The offline Studio guide contains the exact Monitor audio control Astra can explain',()=>{
 const end=text('guide.ts').split('function guideDiagram(')[0]
 const items=Function(stripTypeScriptTypes(end)+'\nreturn studioGuide')()
 for(const item of items){
  for(const phrase of [item.name,item.title,item.intro,...item.steps.flat()])assert.equal(typeof phrase,'string')
  if(item.tip)assert.equal(typeof item.tip,'string')
 }
 const guide=Function('studioGuide',access+'\nreturn soundGuideEntries')(items)
 const all=guide(()=>true)
 assert(guide(text=>/monitor audio/i.test(text)).some(i=>i.name==='Monitor audio'))
 assert.equal(all.length,items.length)
 assert(!JSON.stringify(all).includes('<b>'))
 assert(all.find(i=>i.name==='Shortcuts').steps.some(([key])=>key==='?'))
 assert.match(items.find(i=>i.name==='Monitor audio').tip,/never opens the microphone/)
})
