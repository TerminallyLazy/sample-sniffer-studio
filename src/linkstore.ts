// A take belongs to one existing crate link. The shared IndexedDB store's
// regular recording index is keyed by bare UUIDs, so these rows stay off the
// gallery shelf even when the same performance has several saved time cues.
type LinkCapture={
 file:Blob,title?:string,duration:number,offset?:number|null,videoFile?:Blob|null
}
type LinkRow={
 id:string,crate:string,videoId:string,start:number,title:string,file:File,
 videoFile?:File,video:boolean,duration:number,offset:number|null,session:boolean
}
const linkStore=(()=>{
 type Cache={rows:Map<string,LinkRow>,saved:Set<string>,load?:Promise<void>,tail:Promise<void>,failed?:boolean}
 const lists=new WeakMap<RecordCrate,Cache>()
 const namespace=(crate:RecordCrate)=>'yt:'+crate.mediaKey
 const key=(crate:RecordCrate,track:CrateTrack)=>namespace(crate)+':'+track.id+':'+(track.start??0)
 const matches=(a:CrateTrack,b:CrateTrack)=>!a.isPlaylist&&!b.isPlaylist&&a.id===b.id&&(a.start??0)===(b.start??0)
 const changed=(crate:RecordCrate)=>window.dispatchEvent(new CustomEvent('studio-linkstore',{detail:{crate}}))
 function valid(track:CrateTrack){
  return !!track&&!track.isPlaylist&&validYouTubeId(track.id)&&Number.isInteger(track.start??0)&&(track.start??0)>=0&&(track.start??0)<=86400
 }
 function state(crate:RecordCrate){
  let s=lists.get(crate)
  if(!s){
   s={rows:new Map(),saved:new Set(),tail:Promise.resolve()}
   lists.set(crate,s)
  }
  if(!s.load&&crate.mediaKey){
   const bucket=namespace(crate)
   s.load=crateMedia.storage('readonly',store=>store.index('crate').getAll(bucket)).then(rows=>{
    for(const entry of rows){
     const track={id:entry.videoId,start:entry.start,isPlaylist:false} as CrateTrack
     if(entry.crate!==bucket||!valid(track)||entry.id!==key(crate,track))continue
     s.saved.add(entry.id)
     if(entry.file instanceof File&&entry.file.size&&Number.isFinite(entry.duration)&&entry.duration>0){
      s.rows.set(entry.id,{...entry,session:false})
     }
    }
    if(s.rows.size)changed(crate)
   }).catch(()=>{s.failed=true})
  }
  return s
 }
 // Serialize changes per crate so a late write cannot resurrect a forgotten take.
 function mutate<T>(crate:RecordCrate,operation:(s:Cache)=>Promise<T>){
  const s=state(crate)
  const result=s.tail.then(async()=>{await s.load;return operation(s)})
  s.tail=result.then(()=>{},()=>{})
  return result
 }
 function peek(crate:RecordCrate,track:CrateTrack){
  return valid(track)?state(crate).rows.get(key(crate,track)):undefined
 }
 async function ready(crate:RecordCrate){
  const s=state(crate)
  await s.load;await s.tail
  return crate.tracks.map(t=>peek(crate,t)).filter((row):row is LinkRow=>!!row)
 }
 async function get(crate:RecordCrate,track:CrateTrack){
  const s=state(crate)
  await s.load;await s.tail
  return peek(crate,track)
 }
 function asFile(blob:Blob,title:string,video:boolean){
  if(!(blob instanceof Blob)||!blob.size)throw Error('No media in this take.')
  if(blob instanceof File)return blob
  const ext=video?(/mp4/i.test(blob.type)?'.mp4':'.webm'):/ogg/i.test(blob.type)?'.ogg':/webm/i.test(blob.type)?'.weba':'.wav'
  return new File([blob],title.replace(/[\\/:]/g,'-')+ext,{type:blob.type||(video?'video/webm':'audio/wav')})
 }
 function save(crate:RecordCrate,track:CrateTrack,input:LinkCapture){
  return mutate(crate,async s=>{
   const current=valid(track)&&crate.tracks.find(t=>matches(t,track))
   if(!current||!crateLibrary.crates.includes(crate))throw Error('This link is no longer in the crate.')
   const {duration,offset=null}=input
   if(!Number.isFinite(duration)||duration<=0||offset!==null&&(!Number.isFinite(offset)||offset<0))throw Error('Invalid recording times.')
   const title=crateLabel(input.title)||crateLabel(current.title)||track.id
   const mainVideo=!!input.file?.type?.startsWith('video/')
   const file=asFile(input.file,title,mainVideo)
   const videoFile=input.videoFile?asFile(input.videoFile,title,true):undefined
   if(!crate.mediaKey){
    // Before the first render, mark this new namespace as already empty.
    s.load=Promise.resolve()
    crate.mediaKey=crypto.randomUUID()
    saveCrates()
   }
   const id=key(crate,current)
   const row:LinkRow={
    id,crate:namespace(crate),videoId:current.id,start:current.start??0,title,file,
    ...(videoFile?{videoFile}:{}),video:!!videoFile||mainVideo,duration,offset,session:false
   }
   if(s.failed||crateSessionOnly)row.session=true
   else try{
    // One atomic put. On quota failure, the previous durable take is intact.
    await crateMedia.storage('readwrite',store=>store.put(row))
    s.saved.add(id)
   }catch{row.session=true}
   s.rows.set(id,row)
   changed(crate)
   return row
  })
 }
 function remove(crate:RecordCrate,track?:CrateTrack){
  return mutate(crate,async s=>{
   const ids=track?[key(crate,track)]:[...new Set([...s.saved,...s.rows.keys()])]
   const saved=ids.filter(id=>s.saved.has(id))
   if(saved.length)await crateMedia.storage('readwrite',store=>saved.forEach(id=>store.delete(id)))
   let updated=false
   for(const id of ids){s.saved.delete(id);if(s.rows.delete(id))updated=true}
   if(updated)changed(crate)
  })
 }
 function forget(crate:RecordCrate,track:CrateTrack){
  if(!valid(track))return Promise.resolve()
  return remove(crate,track)
 }
 return {ready,get,peek,save,forget,unavailable:crate=>!!state(crate).failed,clear:(crate:RecordCrate)=>remove(crate)}
})()
