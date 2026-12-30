// In-memory route integration. Request/Response are local values, never fetched.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {route} from '../src/session.mjs';
import {makeNoise,mix} from './signals.js';

class MemoryBucket {
  data = new Map();
  versions = new Map();
  async put(key, body, options) {
    if(options?.onlyIf && (!this.data.has(key) || this.versions.get(key)!==options.onlyIf.etagMatches))return null;
    this.data.set(key, body);
    const etag=crypto.randomUUID();
    this.versions.set(key,etag);
    return {etag};
  }
  async get(key) {
    const data = this.data.get(key);
    return data === undefined ? null : {etag:this.versions.get(key),json: async () => JSON.parse(data)};
  }
  async delete(keys) {
    for (const key of [keys].flat()) this.data.delete(key);
  }
}

const origin = 'https://studio.test';
const owner = {'oai-authenticated-user-id':'producer-1'};
const headers = {'Content-Type':'application/json', Origin:origin,...owner};
const ttl = 30 * 60 * 1000;

// Tiny, distinguishable mono WAVs let the listener test identify any reordering.
function excerpt(sample) {
  const bytes = Buffer.alloc(46);
  bytes.write('RIFF'); bytes.writeUInt32LE(38, 4); bytes.write('WAVEfmt ', 8);
  bytes.writeUInt32LE(16, 16); bytes.writeUInt16LE(1, 20); bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(44100, 24); bytes.writeUInt32LE(88200, 28);
  bytes.writeUInt16LE(2, 32); bytes.writeUInt16LE(16, 34);
  bytes.write('data', 36); bytes.writeUInt32LE(2, 40); bytes.writeInt16LE(sample, 44);
  return bytes.toString('base64');
}
const packet = {
  doc: {
    bpm:120, length:4, timebase:'seconds', source:'Reference recordings',
    clips:['c1','c2'].map((id,i) => ({id, slice:i ? 'B':'A', at:i/2, rate:1,
      pitch:0, gain:1, reverse:false, score:0.88})),
    slices:[{id:'A',asset:'ref',start:1,end:1.5},{id:'B',asset:'ref',start:1.5,end:2}]
  },
  wave:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFAAH/VscvDQAAAABJRU5ErkJggg==',
  previews:[
    {id:'c1',audio:[101,102,103].map(excerpt)},
    {id:'c2',audio:[201,202,203].map(excerpt)}
  ]
};
function studio() {
  const bucket = new MemoryBucket();
  const request = (path, payload, h=headers) => route(
    new Request(origin + path,{method:'POST',headers:h,body:JSON.stringify(payload)}),
    {BUCKET:bucket}
  );
  async function review(action,payload) {
    const response = await request('/review/' + action, payload);
    assert.equal(response.status,200);
    assert.equal(response.headers.get('cache-control'),'no-store');
    return response.json();
  }
  let n=0;
  async function rpc(method,params={}) {
    const id = ++n;
    const response = await request('/mcp',{jsonrpc:'2.0',id,method,params},
      {'Content-Type':'application/json',...owner});
    assert.equal(response.status,200);
    const payload = await response.json();
    assert.equal(payload.jsonrpc,'2.0');
    assert.equal(payload.id,id);
    return payload;
  }
  const call = async (name,args) => (await rpc('tools/call',{name,arguments:args})).result;
  const start = () => review('start',packet);
  const stage = (code,edits=[{clip:'c1',reverse:true}]) =>
    call('stage_chops',{code,edits,note:'The reversed tail lines up with the attack.'});
  const poll = async code => (await review('poll',{code})).proposal;
  return {bucket,request,review,rpc,call,start,stage,poll};
}

test('MCP discovery, initialization, notification, ping, tool listing and method errors', async () => {
  const {rpc,request,bucket}=studio();
  const discovery=(await rpc('server/discover')).result;
  assert.ok(discovery.supportedVersions.length);
  assert.ok(discovery.capabilities.tools);
  const protocolVersion=discovery.supportedVersions[0];
  const init=(await rpc('initialize',{protocolVersion})).result;
  assert.equal(init.serverInfo.name,'Sample Sniffer');
  assert.equal(init.protocolVersion,protocolVersion);
  assert.ok(init.capabilities.tools);
  const notification=await request('/mcp',{jsonrpc:'2.0',method:'notifications/initialized'});
  assert.equal(notification.status,202);
  assert.equal(await notification.text(),'');
  assert.deepEqual((await rpc('ping')).result,{});
  const tools=(await rpc('tools/list')).result.tools;
  const discoverySchema=tools.find(tool=>tool.name==='discover_audio').inputSchema
  assert.deepEqual(discoverySchema.properties.provider.enum,['both','commons','archive'])
  assert.deepEqual(discoverySchema.required,['code','query'])
  assert.deepEqual(tools.map(tool=>tool.name).sort(),['acquire_audio','collect_window','control_studio','discover_audio','inspect_session','listen_chop','rank_candidates','record_finding','request_window','review_sources','stage_chops','trace_sources']);
  assert.deepEqual(tools.find(t=>t.name==='review_sources').inputSchema.required,['code','id','mapRevision','reviews'])
  assert.ok(tools.find(t=>t.name==='control_studio').inputSchema.properties.action.enum.includes('trace'));
  for (const tool of tools) {
    assert.ok(tool.inputSchema.required.includes('code'));
    assert.equal(tool.inputSchema.additionalProperties,false);
    assert.equal(tool.annotations.readOnlyHint,['inspect_session','listen_chop'].includes(tool.name));
  }
  assert.equal((await rpc('unknown')).error.code,-32601);
  assert.equal(bucket.data.size,0);
});

test('Inspect and listen return only the requested document, PNG and ordered WAV excerpts', async () => {
  const {bucket,call,start,poll}=studio();
  const before=Date.now();
  const {code,expires}=await start();
  assert.match(code,/^[a-f0-9]{32}$/);
  assert.ok(expires>=before+ttl && expires<=Date.now()+ttl);
  assert.equal(await poll(code),null);
  const snapshot=new Map(bucket.data);
  const inspected=await call('inspect_session',{code});
  assert.equal(inspected.content.length,2);
  assert.deepEqual(JSON.parse(inspected.content[0].text),packet.doc);
  assert.deepEqual(inspected.content[1],{type:'image',mimeType:'image/png',data:packet.wave});
  const listened=await call('listen_chop',{code,clip:'c2'});
  assert.equal(listened.content[0].type,'text');
  assert.deepEqual(listened.content.slice(1),
    packet.previews[1].audio.map(data=>({type:'audio',mimeType:'audio/wav',data})));
  for (const [name,args] of [
    ['listen_chop',{code,clip:'absent'}], ['inspect_session',{code:'bad'}],
    ['inspect_session',{code:'0'.repeat(32)}], ['unknown',{code}]
  ]) {
    const failed=await call(name,args);
    assert.equal(failed.isError,true);
    assert.deepEqual(failed.content.map(block=>block.type),['text']);
  }
  for(const [k,v] of snapshot)if(!k.endsWith('/activity'))assert.equal(bucket.data.get(k),v)
  const log=JSON.parse(bucket.data.get('review/'+code+'/activity'))
  assert.deepEqual(log.events.map(e=>e.clip),['c2'])
});

test('Staging replaces only the pending proposal and leaves both the original and other sessions unchanged',async()=>{
  const {start,stage,poll,call}=studio();
  const {code,expires}=await start();
  const other=await start();
  assert.notEqual(code,other.code);
  const edits=[{clip:'c1',at:1.5,rate:2,reverse:true,gain:0.6},{clip:'c2',slice:'A',pitch:3,mute:false}];
  assert.ok(!(await stage(code,edits)).isError);
  const one=await poll(code);
  assert.equal(one.expires,expires);
  assert.deepEqual(one.edits,edits);
  assert.match(one.note,/reversed tail/);
  assert.ok(one.revision);
  assert.equal(await poll(other.code),null);
  const replacement=[{clip:'c1',mute:true}];
  assert.ok(!(await stage(code,replacement)).isError);
  const two=await poll(code);
  assert.notEqual(two.revision,one.revision);
  assert.deepEqual(two.edits,replacement);
  const result=await call('inspect_session',{code});
  assert.deepEqual(JSON.parse(result.content[0].text),packet.doc);
});

test('Invalid edits cannot replace a pending proposal', async () => {
  const {start,stage,poll}=studio();
  const {code}=await start();
  await stage(code);
  const proposal=await poll(code);
  for (const edits of [
    [],Array(25).fill({clip:'c1',pitch:1}),[{clip:'absent',at:1}],
    [{clip:'c1',slice:'missing'}],[{clip:'c1',at:-1}],[{clip:'c1',at:4.1}],
    [{clip:'c1',pitch:13}],[{clip:'c1',rate:0}],[{clip:'c1',gain:2.1}],
    [{clip:'c1',reverse:true},{clip:'c2',pitch:'3'}]
  ]) {
    assert.equal((await stage(code,edits)).isError,true);
    assert.deepEqual(await poll(code),proposal);
  }
});

test('Expired sessions refuse further listening or staging and remove both stored records on access', async t=>{
  let now=1800000000000;
  t.mock.method(Date,'now',()=>now);
  const {start,stage,poll,bucket,call}=studio();
  const {code,expires}=await start();
  assert.equal(expires,now+ttl);
  await stage(code);
  now=expires-1;
  assert.ok((await poll(code)).revision);
  now=expires+1;
  assert.equal((await call('listen_chop',{code,clip:'c1'})).isError,true);
  assert.equal(bucket.data.size,0);
  assert.equal(await poll(code),null);
  assert.equal((await stage(code)).isError,true);
});

test('End review removes audio and proposals, is idempotent, and preserves other sessions', async () => {
  const {start,stage,poll,bucket,call,review}=studio();
  const {code}=await start();
  const other=await start();
  await stage(code);
  await stage(other.code);
  for(let i=0;i<2;i++)assert.deepEqual(await review('stop',{code}),{ok:true});
  assert.equal(await poll(code),null);
  assert.equal((await call('inspect_session',{code})).isError,true);
  assert.equal((await stage(code)).isError,true);
  assert.ok((await poll(other.code)).revision);
  assert.ok(!(await call('inspect_session',{code:other.code})).isError);
  await review('stop',other);
  assert.equal(bucket.data.size,0);
});

