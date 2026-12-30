import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes as strip} from 'node:module'
import {makeNoise,mix} from './signals.js'
import {checkTool} from '../bridge/tools.mjs'
const src=name=>readFileSync(new URL('../src/'+name,import.meta.url),'utf8')
const workerScript=['dsp.js','forensics.js','passageScan.js','reconcile.js','worker.js'].map(src).join('\n')
const makeWorker=Function('self','postMessage',workerScript)
const code=strip(src('autoReferences.ts'))+'\n'+strip(src('unload.ts'))
const load=Function('Worker','decode','projectAudioSeconds','linkPlacements','p',code+`
 const secs=a=>a.pcm.length/44100,workScript='',linkIndex={cache:new WeakMap()}
 const decodeLinkRow=(take,title)=>decode(take.file).then(a=>({...a,name:title,youtube:{id:take.videoId}}))
 let dirty=false,sniffSession=0,sniffRunning=false,sniffResidual=false,sniffRank=null,sniffChoice=0,renders=0
 const render=()=>renders++
 return {newCrateSearch,attachCrateMatches,takeIdentity,linkIndex,state:()=>({dirty,renders})}`)
function fixture({capacity=3600,read,spans=[],initial=[]}={}){
 const noise=makeNoise(),refs=Array.from({length:5},(_,i)=>({id:'rec'+i,name:'same title',pcm:noise(7)}))
 const target={id:'target',name:'Song',pcm:noise(28).map(v=>v*.025)}
 for(const [i,a] of refs.entries()){
  for(const [at,from,duration,rate] of [[.45+i*2,1.117,1.08,1],[11.2+i*1.8,3.51,.65,[1.265,-.725,-1.12,.825,1.43][i]],[21.8+i*.2,4.5,1.35,1],[24.2,2.22,1,1]]){
   mix(target.pcm,at,a.pcm,from,duration,rate)
  }
 }
 const project={target,refs:initial.map(i=>refs[i]),clips:[{id:'manual',edited:true}],slices:[]}
 let workers=0,closed=0,starts=0
 class Worker{
  constructor(){
   workers++
   this.scope={}
   makeWorker(this.scope,data=>this.onmessage?.({data}))
  }
  postMessage(data){
   if(data.target)starts++
   setImmediate(()=>this.scope.onmessage({data}))
  }
  terminate(){closed++}
 }
 const app=load(Worker,read|| (async file=>{if(file.error)throw Error('corrupt');return file}),capacity,()=>spans,project)
 const duplicate={...refs[1],id:'copy',pcm:refs[1].pcm.map(x=>-.7*x)}
 const self={...target,id:'mix',pcm:target.pcm.map(x=>.82*x)}
 const other={id:'other',name:'Private file',pcm:noise(4)}
 const run=(search,options={})=>search.advance(project,options.valid||(()=>true),options.signal||new AbortController().signal,options.progress||(()=>{}),options.deadline??Date.now()+30000,app.attachCrateMatches)
 return {...app,project,refs,self,other,duplicate,run,usage:()=>[workers,starts,closed]}
}

test('An opt-in crate search cannot reattach a previously unloaded take or one still feeding the mix',async()=>{
 const x=fixture()
 x.project.excluded=new Set([x.takeIdentity(x.refs[0])])
 x.project.backing=[x.refs[1]]
 const search=x.newCrateSearch(x.refs.slice(0,3).map(a=>({file:{...a,pcm:a.pcm.slice()}})))
 assert(await x.run(search))
 assert.equal(search.summary().excluded,2)
 assert.deepEqual(x.project.refs.map(a=>a.id),['rec2'])
})

