import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {test} from 'node:test'
import {mediaGuard} from '../bridge/perception.mjs'
import {checkTool} from '../bridge/tools.mjs'

function trial(autoSources=false){
 let spoken,printed
 const updates=[]
 const guard=mediaGuard({autoSources,signal:new AbortController().signal,notify:t=>updates.push(t),
    speak:async code=>{spoken=code;return 'spoken-wave'}})
 const ask=()=>guard.call('investigate_window',{asset:'target'},async code=>{
   printed=code
   return {audio:['track-wave'],chart:'target-chart',stills:[],asset:'target'}
 })
 const confirm=overrides=>guard.call('confirm_media',{sound:spoken,picture:printed,...overrides},()=>assert.fail('Studio must not receive either response'))
 return {guard,updates,ask,confirm,codes:()=>[spoken,printed]}
}
test('Astra receives distinct sound and chart checks with the target, never the answers as metadata',async()=>{
 const run=trial(),{guard}=run
 const result=await run.ask()
 const [sound,picture]=run.codes()
 assert.match(sound,/^[1-9]{4}$/)
 assert.match(picture,/^[1-9]{4}$/)
 assert.notEqual(sound,picture)
 assert(!JSON.stringify(result).includes(sound)&&!JSON.stringify(result).includes(picture))
 assert.deepEqual(result.audio,['track-wave','spoken-wave'])
 assert.equal(result.chart,'target-chart')
 assert.throws(()=>guard.finish(),/not verified/)
 assert((await run.confirm()).verified)
 assert.throws(()=>guard.finish(),/latest source map/)
 await guard.call('trace_sources',{},async()=>({ready:false}))
 assert.throws(()=>guard.finish(),/latest source map/)
 await guard.call('trace_sources',{},async()=>({ready:true}))
 guard.finish()
 assert.deepEqual(run.updates,['Checking audio and vision','Audio and vision verified'])
 const next=await guard.call('investigate_window',{asset:'target'},async code=>({audio:['music'],chart:'chart',code}))
 assert.deepEqual(next,{audio:['music'],chart:'chart',code:undefined})
 await guard.call('acquire_audio',{},async()=>({asset:'new'}))
 assert.throws(()=>guard.finish(),/latest source map/)
})
test('Only the recording request and offline tools are available for download during the first scan',async()=>{
 const {guard,ask,confirm}=trial()
 const request=scope=>guard.call('export_sound_map',{revision:'current',scope},async()=>({scope}))
 const offline=['request','archive_tool','command_tool']
 for(const scope of offline)await assert.rejects(request(scope),/confirm_media/)
 await ask();await confirm()
 for(const scope of offline)assert.equal((await request(scope)).scope,scope)
 for(const scope of ['selection','passages'])await assert.rejects(request(scope),/trace_sources/)
 assert.throws(()=>guard.finish(),/latest source map/)
 await guard.call('trace_sources',{},async()=>({ready:true}))
 guard.finish()
})
test('A partial, skipped or changed source map never satisfies the review',async()=>{
 const {guard,ask,confirm}=trial()
 await ask();await confirm()
 const page=(offset,mapRevision=1)=>guard.call('trace_sources',{offset},async()=>({
  mapRevision,ready:true,passageCount:231,nextOffset:offset===0?192:null}))
 assert.match((await page(192)).mapReview,/offset 0/)
 assert.throws(()=>guard.finish(),/latest source map/)
 assert.match((await page(0)).mapReview,/offset 192/)
 assert.throws(()=>guard.finish(),/latest source map/)
 await page(192);guard.finish()
 await page(0);guard.finish()
 await page(0,2);assert.throws(()=>guard.finish(),/latest source map/)
 await page(192,2);guard.finish()
 await assert.rejects(guard.call('investigate_window',{asset:'ref'},async()=>({audio:['wave']})),/chart missing/)
 assert.throws(()=>guard.finish(),/not verified/)
 await ask();await confirm();guard.finish()
})
test('An attachment during a pending lookup allows revision-only continuation before a fresh listening pass',async()=>{
 const {guard,ask,confirm}=trial(true)
 const blocked=()=>assert.fail('Blocked operation reached the studio')
 const inspect=async revision=>(await guard.call('inspect_studio',{},async()=>({revision}))).mapReview
 const encodeWav=Function(readFileSync(new URL('../src/dsp.js',import.meta.url),'utf8')+'\nreturn encodeWav')()
 const wav=Buffer.from(encodeWav(new Float32Array(4410))).toString('base64')
 const trace=(mapRevision,n)=>guard.call('trace_sources',{offset:0},async()=>{
  const sources=Array.from({length:n},(_,i)=>({row:i+1,asset:'take-'+i,passages:1}))
  return {ready:true,offset:0,nextOffset:null,mapRevision,checkedReferences:n,matchedReferences:n,passageCount:n,
   chart:'map-chart',sources,audio:sources.flatMap(()=>[wav,wav]),
   sourceChecks:sources.map(({row,asset},i)=>({row,asset,wav:[2*i+1,2*i+2],target:[i,i+.1],source:[0,.1]}))}
 })
 const notes=[1,2].map(row=>({row,assessment:'unclear',cue:'Silence in pair '+row+' prevents identification.'}))
 const review=(mapRevision,reviews)=>guard.call('review_sources',{mapRevision,reviews},
  async()=>({mapRevision,savedRows:reviews.map(r=>r.row)}))
 await ask();await confirm()
 await assert.rejects(guard.call('resolve_sources',{revision:'before'},blocked),/trace_sources/)
 await trace(1,1)
 await review(1,notes.slice(0,1))
 await guard.call('search_youtube',{revision:'before',query:'Apollo 11'},async()=>({needsSourceLookup:true}))
 const first=await guard.call('resolve_sources',{revision:'before',queries:['Apollo 11']},async()=>({
  finished:false,requiresMapReview:true,revision:'after-add',added:1,next:'Call resolve_sources again with only revision.'
 }))
 const pending=/Call resolve_sources again with just revision.*after-add/
 assert.match(first.mapReview,pending)
 assert.equal(first.next,first.mapReview)
 assert.equal(first.requiresMapReview,false)
 assert.match(await inspect(first.revision),pending)
 assert.throws(()=>guard.finish(),/source recordings/)
 await assert.rejects(guard.call('trace_sources',{offset:0},blocked),/resolve_sources/)
 await assert.rejects(guard.call('arrange',{revision:first.revision,edits:[{op:'set',clip:'c1',mute:true}]},blocked),/resolve_sources|trace_sources/)
 for(const extra of [{revision:'before'},{queries:['another take']},{pages:['https://archive.org/details/test']},{noLead:'No other lead.'}])
  await assert.rejects(guard.call('resolve_sources',{revision:first.revision,...extra},blocked),/revision|resolve_sources/i)
 // A later poll can finish without adding anything itself. The earlier
 // attachment still invalidates the entire prior map and its listening notes.
 const wait=Promise.withResolvers()
 const request=guard.call('resolve_sources',{revision:first.revision},()=>wait.promise)
 await assert.rejects(guard.call('resolve_sources',{revision:first.revision},blocked),/resolve_sources/)
 wait.resolve({finished:false,revision:first.revision,requiresMapReview:false,added:1})
 const again=await request
 assert.match(again.mapReview,pending)
 const done=await guard.call('resolve_sources',{revision:again.revision},async()=>({
  finished:true,revision:again.revision,requiresMapReview:false,added:1,next:'Try alternative public search terms.'
 }))
 assert.match(done.mapReview,/trace_sources.*offset 0/)
 assert.equal(done.requiresMapReview,true)
 assert.equal(done.next,done.mapReview)
 assert.match(await inspect(done.revision),/trace_sources.*offset 0/)
 assert.throws(()=>guard.finish(),/latest source map/)
 const fresh=await trace(2,2)
 assert.equal(fresh.reviewedSources,0)
 assert.match(fresh.mapReview,/review_sources/)
 await assert.rejects(review(1,notes),/review_sources/)
 await assert.rejects(review(2,notes.slice(1)),/review_sources/)
 assert.throws(()=>guard.finish(),/latest source map/)
 const saved=await review(2,notes)
 assert.equal(saved.reviewedSources,2)
 assert.match(saved.mapReview,/All pages reviewed/)
 guard.finish()
})

