import { makeDemo } from './fixture.js'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'

const read=file=>readFileSync(new URL('../src/'+file, import.meta.url),'utf8')
const ts=name=>stripTypeScriptTypes(read(name+'.ts'))
const hz=44100
const frame=t=>Math.round(t*hz)
const energy=pcm=>pcm.reduce((s,v)=>s+v*v,0)

// Drive the actual browser worker entry point with a synchronous message sink.
function demoProject() {
  const worker={},messages=[]
  const code=['music','analysis','worker'].map(k=>read(k+'.js')).join('\n')
  Function('self','postMessage',code)(worker,m=>messages.push(m))
  const {target,refs}=makeDemo()
  worker.onmessage({data:{target,refs}})
  const end=messages.at(-1)
  assert.ok(end.result,end.error)
  const {bpm,clips,slices,events,music}=end.result
  return {target,refs,bpm,clips,slices,events,music,baseline:structuredClone(clips),
    beatOffset:music.beatOffset,demo:false,range:null}
}

// Keep the production transport, project validation, undo, DSP and controls.
// Mock device I/O, animation, DOM geometry and wall-clock time only.
const run=Function('document','window','deviceContext','performance','ResizeObserver','setTimeout',[
  read('dsp.js'), read('music.js'), read('groove.js'),
  ts('project'),ts('state'),ts('transport'),ts('console').split('function drawGauge(')[0],
  ts('files').split('function filesDialog(')[0],ts('engine'),ts('trim'),ts('rack'),ts('synthScope'),ts('sampleScope'),ts('rhythmScope'),ts('matrix'),
  `
    const icons={},cratePanel={open:false}
    const cancelAnimationFrame=()=>{},requestAnimationFrame=()=>0
    let sourceKey='', sourceStart=0, sourceEnd=1, lastActive='', page='rack', reduced={matches:true}
    context=deviceContext;bus={}
    function stopPads(){}
    function stopSniff(){}
    function resetSniff(){}
    function drawTone(){}
    function modes(){}
    function render(){paintRack()}

    return {rackAction, install, serializeProject, deserializeProject, historyStep, groove, sliceGrid,
      rackProject, rackEdit, padZone, padTag, writeStep, triggerGear, applyRackCommand,
      keyboard, buildPads, renderBounce, stereoMix, stopPattern, silenceRack,
      get p(){return p}, get metadata(){return rackMetadata()},get stack(){return undoStack.length},
      changeBank(i){rackAction('bank-'+i)},
      get active(){return currentVoices.size}
    }
  `
].join('\n'))

function setup(project) {
  const nodes = new Map()
  function element(key) {
    if(!nodes.has(key))nodes.set(key,{
      id:key, dataset:{},querySelector(){return null},querySelectorAll(){return []},style:{setProperty(){}}, classList:{remove(){},add(){},toggle(){}},
      addEventListener(type,handler){ this['on'+type]=handler },
      showModal(){this.open=true}, close(){this.open=false},
      get valueAsNumber(){return +this.value},
      parentElement:{parentElement:{querySelector(){return {textContent:''}}}},
      setAttribute(k,v){this[k]=v},getAttribute(k){return this[k]}
    })
    return nodes.get(key)
  }
  const document={getElementById:element,querySelector:element,querySelectorAll:()=>[]}
  const sources=[]
  const ctx={
    currentTime:0,
    createBuffer(n,length,rate){
      assert.equal(rate,hz)
      return {duration:length/rate, data:Array.from({length:n},()=>new Float32Array(length)),
        copyToChannel(signal,index){ this.data[index].set(signal) }}
    },
    createBufferSource(){
      const source={playbackRate:{value:1},connect(){},disconnect(){this.connected=false},
        start(at,offset){this.at=at;this.offset=offset;this.connected=true},
        stop(){this.stopped=true}}
      sources.push(source)
      return source
    }
  }
  const timer={setTimeout(){return 0},addEventListener(type,handler){this[type]=handler}}
  const rack=run(document,timer,ctx,{now:()=>ctx.currentTime*1000},class{observe(){}},timer.setTimeout)
  element('zoneAsset').value=project.target.id
  element('zoneMethod').value='even'
  element('zoneCount').value=16
  element('zoneIn').value=0
  element('zoneOut').value=project.target.pcm.length/hz
  rack.install(project)
  function keydown(key){
    let consumed=false
    timer.keydown({key,target:{matches:()=>false},preventDefault(){consumed=true},stopImmediatePropagation(){}})
    return consumed
  }
  return {rack,ctx,sources,element,keydown}
}