test('Studio routes reject foreign or absent Origin, non-JSON bodies and oversized packets', async () => {
  const {start,stage,bucket,request}=studio();
  const {code}=await start();
  await stage(code);
  const before=new Map(bucket.data);
  for (const [path,data] of [['/review/start',packet],['/review/stop',{code}],['/review/poll',{code}]]) {
    for (const h of [{...headers,Origin:'https://elsewhere.test'},{'Content-Type':'application/json'},
      {...headers,'Content-Type':'text/plain'}]) {
      assert.equal((await request(path,data,h)).status,403);
    }
  }
  assert.equal((await request('/review/start',packet,{...headers,'Content-Length':'7000001'})).status,413);
  assert.equal((await request('/review/start',{...packet,previews:[{id:'c1',audio:[]}]})).status,400);
  assert.equal((await request('/review/start',{...packet,doc:{...packet.doc,clips:Array(25).fill(packet.doc.clips[0])}})).status,400);
  assert.equal((await route(new Request(origin+'/review/poll'),{BUCKET:bucket})).status,405);
  assert.deepEqual(bucket.data,before);
});

test('Audition receipts follow real tool calls and are removed with the review',async()=>{
 const {start,call,review,bucket}=studio()
 const {code}=await start()
 for(const clip of ['c2','c1','c2'])await call('listen_chop',{code,clip})
 const poll=await review('poll',{code})
 assert.deepEqual(poll.events.map(e=>e.clip),['c2','c1','c2'])
 assert.equal(new Set(poll.events.map(e=>e.id)).size,3)
 assert.equal(poll.proposal,null)
 await review('stop',{code})
 assert.equal(bucket.data.size,0)
})

const live={
 mode:'target',position:0,playing:false,looping:true,range:[0,4],selection:'c1',
 windows:['crate','arrangement','sampler','output','agent'],pads:['A','B','X'],
 mix:{volume:.78,muted:0,low:0,high:0},last:null
}
test('Only the originating signed-in producer can use a code. Review-only sessions never accept control',async()=>{
 const {review,request,call,start,bucket}=studio()
 const {code}=await start()
 const before=new Map(bucket.data)
 const input={code,action:'play'}
 assert.equal((await call('control_studio',input)).isError,true)
 await review('poll',{code,live})
 assert.equal((await call('control_studio',input)).isError,true)
 for(const id of ['','producer-2']){
   const foreign={...headers,'oai-authenticated-user-id':id}
   const payload={jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'inspect_session',arguments:{code}}}
   const denied=await (await request('/mcp',payload,foreign)).json()
   assert.equal(denied.result.isError,true)
   for(const action of ['poll','stop'])assert.equal((await request('/review/'+action,{code},foreign)).ok,false)
 }
 assert.equal((await request('/review/start',{...packet,live},{'Content-Type':'application/json',Origin:origin})).status,403)
 assert.deepEqual(bucket.data,before)
})
test('Live control shares only listed pads and valid controls. Pending commands wait for browser confirmation',async()=>{
 const {review,call,bucket,stage}=studio()
 const {code}=await review('start',{...packet,live})
 const inspect=async()=>JSON.parse((await call('inspect_session',{code})).content[0].text)
 const initial=await inspect()
 assert.deepEqual(initial.live.pads,['A','B'])
 assert.deepEqual(initial.live.mix,live.mix)
 assert.equal(initial.live.connected,true)
 assert.equal(initial.live.last,null)
 assert.equal(initial.live.owner,undefined)
 const send=args=>call('control_studio',{code,...args})
 for(const args of [
  {action:'apply'}, {action:'stage'}, {action:'play',value:1},
  {action:'seek',value:6},{action:'seek',value:-.1},{action:'seek'},
  {action:'loop',value:.5},{action:'mode',target:'edit'},
  {action:'focus',target:'../../code'},{action:'pad',target:'X'},
  {action:'audition',target:'unknown'},{action:'tile',target:'crate'},
  {action:'mix',target:'muted',value:.5},{action:'mix',target:'high',value:13},
  {action:'mix',target:'volume',value:1.1},{action:'mix',target:'__proto__',value:1},
  {action:'mix',target:'low',value:'5'},{action:'play',extra:'ignored?'}
 ])assert.equal((await send(args)).isError,true,JSON.stringify(args))
 let snapshot={...live}
 for(const args of [
  {action:'seek',value:1.25},{action:'play'},{action:'pause'},{action:'loop',value:0},
  {action:'mode',target:'rebuild'},{action:'audition',target:'c1'},
  {action:'pad',target:'A'},{action:'focus',target:'sampler'},{action:'tile'},
  {action:'mix',target:'volume',value:.5},{action:'mix',target:'muted',value:1},
  {action:'mix',target:'low',value:-8},{action:'mix',target:'high',value:6}
 ]){
  const queued=JSON.parse((await send(args)).content[0].text)
  assert.equal(queued.status,'queued')
  assert.equal((await send({action:'play'})).isError,true)
  const pending=await review('poll',{code,live:snapshot})
  assert.deepEqual(pending.command,{...args,id:queued.id,validUntil:queued.validUntil})
  snapshot={...snapshot,position:1.25,last:{id:queued.id,status:'applied'}}
  assert.equal((await review('poll',{code,live:snapshot})).command,null)
  const result=await inspect()
  assert.equal(result.live.position,1.25)
  assert.deepEqual(result.live.last,snapshot.last)
  assert.deepEqual(result.clips,packet.doc.clips)
 }
 await stage(code)
 assert.deepEqual((await inspect()).clips,packet.doc.clips)
 assert.equal((await review('poll',{code,live:snapshot})).proposal.edits[0].reverse,true)
 await review('stop',{code})
 assert.equal(bucket.data.size,0)
 assert.equal((await send({action:'play'})).isError,true)
})
test('Expired live commands are skipped and a disconnected browser cannot receive more',async t=>{
 let now=1800000000000
 t.mock.method(Date,'now',()=>now)
 const {review,call,bucket}=studio()
 const {code,expires}=await review('start',{...packet,live})
 const send=()=>call('control_studio',{code,action:'play'})
 const races=await Promise.all([send(),send()])
 assert.equal(races.filter(r=>!r.isError).length,1)
 now+=13000
 assert.equal((await send()).isError,true)
 const state=JSON.parse((await call('inspect_session',{code})).content[0].text)
 assert.equal(state.live.connected,false)
 assert.equal((await review('poll',{code,live})).command,null)
 assert.ok(!(await send()).isError)
 now=expires+1
 assert.equal((await send()).isError,true)
 assert.equal(bucket.data.size,0)
})

// Drive the actual browser controller through the Worker routes without a
// network, model, external recording or browser audio device.
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
const dspSource=readFileSync(new URL('../src/dsp.js',import.meta.url),'utf8')
const forensics=Function(dspSource+'\n'+readFileSync(new URL('../src/forensics.js',import.meta.url),'utf8')+'\nreturn forensics')()
const browserTS=file=>stripTypeScriptTypes(readFileSync(new URL('../src/'+file+'.ts',import.meta.url),'utf8'))
const catalogSource=browserTS('catalog')
const mediaSource=browserTS('investigate')
const agentSource=browserTS('agent')
const crateSource=browserTS('crates').split('let crateSessionOnly')[0]
const linkSource=browserTS('youtube')
const candidateSource=browserTS('candidates').split('document.addEventListener')[0]
const traceSource=[browserTS('traceData'),browserTS('perception'),browserTS('sourceLinks').split('function syncSourceLinks(')[0]].join('\n')
const scan=Function('forensics',[dspSource,...['passageScan','reconcile'].map(n=>readFileSync(new URL('../src/'+n+'.js',import.meta.url),'utf8')),
 'return (target,refs)=>reconcileChops(target,refs,[],undefined,passageScan)'].join('\n'))(forensics)
