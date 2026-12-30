import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
const source=stripTypeScriptTypes(readFileSync('src/connect.ts','utf8'))
function setup(code='COMPANION_OFFLINE',message='',hosted=true){
 const win=new EventTarget(),dialog=new EventTarget(),calls=[]
 dialog.close=()=>{dialog.open=false;dialog.dispatchEvent(new Event('close'))}
 const project={target:{name:'Current'},refs:[],clips:[],program:{bank:0}}
 const els={linkState:{},macRetry:{},macDownload:{},stayLocal:{}}
 const runs=[]
 const bridge={hosted,checkMac(signal){
  const step=Promise.withResolvers()
  calls.push({signal,...step})
  return step.promise
 }}
 const mount=Function('window','dialog','$','studioBridge','p','runs','code','message',source+`
 const busy=false,story=false,reviewSession=null,esc=x=>x,stamp=()=>JSON.stringify(p.clips),
 openDialog=(title,html)=>{Object.assign(dialog,{open:true,title,html})},reelDisplay=()=>'',svg=()=>'',switchPage=()=>{},notify=()=>{}
 connectDialog({code,message},()=>runs.push(p.target.name))
 `)
 mount(win,dialog,id=>els[id],bridge,project,runs,code,message)
 return {win,dialog,calls,project,runs,...els}
}
test('The Mac download resumes the same track once, including a delayed close from the last dialog',async()=>{
 const s=setup()
 s.dialog.dispatchEvent(new Event('close'))
 s.macDownload.onclick()
 s.macRetry.onclick()
 assert.equal(s.calls.length,1)
 s.calls[0].resolve()
 await Promise.resolve()
 assert.deepEqual(s.runs,['Current'])
 assert.equal(s.dialog.open,false)
})
const oldAdapterError='The studio MCP adapter could not start. Reopen the Sample Sniffer launcher and retry.'
test('An older helper that fails MCP startup offers an update and requires explicit Retry with the new version',async()=>{
 const s=setup(null,oldAdapterError)
 assert.equal(s.dialog.title,'Update the Mac helper')
 assert.match(s.dialog.html,/href="\/Connect-Sample-Sniffer.zip"/)
 assert.match(s.dialog.html,/Close the old launcher/)
 assert.equal(s.macDownload.onclick,undefined)
 for(const version of [0,14,15,16,17,18,19,20,21,22,23,24,25,26,27]){
  s.macRetry.onclick()
  s.calls.at(-1).resolve(version)
  await Promise.resolve()
  assert.equal(s.dialog.open,true)
  assert.match(s.linkState.textContent,/old helper/)
  assert.deepEqual(s.runs,[])
 }
 s.macRetry.onclick()
 s.calls.at(-1).resolve(28)
 await Promise.resolve()
 assert.deepEqual(s.runs,['Current'])
 assert.equal(s.dialog.open,false)
})
test('The helper upgrade leaves other errors and the local Mac studio alone',()=>{
 for(const s of [setup(null,'Usage limit reached.'),setup(null,oldAdapterError,false)]){
  assert.equal(s.dialog.title,'Codex stopped')
  assert.doesNotMatch(s.dialog.html,/macDownload/)
 }
})
test('An upgrade check cannot restart an investigation after changing its song',async()=>{
 for(const version of [24,25,26,27,28]){
  const s=setup(null,oldAdapterError)
  s.macRetry.onclick()
  s.project.target={name:'changed'}
  s.calls[0].resolve(version)
  await Promise.resolve()
  assert.deepEqual(s.runs,[])
  assert.equal(s.calls[0].signal.aborted,true)
 }
})
test('Setup never resumes a canceled, replaced or changed investigation',async()=>{
 for(const modify of [s=>s.dialog.close(),s=>s.win.dispatchEvent(new Event('pagehide')),s=>s.stayLocal.onclick(),
   s=>s.project.refs.push({name:'other'}),s=>s.project.clips.push({at:1}),s=>s.project.program.bank++,s=>s.project.target={name:'Current'}]){
  const s=setup()
  s.macDownload.onclick()
  modify(s)
  s.calls[0].resolve()
  await Promise.resolve()
  assert.equal(s.calls[0].signal.aborted,true)
  assert.deepEqual(s.runs,[])
 }
})
test('A reachable helper with an account or client issue waits for explicit Retry',async()=>{
 for(const code of ['CODEX_SIGN_IN','CODEX_MISSING']){
  const s=setup(code)
  s.macDownload.onclick?.()
  assert.equal(s.calls.length,0)
  s.macRetry.onclick()
  s.calls[0].resolve()
  await Promise.resolve()
  assert.deepEqual(s.runs,['Current'])
 }
})