function smallProject(){
  const tone=f=>Float32Array.from({length:hz},(_,i)=>.25*Math.sin(2*Math.PI*i*f/hz))
  const target={id:'target',name:'Track',pcm:tone(220)}
  const refs=[{id:'sample',name:'Keys',pcm:tone(330)}]
  const slices=[{id:'A',asset:'sample',start:.1,end:.4}]
  const clips=[{id:'c1',slice:'A',at:0,rate:1,gain:1,score:.91,pitch:0,reverse:false}]
  return {target,refs,slices,clips,baseline:structuredClone(clips),events:['c1'],
    demo:false,bpm:120,range:null,beatOffset:.081}
}

test('Demo analysis reaches the tempo display, source zones, pads and sampling keyboard',()=>{
  const {rack:r,sources,element,keydown}=setup(demoProject())
  const {p}=r
  assert.equal(p.bpm,120)
  assert.equal(p.music.bpm,120)
  assert.ok(p.music.key)
  assert.match(element('musicBpm').innerHTML,/120/)
  assert.ok(element('musicKey').textContent.startsWith(p.music.key))
  const [a,b,c,d]=p.program.banks
  assert.deepEqual(p.program.banks.map(bank=>bank.zones.filter(Boolean).length),[16,4,16,0])
  assert.equal(a.zones[0].asset,p.target.id)
  assert.equal(c.zones[0].asset,p.refs[0].id)
  assert.deepEqual(b.zones.filter(Boolean).map(({asset,start,end})=>({asset,start,end})),
    p.slices.map(({asset,start,end})=>({asset,start,end})))
  r.changeBank(1)
  assert.equal(r.padTag(0),'B01')
  assert.equal(r.metadata.bank,1)
  assert.deepEqual(r.metadata.assigned,[0,1,2,3])
  r.applyRackCommand({target:'keys'})
  assert.equal(r.metadata.device,'keys')
  const hits=markup=>[...markup.matchAll(/data-voice="(pad-\d+)"/g)].map(m=>m[1]).sort()
  assert.equal(hits(r.keyboard()).length,16)
  assert.deepEqual(hits(r.keyboard()),hits(r.buildPads()))
  assert.ok(keydown('w'))
  const key=sources.at(-1).buffer
  r.applyRackCommand({target:'pad:1'})
  assert.equal(r.metadata.device,'pads')
  assert.deepEqual(sources.at(-1).buffer.data,key.data)
  assert.ok(energy(key.data[0])>0)
  assert.throws(()=>r.applyRackCommand({target:'pad:5'}),/assigned/)
  assert.throws(()=>r.applyRackCommand({target:'drum:8'}),/assigned/)
  assert.throws(()=>r.applyRackCommand({target:'synth:97'}),/assigned/)
  assert.equal(d.zones.filter(Boolean).length,0)
})

test('Even and transient-aware chopping share frame boundaries and never alter source PCM',()=>{
  const song=smallProject(), pcm=song.target.pcm
  pcm.fill(0)
  for(const t of [.04,.27,.48,.76])pcm.fill(.5,frame(t),frame(t+.1))
  const original=pcm.slice()
  const {rack:r}=setup(song)
  const regular=r.sliceGrid(song.target,0,1,4,false)
  const attacks=r.sliceGrid(song.target,0,1,4,true)
  assert.deepEqual(regular.map(s=>s.start),[0,.25,.5,.75])
  for(const [i,s] of attacks.entries()){
    assert.equal(s.start,attacks[i-1]?.end??0)
    assert.ok(Math.abs(s.start-[0,.27,.48,.76][i])<.003)
    assert.ok(s.end>s.start)
  }
  assert.equal(attacks.at(-1).end,1)
  assert.equal(r.sliceGrid(song.target,.1,.1,16).length,0)
  assert.equal(r.sliceGrid(song.target,0,5/hz,16).length,5)
  assert.deepEqual(pcm,original)
})

