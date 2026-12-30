import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
const read=name=>readFileSync(new URL('../src/'+name,import.meta.url),'utf8')
const ts=name=>stripTypeScriptTypes(read(name+'.ts'))
const fixture=Function([read('dsp.js'),ts('project'),ts('state'),ts('manual'),`
 let playing=false,story=null,audition=null,sourceKey=''
 function seek(t){pos=t}
 function render(){}
 p.target={name:'Target',id:'song',pcm:new Float32Array(44100*4)}
 p.refs=[{name:'Source',id:'ref',pcm:new Float32Array(44100*2).fill(.5)}]
 return {p,manualPlan,manualRegion,placeManual,getSel,historyStep,frame,rendered,
   save:()=>deserializeProject(serializeProject(p)),
   state:()=>({selected,pos,mode,dirty,history:undoStack.length})}
`].join('\n'))

test('Manual region uses the loop, or one beat near the playhead within the recording',()=>{
 const {p,manualRegion}=fixture()
 assert.deepEqual(manualRegion(p.target,2,[.2,1.5]),[.2,1.5])
 assert.deepEqual(manualRegion(p.target,2,null),[2,2.5])
 assert.deepEqual(manualRegion(p.target,3.9,null),[3.5,4])
 assert.deepEqual(manualRegion(p.target,2,[3,5]),[3,4])
 assert.deepEqual(manualRegion({pcm:new Float32Array(4410)},0,null),[0,.1])
})

test('A no-match project can receive a manual reference chop, play it, save and undo without inventing analysis events',async()=>{
 const a=fixture(),{p}=a
 const parts=a.manualPlan(p.refs[0],.25,.75,1.125,0)
 a.placeManual(p.refs[0],parts)
 const c=a.getSel()
 assert.deepEqual(p.slices,[{id:'M1',asset:'ref',start:.25,end:.75}])
 assert.deepEqual([c.slice,c.at,c.status,c.edited,c.score,c.confirmed],['M1',49613/44100,'manual',true,0,false])
 assert.deepEqual(a.state(),{selected:c.id,pos:49613/44100,mode:'rebuild',dirty:true,history:1})
 assert.equal(a.rendered(c).length,22050)
 assert.equal(a.rendered(c)[8000],.5)
 const saved=await a.save()
 assert.deepEqual(saved.clips,p.clips)
 assert.deepEqual(saved.slices,p.slices)
 assert.deepEqual(saved.events,[])
 assert.deepEqual(saved.baseline,[])
 a.historyStep()
 assert.deepEqual(p.slices,[])
 assert.deepEqual(p.clips,[])
 a.historyStep(true)
 assert.deepEqual(a.getSel(),c)
 assert.equal(p.slices.length,1)
})

test('Fractional beats use continuous frame boundaries and keep the final partial beat',()=>{
 const a=fixture(),{p,frame}=a
 p.bpm=137
 const parts=a.manualPlan(p.target,.1,3.9,.2,.25)
 assert.equal(parts.length,35)
 for(let i=0;i<parts.length;i++){
  const s=parts[i]
  assert.equal(frame(s.start),frame(.1)+frame(i*15/137))
  assert.equal(frame(s.at),frame(.2)+frame(i*15/137))
  if(i)assert.equal(s.start,parts[i-1].end)
 }
 assert.equal(parts.at(-1).end,3.9)
 assert.equal(parts.reduce((n,s)=>n+frame(s.end)-frame(s.start),0),frame(3.8))
})

test('Beat splitting layers over an occupied destination and all pads undo in one step',()=>{
 const a=fixture(),{p}=a
 a.placeManual(p.target,a.manualPlan(p.target,0,1,.5,0))
 const original=a.getSel()
 a.placeManual(p.refs[0],a.manualPlan(p.refs[0],0,2,0,1))
 assert.deepEqual(p.slices.map(s=>s.id),['M1','M2','M3','M4','M5'])
 assert.deepEqual(p.clips.map(c=>c.at),[0,.5,.5,1,1.5])
 assert.equal(a.getSel().slice,'M2')
 assert.equal(a.state().history,2)
 a.historyStep()
 assert.deepEqual(p.clips,[original])
 assert.equal(p.slices.length,1)
 assert.equal(a.getSel().id,original.id)
})

test('Out-of-bounds, empty, non-finite and unpersistable selections never edit the project',()=>{
 const a=fixture(),{p}=a
 for(const args of [[-1,1,0,0],[1,1,0,1],[2,1,0,0],[0,4.1,0,0],[0,1,-1,0],[0,1,NaN,0],[0,1,1801,0],[0,1,0,-.25]]){
  assert.throws(()=>a.manualPlan(p.target,...args))
 }
 assert.throws(()=>a.manualPlan({pcm:{length:44100*400}},0,301,0,0),/five minutes/)
 assert.throws(()=>a.placeManual(p.target,[]))
 assert.equal(a.state().history,0)
 assert.deepEqual(p.clips,[])
 assert.deepEqual(p.slices,[])
})
