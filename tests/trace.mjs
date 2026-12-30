import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'

const read=name=>readFileSync(new URL('../src/'+name,import.meta.url),'utf8')
const source=name=>stripTypeScriptTypes(read(name+'.ts'))
const fibers=source('fibers')
const {linkCurve,alongCurve,traceSamples,film}=Function(fibers+'\nreturn {linkCurve,alongCurve,traceSamples,film}')()
function near(actual,expected,eps=1e-6){
 assert.ok(Math.abs(actual-expected)<eps,actual+' should be within '+eps+' of '+expected)
}

test('Fiber endpoints and midpoints stay fixed when the two decks cross or exchange positions',()=>{
 for(const [x,y,X,Y] of [[12,19,601,480],[375,400,15,1],[70,4,70,200],[5,12,12,12],[8,8,8,8]]){
  const d=linkCurve(x,y,X,Y),back=linkCurve(X,Y,x,y)
  assert.deepEqual(alongCurve(d,0),[x,y])
  assert.deepEqual(alongCurve(d,1),[X,Y])
  near(alongCurve(d,.5)[0],(x+X)/2)
  near(alongCurve(d,.5)[1],(y+Y)/2)
  // Vertical tangents keep the strands perpendicular at both waveform anchors.
  assert.equal(d[2],x)
  assert.equal(d[4],X)
  for(let i=0;i<=40;i++){
   const t=i/40,[a,b]=alongCurve(d,t),[u,v]=alongCurve(back,1-t)
   near(a,u);near(b,v)
   assert.ok(a>=Math.min(x,X)-1e-8&&a<=Math.max(x,X)+1e-8)
   assert.ok(b>=Math.min(y,Y)-1e-8&&b<=Math.max(y,Y)+1e-8)
  }
 }
})

test('Trace waveform reports absolute peak and RMS independently for each PCM window',()=>{
 const pcm=Float32Array.of(1,-.75,.25,0,0,-.5,.5,1)
 const samples=traceSamples(pcm,1,7,3)
 assert.ok(samples instanceof Float32Array)
 assert.equal(samples.length,6)
 const expected=[.75,Math.sqrt(.3125),0,0,.5,.5]
 samples.forEach((v,i)=>near(v,expected[i]))
 // Mirroring time on a whole number of bins mirrors each peak/RMS pair.
 assert.deepEqual([...traceSamples(pcm.slice().reverse(),1,7,3)],[.5,.5,0,0,samples[0],samples[1]])
})

test('Sub-sample zoom, silent padding and long recordings produce finite amplitudes',()=>{
 assert.deepEqual([...traceSamples(Float32Array.of(-.25,.5),0,2,4)],[.25,.25,.25,.25,.5,.5,.5,.5])
 assert.deepEqual([...traceSamples(Float32Array.of(-.5,1),-2,4,3)],[0,0,1,Math.sqrt(.625),0,0].map(Math.fround))
 assert.deepEqual([...traceSamples(new Float32Array(),0,100,2)],[0,0,0,0])
 const pcm=new Float32Array(300000).fill(-.125)
 for(const s of traceSamples(pcm,0,pcm.length,23))near(s,.125)
})

test('Trace canvas preserves CSS coordinates and respects the backing texture budget',()=>{
 const calls=[]
 const context={setTransform:(...args)=>calls.push(args),clearRect:(...args)=>calls.push(args)}
 const cv={clientWidth:4100,clientHeight:2800,getContext:()=>context}
 assert.equal(film(cv,2.4),context)
 assert.ok(cv.width<=3800&&cv.height<=1750)
 assert.deepEqual(calls,[[cv.width/4100,0,0,cv.height/2800,0,0],[0,0,4100,2800]])
 cv.clientWidth=0
 assert.equal(film(cv),undefined)
 assert.equal(calls.length,2)
})

