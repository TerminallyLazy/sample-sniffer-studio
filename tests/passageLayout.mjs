import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'

const ts=name=>stripTypeScriptTypes(readFileSync(new URL('../src/'+name+'.ts',import.meta.url),'utf8'))
// Exercise the same projection, two recording clocks, SVG geometry and
// document validation as the browser, without a device or user recordings.
const setup=Function('p',[
 'const document={getElementById(){return null}},icons={}',
 ts('project'),ts('state').split('const empty=')[0],ts('view').split('function colorOf')[0],
 ts('traceData'),ts('mapViewport'),ts('passageLayout'),ts('timeline'),
 ts('sourceMap').split('const mapSizes')[0],
 ts('sourceMap').slice(ts('sourceMap').indexOf('function mapTable'),ts('sourceMap').indexOf('function lastCrateScan')),
 ts('passageEdit').split('function writePassage')[0],
 `function motionPath(){return 'M0 0 H1600'}
 function creditRows(){return ''}
 return {passageLayers,mapHitTime,targetStripes,timelineWindow,timelinePart,zoomAnchor,mapCurve,passageData,sourceKeyFor,traceData,traceReport,
  intervalRows,passageMove,passageBounds,revisedPassages,serializeProject,deserializeProject,editPosition,
  slicePlacement,mapStages,mapSpan,mapDrawing,passageBox,passageFields,setup:data=>mapModel=data}`
].join('\n'))
function session(){
 const audio=id=>({id,name:id,pcm:new Float32Array(44100*2)})
 const target=audio('target'),refs=['horns','strings','piano','bass','brass','extra'].map(audio)
 const p={target,refs,clips:[],slices:[],baseline:[],events:[],bpm:96,range:null,demo:false}
 const links=refs.slice(0,5).map(({id},i)=>({asset:id,at:i/4,duration:.25,sourceStart:1,sourceEnd:1.25,windowOnly:true}))
 links.push({...links[0],at:1.25,reverse:true},{...links[4],at:.625,sourceStart:0,sourceEnd:.25})
 return {p,links}
}
test('Five sources reach one target including repeats and layers. Unmatched takes have no invented waveform',()=>{
 const {p,links}=session(),ui=setup(p)
 const data=ui.passageData(p,links,{checkedReferences:p.refs.map(a=>a.id)})
 const html=ui.mapStages(data)
 assert.equal(data.sources,5)
 assert.equal(data.links.length,7)
 assert.equal(data.overlap,.25)
 assert.equal(data.seconds,1.5)
 assert.equal(data.rows[5].state,'no verified passage')
 assert.equal((html.match(/id="targetRail"/g)||[]).length,1)
 assert.equal((html.match(/data-rail=/g)||[]).length,6)
 assert.equal((html.match(/class="mapGap"/g)||[]).length,2)
 assert.ok(html.indexOf('data-rail="2"')<html.indexOf('id="targetRail"'))
 assert.ok(html.indexOf('data-rail="3"')>html.indexOf('id="targetRail"'))
 assert.ok(html.indexOf('data-row="5"')>html.indexOf('id="mapWaiting"'))
 const repeat=data.rows[0].links
 assert.equal(repeat[0].color,repeat[1].color)
 assert.notEqual(repeat[0].color,data.rows[1].links[0].color)
 assert.notEqual(ui.sourceKeyFor(repeat[0]),ui.sourceKeyFor(repeat[1]))
 assert.equal(ui.mapCurve(false,307,1170),'M307,0 C307,46 1170,54 1170,100')
 assert.equal(ui.mapCurve(true,307,1170),'M307,100 C307,54 1170,46 1170,0')
 const axis=ui.mapSpan(2)
 assert.deepEqual(ui.passageBox(axis,repeat[1],true),{left:.5,width:.125})
 assert.deepEqual(ui.passageBox(axis,repeat[1],false),{left:.625,width:.125})
 const target=ui.mapDrawing(p.target,axis,data.links)
 for(const r of data.rows.filter(r=>r.links.length)){
  const source=ui.mapDrawing(r.asset,axis,r.links,r.index)
  for(const m of r.links){
   const marker=`data-passage="${m.number}" fill="${m.color}"`
   assert.ok(source.includes(marker)&&target.includes(marker))
  }
 }
})
test('With only mix cuts, the target cannot become its own source',()=>{
 const {p,links}=session()
 p.refs=[]
 p.clips=[{id:'mix1',slice:'A',at:0}]
 p.slices=[{asset:p.target.id,id:'A',start:.2,end:.9}]
 const ui=setup(p)
 const data=ui.passageData(p,[{...links[0],asset:p.target.id}],{})
 assert.equal(data.sources,0)
 assert.equal(data.links.length,0)
 assert.equal((ui.mapStages(data).match(/data-rail=/g)||[]).length,1)
})
test('A correction follows one occurrence through sorting and save, never becoming measured evidence',async()=>{
 const {p,links}=session(),ui=setup(p)
 const report=()=>ui.traceReport(ui.traceData(p,links,{}))
 const before=report(),first=ui.passageData(p,links,{}).links[0]
 const next=ui.passageMove(first.from,'target','move',44100*3,88200)
 assert.deepEqual(next,[44100,55125,77175,88200])
 p.traceEdits=ui.revisedPassages([],first,next)
 const loaded=await ui.deserializeProject(ui.serializeProject(p))
 assert.deepEqual(loaded.traceEdits,p.traceEdits)
 const edited=ui.passageData(loaded,links,{})
 const m=edited.links.at(-1)
 assert.equal(m.origin,first.origin)
 assert.equal(m.at,1.75)
 assert.equal(m.adjusted,true)
 assert.equal(m.color,first.color)
 assert.equal(edited.links.filter(x=>x.adjusted).length,1)
 assert.equal(ui.passageData(loaded,[],{}).links.length,0)
 assert.ok(!ui.passageData(loaded,[{...links[0],at:1/44100}],{}).links.some(x=>x.adjusted))
 assert.deepEqual(report(),before)
 assert.deepEqual(ui.revisedPassages(loaded.traceEdits,m,m.from),[])
})
test('An edited time range cannot refer to the mix, leave its recording, change scores or use an unbounded rate',async()=>{
 const {p,links}=session(),ui=setup(p)
 const from=ui.passageBounds(links[0]),asset=links[0].asset
 p.traceEdits=[{asset,from,to:from,score:.999}]
 const loaded=await ui.deserializeProject(ui.serializeProject(p))
 assert.equal(loaded.traceEdits[0].score,undefined)
 for(const edit of [{asset:p.target.id},{to:[-5,10,0,15]},{to:[1,95000,2,75000]},{from:[0,5,0,0]},{to:[0,500,50,51]}]){
  assert.throws(()=>ui.serializeProject({...p,traceEdits:[{asset,from,to:from,...edit}]}),/trace adjustment/)
 }
 assert.equal(ui.editPosition('01:16.280'),Math.round(76.28*44100))
 assert.equal(ui.editPosition('76,28'),Math.round(76.28*44100))
 assert.ok(Number.isNaN(ui.editPosition('00:60.001')))
 assert.deepEqual(ui.passageMove(from,'source','start',50000,88200),[54684,55125,0,11025])
 assert.deepEqual(ui.passageMove(from,'source','move',-50000,88200),[0,11025,0,11025])
})
test('A nine-way overlap stays local to the colliding cuts, including when loaded out of order',()=>{
 const {p}=session(),ui=setup(p)
 const a=[0,.1],b=[.1,.2],c=[.4,.6]
 const stack=Array.from({length:9},(_,i)=>[.21+i*.01,.4])
 const slots=ui.intervalRows([b,...stack.reverse(),a,c],s=>s[0],s=>s[1])
 for(const item of [a,b,c])assert.deepEqual(slots.get(item),{level:0,depth:1})
 assert.equal(new Set(stack.map(s=>slots.get(s).level)).size,9)
 assert.ok(stack.every(s=>slots.get(s).depth===9))
})
test('Arrange zoom uses independent source and project clocks and crops rather than stretching edge cuts',()=>{
 const {p}=session(),ui=setup(p)
 const source=ui.timelineWindow(12,212,4,112,.5)
 const target=ui.timelineWindow(0,100,4,48,.5)
 assert.deepEqual(source,{lo:87,hi:137,width:50})
 assert.deepEqual(target,{lo:35.5,hi:60.5,width:25})
 assert.equal(ui.timelinePart(source,50,80),null)
 assert.deepEqual(ui.timelinePart(source,75,112),{lo:87,hi:112,left:0,width:.5})
 assert.deepEqual(ui.timelinePart(target,55.5,66),{lo:55.5,hi:60.5,left:.8,width:.2})
 const anchor=ui.zoomAnchor(source,115,.25)
 const next=ui.timelineWindow(12,212,8,anchor.point,anchor.fraction)
 assert.equal(next.lo+next.width*.25,99.5)
 assert.deepEqual(ui.timelineWindow(12,212,1,next.lo),{lo:12,hi:212,width:200})
 assert.deepEqual(ui.slicePlacement({at:7,trimStart:1,trimEnd:2,rate:2,reverse:true},{start:130,end:135}),{lo:131,hi:133,src:132,at:7.5})
})

