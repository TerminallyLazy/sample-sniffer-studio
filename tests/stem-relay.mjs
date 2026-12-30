import {test} from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises'
import {request} from 'node:http'
import {homedir,tmpdir} from 'node:os'
import {join} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {createRelay} from '../bridge/server.mjs'

const site='https://sample-sniffer-studio.terminallylazy.chatgpt.site'
const pcmType='application/octet-stream',json='application/json'
const window=()=>Buffer.alloc(44100*4/2)
const platform={skip:process.platform==='win32'}

async function launch(t,isolated=true){
  if(isolated){
    const original=process.env.HOME,home=await mkdtemp(join(tmpdir(),'sniffer-stem-'))
    t.after(async()=>{
      if(original===undefined)delete process.env.HOME
      else process.env.HOME=original
      await rm(home,{recursive:true,force:true})
    })
    process.env.HOME=home
    assert.equal(homedir(),home)
  }
  const server=createRelay({page:'<head></head>',hosted:true,token:'local-stem-transport-integration'})
  t.after(()=>server.stopStudio())
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const local='http://127.0.0.1:'+server.address().port
  const url=path=>local+'/bridge/'+path
  const nonce=(await (await fetch(local)).text()).match(/sniffer-bridge" content="([^"]+)"/)[1]
  const connect=await fetch(url('connect'),{method:'POST',body:'{}',headers:{
    'content-type':json,origin:site,'x-studio-client':'sample-sniffer'}})
  assert.equal(connect.status,200)
  const remote=await connect.json()
  assert.ok(remote.companion>=28)
  const clients=[{origin:local,'x-studio-nonce':nonce},{origin:site,'x-studio-nonce':remote.nonce}]
  const post=(path,headers,data={})=>fetch(url(path),{method:'POST',body:JSON.stringify(data),
    headers:{'content-type':json,...headers}})
  const send=(headers,body=window(),signal)=>fetch(url('stem-fission'),{method:'POST',body,signal,
    headers:{'content-type':pcmType,...headers}})
  return {url,clients,send,post,dir:join(homedir(),'.config','sample-sniffer','stem-fission')}
}

test('Local and hosted stem routes require the matching nonce and a fixed request type',platform,async t=>{
  const {url,clients:[local,remote],post,send}=await launch(t)
  for(const path of ['stem-fission','stem-status']){
    const options=await fetch(url(path),{method:'OPTIONS',headers:{origin:site,
      'access-control-request-method':'POST','access-control-request-headers':'content-type, x-studio-nonce',
      'access-control-request-private-network':'true'}})
    assert.equal(options.status,204)
    assert.equal(options.headers.get('access-control-allow-origin'),site)
    assert.equal(options.headers.get('access-control-allow-private-network'),'true')
    assert.equal((await fetch(url(path))).status,404)
  }
  for(const headers of [local,remote]){
    const response=await post('stem-status',headers)
    assert.equal(response.status,200)
    assert.equal(response.headers.get('cache-control'),'no-store')
    const status=await response.json()
    assert.equal(status.ready,false)
    assert.equal(status.active,false)
    assert.equal(status.model,'v1-Small')
    assert.match(status.problem,/Set up Stem Fission/)
    assert.equal((await post('stem-status',headers,{path:'example'})).status,400)
    assert.equal((await post('stem-fission',headers)).status,415)
    const unavailable=await send(headers)
    assert.equal(unavailable.status,503)
    assert.deepEqual(await unavailable.json(),{error:status.problem})
    if(headers===remote)assert.equal(unavailable.headers.get('access-control-allow-origin'),site)
  }
  for(const headers of [{origin:site},{...remote,cookie:'unexpected=1'},{...remote,origin:local.origin},
      {...local,origin:site},{...remote,origin:site+'.example.org'}]){
    assert.equal((await post('stem-status',headers)).status,403)
    assert.equal((await send(headers)).status,403)
  }
  const inventory=await (await post('inventory',local)).json()
  assert.deepEqual(inventory.stemFission,await (await post('stem-status',remote)).json())
})

test('PCM validation rejects short, oversize, partial or nonfinite frames before inference',platform,async t=>{
  const {clients:[local],send}=await launch(t)
  for(const data of [Buffer.alloc(32),Buffer.alloc(window().length-4),Buffer.alloc(window().length+1)])
    assert.equal((await send(local,data)).status,400)
  for(const sample of [NaN,Infinity,-Infinity]){
    const pcm=window()
    pcm.writeFloatLE(sample,pcm.length-4)
    assert.equal((await send(local,pcm)).status,400)
  }
  assert.equal((await send(local,Buffer.alloc(64*44100*4+4))).status,413)
  assert.equal((await send({...local,'content-encoding':'gzip'})).status,415)
})

// Exercise the runner transport in an isolated HOME. This fixture can only
// fail or block, so a test can never pass on invented separation results.
async function failedRunner(dir){
  await mkdir(join(dir,'bin'),{recursive:true})
  await mkdir(join(dir,'weights'))
  for(const name of ['encoder-da2aaa09','separator-967e9642'])
    await writeFile(join(dir,'weights','stem-fission-v1-Small-'+name+'.pt'),'test')
  await writeFile(join(dir,'ready.json'),JSON.stringify({version:1,model:'v1-Small',device:'cpu'}))
  await writeFile(join(dir,'bin','python3'),'#!/bin/sh\nexec "'+process.execPath+'" fixture.cjs "$@"\n',{mode:0o700})
  await writeFile(join(dir,'fixture.cjs'),`
    const fs=require('node:fs')
    if(process.argv.length!==4||process.argv[2]!=='-IB'||!process.argv[3].endsWith('/stem_fission_run.py'))process.exit(7)
    const input=fs.readFileSync(0)
    const action=fs.readFileSync('action','utf8')
    console.error('Private diagnostic and paths',process.cwd())
    if(action==='wait'){
      fs.writeFileSync('pid',String(process.pid))
      setInterval(()=>{},1000)
    }else if(action==='long')process.stdout.write(Buffer.alloc(input.length+4))
    else if(action==='short')process.stdout.write(Buffer.alloc(input.length-4))
    else if(action==='invalid'){input.writeFloatLE(Infinity,0);process.stdout.write(input)}
    else process.exit(8)
  `)
}

test('Failed or malformed runner output never returns audio, diagnostics or local paths',platform,async t=>{
  const {dir,post,clients:[local],send}=await launch(t)
  await failedRunner(dir)
  const status=async()=> (await post('stem-status',local)).json()
  assert.deepEqual(await status(),{available:true,ready:true,model:'v1-Small',device:'cpu',active:false})
  for(const action of ['error','short','long','invalid']){
    await writeFile(join(dir,'action'),action)
    const response=await send(local)
    assert.equal(response.status,502)
    assert.deepEqual(await response.json(),{error:'Stem Fission could not separate this audio.'})
    assert.equal((await status()).active,false)
  }
  await writeFile(join(dir,'ready.json'),JSON.stringify({version:1,model:'unknown',device:'cpu'}))
  assert.equal((await status()).ready,false)
})

async function until(check){
  const end=Date.now()+5000
  while(Date.now()<end){
    if(await check())return
    await delay(20)
  }
  assert.fail('Stem process did not change state.')
}

test('Ending an investigation releases the slot during an unfinished upload',platform,async t=>{
  const {url,post,clients:[local]}=await launch(t)
  const {id}=await (await post('start',local,{codex:true,mcp:false,mediaCheck:true})).json()
  const active=async()=> (await (await post('stem-status',local)).json()).active
  const upload=request(url('stem-fission'),{method:'POST',headers:{...local,'content-type':pcmType}})
  t.after(()=>upload.destroy())
  upload.on('error',()=>{}) // The relay closes this incomplete stream on Stop.
  upload.write(window())
  await until(active)
  assert.equal((await post('end',local,{id})).status,200)
  await until(async()=>!await active()&&upload.destroyed)
})

test('One runner at a time. Stop and disconnect both kill the process and release its slot',platform,async t=>{
  const {dir,post,clients:[local,remote],send}=await launch(t)
  await failedRunner(dir)
  await writeFile(join(dir,'action'),'wait')
  const status=async()=> (await post('stem-status',local)).json()
  for(const client of [local,remote]){
    const controller=new AbortController(),pidFile=join(dir,'pid')
    const session=client===remote&&await (await post('start',client,{codex:true,mcp:false,mediaCheck:true})).json()
    const running=send(client,window(),controller.signal)
    let pid
    await until(async()=>pid=Number(await readFile(pidFile,'utf8').catch(()=>'')))
    assert.equal((await status()).active,true)
    assert.equal((await send(local)).status,409)
    if(session){
      assert.equal((await post('end',client,{id:session.id})).status,200)
      assert.equal((await running).status,409)
    }else{
      controller.abort()
      await assert.rejects(running,{name:'AbortError'})
    }
    await until(async()=>!(await status()).active)
    assert.throws(()=>process.kill(pid,0),{code:'ESRCH'})
    await rm(pidFile)
  }
})

test('Installed v1-Small returns one finite vocal estimate per input sample to both studios',
 {skip:process.env.SNIFFER_RUN_STEM_TEST!=='1'},async t=>{
  const {clients,post,send}=await launch(t,false)
  const audio=window()
  for(let i=0;i<audio.length;i+=4)audio.writeFloatLE(0.25*Math.sin(i/32),i)
  for(const client of clients){
    assert.equal((await (await post('stem-status',client)).json()).ready,true)
    const response=await send(client,audio)
    assert.equal(response.status,200)
    assert.equal(response.headers.get('content-type'),pcmType)
    assert.equal(response.headers.get('cache-control'),'no-store')
    const vocals=new Float32Array(await response.arrayBuffer())
    assert.equal(vocals.byteLength,audio.length)
    assert.ok(vocals.every(Number.isFinite))
    assert.notDeepEqual(Buffer.from(vocals.buffer),audio)
  }
})
