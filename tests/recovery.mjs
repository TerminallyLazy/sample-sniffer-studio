import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises'
import {once} from 'node:events'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {launchCodex} from '../bridge/codex.mjs'
import {createRelay} from '../bridge/server.mjs'

// Only the terminal CLI boundary is simulated. Exercise process exit,
// error translation, account checks, prompt selection and cancellation.
const fixture=String.raw`#!/usr/bin/env node
const fs=require('node:fs')
const assert=require('node:assert/strict')
const send=x=>process.stdout.write(JSON.stringify(x)+'\n')
const note=x=>fs.appendFileSync(process.env.HOME+'/steps',x+'\n')
if(process.argv.includes('app-server')){
  require('node:readline').createInterface({input:process.stdin}).on('line',line=>{
    const {method,id}=JSON.parse(line)
    if(method==='initialize')send({id,result:{}})
    if(method==='account/read'){
      note('account')
      send({id,result:{account:{type:'chatgpt',planType:'pro'}}})
    }
  })
}else{
  let prompt=''
  process.stdin.on('data',x=>prompt+=x)
  process.stdin.on('end',()=>{
    const recovered=process.env.SNIFFER_TOKEN==='new-token'
    assert(process.argv.includes('gpt-6.3-astra'))
    assert(prompt.includes('sourceLinks'))
    assert(prompt.includes('checkpoint'))
    assert.equal(prompt.includes('Continue the same investigation.'),recovered)
    note(recovered?'resume':'start')
    send({type:'turn.started'})
    send({type:'item.started',item:{type:'mcp_tool_call'}})
    if(recovered&&process.env.USER==='success'){
      send({type:'item.completed',item:{type:'agent_message',text:'Verified'}})
      send({type:'turn.completed'})
    }else{
      const mode=process.env.USER
      const detail=mode==='success'?'stream disconnected before completion':mode
      send({type:'turn.failed',error:{message:detail+' private@example.invalid '+process.env.SNIFFER_TOKEN}})
      process.exitCode=1
    }
  })
}`
async function task(t,mode){
  const home=await mkdtemp(join(tmpdir(),'sniffer-recovery-'))
  t.after(()=>rm(home,{recursive:true,force:true}))
  const executable=join(home,'codex')
  await writeFile(executable,fixture,{mode:0o700})
  const controller=new AbortController(),messages=[]
  const job={env:{HOME:home,PATH:'',USER:mode},token:'old-token',port:8787,executable,
    signal:controller.signal,progress:x=>messages.push(x),hasActivity:()=>true,recover:async()=>'new-token'}
  return {controller,messages,job,steps:()=>readFile(join(home,'steps'),'utf8')}
}

test('A transient model failure resumes once on the same model and rechecks the account',async t=>{
  const {messages,job,steps}=await task(t,'success')
  const answer=await launchCodex(job)
  assert.equal(answer,'Verified')
  assert.equal(await steps(),'account\nstart\naccount\nresume\n')
  assert(messages.some(m=>m.startsWith('Recovering ·')))
  assert.doesNotMatch(messages.join(' '),/private@|old-token|new-token/)
})
test('A second disconnect stops, leaving a resumable in-app error',async t=>{
  const {job,steps}=await task(t,'request timeout')
  await assert.rejects(launchCodex(job),{code:'CODEX_INTERRUPTED'})
  assert.equal(await steps(),'account\nstart\naccount\nresume\n')
})
test('Stop cancels the pending continuation before another process starts',async t=>{
  const {controller,job,steps}=await task(t,'503 service unavailable')
  job.progress=m=>{if(m.startsWith('Recovering'))controller.abort()}
  await assert.rejects(launchCodex(job),/canceled/)
  assert.equal(await steps(),'account\nstart\n')
})
test('Auth, quota, setup, tool and ambiguous failures cannot trigger recovery',async t=>{
  for(const reason of ['401 unauthorized','429 quota','invalid request','mcp tool timed out','canceled','unknown error']){
    const {job,steps}=await task(t,reason)
    let resumed=false
    job.recover=()=>{resumed=true}
    await assert.rejects(launchCodex(job),e=>!/private@|old-token/.test(e.message))
    assert.equal(await steps(),'account\nstart\n')
    assert.equal(resumed,false,reason)
  }
})