test('Project save and reopen preserve active and inactive chops, groove, automation and stereo PCM',async()=>{
  const {rack:r,element}=setup(smallProject())
  r.rackEdit(()=>Object.assign(r.p.groove.padParams[0],{reverse:true,gain:.72,pitch:3}))
  r.changeBank(3)
  r.rackAction('chop')
  element('zoneAsset').value='sample'
  element('zoneAsset').onchange()
  element('zoneIn').value=.026
  element('zoneOut').value=.93
  element('zoneApply').onclick()
  assert.ok(!element('dialog').open)
  assert.equal(r.padZone(0).start,frame(.026)/hz)
  assert.equal(r.padZone(15).end,.93)
  assert.equal(r.padZone(0).asset,'sample')
  r.rackEdit(()=>{
    const g=r.p.groove
    Object.assign(g.padParams[4],{reverse:true,gain:.71,rate:1.05,pitch:-2,trimStart:.003,trimEnd:.009})
    g.enabled=true;g.kit='909';g.swing=.19
    g.channels.samples.pan=-1;g.channels.pads.pan=1;g.channels.pads.auto.level[6]=.7
    r.writeStep(0,'pad',4,.75,5)
    r.writeStep(5,'drum',0,.54)
    r.writeStep(4,'synth',57)
    r.writeStep(4,'synth',60)
  })
  const song=r.p
  const before=await r.renderBounce(0,1)
  assert.deepEqual(before,r.stereoMix())
  assert.ok(energy(before[0])>0&&energy(before[1])>0)
  assert.equal(energy(before[1].subarray(0,frame(song.beatOffset))),0)
  const wav=new DataView(r.groove.wav(before))
  assert.equal(wav.getUint16(22,true),2)
  const file=r.serializeProject(song)
  const reopened=await r.deserializeProject(file)
  r.install(reopened)
  assert.equal(r.metadata.bank,3)
  assert.deepEqual(r.p.program,song.program)
  assert.deepEqual(r.p.groove,song.groove)
  assert.deepEqual(r.p.beatOffset,song.beatOffset)
  assert.equal(r.p.groove.padParams,r.p.program.banks[3].params)
  assert.deepEqual(await r.renderBounce(0,1),before)
  assert.deepEqual(r.p.slices,song.slices)
  assert.deepEqual(r.p.clips,song.clips)
  r.changeBank(0)
  assert.equal(r.p.groove.padParams[0].pitch,3)
  assert.equal(r.p.groove.padParams[0].reverse,true)
  r.changeBank(3)
  assert.equal(r.p.groove.padParams[4].pitch,-2)
  assert.deepEqual(r.stereoMix(),before)
})

test('Undo and redo relink pad assignments and invalidate audio without changing trace results',()=>{
  const {rack:r}=setup(smallProject())
  const {p}=r
  const original=structuredClone(p.clips)
  const dry=r.stereoMix()
  r.changeBank(1)
  r.rackEdit(()=>{
    p.groove.enabled=true
    p.groove.padParams[0].reverse=true
    r.writeStep(0,'pad',0,.6,-2)
  })
  const first=r.stereoMix()
  assert.notEqual(first,dry)
  assert.ok(energy(first[0].subarray(frame(.32)))>0)
  assert.equal(r.stack,2)
  r.historyStep()
  assert.equal(r.metadata.bank,1)
  assert.equal(p.groove.padParams[0].reverse,false)
  assert.equal(p.groove.padParams,p.program.banks[1].params)
  assert.deepEqual(r.stereoMix(),dry)
  r.historyStep()
  assert.equal(r.metadata.bank,0)
  r.historyStep(true);r.historyStep(true)
  assert.deepEqual(r.stereoMix(),first)
  assert.deepEqual(p.clips,original)
  assert.equal(p.groove.padPitch[0][0],-2)
  assert.equal(p.groove.padParams,p.program.banks[1].params)
})

