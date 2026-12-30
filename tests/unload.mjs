import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes as strip} from 'node:module'
import {checkTool} from '../bridge/tools.mjs'

const read=file=>readFileSync(new URL('../src/'+file,import.meta.url),'utf8')
const studio=new Function([
 read('dsp.js'),read('groove.js'),read('project.ts'),strip(read('state.ts')),strip(read('engine.ts').split('let mixPeaks=')[0]),
 strip(read('credits.ts')),strip(read('unload.ts')),
 strip(read('crates.ts').split('function crateEmbed')[0]),
 strip(read('sourceLinks.ts').split('function syncSourceLinks')[0]),
 'const drag=null,story=null,audition=null,playing=false,page="rack",reviewSession=null,reviewBusy=false',
 'const no=()=>{},stopPadVoices=no,invalidatePlayback=no,resetSniff=no,silence=no,resetMotion=no,resetStudioActivity=no,render=no,runActive=()=>false,localAudition={release:no}',
 'let deckSelection=null,browsedLink=null,sourceKey="",proposal=null,lastInvestigationAB=null',
 'return {load(project){p=project;bootRack()},usage:()=>recordingUsage(p),unloadRecordings,historyStep,excludedRecording,attachReferences,serializeProject,deserializeProject,mix,rackProject,astraLinks}'
].join('\n'))
function fixture(){
 const take=(id,f)=>({id,name:'Group '+id,pcm:Float32Array.from({length:23000},(_,i)=>.3*Math.sin(f*i))})
 const target=take('song',.01),a=take('a',.03),b=take('b',.05)
 const slices=[a,b,target].map(r=>({id:'s'+r.id,asset:r.id,start:0,end:.1}))
 const placement=(r,i)=>({id:'c'+r.id,at:i*.1,slice:r.id,reverse:false,rate:1,pitch:0,gain:1,score:.6})
 const clips=slices.map(placement)
 clips[1].alternatives=[{...clips[0]}]
 const p={target,refs:[a,b],bpm:100,slices,clips,baseline:structuredClone(clips),events:clips.map(c=>c.id),demo:false,
   credits:[{artist:'Group',title:'a',confidence:'web lead',urls:['https://example.org/a']},
      {artist:'Group',title:'b',asset:'b',confidence:'published credit',urls:['https://example.org/b']}],
   probes:[{asset:'a',from:0,pos:0,frames:4410,size:4410,rate:1,pitch:0,reverse:false}],
   traceEdits:[{asset:'a',from:[0,4410,0,4410],to:[0,4410,20,4430]}]}
 const api=studio()
 api.load(p)
 const zone=p.program.banks[1].zones[0]
 for(const bank of p.program.banks){bank.zones[15]={...zone,id:'ss_zone_15'};bank.params[15].pitch=8}
 return {...api,p,a,b,take,roundtrip:()=>api.deserializeProject(api.serializeProject(p))}
}