// Use the production timeline, DSP, hit testing, selection and undo paths. The
// small DOM below supplies geometry and tracks temporary drag elements. There
// is no real audio device, worker or browser in the Node test process.
const transport=source('transport')
const trajectory=transport.slice(transport.indexOf('function sourcePosition('),transport.indexOf('function updateCursors('))
const makeTrace=Function('document','window','ResizeObserver','DOMMatrix','getComputedStyle',[
 read('dsp.js'),source('state'),source('input').split('function split(')[0],trajectory,fibers,source('trace'),`
 let playing=false,story=null,audition=null,sourceKey='',sourceAsset=null,sourceStart=0,sourceEnd=2
 const icons={},reduced={matches:false}
 const heard=[],px=n=>n+'px',colorOf=()=>'#77e3ff'
 const preview=(c,step='clip',s)=>heard.push([c?.id,step,s?.id])
 function render(){}
 function waveform(){}
 function seek(t){pos=t}
 function sourceView(id){sourceAsset=getAsset(id)}
 function tickStrip(){}
 p.target={id:'song',name:'Test',pcm:new Float32Array(44100*4)}
 p.slices=[{id:'A',asset:'song',start:.125,end:.875},{id:'B',asset:'song',start:1,end:1.5}]
 p.clips=[{id:'one',slice:'A',at:.5},{id:'two',slice:'B',at:2},{id:'three',slice:'A',at:3}]
   .map(c=>({...c,rate:1,gain:1,reverse:false,pitch:0,score:.8}))
 page='map';selected='one'
 traceMedia=sourceAsset=p.target
 traceFrom=0;traceTo=2;traceSpan=4
 const motion=[]
 tracePaint.pulse=(id,t)=>motion.push({id,t})
 function playback(options={}){
   playing=!!options.playing;mode=options.mode||'target'
   audition=options.audition||null;story=options.story||null
   if(options.source)sourceView(options.source)
 }
 function routes(solo){
  isolate=solo
  traceCuts=[{sid:'A',mid:.25},{sid:'B',mid:.625}]
  traceMarks=p.clips.map(c=>projectClip(c,traceSpan))
  let paths
  tracePaint.layout=list=>paths=list
  routeMap()
  return paths
 }
 return {p,heard,mapView,projectClip,duration,sourcePosition,traceHead,historyStep,routes,
   playback,tracePhase,motion,tickTrace,drawProjection,resetTrace,
   projection:()=>({source:traceMedia?.id,marks:traceMarks.map(m=>m.id),cuts:traceCuts.map(s=>s.sid)}),
   selection:()=>selected,position:()=>pos,undoCount:()=>undoStack.length}
 `].join('\n'))

function fixture(){
 const nodes=new Map(),ghosts=new Set()
 function node(id){
  if(!nodes.has(id))nodes.set(id,{
   dataset:{},setAttribute(){},style:{setProperty(){}},classList:{remove(){},add(){},toggle(){}},
   setPointerCapture(){},addEventListener(){},
   querySelector:sel=>node(id+' '+sel),
   getBoundingClientRect:()=>({left:100,right:900,top:200,bottom:280,width:800,height:80}),
   remove(){ghosts.delete(this)}
  })
  return nodes.get(id)
 }
 const document={
  getElementById:node,querySelectorAll:()=>[],addEventListener(){},
  createElement:()=>node('ghost'),body:{appendChild:n=>ghosts.add(n)}
 }
 const app=makeTrace(document,{addEventListener(){}},class {observe(){}},class {e=0;f=0},()=>({transform:'none'}))
 function gesture(dataset,x,endX=x,endY=235,finish='pointerup'){
  const upper=!!dataset.orig
  const target={dataset,closest(sel){
   if(sel==='[data-orig],[data-route],[data-beat]')return this
   if(sel==='[data-route]'&&dataset.route)return this
   if(sel==='button.traceHit'&&!dataset.route)return this
   if(sel==='#originalPlate'&&upper)return node('originalPlate')
   if(sel==='.tracePlate'&&!dataset.route)return node(upper?'originalPlate':'beatPlate')
   return null
  }}
  const event={pointerId:1,button:0,target,clientX:x,clientY:upper?40:235,preventDefault(){}}
  app.mapView.onpointerdown(event)
  if(x!==endX||event.clientY!==endY){
   event.clientX=endX;event.clientY=endY
   app.mapView.onpointermove(event)
  }
  app.mapView['on'+finish]({...event,type:finish})
  assert.equal(ghosts.size,0,'drag preview must be removed')
 }
 return {...app,node,gesture}
}

test('Reversing a trimmed, double-speed hit reverses only the source playhead',()=>{
 const app=fixture()
 const c={...app.p.clips[0],trimStart:.125,trimEnd:.25,rate:2,pitch:3}
 // The trimmed interval rounds to 16,538 source frames at 44.1 kHz.
 const elapsed=8269/44100
 near(app.duration(c),elapsed)
 const mark=app.projectClip(c,4)
 near(mark.x,.125);near(mark.w,elapsed/4);near(mark.mid,(.5+elapsed/2)/4)
 for(const reverse of [false,true]){
  c.reverse=reverse
  for(const t of [0,.25,.5,.75,1]){
   const target=c.at+t*app.duration(c)
   const source=app.sourcePosition(c,target)
   near(source,reverse ? .625-t*elapsed*2 : .25+t*elapsed*2)
   app.traceHead(target,source,c,c.slice)
   near(parseFloat(app.node('originalPlate .hand').style.left),source*50,1e-5)
   near(parseFloat(app.node('beatPlate .hand').style.left),target*25,1e-5)
  }
 }
 const clipped=app.projectClip({...c,at:3.875,mute:true},4)
 near(clipped.w,.125/4);near(clipped.mid,3.9375/4)
 assert.equal(clipped.quiet,true)
})