test('Virtual performance zones cannot shadow source slice IDs or modify the forensic list',()=>{
  const song=smallProject()
  song.slices[0].id=song.clips[0].slice=song.baseline[0].slice='ss_zone_0'
  const {rack:r}=setup(song)
  const q=r.rackProject()
  assert.equal(q.slices.length,17)
  assert.equal(new Set(q.slices.map(s=>s.id)).size,17)
  assert.notEqual(q.groove.padMap[0],q.clips[0].slice)
  assert.equal(q.slices.find(s=>s.id===q.groove.padMap[0]).asset,song.target.id)
  assert.equal(r.p.slices.length,1)
  assert.equal(r.p.clips[0].slice,'ss_zone_0')
  assert.ok(energy(r.triggerGear('pad',0).buffer.data[0])>0)
})

test('Recorded pad pitches and drum velocities quantize to the clock, with bounded polyphony and panic',()=>{
  const {rack:r,ctx,sources}=setup(smallProject())
  r.rackAction('record')
  r.rackAction('levels')
  ctx.currentTime=.123
  r.triggerGear('pad',12,.77)
  assert.equal(r.p.groove.pads[0][1],.77)
  assert.equal(r.p.groove.padPitch[0][1],5)
  ctx.currentTime=1.99
  r.triggerGear('drum',1,.65)
  assert.equal(r.p.groove.drums[1][0],.65)
  r.stopPattern()
  for(let i=0;i<25;i++)r.triggerGear('drum',6)
  assert.equal(r.active,24)
  assert.ok(sources[0].stopped)
  assert.ok(sources[1].stopped)
  r.silenceRack()
  assert.equal(r.active,0)
  assert.ok(sources.every(n=>n.stopped&&!n.connected))
})

test('Tap tempo updates the actual sequencer and is undoable without repitching the recording',()=>{
  const {rack:r,ctx,element}=setup(smallProject())
  const pcm=r.p.target.pcm.slice()
  for(const t of [0,.625,1.25,1.875]){
    ctx.currentTime=t
    element('tap').onclick()
  }
  assert.equal(r.p.bpm,96)
  assert.equal(r.groove.bar(r.p),2.5)
  assert.deepEqual(r.p.target.pcm,pcm)
  assert.equal(r.stack,1)
  r.historyStep()
  assert.equal(r.p.bpm,120)
})

test('Pad trim and placement add one reversible manual chop with a stable source',async()=>{
  const {rack:r,element}=setup(smallProject())
  const {p}=r
  r.rackAction('trim')
  element('zoneIn').value=.20
  element('zoneOut').value=.46
  element('zoneApply').onclick()
  r.rackAction('reverse')
  r.rackEdit(()=>Object.assign(p.groove.padParams[0],{pitch:12,rate:.75}))
  const original=structuredClone(p.clips)
  r.rackAction('place')
  const added=p.clips.find(c=>c.status==='manual')
  assert.equal(added.rate,1.5)
  assert.equal(added.reverse,true)
  assert.equal(added.pitch,0)
  assert.equal(added.score,0)
  assert.equal(p.slices.find(s=>s.id===added.slice).start,.20)
  assert.deepEqual(p.events,['c1'])
  const saved=await r.deserializeProject(r.serializeProject(p))
  assert.deepEqual(saved.clips,p.clips)
  r.historyStep()
  assert.deepEqual(p.clips,original)
  assert.equal(p.slices.length,1)
  assert.equal(r.padZone().start,.2)
})