// Replay a real browser/relay exchange. The first connection drops after
// a write was dispatched and before the studio returned its receipt.
async function integration(t,codex){
  const server=createRelay({page:'<head></head>',token:'isolated-test-connection-token',codex})
  t.after(()=>server.stopStudio())
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const origin='http://127.0.0.1:'+server.address().port
  const nonce=(await (await fetch(origin)).text()).match(/sniffer-bridge" content="([^"]+)"/)[1]
  const post=(path,data,headers={origin,'x-studio-nonce':nonce})=>fetch(origin+'/bridge/'+path,{
    method:'POST',headers:{...headers,'content-type':'application/json'},body:JSON.stringify(data)})
  const {id}=await (await post('start',{codex:true,mcp:false})).json()
  const tool=(token,name,args={})=>post('tool',{name,args},{authorization:'Bearer '+token})
  const next=async()=> (await post('next',{id})).json()
  const reply=(cmd,result)=>post('reply',{id,job:cmd.id,result})
  return {tool,next,reply,run:()=>post('codex',{id})}
}
const windowArgs={asset:'target',start:1,duration:.5}
const arrange={revision:'first',edits:[{op:'set',clip:'one',at:1}]}
test('Relay drains a pending edit, retires the old credential and blocks replays on a fresh revision',{timeout:6000},async t=>{
  const pending=Promise.withResolvers()
  const {tool,next,reply,run}=await integration(t,async({token,recover})=>{
    const write=tool(token,'arrange',arrange)
    await pending.promise
    const fresh=await recover()
    assert.notEqual(fresh,token)
    assert.equal((await write).status,200)
    assert.equal((await tool(token,'inspect_studio')).status,403)
    assert.equal((await tool(fresh,'investigate_window',windowArgs)).status,409)
    assert.equal((await tool(fresh,'inspect_studio')).status,200)
    assert.equal((await tool(fresh,'arrange',arrange)).status,409)
    assert.equal((await tool(fresh,'investigate_window',windowArgs)).status,200)
    assert.equal((await tool(fresh,'arrange',{revision:'second',edits:[{at:1,clip:'one',op:'set'}]})).status,409)
    assert.equal((await tool(fresh,'history',{action:'undo',revision:'second'})).status,409)
    assert.equal(await recover(),null)
    return 'Resumed'
  })
  const response=run()
  const edit=await next()
  assert.equal(edit.name,'arrange')
  pending.resolve()
  assert.match((await next()).status,/^Recovering/)
  await reply(edit,{revision:'second'})
  for(const [name,result] of [['inspect_studio',{revision:'second'}],['investigate_window',{asset:'target',audio:['wav']}]]){
    const cmd=await next()
    assert.equal(cmd.name,name)
    await reply(cmd,result)
  }
  assert.deepEqual(await (await response).json(),{response:'Resumed'})
})
test('An interrupted job cannot validate its resumed report using earlier inspection or an empty audio receipt',{timeout:6000},async t=>{
  const {tool,next,reply,run}=await integration(t,async({token,recover})=>{
    await tool(token,'inspect_studio')
    await tool(token,'investigate_window',windowArgs)
    const fresh=await recover()
    await tool(fresh,'inspect_studio')
    await tool(fresh,'investigate_window',windowArgs)
    return 'Should be rejected'
  })
  const response=run()
  for(const result of [{},{audio:['wav']},{},{audio:[]}])await reply(await next(),result)
  const answer=await response
  assert.equal(answer.status,400)
  assert.match((await answer.json()).error,/without inspecting/)
})
