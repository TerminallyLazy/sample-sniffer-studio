import {test} from 'node:test'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {stripTypeScriptTypes} from 'node:module'

const code=stripTypeScriptTypes(readFileSync(new URL('../src/catalog.ts',import.meta.url),'utf8'))
const wav='https://upload.wikimedia.org/wikipedia/commons/d/dd/Reed.ogg'
const item=(url,license='Public domain',seconds=4)=>({title:'File:Reed.ogg',imageinfo:[{mime:'audio/ogg',url,size:32,extmetadata:{LicenseShortName:{value:license}},metadata:[{name:'length',value:seconds}]}]})
const rights='https://creativecommons.org/licenses/by-sa/3.0/'
const archive={title:'Anthology',creator:'Artist',identifier:'Anthology-1',licenseurl:rights}
const valid=()=>true
function fixture({changed=false,oversized=false,offline=false}={}){
 const requests=[],credits=[]
 const load=Function('fetch','credits',code+`
 let p={refs:[]},dirty=false,sniffSession=0,sniffRunning=false,sniffResidual=false,sniffRank=null,sniffChoice=0
 const render=()=>{},id=()=>'claim',secs=a=>a.pcm.length/44100,assets=()=>p.refs,saveInvestigationFinding=f=>credits.push(f)
 const decode=async f=>({id:'audio-'+p.refs.length,name:f.name.replace(/\\.audio$/,''),pcm:new Float32Array(44100)})
 return {discoverAudio,acquireAudio,p,replace:()=>{p={refs:[]}}}`)
 const api=load(async(url,options)=>{
  const u=new URL(url)
  requests.push({u,options})
  if(offline===true||offline===u.hostname)throw Error('network')
  if(u.hostname==='commons.wikimedia.org')return Response.json({query:{pages:[
    item('https://unknown.example/track'),item(wav,'All Rights Reserved'),item(wav,'CC0',421),item(wav)
  ]}})
  if(u.pathname==='/advancedsearch.php')return Response.json({response:{docs:[{...archive,identifier:'../../path'},{...archive,licenseurl:'https://creativecommons.org/licenses/by-nd/3.0/'},archive]}})
  if(u.pathname==='/metadata/Anthology-1')return Response.json({metadata:{identifier:archive.identifier,mediatype:'audio',licenseurl:changed?'':rights},
    files:[{name:'Wrong.mp3',length:'00:09:00',size:1},{name:'../Reed.mp3',length:2,size:1},{name:'Reed.mp3',length:1,size:64,title:'Reed No. 1'}]})
  if(url===wav||u.pathname==='/download/Anthology-1/Reed.mp3')return new Response('file',{headers:{'content-length':oversized?'38000000':'4'}})
  throw Error('Unrecognized request')
 },credits)
 return {...api,requests,credits}
}
test('Catalogs interleave open audio across providers and keep credit without exposing a download path',async()=>{
 const f=fixture()
 const list=await f.discoverAudio('Reed',8,valid)
 assert.deepEqual(list.map(x=>[x.title,x.license,x.seconds]),[['Reed','Public domain',4],['Artist — Anthology','CC BY-SA 3.0',null]])
 assert.ok(list.every(x=>!x.url&&!x.identifier))
 const first=await f.acquireAudio(list[0].key,valid)
 const second=await f.acquireAudio(list[1].key,valid)
 assert.equal(first.page,list[0].page)
 assert.equal(second.name,'Reed No. 1')
 assert.equal(f.p.refs[1].source.page,list[1].page)
 assert.equal(f.credits[0].confidence,'Catalog recording')
 assert.ok(f.requests.every(x=>x.options.credentials==='omit'&&x.options.referrerPolicy==='no-referrer'))
 await assert.rejects(f.acquireAudio(list[0].key,valid))
})
test('Targeted catalog searches contact one service and report partial failures separately from empty results',async()=>{
 for(const [id,host] of [['archive','archive.org'],['commons','commons.wikimedia.org']]){
  const f=fixture(),reports=[]
  const rows=await f.discoverAudio('Reed',8,valid,id,undefined,reports)
  assert.deepEqual(f.requests.map(r=>r.u.hostname),[host])
  assert.equal(rows.length,1)
  assert.equal(new URL(rows[0].page).hostname,host)
  assert.deepEqual(reports,[{id,status:'ok',available:1,returned:1}])
  const failed=fixture({offline:host}),mixed=[]
  const others=await failed.discoverAudio('Reed',8,valid,'both',undefined,mixed)
  assert.equal(others.length,1)
  assert.notEqual(new URL(others[0].page).hostname,host)
  assert.deepEqual(mixed.find(report=>report.id===id),{id,status:'unavailable',returned:0})
  assert.equal(mixed.find(report=>report.id!==id).status,'ok')
  await assert.rejects(failed.discoverAudio('Reed',8,valid,id),/unavailable/)
 }
 const capped=[]
 const rows=await fixture().discoverAudio('Reed',1,valid,'both',undefined,capped)
 assert.equal(rows.length,1)
 assert.deepEqual(capped,[{id:'commons',status:'ok',available:1,returned:1},{id:'archive',status:'ok',available:1,returned:0}])
})
test('Acquisition rejects stale results, oversized downloads, changed licenses and arbitrary URLs',async()=>{
 const f=fixture({oversized:true,changed:true})
 await assert.rejects(f.acquireAudio('https://example.org',valid))
 await assert.rejects(f.discoverAudio('https://example.org',8,valid))
 assert.equal(f.requests.length,0)
 const [one,two]=await f.discoverAudio('Reed',8,valid)
 await assert.rejects(f.acquireAudio(one.key,valid),/oversized/)
 await assert.rejects(f.acquireAudio(two.key,valid),/access changed/)
 f.replace()
 await assert.rejects(f.acquireAudio(two.key,valid),/current search/)
 assert.equal(f.credits.length,0)
 await assert.rejects(fixture({offline:true}).discoverAudio('ska',5,valid),/unavailable/)
})