test('A pending noLead lookup can finish with just its revision and no new public search',async()=>{
 const {guard,ask,confirm}=trial(true)
 await ask();await confirm()
 await guard.call('trace_sources',{offset:0},async()=>({ready:true,matchedReferences:0}))
 const initial={revision:'local',noLead:'The producer requested supplied recordings only.'}
 const fresh=()=>guard.call('resolve_sources',{revision:initial.revision},()=>assert.fail('Unrequested search reached the studio'))
 await assert.rejects(fresh(),/search_youtube/)
 const pending=await guard.call('resolve_sources',initial,async()=>({finished:false,revision:initial.revision}))
 assert.match(pending.mapReview,/resolve_sources/)
 assert.throws(()=>guard.finish(),/source recordings/)
 const done=await guard.call('resolve_sources',{revision:pending.revision},async()=>({finished:true,revision:pending.revision}))
 assert.match(done.mapReview,/All pages reviewed/)
 await assert.rejects(fresh(),/search_youtube/)
 guard.finish()
})

for(const [flag,command] of [['sourceLookupPending','resolve_sources'],['soundUpdatePending','update_sound_search']]){
 test('Reconnect verifies fresh media before '+command+' and requires a new trace afterwards',async()=>{
  const lookup=command==='resolve_sources',revision='current-take'
  const {guard,ask,confirm}=trial(lookup)
  const blocked=()=>assert.fail('Premature operation reached the studio')
  const state=await guard.call('inspect_studio',{},async()=>({revision,[flag]:true}))
  assert.match(state.mediaCheck,/investigate_window/)
  assert(state.mapReview.includes(command))
  await assert.rejects(guard.call(command,{revision},blocked),/investigate_window/)
  await ask()
  assert.equal((await confirm({picture:'missing'})).verified,false)
  await assert.rejects(guard.call(command,{revision},blocked),/investigate_window/)
  await ask()
  const verified=await confirm()
  assert(verified.verified&&verified.next.includes(command))
  await assert.rejects(guard.call('trace_sources',{offset:0},blocked),new RegExp(command))
  if(lookup)await assert.rejects(guard.call(command,{revision:'stale'},blocked),/resolve_sources/)
  const done=await guard.call(command,{revision},async()=>({revision,finished:true,requiresMapReview:!lookup}))
  assert.match(done.mapReview,/trace_sources.*offset 0/)
  assert.throws(()=>guard.finish(),/latest source map/)
  await guard.call('trace_sources',{offset:0},async()=>({ready:true,offset:0,matchedReferences:0}))
  guard.finish()
 })
}