test('Tapping a repeated hit, its source and its fiber selects the requested occurrence and preview',()=>{
 const a=fixture()
 a.gesture({beat:'three'},700,703)
 assert.equal(a.selection(),'three')
 a.gesture({orig:'A'},135,135,40)
 assert.equal(a.selection(),'three')
 a.gesture({route:'two'},450)
 assert.equal(a.selection(),'two')
 assert.equal(a.position(),2)
 assert.deepEqual(a.heard,[['three','clip',undefined],['three','raw','A'],['two','compare',undefined]])
 assert.equal(a.undoCount(),0)
})

test('Dragging an existing hit preserves the grab offset, snaps and makes a single undoable edit',()=>{
 const a=fixture()
 a.gesture({beat:'one'},225,297)
 near(a.p.clips[0].at,.875)
 assert.equal(a.p.clips[0].edited,true)
 assert.equal(a.undoCount(),1)
 assert.equal(a.position(),.875)
 a.historyStep()
 assert.equal(a.p.clips[0].at,.5)
 a.historyStep(true)
 assert.equal(a.p.clips[0].at,.875)
})

test('Dragging to an occupied beat swaps times and preserves clip identities and edits',()=>{
 const a=fixture()
 a.p.clips[1].reverse=true
 a.gesture({beat:'two'},500,200)
 assert.deepEqual(a.p.clips.map(c=>[c.id,c.at,c.reverse]),[['one',2,false],['two',.5,true],['three',3,false]])
 assert.ok(a.p.clips[0].edited&&a.p.clips[1].edited)
 assert.equal(a.selection(),'two')
 a.historyStep()
 assert.equal(a.selection(),'one')
 assert.deepEqual(a.p.clips.map(c=>c.at),[.5,2,3])
})

test('Dragging from a source creates a new occurrence and replaces only an occupied destination',()=>{
 const a=fixture()
 a.gesture({orig:'A'},150,400)
 const inserted=a.p.clips.at(-1)
 assert.equal(inserted.slice,'A')
 assert.equal(inserted.at,1.5)
 assert.equal(inserted.id,a.selection())
 assert.equal(a.p.clips.length,4)
 a.gesture({orig:'B'},335,400)
 assert.equal(a.p.clips.length,4)
 assert.ok(!a.p.clips.includes(inserted))
 assert.equal(a.p.clips.at(-1).slice,'B')
 assert.equal(a.p.clips.at(-1).at,1.5)
 assert.equal(a.undoCount(),2)
})

test('Canceled, lost-capture and off-deck drags leave the arrangement and audition unchanged',()=>{
 const a=fixture(),before=structuredClone(a.p.clips)
 a.gesture({beat:'two'},500,200,230,'pointercancel')
 a.gesture({orig:'A'},140,500,240,'lostpointercapture')
 a.gesture({beat:'one'},200,499,385)
 assert.deepEqual(a.p.clips,before)
 assert.equal(a.selection(),'one')
 assert.equal(a.undoCount(),0)
 assert.deepEqual(a.heard,[])
})

test('Zoomed decks anchor every repeat to the same source midpoint and update routes after a swap',()=>{
 const a=fixture()
 a.node('field').clientWidth=600
 a.node('field').getBoundingClientRect=()=>({left:50,top:20,width:1200})
 a.node('originalPlate .glassLane').getBoundingClientRect=()=>({left:250,bottom:180,width:640})
 a.node('beatPlate .glassLane').getBoundingClientRect=()=>({left:150,top:560,width:800,right:950,bottom:640})
 const routes=a.routes(false)
 assert.deepEqual(routes.map(r=>r.id),['one','two','three'])
 // Geometry is in field coordinates, before the 2× zoom and pan.
 assert.deepEqual(routes[0].d.slice(0,2),[180,80])
 assert.deepEqual(routes[2].d.slice(0,2),[180,80])
 assert.deepEqual(routes[1].d.slice(0,2),[300,80])
 assert.deepEqual(routes[1].d.slice(-2),[275,270])
 assert.deepEqual(a.routes(true).map(r=>r.id),['one','three'])
 a.gesture({beat:'two'},550,250,585)
 const updated=a.routes(true)
 assert.equal(updated.length,1)
 assert.equal(updated[0].id,'two')
 assert.deepEqual(updated[0].d.slice(-2),[125,270])
})

