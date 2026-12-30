import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,writeFile,rm} from 'node:fs/promises'
import {readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {once} from 'node:events'
import {stripTypeScriptTypes} from 'node:module'
import {randomUUID} from 'node:crypto'
import {createRelay} from '../bridge/server.mjs'
import {launchCodex} from '../bridge/codex.mjs'
import {checkTool} from '../bridge/tools.mjs'

// Emulate only the logged-in CLI boundary. The relay, MCP process, editor,
// project mutations, DSP, stdio framing and child lifetime are real.
const fixture=String.raw`#!/usr/bin/env node
const {spawn}=require('node:child_process'), assert=require('node:assert/strict')
const {createInterface}=require('node:readline')
const args=process.argv.slice(2), env=process.env
const send=value=>process.stdout.write(JSON.stringify(value)+'\n')
assert(!env.OPENAI_API_KEY&&!env.CODEX_API_KEY&&!env.OTHER_SECRET)
assert(!args.includes(env.SNIFFER_TOKEN))
assert(args.includes('features.shell_tool=false')&&args.includes('features.apps=false'))
assert(args.includes('cli_auth_credentials_store="auto"'))
assert(args.includes('features.computer_use=false'))
assert.deepEqual(require('node:fs').readdirSync('.'),[])
if (args.includes('app-server')) {
  createInterface({input:process.stdin}).on('line',line=>{
    const msg=JSON.parse(line)
    if(msg.method==='initialize') send({id:msg.id,result:{}})
    if(msg.method==='account/read') send({id:msg.id,result:{account:{
      type:env.USER==='key'?'apiKey':'chatgpt',planType:env.USER==='plus'?'plus':'pro',email:'do-not-forward@test.invalid'
    }}})
  })
} else {
  for (const flag of ['exec','--ephemeral','--ignore-user-config','--skip-git-repo-check','read-only','forced_login_method="chatgpt"','gpt-6.3-astra',env.SNIFFER_CREDITS==='1'?'web_search="live"':'web_search="disabled"']) assert(args.includes(flag))
  assert(!args.includes('features.code_mode_host=false'),'Astra needs the code-mode host for MCP calls')
  assert(args.includes('features.unified_exec=false')&&args.includes('features.hooks=false'))
  const config=key=>args.find(a=>a.startsWith('mcp_servers.sample_sniffer.'+key+'=')).split('=').slice(1).join('=')
  const child=spawn(JSON.parse(config('command')),JSON.parse(config('args')),{env,stdio:['pipe','pipe','inherit']})
  const lines=createInterface({input:child.stdout})[Symbol.asyncIterator]()
  let id=0
  const _meta={'io.modelcontextprotocol/protocolVersion':'2026-07-28',
    'io.modelcontextprotocol/clientInfo':{name:'codex',version:'0.180.0'},
    'io.modelcontextprotocol/clientCapabilities':{}}
  async function rpc(method,params={}) {
    child.stdin.write(JSON.stringify({jsonrpc:'2.0',id:++id,method,params:{...params,_meta}})+'\n')
    const reply=JSON.parse((await lines.next()).value)
    assert.equal(reply.id,id)
    assert(!reply.error,reply.error?.message)
    const result=reply.result
    assert.equal(result.resultType,'complete')
    assert.equal(result._meta['io.modelcontextprotocol/serverInfo'].name,'sample-sniffer-local')
    if(method==='server/discover'||method==='tools/list'){
      assert.equal(result.ttlMs,0)
      assert.equal(result.cacheScope,'private')
    }else{
      assert(!('ttlMs' in result||'cacheScope' in result))
    }
    return result
  }
  async function call(name,args={}) {
    const r=await rpc('tools/call',{name,arguments:args})
    assert(!r.isError,r.content[0].text)
    return [JSON.parse(r.content[0].text),...r.content.slice(1)]
  }
  async function main(){
    const discovery=await rpc('server/discover')
    assert(discovery.supportedVersions.includes('2026-07-28'))
    assert(discovery.capabilities.tools)
    const available=(await rpc('tools/list')).tools
    const names=available.map(x=>x.name)
    const input=name=>available.find(tool=>tool.name===name).inputSchema.properties
    assert(input('inspect_sound').view.enum.includes('coverage'))
    for(const scope of ['request','archive_tool','command_tool'])assert(input('export_sound_map').scope.enum.includes(scope))
    for(const name of ['investigate_window','rank_candidates','record_finding'])assert(names.includes(name))
    const [initial]=await call('inspect_studio')
    const pasted=env.USER==='pasted',youtube=env.USER==='youtube'||pasted,online=env.USER==='youtube'||env.USER==='catalog'
    assert.equal(names.includes('import_youtube'),youtube)
    assert(names.includes('unload_recordings'))
    assert.equal(initial.youtubeAudio,youtube)
    assert.equal(initial.onlineAudio,online)
    assert.equal(names.includes('discover_audio'),online)
    assert.equal(names.includes('acquire_audio'),online)
    assert.equal(initial.clipCount,0)
    assert.equal(initial.recordings[0].title,'Target song')
    if(pasted){
      assert.equal(initial.referenceCount,2)
      assert.deepEqual(initial.recordings.map(a=>a.asset),['target','online-a','cue','rebuild'])
    }else if(youtube){
      assert.equal(initial.referenceCount,0)
      assert.equal(initial.recordings[1].asset,'rebuild')
      const [empty]=await call('rank_candidates',{start:.1,duration:.1})
      assert.deepEqual(empty.results,[])
      assert.match(empty.next,/unavailable links/)
      assert(initial.approvedYouTube.every(entry=>entry.error==='Take storage offline'))
    }else{
      assert.equal(initial.recordings[1].asset,'ref')
      assert.equal(initial.recordings[1].page,'https://archive.org/details/prior')
      assert.equal(initial.recordings[1].license,'CC0')
    }
    assert.equal(initial.music.key,'F minor')
    const [levels,audio,image]=await call('investigate_window',{asset:'target',start:.1,duration:.1,frames:true})
    assert.equal(audio.mimeType,'audio/wav')
    assert.equal(image.mimeType,'image/jpeg')
    assert.equal(levels.frameSeconds[0],.1)
    assert.equal(levels.band,'full')
    assert(levels.spectrum.bands.mid>.9)
    const [bass,low]=await call('investigate_window',{asset:'target',start:.1,duration:.1,band:'bass'})
    assert(!('pcm' in bass))
    assert.notEqual(audio.data,low.data)
    assert(bass.rmsDbfs<levels.rmsDbfs-10)
    send({type:'item.started',item:{type:'web_search'}})
    if (env.USER==='wait') return
    if(env.USER==='limit'){
      send({type:'turn.failed',error:{message:'usage limit reached private-email@example.org '+env.SNIFFER_TOKEN}})
      child.stdin.end()
      return
    }
    if(pasted){
      assert.equal(initial.searchCredits,false)
      assert.equal(initial.analysisLimitMinutes,10)
      assert.equal(initial.crateSearch,undefined)
      assert(!initial.producerDirection.includes('tracking'))
      assert.deepEqual(initial.approvedYouTube.map(t=>[t.youtubeId,t.cueSeconds]),[['a_bC1-23D45',12],['b_bC1-23D45',10]])
      const bad=async(name,args)=>assert((await rpc('tools/call',{name,arguments:args})).isError)
      const youtubeId='a_bC1-23D45',revision=initial.revision
      assert(initial.approvedYouTube.every(t=>!t.needsImport&&!t.error))
      assert.deepEqual(initial.approvedYouTube.map(t=>t.attached),['online-a','cue'])
      await bad('import_youtube',{youtubeId:'Unapproved1',revision})
      await bad('import_youtube',{youtubeId,revision:'old'})
      await bad('import_youtube',{youtubeId,revision})
      const [,item,cue]=initial.recordings
      assert.equal(item.title,'Video · '+youtubeId)
      assert.deepEqual(item.youtube,{id:youtubeId,start:12,offset:0})
      assert.equal(cue.title,'Custom cue')
      assert.equal(cue.youtube.offset,10)
      const options={assets:[item.asset],scope:'trace'}
      await bad('unload_recordings',{...options,revision:'old'})
      const [unloaded]=await call('unload_recordings',{...options,revision})
      assert.equal(unloaded.crateChanged,false)
      assert.equal(unloaded.referenceCount,1)
      assert.equal(unloaded.recordingUsage.find(a=>a.asset===item.asset).trace,false)
      const [active]=await call('inspect_studio')
      assert.deepEqual(active.recordings.map(a=>a.asset),['target',cue.asset,'rebuild'])
      await bad('rank_candidates',{asset:item.asset,start:.1,duration:.1})
      const [undo]=await call('history',{revision:active.revision,action:'undo'})
      assert.equal(undo.recordingsChanged,true)
      const [restored]=await call('inspect_studio')
      assert.equal(restored.referenceCount,2)
      assert.equal(restored.recordingUsage.find(a=>a.asset===item.asset).trace,true)
      send({type:'item.completed',item:{type:'agent_message',text:'Used pasted links and unloaded a reference.'}})
      child.stdin.end()
      return
    }
    if(env.USER==='credits'){
      assert(initial.searchCredits)
      assert.equal(initial.onlineAudio,false)
      assert.equal(initial.youtubeAudio,false)
      assert(!names.includes('acquire_audio')&&!names.includes('discover_audio'))
      const [lead]=await call('record_finding',{note:'Discography',reason:'Liner notes',confidence:'published credit',
        recording:{artist:'Group',title:'One'},urls:['https://example.org/notes']})
      assert(lead.saved&&lead.reference.includes('audio needed'))
      const [after]=await call('inspect_studio')
      assert.equal(after.referenceCount,initial.referenceCount)
      assert.deepEqual(after.documentedReferences,[{artist:'Group',title:'One',confidence:'published credit'}])
      send({type:'item.completed',item:{type:'agent_message',text:'Credit saved.'}})
      child.stdin.end()
      return
    }
    if(online){
      const load=(key,revision)=>rpc('tools/call',{name:'acquire_audio',arguments:{key,revision}})
      assert((await load('invented-before-discovery',initial.revision)).isError)
      const query='Orquestra São Paulo',youtubeId='a_bC1-23D45'
      if(youtube){
        const discover=id=>call('discover_audio',{query,youtubeId:id})
        const targetId=initial.recordings[0].youtube.id
        assert((await rpc('tools/call',{name:'discover_audio',arguments:{query,youtubeId:targetId}})).isError)
        const [copy]=await discover('Copy1-23D45')
        assert((await load(copy.results[0].key,copy.revision)).isError)
        const [other]=await call('discover_audio',{query:'A different recording entirely',youtubeId})
        assert.equal(other.results.length,0)
        const [wrongTitle]=await call('discover_audio',{query:'Orquestra São Paulo 1925',youtubeId})
        assert.equal(wrongTitle.results.length,0)
        const [stale]=await discover('b_bC1-23D45')
        const [found]=await discover(youtubeId)
        assert.equal(found.results[0].title,'Orquestra São Paulo (1920)')
        const key=found.results[0].key
        assert((await load(key,'stale')).isError)
        const [attached,preview]=await call('acquire_audio',{key,revision:found.revision,targetWindow:{start:.1,duration:.2}})
        assert.equal(attached.comparison.start,.1)
        assert.equal(attached.comparison.results[0].asset,attached.asset)
        assert.equal(preview.mimeType,'audio/wav')
        assert.equal(attached.page,'https://www.youtube.com/watch?v='+youtubeId)
        assert.equal(attached.name,'Orquestra São Paulo (1920)')
        assert.equal(attached.storage,'saved')
        assert((await load(key,attached.revision)).isError)
        assert((await load(stale.results[0].key,attached.revision)).isError)
        assert((await rpc('tools/call',{name:'discover_audio',arguments:{query,youtubeId}})).isError)
        const [updated]=await call('inspect_studio')
        assert.deepEqual(updated.recordings.find(a=>a.asset===attached.asset).youtube,{id:youtubeId,start:0,offset:0})
        const [match]=await call('rank_candidates',{asset:attached.asset,start:.1,duration:.1,sourceStart:.1,rate:1,reverse:false})
        assert.equal(match.results[0].correlation,1)
        const [again]=await discover('b_bC1-23D45')
        const [saved]=await call('acquire_audio',{key:again.results[0].key,revision:again.revision})
        assert.equal(saved.storage,'existing take')
        assert.equal(saved.comparison.results[0].asset,saved.asset)
        const [next]=await call('inspect_studio')
        assert.equal(next.referenceCount,2)
        assert.deepEqual(next.recordings.find(a=>a.asset===saved.asset).youtube,{id:'b_bC1-23D45',start:10,offset:10})
        const [ranking]=await call('rank_candidates',{start:.1,duration:.1,rate:1,reverse:false})
        assert.equal(ranking.results.length,2)
        const [late]=await discover('Late1-23D45')
        assert((await load(late.results[0].key,late.revision)).isError)
        const [final]=await call('inspect_studio')
        assert.equal(final.recordings.length,next.recordings.length)
        assert.notEqual(final.revision,late.revision)
        send({type:'item.completed',item:{type:'agent_message',text:'Checked YouTube reference.'}})
        child.stdin.end()
        return
      }
      assert((await rpc('tools/call',{name:'discover_audio',arguments:{query,youtubeId}})).isError)
      const terms={query:'Orquestra São Paulo 1920',take:2}
      const [archiveOnly]=await call('discover_audio',{...terms,provider:'archive'})
      assert.deepEqual(archiveOnly.providers,[{id:'archive',status:'ok',available:0,returned:0}])
      assert.deepEqual(archiveOnly.results,[])
      const [found]=await call('discover_audio',terms)
      assert.deepEqual(found.providers,[{id:'commons',status:'ok',available:1,returned:1},...archiveOnly.providers])
      assert.equal(found.results.length,1)
      const key=found.results[0].key
      assert.match(key,/^[a-zA-Z0-9-]+$/)
      assert.equal(found.results[0].seconds,null)
      assert((await load(key,'stale')).isError)
      assert((await load('invented',initial.revision)).isError)
      const [attached,preview]=await call('acquire_audio',{key,revision:initial.revision})
      assert.equal(preview.mimeType,'audio/wav')
      assert.equal(attached.asset,'online-a')
      assert.equal(attached.license,'CC0')
      assert.notEqual(attached.revision,initial.revision)
      assert((await load(key,attached.revision)).isError)
      const [updated]=await call('inspect_studio')
      assert.equal(updated.revision,attached.revision)
      assert(updated.recordings.some(a=>a.asset==='online-a'&&a.page===attached.page))
      const [recording,wav]=await call('investigate_window',{asset:attached.asset,start:.1,duration:.1})
      assert.equal(wav.mimeType,'audio/wav')
      assert.equal(recording.start,.1)
      const [match]=await call('rank_candidates',{asset:attached.asset,start:.1,duration:.1,sourceStart:.1,rate:1,reverse:false})
      assert.equal(match.results[0].correlation,1)
      const second={asset:'ref',start:.1,duration:.4,subtractAsset:attached.asset}
      assert((await rpc('tools/call',{name:'rank_candidates',arguments:{...second,subtractAsset:'missing'}})).isError)
      const [residual]=await call('rank_candidates',second)
      assert.equal(residual.subtracted.asset,attached.asset)
      assert.equal(residual.results.length,1)
      assert.equal(residual.results[0].asset,'ref')
      assert.equal(residual.results[0].score,0)
      const [add]=await call('place_slice',{revision:updated.revision,asset:attached.asset,start:.1,at:.1,duration:.1})
      assert.equal(add.clipCount,1)
      await call('history',{revision:add.revision,action:'undo'})
      const [late]=await call('discover_audio',{query:'Another pressing'})
      assert((await load(late.results[0].key,late.revision)).isError)
      const [final]=await call('inspect_studio')
      assert.equal(final.recordings.length,updated.recordings.length)
      assert.notEqual(final.revision,late.revision)
      send({type:'item.completed',item:{type:'agent_message',text:'Checked online reference.'}})
      child.stdin.end()
      return
    }
    const [rank]=await call('rank_candidates',{asset:'ref',sourceStart:.1,start:.1,duration:.1,rate:1,reverse:false})
    assert.equal(rank.results[0].correlation,1)
    const [logged]=await call('record_finding',{note:'Matching cut',reason:'Aligned test',confidence:'audio match',start:.1})
    assert(logged.saved)
    const [placed]=await call('place_slice',{revision:initial.revision,asset:'ref',start:.1,at:.1,duration:.1})
    assert.equal(placed.clipCount,1)
    const [comparison]=await call('investigate_window',{asset:'rebuild',start:.12,duration:.05})
    assert(comparison.normalizedDotProduct>.99)
    const [undo]=await call('history',{revision:placed.revision,action:'undo'})
    assert.equal(undo.clipCount,0)
    const [restored]=await call('inspect_studio')
    assert.equal(restored.sliceCount,0)
    const edits=[
      {op:'map',asset:'target',start:.03,end:.22,pad:1},
      {op:'map',asset:'ref',start:.1,end:.3,pad:2,gain:1.2,reverse:true,pitch:4,rate:.9,loop:true},
      {op:'pad',pad:2,start:.12},
      {op:'pattern',mono:false},
      {op:'pattern',kit:'909',enabled:true},
      {op:'step',voice:'pad',index:2,step:5,velocity:.65,pitch:-2},
      {op:'step',voice:'drum',index:5,step:10,velocity:.8},
      {op:'step',voice:'synth',index:62,step:8,velocity:1},
      {op:'channel',bus:'pads',param:'level',value:1.1},
      {op:'channel',bus:'pads',param:'pan',value:-.4},
      {op:'channel',bus:'hats',param:'reverb',step:5,value:.35}
    ]
    const args={revision:restored.revision,edits}
    const reject=async input=>assert((await rpc('tools/call',{name:'program_rack',arguments:input})).isError)
    if(env.USER==='rack'){
      assert.equal(restored.producerDirection,'Program the rack')
      assert.equal(restored.rackProgram.mono,true)
      assert.equal(restored.rackProgram.params[2].loop,false)
      for(const bad of [
        {op:'step',voice:'synth',index:10,step:3,velocity:1},
        {op:'step',voice:'drum',index:12,step:4,velocity:.9},
        {op:'channel',bus:'pads',param:'pan',value:-2},
        {op:'map',pad:2,asset:'ref',start:.4,end:1},
        {op:'pad',pad:2,end:.121},
        {op:'pad',pad:2,start:.4},
        {op:'pad',pad:2,end:.51},
        {op:'pad',pad:2,asset:'target',start:0},
        {op:'pad',pad:2,loop:'false'},
        {op:'pattern',mono:1},
        {op:'pattern',loop:true},
        {op:'pad',pad:2,mono:true},
        {op:'channel',bus:'pads',param:'pan',clear:true}
      ])await reject({...args,edits:[...edits,bad]})
      const [unchanged]=await call('inspect_studio')
      assert.equal(unchanged.undo,0)
      assert.deepEqual(unchanged.rackProgram,restored.rackProgram)
      const [write]=await call('program_rack',args)
      assert.notEqual(write.revision,args.revision)
      await reject(args)
      const [read]=await call('inspect_studio')
      const rack=read.rackProgram
      assert.deepEqual(rack,write.rackProgram)
      assert.equal(read.undo,1)
      assert.equal(rack.zones[1].asset,'T')
      assert.equal(rack.zones[2].asset,'ref')
      assert.equal(rack.zones[2].cropped,true)
      assert.deepEqual(rack.regions[1],{asset:'target',start:.03,end:.22})
      assert.deepEqual(rack.regions[2],{asset:'ref',start:.12,end:.3})
      assert.equal(rack.params[2].loop,true)
      assert.equal(rack.mono,false)
      assert.equal(rack.params[2].pitch,4)
      assert.equal(rack.params[2].reverse,true)
      assert.equal(rack.params[2].gain,1.2)
      assert.equal(rack.params[2].rate,.9)
      assert.equal(rack.kit,'909')
      assert.equal(rack.drums[5][10],.8)
      assert.equal(rack.pads[2][5],.65)
      assert.equal(rack.padPitch[2][5],-2)
      assert.deepEqual(rack.notes[8],[62])
      assert.equal(rack.channels.pads.level,1.1)
      assert.equal(rack.channels.pads.pan,-.4)
      assert.equal(rack.channels.hats.auto.reverb[5],.35)
      const [off]=await call('program_rack',{revision:write.revision,edits:[
        {op:'pad',pad:2,reverse:false,end:.24,loop:false},
        {op:'pattern',mono:true},
        {op:'step',voice:'pad',step:5,index:2,velocity:0},
        {op:'step',voice:'synth',step:8,index:62,velocity:0},
        {op:'channel',bus:'hats',param:'reverb',step:5,clear:true}
      ]})
      assert.equal(off.rackProgram.params[2].reverse,false)
      assert.equal(off.rackProgram.params[2].loop,false)
      assert.equal(off.rackProgram.mono,true)
      assert.deepEqual(off.rackProgram.regions[2],{asset:'ref',start:.12,end:.24})
      assert.equal(off.rackProgram.pads[2][5],0)
      assert.deepEqual(off.rackProgram.notes[8],[])
      assert.equal(off.rackProgram.channels.hats.auto.reverb[5],null)
      const [undoOff]=await call('history',{revision:off.revision,action:'undo'})
      const [on]=await call('inspect_studio')
      assert.deepEqual(on.rackProgram,read.rackProgram)
      await call('history',{revision:undoOff.revision,action:'undo'})
      const [reverted]=await call('inspect_studio')
      assert.deepEqual(reverted.rackProgram,restored.rackProgram)
    }else await reject(args)
    send({type:'item.completed',item:{type:'agent_message',text:'Inspected and reverted.'}})
    child.stdin.end()
  }
  main().catch(e=>{child.kill();process.exitCode=1})
}
`
async function harness(t,user,hosted=false,onCandidate=null){
  const site='https://sample-sniffer-studio.terminallylazy.chatgpt.site',requests=[]
  const root=await mkdtemp(join(tmpdir(),'sniffer-test-'))
  const executable=join(root,'fake-codex.cjs')
  await writeFile(executable,fixture,{mode:0o700})
  t.after(()=>rm(root,{force:true,recursive:true}))
  const token=randomUUID()
  const server=createRelay({page:'<head></head>',token,hosted,codex:options=>launchCodex({...options,executable,
    env:{USER:user,PATH:process.env.PATH,OPENAI_API_KEY:'unused',CODEX_API_KEY:'unused',OTHER_SECRET:'unused'}})})
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>{server.closeAllConnections();server.close()})
  const origin='http://127.0.0.1:'+server.address().port
  const html=await (await fetch(origin)).text()
  const nonce=html.match(/content="([a-f0-9]+)"/)[1]
  assert.match(html,/data-codex="1" data-key="0"/)
  const read=name=>readFileSync(new URL('../src/'+name,import.meta.url),'utf8')
  const media=stripTypeScriptTypes(read('investigate.ts'))
  const build=new Function('fetch','location','document','window','youtube',[
    read('dsp.js'),read('groove.js'),read('forensics.js'),stripTypeScriptTypes(read('state.ts')),stripTypeScriptTypes(read('agent.ts')),
    stripTypeScriptTypes(read('engine.ts').split('function rackMetadata')[0]),
    stripTypeScriptTypes(read('catalog.ts')),stripTypeScriptTypes(read('credits.ts')),
    stripTypeScriptTypes(read('crates.ts').split('function crateEmbed')[0]),
    stripTypeScriptTypes('function insertCrateTracks'+read('crates.ts').split('function insertCrateTracks')[1].split('function changeCrateOrder')[0]),
    stripTypeScriptTypes(read('linkstore.ts')),
    stripTypeScriptTypes(read('youtube.ts').slice(read('youtube.ts').indexOf('const linkTag='),read('youtube.ts').indexOf('function linkBlocked'))),
    stripTypeScriptTypes(read('youtube.ts').slice(read('youtube.ts').indexOf('async function directLinkMedia'),read('youtube.ts').indexOf('const linkDeckId'))),
    `const drag=null, story=null, audition=null, playing=false, page='studio', sourceMapOpen=()=>false
    const currentTime=()=>pos, audio=()=>{}, render=()=>{}
    const localStorage={getItem(){return null},setItem(){}}
    const pcm=Float32Array.from({length:22050},(_,i)=>Math.sin(i*.05)*.3)
    p={...empty(),target:{id:'T',name:'Target song',pcm},refs:[{id:'ref',name:'Reference',pcm,source:{page:'https://archive.org/details/prior',license:'CC0'}}],music:{key:'F minor'}}
    if(youtube){p.refs=[];p.target.youtube={id:'Song1-23D45',start:0,offset:0}}
    const crate=blankCrate(),crateLibrary={crates:[crate],active:0},crateView=()=>crate,crateSessionOnly=false
    const stored=[],crateMedia={storage:async(mode,run)=>run({put:r=>stored.push(r)})},saveCrates=()=>{}
    async function seed(){
      const track=crateTrack('b_bC1-23D45',false,10)
      track.title='Custom cue';track.custom=true
      insertCrateTracks(crate,[track])
      await linkStore.save(crate,track,{duration:.5,file:new File(['saved'],'cue.wav',{type:'audio/wav'}),offset:10})
    }
    let sniffSession=0,sniffRunning=false,sniffResidual=false,sniffRank=null,sniffChoice=0
    async function decode(file){
      // Simulate a concurrent tempo edit while the second recording decodes.
      if(file.name.startsWith('Late'))p.bpm++
      const saved=file.name==='cue.wav'
      const item={id:saved?'cue':'online-a',name:file.name,pcm:file.name.startsWith('Copy')?pcm.slice():pcm.map(v=>v*(saved?.5:.7))}
      studioFiles.set(item.pcm,file)
      return item
    }
    let deckSelection=null,browsedLink=null
    const silence=()=>{},resetMotion=()=>{},resetSniff=()=>{},runActive=()=>true,localAudition={release(){}}
    function paintRack(){}
    function syncRackHistory(){}
    Object.assign(p,readRackFields(p,p))
    const studioAsset=key=>key==='target'?p.target:getAsset(key)
    const hasStudioVideo=()=>true, studioFiles=new WeakMap(),videoFor=a=>studioFiles.get(a.pcm)
    const studioStills=async(raw,time)=>[{time,data:'/9j/2Q=='}]`,
    media.slice(media.indexOf('async function investigationMedia'),media.indexOf('const trackName=')),
    // Keep the actual search lifecycle, with no bundled catalog in the
    // command harness. Measurement and coverage have dedicated tests.
    'const startingCollections=[],builtInSignatures={records:[]}',
    ...['collectionIndex','collections','recordingCatalog','research','sourceLinks','autoReferences','unload','bridge']
     .map(name=>stripTypeScriptTypes(read(name+'.ts'))),
    'return {api:studioBridge,crate,stored,seed,linkStore}'
  ].join('\n'))
  const events=[]
  let signal
  const web=new Promise(resolve=>{signal=resolve})
  function request(path,opts){
    if(path===(hosted?'http://127.0.0.1:8787':'')+'/bridge/candidate'){
      requests.push('candidate')
      assert(['youtube','pasted'].includes(user))
      const {youtubeId:id}=JSON.parse(opts.body)
      assert(['a_bC1-23D45','Copy1-23D45','Late1-23D45'].includes(id))
      assert.equal(Object.hasOwn(JSON.parse(opts.body),'video'),false)
      assert(!opts.signal.aborted)
      assert.equal(opts.credentials,'omit')
      if(onCandidate)return onCandidate(opts.signal)
      return new Response('fixture',{headers:{'Content-Type':'audio/wav'}})
    }
    if(path.startsWith('https://www.youtube.com/oembed?')){
      assert(['youtube','pasted'].includes(user))
      assert.equal(opts.credentials,'omit')
      assert.equal(opts.redirect,'error')
      if(user==='pasted')return new Response('',{status:404})
      return Response.json({title:'Orquestra São Paulo (1920)',author_name:'Archive'})
    }
    if(hosted){
      const url=new URL(path)
      assert.equal(url.origin,'http://127.0.0.1:8787')
      assert.match(url.pathname,/^\/bridge\/(connect|start|codex|next|reply|end)$/)
      assert.equal(opts.credentials,'omit')
      assert.equal(opts.redirect,'error')
      assert.equal(opts.referrerPolicy,'no-referrer')
      requests.push(url.pathname.slice(8))
      return fetch(origin+url.pathname,{...opts,headers:{...opts.headers,origin:site}})
    }
    if(path.startsWith('/bridge/'))return fetch(origin+path,{...opts,headers:{...opts.headers,origin}})
    // Actual catalog code, isolated from the public network and decoder.
    assert.equal(user,'catalog')
    assert.equal(opts.credentials,'omit')
    const url=new URL(path)
    if(url.hostname==='commons.wikimedia.org'){
      const main=url.searchParams.get('gsrsearch').startsWith('Orquestra São Paulo 1920')
      const info={url:'https://upload.wikimedia.org/wikipedia/commons/a/a0/Test.ogg',size:256,mime:'audio/ogg',extmetadata:{LicenseShortName:{value:'CC0'}}}
      return Response.json({query:{pages:main?[{title:'File:Test.ogg',imageinfo:[info]}]:[]}})
    }
    const licenseurl='https://creativecommons.org/publicdomain/zero/1.0/'
    if(url.pathname==='/advancedsearch.php'){
      const late=url.searchParams.get('q').includes('Another')
      return Response.json({response:{docs:late?[{title:'Late',identifier:'fixture',licenseurl}]:[]}})
    }
    if(url.pathname==='/metadata/fixture')return Response.json({metadata:{identifier:'fixture',mediatype:'audio',licenseurl},files:[{name:'Late.mp3',size:256,length:1}]})
    if(path==='https://archive.org/download/fixture/Late.mp3'||path==='https://upload.wikimedia.org/wikipedia/commons/a/a0/Test.ogg')return new Response(new Uint8Array(256))
    throw Error('Unexpected fixture URL')
  }
  const {api,crate,stored,seed,linkStore}=build(request,new URL(hosted?site:origin),
    {getElementById:()=>({}),querySelector:()=>hosted?null:({content:nonce,dataset:{codex:'1',key:'0'}})},
    {addEventListener(){},dispatchEvent(e){events.push(e.detail);if(e.detail.message==='Checking public source credits.')signal()}},['youtube','pasted'].includes(user))
  if(['youtube','pasted'].includes(user))await seed()
  if(user==='youtube'){
    // Exercise the legacy, explicit retry tools after a temporary read failure
    // on the four automatic imports. Successful imports are tested separately.
    const ready=linkStore.ready
    let failures=4
    linkStore.ready=async crate=>{
      if(failures-- > 0)throw Error('Take storage offline')
      return ready(crate)
    }
  }
  t.after(()=>api.cancelCodex())
  return {api,events,web,origin,token,crate,stored,requests}
}
const settings={timeout:20000,skip:process.platform==='win32'}
test('Codex job inspects media with zero clips, adds a cut, verifies its audio, and undoes it',settings,async t=>{
  const {api,events}=await harness(t,'pro')
  assert(api.codexAvailable&&!api.hasKey&&!api.active)
  assert.equal(await api.runCodex(),'Inspected and reverted.')
  assert(!api.codexRunning&&!api.active)
  assert(events.some(e=>e.kind==='result'))
  assert(events.some(e=>e.kind==='candidate'&&e.asset==='ref'&&e.result.correlation===1))
  assert(events.some(e=>e.kind==='rank'&&e.result.results[0].sourceStart===.1))
  assert(events.some(e=>e.kind==='audition'&&e.band==='bass'&&e.pcm.length===4410))
  assert(events.some(e=>e.kind==='trial'&&e.comparison.before===null&&e.comparison.after>0&&e.pcm.length))
  assert(events.some(e=>e.kind==='finding'&&e.finding.note==='Matching cut'))
  assert(!JSON.stringify(events).includes('do-not-forward'))
  assert.throws(()=>checkTool('investigate_window',{asset:'target',start:0,duration:1}))
  assert.throws(()=>checkTool('investigate_window',{asset:'target',start:0,duration:13},true))
})
test('Codex refuses API-key and non-Pro CLI accounts before inference',settings,async t=>{
  for (const user of ['key','plus']) {
    const {api,events}=await harness(t,user)
    await assert.rejects(api.runCodex(),/ChatGPT Pro account/)
    assert(!events.some(e=>e.kind==='action'))
    assert(!api.codexRunning&&!api.active)
  }
})
test('Codex analysis cancels and excludes the ordinary MCP token',settings,async t=>{
  const {api,web,origin,token}=await harness(t,'wait')
  const running=assert.rejects(api.runCodex(),/canceled/)
  await web
  assert(api.codexRunning&&!api.active)
  const denied=await fetch(origin+'/bridge/tool',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
    body:JSON.stringify({name:'inspect_studio',args:{}})})
  assert.equal(denied.status,409)
  await api.cancelCodex()
  await running
  assert(!api.codexRunning&&!api.active)
})

