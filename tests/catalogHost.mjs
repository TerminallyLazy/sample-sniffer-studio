import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {lookupDescriptors} from '../bridge/descriptor.mjs'
const source=readFileSync(new URL('../src/catalogHost.mjs',import.meta.url),'utf8')
const build=Function('lookupDescriptors',source+'\nreturn createCatalogResolver')(lookupDescriptors)
const known='4855f9bc-1189-4915-aeba-1871cf6016c9'
const site='https://studio.test'
function service(){
 const store=new Map(),calls=[]
 const bucket={
  async get(key){return store.has(key)?{json:async()=>JSON.parse(store.get(key))}:null},
  async put(key,v){store.set(key,v)}
 }
 const lookup=build(async id=>{
  calls.push(['directory',id])
  if(id===known)return {artist:'Directory artist',title:'Directory title',mbid:id,seconds:140}
 },async ([record],seconds)=>{
  calls.push(['descriptor',record.mbid,seconds])
  return {status:'no-print'}
 })
 const send=(input,origin=site,method='POST')=>{
  const body=method==='POST'?JSON.stringify(input):undefined
  return lookup(new Request(site+'/catalog/fingerprint',{method,body,
   headers:{Origin:origin,'content-type':'application/json','content-length':String(body?.length??0)}}),{BUCKET:bucket})
 }
 return {send,calls,store}
}
test('The hosted fingerprint service accepts only one ID from the packaged catalog',async()=>{
 const {calls,store,send}=service()
 const valid={recordingId:known}
 assert.equal((await send(valid,site,'GET')).status,405)
 assert.equal((await send(valid,'https://other.test')).status,403)
 assert.equal((await send({...valid,filename:'x'})).status,400)
 assert.equal((await send({recordingId:'https://other.test/'})).status,400)
 assert.equal((await send({recordingId:'x'.repeat(100)})).status,413)
 assert.deepEqual(calls,[])
 assert.equal((await send({recordingId:known.slice(0,-1)+'0'})).status,400)
 assert.equal(calls.length,1)
 assert.equal(store.size,0)
})
test('A missing descriptor stays missing, is cached for repeated checks and refreshed on expiry',async()=>{
 const {send,calls,store}=service()
 const check=()=>send({recordingId:known})
 const res=await check()
 assert.equal(res.status,200)
 assert.deepEqual(await res.json(),{status:'no-print'})
 assert.equal(res.headers.get('cache-control'),'no-store')
 await check()
 assert.deepEqual(calls,[['directory',known],['descriptor',known,140]])
 for(const key of store.keys())store.set(key,JSON.stringify({until:0}))
 await check()
 assert.equal(calls.length,4)
})
