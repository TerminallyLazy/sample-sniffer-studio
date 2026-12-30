import {test} from 'node:test'
import assert from 'node:assert/strict'
import {stripTypeScriptTypes} from 'node:module'
import {readFileSync} from 'node:fs'

const src=readFileSync(new URL('../src/motionData.ts',import.meta.url),'utf8')
const {motion,sources,audition}=Function(stripTypeScriptTypes(src)+'\nreturn {motion:motionFrame,sources:motionSources,audition:motionAudition}')()
const recording=id=>({id,name:id.toUpperCase(),pcm:new Float32Array(44100*8)})
const song=recording('song'),ref=recording('ref'),other=recording('other')
const project={target:song,refs:[ref,other],
 slices:[{id:'A',asset:'ref',start:1,end:5},{id:'B',asset:'ref',start:6,end:7}],
 clips:[{id:'c',at:2,slice:'A',trimStart:.5,trimEnd:1,rate:2,pitch:7,reverse:true}]}
const hit={asset:'ref',sourceStart:1.5,sourceEnd:2.5,reverse:true,rate:2,gain:.8,pitch:-3,scoreLabel:'Aligned'}

test('A first reference audition keeps the song on the target lane and shows no inferred match',()=>{
 const heard={kind:'audition',asset:'ref',start:1,duration:2}
 const isolated=motion(project,heard)
 assert.equal(isolated.target.asset,song)
 assert.equal(isolated.source.asset,ref)
 assert.equal(isolated.edges.length,0)
 const last=motion(project,{...heard,asset:'target',start:7})
 assert.equal(last.target.asset,song)
 assert.equal(last.target.end,8)
 const both=motion(project,heard,last)
 assert.equal(both.source.asset,ref)
 assert.equal(both.target,last.target)
 assert.deepEqual(both.edges,[])
 assert.equal(both.verified,false)
 assert.equal(motion({...project,target:other},heard,last).target.asset,other)
 assert.equal(motion({...project,target:other},heard,last).target.start,0)
})

test('Candidate progress uses the requested target window, not the reference start. A rank is provisional for weak or ambiguous pairs.',()=>{
 const event={kind:'candidate',asset:'ref',start:1.5,duration:1,result:hit}
 assert.equal(motion(project,event).source.asset,ref)
 assert.equal(motion(project,event).target.asset,song)
 assert.equal(motion(project,event).edges.length,0)
 const probing=motion(project,{...event,targetStart:4,targetDuration:.5})
 assert.equal(probing.verified,false)
 assert.equal(probing.target.start,4)
 assert.equal(probing.source.start,1.5)
 assert.deepEqual(probing.edges,[])
 const rank=(row,ambiguous=false)=>motion(project,{kind:'rank',result:{results:[row],start:4,duration:.5,ambiguous}})
 const aligned=rank(hit)
 assert.equal(aligned.verified,true)
 assert.equal(aligned.edges[0].targetStart,4)
 assert.equal(aligned.edges[0].sourceStart,1.5)
 assert.equal(aligned.edges[0].reverse,true)
 assert.equal(aligned.edges[0].rate,2)
 assert.equal(aligned.edges[0].pitch,-3)
 assert.equal(aligned.edges[0].gain,.8)
 assert.equal(rank(hit,true).verified,false)
 assert.deepEqual(rank(hit,true).edges,[])
 const weak=rank({...hit,scoreLabel:'Weak'})
 assert.equal(weak.verified,false)
 assert.match(weak.label,/weak/i)
 assert.equal(weak.edges.length,0)
 const none=rank({...hit,sourceStart:null,sourceEnd:null,scoreLabel:'No alignment'})
 assert.equal(none.source.asset,ref)
 assert.equal(none.target.asset,song)
 assert.deepEqual(none.edges,[])
 const duplicate=rank({...hit,scoreLabel:'Same recording'})
 assert.equal(duplicate.target.asset,song)
 assert.equal(duplicate.source,null)
 assert.deepEqual(duplicate.edges,[])
})