test('Only investigations may rank references or log a note, and rack targets are bounded',()=>{
 const note={note:'A',reason:'B',confidence:'web lead'}
 assert.throws(()=>checkTool('rank_candidates',{start:0,duration:.5}))
 for(const subtractAsset of ['target','rebuild','ref',' ',1]){
  assert.throws(()=>checkTool('rank_candidates',{start:0,duration:.5,asset:'ref',subtractAsset},true))
 }
 checkTool('rank_candidates',{start:0,duration:.5,subtractAsset:'ref'},true)
 assert.throws(()=>checkTool('record_finding',note))
 assert.throws(()=>checkTool('record_finding',note,true))
 assert.throws(()=>checkTool('record_finding',{...note,urls:['http://test.invalid/']},true))
 assert.throws(()=>checkTool('record_finding',{...note,urls:['https://user:pw@test.invalid/']},true))
 checkTool('record_finding',{...note,urls:['https://test.invalid/']},true)
 for(const target of ['pads','keys','sniff','drums','drum:7','pad:15','synth:24','synth:96'])checkTool('workspace',{action:'rack',target})
 for(const target of ['pad:16','drum:8','synth:23','synth:97','synth:01','../../'])assert.throws(()=>checkTool('workspace',{action:'rack',target}))
})
test('CLI turn failures translate to actionable messages without leaked details',settings,async t=>{
 const {api,events}=await harness(t,'limit')
 await assert.rejects(api.runCodex(),/usage limit/)
 assert(!JSON.stringify(events).includes('private-email'))
 assert(!api.codexRunning&&!api.active)
})

