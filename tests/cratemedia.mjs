import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
const read=path=>readFileSync(new URL('../src/'+path,import.meta.url),'utf8')
const library=stripTypeScriptTypes(read('crates.ts').split('let crateSessionOnly')[0])
const files=stripTypeScriptTypes(read('gallery.ts').split('const localAudition=')[0])
const hardware=stripTypeScriptTypes(read('hardware.ts').split('function cueSleeve')[0])

// Exercise the same asynchronous transaction callbacks as the browser. Keep each
// test isolated, with no real user database or network connection.
function store(){
 const tracks=new Map()
 const index={getAll:key=>({result:Array.from(tracks.values()).filter(r=>r.crate===key)})}
 const db={
  transaction(){
   const tx={objectStore:()=>({
    add:row=>tracks.set(row.id,row),delete:id=>tracks.delete(id),
    index:name=>{assert.equal(name,'crate');return index}
   })}
   queueMicrotask(()=>tx.oncomplete())
   return tx
  },
  createObjectStore(){return {createIndex(){}}}
 }
 return {tracks,open(){const req={result:db};queueMicrotask(()=>req.onsuccess());return req}}
}
function createApp(storage,saved=null){
 const app=new Function('indexedDB','saved',[
  library,files,hardware,`
  const crates=restoreCrates(saved),msg=[],p={refs:[],target:{name:'',id:'T',pcm:new Float32Array(0)}}
  const studioFiles=new WeakMap(),window={},localAudition={},dom={gallery:{hidden:true},shelf:{},crateName:{},recordTitle:{}}
  const crateSessionOnly=false,$=key=>dom[key],$$=()=>[],clamp=(n,a,b)=>Math.min(b,Math.max(a,n))
  const notify=s=>msg.push(s),crateView=()=>crates.crates[crates.active],esc=s=>s,svg=()=>''
  const saveCrates=()=>drawCrate()
  return {crates,msg,crateView,listCrateFiles,crateMedia,p,dom,studioFiles,sleeveItems,dragSleeve,cycleSleeve,drawCrate,selected:()=>sleeveItems()[shelfAt]}
 `].join('\n'))
 return app(storage,saved)
}
const wav=new File([new Uint8Array([82,73,70,70])],'recording.wav',{type:'audio/wav'})
const mp4=new File([new Uint8Array([0,0,1,2])],'clip.mp4',{type:'video/mp4'})
test('Local crate files survive reloading after rename, remain separate, and can be removed',async()=>{
 const db=store(),app=createApp(db)
 await app.crateMedia.add([wav,mp4,wav,new File(['x'],'note.txt'),new File([],'empty.mp3')])
 assert.deepEqual(await app.listCrateFiles(),[wav,mp4])
 assert.equal(app.selected().file,wav)
 assert.equal(app.crateMedia.items(app.crateView())[1].video,true)
 app.crateView().name='Renamed crate'
 app.crates.crates.push({name:'Second',current:-1,tracks:[]})
 const saved=JSON.stringify(app.crates)
 assert.ok(!saved.includes('recording.wav'))
 const next=createApp(db,saved)
 assert.equal(next.crateView().name,'Renamed crate')
 assert.deepEqual(await next.listCrateFiles(),[wav,mp4])
 assert.equal(next.crateMedia.inUse(next.crateView()),true)
 next.crates.active=1
 assert.deepEqual(await next.listCrateFiles(),[])
 await next.crateMedia.add([mp4])
 next.crates.active=0
 for(const item of [...next.crateMedia.items(next.crateView())])await next.crateMedia.remove(next.crateView(),item)
 assert.deepEqual(await next.listCrateFiles(),[])
 assert.equal(next.crateMedia.inUse(next.crateView()),false)
 assert.equal(db.tracks.size,1)
 next.crates.active=1
 assert.deepEqual(await next.listCrateFiles(),[mp4])
})
test('Adding more files selects the first new one after existing links and records',async()=>{
 const app=createApp(store())
 app.crateView().tracks.push({id:'a_B-1234567',title:'YouTube reference'})
 await app.crateMedia.add([wav])
 assert.equal(app.selected().file,wav)
 await app.crateMedia.add([wav,mp4])
 assert.equal(app.selected().file,mp4)
 assert.equal(app.selected().title,'clip')
 assert.equal(app.selected().index,undefined)
})
test('Unavailable storage keeps session files playable and explains the limitation',async()=>{
 const app=createApp({open(){throw Error('storage disabled')}})
 await app.crateMedia.add([wav])
 assert.equal(app.selected().file,wav)
 assert.equal(app.selected().session,true)
 assert.match(app.msg.at(-1),/session only/)
 await app.crateMedia.remove(app.crateView(),app.selected())
 assert.deepEqual(await app.listCrateFiles(),[])
})

test('Empty crates have no placeholder track and can return to empty after removal',async()=>{
 const app=createApp(store())
 app.drawCrate()
 app.cycleSleeve(-1)
 assert.deepEqual(app.sleeveItems(),[])
 assert.equal(app.dom.recordTitle.draggable,false)
 assert.match(app.dom.recordTitle.innerHTML,/Add a track/)
 const [row]=await app.crateMedia.add([wav])
 assert.equal(app.dom.recordTitle.draggable,true)
 await app.crateMedia.remove(app.crateView(),row)
 assert.deepEqual(app.sleeveItems(),[])
 assert.equal(app.dom.recordTitle.draggable,false)
})
test('The loaded song stays on its file sleeve and a drag identifies that exact row',async()=>{
 const app=createApp(store())
 app.crateView().tracks.push({id:'a_B-1234567',title:'YouTube reference'})
 await app.crateMedia.add([wav])
 app.p.target={name:'recording',id:'T',pcm:new Float32Array(40)}
 app.studioFiles.set(app.p.target.pcm,wav)
 assert.equal(app.sleeveItems().length,2)
 assert.equal(app.sleeveItems()[1].asset,app.p.target)
 const data=new Map()
 const drag={dataTransfer:{setData:(key,value)=>data.set(key,value)},preventDefault(){this.canceled=true}}
 app.dragSleeve(drag,1)
 assert.equal(drag.dataTransfer.effectAllowed,'copy')
 assert.equal(data.get('application/x-sniffer-track'),'1')
 app.dragSleeve(drag,2)
 assert.equal(drag.canceled,true)
})