test('Keys trigger 808, 909 and synth voices and respect live mixer mute and solo',()=>{
  const {rack:r,sources,keydown}=setup(smallProject())
  r.applyRackCommand({target:'drums'})
  assert.ok(keydown('z'))
  const original=sources.at(-1).buffer.data[0]
  r.rackAction('kit-909')
  assert.equal(r.metadata.kit,'909')
  assert.ok(keydown('z'))
  assert.notEqual(sources.at(-1).buffer.data[0][127],original[127])
  r.applyRackCommand({target:'synth'})
  assert.ok(keydown('a'))
  assert.ok(energy(sources.at(-1).buffer.data[0])>0)
  const n=sources.length
  r.rackAction('mute-synth')
  assert.ok(keydown('a'))
  assert.equal(sources.length,n)
  r.rackAction('mute-synth')
  r.rackAction('solo-kick')
  assert.ok(keydown('a'))
  assert.equal(sources.length,n)
  r.rackAction('resetSolo')
  assert.ok(keydown('a'))
  assert.equal(sources.length,n+1)
})

test('Live chopping commits adjacent, frame-locked pad zones and retains all prior zones for Undo',()=>{
  const {rack:r,element,ctx}=setup(smallProject())
  const before=structuredClone(r.p.program)
  element('zoneDisplay').getContext=()=>({fillRect(){}})
  r.rackAction('chop')
  element('chopRun').onclick()
  for(const t of [.12,.31,.8]){
    ctx.currentTime=t
    element('chopMark').onpointerdown()
  }
  element('zoneApply').onclick()
  const cells=r.p.program.banks[0].zones.filter(Boolean)
  assert.equal(cells.length,4)
  assert.deepEqual(cells.map(z=>[z.start,z.end]),[[0,.12],[.12,.31],[.31,.8],[.8,1]])
  r.historyStep()
  assert.deepEqual(r.p.program,before)
})


function dragRange(element,id,x0,x1,{cancel=false,shiftKey=false}={}){
  const canvas=element(id.startsWith('signal')?'signalLCD':'zoneDisplay')
  canvas.getBoundingClientRect=()=>({left:0,width:1000})
  const target=element(id)
  target.setPointerCapture=()=>{}
  const event=(x,type)=>({type,currentTarget:target,button:0,pointerId:7,shiftKey,clientX:x,preventDefault(){}})
  target.onpointerdown(event(x0,'pointerdown'))
  target.onpointermove(event((x0+x1)/2,'pointermove'))
  target.onpointermove(event(x1,'pointermove'))
  if(cancel)target.onpointercancel(event(x1,'pointercancel'))
  else target.onpointerup(event(x1,'pointerup'))
}

test('Dragging either direction crops only the active pad, once per gesture, and canceled drags do nothing',()=>{
  const {rack:r,element}=setup(smallProject())
  const source=r.p.target.pcm.slice()
  const original=structuredClone(r.p.program.banks[0].zones)
  dragRange(element,'signalLCD',800,200)
  assert.equal(r.stack,1)
  assert.deepEqual([r.padZone().start,r.padZone().end],[.2,.8])
  dragRange(element,'signalLCDin',200,300)
  dragRange(element,'signalLCDout',800,600)
  assert.deepEqual([r.padZone().start,r.padZone().end],[.3,.6])
  dragRange(element,'signalLCD',400,900,{shiftKey:true})
  assert.deepEqual([r.padZone().start,r.padZone().end],[.7,1])
  dragRange(element,'signalLCD',240,620,{cancel:true})
  assert.equal(r.stack,4)
  assert.deepEqual([r.padZone().start,r.padZone().end],[.7,1])
  assert.deepEqual(r.p.program.banks[0].zones.slice(1),original.slice(1))
  r.historyStep()
  assert.deepEqual([r.padZone().start,r.padZone().end],[.3,.6])
  r.historyStep(true)
  assert.deepEqual([r.padZone().start,r.padZone().end],[.7,1])
  assert.deepEqual(r.p.target.pcm,source)
})