test('Codex maps sources, writes voices and automation atomically, reads the result and undoes the batch',settings,async t=>{
 const {api}=await harness(t,'rack')
 assert.throws(()=>checkTool('program_rack',{revision:'x',edits:[{op:'pattern',kit:'909'}]}))
 await assert.rejects(api.runCodex('a'.repeat(1201)),/1,200/)
 assert.equal(await api.runCodex('Program the rack'),'Inspected and reverted.')
})

test('Public credit research on the private studio has no audio acquisition tools and adds a cited reference',settings,async t=>{
 const {api,stored}=await harness(t,'credits',true)
 assert.equal(await api.runCodex('',false,{credits:true}),'Credit saved.')
 assert.deepEqual(stored,[])
})
test('Only an opted-in Codex investigation can discover, import, audition, rank and arrange an online reference',settings,async t=>{
 const {api,events}=await harness(t,'catalog')
 await assert.rejects(api.runCodex('','yes'),/online recordings/)
 assert.equal(await api.runCodex('',true),'Checked online reference.')
 assert(events.some(e=>e.kind==='audition'&&e.asset==='online-a'&&e.start===0))
 assert(events.some(e=>e.kind==='candidate'&&e.asset==='online-a'&&e.result.correlation===1))
})
test('Audio catalog tools reject direct URLs, file traversal, invalid result counts and standard MCP sessions',()=>{
 assert.throws(()=>checkTool('discover_audio',{query:'artist'}))
 assert.throws(()=>checkTool('acquire_audio',{key:'catalog-1',revision:'v1'}))
 for(const targetWindow of [{start:-1,duration:1},{start:0,duration:.01},{start:0,duration:5},{start:0}]){
  assert.throws(()=>checkTool('acquire_audio',{key:'catalog-1',revision:'v1',targetWindow},true))
 }
 for(const query of [' ','http://localhost/','../file','/Users/private','file:///music','www.fake.url', 'a'.repeat(141)])assert.throws(()=>checkTool('discover_audio',{query},true))
 for(const take of [0,9,1.5])assert.throws(()=>checkTool('discover_audio',{query:'artist',take},true))
 for(const key of ['../target','https://example.org/','x'.repeat(65)])assert.throws(()=>checkTool('acquire_audio',{key,revision:'v1'},true))
})

