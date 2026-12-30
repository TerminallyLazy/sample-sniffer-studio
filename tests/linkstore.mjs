import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes as strip} from 'node:module'

const read=name=>readFileSync(new URL('../src/'+name+'.ts',import.meta.url),'utf8')
const app=Function('indexedDB','saved','events',[
 strip(read('crates').split('let crateSessionOnly')[0]),
 strip(read('gallery').split('const localAudition=')[0]),
 strip(read('linkstore')),
 strip(read('hardware').split('function cycleSleeve')[0]),
 'const p={demo:false,refs:[],target:{name:"Song",id:"T"}}',
 'const crateLibrary=restoreCrates(saved),window={dispatchEvent:e=>events.push(e)},saveCrates=()=>{},notify=()=>{},drawCrate=()=>{},crateView=()=>crateLibrary.crates[crateLibrary.active]',
 'let crateSessionOnly=false',
 'return {library:crateLibrary,linkStore,crateMedia,crateView,sleeveItems,p,add:insertCrateTracks,parse:parseCrateLink,move:changeCrateOrder,disable:()=>{crateSessionOnly=true}}'
].join('\n'))
const first='https://youtu.be/a_B-1234567'
function start(db,saved=null){
 const events=[]
 const a=app(db,saved,events)
 const c=a.crateView()
 if(!saved)a.add(c,[a.parse(first),a.parse(first+'?t=45s'),a.parse('youtube.com/playlist?list=PL1234567890')])
 return {...a,events,c}
}
function memory(){
 const db={rows:new Map(),deny:false,disabled:false,open(){
  if(this.disabled)throw Error('offline')
  const req={result:{transaction(store,mode){
   assert.equal(store,'tracks')
   const changes=[]
   const tx={objectStore:()=>({
    put:row=>changes.push(()=>db.rows.set(row.id,{...row})),
    add:row=>changes.push(()=>db.rows.set(row.id,{...row})),
    delete:id=>changes.push(()=>db.rows.delete(id)),
    index:name=>{
     assert.equal(name,'crate')
     return {getAll:key=>({result:[...db.rows.values()].filter(r=>r.crate===key)})}
    }
   })}
   queueMicrotask(()=>{
    if(db.deny&&mode==='readwrite'){tx.error=Error('transaction failed');return tx.onabort()}
    for(const op of changes)op()
    tx.oncomplete()
   })
   return tx
  }}}
  queueMicrotask(()=>req.onsuccess())
  return req
 }}
 return db
}
const input=(text='audio')=>({file:new Blob([text],{type:'audio/wav'}),duration:3.2356705})
test('A take stays on its own timestamp and crate across title edits, reorder and reload',async()=>{
 const db=memory(),a=start(db),[one,two,playlist]=a.c.tracks
 const saved=await a.linkStore.save(a.c,{...one,index:0},{...input(),offset:3.785,videoFile:new Blob(['frames'],{type:'video/webm'})})
 assert.equal(saved.session,false)
 assert.equal(saved.video,true)
 assert.ok(saved.file instanceof File)
 assert.equal(saved.duration,3.2356705)
 assert.equal(saved.offset,3.785)
 assert.equal(a.events.at(-1).type,'studio-linkstore')
 assert.equal(a.events.at(-1).detail.crate,a.c)
 assert.equal(a.c.tracks.length,3)
 a.p.target.youtube={id:one.id,start:one.start}
 const shelf=a.sleeveItems()
 assert.equal(shelf.length,3)
 assert.equal(shelf[0].link,one)
 assert.equal(shelf[0].file,saved.file)
 assert.equal(shelf[1].file,undefined)
 assert.equal(await a.linkStore.get(a.c,two),undefined)
 const next=await a.linkStore.save(a.c,two,input('later'))
 assert.equal(next.offset,null)
 assert.notEqual(saved.id,next.id)
 assert.equal(next.video,false)
 await assert.rejects(a.linkStore.save(a.c,playlist,input()))
 one.title='New title';a.c.name='New crate name'
 a.move(a.c,0,1)
 const b=start(db,JSON.stringify(a.library))
 const list=await b.linkStore.ready(b.c)
 assert.equal(list.length,2)
 assert.equal(await list[0].file.text(),'later')
 assert.equal(await list[1].file.text(),'audio')
 assert.equal(await list[1].videoFile.text(),'frames')
 assert.equal(b.linkStore.peek(b.c,b.c.tracks[1]).offset,3.785)
 assert.deepEqual(await b.crateMedia.ready(b.c),[])
})
test('Replacing, forgetting and clearing link media never remove another crate or unrelated gallery recordings',async()=>{
 const db=memory(),a=start(db),[one,two]=a.c.tracks
 const local=new File(['local'],'local.wav',{type:'audio/wav'})
 await a.crateMedia.add([local])
 await a.linkStore.save(a.c,one,input('old'))
 await a.linkStore.save(a.c,two,input('later'))
 const other={name:'Other',current:0,tracks:[a.parse(first)]}
 a.library.crates.push(other)
 await a.linkStore.save(other,other.tracks[0],input('separate'))
 await a.linkStore.save(a.c,one,input('replacement'))
 assert.equal(db.rows.size,4)
 assert.equal(await a.linkStore.peek(a.c,one).file.text(),'replacement')
 await a.linkStore.forget(a.c,two)
 assert.equal(await a.linkStore.get(a.c,two),undefined)
 assert.equal((await a.linkStore.ready(a.c)).length,1)
 await a.linkStore.clear(a.c)
 assert.equal(db.rows.size,2)
 const reloaded=start(db,JSON.stringify(a.library))
 assert.equal((await reloaded.linkStore.ready(reloaded.c)).length,0)
 assert.deepEqual((await reloaded.crateMedia.ready(reloaded.c)).map(x=>x.file),[local])
 assert.equal(await (await reloaded.linkStore.ready(reloaded.library.crates[1]))[0].file.text(),'separate')
})
test('A failed replacement stays playable this session and preserves the prior take until explicit removal succeeds',async()=>{
 const db=memory(),a=start(db),[one]=a.c.tracks
 await a.linkStore.save(a.c,one,input('old'))
 db.deny=true
 const next=await a.linkStore.save(a.c,one,input('new'))
 assert.equal(next.session,true)
 assert.equal(await next.file.text(),'new')
 const b=start(db,JSON.stringify(a.library))
 assert.equal(await (await b.linkStore.get(b.c,b.c.tracks[0])).file.text(),'old')
 await assert.rejects(a.linkStore.forget(a.c,one),/transaction failed/)
 assert.equal(a.linkStore.peek(a.c,one),next)
 db.deny=false
 await a.linkStore.forget(a.c,one)
 assert.equal(db.rows.size,0)
})
test('Unavailable localStorage or IndexedDB permits session use, and queued removal wins over earlier saves',async()=>{
 for(const mode of ['indexedDB','localStorage']){
  const db=memory(),a=start(db),[track]=a.c.tracks
  if(mode==='localStorage')a.disable()
  else db.disabled=true
  assert.equal((await a.linkStore.save(a.c,track,input())).session,true)
  assert.equal(db.rows.size,0)
  await a.linkStore.clear(a.c)
  assert.deepEqual(await a.linkStore.ready(a.c),[])
 }
 const db=memory(),a=start(db),[track]=a.c.tracks
 await Promise.all([a.linkStore.save(a.c,track,input()),a.linkStore.forget(a.c,track)])
 assert.equal(db.rows.size,0)
 await assert.rejects(a.linkStore.save(a.c,track,{...input(),offset:-2}),/times/)
 await assert.rejects(a.linkStore.save(a.c,track,{...input(),file:new Blob()}),/No media/)
 a.move(a.c,0,0)
 await assert.rejects(a.linkStore.save(a.c,track,input()),/no longer/)
})
