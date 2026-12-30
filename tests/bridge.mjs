import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {once} from 'node:events'
import {fileURLToPath} from 'node:url'
import {randomUUID} from 'node:crypto'
import {createRelay} from '../bridge/server.mjs'
import {askAstra} from '../bridge/astra.mjs'
import {checkTool} from '../bridge/tools.mjs'

const read=name=>readFileSync(new URL('../src/'+name,import.meta.url),'utf8')
// In-memory studio with the real DSP, project state, undo stack and bridge.
// No browser, server preview or OpenAI account is needed.
function editor(origin,nonce){
  const desk=read('console.ts')
  const harness=new Function('fetch','location','document','window',[
    read('dsp.js'),stripTypeScriptTypes(read('state.ts')),
    `const drag=null, story=null, audition=null, playing=false
    const currentTime=()=>pos, audio=()=>{}, render=()=>{}
    const seek=t=>{pos=t}
    const stamp=()=>JSON.stringify(p.clips)
    const toB64=a=>Buffer.from(a).toString('base64')
    p={...empty(),target:{id:'T',name:'private.wav',pcm:new Float32Array(22050).fill(.12)},
      slices:[{id:'A',start:0,end:.1,asset:'T'}],
      clips:[{id:'clip1',slice:'A',at:0,rate:1,gain:1,pitch:0,reverse:false,score:1}]}
    selected='clip1'`,
    stripTypeScriptTypes(read('bridge.ts')),
    `const windowIDs=['sampler'],spectral=false,moving=false
    let focused='',trace={active:false,isolated:false,clip:'clip1'}
    const traceState=()=>trace
    const traceControl=target=>{
      trace.active=target!=='studio'
      if(target==='isolate'||target==='all')trace.isolated=target==='isolate'
      if(target.startsWith('clip:'))trace.clip=target.slice(5)
    }
    const visibleWindows=()=>focused?[{id:focused}]:[]
    const openDesk=id=>{focused=id}`,
    stripTypeScriptTypes(desk.slice(desk.indexOf('function deskMetadata()'),desk.indexOf('drawGauge();drawTone();updateMaster()'))),
    `return {api:studioBridge,project:()=>p,replace:()=>{p={...p}}}`
  ].join('\n'))
  return harness((path,opts)=>fetch(origin+path,{...opts,headers:{...opts.headers,origin}}),new URL(origin),
    {getElementById:id=>id,querySelector:()=>({content:nonce,dataset:{key:'1'}})},{dispatchEvent(){},addEventListener(){}})
}
async function relay(t,ask) {
  const token=randomUUID()
  const server=createRelay({page:'<head></head>',token,apiKey:'test-fake-key',ask})
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>{server.closeAllConnections();server.close()})
  const port=server.address().port,origin='http://127.0.0.1:'+port
  const html=await (await fetch(origin)).text()
  assert(!html.includes(token)&&!html.includes('test-fake-key'))
  const nonce=html.match(/content="([a-f0-9]+)"/)[1]
  return {token,port,origin,nonce}
}
async function stdio(t,{token,port}) {
  const child=spawn(process.execPath,[fileURLToPath(new URL('../bridge/mcp.mjs',import.meta.url))],{
    env:{SNIFFER_TOKEN:token,SNIFFER_PORT:String(port)},stdio:['pipe','pipe','inherit']
  })
  const lines=createInterface({input:child.stdout})[Symbol.asyncIterator]()
  let seq=0
  t.after(()=>{child.stdin.end();child.kill()})
  async function rpc(method,params={}){
    const id=++seq
    child.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method,params})+'\n')
    const msg=JSON.parse((await lines.next()).value)
    assert.equal(msg.id,id)
    assert(!msg.error,msg.error?.message)
    return msg.result
  }
  const _meta={'io.modelcontextprotocol/protocolVersion':'2026-07-28','io.modelcontextprotocol/clientCapabilities':{}}
  const discovery=await rpc('server/discover',{_meta})
  assert.equal(discovery.resultType,'complete')
  assert(discovery.supportedVersions.includes('2026-07-28'))
  const catalog=await rpc('tools/list',{_meta})
  assert.equal(catalog.tools.length,6)
  for(const result of [discovery,catalog]){
    assert.equal(result.ttlMs,0)
    assert.equal(result.cacheScope,'private')
  }
  assert.equal((await rpc('initialize',{protocolVersion:'2025-11-25'})).protocolVersion,'2025-11-25')
  child.stdin.write(JSON.stringify({jsonrpc:'2.0',method:'notifications/initialized'})+'\n')
  const legacy=await rpc('tools/list')
  assert.equal(legacy.tools.length,6)
  assert(!('resultType' in legacy||'ttlMs' in legacy||'cacheScope' in legacy))
  return async (name,args={})=>{
    const result=await rpc('tools/call',{name,arguments:args})
    if (result.isError) throw Error(result.content[0].text)
    return {...JSON.parse(result.content[0].text),audio:result.content.slice(1)}
  }
}
test('MCP stdio reaches the studio, respects opt-in, applies single undoable batches and rejects stale revisions', {timeout:15000},async t=>{
  const info=await relay(t)
  const studio=editor(info.origin,info.nonce)
  t.after(()=>studio.api.disconnect())
  const call=await stdio(t,info)
  await assert.rejects(call('inspect_studio'),/Enable live MCP/)
  await studio.api.connect()
  const initial=await call('inspect_studio')
  assert.equal(initial.clips[0].id,'clip1')
  assert(!JSON.stringify(initial).includes('private.wav'))
  await assert.rejects(call('listen_chop',{clip:'clip1'}),/audio sharing/)
  const {revision}=initial
  const edits=[{op:'set',clip:'clip1',reverse:true},{op:'duplicate',clip:'clip1',at:.25,pitch:2}]
  await assert.rejects(call('arrange',{revision,edits:[...edits,{op:'insert',slice:'unknown',at:.4}]}),/valid slice/)
  assert.equal(studio.project().clips[0].reverse,false)
  const next=await call('arrange',{revision,edits})
  assert.equal(studio.project().clips.length,2)
  assert.equal(studio.project().clips[1].pitch,2)
  assert.equal(studio.project().clips[0].reverse,true)
  await assert.rejects(call('arrange',{revision,edits}),/arrangement changed/)
  await call('history',{revision:next.revision,action:'undo'})
  assert.equal(studio.project().clips.length,1)
  assert.equal(studio.project().clips[0].reverse,false)
  const cut=await call('arrange',{revision:(await call('inspect_studio')).revision,
    edits:[{op:'set',clip:'clip1',reverse:true},{op:'split',clip:'clip1',at:.04}]})
  assert.equal(cut.clipCount,2)
  assert(Math.abs(studio.project().clips[0].trimStart-.06)<1e-6)
  assert(Math.abs(studio.project().clips[1].trimEnd-.04)<1e-6)
  const loop=await call('transport',{action:'loop',at:.05,end:.3})
  assert.deepEqual(loop.range,[.05,.3])
  assert.equal((await call('transport',{action:'seek',at:.2})).position,.2)
  await assert.rejects(call('transport',{action:'loop',at:.3,end:.2}),/loop/)
  const focus=await call('workspace',{action:'focus',target:'sampler'})
  assert.deepEqual(focus.workspace.visible,['sampler'])
  await studio.api.disconnect()
  await studio.api.connect({audio:true})
  const wav=await call('listen_chop',{clip:'clip1'})
  assert.equal(wav.audio.length,3)
  for (const item of wav.audio) assert.equal(Buffer.from(item.data,'base64').toString('ascii',0,4),'RIFF')
  studio.replace()
  await assert.rejects(call('inspect_studio'),/Expired|Enable live/)
  await studio.api.disconnect()
  await assert.rejects(call('inspect_studio'),/Enable live/)
})
test('loopback relay refuses foreign browser origins and unauthorized processes',async t=>{
  const {origin,nonce}=await relay(t)
  const denied=(path,headers)=>fetch(origin+'/bridge/'+path,{method:'POST',headers:{'Content-Type':'application/json',...headers},body:'{}'})
  assert.equal((await denied('start',{origin:'https://unrelated.test','x-studio-nonce':nonce})).status,403)
  assert.equal((await denied('start',{origin})).status,403)
  assert.equal((await denied('tool',{authorization:'Bearer wrong'})).status,403)
  assert.throws(()=>checkTool('arrange',{revision:'ok',edits:[{op:'set',clip:'x',gain:12}]}))
  assert.throws(()=>checkTool('workspace',{action:'focus',url:'https://unrelated.test'}))
  assert.throws(()=>checkTool('open_file',{}))
})
test('a single Astra request can operate without turning on MCP; audio is optional',async t=>{
  const snapshots=[]
  const info=await relay(t,async ({invoke,audio})=>{
    snapshots.push(audio)
    const state=await invoke('inspect_studio',{})
    await invoke('arrange',{revision:state.revision,edits:[{op:'set',clip:'clip1',gain:.5}]})
    return 'Lowered the clip.'
  })
  const {api,project}=editor(info.origin,info.nonce)
  t.after(()=>api.disconnect())
  assert.equal(await api.ask('Turn it down'),'Lowered the clip.')
  assert.equal(api.active,false)
  assert.equal(project().clips[0].gain,.5)
  await api.ask('Listen',{audio:true})
  assert.equal(snapshots[0].length,0)
  assert.equal(snapshots[1].length,3)
})
test('mock Responses round trip uses native MP4 and WAV inputs, replays tool results, deletes the file',async()=>{
  let step=0,removed=false
  const request=async (url,{method,body})=>{
    if (method==='DELETE') {
      assert.match(url,/files\/file-demo$/)
      removed=true
      return Response.json({deleted:true})
    }
    if (url.endsWith('/files')) {
      assert.equal(body.get('purpose'),'user_data')
      assert.equal(body.get('expires_after[seconds]'),'3600')
      return Response.json({id:'file-demo'})
    }
    const data=JSON.parse(body)
    assert.equal(data.model,'gpt-6.3-astra')
    assert.equal(data.store,false)
    assert(data.tools.some(t=>t.type==='video_read'&&t.execution==='server'))
    assert(!data.tools.some(t=>t.name==='listen_chop'))
    assert(data.tools.find(t=>t.name==='workspace').parameters.properties.action.enum.includes('trace'))
    const parts=data.input[0].content
    assert(parts.some(t=>t.type==='input_audio'&&t.audio_url.startsWith('data:audio/wav;base64,')))
    assert(parts.some(t=>t.type==='input_video_reference'&&t.file_id==='file-demo'))
    if (++step===1) return Response.json({output:[{type:'function_call',name:'inspect_studio',call_id:'x',arguments:'{}'}]})
    assert.deepEqual(data.input.at(-1),{type:'function_call_output',call_id:'x',output:'{"bpm":120}'})
    return Response.json({output:[{type:'message',content:[{type:'output_text',text:'120 BPM'}]}]})
  }
  const params={apiKey:'test',prompt:'What is the tempo?',state:{},
    audio:[{label:'Target',data:'UklGRg=='}],video:Buffer.from('0000ftypisom').toString('base64'),request,
    invoke:async()=>({bpm:120})}
  assert.equal(await askAstra(params),'120 BPM')
  assert.equal(removed,true)
  removed=false
  await assert.rejects(askAstra({...params,request:async(url,opts)=>url.endsWith('/responses')?new Response('private data',{status:403}):request(url,opts)}),/HTTP 403/)
  assert.equal(removed,true)
})

