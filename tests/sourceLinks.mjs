import {test} from 'node:test'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {stripTypeScriptTypes} from 'node:module'

const read=file=>readFileSync(new URL('../src/'+file,import.meta.url),'utf8')
const setup=Function('p','window','Worker','setTimeout','clearTimeout',[
 read('dsp.js'),stripTypeScriptTypes(read('sourceLinks.ts')),`
 const analysisDefaults={limitMinutes:5},secs=a=>a.pcm.length/44100,frame=t=>Math.round(t*44100),clamp=(v,a,b)=>Math.max(a,Math.min(b,v))
 let busy=false,story=false,reviewSession=null,sourceKey='mix',commits=0,dirty=false
 const studioBridge={codexRunning:false},workScript='',renderCache=new Map(),none=()=>{}
 const notify=none,updateLinkStatus=none,syncActivityControls=none,resetStudioActivity=none
 const commit=change=>{commits++;change()}
 return {linkPlacements,linkPlan,syncSourceLinks,getSourceLinks,useSourceLinks,saveMeasuredWindow,comparisonProbes,
  setLimit:v=>{analysisDefaults.limitMinutes=v;linkIndex.configureLimit?.()},
  setBusy:v=>busy=v,setProject:v=>p=v,index:()=>linkIndex,commits:()=>commits,studioBridge}
`].join('\n'))
const record=(id,seconds=4)=>({id,name:'Same title',pcm:new Float32Array(44100*seconds)})
const placement=(id,at,options={})=>({id,slice:'L1',at,gain:1,rate:1,pitch:0,reverse:false,score:0,...options})
function song(){
 return {target:record('song'),refs:[record('a'),record('b')],bpm:120,
  slices:[{id:'L1',asset:'song',start:2,end:2.5},{id:'old',asset:'a',start:0,end:.5}],
  clips:[placement('one',0),placement('two',1),placement('three',1.5)]}
}
const hit=(clip='one',at=0,overrides={})=>({clip,at,duration:.5,asset:'a',sourceStart:1,sourceEnd:1.75,
 rate:1.5,pitch:0,reverse:true,gain:.63,score:.92,scoreLabel:'Aligned',...overrides})
function studio(p=song()){
 const events=[],workers=[],timers=new Set(),window=new EventTarget()
 window.addEventListener('studio-links',e=>events.push(e.detail))
 class Worker {
  constructor(){workers.push(this)}
  postMessage(data){this.data=data}
  send(data){this.onmessage({data})}
  finish(matches){this.send({links:{matches,checked:this.data.placements.length,truncated:false}})}
  terminate(){this.stopped=true}
 }
 const api=setup(p,window,Worker,fn=>{timers.add(fn);return fn},fn=>timers.delete(fn))
 // Advance one timer generation. A watchdog armed by a worker should
 // not fire in the same tick as the debounce which created the worker.
 const flush=()=>{for(const fn of [...timers]){timers.delete(fn);fn()}return workers.at(-1)}
 return {...api,events,workers,flush,p}
}

test('Target clock respects trims, speed and recording bounds. Empty arrangements probe the selected range',()=>{
 const {linkPlacements,p}=studio()
 p.clips=[placement('edge',3.8),placement('trim',.4,{trimEnd:.125,rate:1.5}),placement('past',4.5)]
 const [first,last,...rest]=linkPlacements(p)
 assert.deepEqual(first,{id:'trim',at:.4,duration:.25})
 assert.equal(last.id,'edge')
 assert(Math.abs(last.duration-.2)<1e-6)
 assert.equal(rest.length,0)
 p.clips=[];p.range=[1,3.25]
 assert.deepEqual(linkPlacements(p).map(x=>[x.at,x.duration]),[[1,1],[2,1],[3,.25]])
})

test('Reused mix slices resolve by occurrence, preserve target time, and reuse exact reference regions',()=>{
 const {p,linkPlan}=studio(),before=structuredClone(p)
 const plan=linkPlan(p,[hit(),hit('three',1.5),hit('two',1,{asset:'b',pitch:3,reverse:false})])
 assert.equal(plan.count,3)
 assert.deepEqual(p,before)
 assert.deepEqual(plan.clips.map(c=>[c.id,c.at]),p.clips.map(c=>[c.id,c.at]))
 const [first,second,third]=plan.clips
 assert.equal(first.slice,third.slice)
 assert.notEqual(second.slice,first.slice)
 assert.equal(plan.slices.length,p.slices.length+2)
 assert.deepEqual(plan.slices.slice(-2).map(s=>[s.asset,s.start,s.end]),[['a',1,1.75],['b',1,1.75]])
 assert(first.edited&&first.reverse&&first.rate===1.5&&first.gain===.63)
 assert(second.edited&&!second.reverse&&second.pitch===3)
 assert.equal(new Set(plan.slices.map(s=>s.id)).size,plan.slices.length)
 assert.equal(linkPlan(p,[hit('one',0,{sourceStart:0,sourceEnd:.5,rate:1})]).clips[0].slice,'old')
})

