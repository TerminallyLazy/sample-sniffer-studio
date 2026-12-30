import {test} from 'node:test'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes as strip} from 'node:module'
import assert from 'node:assert/strict'
import {setImmediate as tick} from 'node:timers/promises'

// Real link handling, WAV codec, crate storage and investigation screen.
// Browser APIs, player callbacks and final studio commands stay isolated.
const read=name=>readFileSync(new URL('../src/'+name,import.meta.url),'utf8')
const part=(file,start,end)=>{
 const src=read(file+'.ts'),i=src.indexOf(start),j=src.indexOf(end,i)
 assert.ok(i>=0&&j>i)
 return strip(src.slice(i,j))
}
const startingCollections=JSON.parse(read('assets/collections.json'))
const builtInSignatures=JSON.parse(read('assets/fingerprints.json'))
const build=Function('env','startingCollections','builtInSignatures',[
 'const {window,document,dialog,navigator,location,fetch,openDialog,youtubeApi,openTabCapture,OfflineAudioContext,Worker}=env',
 read('dsp.js'),
 strip(read('state.ts').split('const getSlice=')[0]),
 strip(read('crates.ts').split('let crateSessionOnly')[0]),
 strip(read('linkstore.ts')),
 strip(read('investigate.ts').split('function investigationBar')[0]),
 // Use the production analysis options without a source folder or browser storage.
 readFileSync(new URL('../bridge/signature-titles.mjs',import.meta.url),'utf8').replace(/^export /gm,''),
 strip(read('collectionIndex.ts')),read('recordingCodec.js'),
 strip(read('recordingCatalog.ts')),strip(read('recordingEvidence.ts')),
 part('collections','const titleLibrary=','const playlistPrints='),
 part('sourceLibrary','const sourceFolder=','const localScans='),
 part('research','const trackClues=','function actualRepeats'),
 strip(read('sourceActivity.ts')),
 part('investigate','const investigationLimits=',"$('analyzeTrack').onclick="),
 part('files','async function decode','async function readFiles'),
 strip(read('youtube.ts')),strip(read('unload.ts')),
 `const nil=()=>{},studioBridge={available:env.local,codexAvailable:true,hosted:env.hosted},workScript='',icons={},onReviewHost=!env.local
 const crate=blankCrate(),crateLibrary={crates:[crate]},crateView=()=>crate,crateSessionOnly=true,crateMedia={}
 const track=parseCrateLink('https://youtu.be/a_B-1234567?t=12')
 track.title='Demo track';insertCrateTracks(crate,[track])
 const syncMusic=nil,saveCrates=nil,drawCrate=nil,cratePanel={open:false},localAudition={release:nil},resetSniff=nil,render=nil
 const selectDevice=x=>env.device=x,programDialog=(op,id)=>env.program=[op,id],install=x=>p=x
 const reviewSession=null,reviewBusy=false,story=false,silence=nil,stopSniff=nil,audio=nil,notify=s=>env.notes.push(s)
 const syncWorkspaceControls=nil
 const studioLibraryChoices=async()=>({found:[],unavailable:0}),confirm=()=>true,replaceAfterCheck=cb=>{dialog.close();env.job=cb()}
 const newWork=()=>++generation,finishWork=nil,cancelWork=text=>{throw Error(text)}
 const runAnalysis=(target,refs,range,next)=>{p={...empty(),target,refs};next?.()}
 const launchInvestigation=(direction,online,resuming)=>env.investigation={direction,online,resuming}
 let shelfDOM=''
 return {track,crate,timecode,act:action=>linkedTrackAction(track,action),peek:()=>linkStore.peek(crate,track),project:()=>p,
   lookedUp:()=>noteSourceUse(p.target,'commons',{searches:1}),hasStudioVideo,videoFor,encodeWav,edit:()=>{dirty=true;if(!p.target.pcm.length)p.target.pcm=new Float32Array(44100)}}`
].join('\n'))

