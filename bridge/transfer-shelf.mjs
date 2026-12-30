// Only catalogs explicitly placed in this folder can reach the studio. The
// client sees a content ID, never a file name, and cannot specify a path.
import {createHash} from 'node:crypto'
import {constants,existsSync,readFileSync} from 'node:fs'
import {lstat,open,opendir} from 'node:fs/promises'
import * as nodeModule from 'node:module'
import {homedir} from 'node:os'
import {join} from 'node:path'

const maxPack=28*1024*1024,maxShelf=160*1024*1024,maxFiles=6000
const flags=constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK
const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
let validate,current

// Use Studio's exact allowlist, frame decoder and landmark validator.
// The standalone launcher ships the stripped JS for the three fixed
// application sources. Only the developer tree needs TypeScript.
function parse(bytes,sidecar=false){
 const data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))
 // The CLI can write its progress report alongside the catalog parts.
 // Ignore that receipt locally. It is never a downloadable catalog.
 if(sidecar&&data?.format==='studio-build-1')return null
 if(!validate){
  const source=file=>new URL('../src/'+file,import.meta.url)
  const read=file=>readFileSync(source(file),'utf8')
  const parser=existsSync(source('transferPack.js'))?read('transferPack.js'):
   nodeModule.stripTypeScriptTypes(read('transferPack.ts'))
  validate=new Function(['"use strict";',read('recordingCodec.js'),read('landmarks.js'),parser,
   'return data=>exportTransferPack(readTransferPack(data))'].join('\n'))()
 }
 return validate(data)
}

function shelf(home){
 if(current?.home!==home){
  const config=join(home,'.config'),app=join(config,'sample-sniffer'),dir=join(app,'catalogs')
  current={home,dir,parents:[home,config,app,dir]}
 }
 return current
}

async function checkFolder(state){
 for(const dir of state.parents)if(!(await lstat(dir)).isDirectory())throw Error('Folder unavailable.')
}
function stamp(info){
 if(!info.isFile()||info.nlink!==1n||info.size<=0n||info.size>maxPack)throw Error('Invalid catalog file.')
 return [info.dev,info.ino,info.size,info.ctimeNs,info.mtimeNs].join(':')
}
async function readCatalog(state,path,info){
 const expected=stamp(info)
 const handle=await open(path,flags)
 try{
  // Check identity on the open handle and bound the read even if the
  // file changes while a contributor is replacing an earlier catalog.
  if(stamp(await handle.stat({bigint:true}))!==expected)throw Error('Catalog changed.')
  await checkFolder(state)
  const bytes=Buffer.alloc(Number(info.size))
  for(let offset=0;offset<bytes.length;){
   const chunk=await handle.read(bytes,offset,bytes.length-offset,offset)
   if(!chunk.bytesRead)throw Error('Incomplete catalog.')
   offset+=chunk.bytesRead
  }
  if(stamp(await handle.stat({bigint:true}))!==expected)throw Error('Catalog changed.')
  return bytes
 }finally{await handle.close()}
}

async function scan(state){
 const files=new Map(),byId=new Map(),items=[]
 let skipped=0,considered=0,remaining=maxShelf
 try{
  await checkFolder(state)
  for await(const entry of await opendir(state.dir)){
   if(entry.name.startsWith('.')||!entry.name.toLowerCase().endsWith('.json'))continue
   if(++considered>maxFiles||!entry.isFile()){skipped++;continue}
   const path=join(state.dir,entry.name)
   try{
    const info=await lstat(path,{bigint:true}),key=stamp(info),bytes=Number(info.size)
    if(bytes>remaining){skipped++;continue}
    remaining-=bytes
    // Keep small receipts only. Repeated listings do not reread or
    // decompress unchanged fingerprints, including rejected input.
    let file=state.index?.files.get(path)
    if(file?.key!==key){
     const data=await readCatalog(state,path,info)
     file={key}
     try{
      const pack=parse(data,entry.name.endsWith('.report.json'))
      if(pack)file.item={id:digest(data),name:pack.name,count:pack.records.length,bytes}
      else file.sidecar=true
     }catch{}
    }
    files.set(path,file)
    if(file.sidecar)continue
    if(!file.item||byId.has(file.item.id)){skipped++;continue}
    byId.set(file.item.id,path)
    items.push(file.item)
   }catch{skipped++}
  }
  await checkFolder(state)
  items.sort((a,b)=>a.name.localeCompare(b.name)||a.id.localeCompare(b.id))
  return {files,byId,available:true,skipped,items}
 }catch{return {files:new Map(),byId:new Map(),available:false,skipped:0,items:[]}}
}
function refresh(state){
 if(!state.loading)state.loading=scan(state).then(index=>state.index=index).finally(()=>{state.loading=null})
 return state.loading
}

export async function transferShelf({home=homedir()}={}){
 const {available,skipped,items}=await refresh(shelf(home))
 return {available,skipped,items:items.map(item=>({...item}))}
}

export async function shelfPack(id,{home=homedir()}={}){
 if(typeof id!=='string'||!/^[a-f0-9]{64}$/.test(id))return null
 const state=shelf(home)
 const index=await (state.loading||state.index||refresh(state))
 const path=index.byId.get(id)
 if(!path)return null
 try{
  await checkFolder(state)
  const data=await readCatalog(state,path,await lstat(path,{bigint:true}))
  return digest(data)===id?parse(data):null
 }catch{return null}
}
