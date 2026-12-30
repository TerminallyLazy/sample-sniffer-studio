import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'

// Use the shipping presenter with a controlled wall clock and a minimal browser.
const source=stripTypeScriptTypes(readFileSync(new URL('../src/progress.ts',import.meta.url),'utf8'))
const mount=Function('Date','navigator','quickScan','$','dialog','investigationEvent',source+`
 const timecode=t=>t.toFixed(2),reviewPrompt=code=>'Investigate '+code
 let p={target:{name:'Song'},refs:[]}
 let reviewSession={code:'private-test',project:p,activity:newActivity(),doc:{clips:[]},leads:[],expires:Date.now()+1800000}
 return {session:reviewSession,refresh:refreshCase,scan:()=>startQuickScan(reviewSession),
   state:()=>caseState(reviewSession),receive:(e,server)=>receiveEvent(reviewSession,e,server),
   switchProject(){p={...p}},disconnect(){reviewSession=null}}
`)
function harness({clipboard,quickScan}={}){
 const clock={t:1_800_000_000_000,now:()=>clock.t}
 const dialog={open:true,close(){this.open=false}}
 const messages=[],ui={}
 for(const id of ['caseLine','caseClock','caseSend','caseNext','caseGoRef','caseHistory','caseSummary','scanLine','casePair','caseRetry','manualCopy','listenLive']){
  ui[id]={textContent:'',hidden:true}
 }
 ui.manualRequest={focus(){this.focused=true},select(){this.selected=this.value}}
 const api=mount(clock,{clipboard},quickScan,id=>ui[id],dialog,(kind,text)=>messages.push({kind,text}))
 api.refresh()
 return {...api,clock,dialog,messages,ui}
}

test('External review never requires a clipboard handoff or claims that Codex is running',async()=>{
 const writes=[]
 const {ui,clock,state,session,dialog,receive,refresh}=harness({clipboard:{writeText:text=>writes.push(text)}})
 assert.equal(ui.caseSend.hidden,true)
 assert.equal(ui.caseClock.textContent,'30:00 left')
 assert.equal(state().pending,true)
 assert.deepEqual(writes,[])
 assert.equal(dialog.open,true)
 assert.equal(session.activity.last,0)
 assert.equal(state().pending,true)
 assert.match(ui.caseLine.textContent,/no agent activity/i)
 assert.equal(ui.caseHistory.hidden,true)
 assert.equal(ui.listenLive.hidden,true)
 clock.t+=120000
 refresh()
 assert.equal(ui.caseClock.textContent,'28:00 left')
 assert.equal(state().pending,true)
 receive({inspection:true})
 refresh()
 assert.equal(ui.caseSend.hidden,true)
 assert.equal(ui.caseHistory.hidden,false)
 assert.equal(session.activity.last,clock.t)
 assert.equal(session.activity.audio,0)
 assert.equal(ui.listenLive.hidden,true)
 session.doc.clips.push({id:'a'})
 refresh()
 assert.equal(ui.listenLive.hidden,false)
})

test('Last contact uses receipt age rather than poll time, ignores out-of-order events and shows idle and expiry',()=>{
 const {clock,session,state,receive,refresh,ui}=harness()
 const server=clock.t+400000
 receive({inspection:true,at:server-42000},server)
 assert.equal(session.activity.last,clock.t-42000)
 assert.equal(state().idle,false)
 receive({clip:'older',at:server-50000},server)
 assert.equal(session.activity.last,clock.t-42000)
 clock.t+=3500
 assert.equal(state().idle,true)
 assert.match(state().line,/Last request/i)
 session.activity.offline=true
 refresh()
 assert.equal(state().blocked,true)
 assert.match(ui.caseLine.textContent,/retry/i)
 session.activity.offline=false
 assert.equal(state().idle,true)
 receive({clip:'new',at:server+2000},server)
 assert.equal(session.activity.last,clock.t)
 assert.equal(state().idle,false)
 clock.t=session.expires
 refresh()
 assert.equal(state().blocked,true)
 assert.equal(ui.caseClock.textContent,'0:00 left')
 assert.equal(ui.caseSend.hidden,true)
 session.stopping=session.deleteFailed=true
 assert.match(state().title,/retry deletion/i)
})

