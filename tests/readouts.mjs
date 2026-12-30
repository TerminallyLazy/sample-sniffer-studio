import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
const read=name=>stripTypeScriptTypes(readFileSync(new URL('../src/'+name+'.ts',import.meta.url),'utf8'))
const {controlReading,caseState,reelDisplay,newActivity,motionFrame,drawMotionSVG,synthDiagrams}=Function(
 [read('progress'),read('displays'),read('reel'),read('motionData'),read('motionSvg'),read('synthScope'),
  read('state').split('const id=')[0],
  'let p;const beat=()=>.5;return {controlReading,caseState,reelDisplay,newActivity,motionFrame,drawMotionSVG,synthDiagrams(synth){p={groove:{synth}};return synthDiagrams()}}'].join('\n')
)()
test('Transport never signals model work from local setup or silence',()=>{
 const s={expires:1801000,activity:newActivity()},readout=(now=3000)=>controlReading(s,{},false,now)
 assert.equal(readout().mode,'idle')
 assert.equal(readout().label,'External review')
 s.activity.scan={progress:.5}
 assert.equal(readout().label,'Local scan')
 s.activity.scan.results=[]
 s.activity.last=2500
 assert.equal(readout().mode,'active')
 assert.equal(readout(6500).mode,'sent')
 assert.equal(readout(50000).label,'No recent activity')
 assert.equal(readout(1802000).mode,'error')
 assert.equal(controlReading(s,{},true,4000).label,'Review edits')
 for(const mode of ['idle','copy','scan','active','sent','idleAgent','error']){
  const svg=reelDisplay(mode,.45)
  assert.equal(svg.includes('reelDisplay running'),['scan','active'].includes(mode))
  assert.doesNotMatch(svg,/NaN|Infinity/)
 }
})
const target={id:'song',name:'My song',pcm:new Float32Array(4*44100).fill(.2)}
const ref={id:'piano',name:'<Piano>',pcm:new Float32Array(4*44100).fill(.3)}
const p={refs:[ref],target}
test('Audio can arrive in either order. The two displays stay visible without a fictitious connection',()=>{
 for(const ids of [['target','piano'],['piano','target']]){
  const pair=ids.reduce((prev,asset)=>motionFrame(p,{kind:'audition',asset,start:.4,duration:2},prev),null)
  assert.equal(pair.source.asset,ref)
  assert.equal(pair.target.asset,target)
  assert.deepEqual(pair.edges,[])
  const next=motionFrame({...p,refs:[]},{kind:'audition',asset:'target',start:0,duration:1},pair)
  assert.equal(next.source,null)
 }
})
test('Rearranged cuts retain number, time and direction in full, reduced and replay modes',()=>{
 const view=motionFrame(p,{kind:'proposal',edits:[2,0,1].map((start,i)=>({op:'insert',asset:'piano',start,end:start+.6,at:i,reverse:i===1}))})
 const mount={clientWidth:840,clientHeight:300,querySelectorAll:()=>[]}
 for(const width of [310,840,1330])for(const animate of [true,false]){
  mount.clientWidth=width
  drawMotionSVG(mount,view,animate,1)
  const svg=mount.innerHTML
  assert.equal(svg.match(/data-motion-edge=/g).length,3)
  assert.equal(svg.match(/data-motion-lane=/g).length,2)
  assert.equal(svg.includes('ms-run'),animate)
  assert.match(svg,/&lt;Piano&gt;/)
  assert.doesNotMatch(svg,/<Piano>|NaN|Infinity/)
  assert.match(svg,/00:02\.000 – 00:02\.600 → 00:00\.000 – 00:00\.600/)
 }
})
test('Each synth diagram responds to the corresponding audio parameters',()=>{
 const s={wave:'saw',detune:7,cutoff:3200,resonance:.2,attack:.008,gate:.8,release:.22}
 const base=synthDiagrams(s)
 for(const [key,value,index] of [['wave','sine',0],['detune',0,0],['cutoff',280,1],['resonance',.8,1],['gate',.2,2],['attack',.5,2],['release',1,2]]){
  const diagram=synthDiagrams({...s,[key]:value})
  assert.notEqual(base[index],diagram[index],key)
  assert.doesNotMatch(diagram.join(''),/NaN|Infinity/)
 }
})