function browserClient(server,allow=true,publicFetch=null){
 const trace={active:false,isolated:false,clip:'c1'}
 const elements={liveOpt:{checked:allow},listenLive:{},agentLabel:{},reviewLine:{},reviewLive:{hidden:true}}
 const project={...structuredClone(packet.doc),target:{id:'test'},range:[0,4]}
 const record=[],timers=[]
 const document={createElement:()=>({
   getContext:()=>({fillText(){},fillRect(){}}),
   toDataURL:type=>type==='image/jpeg'?'data:image/jpeg;base64,/9j/AA==':'data:image/png;base64,'+packet.wave
 })}
 const status={mode:'target',position:0,playing:false,selected:'c1',looping:true}
 const fetch=(url,request)=>publicFetch&&url.startsWith('https:')?publicFetch(url,request):server.request(url,JSON.parse(request.body))
 const events={},evidence=[]
 const rack={active:true,device:'pads',kit:'808',bank:0,assigned:[0,1],enabled:true}
 const client=new Function('forensics','window','location','document','$','p','deskMetadata','deskAction','fetch',
  'setTimeout','clearTimeout','record','status',
  dspSource + '\n' + catalogSource + `
  let dirty=false,sniffSession=0,sniffRunning=false,sniffResidual=false,sniffRank=null,sniffChoice=0
  const render=()=>{}
  const decode=async file=>({id:'catalog-ref',name:file.name,pcm:p.target.pcm.map(v=>v*.7)})
  const navigator={sendBeacon:(url,blob)=>record.push({url,blob})}
  const localStorage={getItem(){return null},setItem(){},removeItem(){}}
  const dialog={open:false,querySelector:()=>true,close(){}},cratePanel={open:false}
  let drag=null,story=null,busy=false,playing=false,audition=null,selected='c1',mode='target',looping=true
  const currentTime=()=>status.position,projectEnd=()=>4,ordered=()=>p.clips,duration=()=>.5,isMix=()=>false
  p.target.pcm=Float32Array.from({length:44100},(_,i)=>.4*Math.sin((i%22050)/20))
  p.target.name='Test song';p.refs=[]
  const clamp=(x,a,b)=>Math.max(a,Math.min(b,x)),id=()=>crypto.randomUUID(),secs=a=>a.pcm.length/44100,assets=()=>[p.target,...p.refs],hasStudioVideo=asset=>asset==='target'||asset===p.target.id
  const studioAsset=key=>key==='target'?p.target:p.refs.find(x=>x.id===key)
  const studioFiles=new WeakMap(),videoFor=a=>studioFiles.get(a.pcm),studioStills=async(raw,time)=>[{time,data:'/9j/AA=='}]
  `+mediaSource.slice(mediaSource.indexOf('async function investigationMedia'),mediaSource.indexOf('const trackName='))+`
  let sourceKey='',allCopies=false
  const cutAudio=()=>p.target.pcm,rendered=cutAudio,frame=v=>Math.round(v*44100)
  const getSlice=id=>p.slices.find(s=>s.id===id)
  const colorOf=()=>'red'
  const audio=()=>{},openDialog=()=>{},btn=()=>'',notify=msg=>record.push({notify:msg})
  const changeMode=v=>{status.mode=mode=v},seek=v=>status.position=v
  const startMain=()=>status.playing=playing=true,togglePlay=()=>status.playing=playing=!playing
  const act=a=>{if(a==='loop')status.looping=looping=!looping}
  const pick=c=>status.selected=selected=c.id,preview=(c,kind)=>record.push({clip:c.id,kind})
  const commit=fn=>fn(),esc=x=>x,timecode=x=>x
  `+crateSource+'\n'+
   linkSource.slice(linkSource.indexOf('const linkTag='),linkSource.indexOf('function linkBlocked'))+candidateSource+`
  const crateLibrary={crates:[blankCrate()]},crateView=()=>crateLibrary.crates[0],saveCrates=()=>{}
  const takes=new Map(),page='gallery',linkStore={peek:(_,t)=>takes.get(t.id),get:async(_,t)=>takes.get(t.id)}
  `+agentSource+'\n'+browserTS('progress')+'\n'+browserTS('quickscan')+'\n'+traceSource+`
  const syncSourceLinks=()=>{},sourceMapOpen=()=>false,studioRun={project:p,reviews:new Map()}
  const loadTrace=data=>linkIndex={...newLinkIndex(p),refs:p.refs.slice(),buffers:p.refs.map(a=>a.pcm),...data}
  return {startReview,startInvestigation,pollReview,endReview,proposalList,getInvestigationFindings,
    loadTrace,traceReview,studioRun,
    session:()=>reviewSession,crateView,takes,runLiveCommand,accept:()=>auditionEdits(true),
    proposal:()=>proposal,setBusy:v=>busy=v}`
 )(forensics,{addEventListener(k,v){events[k]=v},dispatchEvent(e){if(e.type==='studio-evidence')evidence.push(e.detail)}},{protocol:'https:',origin:'https://sample-sniffer-studio.terminallylazy.chatgpt.site'},document,id=>elements[id],project,
  ()=>({...live,trace,rack}),command=>{
    record.push(command)
    if(command.action==='trace'){
      const t=command.target
      trace.active=t!=='studio'
      if(t==='all'||t==='isolate')trace.isolated=t==='isolate'
      if(t.startsWith('clip:'))trace.clip=t.slice(5)
    }
  },fetch,fn=>timers.push(fn),()=>{},record,status)
 return {client,elements,project,record,status,trace,events,evidence,rack}
}
test('Browser executes a command only once, reports acknowledgments and requires approval for edits',async()=>{
 const server=studio()
 const {client,elements,record,project,status}=browserClient(server)
 await client.startReview()
 await new Promise(resolve=>setImmediate(resolve))
 assert.equal(elements.reviewLive.hidden,false,JSON.stringify(record))
 const current=client.session()
 const {code}=current
 for(const args of [
  {action:'play'},{action:'pause'},{action:'seek',value:1},{action:'mode',target:'rebuild'},
  {action:'loop',value:0},{action:'audition',target:'c2'},{action:'pad',target:'B'},
  {action:'mix',target:'high',value:3},{action:'tile'},{action:'focus',target:'agent'}
 ]){
  const sent=await server.call('control_studio',{code,...args})
  assert.ok(!sent.isError,sent.content[0].text)
  const message=JSON.parse(sent.content[0].text)
  await client.pollReview()
  const count=record.length
  client.runLiveCommand(current,{...message,...args})
  assert.equal(record.length,count)
  await client.pollReview()
  const shared=JSON.parse((await server.call('inspect_session',{code})).content[0].text)
  assert.deepEqual(shared.live.last,{id:message.id,status:'applied'})
  assert.equal(shared.live.playing,status.playing)
 }
 assert.deepEqual(status,{mode:'rebuild',position:1,playing:false,selected:'c2',looping:false})
 assert.equal(record[0].kind,'compare')
 assert.deepEqual(record.slice(1).map(r=>r.action),['pad','mix','tile','focus'])
 client.setBusy(true)
 await server.call('control_studio',{code,action:'play'})
 await client.pollReview()
 assert.equal(current.last.status,'busy')
 assert.equal(status.playing,false)
 client.setBusy(false)
 await server.stage(code)
 await client.pollReview()
 assert.equal(project.clips[0].reverse,false)
 assert.equal(client.proposalList()[0].reverse,true)
 assert.equal(project.clips[0].reverse,false)
 client.accept()
 assert.equal(project.clips[0].reverse,true)
 assert.equal(current.live,false)
 await new Promise(resolve=>setImmediate(resolve))
 assert.equal(client.session(),null)
 assert.equal(server.bucket.data.size,0)
})
test('Browser rejects stale commands on local changes and ignores a reply after End review',async()=>{
 const server=studio()
 const {client,project,status}=browserClient(server)
 await client.startReview()
 await new Promise(resolve=>setImmediate(resolve))
 const current=client.session(),code=current.code
 await server.call('control_studio',{code,action:'play'})
 project.clips[0].pitch=2
 await client.pollReview()
 assert.equal(status.playing,false)
 assert.equal(server.bucket.data.size,0)
 assert.equal(client.session(),null)
 client.runLiveCommand(current,{id:'late',action:'play',validUntil:Date.now()+10000})
 assert.equal(status.playing,false)
})

test('Live trace follows repeated placements, hides unshared IDs and checks selection at delivery',async()=>{
 const server=studio()
 const {client,project,record,trace}=browserClient(server)
 project.clips[1].slice='A'
 trace.clip='outside-the-shared-loop'
 await client.startReview()
 await new Promise(resolve=>setImmediate(resolve))
 const current=client.session(),code=current.code
 const read=async()=>JSON.parse((await server.call('inspect_session',{code})).content[0].text)
 const send=(target,params={})=>server.call('control_studio',{code,action:'trace',target,...params})
 const orig=await read()
 assert.deepEqual(orig.live.trace,{active:false,isolated:false,clip:null})
 assert.ok(!JSON.stringify(orig).includes('outside-the-shared-loop'))
 for(const id of ['B','fake','clip:outside-the-shared-loop','isolate','clip:','clip:clip:c2','../map',null]){
   assert.equal((await send(id)).isError,true)
 }
 assert.equal((await send('map',{value:0})).isError,true)
 async function run(target,expected,hook=()=>{}){
   const sent=await send(target)
   assert.ok(!sent.isError,sent.content[0].text)
   const {id}=JSON.parse(sent.content[0].text)
   hook()
   await client.pollReview()
   await client.pollReview()
   const doc=await read()
   assert.deepEqual(doc.live.last,{id,status:expected})
   assert.deepEqual(doc.clips,orig.clips)
   return doc.live.trace
 }
 assert.equal((await run('map','applied')).active,true)
 assert.equal((await run('clip:c2','applied')).clip,'c2')
 assert.equal((await run('isolate','failed',()=>{trace.clip='c1'})).isolated,false)
 assert.equal((await run('isolate','applied')).isolated,true)
 assert.equal((await run('all','applied')).isolated,false)
 await run('fit','applied')
 assert.equal((await run('studio','applied')).active,false)
 assert.deepEqual(record.map(r=>r.target),['map','clip:c2','isolate','all','fit','studio'])
 client.runLiveCommand(current,{id:'unexpected',action:'trace',target:'clip:outside-the-shared-loop',validUntil:Date.now()+1000})
 assert.equal(current.last.status,'failed')
 assert.equal(record.length,6)
 await client.endReview()
})

test('The server strips stray trace metadata and handles older browsers without a map',async()=>{
 const {review,call}=studio()
 const {code}=await review('start',{...packet,live})
 const send=target=>call('control_studio',{code,action:'trace',target})
 assert.equal((await send('map')).isError,true)
 await review('poll',{code,live:{...live,trace:{active:true,isolated:true,clip:'private',note:'not shared'}}})
 const doc=JSON.parse((await call('inspect_session',{code})).content[0].text)
 assert.deepEqual(doc.live.trace,{active:true,isolated:true,clip:null})
 assert.equal((await send('isolate')).isError,true)
 assert.equal((await send('private')).isError,true)
 assert.equal((await send('c1')).isError,undefined)
})