test('After an import failure, explicit retries check video titles, reuse a saved cue and reject copies and stale results',settings,async t=>{
 const {api,events,crate,stored}=await harness(t,'youtube')
 await assert.rejects(api.runCodex('https://www.youtube.com/playlist?list=abcdefghij'),/individual YouTube video/)
 const direction=['Copy1-23D45','a_bC1-23D45','b_bC1-23D45?t=10','Late1-23D45'].map(id=>'https://youtu.be/'+id).join(' ')
 await assert.rejects(api.runCodex(Array.from({length:17},(_,n)=>'https://youtu.be/'+String(n).padStart(11,'a')).join(' ')),/16 YouTube videos/)
 const report=await api.runCodex(direction,true)
 assert.match(report,/Checked YouTube reference\.$/)
 assert.match(report,/Could not load YouTube video Copy1-23D45/)
 assert.doesNotMatch(report,/Could not load YouTube video a_bC1-23D45/)
 assert.deepEqual(crate.tracks.map(t=>t.id),['b_bC1-23D45','a_bC1-23D45'])
 assert.equal(crate.current,0)
 assert.equal(crate.tracks[0].title,'Custom cue')
 assert.equal(crate.tracks[1].title,'Orquestra São Paulo (1920)')
 assert.deepEqual(stored.map(r=>r.videoId),crate.tracks.map(t=>t.id))
 assert(events.some(e=>e.finding?.urls?.includes('https://www.youtube.com/watch?v=a_bC1-23D45')&&e.finding.confidence==='web lead'))
 assert(events.some(e=>e.kind==='audition'&&e.asset==='online-a'))
})
test('Astra can search one or both recording catalogs without mixing in a video ID',()=>{
 const query='Apollo 11',youtubeId='a_bC1-23D45'
 for(const provider of ['both','archive','commons']){
  checkTool('discover_audio',{query,provider,take:8},true)
  assert.throws(()=>checkTool('discover_audio',{query,provider,youtubeId},true))
  assert.throws(()=>checkTool('discover_audio',{query,provider}))
 }
 for(const provider of ['youtube','http://example.org','all','',null,[]])
  assert.throws(()=>checkTool('discover_audio',{query,provider},true))
})
test('Only a single 11-character public ID and a title can enter discovery',()=>{
 const query='artist song'
 for(const youtubeId of ['../../track','https://youtu.be/a_bC1-23D45','foo','a.bC1-23D45','a bC1-23D45',null,1]){
  assert.throws(()=>checkTool('discover_audio',{query,youtubeId},true))
 }
 const youtubeId='a_bC1-23D45'
 assert.throws(()=>checkTool('discover_audio',{query,youtubeId,take:2},true))
 assert.throws(()=>checkTool('discover_audio',{youtubeId},true))
 checkTool('discover_audio',{query,youtubeId},true)
})