test('One wrong medium blocks edits. Verify a new delivery, then refresh the map before accepting an edit',async()=>{
 const run=trial(),{guard}=run
 const edit=()=>guard.call('arrange',{},async()=>({accepted:true}))
 await assert.rejects(edit(),/investigate_window/)
 await run.ask()
 const failed=await run.confirm({sound:'missing'})
 assert(!failed.verified&&!failed.sound&&failed.picture)
 await assert.rejects(edit(),/investigate_window/)
 await assert.rejects(run.confirm(),/investigate_window/)
 await run.ask()
 assert((await run.confirm()).verified)
 await assert.rejects(edit(),/trace_sources/)
 await guard.call('trace_sources',{},async()=>({ready:true}))
 assert.deepEqual(await edit(),{accepted:true})
})
test('Missing chart, unavailable audio and persistent readback failures cannot complete',async()=>{
 const {guard,confirm,ask}=trial()
 for(const reply of [{audio:['wav']},{chart:'visual'}])
   await assert.rejects(guard.call('investigate_window',{asset:'target'},async()=>reply),/missing/)
 await ask()
 const r=await confirm({picture:'missing'})
 assert.match(r.next,/reconnect/)
 await assert.rejects(ask(),/not verified/)
 assert.throws(()=>guard.finish(),/not verified/)
})
test('Only in-app investigations expose calibration and complete trace tools',()=>{
 for(const [name,args] of [['confirm_media',{sound:'1234',picture:'4321'}],['trace_sources',{offset:192}]]){
   checkTool(name,args,true)
   assert.throws(()=>checkTool(name,args,false))
   assert.throws(()=>checkTool(name,{...args,filename:'unexpected'},true))
 }
 assert.throws(()=>checkTool('trace_sources',{offset:-1},true))
 assert.throws(()=>checkTool('confirm_media',{sound:'1234'},true))
})