const investigation={assets:[
 {asset:'target',id:'test',name:'Title.wav',seconds:4,video:true},
 {asset:'rebuild',id:'rebuild',name:'Layer',seconds:4,video:false},
 {asset:'ref',id:'ref',name:'Target source',seconds:3,video:false}
]}
const windowRequest={asset:'target',start:1,duration:2,frames:true}
const finding={note:'Potential bass source',confidence:'web lead',reason:'Release notes list the same player.',urls:['https://example.org/credits'],start:.5}
const insert={op:'insert',asset:'target',start:0,end:.25,at:.5,gain:.9}
test('Only a live investigation may ask for arbitrary audio, images, new slices and notes',async()=>{
 const {review,request,call,stage}=studio()
 const plain=await review('start',{...packet,live})
 for(const [name,args] of [['request_window',windowRequest],['collect_window',{id:'x'}],['record_finding',finding],['trace_sources',{}],['review_sources',{}]]){
   assert.equal((await call(name,{...args,code:plain.code})).isError,true)
 }
 assert.equal((await stage(plain.code,[insert])).isError,true)
 assert.equal((await request('/review/start',{...packet,investigation})).status,400)
 const {code}=await review('start',{...packet,live,investigation})
 const send=(args={})=>call('request_window',{code,...windowRequest,...args})
 for(const args of [{asset:'ref'},{asset:'missing',frames:false},{duration:12.1},{duration:.2},{start:-1},{start:4},{frames:2},{edits:[insert]},{edits:[insert],duration:5,frames:false}]){
  assert.equal((await send(args)).isError,true)
 }
 for(const bad of [{asset:'missing'},{start:-1},{end:9},{at:8},{at:0},{at:undefined},{end:.001}]){
  assert.equal((await stage(code,[{...insert,...bad}])).isError,true)
 }
 for(const bad of [{confidence:'true'},{urls:[]},{urls:['javascript:alert(0)']},{urls:['https://name:secret@example.org']},{reason:''}]){
  assert.equal((await call('record_finding',{code,...finding,...bad})).isError,true)
 }
 const started=await send()
 const {id}=JSON.parse(started.content[0].text)
 assert.ok(id)
 assert.equal((await send()).isError,true)
 const collect=()=>call('collect_window',{code,id})
 assert.equal(JSON.parse((await collect()).content[0].text).status,'pending')
 const pending=await review('poll',{code,live})
 assert.equal(pending.media.id,id)
 const result={wav:excerpt(1),stills:[{time:1,data:'/9j/AA=='}],start:1,duration:2}
 assert.equal((await request('/review/window',{code,id,result},{...headers,'oai-authenticated-user-id':'other'})).status,400)
 assert.equal((await request('/review/window',{code,id,result:{...result,stills:Array(5).fill(result.stills[0])}})).status,400)
 await review('window',{code,id,result})
 assert.equal((await review('poll',{code,live})).media,null)
 const ready=await collect()
 assert.deepEqual(ready.content.map(b=>b.type),['text','audio','image'])
 assert.equal(ready.content[1].data,result.wav)
 assert.deepEqual(JSON.parse(ready.content[0].text).frameTimes,[1])
 assert.ok(!(await send({asset:'ref',frames:false})).isError)
 assert.equal((await collect()).isError,true)
 await review('stop',{code})
 assert.equal((await request('/review/window',{code,id,result})).status,400)
})
test('Browser with no chops delivers video frames, compares new cuts and waits for approval',async()=>{
 const server=studio()
 const {client,project,elements,record}=browserClient(server)
 project.clips=[];project.slices=[]
 await client.startInvestigation()
 await new Promise(resolve=>setImmediate(resolve))
 assert.ok(client.session(),JSON.stringify(record))
 const {code}=client.session()
 assert.match(code,/^[a-f0-9]{32}$/)
 const call=(name,args={})=>server.call(name,{code,...args})
 const doc=JSON.parse((await call('inspect_session')).content[0].text)
 assert.equal(doc.investigation.assets[0].video,true)
 assert.equal(doc.investigation.assets[0].name,'Test song')
 assert.equal(doc.clips.length,0)
 const ask=async options=>{
   const queued=await call('request_window',{asset:'target',start:0,duration:1,...options})
   assert.ok(!queued.isError,queued.content[0].text)
   const {id}=JSON.parse(queued.content[0].text)
   await client.pollReview()
   await new Promise(resolve=>setImmediate(resolve))
   return call('collect_window',{id})
 }
 assert.deepEqual((await ask({frames:true})).content.map(x=>x.type),['text','audio','image'])
 const compared=await ask({edits:[insert]})
 assert.deepEqual((await server.review('poll',{code})).events.at(-1).collected,
   {kind:'comparison',ok:true,asset:'target',start:0,duration:1,frames:0})
 assert.deepEqual(compared.content.map(x=>x.type),['text','audio','audio','audio'])
 const score=JSON.parse(compared.content[0].text)
 assert.equal(score.before,null)
 assert.ok(score.after>.49&&score.after<.51,String(score.after))
 const audio=Buffer.from(compared.content.at(-1).data,'base64')
 assert.equal(audio.toString('ascii',0,4),'RIFF')
 assert.equal(audio.readInt16LE(44+2000),0)
 assert.notEqual(audio.readInt16LE(44+2*(22050+1000)),0)
 assert.ok(!project.clips.length&&!project.slices.length)
 assert.ok(!(await call('record_finding',finding)).isError)
 await server.stage(code,[insert])
 await client.pollReview()
 assert.equal(client.getInvestigationFindings()[0].urls[0],finding.urls[0])
 assert.ok(!project.clips.length&&!project.slices.length)
 assert.equal(client.proposalList()[0].at,.5)
 assert.equal(project.slices.length,0)
 client.accept()
 assert.equal(project.clips.length,1)
 assert.equal(project.slices[0].start,0)
 assert.equal(project.slices[0].asset,project.target.id)
 assert.equal(project.clips[0].slice,project.slices[0].id)
 await new Promise(resolve=>setImmediate(resolve))
 assert.equal(client.session(),null)
 assert.equal(server.bucket.data.size,0)
})

test('Leaving the studio immediately disables investigation and asks to remove the session',async()=>{
 const server=studio()
 const {client,events,record}=browserClient(server)
 await client.startInvestigation()
 await new Promise(resolve=>setImmediate(resolve))
 const session=client.session()
 assert.equal(session.live,true)
 events.pagehide()
 assert.equal(session.live,false)
 assert.equal(session.stopping,true)
 const request=record.at(-1)
 assert.equal(request.url,'/review/stop')
 assert.deepEqual(JSON.parse(await request.blob.text()),{code:session.code})
})

test('Staging in a live investigation compares the changed passage, then retrieves timed video without applying it',async()=>{
 const {review,call,stage,bucket}=studio()
 const {code}=await review('start',{...packet,live,investigation})
 const inspect=()=>call('inspect_session',{code})
 const details=r=>JSON.parse(r.content[0].text).investigation.candidate
 assert.match((await stage(code,[insert])).content[0].text,/Inspect the session again/)
 assert.equal(details(await inspect()).status,'rendering')
 const poll=()=>review('poll',{code,live})
 const {media}=await poll()
 assert.equal(media.asset,'target');assert.equal(media.frames,false);assert.equal(media.edits[0].op,'insert')
 const result={start:media.start,duration:media.duration,wav:excerpt(1),comparison:{before:.8,after:.9,current:excerpt(2),candidate:excerpt(3)}}
 await review('window',{code,id:media.id,result})
 const next=(await poll()).media
 assert.equal(next.asset,'target');assert.equal(next.frames,true)
 await review('window',{code,id:next.id,result:{start:next.start,duration:1,wav:excerpt(1),stills:[{time:next.start+.3,data:'/9j/AA=='}]}})
 const ready=await inspect()
 assert.equal(details(ready).status,'ready')
 assert.deepEqual(ready.content.map(x=>x.type),['text','image','audio','audio','audio','image'])
 assert.deepEqual(details(ready).video.times,[next.start+.3]);assert.equal(details(ready).after,.9)
 assert.deepEqual(JSON.parse(ready.content[0].text).clips,packet.doc.clips)
 assert.ok(!(await call('request_window',{code,...windowRequest})).isError)
 assert.equal(details(await inspect()),undefined)
 assert.deepEqual((await poll()).media.asset,'target')
 await review('stop',{code});assert.equal(bucket.data.size,0)
})

test('Measured windows and candidate rankings travel through the studio without altering the arrangement',async()=>{
 const server=studio()
 const {client,project,rack,evidence,record}=browserClient(server)
 const initial=structuredClone(project.clips)
 project.refs.push({id:'AUDIO',name:'Supplied source',pcm:project.target.pcm.slice()})
 project.music={bpm:108.2,beatOffset:.02,key:'C minor',tempoConfidence:.82,keyConfidence:.62,alternatives:{bpm:[54.1],key:['Eb major']}}
 await client.startInvestigation()
 await new Promise(resolve=>setImmediate(resolve))
 const {code}=client.session()
 const call=(name,args={})=>server.call(name,{code,...args})
 const doc=JSON.parse((await call('inspect_session')).content[0].text)
 assert.deepEqual(doc.investigation.music,project.music)
 assert.deepEqual(doc.live.rack,rack)
 for(const target of ['pad:2','pad:16','drum:8','synth:128','synth:60.0','clip:0']){
   assert.equal((await call('control_studio',{action:'rack',target})).isError,true)
 }
 for(const target of ['keys','synth:60','pad:0']){
   const result=await call('control_studio',{action:'rack',target})
   assert.ok(!result.isError)
   await client.pollReview()
   await client.pollReview()
   assert.equal(record.at(-1).target,target)
 }
 for(const args of [{asset:'target'},{asset:'rebuild'},{asset:'no'},{sourceStart:.03},{rate:8},{pitch:13},{duration:.01}]){
   assert.equal((await call('rank_candidates',{start:.1,duration:.1,...args})).isError,true)
 }
 const rank=await call('rank_candidates',{asset:'AUDIO',start:.1,duration:.1,sourceStart:.1,rate:1,reverse:false})
 assert.ok(!rank.isError)
 const {id}=JSON.parse(rank.content[0].text)
 assert.equal((await call('request_window',{asset:'target',start:0,duration:1})).isError,true)
 const bogus={code,id,result:{ranking:{start:.1,duration:.1,results:[],ambiguous:false}}}
 assert.equal((await server.request('/review/window',bogus)).status,400)
 await client.pollReview()
 while(client.session().processing)await new Promise(resolve=>setTimeout(resolve,5))
 const ranked=await call('collect_window',{id})
 assert.equal(ranked.content.length,1)
 const row=JSON.parse(ranked.content[0].text).results[0]
 assert.equal(row.asset,'AUDIO')
 assert.equal(row.scoreLabel,'Same recording')
 assert(row.spectrum.peaksHz.length>0)
 assert.equal(row.residualDbfs,-120)
 assert.equal(row.sourceStart,.1)
 assert.equal(row.correlation,1)
 assert(evidence.some(e=>e.kind==='rank'&&e.result.results[0].asset==='AUDIO'))
 assert(evidence.some(e=>e.kind==='candidate'&&e.result.correlation===1))
 const options={asset:'target',start:0,duration:1}
 for(const args of [{band:'vocals'},{band:'bass',edits:[insert]}]){
   assert.equal((await call('request_window',{...options,...args})).isError,true)
 }
 const next=await call('request_window',{...options,band:'high',frames:true})
 await client.pollReview()
 await new Promise(resolve=>setImmediate(resolve))
 const result=await call('collect_window',{id:JSON.parse(next.content[0].text).id})
 const data=JSON.parse(result.content[0].text)
 assert.equal(data.band,'high')
 assert(data.spectrum.bands.mid>.99)
 assert.deepEqual(result.content.map(x=>x.type),['text','audio','image'])
 assert(evidence.some(e=>e.kind==='audition'&&e.band==='high'&&e.pcm.length===44100&&e.frameTimes[0]===0))
 assert.deepEqual(project.clips,initial)
 await client.endReview()
})
test('Standard review omits rack status and refuses recording search or playback on a rack',async()=>{
 const server=studio()
 const {client}=browserClient(server)
 await client.startReview()
 await new Promise(resolve=>setImmediate(resolve))
 const {code}=client.session()
 assert.equal(JSON.parse((await server.call('inspect_session',{code})).content[0].text).live.rack,undefined)
 assert.equal((await server.call('control_studio',{code,action:'rack',target:'pad:0'})).isError,true)
 assert.equal((await server.call('rank_candidates',{code,start:.2,duration:.1})).isError,true)
 await client.endReview()
})

