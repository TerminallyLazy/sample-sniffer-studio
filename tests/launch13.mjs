import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,mkdir,writeFile,chmod,rm,readFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {resolveCodex,checkCodexAccount,launchCodex} from '../bridge/codex.mjs'

// Simulate an installed CLI, including an empty Finder PATH. No sign-in,
// remote model, or personal Codex profile is used by these tests.
const fixture=String.raw`#!/usr/bin/env node
const assert=require('node:assert/strict')
const {createInterface}=require('node:readline')
const {appendFileSync}=require('node:fs')
const args=process.argv.slice(2)
const mode=process.env.USER
const send=data=>process.stdout.write(JSON.stringify(data)+'\n')
const note=text=>appendFileSync(process.env.HOME+'/attempts',text+'\n')
assert(!process.env.OPENAI_API_KEY&&!process.env.CODEX_API_KEY&&!process.env.OTHER_SECRET)
assert(args.includes('cli_auth_credentials_store="auto"'))
assert(args.includes('model_provider="openai"'))
if(args.includes('app-server')){
  assert(!process.env.SNIFFER_TOKEN)
  assert(args.includes('mcp_servers={}'))
  createInterface({input:process.stdin}).on('line',line=>{
    const q=JSON.parse(line)
    if(q.method==='initialize')send({id:q.id,result:{}})
    if(q.method==='account/read'){
      note('check')
      if(mode==='pending')return
      assert.equal(q.params.refreshToken,false)
      const account=mode==='missing'?null:{type:mode==='key'?'apiKey':'chatgpt',planType:mode==='plus'?'plus':'pro'}
      send({id:q.id,result:{account,requiresOpenaiAuth:mode!=='unmanaged'}})
    }
  })
}else{
  for(const arg of ['exec','--ignore-user-config','--ephemeral','read-only','forced_login_method="chatgpt"'])assert(args.includes(arg))
  const astra=args.includes('--model')
  if(astra)assert.equal(args[args.indexOf('--model')+1],'gpt-6.3-astra')
  note(astra?'astra':'default')
  process.stdin.resume()
  process.stdin.on('end',()=>{
    if(!astra&&mode!=='both'){
      send({type:'item.completed',item:{type:'agent_message',text:'Examined the song.'}})
      return
    }
    if(mode==='tool')send({type:'item.started',item:{type:'mcp_tool_call'}})
    const detail=mode==='limit'?'usage limit for this model':mode==='auth'?'invalid_grant':mode==='network'?'connection lost':'The model gpt-6.3-astra is not supported for this account'
    send({type:'turn.failed',error:mode==='both'?{code:'model_not_found'}:{message:detail+' private@example.invalid '+process.env.SNIFFER_TOKEN}})
    process.exitCode=1
  })
}`
async function setup(t,mode='default'){
  const home=await mkdtemp(join(tmpdir(),'studio-codex-'))
  t.after(()=>rm(home,{recursive:true,force:true}))
  const dir=join(home,'bin')
  await mkdir(dir)
  await writeFile(join(dir,'codex'),fixture,{mode:0o700})
  const env={HOME:home,PATH:dir,USER:mode,OPENAI_API_KEY:'unused',CODEX_API_KEY:'unused',OTHER_SECRET:'unused'}
  const messages=[]
  const job={env,token:'fake-studio-token',port:8787,signal:new AbortController().signal,progress:s=>messages.push(s)}
  return {dir,env,messages,job,attempts:()=>readFile(join(home,'attempts'),'utf8')}
}

test('Finder can find a bundled executable when PATH contains no usable Codex binary',async t=>{
  const {env,dir}=await setup(t)
  const path=join(dir,'codex')
  assert.equal(resolveCodex(env),path)
  // A global app takes precedence over ~/Applications. Never launch it here.
  const bundle=join(env.HOME,'Applications/Codex.app/Contents/Resources')
  await mkdir(bundle,{recursive:true})
  const app=join(bundle,'codex')
  await writeFile(app,fixture,{mode:0o700})
  await chmod(path,0o600)
  const found=resolveCodex(env)
  assert.notEqual(found,path)
  assert.ok(found===app||found?.startsWith('/Applications/'))
  assert.equal(await checkCodexAccount({env:{...env,PATH:''},executable:app}),true)
})

test('A missing CLI and a missing ChatGPT Pro sign-in give separate in-app recovery signals',async t=>{
  await assert.rejects(checkCodexAccount({executable:null}),{code:'CODEX_MISSING'})
  for(const mode of ['key','missing','plus','unmanaged']){
    const {job,attempts}=await setup(t,mode)
    await assert.rejects(launchCodex(job),{code:'CODEX_SIGN_IN'})
    assert.equal(await attempts(),'check\n')
  }
})

test('A slow account check reports progress until Stop, without starting a model or asking for login',async t=>{
  const {job,messages,attempts}=await setup(t,'pending')
  const controller=new AbortController()
  t.after(()=>controller.abort())
  t.mock.timers.enable({apis:['setTimeout']})
  const run=launchCodex({...job,signal:controller.signal,astraOnly:true})
  const stopped=assert.rejects(run,/analysis canceled/i)
  const {setTimeout:pause}=await import('node:timers/promises')
  for(let n=0;n<200 && !await attempts().catch(()=>false);n++)await pause(10)
  assert.equal(await attempts(),'check\n')
  t.mock.timers.tick(60000)
  assert.match(messages.at(-1),/still waiting for Codex/i)
  controller.abort()
  await stopped
  assert.equal(await attempts(),'check\n')
})

test('One explicitly rejected model request can fall back before activity and identifies its mode',async t=>{
  const {job,messages,attempts}=await setup(t)
  const result=await launchCodex(job)
  assert.match(result,/default Codex model on ChatGPT Pro/)
  assert.match(result,/Examined the song/)
  assert.ok(messages.some(line=>line.includes('default Codex model')))
  assert.doesNotMatch(result,/private@|fake-studio-token/)
  assert.equal(await attempts(),'check\nastra\ndefault\n')
})

test('No model retry after a tool starts or after an auth, quota or network failure',async t=>{
  for(const mode of ['tool','relay','limit','auth','network']){
    const {job,messages,attempts}=await setup(t,mode)
    await assert.rejects(launchCodex({...job,hasActivity:()=>mode==='relay'}),err=>{
      assert.doesNotMatch([err.message,...messages].join(' '),/private@|fake-studio-token|default Codex model/)
      if(mode==='auth')assert.equal(err.code,'CODEX_SIGN_IN')
      return true
    })
    assert.equal(await attempts(),'check\nastra\n',mode)
  }
})

test('The fallback never recurses when default Codex is unavailable too',async t=>{
  const {job,attempts}=await setup(t,'both')
  await assert.rejects(launchCodex(job),/Neither GPT-6.3 Astra nor the default/)
  assert.equal(await attempts(),'check\nastra\ndefault\n')
})

test('Analyze with Astra cannot silently switch to another model',async t=>{
 const {job,attempts}=await setup(t)
 await assert.rejects(launchCodex({...job,astraOnly:true}),/Astra is unavailable/)
 assert.equal(await attempts(),'check\nastra\n')
})