test('Count returned audio, A/B, clip and video receipts. Unsampled leads offer a next step.',()=>{
 const {session,receive,ui,refresh}=harness()
 receive({collected:{ok:false,kind:'audio',frames:4}})
 receive({collected:{ok:true,kind:'discover',count:2}})
 assert.equal(session.activity.audio,0)
 receive({collected:{ok:true,kind:'comparison',start:5}})
 assert.equal(session.activity.audio,3)
 receive({clip:'c1',preview:{audio:3,frames:0}})
 receive({inspection:true,preview:{audio:3,frames:2}})
 receive({collected:{ok:true,kind:'audio',start:3,frames:3}})
 receive({collected:{ok:true,kind:'audio',start:7}})
 receive({finding:{note:'Lead'}})
 session.leads.push({title:'First lead',registered:true},{title:'Still loading',busy:true},{title:'Needs audio'})
 refresh()
 assert.equal(session.activity.audio,11)
 assert.equal(session.activity.frames,5)
 assert.equal(session.activity.findings,1)
 assert.match(ui.caseSummary.textContent,/11 audio excerpts.*5 frames.*1 saved/)
 assert.match(ui.caseNext.textContent,/Sample.*Needs audio/)
 assert.equal(ui.caseGoRef.hidden,false)
 session.leads.at(-1).registered=true
 refresh()
 assert.equal(ui.caseGoRef.hidden,true)
})

test('Collected trace pairs count both WAVs and reviews count only acknowledged notes',()=>{
 const {session,receive}=harness()
 receive({collected:{ok:false,kind:'trace',count:2}})
 receive({collected:{ok:true,kind:'trace',ready:false,count:0}})
 assert.equal(session.activity.audio,0)
 receive({collected:{ok:true,kind:'trace',ready:true,count:4}})
 assert.equal(session.activity.audio,8)
 assert.equal(session.activity.findings,0)
 receive({collected:{ok:true,kind:'review',count:4}})
 assert.equal(session.activity.findings,4)
 assert.match(session.activity.action,/4 listening notes/)
})

test('Local progress, a retry and a matched passage never imply remote activity',async()=>{
 let attempts=0
 const {ui,scan,state,session}=harness({quickScan:async(_project,{onProgress})=>{
  if(!attempts++)throw Error('Interrupted')
  onProgress(.5)
  assert.match(ui.scanLine.textContent,/50%/)
  return {kind:'repeat',tested:3,results:[{start:5}]}
 }})
 await scan()
 assert.equal(ui.caseRetry.hidden,false)
 await scan()
 assert.equal(ui.caseRetry.hidden,true)
 assert.equal(ui.casePair.hidden,false)
 assert.match(ui.scanLine.textContent,/3 passages.*repeat/i)
 assert.equal(session.activity.last,0)
 assert.equal(state().pending,true)
})

test('Late progress, results and errors after cancellation, project change or a superseding scan are ignored',async()=>{
 for(const action of ['abort','stopping','switch','replace','disconnect']){
  const work=Promise.withResolvers()
  let report
  const h=harness({quickScan:async(_project,{onProgress})=>{report=onProgress;return work.promise}})
  const done=h.scan(),original=h.session.activity.scan
  if(action==='abort')original.controller.abort()
  if(action==='stopping')h.session.stopping=true
  if(action==='switch')h.switchProject()
  if(action==='replace')h.session.activity.scan={}
  if(action==='disconnect')h.disconnect()
  report(.9)
  if(action==='abort')work.reject(Error('Canceled'))
  else work.resolve({kind:'repeat',tested:1,results:[{start:5}]})
  await done
  assert.equal(original.progress,0)
  assert.equal(original.results,undefined)
  assert.equal(original.error,undefined)
  assert.deepEqual(h.messages,[])
 }
})