test('A lower recording entering before the upper one keeps its side only during overlap',()=>{
 const {p}=session(),ui=setup(p)
 const lower={row:2,at:0,duration:2},upper={row:0,at:.5,duration:.75}
 const parts=ui.targetStripes([lower,upper])
 assert.deepEqual(parts.get(lower),[
  {start:0,end:22050,level:0,depth:1},
  {start:22050,end:55125,level:1,depth:2},
  {start:55125,end:88200,level:0,depth:1}
 ])
 assert.deepEqual(parts.get(upper),[{start:22050,end:55125,level:0,depth:2}])
})
test('A reimported copy of the target and a zero-frame passage never produce a source route',()=>{
 const {p,links}=session(),ui=setup(p)
 const data=ui.passageData(p,[links[0],{...links[1],duration:1e-9},links[2]],{
  ignoredReferences:[links[0].asset],ambiguousReferences:[links[2].asset]})
 assert.equal(data.links.length,0)
 assert.equal(data.rows[0].state,'duplicate of target')
 assert.equal(data.rows[2].state,'duplicate reference')
})

test('Layer switches stay at one target sample across adjacent, stacked and repeated hits',()=>{
 const {p}=session(),ui=setup(p)
 const earlier={row:1,at:.1,duration:.4},short={row:0,at:.3,duration:.55}
 const main={row:1,at:.57,duration:1.4},later={row:0,at:.85,duration:.7}
 const third={row:2,at:.86,duration:.4},duplicate={...third,at:.87}
 const links=[earlier,short,main,later,third,duplicate]
 // Starting with the long passage should not hop to the earlier one
 // when the short passage straddles both.
 const layers=ui.passageLayers(links,main)
 assert.deepEqual(layers,[short,main])
 assert.equal(layers[(layers.indexOf(short)+1)%layers.length],main)
 assert.deepEqual(ui.passageLayers(links,main,.85),[later,main])
 assert.deepEqual(ui.passageLayers(links,main,.9),[later,main,third])
 assert.deepEqual(ui.passageLayers(links,duplicate,.9),[later,main,duplicate])
 assert.deepEqual(ui.passageLayers([short,later],short),[short])
 assert.deepEqual(ui.passageLayers([short,{...earlier,at:.85-1/44100}],short).map(m=>m.row),[0,1])
})
test('Clicks in a stretched or reversed source identify the right point in the target',()=>{
 const {p}=session(),ui=setup(p)
 const clip={at:1,duration:.5,sourceStart:0,sourceEnd:1,reverse:false}
 assert.equal(ui.mapHitTime(clip,true,.75),1.375)
 assert.equal(ui.mapHitTime({...clip,reverse:true},true,.75),1.125)
 assert.equal(ui.mapHitTime(clip,false,1.25),1.25)
})