test('MCP and Astra trace a specific occurrence without changing the arrangement or sharing audio',async t=>{
  const info=await relay(t,async ({invoke})=>{
    const result=await invoke('workspace',{action:'trace',target:'clip:clip1'})
    assert.equal(result.workspace.trace.clip,'clip1')
    return 'Focused the first occurrence.'
  })
  const studio=editor(info.origin,info.nonce)
  t.after(()=>studio.api.disconnect())
  studio.project().clips.push({...studio.project().clips[0],id:'clip2',at:.25})
  await studio.api.connect()
  const call=await stdio(t,info)
  const initial=await call('inspect_studio')
  const trace=target=>call('workspace',{action:'trace',target})
  for(const bad of ['clip:absent','absent','clip:','clip:clip:clip2','../foo','A',null,undefined])await assert.rejects(trace(bad))
  await assert.rejects(call('workspace',{action:'trace',target:'map',value:1}))
  assert.equal((await trace('map')).workspace.trace.active,true)
  assert.equal((await trace('clip:clip2')).workspace.trace.clip,'clip2')
  assert.equal((await trace('isolate')).workspace.trace.isolated,true)
  assert.equal((await trace('all')).workspace.trace.isolated,false)
  assert.equal((await trace('fit')).workspace.trace.active,true)
  assert.equal((await trace('studio')).workspace.trace.active,false)
  await assert.rejects(call('listen_chop',{clip:'clip2'}),/audio sharing/)
  assert.equal(await studio.api.ask('Show the first use of slice A.'),'Focused the first occurrence.')
  const current=await call('inspect_studio')
  assert.equal(current.workspace.trace.clip,'clip1')
  assert.equal(current.revision,initial.revision)
  assert.deepEqual(current.clips,initial.clips)
})