function fixture(local=false,hosted=false){
 const ui={},switches=[],dialog=new EventTarget(),window=new EventTarget()
 window.setTimeout=setTimeout
 dialog.close=()=>{dialog.open=false;dialog.dispatchEvent(new Event('close'))}
 const el=()=>({dataset:{},style:{setProperty(){}},append(){},replaceChildren(){},setAttribute(){},setCustomValidity(){},isConnected:true,
   querySelectorAll:()=>switches,insertAdjacentHTML(){},checked:false,hidden:false,textContent:''})
 const pcm=Float32Array.from({length:44100},(_,i)=>.45*Math.cos(i/15))
 const env={pcm,ui,dialog,window,local,hosted,notes:[],captures:[],requests:[],calls:[],location:{origin:'https://example.test'},
  navigator:{mediaDevices:{setCaptureHandleConfig:o=>env.handle=o.handle}},
  document:{getElementById:id=>ui[id],createElement:el,querySelector:()=>local?{content:'nonce'}:null},
  openDialog(title,body){
   dialog.open=true;env.dialogTitle=title;env.dialogBody=body
   for(const [,id] of body.matchAll(/\bid="(\w+)"/g))ui[id]=el()
   for(const [,feed] of body.matchAll(/data-feed="(\w+)"/g)){
    const b=el();switches.push(b);b.dataset.feed=feed;ui[feed]=b
   }
   if(ui.inspectName){ui.inspectName.value='Demo track';ui.inspectRefs.querySelectorAll=()=>[];ui.onlineSources.checked=/id="onlineSources" checked/.test(body)}
  },
  youtubeApi:async()=>({Player:class{
   constructor(frame,{events}){env.player=events}
   seekTo(seconds){env.cue=seconds}
   playVideo(){env.calls.push('play');env.player.onStateChange({data:1})}
   getPlayerState(){return 1}
   pauseVideo(){}
   destroy(){}
  }}),
  async openTabCapture(opts){
   env.captures.push(opts)
   if(env.denied)throw new DOMException('cancel','NotAllowedError')
   return {handle:env.wrong?'different':env.handle,video:opts.video,
    start(){env.calls.push('start');opts.onMeter(.55,1)},
    cancel(){env.calls.push('cancel')},
    async stop(){env.calls.push('stop');return {pcm,video:opts.video?new File(['frames'],'clip.webm',{type:'video/webm'}):undefined}}}
  },
  async fetch(path,options){
   env.requests.push({path,...options})
   if(env.wait)return new Promise((resolve,reject)=>options.signal.addEventListener('abort',()=>reject(Error('aborted'))))
   if(env.offline)return Response.json({error:'Direct import unavailable'},{status:503})
   return new Response(env.encodeWav(pcm),{headers:{'Content-Type':'audio/wav'}})
  },
  Worker:class{postMessage(){}},
  OfflineAudioContext:class{
   async decodeAudioData(bytes){
    const view=new DataView(bytes)
    assert.equal(view.getUint32(24,true),44100)
    const data=Float32Array.from(new Int16Array(bytes,44),v=>v/32768)
    return {length:data.length,duration:data.length/44100,numberOfChannels:1,getChannelData:()=>data}
   }
  }
 }
 return Object.assign(env,build(env,startingCollections,builtInSignatures))
}
async function until(check){
 for(let i=0;i<40&&!check();i++)await tick()
 assert.ok(check(),'Expected the deck to finish its pending action')
}

test('Analysis options keep the chosen time limit and save only current settings',()=>{
 let saved={limitMinutes:5,credits:false,soundFolder:false,autoSources:true,retiredProvider:true}
 const store={getItem:()=>JSON.stringify(saved),setItem:(_,data)=>{saved=JSON.parse(data)}}
 let changes=0
 const options=Function('localStorage','linkIndex','syncWorkspaceControls',
  part('investigate','const investigationLimits=','async function analyzeCrateItem')+
  '\nreturn {field:analysisLimitField,save:saveAnalysisDefaults}')
 const open=()=>options(store,{configureLimit:()=>changes++},()=>{})
 const prefs=open()
 assert.match(prefs.field(),/<option value="5" selected>5 minutes<\/option>/)
 prefs.save(true,0)
 assert.equal(changes,1)
 assert.deepEqual(saved,{credits:true,autoSources:true,soundFolder:false,stemFission:true,limitMinutes:0})
 assert.match(open().field(),/<option value="0" selected>No time limit<\/option>/)
})

