import {test} from 'node:test'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
import assert from 'node:assert/strict'

const read=name=>readFileSync(new URL('../src/'+name,import.meta.url),'utf8')
const mount=Function('$','rackEdit',[
 read('groove.js'), stripTypeScriptTypes(read('rack.ts').split('function syncTab')[0]),
 stripTypeScriptTypes(read('fxScreen.ts')),
 `const esc=x=>x,clamp=(n,l,h)=>Math.min(h,Math.max(l,n)),padNo=i=>String(i+1).padStart(2,'0')
 const p={bpm:120,beatOffset:1,groove:groove.create({})},gearBindings=new Map()
 const mixerBus='kick',bindGear=()=>{},patternPlaying=()=>true
 let fxParam='pan'
 return {p,groove,fxGraph,fxPosition,fxValue,fxStepValue,fxScreen,bindFxScreen,
   tickFxScreen,fxPlaybackStep,edit(k){fxEditing=true;fxParam=k;return fxScreen()}}
 `].join('\n'))

test('Signal stages reflect the DSP order and respond across the full range',()=>{
 const {fxScreen,fxGraph,fxValue,fxPosition}=mount()
 const screen=fxScreen()
 assert.deepEqual([...screen.matchAll(/data-fx-stage="(\w+)"/g)].map(m=>m[1]),
   ['drive','filter','compression','delay','reverb','pan','level'])
 assert.doesNotMatch(screen,/NaN|Infinity|undefined/)
 for(const key of ['drive','compression','delay','reverb','filter','pan']){
   const a=key==='filter'?60:key==='pan'?-1:0,b=key==='filter'?20000:1
   assert.equal(fxPosition(key,a),0)
   assert.equal(fxPosition(key,b),1)
   assert.notEqual(fxGraph(key,a),fxGraph(key,b))
   assert.doesNotMatch(fxGraph(key,a)+fxGraph(key,(a+b)/2)+fxGraph(key,b),/NaN|Infinity|undefined/)
 }
 assert.equal(fxValue('pan',-.6),'L 60')
 assert.equal(fxValue('level',1.25),'125%')
 assert.equal(fxValue('filter',3200),'3.2 kHz')
})

test('Unwritten steps follow the base setting, including after a written zero',()=>{
 const {p,fxStepValue,edit}=mount(),c=p.groove.channels.kick
 c.auto.level[2]=0
 c.level=1.4
 assert.equal(fxStepValue(c,'level',2),0)
 assert.equal(fxStepValue(c,'level',3),1.4)
 const html=edit('level')
 assert.equal([...html.matchAll(/data-point="/g)].length,16)
 assert.match(html,/data-point="2"[^>]+value="0"/)
 assert.match(html,/data-point="3"[^>]+value="1.4"/)
 assert.match(html,/value="level" selected/)
})

test('Screen uses the swung pattern clock and the offset rebuild clock',()=>{
 const {p,fxPlaybackStep}=mount()
 p.groove.swing=.5
 assert.equal(fxPlaybackStep(.15,true,p,'kick'),0)
 assert.equal(fxPlaybackStep(.20,true,p,'kick'),1)
 assert.equal(fxPlaybackStep(.20,true,p,'samples'),-1)
 assert.equal(fxPlaybackStep(.85,false,p,'samples'),-1)
 assert.equal(fxPlaybackStep(1.20,false,p,'samples'),1)
 assert.equal(fxPlaybackStep(1.20,false,p,'kick'),-1)
 p.groove.enabled=true
 assert.equal(fxPlaybackStep(1.20,false,p,'kick'),1)
})

test('One drag means one undo. Automation plays without rewriting the base or the sibling channel',()=>{
 const make=()=>({dataset:{},getAttribute(k){return this[k]},setAttribute(k,v){this[k]=String(v)},
   classList:{toggle(k,v){this[k]=v}},style:{setProperty(){}},setPointerCapture(){},querySelector:()=>({})})
 const slider=make(),history=[]
 slider.dataset.fxStage='drive'
 const screen={...make(),querySelectorAll:()=>[slider]}
 const ui={fxScreen:screen,fxHint:make(),fxWrite:make(),fxHelp:make(),fxPeak0:make(),fxPeak1:make()}
 const {p,bindFxScreen,tickFxScreen}=mount(id=>ui[id],(fn,redraw,remember)=>{fn();if(remember)history.push(1)})
 const c=p.groove.channels.kick
 bindFxScreen()
 slider.onpointerdown({button:0,isPrimary:true,clientX:14,clientY:100})
 slider.onpointermove({clientX:14,clientY:70})
 slider.onpointermove({clientX:14,clientY:20})
 slider.onlostpointercapture()
 assert.equal(c.drive,.48)
 assert.equal(history.length,1)
 assert.equal(p.groove.channels.snare.drive,0)
 c.auto.drive[1]=.75
 tickFxScreen([[1.1],[0]],0,.13)
 assert.equal(slider['aria-valuenow'],'0.75')
 assert.equal(c.drive,.48)
 assert.equal(ui.fxPeak0.classList.over,true)
 assert.equal(ui.fxPeak1.d,'M24 60h0')
 tickFxScreen(null,0,0)
 assert.equal(slider['aria-valuenow'],'0.48')
 assert.equal(ui.fxPeak0.classList.over,false)
 slider.ondblclick()
 assert.equal(c.drive,0)
 assert.equal(c.auto.drive[1],.75)
})