test('Trimming a pad with existing edge offsets preserves the untouched audible boundary and its controls',()=>{
 const source=readFileSync(new URL('../src/bridge.ts',import.meta.url),'utf8').split('const studioBridge =')[0]
 const {editedRack,activeRackState}=new Function('zoneId',stripTypeScriptTypes(source)+'\nreturn {editedRack,activeRackState}')(i=>'pad_'+i)
 const zones=[{asset:'T',start:.02,end:.48},null]
 const params=[{trimStart:.01,trimEnd:.04,reverse:true,pitch:-4,loop:true},{}]
 const project={target:{id:'T',pcm:new Float32Array(22050)},program:{bank:0,banks:[{zones,params}]},groove:{padParams:params}}
 assert.deepEqual(activeRackState(project).regions,[{asset:'target',start:.03,end:.44},null])
 assert.throws(()=>editedRack(project,[{op:'pad',pad:1,loop:true}]))
 const updated={...project,...editedRack(project,[{op:'pad',pad:0,start:.15}])}
 assert.deepEqual(activeRackState(updated).regions[0],{asset:'target',start:.15,end:.44})
 assert.deepEqual(updated.groove.padParams[0],{trimStart:0,trimEnd:0,reverse:true,pitch:-4,loop:true})
 assert.equal(updated.program.banks[0].params,updated.groove.padParams)
 assert.equal(zones[0].start,.02)
 assert.equal(params[0].trimEnd,.04)
})