const publicQuery={query:'Orquestra São Paulo 1920',take:2}
const lead={key:'commons-1',title:'Orquestra',page:'https://commons.wikimedia.org/wiki/File:Example.ogg',license:'CC BY 4.0',seconds:null}
const archiveLead={key:'archive-1',title:'Alternate take',page:'https://archive.org/details/test',license:'Public domain',seconds:90}
const acquired={asset:'open_1',name:lead.title,page:lead.page,license:lead.license,seconds:2}
test('The hosted catalog requires explicit consent. Discovery accepts only public queries and returns session-bound keys',async()=>{
 const {call,review,request}=studio()
 for(const onlineAudio of [undefined,'true',false]){
   const {code}=await review('start',{...packet,live,investigation:{...investigation,onlineAudio}})
   assert.equal((await call('discover_audio',{code,...publicQuery})).isError,true)
   assert.equal((await call('discover_audio',{code,...publicQuery,provider:'archive'})).isError,true)
   assert.equal((await call('acquire_audio',{code,key:'commons-1'})).isError,true)
   assert.equal(JSON.parse((await call('inspect_session',{code})).content[0].text).investigation.onlineAudio,false)
   await review('stop',{code})
 }
 const start=()=>review('start',{...packet,live,investigation:{...investigation,onlineAudio:true}})
 const {code}=await start()
 const ask=options=>call('discover_audio',{code,...publicQuery,...options})
 for(const provider of ['other','youtube','https://archive.org',false,null,['commons']])
  assert.equal((await ask({provider})).isError,true)
 for(const fields of [{query:' '},{query:'a'.repeat(141)},{query:'http://localhost'},{query:'../file'},{query:'file:///private'},{take:9},{take:1.5},{url:'other'}]){
  assert.equal((await ask(fields)).isError,true)
 }
 const {id}=JSON.parse((await ask()).content[0].text)
 const wait=JSON.parse((await call('collect_window',{code,id})).content[0].text)
 assert.equal(wait.status,'pending')
 const {media}=await review('poll',{code,live})
 assert.equal(media.kind,'discover')
 assert.equal(media.query,publicQuery.query)
 assert.equal(media.provider,'both')
 assert.equal(media.take,2)
 const bad=catalog=>request('/review/window',{code,id,result:{catalog}})
 for(const fields of [{page:'https://commons.wikimedia.org.attacker.test/f'},{page:'http://archive.org/details/test'},{page:'https://archive.org@other.invalid/test'},{key:'../file'},{key:'a'.repeat(65)},{seconds:-2},{title:'t'.repeat(513)}]){
  assert.equal((await bad([{...lead,...fields}])).status,400)
 }
 assert.equal((await bad([lead,lead])).status,400)
 assert.equal((await bad([lead,archiveLead,{...lead,key:'third'}])).status,400)
 const catalog=[lead,archiveLead]
 await review('window',{code,id,result:{catalog}})
 assert.deepEqual(JSON.parse((await call('collect_window',{code,id})).content[0].text),{status:'ready',catalog})
 const other=await start()
 assert.equal((await call('acquire_audio',{code:other.code,key:lead.key})).isError,true)
 for(const fields of [{key:'invented'},{key:lead.page},{key:lead.key,url:'https://example.org/'}]){
  assert.equal((await call('acquire_audio',{code,...fields})).isError,true)
 }
})
test('Hosted catalog results stay in the requested service and distinguish partial failures',async()=>{
 const {call,review,request}=studio()
 const {code}=await review('start',{...packet,live,investigation:{...investigation,onlineAudio:true}})
 const submit=async provider=>{
  const queued=await call('discover_audio',{code,...publicQuery,provider})
  const {id}=JSON.parse(queued.content[0].text)
  const {media}=await review('poll',{code,live})
  assert.equal(media.provider,provider)
  const upload=(catalog,providers)=>request('/review/window',{code,id,result:{catalog,providers}})
  const collect=async()=>JSON.parse((await call('collect_window',{code,id})).content[0].text)
  return {upload,collect}
 }
 const report={id:'archive',status:'ok',available:3,returned:1}
 const single=await submit('archive')
 assert.equal((await single.upload([lead])).status,400)
 for(const change of [{id:'commons'},{returned:0},{available:0},{available:1.5},{status:'unavailable'}])
  assert.equal((await single.upload([archiveLead],[{...report,...change}])).status,400)
 assert.equal((await single.upload([archiveLead],[report])).status,200)
 assert.deepEqual(await single.collect(),{status:'ready',catalog:[archiveLead],providers:[report]})
 const both=await submit('both'),partial=[{id:'commons',status:'unavailable',returned:0},report]
 assert.equal((await both.upload([archiveLead],[report])).status,400)
 assert.equal((await both.upload([archiveLead],[report,report])).status,400)
 assert.equal((await both.upload([archiveLead],partial)).status,200)
 assert.deepEqual(await both.collect(),{status:'ready',catalog:[archiveLead],providers:partial})
 assert.equal((await call('acquire_audio',{code,key:lead.key})).isError,true)
})
test('Hosted acquisition adds a bounded reference for listening, ranking and reversible proposals',async()=>{
 const {call,review,request,bucket}=studio()
 const {code}=await review('start',{...packet,live,investigation:{...investigation,onlineAudio:true}})
 const queue=async (name,fields)=>{
  const sent=await call(name,{code,...fields})
  assert.ok(!sent.isError,sent.content[0].text)
  const {id}=JSON.parse(sent.content[0].text)
  const {media}=await review('poll',{code,live})
  assert.equal(media.id,id)
  return media
 }
 const finish=async ({id},result)=>{
   await review('window',{code,id,result})
   const ready=await call('collect_window',{code,id})
   assert.ok(!ready.isError,ready.content[0].text)
   return JSON.parse(ready.content[0].text)
 }
 const discover=await queue('discover_audio',publicQuery)
 await finish(discover,{catalog:[lead]})
 const load=await queue('acquire_audio',{key:lead.key})
 assert.equal(load.kind,'acquire')
 assert.equal(load.key,lead.key)
 for(const fields of [{page:archiveLead.page},{asset:'target'},{asset:'ref'},{asset:'../url'},{seconds:420.001},{seconds:null},{name:'n'.repeat(513)}]){
  const bad=await request('/review/window',{code,id:load.id,result:{recording:{...acquired,...fields}}})
  assert.equal(bad.status,400)
 }
 const originalPut=bucket.put.bind(bucket)
 let raced=false
 bucket.put=async (key,data,options)=>{
  if(!raced&&key.endsWith('/state')){
   raced=true
   const heartbeat=JSON.parse(bucket.data.get(key))
   heartbeat.live.position=2.1
   await originalPut(key,JSON.stringify(heartbeat))
  }
  return originalPut(key,data,options)
 }
 const ready=await finish(load,{recording:acquired})
 assert.deepEqual(ready,{status:'ready',recording:acquired})
 const doc=JSON.parse((await call('inspect_session',{code})).content[0].text)
 assert.equal(doc.live.position,2.1)
 assert.equal(doc.investigation.onlineAudio,true)
 assert.deepEqual(doc.investigation.assets.at(-1),{...acquired,id:acquired.asset,video:false,online:true})
 assert.equal((await call('acquire_audio',{code,key:lead.key})).isError,true)
 const play=await queue('request_window',{asset:acquired.asset,start:0,duration:1})
 const audio=await finish(play,{wav:excerpt(3),stills:[],start:0,duration:1})
 assert.equal(audio.asset,acquired.asset)
 const rank=await queue('rank_candidates',{asset:acquired.asset,start:0,duration:.5})
 const signal=Float32Array.from({length:44100},(_,i)=>.5*Math.sin(i*.1))
 const ranking=await forensics.rank({target:{id:'t',pcm:signal},refs:[{id:acquired.asset,name:acquired.name,pcm:signal.map(x=>x*.7)}]},
   {start:0,duration:.5,asset:acquired.asset,rate:1,sourceStart:0,reverse:false})
 const match=await finish(rank,{ranking})
 assert.equal(match.results[0].asset,acquired.asset)
 assert.equal(match.results[0].correlation,1)
 assert.deepEqual((await review('poll',{code})).events.filter(e=>e.collected).map(e=>e.collected),[
  {kind:'discover',ok:true,count:1},{kind:'acquire',ok:true,asset:acquired.asset},
  {kind:'audio',ok:true,asset:acquired.asset,start:0,duration:1,frames:0},
  {kind:'rank',ok:true,start:0,duration:.5,count:1}
 ])
 assert.ok(!(await call('stage_chops',{code,edits:[{...insert,asset:acquired.asset}],note:'Consistent candidate.'})).isError)
 await review('stop',{code})
 assert.equal(bucket.data.size,0)
})
test('Acquisition enforces both the project duration budget and eight online recording limit',async()=>{
 for(const duration of [1078,4]){
  const {review,request,call}=studio()
  const assets=investigation.assets.filter(a=>a.asset!=='ref').map(a=>({...a,seconds:duration}))
  const {code}=await review('start',{...packet,live,investigation:{assets,onlineAudio:true}})
  const finish=async (name,args,result)=>{
   const sent=await call(name,{code,...args})
   assert.ok(!sent.isError,sent.content[0].text)
   const {id}=JSON.parse(sent.content[0].text)
   await review('window',{code,id,result})
   assert.ok(!(await call('collect_window',{code,id})).isError)
  }
  const catalog=Array.from({length:8},(_,i)=>({...archiveLead,key:'k'+i,page:archiveLead.page+i,seconds:null}))
  await finish('discover_audio',{query:'Orquestra',take:8},{catalog})
  if(duration===1078){
   const sent=await call('acquire_audio',{code,key:'k0'})
   const {id}=JSON.parse(sent.content[0].text)
   const recording={...acquired,page:catalog[0].page,seconds:2.01}
   assert.equal((await request('/review/window',{code,id,result:{recording}})).status,400)
   await review('window',{code,id,result:{recording:{...recording,seconds:2}}})
   assert.ok(!(await call('collect_window',{code,id})).isError)
  }else{
   for(const {key,page} of catalog){
    await finish('acquire_audio',{key},{recording:{...acquired,page,asset:'ref'+key}})
   }
  }
  await finish('discover_audio',publicQuery,{catalog:[lead]})
  assert.equal((await call('acquire_audio',{code,key:lead.key})).isError,true)
 }
})

