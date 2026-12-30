import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
const src=path=>readFileSync(new URL('../src/'+path,import.meta.url),'utf8')
const mount=Function('$','triggerGear','rackEdit','updateSteps',[
 src('groove.js'),stripTypeScriptTypes(src('rhythmScope.ts')),
 'const p={bpm:123,groove:groove.create({})}; let drumIndex=0,lastLit=-1;',
 'return {groove,p,rhythmTrace,refreshRhythmScope,rhythmStep,display(i){drumIndex=i;return rhythmScope()}}'
].join('\n'))

test('All eight instruments have an accessible play surface and a sixteen-step velocity editor',()=>{
 const {display}=mount()
 for(let i=0;i<8;i++){
   const html=display(i)
   assert.equal((html.match(/aria-pressed="true"/g)||[]).length,1)
   assert.match(html,new RegExp('data-rd-voice="'+i+'"[^>]+aria-pressed="true"'))
   assert.equal((html.match(/data-rd-voice="/g)||[]).length,8)
   assert.equal((html.match(/data-rd-level="/g)||[]).length,16)
   assert.doesNotMatch(html,/NaN|Infinity|undefined/)
 }
})

test('The display follows synthesized audio, skips FX tails and tracks tuning and decay',()=>{
 const {p,groove,rhythmTrace}=mount()
 for(const kit of ['808','909']){
   const g=p.groove
   g.kit=kit
   for(let i=0;i<8;i++){
     const dry=rhythmTrace(g,i)
     assert.equal(dry.ms,Math.round(groove.hit(p,'drum',i)[0].length/44.1))
     g.tune[i]=8
     assert.ok(rhythmTrace(g,i).d!==dry.d,groove.voices[i])
     g.decay[i]=.4
     assert.ok(rhythmTrace(g,i).ms<dry.ms)
     g.tune[i]=0;g.decay[i]=1
   }
 }
 const dry=rhythmTrace(p.groove,0)
 p.groove.channels.kick.reverb=.9
 p.groove.channels.kick.mute=true
 assert.deepEqual(rhythmTrace(p.groove,0),dry)
})

test('Hit, swing, velocity, step cursor and gesture history use the rack state',()=>{
 const inputs=[],stems=[],voices=[],history=[],hits=[]
 const make=()=>({dataset:{},style:{setProperty(){}},classList:{toggle(k,v){this[k]=v}},
   setAttribute(k,v){this[k]=v},focus(){this.focused=true}})
 for(let i=0;i<16;i++){
   const input=make(),bar=make(),stem=make()
   input.dataset.rdLevel=i; input.parentElement=make();inputs.push(input)
   bar.dataset.rdIndex=i;bar.querySelector=()=>stem;stems.push(bar)
   if(i<8){const part=make();part.dataset.rdVoice=i;voices.push(part)}
 }
 const editor={querySelector:()=>inputs[0]},main={}
 const screen={...make(),querySelector:q=>q==='.rdPlay'?main:editor,
   querySelectorAll:q=>q==='[data-rd-index]'?stems:q==='[data-rd-level]'?inputs:voices}
 const els={rhythmScope:screen,rdEdit:make(),rdDone:make(),rdWave:make(),rdLength:make(),rdValue:make()}
 const {p,display,refreshRhythmScope,rhythmStep}=mount(id=>els[id],(...hit)=>hits.push(hit),(fn,redraw,remember)=>{
   fn();if(remember)history.push(1);refreshRhythmScope()
 },()=>{})
 display(3);refreshRhythmScope()
 voices[7].onpointerdown({button:0,preventDefault(){}})
 assert.deepEqual(hits,[['drum',7]])
 const before=stems[1].transform,even=stems[2].transform
 p.groove.swing=.35;refreshRhythmScope()
 assert.notEqual(stems[1].transform,before)
 assert.equal(stems[2].transform,even)
 els.rdEdit.onclick();assert.ok(inputs[0].focused)
 const slider=inputs[7]
 slider.onpointerdown()
 for(const v of [25,45,68]){slider.value=v;slider.oninput()}
 slider.onchange()
 assert.equal(p.groove.drums[3][7],.68)
 assert.equal(p.groove.drums[0][7],0)
 assert.equal(history.length,1)
 rhythmStep(7)
 assert.equal(slider.parentElement.classList.rdNow,true)
 assert.equal(stems[7].classList.rdNow,true)
 slider.value=0;slider.oninput()
 assert.equal(history.length,2)
 assert.equal(p.groove.drums[3][7],0)
 assert.equal(slider['aria-valuetext'],'Off')
 els.rdDone.onclick();assert.ok(editor.hidden)
})

test('Clap Tune shifts the noise band while preserving the timing of both kits',()=>{
 const {p,groove}=mount()
 for(const kit of ['808','909']){
   p.groove.kit=kit
   const length=[]
   const brightness=[-12,0,12].map(tune=>{
     p.groove.tune[4]=tune
     const [pcm]=groove.hit(p,'drum',4)
     length.push(pcm.length)
     let high=0,total=0
     for(let i=1;i<pcm.length;i++){
       high+=(pcm[i]-pcm[i-1])**2
       total+=pcm[i]**2
     }
     return high/total
   })
   assert.ok(brightness[0]<brightness[1]&&brightness[1]<brightness[2])
   assert.equal(new Set(length).size,1)
 }
})