test('Zoomed grips and keyboard nudges keep exact frames, which survive project reload and re-chop',async()=>{
  const {rack:r,element}=setup(smallProject())
  dragRange(element,'signalLCD',200,600)
  element('padZoom').onclick()
  dragRange(element,'signalLCDin',100,300)
  assert.equal(frame(r.padZone().start),frame(.30))
  element('signalLCDout').onkeydown({key:'ArrowLeft',shiftKey:true,stopPropagation(){},preventDefault(){}})
  assert.equal(frame(r.padZone().end),frame(.60)-1)
  r.rackAction('holdLoop')
  r.rackAction('choke')
  const doc=await r.deserializeProject(r.serializeProject(r.p))
  r.install(doc)
  assert.equal(r.p.groove.padParams[0].loop,true)
  assert.equal(r.p.groove.mono,false)
  r.rackAction('chop')
  assert.equal(frame(+element('zoneIn').value),frame(.3))
  assert.equal(frame(+element('zoneOut').value),frame(.6)-1)
  element('zoneApply').onclick()
  assert.equal(frame(r.padZone(0).start),frame(.30))
  assert.equal(frame(r.padZone(15).end),frame(.60)-1)
  for(let i=1;i<16;i++)assert.equal(r.padZone(i).start,r.padZone(i-1).end)
})

test('Trim silence locates sound after an empty first pad and resets stale trim offsets on apply',()=>{
  const song=smallProject()
  song.target.pcm.fill(0)
  song.target.pcm.fill(.45,frame(.2),frame(.24))
  const {rack:r,element,sources}=setup(song)
  Object.assign(r.p.groove.padParams[0],{pitch:4,reverse:true,loop:true,trimStart:.001,trimEnd:.003})
  r.rackAction('trim')
  element('zoneQuiet').onclick()
  const from=frame(+element('zoneIn').value),to=frame(+element('zoneOut').value)
  assert.equal(from,frame(.2)-88)
  assert.equal(to,frame(.24)+88)
  element('zoneListen').onclick()
  assert.deepEqual(sources.at(-1).buffer.data[0],song.target.pcm.subarray(from,to))
  element('zoneApply').onclick()
  assert.equal(r.padZone().start,from/hz)
  assert.equal(r.padZone().end,to/hz)
  const q=r.p.groove.padParams[0]
  assert.deepEqual([q.pitch,q.reverse,q.loop,q.trimStart,q.trimEnd],[4,true,true,0,0])
})

test('Trim draft keeps a single pad isolated and Chop auditions the full selection instead of just slice one',()=>{
  const {rack:r,element,sources}=setup(smallProject())
  const before=structuredClone(r.p.program.banks[0].zones)
  r.rackAction('trim')
  dragRange(element,'zoneDisplay',200,755)
  assert.deepEqual(before,r.p.program.banks[0].zones)
  element('zoneApply').onclick()
  assert.deepEqual(before.slice(1),r.p.program.banks[0].zones.slice(1))
  r.rackAction('chop')
  element('zoneListen').onclick()
  assert.equal(sources.at(-1).buffer.data[0].length,frame(.755)-frame(.2))
  element('zoneAll').onclick()
  assert.deepEqual([+element('zoneIn').value,+element('zoneOut').value],[0,1])
  assert.equal(sources.at(-1).stopped,true)
  element('zoneIn').value=.6
  element('zoneOut').value=.1
  element('zoneApply').onclick()
  assert.equal(element('zoneError').hidden,false)
  assert.equal(element('dialog').open,true)
  assert.equal(r.stack,1)
})

test('Live trims update only the selected loop, keeping velocity, polyphony and key retrigger behavior',()=>{
  const {rack:r,element,sources,keydown}=setup(smallProject())
  r.rackAction('choke')
  r.rackAction('holdLoop')
  const a=r.triggerGear('pad',0)
  r.triggerGear('pad',1)
  r.rackAction('holdLoop')
  const b=r.triggerGear('pad',1,.7)
  dragRange(element,'signalLCD',200,400)
  assert.equal(a.stopped,undefined)
  assert.equal(b.stopped,true)
  assert.equal(r.active,2)
  assert.equal(sources.at(-1).buffer.duration,.2)
  assert.deepEqual(sources.at(-1).buffer.data,r.groove.hit(r.rackProject(),'pad',1,.7))
  assert.ok(keydown('x'))
  assert.equal(r.active,1)
  r.rackAction('once')
  assert.equal(r.active,1)
  r.rackAction('stopPads')
  assert.equal(r.active,0)
})