test('Quick scans require two non-overlapping windows in a song or a supplied recording',()=>{
 const pair=asset=>motion(project,{kind:'localPair',result:{...hit,asset,start:5,duration:1}})
 const repeat=pair('song')
 assert.equal(repeat.kind,'repeat')
 assert.equal(repeat.source.asset,song)
 assert.equal(repeat.verified,true)
 assert.equal(pair('ref').kind,'candidate')
 assert.equal(pair('missing'),null)
 assert.equal(motion(project,{kind:'localPair',result:{...hit,asset:'song',start:2,duration:1}}),null)
})

test('Clip and trial windows preserve speed, direction and trim with independent pitch',()=>{
 const heard=motion(project,{kind:'listen',clip:'c'})
 assert.deepEqual(heard.edges,[{sourceStart:1.5,sourceEnd:4,targetStart:2,targetEnd:3.25,id:'c',label:'A',reverse:true,rate:2,pitch:7,gain:1}])
 const trial=motion(project,{kind:'trial',start:2.25,duration:.5,comparison:{edits:[{clip:'c',gain:.5}]}})
 assert.equal(trial.kind,'comparison')
 assert.equal(trial.verified,false)
 assert.deepEqual(trial.edges,[{...heard.edges[0],gain:.5,sourceStart:2.5,sourceEnd:3.5,targetStart:2.25,targetEnd:2.75}])
 const rebuild=motion(project,{kind:'audition',asset:'rebuild',start:2.25,duration:.5})
 assert.deepEqual(rebuild.edges,[{...trial.edges[0],gain:1}])
 assert.equal(motion(project,{kind:'trial',start:5,duration:.5,comparison:{applied:true}}),null)
})

test('Stage updates without touching the project, show only placements from the displayed source and cap the count',()=>{
 const before=JSON.stringify([project.clips,project.slices])
 const insert={op:'insert',asset:'ref',start:3,end:4,at:1}
 const edits=[{op:'set',clip:'c',slice:'B',rate:1},{clip:'c',at:5},insert,
   {...insert,asset:'other',at:3},{...insert,at:4,mute:true}]
 const proposed=motion(project,{kind:'proposal',edits})
 assert.equal(proposed.kind,'proposal')
 assert.equal(proposed.source.asset,ref)
 assert.equal(proposed.edges.length,2)
 assert.deepEqual(proposed.edges[0],{id:'c',label:'B',reverse:true,rate:1,pitch:7,gain:1,sourceStart:6,sourceEnd:7,targetStart:5,targetEnd:6})
 assert.equal(proposed.source.start,3)
 assert.equal(proposed.target.start,1)
 assert.equal(proposed.verified,false)
 assert.equal(motion(project,{kind:'proposal',edits:Array(20).fill(insert)}).edges.length,12)
 assert.equal(motion(project,{kind:'proposal',edits:[{...insert,asset:'target'}]}).source.asset,song)
 assert.equal(JSON.stringify([project.clips,project.slices]),before)
})

test('No visual mapping is invented for findings, stale clips, unavailable recordings or invalid positions',()=>{
 for(const detail of [
   {kind:'finding',asset:'target',start:0,duration:2},
   {kind:'listen',clip:'missing'},
   {kind:'audition',asset:'missing',start:1,duration:2},
   {kind:'audition',asset:'target',start:NaN,duration:1},
   {kind:'proposal',edits:[{op:'insert',asset:'ref',start:1,end:2,at:8}]},
   {kind:'candidate',result:{...hit,sourceStart:null}}
 ])assert.equal(motion(project,detail),null)
})

