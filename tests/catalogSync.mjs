import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {mkdir,mkdtemp,rm,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {stripTypeScriptTypes} from 'node:module'
import {shelfPack,transferShelf} from '../bridge/transfer-shelf.mjs'

const read=name=>readFileSync(new URL('../src/'+name,import.meta.url),'utf8')
const open=Function('studioBridge','builtInSignatures','indexedDB',[
 read('recordingCodec.js'),read('landmarks.js'),
 ...['transferPack','recordingCatalog','catalogSync'].map(n=>stripTypeScriptTypes(read(n+'.ts'))),
 'return {syncTransferShelf,soundCatalog,makeLandmarks}'
].join('\n'))
const signature=JSON.parse(readFileSync(new URL('originalSignature.json',import.meta.url),'utf8'))
const row={artist:'Test',title:'Signal',video:'a0012345678',version:'recording',seconds:12,...signature}
const pack={format:'studio-transfers-1',name:'Control',date:'2026-12-30',records:[row]}
async function fixture(t){
 const home=await mkdtemp(join(tmpdir(),'sample-sniffer-sync-'))
 t.after(()=>rm(home,{recursive:true,force:true}))
 const folder=join(home,'.config','sample-sniffer','catalogs')
 let downloads=0
 const client={
  shelfPost(data,signal){
   signal.throwIfAborted()
   if(!data.id)return transferShelf({home})
   downloads++
   return shelfPack(data.id,{home})
  }
 }
 const add=p=>writeFile(join(folder,'catalog.json'),JSON.stringify(p))
 const api=open(client,{records:[]},undefined)
 await api.soundCatalog.ready
 return {...api,client,add,folder,downloads:()=>downloads}
}

test('The shelf syncs once per edition, tolerates bad files and never deletes saved measurements',async t=>{
 const {syncTransferShelf,soundCatalog,folder,add,downloads}=await fixture(t)
 assert.equal((await syncTransferShelf()).available,false)
 await mkdir(folder,{recursive:true})
 await add(pack)
 await writeFile(join(folder,'old.json'),'bad')
 const imported=await syncTransferShelf()
 assert.equal(imported.added,1)
 assert.equal(imported.skipped,1)
 assert.match(imported.message,/Session only/)
 const first=soundCatalog.extra.get(pack.name)
 assert.equal(first.records[0].signature,row.signature)
 assert.equal((await syncTransferShelf()).unchanged,1)
 assert.equal(downloads(),1)
 await add({...pack,records:[{...row,version:'upload'}]})
 const update=await syncTransferShelf()
 assert.equal(update.added,0)
 assert.equal(update.skipped,2)
 assert.match(update.message,/already loaded/)
 assert.equal(soundCatalog.extra.get(pack.name),first)
 await rm(folder,{recursive:true})
 assert.equal((await syncTransferShelf()).available,false)
 assert.equal(soundCatalog.extra.get(pack.name),first)
})

test('A file selected by hand wins, including changes between one and two methods',async t=>{
 const {syncTransferShelf,soundCatalog,folder,add,makeLandmarks}=await fixture(t)
 await mkdir(folder,{recursive:true})
 const landmarks=makeLandmarks(Int16Array.from({length:12*11025},(_,i)=>(i**2%19091)-9545),11025)
 const full={...pack,records:[{...row,landmarks}]}
 await soundCatalog.add(new File([JSON.stringify(full)],'mine.json'))
 await add(pack)
 assert.equal((await syncTransferShelf()).skipped,1)
 assert.equal(soundCatalog.extra.get(pack.name).records[0].landmarks,landmarks)
 await add(full)
 assert.equal((await syncTransferShelf()).unchanged,1)
 await soundCatalog.remove(pack.name)
 assert.equal((await syncTransferShelf()).added,1)
 assert.equal(soundCatalog.extra.get(pack.name).records[0].landmarks,landmarks)
})

test('A canceled transfer and an unavailable helper cannot masquerade as new coverage',async t=>{
 const {syncTransferShelf,soundCatalog,folder,add,client}=await fixture(t)
 await mkdir(folder,{recursive:true})
 await add(pack)
 const control=new AbortController()
 const send=client.shelfPost
 client.shelfPost=async (data,signal)=>{
  const result=await send(data,signal)
  if(data.id)control.abort()
  return result
 }
 await assert.rejects(syncTransferShelf(control.signal),{name:'AbortError'})
 assert.equal(soundCatalog.extra.size,0)
 client.shelfPost=async()=>{throw Error('disconnected')}
 const failure=await syncTransferShelf()
 assert.equal(failure.available,false)
 assert.equal(failure.added,0)
 assert.equal(soundCatalog.extra.size,0)
})
