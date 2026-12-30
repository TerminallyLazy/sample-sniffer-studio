import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {once} from 'node:events'
import {readFileSync} from 'node:fs'
import {link,mkdir,mkdtemp,rename,rm,symlink,truncate,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {homedir,tmpdir} from 'node:os'
import {createRelay} from '../bridge/server.mjs'
import {encodePrint} from '../bridge/public-signatures.mjs'
import {makeNoise} from './signals.js'
import {shelfPack,transferShelf} from '../bridge/transfer-shelf.mjs'

const print=JSON.parse(readFileSync(new URL('originalSignature.json',import.meta.url),'utf8'))
const row={video:'a0012345678',artist:'Test',title:'Signal',version:'upload',seconds:12,...print}
const pack={format:'studio-transfers-1',name:'Catalog',date:'2026-12-30',records:[row]}
const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
const unavailable={available:false,skipped:0,items:[]}
async function fixture(t){
 const home=await mkdtemp(join(tmpdir(),'studio shelf '))
 t.after(()=>rm(home,{recursive:true,force:true}))
 const dir=join(home,'.config','sample-sniffer','catalogs')
 const file=name=>join(dir,name)
 const put=async(name,data=pack)=>{
  const bytes=Buffer.from(JSON.stringify(data))
  await writeFile(file(name),bytes)
  return {id:digest(bytes),bytes:bytes.length}
 }
 return {home,dir,file,put}
}

test('Only valid catalogs are listed, with content IDs and no local paths',async t=>{
 const {home,dir,put}=await fixture(t)
 assert.deepEqual(await transferShelf({home}),unavailable)
 await mkdir(dir,{recursive:true})
 assert.deepEqual(await transferShelf({home}),{available:true,skipped:0,items:[]})
 const entry=await put('private-name.JSON',{...pack,name:'  Catalog  '})
 await put('duplicate.json',{...pack,name:'  Catalog  '})
 await put('.hidden.json')
 await put('draft.txt')
 const expected={available:true,skipped:1,items:[{...entry,name:'Catalog',count:1}]}
 const [a,b]=await Promise.all([transferShelf({home}),transferShelf({home})])
 assert.deepEqual(a,expected)
 a.items[0].name='Changed'
 assert.deepEqual(b,expected)
 assert.deepEqual(await transferShelf({home}),expected)
 const normalized=await shelfPack(entry.id,{home})
 assert.deepEqual(normalized,pack)
 assert.doesNotMatch(JSON.stringify([a,b,normalized]),/private-name|duplicate|\.config/)
 for(const id of [null,{},'../private-name.JSON',entry.id.toUpperCase(),'0'.repeat(64)])
  assert.equal(await shelfPack(id,{home}),null)
})

test('Only the current file can satisfy a digest, including after replacement and removal',async t=>{
 const {home,dir,put,file}=await fixture(t)
 await mkdir(dir,{recursive:true})
 const first=await put('catalog.json')
 assert.deepEqual(await shelfPack(first.id,{home}),pack)
 const update={...pack,records:[{...row,title:'Second'}]}
 const second=await put('update.tmp',update)
 assert.equal(second.bytes,first.bytes)
 await rename(file('update.tmp'),file('catalog.json'))
 assert.equal(await shelfPack(first.id,{home}),null)
 assert.deepEqual((await transferShelf({home})).items,[{...second,name:pack.name,count:1}])
 assert.deepEqual(await shelfPack(second.id,{home}),update)
 await rm(file('catalog.json'))
 assert.equal(await shelfPack(second.id,{home}),null)
 assert.deepEqual((await transferShelf({home})).items,[])
})

test('Only a native build report with the CLI sidecar name is ignored',async t=>{
 const {home,dir,put}=await fixture(t)
 await mkdir(dir,{recursive:true})
 const report={format:'studio-build-1',request:'private',parts:[],rows:[]}
 const receipt=await put('catalog.json.report.json',report)
 await put('wrong-name.json',report)
 await put('other.report.json',{format:'other'})
 const valid=await put('book.report.json')
 const expected={available:true,skipped:2,items:[{...valid,name:pack.name,count:1}]}
 assert.deepEqual(await transferShelf({home}),expected)
 assert.deepEqual(await transferShelf({home}),expected)
 assert.equal(await shelfPack(receipt.id,{home}),null)
})

test('Legacy and landmark packs coexist, and both descriptors must validate before sharing',async t=>{
 const {home,dir,put}=await fixture(t)
 await mkdir(dir,{recursive:true})
 const asset=path=>readFileSync(new URL('../src/'+path,import.meta.url))
 const makeLandmarks=Function(asset('landmarks.js').toString()+'\nreturn makeLandmarks')()
 const signal=makeNoise()(row.seconds)
 const pcm=Int16Array.from({length:row.seconds*11025},(_,i)=>signal[i*4]*32767)
 const landmarks=makeLandmarks(pcm,11025)
 const {instance:{exports:w}}=await WebAssembly.instantiate(asset('assets/signatures.wasm'))
 const start=w.audio_buffer(pcm.length)
 new Int16Array(w.memory.buffer,start,pcm.length).set(pcm)
 const frames=w.measure(11025)
 const signature=encodePrint(Array.from(new Uint32Array(w.memory.buffer,w.measured_words(),frames)))
 const measured={...row,video:'b0012345678',frames,signature,landmarks}
 const second={...pack,name:'Landmarks',records:[measured]}
 const legacy=await put('first.json'),enhanced=await put('second.json',second)
 const invalid=[{landmarks:''},{landmarks:landmarks+'!'},{landmarks:{text:landmarks}},
  {landmarks:makeLandmarks(pcm.subarray(0,pcm.length/2),11025)},{signature:signature+'!'}]
 for(const [i,edit] of invalid.entries())await put('bad-'+i+'.json',{...second,records:[{...measured,...edit}]})
 assert.deepEqual(await transferShelf({home}),{available:true,skipped:invalid.length,items:[
  {...legacy,name:pack.name,count:1},{...enhanced,name:second.name,count:1}
 ]})
 assert.deepEqual(await shelfPack(enhanced.id,{home}),second)
 assert.deepEqual(await shelfPack(legacy.id,{home}),pack)
})

test('Malformed or partial measurements, extra fields and oversized files never leave the shelf',async t=>{
 const {home,dir,put,file}=await fixture(t)
 await mkdir(dir,{recursive:true})
 const rejected=[
  {...pack,credentials:'private'},
  {...pack,records:[{...row,path:'/private/file.wav'}]},
  {...pack,records:[{...row,seconds:240}]},
  {...pack,records:[{...row,signature:row.signature+'A'}]},
  {...pack,records:[row,row]},
  {...pack,name:'https://example.test/'},
  {...pack,date:'2025-02-29'}
 ]
 const ids=[]
 for(const [n,data] of rejected.entries())ids.push((await put(n+'.json',data)).id)
 await writeFile(file('syntax.json'),'{')
 await writeFile(file('large.json'),'')
 await truncate(file('large.json'),28*1024*1024+1)
 const result={available:true,skipped:rejected.length+2,items:[]}
 assert.deepEqual(await transferShelf({home}),result)
 assert.deepEqual(await transferShelf({home}),result)
 for(const id of ids)assert.equal(await shelfPack(id,{home}),null)
})

test('The shelf ignores nested contents, file links, hard links and linked parent folders',
 {skip:process.platform==='win32'},async t=>{
 const {home,dir,put,file}=await fixture(t)
 await mkdir(dir,{recursive:true})
 const entry=await put('catalog.json')
 await mkdir(file('nested.json'))
 await put('nested.json/item.json')
 const outside=join(home,'outside.json')
 await writeFile(outside,JSON.stringify({...pack,name:'Private'}))
 await link(outside,file('hard.json'))
 await symlink(outside,file('linked.json'))
 assert.deepEqual(await transferShelf({home}),{available:true,skipped:3,items:[{...entry,name:pack.name,count:1}]})
 // Even if a link points back at the same valid bytes, opt-in belongs to
 // the regular file and the original folder, never a remote path.
 await rename(file('catalog.json'),file('original.txt'))
 await symlink(file('original.txt'),file('catalog.json'))
 assert.equal(await shelfPack(entry.id,{home}),null)
 await rm(file('catalog.json'))
 await rename(file('original.txt'),file('catalog.json'))
 assert.equal((await transferShelf({home})).items.length,1)
 const base=join(home,'.config','sample-sniffer')
 await rename(base,base+'-moved')
 await symlink(base+'-moved',base)
 assert.equal(await shelfPack(entry.id,{home}),null)
 assert.deepEqual(await transferShelf({home}),unavailable)
})

test('Local and private studio clients can list and fetch the same receipt through the Mac relay',
 {skip:process.platform==='win32'},async t=>{
 const {home,dir,put,file}=await fixture(t)
 const previous=process.env.HOME
 t.after(()=>{if(previous===undefined)delete process.env.HOME;else process.env.HOME=previous})
 process.env.HOME=home
 assert.equal(homedir(),home)
 await mkdir(dir,{recursive:true})
 const entry=await put('personal-name.json')
 const server=createRelay({hosted:true,page:'<head></head>',token:'isolated-shelf-integration-test'})
 t.after(()=>server.stopStudio())
 server.listen(0,'127.0.0.1')
 await once(server,'listening')
 const base='http://127.0.0.1:'+server.address().port
 const site='https://sample-sniffer-studio.terminallylazy.chatgpt.site'
 const endpoint=base+'/bridge/transfer-shelf'
 const localNonce=(await (await fetch(base)).text()).match(/sniffer-bridge" content="([^"]+)"/)[1]
 const connect=await fetch(base+'/bridge/connect',{method:'POST',body:'{}',
  headers:{origin:site,'content-type':'application/json','x-studio-client':'sample-sniffer'}})
 assert.equal(connect.status,200)
 const {nonce:siteNonce}=await connect.json()
 const preflight=await fetch(endpoint,{method:'OPTIONS',headers:{origin:site,
  'access-control-request-method':'POST','access-control-request-headers':'content-type, x-studio-nonce'}})
 assert.equal(preflight.status,204)
 assert.equal(preflight.headers.get('access-control-allow-origin'),site)
 const post=(origin,nonce,body={})=>fetch(endpoint,{method:'POST',body:JSON.stringify(body),
  headers:{origin,'x-studio-nonce':nonce,'content-type':'application/json'}})
 for(const [origin,nonce] of [[base,localNonce],[site,siteNonce]]){
  const response=await post(origin,nonce)
  assert.equal(response.status,200)
  assert.equal(response.headers.get('cache-control'),'no-store')
  assert.deepEqual(await response.json(),{available:true,skipped:0,items:[{...entry,name:pack.name,count:1}]})
  assert.deepEqual(await (await post(origin,nonce,{id:entry.id})).json(),pack)
  assert.equal((await post(origin,nonce,{id:entry.id,path:'catalog.json'})).status,400)
  assert.equal((await post(origin,nonce,{id:'invalid'})).status,400)
  assert.equal((await post(origin,origin===base?siteNonce:localNonce)).status,403)
 }
 await rm(file('personal-name.json'))
 const stale=await post(site,siteNonce,{id:entry.id})
 assert.equal(stale.status,404)
 assert.doesNotMatch(await stale.text(),/personal-name|\.config/)
})
