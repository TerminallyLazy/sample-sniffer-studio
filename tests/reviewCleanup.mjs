import {test} from 'node:test'
import assert from 'node:assert/strict'
import {route} from '../src/session.mjs'
import {sweepReviewStorage} from '../src/reviewCleanup.mjs'

const marker='review/.sweep-v1',lock='review/.lease-v1'
const records=bucket=>[...bucket.data].filter(([k])=>k!==marker&&k!==lock)
const key=i=>'review/'+i.toString(16).padStart(32,'0')
function clock(t){
 let now=Date.now()
 t.mock.method(Date,'now',()=>now)
 return minutes=>{now+=minutes*60000}
}

// Model the R2 operations used by both the production session route and the
// cleanup pass. Cursors refer to a key, so deleting a page cannot skip rows.
class Bucket{
 data=new Map()
 reads=[]
 pages=[]
 deletions=[]
 version=0
 async put(key,body,{onlyIf}={}){
  const old=this.data.get(key)
  if(onlyIf?.etagDoesNotMatch==='*'&&old)return null
  if(onlyIf?.etagMatches&&onlyIf.etagMatches!==old?.etag)return null
  const etag=String(++this.version)
  this.data.set(key,{etag,body,uploaded:new Date(Date.now())})
  return {etag}
 }
 async get(key){
  this.reads.push(key)
  const data=this.data.get(key)
  return data?{etag:data.etag,json:async()=>JSON.parse(data.body)}:null
 }
 async list({prefix,limit,cursor}){
  this.pages.push({prefix,limit,cursor})
  const after=cursor?Buffer.from(cursor,'base64url').toString():''
  const keys=[...this.data.keys()].sort().filter(k=>k.startsWith(prefix)&&k>after)
  const objects=keys.slice(0,limit).map(key=>({key,uploaded:this.data.get(key).uploaded}))
  if(keys.length<=limit)return {objects,truncated:false}
  return {objects,truncated:true,cursor:Buffer.from(objects.at(-1).key).toString('base64url')}
 }
 async delete(keys){
  this.deletions.push(keys)
  for(const key of keys)this.data.delete(key)
 }
}

async function review(bucket,action,payload){
 const origin='https://studio.test'
 const response=await route(new Request(origin+'/review/'+action,{method:'POST',body:JSON.stringify(payload),
  headers:{origin,'content-type':'application/json','oai-authenticated-user-id':'producer'}}),{BUCKET:bucket})
 const result=await response.json()
 assert.equal(response.status,200,result.error)
 return result
}

test('A later visit removes abandoned standard and live reviews, keeping recent and active sessions usable',async t=>{
 const advance=clock(t),bucket=new Bucket()
 const packet={doc:{length:4,clips:[{id:'clip'}],slices:[{id:'cut'}]},wave:'AA==',
  previews:[{id:'clip',audio:['AA==','AQ==','Ag==']}]}
 const live={mode:'target',playing:false,position:0,looping:false,range:null,pads:[],windows:[],
  mix:{volume:1,low:0,high:0,muted:0}}
 const assets=['target','rebuild'].map(asset=>({asset,id:asset,name:asset,seconds:4,video:false}))
 const first=await review(bucket,'start',packet)
 const second=await review(bucket,'start',{...packet,live,investigation:{assets}})
 const oldKeys=[...bucket.data.keys()]
 assert.equal(oldKeys.length,12)
 advance(5)
 const recent=await review(bucket,'start',packet)
 advance(20)
 await review(bucket,'poll',{code:second.code,live})
 advance(11)
 const active=await review(bucket,'start',packet)
 const remaining=[...bucket.data].filter(([k])=>!oldKeys.includes(k))
 bucket.reads.length=0
 await sweepReviewStorage(bucket)
 assert.deepEqual(records(bucket),remaining)
 assert.deepEqual(bucket.reads.sort(),[marker,lock,'review/'+first.code+'/state','review/'+second.code+'/state'].sort())
 assert.equal((await review(bucket,'poll',{code:active.code})).ended,undefined)
 advance(5)
 await sweepReviewStorage(bucket)
 assert.equal(bucket.data.has('review/'+recent.code),false)
 assert.equal((await review(bucket,'stop',{code:active.code})).ok,true)
 assert.deepEqual(records(bucket),[])
})