test('Cut and comparison windows stop at the song boundary, including reversed playback',()=>{
 for(const reverse of [true,false]){
   const edit={op:'insert',asset:'target',start:1.5,end:2.5,at:7.75,rate:2,reverse}
   const cut=motion(project,{kind:'proposal',edits:[edit]})
   assert.equal(cut.source.start,reverse?2:1.5)
   assert.equal(cut.source.end,reverse?2.5:2)
   assert.equal(cut.target.end,8)
   const candidate=motion(project,{kind:'candidate',result:{...hit,reverse},targetStart:7.75,targetDuration:1})
   assert.equal(candidate.source.start,cut.source.start)
   assert.equal(candidate.source.end,cut.source.end)
   assert.equal(candidate.target.end,8)
   assert.deepEqual(candidate.edges,[])
 }
})

test('Trace surfaces distinct source songs, keeps the submitted target, and groups each source’s measured cuts independently',()=>{
 const slices=[{id:'M',asset:song.id,start:0,end:.15}]
 const clips=Array.from({length:330},(_,i)=>({id:'c'+i,slice:'M',at:i/50}))
 const p={...project,slices,clips}
 const links=Array.from({length:10},(_,i)=>({
  asset:other.id,clip:'c'+(i+1),sourceStart:3-i*.2,sourceEnd:3.2-i*.2,
  at:i*.1,duration:.1,rate:2,pitch:4,reverse:i===3,gain:.7
 }))
 links.push({...links[0],clip:'c12',asset:ref.id,at:2.5,sourceStart:4,sourceEnd:4.2})
 const result=sources(p,links)
 assert.deepEqual(result.map(r=>[r.asset.id,r.aligned,r.pages.length]),[[other.id,10,2],[ref.id,1,1]])
 for(const row of result){
  for(const frame of row.pages){
   assert.equal(frame.source.asset,row.asset)
   assert.equal(frame.target.asset,song)
   assert.equal(frame.verified,true)
   assert.ok(frame.edges.length<=8)
  }
 }
 const first=result[0].pages[0]
 assert.equal(first.edges[3].reverse,true)
 assert.equal(first.edges[3].pitch,4)
 assert.equal(first.edges[3].rate,2)
 assert.equal(first.edges[3].sourceStart,2.4)
 assert.equal(first.edges[3].id,'c4')
 assert.equal(result[1].pages[0].edges[0].sourceStart,4)
 assert.ok(clips.every(c=>c.slice==='M'))
 assert.ok(slices[0].asset===song.id)
})

test('No reference timing displays two honest waveforms and no synthetic cut ribbons',()=>{
 const p={...project,slices:[{id:'M',asset:song.id,start:2,end:3}],clips:[{id:'c1',slice:'M',at:0}]}
 const match={asset:ref.id,clip:'c1',at:0,duration:.5,sourceStart:4,sourceEnd:4.5}
 const rows=sources(p,[{...match,sourceEnd:9},{...match,at:7.9},{...match,clip:'gone'},{...match,asset:song.id}])
 assert.equal(rows.length,2)
 for(const row of rows){
  const frame=row.pages[0]
  assert.equal(frame.source.asset,row.asset)
  assert.equal(frame.target.asset,song)
  assert.equal(frame.source.start,0)
  assert.equal(frame.source.end,8)
  assert.deepEqual(frame.edges,[])
  assert.equal(frame.verified,false)
 }
 const alone=sources({...p,refs:[]})[0].pages[0]
 assert.equal(alone.source.asset,song)
 assert.match(alone.label,/this mix/)
})
test('Earlier measured references outrank unverified placements and keep their displayed tests',()=>{
 const earlier=motion(project,{kind:'rank',result:{results:[{...hit,asset:'other'}],start:4,duration:.5}})
 const [a,b]=sources(project,[],[earlier])
 assert.equal(a.asset,other)
 assert.equal(a.pages[0],earlier)
 assert.equal(b.asset,ref)
 assert.equal(b.pages[0].verified,false)
 assert.equal(b.pages[0].edges[0].id,'c')
 const same=motion(project,{kind:'localPair',result:{...hit,asset:'song',start:4,duration:.5}})
 assert.equal(sources(project,[],[same])[0].asset,ref)
})
test('Proposals display the requested source without crossing between simultaneous source files',()=>{
 const edit={op:'insert',asset:'target',start:1,end:1.5,at:2}
 const frame=motion(project,{kind:'proposal',edits:[edit,{...edit,asset:'other',at:1},{...edit,asset:'ref',at:4}],recording:'other'})
 assert.equal(frame.source.asset,other)
 assert.equal(frame.target.asset,song)
 assert.equal(frame.edges.length,1)
 assert.equal(frame.edges[0].targetStart,1)
})