test('Never overwrite user edits, other sources, stale placements or out-of-bounds windows',()=>{
 const {p,linkPlan}=studio()
 for(const guard of [{edited:true},{confirmed:true},{rejected:true},{status:'manual'},{mute:true},{solo:true},{slice:'old'},{at:.1},{trimStart:.02},{rate:.5}]){
  p.clips=[placement('one',0,guard)]
  const plan=linkPlan(p,[hit()])
  assert.equal(plan.count,0)
  assert.deepEqual(plan.clips,p.clips)
  assert.deepEqual(plan.slices,p.slices)
 }
 p.clips=[placement('one',0)]
 for(const change of [{asset:'missing'},{asset:'song'},{sourceStart:-1},{sourceStart:3.75,sourceEnd:4.5},
   {clip:'deleted'},{rate:0},{pitch:40},{gain:20},{sourceEnd:1.66}])
  assert.equal(linkPlan(p,[hit('one',0,change)]).count,0)
})

test('New project and timeline changes terminate old workers. A late success cannot populate the current trace',async()=>{
 const s=studio()
 s.p.refs[0].youtube={id:'abcdefghijk',offset:18,start:2}
 s.syncSourceLinks()
 const first=s.flush(),original=s.index()
 assert.deepEqual(first.data.refs[0].youtube,{id:'abcdefghijk'})
 assert.equal(first.data.refs[0].name,undefined)
 first.send({progress:12})
 assert.equal(s.index().percent,12)
 s.p.clips[0].at=.25
 s.syncSourceLinks()
 assert.equal(first.stopped,true)
 await original.done
 const second=s.flush(),next=song()
 s.setProject(next);s.syncSourceLinks()
 assert.equal(second.stopped,true)
 first.finish([hit()]);second.finish([hit('one',.25)])
 assert.deepEqual(s.events,[])
 assert.deepEqual(s.getSourceLinks(s.p),[])
 assert.deepEqual(s.getSourceLinks(next),[])
 const current=s.flush()
 current.finish([hit()])
 await s.index().done
 assert.equal(s.index().checked,3)
 assert.equal(s.index().pending,false)
 assert.equal(s.events.length,1)
 assert.equal(s.events[0].project,next)
 assert.equal(s.events[0].focus,'a')
 s.syncSourceLinks();s.flush()
 assert.equal(s.workers.length,3)
})

test('A failed scan can retry without changing the arrangement. Applying results is a single guarded commit',()=>{
 const s=studio()
 s.syncSourceLinks()
 s.flush().onerror()
 assert(s.index().problem)
 s.syncSourceLinks(true)
 const retry=s.flush()
 assert(s.index().pending)
 retry.finish([hit(),hit('two',1)])
 assert.equal(s.index().problem,'')
 s.studioBridge.codexRunning=true
 s.useSourceLinks()
 assert.equal(s.commits(),0)
 s.studioBridge.codexRunning=false
 s.p.clips[1].edited=true
 s.useSourceLinks();s.useSourceLinks()
 assert.equal(s.commits(),1)
 assert.notEqual(s.p.clips[0].slice,'L1')
 assert.equal(s.p.clips[1].slice,'L1')
})

test('Only unambiguous measured windows appear. Covered measurements collapse and removed references disappear',()=>{
 const s=studio()
 s.syncSourceLinks()
 const task=s.flush()
 const result={start:.1,duration:.25,results:[hit()]}
 for(const change of [{ambiguous:true},{subtracted:hit()},{results:[hit('x',0,{scoreLabel:'Weak'})]},
  {results:[hit('x',0,{asset:'song'})]}])s.saveMeasuredWindow({...result,...change})
 assert.equal(s.events.length,0)
 s.saveMeasuredWindow(result)
 s.saveMeasuredWindow({...result,start:1,results:[hit('other',1,{asset:'b'})]})
 assert.equal(s.getSourceLinks(s.p).length,2)
 task.finish([hit()])
 assert.deepEqual(s.getSourceLinks(s.p).map(m=>[m.asset,m.at]),[['a',0],['b',1]])
 s.p.refs.pop();s.syncSourceLinks()
 assert.deepEqual(s.getSourceLinks(s.p).map(m=>[m.asset,m.at]),[['a',.1]])
})