test('Chop loads the playing track on pads, then Analyze reuses that exact take and video',async()=>{
 const a=fixture()
 await a.act('chop')
 a.ui.ldVideo.checked=true
 await a.ui.ldStart.onclick()
 assert.equal(a.cue,12)
 assert.equal(a.captures[0].preferCurrentTab,true)
 assert.equal(a.ui.linkDeck.dataset.phase,'recording')
 assert.deepEqual(a.calls,['start','play'])
 a.player.onStateChange({data:0})
 await until(()=>a.program)
 const song=a.project().target
 assert.equal(a.device,'pads')
 assert.deepEqual(a.program,['chop',song.id])
 assert.equal(song.pcm.length,44100)
 assert.deepEqual(song.youtube,{id:a.track.id,start:12,offset:12})
 assert.ok(a.hasStudioVideo('target'))
 assert.equal(a.videoFor(song),a.peek().videoFile)
 await a.act('analyze')
 assert.equal(a.dialogTitle,'Analyze track')
 assert.match(a.dialogBody,/Search by sound/)
 assert.doesNotMatch(a.dialogBody,/id="freshCase"/)
 a.lookedUp()
 a.dialog.close()
 await a.act('analyze')
 assert.match(a.dialogBody,/id="freshCase"/)
 assert.match(a.dialogBody,/No reference files needed/)
 assert.deepEqual([...a.dialogBody.matchAll(/<input type="checkbox" id="([^"]+)"/g)].map(m=>m[1]),
  ['freshCase','onlineSources','lookupSources','catalogSources'])
 assert.match(a.dialogBody,/<option value="0" selected>No time limit<\/option>/)
 assert.equal(a.investigation,undefined)
 a.ui.producerRequest.value='Trace the vocal.'
 a.ui.findAgent.onclick()
 assert.equal(a.investigation.direction,'Trace the vocal.')
 assert.equal(a.investigation.online,true)
 assert.equal(a.project().target.pcm,song.pcm)
 assert.equal(a.captures.length,1)
 assert.equal(a.requests.length,0)
})
test('External tab becomes a reference and repeated Add and Chop preserve an edited target without duplicating audio',async()=>{
 const a=fixture()
 a.edit()
 const project=a.project()
 await a.act('source')
 a.ui.external.onclick()
 await a.ui.ldStart.onclick()
 assert.equal(a.captures[0].preferCurrentTab,false)
 await a.captures[0].onEnd()
 assert.equal(a.device,'sniff')
 assert.equal(project.refs.length,1)
 assert.equal(project.refs[0].youtube.offset,null)
 await a.act('source')
 await a.act('chop')
 assert.equal(a.project(),project)
 assert.equal(project.refs.length,1)
 assert.deepEqual(a.program,['chop',project.refs[0].id])
 assert.equal(a.captures.length,1)
})
test('Mac direct import uses only the ID, then launches the selected analysis without a tab prompt',async()=>{
 const a=fixture(true)
 await a.act('analyze')
 assert.equal(a.requests.length,0)
 await a.ui.ldStart.onclick()
 await until(()=>a.ui.findAgent)
 const [r]=a.requests
 assert.equal(r.path,'/bridge/public-media')
 assert.equal(r.headers['X-Studio-Nonce'],'nonce')
 assert.equal(r.credentials,'omit')
 assert.deepEqual(JSON.parse(r.body),{id:a.track.id,video:false})
 assert.equal(a.captures.length,0)
 assert.equal(a.investigation,undefined)
 a.ui.producerRequest.value='Compare the breaks. https://youtu.be/AAA_bBBcccD'
 a.ui.producerRequest.oninput()
 assert.equal(a.ui.youtubeSources,undefined)
 assert.equal(a.ui.linkedHint.hidden,false)
 assert.match(a.ui.linkedCount.textContent,/Astra will load/)
 assert.equal(a.requests.length,1)
 a.ui.findAgent.onclick()
 await a.job
 assert.equal(a.project().target.youtube.offset,0)
 assert.equal(a.project().target.pcm.length,44100)
 assert.equal(a.investigation.direction,'Compare the breaks. https://youtu.be/AAA_bBBcccD')
 assert.equal(a.investigation.resuming,false)
})
test('Failed direct import returns to the same track for tab sampling without starting a share',async()=>{
 const a=fixture(true);a.offline=true
 await a.act('chop')
 await a.ui.ldStart.onclick()
 await until(()=>a.ui.ldMessage.textContent.includes('Direct import unavailable'))
 assert.equal(a.captures.length,0)
 assert.equal(a.ui.linkDeck.dataset.phase,'ready')
 a.ui.external.onclick()
 await a.ui.ldStart.onclick()
 await a.ui.ldDone.onclick()
 assert.equal(a.device,'pads')
 assert.equal(a.peek().videoId,a.track.id)
})
test('Denied or wrong tab, cancel during sampling, and aborted import cannot save or change projects',async()=>{
 const a=fixture(),prior=a.project()
 await a.act('source')
 a.denied=true;await a.ui.ldStart.onclick()
 assert.equal(a.ui.linkDeck.dataset.phase,'ready')
 a.denied=false;a.wrong=true;await a.ui.ldStart.onclick()
 assert.equal(a.ui.linkDeck.dataset.phase,'ready')
 assert.deepEqual(a.calls,['cancel'])
 a.wrong=false;await a.ui.ldStart.onclick()
 a.ui.ldCancel.onclick()
 await a.captures.at(-1).onEnd()
 assert.equal(a.peek(),undefined)
 assert.equal(a.project(),prior)
 assert.equal(a.project().refs.length,0)
 const b=fixture(true);b.wait=true
 await b.act('analyze')
 void b.ui.ldStart.onclick()
 b.ui.ldCancel.onclick()
 await tick()
 assert.ok(b.requests[0].signal.aborted)
 assert.equal(b.peek(),undefined)
 assert.equal(b.investigation,undefined)
})
test('The deck drops long silence for audio only and keeps the video timeline intact',async()=>{
 for(const video of [false,true]){
  const a=fixture()
  a.pcm.fill(0,0,8820);a.pcm.fill(0,35280)
  await a.act('chop')
  a.ui.ldVideo.checked=video
  await a.ui.ldStart.onclick()
  await a.ui.ldDone.onclick()
  const {pcm}=a.project().target
  if(video)assert.equal(pcm.length,44100)
  else assert.ok(pcm.length>=26460&&pcm.length<30000)
  assert.equal(a.peek().duration,pcm.length/44100)
  assert.equal(a.hasStudioVideo('target'),video)
 }
})