test('The opted-in browser imports an archive lead through the hosted queue, hears it and verifies the passage',async()=>{
 const server=studio()
 const licenseurl='https://creativecommons.org/licenses/by/4.0/'
 const paths=[]
 const publicFetch=(path,opts)=>{
  const url=new URL(path)
  paths.push(url.pathname)
  assert.equal(opts.credentials,'omit')
  if(url.hostname==='commons.wikimedia.org')return Response.json({query:{pages:[]}})
  if(url.pathname==='/advancedsearch.php')return Response.json({response:{docs:[{identifier:'fixture',title:'Historical lead',licenseurl}]}})
  if(url.pathname==='/metadata/fixture')return Response.json({metadata:{identifier:'fixture',mediatype:'audio',licenseurl},files:[{name:'Reference.mp3',size:256,length:1}]})
  if(path==='https://archive.org/download/fixture/Reference.mp3')return new Response(new Uint8Array(256))
  throw Error('Unexpected fixture URL')
 }
 const {client,project,evidence}=browserClient(server,true,publicFetch)
 project.clips=[];project.slices=[]
 await client.startInvestigation(true)
 await new Promise(resolve=>setImmediate(resolve))
 const {code}=client.session()
 const receive=async (name,args)=>{
   const sent=await server.call(name,{code,...args})
   assert.ok(!sent.isError,sent.content[0].text)
   const {id}=JSON.parse(sent.content[0].text)
   await client.pollReview()
   for(let attempt=0;attempt<1000&&client.session().processing;attempt++)await new Promise(resolve=>setTimeout(resolve,2))
   const response=await server.call('collect_window',{code,id})
   assert.ok(!response.isError,response.content[0].text)
   return [JSON.parse(response.content[0].text),...response.content.slice(1)]
 }
 client.loadTrace({})
 const [before]=await receive('trace_sources',{})
 assert.deepEqual(before.trace.sources,[])
 assert.equal(before.mapReview.references,0)
 assert.match(before.trace.status,/No source audio compared/)
 const [commons]=await receive('discover_audio',{...publicQuery,provider:'commons'})
 assert.deepEqual(paths.splice(0),['/w/api.php'])
 assert.deepEqual(commons.providers,[{id:'commons',status:'ok',available:0,returned:0}])
 const [archive]=await receive('discover_audio',{...publicQuery,provider:'archive'})
 assert.deepEqual(paths.splice(0),['/advancedsearch.php'])
 assert.deepEqual(archive.providers,[{id:'archive',status:'ok',available:1,returned:1}])
 const [{catalog,providers}]=await receive('discover_audio',publicQuery)
 assert.deepEqual(paths,['/w/api.php','/advancedsearch.php'])
 assert.deepEqual(providers,[...commons.providers,...archive.providers])
 assert.equal(catalog[0].license,'CC BY 4.0')
 const [{recording}]=await receive('acquire_audio',{key:catalog[0].key})
 assert.equal(recording.asset,'catalog-ref')
 assert.equal(project.refs[0].source.page,recording.page)
 assert.equal(JSON.parse((await server.call('inspect_session',{code})).content[0].text).investigation.mapReview,undefined)
 client.loadTrace(scan(project.target,project.refs))
 const [after]=await receive('trace_sources',{})
 assert(after.trace.mapRevision>before.trace.mapRevision)
 assert.equal(after.trace.sources.length,1)
 assert.equal(after.trace.sources[0].asset,recording.asset)
 assert.equal(client.getInvestigationFindings()[0].urls[0],recording.page)
 assert.equal(paths.filter(path=>path.startsWith('/download/')).length,1)
 const [meta,wav]=await receive('request_window',{asset:recording.asset,start:0,duration:1,band:'mid'})
 assert.equal(meta.band,'mid')
 assert.equal(wav.mimeType,'audio/wav')
 const [rank]=await receive('rank_candidates',{start:.1,duration:.25,sourceStart:.1,asset:recording.asset,rate:1,reverse:false})
 assert.equal(rank.results[0].correlation,1)
 assert(evidence.some(e=>e.kind==='audition'&&e.asset===recording.asset))
 assert(evidence.some(e=>e.kind==='rank'&&e.result.results[0].correlation===1))
 await client.endReview()
})

test('A fresh hosted investigation preserves valid source credits on imported references and rejects untrusted pages',async()=>{
 const {review,request,call}=studio()
 const source=page=>({...packet,live,investigation:{assets:[...investigation.assets,{...acquired,id:acquired.asset,video:false,page}]}})
 assert.equal((await request('/review/start',source('https://other.invalid/Test'))).status,400)
 const {code}=await review('start',source(acquired.page))
 const {assets}=JSON.parse((await call('inspect_session',{code})).content[0].text).investigation
 assert.equal(assets.at(-1).license,lead.license)
 assert.equal(assets.at(-1).page,lead.page)
})

test('A hosted second pass validates the subtracted recording separately from the remaining references',async()=>{
 const {review,request,call}=studio()
 const {code}=await review('start',{...packet,live,investigation:{assets:[...investigation.assets,
   {asset:'second',id:'second',name:'Second source',seconds:3,video:false}]}})
 const ask=options=>call('rank_candidates',{code,start:.1,duration:.25,subtractAsset:'ref',...options})
 for(const options of [{asset:'ref'},{subtractAsset:'missing'},{subtractAsset:'target'},{subtractAsset:'rebuild'}]){
  assert.equal((await ask(options)).isError,true)
 }
 const spectrum={peaksHz:[440],bands:{bass:0,mid:1,high:0},rmsDbfs:-12,centroidHz:440}
 const row=asset=>({asset,sourceStart:.1,sourceEnd:.35,rate:1,pitch:0,reverse:false,gain:1,
   score:.9,scoreLabel:'Aligned',correlation:.9,spectral:.9,envelope:.9,spectrum,residualDbfs:-25})
 const ranking={start:.1,duration:.25,results:[row('second')],subtracted:row('ref'),ambiguous:false,spectrum}
 for(const options of [{},{asset:'second',sourceStart:.1}]){
  const {id}=JSON.parse((await ask(options)).content[0].text)
  const {media}=await review('poll',{code,live})
  assert.equal(media.id,id)
  assert.equal(media.subtractAsset,'ref')
  for(const bad of [{subtracted:undefined},{subtracted:row('second')},{subtracted:{...row('ref'),correlation:-1}},
      {results:[row('ref')]},{results:[row('ref'),row('second')]}]){
   assert.equal((await request('/review/window',{code,id,result:{ranking:{...ranking,...bad}}})).status,400)
  }
  await review('window',{code,id,result:{ranking}})
  const ready=JSON.parse((await call('collect_window',{code,id})).content[0].text)
  assert.equal(ready.subtracted.asset,'ref')
  assert.equal(ready.subtracted.name,'Target source')
  assert.deepEqual(ready.results.map(r=>r.asset),['second'])
  assert.match(ready.caution,/remainder/)
 }
})

const take={asset:'take_1',id:'take_1',name:'Reference take',seconds:3,video:true,youtube:{id:'a_B-1234567',start:18,offset:null}}
const youtubeURL='https://www.youtube.com/watch?v='+take.youtube.id+'&t=18s'
const youtubePacket=(options={})=>({...packet,live,investigation:{assets:investigation.assets.slice(0,2),onlineAudio:true,youtube:true,...options}})
test('YouTube leads require both opt-ins, producer ownership and a finding in the same live session',async t=>{
 const {review,request,call}=studio()
 const add=(code,h)=>request('/review/candidate',{code,result:take},h)
 const log=code=>call('record_finding',{code,...finding,urls:[youtubeURL]})
 const inspect=async code=>JSON.parse((await call('inspect_session',{code})).content[0].text).investigation
 for(const flags of [{onlineAudio:false},{onlineAudio:'true'},{youtube:undefined},{youtube:false},{youtube:'true'}]){
  const {code}=await review('start',youtubePacket(flags))
  assert.equal((await inspect(code)).youtube,false)
  assert.ok(!(await log(code)).isError)
  assert.equal((await add(code)).status,400)
 }
 const {code,expires}=await review('start',youtubePacket())
 assert.equal((await inspect(code)).youtube,true)
 assert.equal((await add(code)).status,400)
 assert.ok(!(await log(code)).isError)
 assert.equal((await add(code,{...headers,'oai-authenticated-user-id':'other'})).status,400)
 assert.equal((await add(code,{...headers,Origin:'https://other.test'})).status,403)
 t.mock.method(Date,'now',()=>expires)
 assert.equal((await add(code)).status,400)
 assert.equal((await review('poll',{code})).ended,true)
})

test('Only direct video links on web leads and published credits can authorize a validated take',async()=>{
 const {review,request,call}=studio()
 const {code}=await review('start',youtubePacket())
 const reject=async(fields={})=>assert.equal((await request('/review/candidate',{code,result:{...take,...fields}})).status,400)
 const log=async (urls,confidence='web lead')=>assert.ok(!(await call('record_finding',{code,...finding,urls,confidence})).isError)
 const id=take.youtube.id
 for(const confidence of ['uncertain','audio match'])await log([youtubeURL],confidence)
 await log(['https://youtube.com.example.org/watch?v='+id,'https://notyoutube.com/watch?v='+id,
  'https://youtu.be/'+id+'/more','https://youtube.com/playlist?list='+id,'https://example.org/?url='+youtubeURL])
 await log(['https://youtube.com:444/watch?v='+id,youtubeURL+'&v='+id,'https://youtube.com/watch?v='+id+'x',
  'https://youtu.be/abcdefghijk','https://youtube.com/something?v='+id])
 await reject()
 await log(['https://youtu.be/'+id+'?t=18'],'published credit')
 for(const asset of ['target','rebuild','test','../url','', 'a'.repeat(97)])await reject({asset,id:asset})
 for(const fields of [{id:'other'},{video:1},{name:''},{name:'a'.repeat(513)},{seconds:0},{seconds:420.01},{youtube:undefined}])await reject(fields)
 for(const values of [{id:'abcdefghij!'},{id:'unknown_123'},{offset:-1},{start:1.5}])await reject({youtube:{...take.youtube,...values}})
 assert.deepEqual(await review('candidate',{code,result:take}),{ok:true})
 await reject({asset:'new',id:'new',youtube:{...take.youtube,start:0}})
 await log(['https://music.youtube.com/watch?v=next_take_1'])
 await reject({youtube:{...take.youtube,id:'next_take_1'}})
})

test('A song without references acquires a saved YouTube take, preserves heartbeat controls and can listen and rank',async()=>{
 const {call,review,request,bucket}=studio()
 const {code}=await review('start',youtubePacket())
 const rank={code,start:0,duration:.5}
 assert.equal((await call('rank_candidates',rank)).isError,true)
 assert.ok(!(await call('record_finding',{code,...finding,urls:[youtubeURL]})).isError)
 assert.equal((await call('rank_candidates',rank)).isError,true)
 const original=bucket.put.bind(bucket)
 let raced=false
 bucket.put=async(key,value,options)=>{
  if(!raced&&key.endsWith('/state')){
   raced=true
   await review('poll',{code,live:{...live,position:2.5}})
  }
  return original(key,value,options)
 }
 assert.deepEqual(await review('candidate',{code,result:take}),{ok:true})
 const doc=JSON.parse((await call('inspect_session',{code})).content[0].text)
 assert.equal(doc.live.position,2.5)
 assert.deepEqual(doc.investigation.assets.at(-1),{...take,online:true})
 assert.equal((await request('/review/candidate',{code,result:take})).status,400)
 const exchange=async(name,args,result)=>{
  const sent=await call(name,args)
  assert.ok(!sent.isError,sent.content[0].text)
  const {id}=JSON.parse(sent.content[0].text)
  assert.equal((await review('poll',{code})).media.id,id)
  await review('window',{code,id,result})
  const received=await call('collect_window',{code,id})
  assert.ok(!received.isError,received.content[0].text)
  return received.content
 }
 const media=await exchange('request_window',{code,asset:take.asset,start:0,duration:1,frames:true},
  {wav:excerpt(7),start:0,duration:1,stills:[{time:.5,data:'/9j/AA=='}]})
 assert.equal(media[1].data,excerpt(7))
 assert.equal(media[2].type,'image')
 const pcm=Float32Array.from({length:44100},(_,i)=>.5*Math.sin(i*.1))
 const ranking=await forensics.rank({target:{id:'test',pcm},refs:[{...take,pcm:pcm.map(v=>v*.7)}]},
   {start:0,duration:.5,rate:1,sourceStart:0,reverse:false,asset:take.asset})
 const [report]=await exchange('rank_candidates',rank,{ranking})
 assert.equal(JSON.parse(report.text).results[0].asset,take.asset)
})