test('The private studio can check the helper version without starting an investigation',settings,async t=>{
 const {api,requests}=await harness(t,'rack',true)
 assert.equal(await api.checkMac(),28)
 assert.deepEqual(requests,['connect'])
 assert.equal(api.codexRunning,false)
})

test('Private studio runs Codex through the Mac relay with the producer direction and no pasted request',settings,async t=>{
 const {api,requests,events}=await harness(t,'rack',true)
 assert(api.codexAvailable&&api.hosted&&!api.available&&!api.hasKey)
 assert.deepEqual(requests,[])
 assert.equal(await api.runCodex('Program the rack'),'Inspected and reverted.')
 assert.deepEqual(requests.slice(0,2),['connect','start'])
 assert.equal(requests.filter(x=>x==='codex').length,1)
 assert.equal(requests.at(-1),'end')
 assert(events.some(e=>e.kind==='audition'&&e.pcm.length))
 assert(events.some(e=>e.kind==='finding'&&e.finding.note==='Matching cut'))
 assert(events.some(e=>e.kind==='result'))
 assert.equal(api.codexRunning,false)
 assert.equal(api.codexPhase,'')
})

test('Hosted Stop Codex aborts a pending model turn and closes the companion session',settings,async t=>{
 const {api,web,requests}=await harness(t,'wait',true)
 const task=assert.rejects(api.runCodex(),/canceled/)
 await web
 await api.cancelCodex()
 await task
 assert(!api.codexRunning)
 assert.equal(requests.at(-1),'end')
})

