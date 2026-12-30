import {test} from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {createRelay} from '../bridge/server.mjs'

const studio='https://sample-sniffer-studio.terminallylazy.chatgpt.site'
const token='independent-manual-mcp-connection'
const start={codex:true,mcp:false,audio:true}
const client={'X-Studio-Client':'sample-sniffer'}
const allow='access-control-allow-origin'

async function launch(t,{hosted=true,codex}={}){
  const server=createRelay({hosted,page:'<head></head>',token,codex})
  t.after(()=>server.stopStudio())
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const base='http://127.0.0.1:'+server.address().port
  const localNonce=(await (await fetch(base)).text()).match(/sniffer-bridge" content="([^"]+)"/)[1]
  const get=(endpoint,headers={})=>fetch(base+'/bridge/'+endpoint,{headers})
  const preflight=(endpoint,headers={})=>fetch(base+'/bridge/'+endpoint,{method:'OPTIONS',headers:{
    origin:studio,'access-control-request-method':'POST','access-control-request-headers':'content-type, '+(endpoint==='connect'?'X-Studio-Client':'X-Studio-Nonce'),
    'access-control-request-private-network':'true',...headers
  }})
  const post=(endpoint,body={},headers={})=>fetch(base+'/bridge/'+endpoint,{method:'POST',
    headers:{'content-type':'application/json',...headers},body:JSON.stringify(body)})
  const local=(endpoint,body)=>post(endpoint,body,{origin:base,'x-studio-nonce':localNonce})
  const connect=(headers={},body={})=>post('connect',body,{origin:studio,...client,...headers})
  const open=async()=>{
    const connected=await connect()
    assert.equal(connected.status,200)
    assert.equal(connected.headers.get(allow),studio)
    const {nonce,codex,companion}=await connected.json()
    assert.equal(companion,28)
    assert.ok(codex&&nonce&&nonce!==localNonce)
    const site=(endpoint,body,headers={})=>post(endpoint,body,{origin:studio,'x-studio-nonce':nonce,...headers})
    return {site,nonce}
  }
  return {get,preflight,post,local,localNonce,connect,base,open}
}

test('Only the opted-in companion accepts this private studio, and only the launcher can check health',async t=>{
  const disabled=await launch(t,{hosted:false})
  assert.equal((await disabled.get('health')).status,404)
  for(const response of [await disabled.connect(),await disabled.preflight('start')]){
    assert.equal(response.status,403)
    assert.equal(response.headers.get(allow),null)
  }
  const {connect,get,preflight}=await launch(t)
  assert.deepEqual(await (await get('health')).json(),{companion:28,codex:true})
  assert.equal((await get('health',{origin:studio})).status,403)
  assert.equal((await get('health',{'sec-fetch-site':'cross-site'})).status,404)
  for(const origin of ['null','https://other.chatgpt.site',studio+'.example.org',studio.replace('https:','http:')]){
    for(const res of [await connect({origin}),await preflight('connect',{origin})]){
      assert.equal(res.status,403)
      assert.equal(res.headers.get(allow),null)
    }
  }
  assert.equal((await connect({'X-Studio-Client':'unknown'})).status,403)
  assert.equal((await connect({'content-type':'text/plain'})).status,415)
  assert.equal((await connect({cookie:'sample=1'})).status,403)
  assert.equal((await connect({},{run:'x'})).status,400)
})

test('Preflight allows only the exact methods, origin and headers for the hosted Codex path',async t=>{
  const {preflight,open}=await launch(t)
  for(const path of ['connect','start','next','end','reply','codex','candidate','import-track','playlist-print','source-print']){
    const response=await preflight(path)
    assert.equal(response.status,204)
    assert.equal(response.headers.get(allow),studio)
    assert.equal(response.headers.get('access-control-allow-methods'),'POST')
    assert.equal(response.headers.get('access-control-allow-headers'),'content-type, '+(path==='connect'?'x-studio-client':'x-studio-nonce'))
    assert.equal(response.headers.get('access-control-allow-private-network'),'true')
    assert.equal(response.headers.get('access-control-allow-credentials'),null)
  }
  for(const headers of [{'access-control-request-method':'GET'},{'access-control-request-headers':'x-studio-nonce, authorization'}]){
    assert.equal((await preflight('start',headers)).status,403)
  }
  const {site}=await open()
  for(const path of ['tool','ask','vst','public-media','health','codex?different','unknown']){
    for(const res of [await preflight(path),await site(path,{})]){
      assert.equal(res.status,403)
      assert.equal(res.headers.get(allow),null)
    }
  }
})

test('Sessions and nonces cannot be exchanged between the local page and the online studio',async t=>{
  const {open,post,base,local,localNonce}=await launch(t)
  const {site,nonce}=await open()
  for(const data of [{}, {codex:true,mcp:true},{codex:false,mcp:false},{codex:true}]){
    assert.equal((await site('start',data)).status,403)
  }
  assert.equal((await site('start',start,{'x-studio-nonce':localNonce})).status,403)
  assert.equal((await site('start',start,{origin:base})).status,403)
  assert.equal((await post('start',start,{'x-studio-nonce':nonce})).status,403)
  assert.equal((await site('start',start)).status,409,'Old pages must reload to verify media')
  for(const [owner,other] of [[local,site],[site,local]]){
    const {id}=await (await owner('start',{...start,mediaCheck:true})).json()
    assert.ok(id)
    for(const path of ['next','reply','end','codex','candidate','import-track'])assert.equal((await other(path,{id})).status,409)
    assert.equal((await post('tool',{name:'inspect_studio',args:{}},{authorization:'Bearer '+token})).status,409)
    assert.equal((await owner('end',{id})).status,200)
    assert.equal((await owner('next',{id})).status,409)
  }
})

test('Hosted Run forwards progress, requires browser replies to Codex and retires its MCP credential',async t=>{
  let runToken
  const ready=Promise.withResolvers()
  const codex=async({token,online,progress,hasActivity})=>{
    runToken=token
    assert.ok(online&&!hasActivity())
    progress('Listening')
    await ready.promise
    const auth={authorization:'Bearer '+token}
    for(const [name,args] of [['inspect_studio',{}],['investigate_window',{asset:'target',start:0,duration:1}]]){
      const r=await post('tool',{name,args},auth)
      assert.deepEqual(await r.json(),{ok:true})
      assert.ok(hasActivity())
    }
    return 'Auditioned the target'
  }
  const {open,post}=await launch(t,{codex})
  const {site}=await open()
  const {id}=await (await site('start',{...start,online:true})).json()
  const task=site('codex',{id})
  const next=async()=> (await site('next',{id})).json()
  assert.deepEqual(await next(),{status:'Listening'})
  ready.resolve()
  for (const name of ['inspect_studio','investigate_window']){
    const cmd=await next()
    assert.equal(cmd.name,name)
    assert.equal(cmd.source,'Codex')
    assert.ok(!JSON.stringify(cmd).includes(runToken))
    assert.equal((await site('reply',{id,job:cmd.id,result:{ok:true}})).status,200)
  }
  assert.deepEqual(await (await task).json(),{response:'Auditioned the target'})
  assert.equal((await post('tool',{name:'inspect_studio',args:{}},{authorization:'Bearer '+runToken})).status,403)
  assert.equal((await site('end',{id})).status,200)
})

test('Candidate access requires an exact submitted ID and an active investigation. Stopping aborts the job',async t=>{
  const codex=async({signal,progress})=>{
    progress('Ready')
    await once(signal,'abort')
    throw Error('Stopped')
  }
  const {open}=await launch(t,{codex})
  const {site}=await open()
  const youtubeId='ABCDEFGHIJK'
  // Never invoke real external media tools or make live downloads.
  const old=process.env.PATH
  process.env.PATH='/__no_media_tools_in_this_test__'
  t.after(()=>{process.env.PATH=old})
  for(const options of [{online:true},{youtube:true},{youtube:true,youtubeIds:[youtubeId]}]){
    const {id}=await (await site('start',{...start,...options})).json()
    const candidate=(extra={})=>site('candidate',{id,youtubeId,...extra})
    assert.equal((await candidate()).status,403)
    const task=site('codex',{id})
    assert.deepEqual(await (await site('next',{id})).json(),{status:'Ready'})
    if(options.youtubeIds){
      assert.equal((await candidate({youtubeId:'Abcdefghij2'})).status,403)
      assert.equal((await candidate({id:'wrong'})).status,409)
      for(const extra of [{video:true},{youtubeId:'bad'},{youtubeId:'https://youtu.be/'+youtubeId},{url:'https://example.org'}]){
        assert.equal((await candidate(extra)).status,400)
      }
      for(let i=0;i<4;i++)assert.equal((await candidate()).status,503)
      assert.equal((await candidate()).status,429)
    }else assert.equal((await candidate()).status,403)
    assert.equal((await site('end',{id})).status,200)
    assert.equal((await (await task).json()).error,'Stopped')
    assert.equal((await candidate()).status,409)
  }
})

test('Link intake works before the provider starts and remains bound to the exact submitted IDs and browser',async t=>{
 const {open,local}=await launch(t)
 const {site}=await open()
 const old=process.env.PATH
 process.env.PATH='/__no_media_tools_in_this_test__'
 t.after(()=>{process.env.PATH=old})
 const youtubeId='a_bC1-23D45'
 for(const [send,other] of [[site,local],[local,site]]){
  const session=await send('start',{...start,mediaCheck:true,limitMinutes:2,prepareLinks:true,youtube:true,youtubeIds:[youtubeId]})
  assert.equal(session.status,200)
  const {id,expires}=await session.json()
  assert.equal(expires,Number.MAX_SAFE_INTEGER)
  assert.equal((await other('candidate',{id,youtubeId})).status,409)
  assert.equal((await send('candidate',{id,youtubeId:'NeverUseMe0'})).status,403)
  assert.equal((await send('candidate',{id,youtubeId})).status,503)
  assert.equal((await send('end',{id})).status,200)
  assert.equal((await send('candidate',{id,youtubeId})).status,409)
 }
})

test('Only designated sign-in and CLI failures expose a code',async t=>{
  let code
  const {open}=await launch(t,{codex:async()=>{throw Object.assign(Error('Not connected'),{code})}})
  const {site}=await open()
  for(code of ['CODEX_MISSING','CODEX_SIGN_IN','ENOENT']){
    const {id}=await (await site('start',start)).json()
    const r=await site('codex',{id})
    assert.equal(r.headers.get(allow),studio)
    const result=await r.json()
    assert.equal(result.code,code==='ENOENT'?undefined:code)
    await site('end',{id})
  }
})

test('Time limits are opt-in for both studios, take integer minutes and preserve manual MCP expiry',async t=>{
 const limits=[]
 const {open,local}=await launch(t,{codex:async({limitMinutes})=>{
   limits.push(limitMinutes)
   throw Object.assign(Error('Selected limit reached.'),{code:'ANALYSIS_LIMIT'})
 }})
 const {site}=await open()
 for(const client of [site,local]){
   for(const invalid of [false,'2',-1,2.1,1441,null])assert.equal((await client('start',{...start,limitMinutes:invalid})).status,400)
   for(const minutes of [undefined,0,2,120]){
     const now=Date.now(),{id,expires}=await (await client('start',{...start,limitMinutes:minutes})).json()
     if(minutes)assert(Math.abs(expires-now-minutes*60000-15000)<3000)
     else assert.equal(expires,Number.MAX_SAFE_INTEGER)
     const reply=await (await client('codex',{id})).json()
     assert.equal(reply.code,'ANALYSIS_LIMIT')
     assert.equal(limits.at(-1),minutes||0)
     assert.equal((await client('end',{id})).status,200)
   }
 }
 const {id,expires}=await (await local('start',{mcp:true})).json()
 assert(Math.abs(expires-Date.now()-1800000)<3000)
 assert.equal((await local('end',{id})).status,200)
})
test('The site may request just one explicitly approved song while idle. Never accept an arbitrary URL or video option',async t=>{
 const {open,local}=await launch(t)
 const {site}=await open()
 const ok={id:'a_bC1-23D45',approved:true}
 const old=process.env.PATH
 process.env.PATH='/__no_media_tools_in_this_test__'
 t.after(()=>{process.env.PATH=old})
 assert.equal((await local('import-track',ok)).status,409)
 for(const body of [{id:ok.id},{...ok,approved:false},{...ok,id:'https://youtu.be/'+ok.id},{...ok,video:true},{...ok,id:'bad'}]){
   assert.equal((await site('import-track',body)).status,400)
 }
 assert.equal((await site('import-track',ok)).status,503)
 const {id}=await (await site('start',{...start,mediaCheck:true})).json()
 assert.equal((await site('import-track',ok)).status,409)
 await site('end',{id})
})