test('YouTube candidates share the project duration and online recording limits',async()=>{
 const {review,call,request}=studio()
 const base=investigation.assets.slice(0,2)
 const online=Array.from({length:8},(_,i)=>({...acquired,asset:'a'+i,id:'a'+i,video:false,page:lead.page+i}))
 for(const assets of [[{...base[0],seconds:1078},base[1]],[...base,...online],[{...base[0],youtube:take.youtube},base[1]]]){
  const {code}=await review('start',youtubePacket({assets}))
  assert.ok(!(await call('record_finding',{code,...finding,urls:[youtubeURL]})).isError)
  assert.equal((await request('/review/candidate',{code,result:take})).status,400)
 }
})

test('The hosted studio collects YouTube leads into the crate and registers only decoded media',async()=>{
 const server=studio()
 const {client,project}=browserClient(server)
 await client.startInvestigation(true,true)
 await new Promise(resolve=>setImmediate(resolve))
 const current=client.session(),{code}=current
 const submit=async(urls,confidence='web lead')=>{
  assert.ok(!(await server.call('record_finding',{code,...finding,urls,confidence})).isError)
  await client.pollReview()
  await current.imports
 }
 await submit([youtubeURL],'uncertain')
 assert.equal(client.crateView().tracks.length,0)
 await submit(['https://youtu.be/other_lead1'])
 assert.equal(client.crateView().tracks.length,1)
 assert.equal(project.refs.length,0)
 assert.equal((await server.call('rank_candidates',{code,start:0,duration:.5})).isError,true)
 const cue=take.youtube
 client.takes.set(cue.id,{videoId:cue.id,start:cue.start,offset:null,file:new File(['saved take'],'track.wav',{type:'audio/wav'})})
 await submit([youtubeURL],'published credit')
 await submit([youtubeURL])
 assert.deepEqual(client.crateView().tracks.map(t=>t.id),['other_lead1',cue.id])
 assert.equal(project.refs.length,1)
 assert.deepEqual(project.refs[0].youtube,cue)
 assert.notEqual(project.refs[0].pcm,project.target.pcm)
 const doc=JSON.parse((await server.call('inspect_session',{code})).content[0].text)
 assert.deepEqual(doc.investigation.assets.at(-1).youtube,cue)
 assert.equal(doc.investigation.assets.at(-1).asset,project.refs[0].id)
 const requested=await server.call('rank_candidates',{code,start:0,duration:.25})
 const {id}=JSON.parse(requested.content[0].text)
 await client.pollReview()
 while(current.processing)await new Promise(resolve=>setTimeout(resolve,5))
 const ranked=await server.call('collect_window',{code,id})
 assert.equal(JSON.parse(ranked.content[0].text).results[0].asset,project.refs[0].id)
 await client.endReview()
})

test('Poll distinguishes idle, inspected, requested, rendered and collected with stable server times',async t=>{
 let now=1800000000000
 t.mock.method(Date,'now',()=>now)
 const {review,call,request,bucket}=studio()
 const {code,expires}=await review('start',{...packet,live,investigation})
 const poll=()=>review('poll',{code,live})
 const events=async()=>(await poll()).events
 assert.equal((await poll()).serverNow,now)
 assert.equal((await call('inspect_session',{code,offset:-1})).isError,true)
 assert.equal((await call('listen_chop',{code,clip:'missing'})).isError,true)
 assert.deepEqual(await events(),[])
 const remote={jsonrpc:'2.0',method:'tools/call',id:1,params:{name:'inspect_session',arguments:{code}}}
 const denied=await request('/mcp',remote,{...headers,'oai-authenticated-user-id':'producer-2'})
 assert.equal((await denied.json()).result.isError,true)
 assert.deepEqual(await events(),[])
 await call('inspect_session',{code,offset:64})
 now+=1000
 await call('listen_chop',{code,clip:'c2'})
 const before=await events()
 assert.deepEqual(before.map(({id,...entry})=>entry),[{inspection:true,at:now-1000},{clip:'c2',at:now,preview:{audio:3,frames:0}}])
 const {id}=JSON.parse((await call('request_window',{code,...windowRequest})).content[0].text)
 const collect=()=>call('collect_window',{code,id})
 assert.equal(JSON.parse((await collect()).content[0].text).status,'pending')
 assert.deepEqual(await events(),before)
 const result={wav:excerpt(11),stills:[{time:1,data:'/9j/AA=='}],start:1,duration:1.5}
 await review('window',{code,id,result})
 now+=500
 assert.deepEqual(await events(),before)
 assert.equal((await collect()).content.length,3)
 const after=await events()
 assert.deepEqual(after.at(-1).collected,{kind:'audio',ok:true,asset:'target',start:1,duration:1.5,frames:1})
 assert.equal(after.at(-1).at,now)
 assert.equal(after.length,3)
 for(const privateText of [code,id,result.wav,result.stills[0].data])assert(!JSON.stringify(after).includes(privateText))
 now+=45000
 assert.equal((await collect()).content.length,3)
 assert.equal((await poll()).serverNow,now)
 assert.deepEqual(await events(),after)
 now+=48000
 assert.equal((await collect()).isError,true)
 assert.deepEqual(await events(),after)
 now=expires
 assert.equal((await poll()).ended,true)
 assert.equal(bucket.data.size,0)
})

test('Only actual collection of a failed render emits a single failure receipt without raw error text',async()=>{
 const {review,call}=studio()
 const {code}=await review('start',{...packet,live,investigation})
 const {id}=JSON.parse((await call('request_window',{code,...windowRequest})).content[0].text)
 await review('window',{code,id,result:{error:'Private renderer failure'}})
 assert.deepEqual((await review('poll',{code})).events,[])
 for(let n=0;n<2;n++){
  const failed=await call('collect_window',{code,id})
  assert.equal(failed.isError,true)
  assert.doesNotMatch(failed.content[0].text,/Private/)
 }
 const {events}=await review('poll',{code})
 assert.deepEqual(events.map(e=>e.collected),[{ok:false,kind:'audio'}])
 assert.doesNotMatch(JSON.stringify(events),/Private/)
})

test('Concurrent inspections preserve findings, unexpired old events and authorized video IDs under bounded history',async()=>{
 const {review,call,bucket}=studio()
 const {code,expires}=await review('start',youtubePacket())
 const legacy={id:'previous',finding}
 await bucket.put('review/'+code+'/activity',JSON.stringify({expires,events:[legacy]}))
 const results=await Promise.all([
  call('record_finding',{code,...finding,urls:[youtubeURL]}),
  call('listen_chop',{code,clip:'c1'}),
  call('inspect_session',{code})
 ])
 assert.ok(results.every(r=>!r.isError))
 const events=async()=>(await review('poll',{code})).events
 const before=await events()
 assert.equal(before.length,4)
 assert.deepEqual(before[0],legacy)
 for(let i=0;i<52;i++)await call('inspect_session',{code})
 const after=await events()
 assert.equal(after.filter(e=>e.inspection).length,48)
 assert.deepEqual(after.filter(e=>e.finding),before.filter(e=>e.finding))
 assert.deepEqual(await review('candidate',{code,result:take}),{ok:true})
})

test('An investigation revoked during a receipt cannot be recreated by a competing write',async()=>{
 const {review,call,bucket}=studio()
 const {code}=await review('start',{...packet,live,investigation})
 const put=bucket.put.bind(bucket)
 let revoked=false
 bucket.put=async(key,data,options)=>{
  if(!revoked&&key.endsWith('/activity')){
   revoked=true
   await review('stop',{code})
  }
  return put(key,data,options)
 }
 assert.equal((await call('inspect_session',{code})).isError,true)
 assert.equal(revoked,true)
 assert.equal(bucket.data.size,0)
 assert.equal((await review('poll',{code})).ended,true)
})

async function traceClient(){
 const server=studio(),{client,project}=browserClient(server)
 const noise=makeNoise()
 project.target.pcm=new Float32Array(44100*4)
 project.refs=Array.from({length:5},(_,i)=>({id:'a'+i,name:'Control '+i,pcm:noise(3)}))
 for(const [i,r] of project.refs.entries())mix(project.target.pcm,[.1,.1,.9,1.7,2.5][i],r.pcm,.25,.65,i===3?-1:1,.68)
 mix(project.target.pcm,3.23,project.refs[0].pcm,.25,.65,1,.68)
 project.clips=[];project.slices=[]
 await client.startInvestigation()
 await new Promise(resolve=>setImmediate(resolve))
 const {code}=client.session()
 const call=(name,args={})=>server.call(name,{code,...args})
 const queue=async(name,args={})=>{
  const result=await call(name,args)
  assert(!result.isError,result.content[0].text)
  return JSON.parse(result.content[0].text).id
 }
 const receive=async id=>{
  await client.pollReview()
  await client.session().mediaTask
  const response=await call('collect_window',{id})
  assert(!response.isError,response.content[0].text)
  const [info,...media]=response.content
  return {...JSON.parse(info.text),media}
 }
 return {server,client,project,code,call,queue,receive}
}

