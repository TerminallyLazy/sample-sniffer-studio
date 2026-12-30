import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'

const src=name=>stripTypeScriptTypes(readFileSync(new URL('../src/'+name+'.ts',import.meta.url),'utf8'))
const run=Function('document',[
  src('state').split('const getSlice=')[0],
  src('engine').split('function sliceGrid(')[0],
  src('rack').split('function syncTab(')[0],
  src('rack').match(/const orderPads=\[.*\]/)[0],src('trim').split('function bindTrimSurface(')[0],
  src('sampleScope'),
  `const story=false,context={currentTime:0},livePads=new Map(),hits=[],assign=[]
   function triggerGear(...args){hits.push(args)}
   function refreshVoice(){}
   function updateSteps(){}
   function programDialog(name){assign.push([name,padIndex])}
   return {p,sampleScope,sampleSlot,sampleProgress,tickSampleScope,livePads,context,hits,assign,
     mode(d,levels=false){device=d;pitched=levels}}
  `
].join('\n'))

function setup(){
  const events={},buttons=Array.from({length:16},(_,i)=>({
    dataset:{sampleKey:String(i)},style:{setProperty(k,v){this[k]=v}},classList:{toggle(k,v){this[k]=v}}
  }))
  const nodes={
    unit:{addEventListener(type,fn){events[type]=fn}},
    ssGuide:{hidden:true},ssNeedle:{setAttribute(k,v){this[k]=v}},
    sampleMap:{querySelectorAll(){return buttons}}
  }
  const r=run({getElementById:id=>nodes[id],querySelector(){}})
  const a={id:'a',name:'<Song & "test">',pcm:new Float32Array(44100)}
  r.p.target=a
  r.p.refs=[{id:'b',name:'Other',pcm:new Float32Array(88200)}]
  const zones=[{asset:'a',start:.1,end:.6},{asset:'b',start:1,end:2},{asset:'a',start:.6,end:1}]
  r.p.program={bank:0,banks:[{zones}]}
  r.p.groove={padParams:[{trimStart:.1,trimEnd:.05},{},{}],pads:Array.from({length:16},()=>Array(16).fill(0))}
  const press=(b,type='click',detail=1)=>events[type]({target:{closest(){return b}},detail,button:0,preventDefault(){}})
  return {...r,press,buttons,nodes,map:()=>press({id:'ssPage'})}
}

test('Sampler opens on frame-accurate Wave and resets to Wave on a fresh song',()=>{
  const r=setup(),html=r.sampleScope()
  assert.match(html,/id="signalLCD"/)
  assert.match(html,/IN 00:00.200/)
  assert.match(html,/OUT 00:00.550/)
  assert.match(html,/350 ms/)
  assert.doesNotMatch(html,/<Song/)
  r.map()
  assert.match(r.sampleScope(),/id="sampleMap"/)
  r.p.target={...r.p.target}
  assert.match(r.sampleScope(),/id="signalLCD"/)
  r.p.target.pcm=new Float32Array()
  const empty=r.sampleScope()
  assert.match(empty,/data-drop-role="song"/)
  assert.match(empty,/data-gear="loadSong"/)
  assert.doesNotMatch(empty,/signalLCD|sampleMap/)
  r.mode('keys')
  assert.notEqual(r.sampleScope(),empty)
})

test('Map uses physical order and shows only active-recording cuts on its rings',()=>{
  const r=setup()
  r.map()
  const html=r.sampleScope()
  assert.deepEqual(Array.from(html.matchAll(/data-sample-key="(\d+)"/g),m=>+m[1]),
    [12,13,14,15,8,9,10,11,4,5,6,7,0,1,2,3])
  assert.equal(html.match(/pathLength="1"/g).length,2)
  assert.match(html,/left:20.00000%;width:35.00000%/)
  assert.match(html,/left:50.00000%;width:50.00000%/)
  assert.match(html,/Assign A16/)
  r.mode('keys')
  assert.match(r.sampleScope(),/Play C3 · A02/)
  r.mode('pads',true)
  assert.match(r.sampleScope(),/Play A01 at 8 semitones/)
  assert.equal(r.sampleScope().match(/pathLength="1"/g).length,1)
})

test('Map plays on contact, avoids double hits, and assigns empty slots',()=>{
  const r=setup()
  r.map()
  r.press(r.buttons[0],'pointerdown')
  r.press(r.buttons[0])
  r.press(r.buttons[1],'click',0)
  assert.deepEqual(r.hits,[['pad',0,1],['pad',1]])
  r.press(r.buttons[15],'pointerdown')
  r.press(r.buttons[15])
  assert.deepEqual(r.assign,[['assign',15]])
  assert.equal(r.hits.length,2)
})

test('Loop needle follows audible direction and releases on stop. Sequence triggers stay distinct.',()=>{
  const r=setup()
  r.map()
  const v={start:1,span:2,from:.9,to:.2,key:0,pad:0,loop:true}
  const hit=r.sampleProgress(v,3.5)
  assert.equal(hit.progress,.75)
  assert.ok(Math.abs(hit.position-.725)<1e-9)
  assert.equal(r.sampleProgress({...v,loop:false},3),null)
  r.livePads.set(0,v)
  r.context.currentTime=3.5
  r.p.groove.pads[2][0]=1
  r.tickSampleScope(0)
  assert.equal(r.buttons[0].style['--progress'],'75.00000%')
  assert.equal(r.buttons[0].classList.ssLive,true)
  assert.equal(r.buttons[2].classList.ssStep,true)
  assert.equal(r.nodes.ssNeedle.visibility,'visible')
  r.livePads.clear()
  r.tickSampleScope(-1)
  assert.equal(r.nodes.ssNeedle.visibility,'hidden')
  assert.equal(r.buttons[0].classList.ssLive,false)
  assert.equal(r.buttons[2].classList.ssStep,false)
})