test('Unloading everywhere removes only dependencies of the chosen recording. Undo and redo leave later sources in place',async()=>{
 const {p,a,b,usage,unloadRecordings,historyStep,attachReferences,excludedRecording,roundtrip,take}=fixture()
 const before=usage()[1]
 assert.equal(before.pads,20)
 const effect=unloadRecordings('studio',['a'])
 assert.equal(effect.removedPlacements,1)
 assert.equal(effect.removedPads,before.pads)
 assert.equal(effect.crateChanged,false)
 assert.deepEqual(p.refs,[b])
 assert.ok(excludedRecording(p,{...a,id:'elsewhere',name:'Other name',pcm:a.pcm.slice()}))
 assert(!excludedRecording(p,b))
 assert.deepEqual(p.events,['csb','cssong'])
 assert.deepEqual(p.credits.map(c=>c.title),['b'])
 assert.equal(p.probes.length+p.traceEdits.length,0)
 for(const rows of [p.clips,p.baseline]){
   assert.deepEqual(rows.map(c=>c.slice),['sb','ssong'])
   assert.deepEqual(rows[0].alternatives,[])
 }
 for(const bank of p.program.banks){
   assert(!bank.zones.some(z=>z?.asset==='a'))
   assert.equal(bank.params[15].pitch,0)
 }
 await roundtrip()
 const other=take('other',.09)
 attachReferences([other])
 historyStep()
 assert.deepEqual(p.refs,[a,b,other])
 assert(!excludedRecording(p,a))
 assert.equal(usage()[1].pads,before.pads)
 assert.equal(p.credits.length,2)
 assert.equal(p.traceEdits.length,1)
 assert.equal(p.clips[1].alternatives[0].slice,'sa')
 historyStep(true)
 assert.deepEqual(p.refs,[b,other])
 assert.deepEqual(p.credits.map(c=>c.title),['b'])
 await roundtrip()
})
test('Taking a source out of Trace preserves audio for Arrange and all sampler banks, including after save and reopen',async()=>{
 const {p,b,a,mix,unloadRecordings,roundtrip,attachReferences,usage,rackProject}=fixture()
 const signal=mix().slice(),counts=usage()[1]
 unloadRecordings('trace',['a'])
 assert.deepEqual(p.refs,[b])
 assert.deepEqual(p.backing,[a])
 assert.deepEqual(mix(),signal)
 assert(rackProject().refs.includes(a))
 assert.deepEqual(usage().find(v=>v.asset==='a'),{...counts,trace:false})
 const saved=await roundtrip()
 assert.deepEqual(saved.refs.map(r=>r.id),['b'])
 assert.deepEqual(saved.backing.map(r=>r.id),['a'])
 assert.ok(saved.program.banks.every(bank=>bank.zones[15].asset==='a'))
 const next=studio()
 next.load(saved)
 assert.deepEqual(next.mix(),signal)
 attachReferences([{...a,id:'reimport',pcm:a.pcm.slice()}])
 assert.deepEqual(p.refs,[b,a])
 assert.deepEqual(p.backing,[])
})
test('Clearing the mix keeps references and zones. Clearing the sampler also accepts the song and leaves unrelated zones intact',async()=>{
 const {p,a,b,unloadRecordings,historyStep,usage,roundtrip}=fixture()
 const pads=usage()[1].pads
 unloadRecordings('arrange',['a'])
 assert.deepEqual(p.refs,[a,b])
 assert.equal(usage()[1].pads,pads)
 assert.equal(usage()[1].slices,0)
 assert.equal(p.probes.length,1)
 unloadRecordings('sampler',['a','target'])
 assert.equal(usage()[0].pads+usage()[1].pads,0)
 assert(usage()[2].pads)
 assert.deepEqual(p.clips.map(c=>c.slice),['sb','ssong'])
 await roundtrip()
 historyStep()
 assert.equal(usage()[1].pads,pads)
 historyStep()
 assert.equal(usage()[1].placements,1)
})
test('Reject unknown, duplicate and target removals atomically. No import or unloading from a manual client',()=>{
 const {p,a,b,unloadRecordings}=fixture()
 for(const keys of [['a','missing'],['a','a'],['a','target'],['song'],[]]){
   assert.throws(()=>unloadRecordings('studio',keys))
   assert.deepEqual(p.refs,[a,b])
 }
 for(const assets of [[],['a','a'],['target'],['rebuild']]){
   assert.throws(()=>checkTool('unload_recordings',{revision:'test',scope:'trace',assets},true))
 }
 assert.throws(()=>checkTool('unload_recordings',{revision:'test',scope:'trace',assets:['ref']}))
 assert.throws(()=>checkTool('import_youtube',{revision:'test',youtubeId:'a_bC1-23D45'}))
})
test('Astra recognizes video links and cues, strips share tokens, and never loads playlists or lookalike links',()=>{
 const {astraLinks}=studio()
 const {links,direction}=astraLinks('Try (https://youtu.be/a_bC1-23D45?t=1m23s&si=hidden) and music.youtube.com/watch?v=a_bC1-23D45&list=hidden123. https://www.youtube.com/shorts/b_bC1-23D45?si=sensitive')
 assert.deepEqual(links.map(l=>[l.id,l.start]),[['a_bC1-23D45',83],['b_bC1-23D45',0]])
 assert(!/hidden|sensitive/.test(direction))
 assert.equal(astraLinks('https://youtube.com/playlist?list=abcdefghij https://youtube.com.invalid/watch?v=a_bC1-23D45 https://fake.youtu.be/a_bC1-23D45').links.length,0)
 assert.match(astraLinks('https://youtube.com/playlist?list=abcdefghij').problem,/individual/)
 assert.match(astraLinks('https://youtu.be/abc').problem,/full video ID/)
 assert.equal(astraLinks('Compare these https://youtu.be/a_bC1-23D45 https://youtu.be/a_bC1-23D45').links.length,1)
 const urls=Array.from({length:17},(_,i)=>'https://youtu.be/'+String(i).padStart(11,'a'))
 assert.equal(astraLinks(urls.slice(0,16).join(' ')).problem,'')
 assert.match(astraLinks(urls.join(' ')).problem,/16 YouTube videos/)
})