test('Live review maps a measured five-source mix, follows overlapping and repeated cuts, and saves each pair once',async()=>{
 const {server,client,project,code,call,queue,receive}=await traceClient()
 const inspect=async()=>JSON.parse((await call('inspect_session')).content[0].text).investigation
 assert.equal((await inspect()).sound,undefined)
 const pending=client.loadTrace({pending:true,percent:33})
 const wait=await receive(await queue('trace_sources'))
 assert.equal(wait.trace.pending,true)
 assert.equal(wait.trace.progress,33)
 assert.equal(wait.mapReview.complete,false)
 assert.equal(wait.media.length,0)
 assert(pending.pending)
 const data=scan(project.target,project.refs)
 client.loadTrace(data)
 const id=await queue('trace_sources')
 assert.equal(JSON.parse((await call('collect_window',{id})).content[0].text).status,'pending')
 const first=await receive(id)
 const {mapRevision,sourceChecks,nextOffset}=first.trace
 assert.equal(first.trace.matchedReferences,5)
 assert.equal(first.trace.passageCount,6)
 assert.deepEqual(first.trace.peakOverlap.rows,[1,2])
 assert(first.trace.layeredSeconds>.6&&first.trace.gapCount>0)
 assert.deepEqual(first.mapReview.pendingRows,[1,2,3,4])
 assert.equal(nextOffset,4)
 assert.equal(first.media.length,9)
 assert.equal(first.media.at(-1).mimeType,'image/jpeg')
 assert(sourceChecks[3].speed<0)
 const encode=Function(dspSource+'\nreturn encodeWav')()
 for(const pair of sourceChecks){
  const ref=project.refs[pair.row-1]
  for(const [n,[audio,span]] of [[project.target,pair.target],[ref,pair.source]].entries()){
   const [lo,hi]=span.map(t=>Math.round(t*44100))
   const wav=Buffer.from(encode(audio.pcm.subarray(lo,hi))).toString('base64')
   assert(first.media[pair.wav[n]-1].data===wav)
  }
 }
 assert((await call('trace_sources',{offset:nextOffset,mapRevision})).isError)
 const notes=rows=>rows.map(({row})=>({row,assessment:'unclear',cue:'Noise overlaps in this interval.'}))
 const reviews=notes(sourceChecks)
 for(const change of [{id:'old'},{mapRevision:mapRevision+1},{reviews:reviews.slice(1)},
  {reviews:[reviews[0],...reviews.slice(0,3)]},{reviews:reviews.map(r=>({...r,assessment:'published credit'}))},
  {reviews:reviews.map(r=>({...r,cue:'ok'}))},{reviews:reviews.map(r=>({...r,row:r.row+1}))}]){
  assert((await call('review_sources',{id,mapRevision,reviews,...change})).isError)
 }
 // An extra audition can help judge a masked pair. It must retain the trace cursor.
 await receive(await queue('request_window',{asset:'target',start:0,duration:1}))
 const reviewId=await queue('review_sources',{id,mapRevision,reviews})
 assert.equal(client.studioRun.reviews.size,0)
 const saved=await receive(reviewId)
 assert.deepEqual(saved.savedRows,[1,2,3,4])
 assert.equal(saved.mapReview.nextOffset,nextOffset)
 assert.equal(saved.mapReview.complete,false)
 assert((await call('review_sources',{id,mapRevision,reviews})).isError)
 assert((await call('trace_sources',{offset:nextOffset+1,mapRevision})).isError)
 assert((await call('trace_sources',{offset:nextOffset})).isError)
 const second=await receive(await queue('trace_sources',{offset:nextOffset,mapRevision}))
 assert.deepEqual(second.mapReview.pendingRows,[5])
 assert.equal(second.trace.passages.length,2)
 assert.equal(second.trace.nextOffset,null)
 assert.equal(second.mapReview.complete,false)
 const receipt=await receive(await queue('review_sources',{id:second.id,mapRevision,reviews:notes(second.trace.sourceChecks)}))
 assert.equal(receipt.mapReview.complete,true)
 assert.equal(receipt.mapReview.reviewed,5)
 assert.deepEqual((await inspect()).mapReview,receipt.mapReview)
 assert.equal(client.studioRun.reviews.size,5)
 assert.equal(client.getInvestigationFindings().filter(f=>f.confidence==='ChatGPT · unclear').length,5)
 assert.deepEqual(project.clips,[])
 await client.endReview()
 assert.equal(server.bucket.data.size,0)
 assert((await server.call('trace_sources',{code})).isError)
})

test('Only the owner can collect a trace and only complete validated media can advance its review',async()=>{
 const {server,client,project,code,call,queue}=await traceClient()
 for(const args of [{offset:-1},{offset:1},{offset:1.5},{offset:0,asset:'target'},{mapRevision:0}])
  assert((await call('trace_sources',args)).isError)
 client.loadTrace(scan(project.target,project.refs))
 const id=await queue('trace_sources')
 await client.pollReview()
 await client.session().mediaTask
 const {trace,audio,chart}=JSON.parse(server.bucket.data.get('review/'+code+'/result'))
 const mapRevision=trace.mapRevision
 const reviews=trace.sourceChecks.map(({row})=>({row,assessment:'unclear',cue:'The sound overlaps.'}))
 const receipt={code,id,mapRevision,reviews}
 assert((await call('review_sources',receipt)).isError)
 const denied=await server.request('/mcp',{jsonrpc:'2.0',id:1,method:'tools/call',
  params:{name:'collect_window',arguments:{code,id}}},{...headers,'oai-authenticated-user-id':'different-owner'})
 assert((await denied.json()).result.isError)
 assert((await call('review_sources',receipt)).isError)
 assert(!(await call('collect_window',{id})).isError)
 const retry=await queue('trace_sources')
 const submit=extra=>server.request('/review/window',{code,id:retry,result:{trace:{...trace,audio,chart,...extra}}})
 const [pair,...rest]=trace.sourceChecks
 for(const changed of [{audio:audio.slice(1)},{audio:audio.map(()=>excerpt(1))},{chart:'not an image'},
  {offset:4},{nextOffset:6},{sourceChecks:rest},{sourceChecks:[{...pair,asset:'target'},...rest]},
  {sourceChecks:[{...pair,source:[0,1]},...rest]},{sourceChecks:[{...pair,wav:[2,1]},...rest]},
  {sources:trace.sources.slice(1)},{peakOverlap:{...trace.peakOverlap,rows:[1,1]}}]){
   assert.equal((await submit(changed)).status,400)
 }
 assert.equal((await submit({private:'ignored'})).status,200)
 const replay=await call('collect_window',{id:retry})
 assert(!replay.isError&&!replay.content[0].text.includes('ignored'))
 assert((await call('review_sources',receipt)).isError)
 await client.endReview()
})

test('A changed map or same-ID recording cannot receive earlier notes or return replacement audio',async()=>{
 const {client,project,call,queue,receive}=await traceClient()
 const result=scan(project.target,project.refs)
 const index=client.loadTrace(result)
 const {trace,id}=await receive(await queue('trace_sources'))
 const reviews=trace.sourceChecks.map(({row})=>({row,assessment:'conflict',cue:'The attack differs.'}))
 const request=await queue('review_sources',{id,mapRevision:trace.mapRevision,reviews})
 index.matches=index.matches.slice(1)
 await assert.rejects(receive(request),/Trace unavailable/)
 assert.equal(client.studioRun.reviews.size,0)
 assert.equal(client.getInvestigationFindings().length,0)
 const retry=await queue('trace_sources')
 project.refs[0].pcm=project.refs[0].pcm.slice()
 await assert.rejects(receive(retry),/Trace unavailable/)
 assert.equal((await call('collect_window',{id:retry})).content.length,1)
 await client.endReview()
})

function reviewEvidence(overrides={}){
 const leads=Array.from({length:65},(_,i)=>({artist:'Archive',title:'Side '+i,start:.1,end:3.9,placements:3,unused:'ignored'}))
 const sound={ready:true,checked:2067,totalLeads:leads.length,totalPassages:1,layers:['instrumental'],
  leads,passages:[['ref',0,1,0,1,-1,0,'phase']],unused:'ignored',...overrides}
 return {...packet,live,investigation:{...investigation,sound}}
}
test('Review shares measured timelines separately from paginated leads and closes with the account session',async()=>{
 const {review,call,request,bucket}=studio()
 const {code}=await review('start',reviewEvidence())
 const inspect=async offset=>JSON.parse((await call('inspect_session',{code,offset})).content[0].text).investigation.sound
 const first=await inspect(0)
 assert.equal(first.checked,2067)
 assert.equal(first.leads.length,64)
 assert.equal(first.passages[0][5],-1)
 assert.equal(first.nextOffset,64)
 assert.equal(first.truncated,false)
 assert.deepEqual(first.layers,['instrumental'])
 assert.ok(!JSON.stringify(first).includes('ignored'))
 const next=await inspect(first.nextOffset)
 assert.equal(next.nextOffset,null)
 assert.equal(next.leads[0].title,'Side 64')
 assert.deepEqual(next.passages,[])
 assert.equal((await call('inspect_session',{code,offset:-1})).isError,true)
 const foreign=await request('/mcp',{jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'inspect_session',arguments:{code}}},
   {'Content-Type':'application/json','oai-authenticated-user-id':'different-visitor'})
 const answer=await foreign.json()
 assert.ok(answer.error||answer.result?.isError)
 assert.ok(!JSON.stringify(answer).includes('Side 0'))
 await review('stop',{code})
 assert.equal((await call('inspect_session',{code})).isError,true)
 assert.equal(bucket.data.size,0)
})
test('Reject inconsistent counts, layers, stale reference IDs or timings before sharing a review',async()=>{
 const {request,bucket}=studio()
 const invalid=[{ready:false},{checked:-1},{totalLeads:66},{totalPassages:0},{layers:['vocals','vocals']},{layers:['unknown']},
  ...[['target',0,1,0,1,-1,0,'phase'],['ref',0,4.2,0,1,1,0,'phase'],['ref',0,1,2,3.2,1,0,'phase'],['ref',0,1,0,1,0,0,'phase']].map(row=>({passages:[row]})),
  {totalLeads:1,leads:[{artist:'Archive',title:'Example',start:0,end:5,placements:1}]}]
 for(const value of invalid)assert.equal((await request('/review/start',reviewEvidence(value))).status,400)
 assert.equal(bucket.data.size,0)
})
test('Layer requests allow only a shared target estimate with no additional filters, frames or edits',async()=>{
 const {review,call}=studio()
 const {code}=await review('start',reviewEvidence())
 const ask=(args={})=>call('request_window',{code,asset:'target',start:0,duration:1,layer:'instrumental',...args})
 for(const args of [{asset:'ref'},{asset:'rebuild'},{layer:'vocals'},{layer:'other'},{frames:true},{band:'mid'},{edits:[insert]}]){
  assert.equal((await ask(args)).isError,true)
 }
 const {id}=JSON.parse((await ask()).content[0].text)
 assert.ok(id)
 const {media}=await review('poll',{code,live})
 assert.equal(media.layer,'instrumental')
 await review('window',{code,id,result:{start:0,duration:1,wav:excerpt(101),stills:[]}})
 const [metadata,audio]=(await call('collect_window',{code,id})).content
 const response=JSON.parse(metadata.text)
 assert.equal(response.layer,'instrumental')
 assert.match(response.estimate,/Stem Fission/)
 assert.deepEqual(response.audioOrder,['instrumental'])
 assert.equal(audio.data,excerpt(101))
 await review('stop',{code})
 const plain=await review('start',{...packet,live,investigation})
 assert.equal((await ask({code:plain.code})).isError,true)
})