test('Switching away from a pending Mac import hands the same cue to the YouTube tab',async()=>{
 const a=fixture(true)
 a.wait=true
 await a.act('chop')
 void a.ui.ldStart.onclick()
 assert.equal(a.timecode(5,0),'00:05')
 assert.equal(a.timecode(59.999,0),'01:00')
 assert.equal(a.timecode(60.32),'01:00.32')
 assert.equal(a.ui.external.disabled,false)
 a.ui.external.onclick()
 await tick()
 assert.ok(a.requests[0].signal.aborted)
 assert.equal(a.ui.ldStart.textContent,'Share YouTube tab')
 assert.match(a.ui.ldPicture.innerHTML,/12s/)
 await a.ui.ldStart.onclick()
 await a.ui.ldDone.onclick()
 assert.equal(a.device,'pads')
 assert.equal(a.project().target.youtube.offset,null)
 assert.equal(a.peek().start,12)
})

test('A captured take reaches the actual pad bank, arrangement, agent WAV and reopened project',async()=>{
 const a=fixture()
 for(let i=0;i<a.pcm.length;i++)a.pcm[i]*=.1+.9*i/a.pcm.length
 await a.act('chop')
 a.ui.external.onclick()
 await a.ui.ldStart.onclick()
 await a.ui.ldDone.onclick()
 const create=Function('project',[
  read('dsp.js'),read('groove.js'),read('project.ts'),
  strip(read('state.ts').split('function notify(')[0]),
  strip(read('engine.ts').split('let mixPeaks=')[0]),
  part('rack','function stampPad()','let midiHub='),
  part('agent','const toB64=','function reviewPacket'),
  strip(read('investigate.ts').split('type TrackChoice')[0]),
  `p=project;Object.assign(p,readRackFields(p,p))
   const playing=false,commit=fn=>fn(),currentTime=()=>pos,seek=t=>pos=t,notify=()=>{}
   let sourceKey=''
   return {p,place:i=>{padIndex=i;stampPad()},investigationMedia,serializeProject,deserializeProject,mix,encodeWav}`
 ].join('\n'))
 const m=create(a.project())
 const zones=m.p.program.banks[0].zones
 assert.equal(zones.filter(Boolean).length,16)
 assert.equal(zones[0].start,0)
 assert.equal(zones[15].end,1)
 m.place(12);m.place(0);m.place(12)
 assert.deepEqual(m.p.slices.map(x=>x.start),[zones[12].start,0,zones[12].start])
 const project=await m.deserializeProject(m.serializeProject(m.p))
 assert.deepEqual(project.target.youtube,m.p.target.youtube)
 assert.deepEqual(project.clips.map(x=>x.slice),project.slices.map(x=>x.id))
 const reference=await m.investigationMedia({asset:'target',start:0,duration:1})
 assert.deepEqual(Buffer.from(reference.wav,'base64'),Buffer.from(m.encodeWav(m.p.target.pcm)))
 const output=await m.investigationMedia({asset:'rebuild',start:0,duration:1})
 assert.notEqual(output.wav,reference.wav)
 assert.ok(output.pcm.some(v=>Math.abs(v)>.1))
})