test('Additional Astra measurements save coordinates and require matching audio on reopen',()=>{
 const s=studio()
 const from=16020,pos=23072,frames=3528
 const original=s.p.refs[0],fragment=Float32Array.from({length:frames},(_,i)=>.25*Math.sin(.03*i+.00012*i*i))
 original.pcm.set(fragment,pos)
 s.p.target.pcm.set(fragment,from)
 s.syncSourceLinks()
 s.flush().finish([])
 const window={start:from/44100,duration:frames/44100,results:[hit('extra',0,{rate:1,reverse:false,sourceStart:pos/44100,sourceEnd:(pos+frames)/44100})]}
 s.saveMeasuredWindow(window)
 s.saveMeasuredWindow(window)
 const probes=s.comparisonProbes(s.p)
 assert.deepEqual(probes,[{asset:'a',from,frames,pos,size:frames,rate:1,pitch:0,reverse:false}])
 const reopened=studio({...s.p,probes})
 reopened.syncSourceLinks()
 assert.deepEqual(reopened.comparisonProbes(reopened.p),probes,'retain probes during a save before the worker finishes')
 const task=reopened.flush()
 const recheck=Function('self','postMessage',
  ['dsp.js','forensics.js','worker.js'].map(read).join('\n')+'\nreturn recheckWindows')({},()=>{})
 const run=(checkedReferences=['a'])=>recheck(task.data.target,task.data.refs,{checkedReferences},task.data.probes)
 assert.deepEqual(run([]),[],'ignored or ambiguous recording')
 const checked=run()
 assert.equal(checked.length,1)
 assert.equal(checked[0].result.correlation,1)
 assert.equal(checked[0].result.signal,undefined)
 task.send({links:{matches:[],rechecked:checked,checkedReferences:['a','b'],truncated:false}})
 assert.deepEqual(reopened.comparisonProbes(reopened.p),probes)
 assert.equal(reopened.getSourceLinks(reopened.p)[0].windowOnly,true)
 assert.equal(reopened.index().edits.length,0)
 original.pcm.fill(0)
 assert.deepEqual(run(),[],'no credit for stale timing with replaced audio')
})

test('The actual worker message links a reverse cut to the candidate without swapping target and source',()=>{
 const s=studio(),{target,refs}=s.p,source=refs[1]
 const hz=44100
 for(let i=0;i<hz/2;i++){
  const t=i/hz
  source.pcm[hz+i]=.4*Math.sin(2*Math.PI*(145*t+550*t*t))+.2*Math.sin(2*Math.PI*420*t)
 }
 target.pcm.set(source.pcm.slice(hz,hz*1.5).reverse(),0)
 s.p.clips=[placement('first',0)]
 s.syncSourceLinks()
 const task=s.flush()
 const receive=Function('self','postMessage',
  ['dsp.js','forensics.js','passageScan.js','reconcile.js','worker.js'].map(read).join('\n')+'\nreturn self.onmessage')({},data=>task.send(data))
 receive({data:task.data})
 assert.equal(s.index().problem,'')
 const [match]=s.getSourceLinks(s.p)
 assert.equal(match.asset,source.id)
 assert.equal(match.clip,'first')
 assert(match.reverse)
 assert(Math.abs(match.sourceStart-1)<.001)
 s.useSourceLinks()
 assert.equal(s.p.target,target)
 assert.equal(s.p.slices.find(x=>x.id===s.p.clips[0].slice).asset,source.id)
})

test('Busy cancellation rechecks the original timeline. A replacement with a reused ID evicts the old evidence',()=>{
 const s=studio()
 s.syncSourceLinks()
 const first=s.flush()
 s.setBusy(true)
 first.send({progress:12})
 assert(first.stopped)
 s.setBusy(false)
 s.syncSourceLinks()
 const retry=s.flush()
 assert.notEqual(first,retry)
 s.saveMeasuredWindow({start:0,duration:.5,results:[hit()]})
 s.p.refs[0]=record('a')
 s.syncSourceLinks()
 assert.deepEqual(s.getSourceLinks(s.p),[])
})

test('The Apply action ignores a previous project even when the new song reuses its identifiers',()=>{
 const s=studio()
 s.syncSourceLinks()
 s.flush().finish([hit()])
 s.setProject(song())
 s.useSourceLinks()
 assert.equal(s.commits(),0)
})

test('Finishing during an import permits a retry after cancellation. Late events cannot replace a finished result',()=>{
 const s=studio()
 s.syncSourceLinks()
 const first=s.flush()
 s.setBusy(true)
 first.finish([hit()])
 assert.equal(s.index().pending,false)
 s.setBusy(false)
 s.syncSourceLinks()
 const retry=s.flush()
 assert.notEqual(retry,first)
 retry.finish([hit('two',1)])
 retry.finish([hit()])
 retry.onerror()
 assert.deepEqual(s.getSourceLinks(s.p).map(m=>m.clip),['two'])
 assert.equal(s.index().problem,'')
 assert.equal(s.events.length,1)
 s.p.target=record('song')
 assert.deepEqual(s.getSourceLinks(s.p),[])
 s.useSourceLinks()
 assert.equal(s.commits(),0)
 s.syncSourceLinks()
 assert.notEqual(s.flush(),retry)
})