test('Raw beat probes and independently ranked windows show passage evidence without claiming arrangement cuts',()=>{
 const m={asset:ref.id,clip:'probe-2',at:3,duration:.5,sourceStart:4,sourceEnd:4.5,rate:1}
 const raw={...project,clips:[],slices:[]}
 const probe=sources(raw,[m])[0].pages[0]
 assert.equal(probe.edges[0].windowOnly,true)
 assert.equal(probe.label,'Aligned passages')
 assert.equal(probe.edges[0].label,'Passage')
 assert.equal(probe.source.asset,ref)
 assert.equal(probe.target.asset,song)
 const heard=sources(project,[{...m,clip:'heard-234-ref'}])[0].pages[0]
 assert.equal(heard.edges[0].windowOnly,true)
 assert.equal(heard.label,'Aligned passages')
 assert.equal(sources(project,[m])[0].aligned,0)
 assert.equal(sources(raw,[{...m,clip:'removed'}])[0].aligned,0)
})

test('Rendered trace keeps both recording names and paints only supported connectors at compact and wide sizes',()=>{
 const markup=stripTypeScriptTypes(readFileSync(new URL('../src/motionSvg.ts',import.meta.url),'utf8'))
 const draw=Function('timecode','esc','clamp',markup+'\nreturn drawMotionSVG')(String,String,(x,a,b)=>Math.max(a,Math.min(x,b)))
 const song={...recording('submitted'),name:'Through the Wire'}
 const reference={...recording('original'),name:'Through the Fire'}
 const p={target:song,refs:[reference],clips:[{id:'a',at:2,slice:'M'}],slices:[{id:'M',asset:song.id,start:4,end:4.3}]}
 const confirmed={asset:reference.id,clip:'a',sourceStart:4.15,sourceEnd:4.55,at:2,duration:.3}
 for(const [clientWidth,clientHeight] of [[310,230],[1300,600]]){
  const mount={clientWidth,clientHeight,querySelectorAll:()=>[]}
  for(const links of [[],[confirmed]]){
   draw(mount,sources(p,links)[0].pages[0],false)
   assert.match(mount.innerHTML,/data-motion-lane="source".+Through the Fire/)
   assert.match(mount.innerHTML,/data-motion-lane="target".+Through the Wire/)
   assert.equal((mount.innerHTML.match(/data-motion-edge=/g)||[]).length,links.length)
   assert.equal(mount.innerHTML.includes('No aligned cuts in view'),!links.length)
   assert.equal(mount.innerHTML.includes('stroke-dasharray'),false)
   assert.doesNotMatch(mount.innerHTML,/NaN|undefined|Infinity/)
  }
 }
})