test('One marker follows trimmed playback and raw source timing, including reverse, pause and gaps',()=>{
 const a=fixture(),c=a.p.clips[0],s=a.p.slices[0]
 Object.assign(c,{trimStart:.125,trimEnd:.25,rate:2,reverse:true})
 a.drawProjection()
 const at=c.at+a.duration(c)*.25
 a.playback({playing:true})
 a.traceHead(at,a.sourcePosition(c,at),c,c.slice)
 assert.equal(a.motion.at(-1).id,c.id)
 near(a.motion.at(-1).t,.75)
 near(a.tracePhase(c,s,c.at-.2,0),1)
 near(a.tracePhase(c,s,c.at+a.duration(c)+.2,0),0)
 a.traceHead(at+.4,-1,null,'')
 assert.equal(a.motion.at(-1).id,'')
 const story={index:0,list:a.p.clips,step:'raw',paused:true}
 a.playback({story})
 a.traceHead(c.at,.3125,null,'A')
 assert.deepEqual(a.motion.at(-1),{id:c.id,t:.25})
 const count=a.motion.length
 a.tickTrace(1000000)
 assert.equal(a.motion.length,count)
 story.step='clip'
 a.traceHead(at,a.sourcePosition(c,at),c,c.slice)
 near(a.motion.at(-1).t,.75)
 story.step='whole'
 a.traceHead(.2,-1,null,'')
 assert.equal(a.motion.at(-1).id,'')
 a.playback({audition:{step:'raw',c:a.p.clips[2]}})
 a.traceHead(3,.5,null,'A')
 assert.deepEqual(a.motion.at(-1),{id:'three',t:.5})
 a.playback()
 a.tickTrace(1000030)
 assert.equal(a.motion.at(-1).id,'')
 assert.equal(a.node('originalPlate .hand').hidden,true)
})

test('Changing playback sources replaces the upper deck and clears stale paths',()=>{
 const a=fixture()
 a.p.refs.push({id:'ref',name:'Original',pcm:new Float32Array(44100*2)})
 a.p.slices[1].asset='ref'
 a.drawProjection()
 assert.deepEqual(a.projection(),{source:'song',marks:['one','two','three'],cuts:['A']})
 a.playback({playing:true,source:'ref'})
 a.traceHead(2.1,1.1,a.p.clips[1],'B')
 assert.deepEqual(a.projection(),{source:'ref',marks:['one','two','three'],cuts:['B']})
 assert.equal(a.motion.at(-1).id,'two')
 a.playback()
 a.tickTrace(120)
 assert.equal(a.projection().source,'song')
 a.resetTrace()
 assert.deepEqual(a.projection(),{source:undefined,marks:[],cuts:[]})
 assert.equal(a.node('hitPaths').innerHTML,'')
})

test('A zero-frame region never draws a path or emits a pulse. One audible frame remains valid',()=>{
 const a=fixture(),c=a.p.clips[1]
 c.trimEnd=.5-.3/44100
 assert.equal(a.duration(c),0)
 assert.equal(a.tracePhase(c,a.p.slices[1],c.at,0),null)
 a.drawProjection()
 assert.deepEqual(a.projection().marks,['one','three'])
 c.trimEnd=.5-.8/44100
 a.drawProjection()
 assert.deepEqual(a.projection().marks,['one','two','three'])
 a.playback({playing:true,mode:'rebuild'})
 c.mute=true
 a.drawProjection()
 a.traceHead(c.at,1,c,c.slice)
 assert.equal(a.motion.at(-1).id,'')
})

test('Stereo waveform keeps isolated single-frame transients even in wide time bins',()=>{
 const l=new Float32Array(44100),r=l.slice()
 l[4813]=-.8;r[4813]=.8;r[9701]=1
 const [peak,power]=traceSamples([l,r],0,l.length,1)
 assert.equal(peak,1)
 near(power,Math.sqrt((.64+.5)/l.length))
})

test('A static canvas has no stream. A single audio sample controls its sole moving marker',()=>{
 const calls=[]
 const g={setTransform(){},clearRect(){calls.push('clear')},beginPath(){},moveTo(){},
   bezierCurveTo(){},stroke(){},fill(){},arc(x,y){calls.push([x,y])}}
 const cv={clientWidth:100,clientHeight:60,getContext:()=>g}
 const reduced={matches:false}
 const paint=Function('$','reduced','esc','timecode',fibers+'\nreturn tracePaint')(()=>cv,reduced,String,String)
 const d=linkCurve(1,2,80,58)
 paint.layout([{id:'one',sid:'A',at:0,col:'#5af2b1',d}],'one')
 assert.ok(!calls.some(Array.isArray))
 paint.pulse('one',.4)
 assert.deepEqual(calls.at(-1),alongCurve(d,.4))
 const count=calls.length
 paint.pulse('one',.4)
 assert.equal(calls.length,count)
 paint.pulse('')
 assert.equal(calls.at(-1),'clear')
 reduced.matches=true
 paint.pulse('one',.6)
 assert.equal(calls.filter(Array.isArray).length,1)
 paint.clear()
 paint.pulse('one',.8)
 assert.equal(calls.at(-1),'clear')
})