for(const hosted of [false,true])test('Pasted links work with catalog and credit search off, exact cues survive and Astra can unload and undo · '+(hosted?'site':'local'),settings,async t=>{
 const {api,requests,crate,stored}=await harness(t,'pasted',hosted)
 const ask='Import https://youtu.be/a_bC1-23D45?t=12&si=tracking and https://music.youtube.com/watch?v=b_bC1-23D45&t=10 then unload the first from Trace and undo.'
 assert.equal(await api.runCodex(ask,false,{limitMinutes:10}),'Used pasted links and unloaded a reference.')
 assert.deepEqual(crate.tracks.map(t=>[t.id,t.start]),[['b_bC1-23D45',10],['a_bC1-23D45',12]])
 assert.equal(stored.length,2)
 assert.equal(requests.filter(r=>r==='candidate').length,1)
 if(hosted)assert(requests.indexOf('candidate')<requests.indexOf('codex'))
})
test('Stop during a submitted link import cancels the request and never starts the model or adds a partial take',settings,async t=>{
 const loading=Promise.withResolvers()
 const {api,requests,stored}=await harness(t,'pasted',true,signal=>{
   loading.resolve(signal)
   return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}))
 })
 const stopped=assert.rejects(api.runCodex('Check https://youtu.be/a_bC1-23D45'),{code:'CANCELED'})
 const signal=await loading.promise
 await api.cancelCodex()
 await stopped
 assert(signal.aborted)
 assert(!requests.includes('codex'))
 assert.equal(stored.length,1)
 assert.equal(api.codexRunning,false)
})