test('A stalled link scan can resume without accepting a late reply',async()=>{
 const s=studio()
 s.syncSourceLinks()
 const worker=s.flush()
 const index=s.index()
 assert(index.pending)
 s.flush()
 await index.done
 assert.equal(index.pending,false)
 assert.match(index.problem,/timed out/)
 assert.equal(worker.stopped,true)
 worker.finish([hit()])
 assert.deepEqual(s.getSourceLinks(s.p),[])
 s.syncSourceLinks(true)
 s.flush().finish([hit()])
 assert.equal(s.getSourceLinks(s.p).length,1)
})

test('Choosing no time limit cancels an armed watchdog and leaves the existing scan running',async()=>{
 const s=studio()
 s.syncSourceLinks()
 const worker=s.flush()
 s.setLimit(0)
 s.flush()
 worker.send({progress:1})
 s.flush()
 assert(s.index().pending)
 worker.finish([hit()])
 assert.equal(s.index().problem,'')
 assert.equal(s.getSourceLinks(s.p).length,1)
})

test('Adding a recording reuses only completed measurements on unchanged audio and placements',()=>{
 const s=studio(),{refs,clips,target}=s.p
 s.syncSourceLinks()
 const first=s.flush()
 const take={id:'a',tracks:[hit()],placements:[[0,hit()]]}
 first.send({take})
 refs.push(record('new'));s.syncSourceLinks()
 const next=s.flush()
 assert.deepEqual(next.data.cache,[take])
 next.finish([hit()])
 clips[0].at=.01;s.syncSourceLinks()
 const edited=s.flush()
 assert.deepEqual(edited.data.cache,[{id:'a',tracks:[hit()]}])
 edited.send({take});edited.finish([])
 refs[0].pcm=refs[0].pcm.slice()
 s.syncSourceLinks()
 const replaced=s.flush()
 assert.deepEqual(replaced.data.cache,[])
 replaced.send({take});replaced.finish([])
 target.pcm=target.pcm.slice()
 s.syncSourceLinks()
 assert.deepEqual(s.flush().data.cache,[])
})

test('A strong direct check can extend the same phase trajectory without losing an overlapping recording',()=>{
 const s=studio()
 s.syncSourceLinks()
 const a=hit('scan-a',.1,{windowOnly:true,method:'phase',reverse:false,rate:1,sourceStart:1.1,sourceEnd:1.6})
 const b=hit('scan-b',.1,{asset:'b',windowOnly:true,method:'phase'})
 s.flush().finish([a,b])
 const compare=(start,duration,sourceStart,correlation)=>s.saveMeasuredWindow({start,duration,results:[
  hit('probe',start,{duration,reverse:false,rate:1,sourceStart,sourceEnd:sourceStart+duration,correlation,spectral:.99})]})
 compare(.35,.5,1.35,.8)
 assert.deepEqual(s.getSourceLinks(s.p),[a,b])
 compare(.35,.5,2.35,1)
 assert.deepEqual(s.getSourceLinks(s.p),[a,b])
 compare(.35,.5,1.35,1)
 const links=s.getSourceLinks(s.p),merged=links.find(m=>m.asset==='a')
 assert.equal(links.length,2)
 assert(links.includes(b))
 assert.equal(merged.at,.1)
 assert.equal(merged.duration,.75)
 assert.equal(merged.sourceEnd,1.85)
 assert.equal(merged.method,'combined')
 const [probe]=s.comparisonProbes(s.p)
 assert.equal(probe.from,Math.round(.35*44100))
 assert.equal(probe.frames,22050)
 s.p.traceEdits=[{asset:'a'}]
 assert.deepEqual(s.getSourceLinks(s.p),[a,b])
})

test('A direct comparison cannot restore a shared sound that is fully accounted for by another recording',()=>{
 const s=studio(),{target,refs:[a,b]}=s.p
 for(let i=0;i<44100;i++)a.pcm[i]=Math.sin(i*i*.00035)*.32
 target.pcm.set(a.pcm.subarray(0,44100))
 b.pcm.set(a.pcm.subarray(11025,33075))
 s.syncSourceLinks()
 const primary=hit('scan-a',0,{windowOnly:true,method:'phase',reverse:false,rate:1,duration:1,sourceStart:0,sourceEnd:1})
 s.flush().finish([primary])
 s.saveMeasuredWindow({start:.25,duration:.5,results:[hit('b',.25,{asset:'b',reverse:false,rate:1,sourceStart:0,sourceEnd:.5,correlation:1,spectral:1})]})
 assert.deepEqual(s.getSourceLinks(s.p),[primary])
 assert.deepEqual(s.comparisonProbes(s.p),[])
})