test('No references pinned. Astra attaches only the five matches, including saved takes. No duplicate layers or file lists leave the search.',async()=>{
 const x=fixture({spans:[{id:'manual',at:.45,duration:1.08}]})
 const files=[x.self,x.other,...x.refs,x.duplicate,{error:true}]
 const search=x.newCrateSearch(files.map(file=>file.id==='rec4'?{linked:{file,videoId:'abcdefghijk'},title:'Saved take'}:{file}),1)
 const progress=[]
 assert(await x.run(search,{progress:s=>progress.push(s)}))
 assert.deepEqual(search.summary(),{candidates:9,checked:9,added:5,duplicates:2,unreadable:1,overflow:0,unavailable:1,finished:true})
 assert.deepEqual(x.project.refs.map(a=>a.id),x.refs.map(a=>a.id))
 assert(x.project.refs.every(a=>a.autoCrate))
 assert.equal(x.project.refs[4].name,'Saved take')
 assert.equal(x.project.refs[4].youtube.id,'abcdefghijk')
 assert.deepEqual(x.project.clips,[{id:'manual',edited:true}])
 assert.deepEqual(x.project.refs.map(a=>x.linkIndex.cache.get(a).take.tracks.length),[4,4,4,4,4])
 assert.doesNotMatch(JSON.stringify([progress,search.summary()]),/Private file|same title/)
 assert(await x.run(search))
 assert.deepEqual(x.usage(),[1,1,1])
 assert.deepEqual(x.state(),{dirty:true,renders:1})
})
test('A multi-command search can only attach once in a live command. Previously loaded recordings win over aliases.',async()=>{
 let resume
 const x=fixture({initial:[1],read:async file=>{if(file.id==='copy')await new Promise(r=>resume=r);return file}})
 const search=x.newCrateSearch([{file:x.duplicate},{file:x.refs[0]}])
 assert.equal(await x.run(search,{deadline:Date.now()}),false)
 assert.equal(x.project.refs.length,1)
 resume()
 assert.equal(await x.run(search),true)
 assert.equal(search.summary().duplicates,1)
 assert.deepEqual(x.project.refs.map(a=>a.id),['rec1','rec0'])
 assert.deepEqual(x.usage(),[1,1,1])
})
test('Overflow is explicit, and inspection continues to the end of the crate',async()=>{
 const x=fixture({capacity:35})
 const search=x.newCrateSearch([{file:x.refs[2]},{file:x.refs[3]},{file:x.other}])
 assert(await x.run(search))
 assert.deepEqual(x.project.refs,[x.refs[2]])
 assert.equal(search.summary().overflow,1)
 assert.equal(search.summary().checked,3)
})
test('Canceling or changing the project while a file decodes discards the staged matches',async()=>{
 for(const cancel of [true,false]){
  const controller=new AbortController()
  let active=true
  const x=fixture({read:async file=>{
   if(file.id==='rec2'){
    if(cancel)controller.abort()
    else active=false
   }
   return file
  }})
  const search=x.newCrateSearch(x.refs.map(file=>({file})))
  await assert.rejects(x.run(search,{valid:()=>active,signal:controller.signal}),/stopped/)
  assert.equal(x.project.refs.length,0)
  assert.deepEqual(x.state(),{dirty:false,renders:0})
  assert.deepEqual(x.usage(),[1,1,1])
 }
})
test('Only local files and complete saved takes across Crates enter the candidate set',async()=>{
 const crates=[{tracks:[{title:'URL only',id:'no-audio'}],files:[{file:'a',title:'A'}]},{tracks:[{id:'saved',title:'Take'}],takes:[{videoId:'saved',file:'b'}]},{tracks:[],failed:true}]
 const choices=Function('crateLibrary','crateView','crateMedia','linkStore',code+';return studioLibraryChoices')(
  {crates},()=>crates[1],{ready:c=>c.files||[],unavailable:c=>c.failed},{ready:c=>c.takes||[],unavailable:()=>false})
 const {found,unavailable}=await choices()
 assert.equal(unavailable,1)
 assert.deepEqual(found.map(c=>[c.file,c.title]),[['b','Take'],['a','A']])
})
test('Public leads require citations and persist as named references without inventing a match',()=>{
 const {recordCredit,missingCredits,creditRows}=Function('parseCrateLink','esc',strip(src('credits.ts'))+';return {recordCredit,missingCredits,creditRows}')(()=>null,s=>s.replaceAll('<','&lt;'))
 const p={refs:[]},finding={recording:{artist:'Orchestre A',title:'Été'},note:'A lead',reason:'Artist notes',urls:['https://example.test/credit'],confidence:'web lead'}
 for(const other of [{urls:[]},{confidence:'audio match'},{urls:['javascript:bad']},{recording:{artist:' ',title:'Demo'}}]){
  assert.throws(()=>checkTool('record_finding',{...finding,...other},true))
 }
 checkTool('record_finding',finding,true)
 recordCredit(p,finding)
 recordCredit(p,{...finding,confidence:'published credit'})
 assert.equal(p.credits.length,1)
 assert.equal(p.refs.length,0)
 assert.match(creditRows(p),/Audio needed/)
 const a={id:'take',name:'Été – Orchestre A – 1988'}
 p.refs.push(a)
 assert.deepEqual(missingCredits(p),[])
 p.refs.push({...a,id:'take2'})
 assert.equal(missingCredits(p).length,1)
 assert.throws(()=>recordCredit(p,{...finding,recording:{...finding.recording,asset:'unknown'}}))
 assert.equal(recordCredit(p,{...finding,recording:{...finding.recording,asset:'take2'}}),'take2')
 assert.deepEqual(missingCredits(p),[])
})

test('Catalog punctuation can differ without treating a cover with the same title as the same recording',()=>{
 const {creditedAudio}=Function('parseCrateLink',strip(src('credits.ts'))+';return {creditedAudio}')(()=>null)
 const p={refs:[{id:'band',name:'The Band — First / Second (Feat. Speaker)'},{id:'other',name:'First / Second - Other - 1973'}]}
 const credit={artist:'The Band feat. Speaker',title:'Medley: First / Second',urls:[]}
 assert.equal(creditedAudio(credit,p)?.id,'band')
 assert.equal(creditedAudio({...credit,artist:'Different Artist'},p),undefined)
 assert.equal(creditedAudio({artist:'The Other',title:'First / Second',urls:[]},p)?.id,'other')
})
