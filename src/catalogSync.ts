// Only canonical transfer packs from the fixed local catalog folder may
// enter Studio. A manual import wins over a conflicting Mac edition.
const knownShelfItems=new WeakMap<object,string>()
async function syncTransferShelf(signal:AbortSignal=AbortSignal.timeout(90000)){
 let added=0,skipped=0,unchanged=0,warning=''
 const result=(available:boolean,message:string)=>({available,added,skipped,unchanged,message})
 let list
 try{
  await soundCatalog.ready
  list=await studioBridge.shelfPost({},signal)
 }catch(e){
  if(signal.aborted)throw e
  return result(false,'Connect Mac helper v28 to check for catalogs.')
 }
 if(!list?.available||!Array.isArray(list.items))return result(false,'No catalog folder on this Mac.')
 skipped=list.skipped||0
 for(const entry of list.items){
  signal.throwIfAborted()
  const current=soundCatalog.extra.get(entry.name)
  if(current&&knownShelfItems.get(current)===entry.id){unchanged++;continue}
  try{
   const pack=await studioBridge.shelfPost({id:entry.id},signal)
   signal.throwIfAborted()
   if(pack.format!=='studio-transfers-1'||pack.name!==entry.name||pack.records?.length!==entry.count)
    throw Error('Check the catalog version on this Mac.')
   if(current){
    if(current.format!==pack.format||current.date!==pack.date||current.records.length!==entry.count||
       pack.records.some((row,i)=>row.landmarks!==current.records[i].landmarks||
        Object.keys(row).some(key=>row[key]!==current.records[i][key])))
     throw Error('A catalog with that name is already loaded. Remove it to change editions.')
    knownShelfItems.set(current,entry.id)
    unchanged++
   }else{
    added+=await soundCatalog.add(new File([JSON.stringify(pack)],'catalog.json',{type:'application/json'}))
    knownShelfItems.set(soundCatalog.extra.get(entry.name),entry.id)
   }
  }catch(e){
   if(signal.aborted)throw e
   skipped++
   if(!warning)warning=e.message||'Could not load a catalog.'
  }
 }
 const parts=[added?added+' new fingerprint'+(added===1?'':'s'):unchanged?'Catalogs up to date':'No new fingerprints']
 if(skipped)parts.push(skipped+' skipped')
 if(!soundCatalog.saved)parts.push('Session only')
 return result(true,parts.join(' · ')+(warning?'. '+warning:''))
}
function downloadArchiveFile(data:string,type:string,name:string){
 const bytes=Uint8Array.from(atob(data),c=>c.charCodeAt(0))
 download(new Blob([bytes],{type}),name)
 return name
}
function downloadTransferStudio(){
 return downloadArchiveFile(archiveStudioBase64,'text/html','Sample Sniffer Archive.html')
}
function downloadTransferCommand(){
 return downloadArchiveFile(archiveCommandBase64,'application/zip','Sample Sniffer Archive CLI.zip')
}