test('Only known keys qualify. Unreadable, malformed and future states protect their files',async t=>{
 const advance=clock(t),bucket=new Bucket()
 const expired=JSON.stringify({expires:Date.now()})
 for(const k of ['models/common', 'metadata/recordings/v1/123',key(1)+'/other',key(1)+'/result/extra',
   'review/'+'F'.repeat(32)+'/state',key(1)+'f/state',key(2)+'/command',key(3),key(4),key(5),key(6)]){
  await bucket.put(k,expired)
 }
 await bucket.put(key(3)+'/state','{')
 await bucket.put(key(4)+'/state',JSON.stringify({expires:String(Date.now())}))
 await bucket.put(key(5)+'/state',JSON.stringify({expires:Date.now()+7*86400000}))
 await bucket.put(key(6)+'/state',expired)
 const get=bucket.get.bind(bucket)
 bucket.get=async k=>{if(k===key(6)+'/state')throw Error('Read unavailable');return get(k)}
 advance(24*60+1)
 await bucket.put(key(2)+'/result',expired)
 const keep=new Map(bucket.data)
 keep.delete(key(2)+'/command')
 await sweepReviewStorage(bucket)
 assert.deepEqual(bucket.deletions,[[key(2)+'/command']])
 assert.deepEqual(new Map(records(bucket)),keep)
 assert.equal(bucket.reads.includes(key(1)+'/state'),false)
})

test('Concurrent visits claim one bounded page and advance past active reviews and deleted pages',async t=>{
 const advance=clock(t),bucket=new Bucket()
 for(let i=0;i<73;i++)await bucket.put(key(i)+'/state',JSON.stringify({expires:Date.now()+(i<25?86400000:0)}))
 advance(40)
 for(let page=0;page<4;page++){
  bucket.reads.length=0
  await Promise.all(Array.from({length:6},()=>sweepReviewStorage(bucket)))
  await sweepReviewStorage(bucket)
  assert.equal(bucket.pages.length,page+1)
  const {prefix,limit,cursor}=bucket.pages[page]
  assert.equal(prefix,'review/')
  assert.equal(!!cursor,page!==0)
  assert.ok(limit>0&&limit<=24)
  assert.ok(bucket.reads.filter(k=>k.endsWith('/state')).length<=limit)
  advance(1)
 }
 assert.equal(records(bucket).length,25)
 for(let i=0;i<25;i++)assert.ok(bucket.data.has(key(i)+'/state'))
 assert.ok(bucket.deletions.every(batch=>batch.length<=24*7))
})

test('A pass that outlives its lease cannot overwrite another visitor’s checkpoint',async t=>{
 const advance=clock(t),bucket=new Bucket(),list=bucket.list.bind(bucket)
 const started=Promise.withResolvers(),release=Promise.withResolvers()
 bucket.list=async options=>{
  bucket.list=list
  started.resolve()
  await release.promise
  return list(options)
 }
 const delayed=sweepReviewStorage(bucket)
 await started.promise
 advance(2)
 await sweepReviewStorage(bucket)
 const current=bucket.data.get(marker)
 release.resolve()
 await delayed
 assert.equal(bucket.pages.length,2)
 assert.equal(bucket.data.get(marker),current)
})

test('Failed deletes retry and rejected cursors reset on later visits',async t=>{
 const advance=clock(t),bucket=new Bucket()
 await bucket.put(key(1)+'/state',JSON.stringify({expires:Date.now()}))
 await bucket.put(marker,JSON.stringify({cursor:'rejected',next:0}))
 advance(40)
 const list=bucket.list.bind(bucket),remove=bucket.delete.bind(bucket)
 bucket.list=async options=>{if(options.cursor)throw Error('Rejected cursor');return list(options)}
 bucket.delete=async()=>{bucket.delete=remove;throw Error('Delete unavailable')}
 await sweepReviewStorage(bucket)
 assert.equal(bucket.pages.length,0)
 advance(1)
 await sweepReviewStorage(bucket)
 assert.equal(bucket.pages.length,1)
 assert.ok(bucket.data.has(key(1)+'/state'))
 advance(1)
 await sweepReviewStorage(bucket)
 assert.deepEqual(records(bucket),[])
})