test('A partial audition in either direction displays only the corresponding excerpt from the correct source',()=>{
 const link={clip:'c',asset:other.id,at:2,duration:1,sourceStart:4,sourceEnd:6,rate:2,reverse:true}
 for(const [asset,start,duration] of [['target',2,.25],['other',5.5,.5]]){
   const request={kind:'audition',asset,start,duration}
   const base=motion(project,request)
   const frame=audition(project,request,base,[link])
   assert.equal(frame.source.asset,other)
   assert.equal(frame.target.asset,song)
   assert.equal(frame.verified,true)
   assert.equal(frame.edges[0].targetStart,2)
   assert.equal(frame.edges[0].targetEnd,2.25)
   assert.equal(frame.edges[0].sourceStart,5.5)
   assert.equal(frame.edges[0].sourceEnd,6)
   assert.equal(audition(project,request,base,[{...link,at:5,sourceStart:0,sourceEnd:2}]),base)
 }
})
test('A match in residual audio is a test, not an original waveform alignment',()=>{
 const trial=motion(project,{kind:'rank',result:{results:[hit],subtracted:{asset:'other'},start:4,duration:.5}})
 assert.equal(trial.verified,false)
 assert.equal(trial.label,'Residual test')
 assert.deepEqual(trial.edges,[])
})

test('Trace follows a stored comparison independently of newer tests and pauses on a manual source change',()=>{
 const ui=stripTypeScriptTypes(readFileSync(new URL('../src/motion.ts',import.meta.url),'utf8'))
 const trace=stripTypeScriptTypes(readFileSync(new URL('../src/traceData.ts',import.meta.url),'utf8'))
 const links=[]
 const el=new Map(),noop=()=>{},win=new EventTarget(),loaded=[],opened=[]
 const $=id=>{
  if(!el.has(id))el.set(id,{
   lastChild:{},dataset:{},style:{removeProperty:noop},classList:{contains:key=>key==='docked',remove:noop},
   setAttribute:noop,addEventListener:noop,replaceChildren:noop,querySelector:noop,hidden:true
  })
  return el.get(id)
 }
 const env={window:win,document:{body:{classList:{contains:()=>false}}},p:project,$,$$:()=>[],svg:()=>'',esc:String,
  getSourceLinks:()=>links,linkIndex:{},secs:a=>a.pcm.length/44100,frame:t=>Math.round(44100*t),
  isMap:()=>true,busy:false,story:false,reduced:{matches:true},cancelAnimationFrame:noop,traceGuide:noop,
  drawMotionSVG:(_canvas,view)=>loaded.push(view),setMotionSVGSelection:noop,timecode:String,
  caseShow:(id,show)=>$(id).hidden=!show,caseText:(id,t)=>$(id).textContent=t,ResizeObserver:class{observe(){}},
  sourceMapOpen:()=>false,showSourceMap:(asset,clip)=>opened.push({asset,clip}),resetSourceMap:noop,isFollowingStudio:()=>following,setStudioFollow:on=>following=on}
 let following=true
 const {lastMotionFrame,showLiveMotion,resetMotion}=Function(...Object.keys(env),stripTypeScriptTypes(src)+'\n'+trace+'\n'+ui+
  '\nreturn {lastMotionFrame,showLiveMotion,resetMotion}')(...Object.values(env))
 const hear=asset=>win.dispatchEvent(new CustomEvent('studio-evidence',{detail:{kind:'audition',asset,start:1,duration:2}}))
 hear('ref')
 const first=lastMotionFrame()
 hear('other')
 assert.equal(loaded.length,0)
 showLiveMotion()
 assert.equal(loaded.at(-1).source.asset,other)
 showLiveMotion(first)
 assert.equal(loaded.at(-1).source.asset,ref)
 assert.equal(loaded.at(-1).target.asset,song)
 assert.equal(following,true)
 // Switching to a matched recording now opens its continuous map.
 for(let i=0;i<10;i++)links.push({...hit,clip:'phase'+i,windowOnly:true,at:i*.5,duration:.5,asset:i===9?'other':'ref'})
 $('motionRecord').onchange({target:{value:'other'}})
 assert.equal(following,false)
 assert.deepEqual(opened,[{asset:'other',clip:undefined}])
 assert.equal(loaded.length,2)
 let closed=0
 win.addEventListener('traceclosed',()=>closed++)
 $('motionClose').onclick()
 assert.equal(closed,1)
 assert.equal($('motionDesk').hidden,true)
 resetMotion()
 assert.equal(lastMotionFrame(),undefined)
})
