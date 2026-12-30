// SPDX-License-Identifier: MIT
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
import {pluginFixture} from '../scripts/plugin-fixture.mjs'

const files=['project.ts','dsp.js','forensics.js','passageScan.js','reconcile.js','traceData.ts','sourceLinks.ts']
const code=files.map(file=>{
 const src=readFileSync(new URL('../src/'+file,import.meta.url),'utf8')
 return file.endsWith('.ts')?stripTypeScriptTypes(src):src
})
const {deserializeProject,rank,scan}=Function([...code,`
 const secs=a=>a.pcm.length/44100,frame=t=>Math.round(44100*t)
 function scan(p){
  const links=reconcileChops(p.target,p.refs,linkPlacements(p),undefined,passageScan)
  return traceReport(traceData(p,links.matches,links))
 }
 return {deserializeProject,rank:forensics.rank,scan}
`].join('\n'))()
const near=(value,want,tolerance=.022)=>assert.ok(Math.abs(value-want)<=tolerance,value+' vs '+want)
const bytes=await pluginFixture()
const load=()=>deserializeProject(new Blob([bytes]))

test('Tide Pool contains reproducible audio without an arrangement, scores or preselected alignments',async()=>{
 assert.ok(Buffer.isBuffer(bytes)&&bytes.length<6*1024**2)
 assert.ok(bytes.equals(await pluginFixture()))
 const p=await load()
 assert.equal(p.target.pcm.length,14*44100)
 assert.deepEqual(p.refs.map(a=>a.id),['surf','shingle','undertow'])
 for(const ref of p.refs)assert.equal(ref.pcm.length,3*44100)
 for(const a of [p.target,...p.refs]){
  assert.ok(a.pcm.every(x=>Math.abs(x)<1))
  assert.ok(a.pcm.some(x=>Math.abs(x)>.25))
 }
 for(const key of ['credits','probes','traceEdits','sourceVideos'])assert.equal(p[key],undefined)
 for(const key of ['slices','clips','baseline','events'])assert.deepEqual(p[key],[])
})

test('Trace recovers all six two-second cuts, including a one-second overlap',async()=>{
 const report=scan(await load())
 assert.ok(report.ready)
 assert.equal(report.checkedReferences,3)
 assert.equal(report.matchedReferences,3)
 assert.equal(report.passageCount,6)
 assert.deepEqual(report.peakOverlap.rows,[1,2])
 near(report.peakOverlap.targetStart,9)
 near(report.peakOverlap.targetEnd,10)
 near(report.mappedSeconds,11,.04)
 near(report.layeredSeconds,1,.04)
 // Independent ground truth in seconds: target, source, row, signed speed.
 const cuts=[[.5,.5,1,1],[3,.5,2,-1],[5.5,.5,3,1],[8,0,1,-1],[9,.8,2,1],[11.5,1,3,-1]]
 for(const [i,[at,from,row,speed]] of cuts.entries()){
  const [id,a,b,x,y,rate,pitch]=report.passages[i]
  assert.equal(id,row)
  near(a,at);near(b,at+2)
  near(x,from);near(y,from+2)
  near(rate,speed,.001)
  assert.equal(pitch,0)
 }
})

test('Blind candidate ranking checks each direction, rejects a gap and exposes the quieter layer',async()=>{
 const project=await load()
 async function compare(start,duration,asset,from,reverse,subtractAsset){
  const result=await rank(project,{start,duration,subtractAsset})
  const [lead]=result.results
  assert.equal(result.ambiguous,false)
  assert.equal(lead.asset,asset)
  assert.equal(lead.scoreLabel,'Aligned')
  assert.equal(lead.reverse,reverse)
  assert.equal(lead.rate,1)
  assert.equal(lead.pitch,0)
  near(lead.sourceStart,from,1/44100)
  near(lead.sourceEnd,from+duration,1/44100)
  return lead.correlation
 }
 for(const args of [[1,1,'surf',1,false],[3.5,1,'shingle',1,true],[6,1,'undertow',1,false],
    [8.25,.5,'surf',1.25,true],[10.25,.5,'shingle',2.05,false],[12,1,'undertow',1.5,true]]){
  assert.ok(await compare(...args)>.999)
 }
 assert.ok(await compare(9.25,.5,'surf',.25,true)>.8)
 assert.ok(await compare(9.25,.5,'shingle',1.05,false,'surf')>.999)
 const gap=await rank(project,{start:2.5,duration:.5})
 assert.ok(gap.results.every(r=>r.scoreLabel==='No alignment'))
})
