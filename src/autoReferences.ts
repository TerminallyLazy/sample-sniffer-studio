// Only the app's imported files and saved takes are eligible. A URL on
// the shelf is not a recording. Never send the rest of the bin to Astra.
async function studioLibraryChoices(){
 const found:TrackChoice[]=[],crates=[crateView(),...crateLibrary.crates.filter(c=>c!==crateView())]
 let unavailable=0
 for(const crate of crates){
  try{
   const [files,takes]=await Promise.all([crateMedia.ready(crate),linkStore.ready(crate)])
   if(crateMedia.unavailable(crate)||linkStore.unavailable(crate))unavailable++
   for(const linked of takes){
    const title=crate.tracks.find(t=>t.id===linked.videoId&&(t.start??0)===(linked.start??0))?.title||linked.title
    found.push({file:linked.file,title,linked})
   }
   for(const row of files)found.push({file:row.file,title:row.title||trackName(row.file)})
  }catch{unavailable++}
 }
 return {found,unavailable}
}
// A lookup can also stream selected files and verified catalog candidates
// through the same worker. Only a positive, independent match is committed.
type SourceCandidate=TrackChoice & {provider?:string,open?:()=>Promise<AudioAsset>,credit?:string,origin?:'source folder'|'crate',onMatch?:(a:AudioAsset,take:any)=>void,onChecked?:(state:string)=>void}
type SourceFeed=(valid:()=>boolean,signal:AbortSignal,progress:(line:string)=>void)=>AsyncGenerator<SourceCandidate>
// Only reuse misses against the same samples, cut positions and measured
// foreground. An additional match can expose previously inaudible parts.
// A replacement file with the same name, size and date still gets checked.
// No hashes, file list or recordings are persisted or sent off device.
const folderMisses=new WeakMap<Float32Array,{key:string,ids:Set<string>}>()
async function recordingContent(pcm:Float32Array){
 if(!globalThis.crypto?.subtle)return ''
 try{
  const digest=await crypto.subtle.digest('SHA-256',pcm)
  return String.fromCharCode(...new Uint8Array(digest))
 }catch{return ''}
}
const searchAudioIds=new WeakMap<Float32Array,number>()
let lastSearchAudioId=0
function rememberSearch(target,key,foreground=[]){
 if(foreground.length){
  key+=JSON.stringify(foreground.map(({a,tracks})=>{
   if(!searchAudioIds.has(a.pcm))searchAudioIds.set(a.pcm,++lastSearchAudioId)
   return [searchAudioIds.get(a.pcm),tracks]
  }))
 }
 const old=folderMisses.get(target)
 if(old?.key===key)return old.ids
 const ids=new Set<string>()
 folderMisses.set(target,{key,ids})
 return ids
}
function newCrateSearch(choices:TrackChoice[],unavailable=0,feed?:SourceFeed){
 const pending=choices.slice()
 const stats={candidates:pending.length,checked:0,added:0,duplicates:0,unreadable:0,overflow:0,unavailable}
 let task=null,prepared=null,done=false
 const summary=()=>({...stats,finished:done})
 async function collect(project,valid,signal,progress){
  const placements=linkPlacements(project),key=JSON.stringify(placements)
  const refs=project.refs.slice(),staged=[]
  const backing=project.backing||[]
  let remaining=44100*projectAudioSeconds-[project.target,...refs,...backing].reduce((n,a)=>n+a.pcm.length,0)
  const foreground=refs.length&&typeof knownPhaseSources==='function'?knownPhaseSources(project):[]
  const preparedRef=a=>({...pcm(a),tracks:foreground.find(row=>row.a===a)?.tracks})
  let first=true,misses
  const workerUrl=URL.createObjectURL(new Blob([workScript],{type:'text/javascript'}))
  let worker
  try{worker=new Worker(workerUrl)}catch(err){URL.revokeObjectURL(workerUrl);throw err}
  const active=()=>{
   if(!valid()||signal.aborted)throw Error('Crate search stopped. Check the current project.')
  }
  const pcm=({id,pcm,youtube})=>({id,pcm,youtube:youtube&&{id:youtube.id}})
  function checkRecording(a){
   const allow=refs.length+backing.length+staged.length<128&&a.pcm.length<=remaining
   return new Promise<any>((resolve,reject)=>{
    let timer
    const finish=(err?,value?)=>{
     clearTimeout(timer)
     signal.removeEventListener('abort',canceled)
     worker.onerror=worker.onmessage=worker.onmessageerror=null
     err?reject(err):resolve(value)
    }
    const canceled=()=>finish(Error('Crate search stopped.'))
    const watchdog=()=>{
     clearTimeout(timer)
     const minutes=typeof analysisDefaults==='undefined'?0:analysisDefaults.limitMinutes
     if(minutes)timer=setTimeout(()=>finish(Error('Crate comparison timed out. Change the time limit in Analysis options.')),minutes*60000)
    }
    signal.addEventListener('abort',canceled,{once:true})
    worker.onerror=worker.onmessageerror=()=>finish(Error('Crate comparison could not finish.'))
    worker.onmessage=({data})=>{
     if(!valid())return canceled()
     if(data.progress!==undefined){watchdog();return}
     if(data.error||!data.candidate)return finish(Error(data.error||'Missing comparison.'))
     finish(null,data.candidate)
    }
    watchdog()
    try{
      worker.postMessage({library:pcm(a),allow,...(first&&{target:pcm(project.target),refs:refs.map(preparedRef),placements})})
      first=false
    }catch(err){finish(err)}
   })
  }
  try{
   for await(const choice of (feed?feed(valid,signal,progress):pending) as AsyncIterable<SourceCandidate>|SourceCandidate[]){
    active()
    if(feed){stats.candidates++;progress((choice.origin==='source folder'?'Checking folder audio':'Checking source audio')+' · '+stats.candidates)}
    else progress('Searching Crates · '+(stats.checked+1)+' / '+stats.candidates)
    let a
    try{
     a=choice.open?await choice.open():choice.linked?await decodeLinkRow(choice.linked,choice.title):await decode(choice.file)
    }catch{stats.checked++;stats.unreadable++;continue}
    active()
    if((project.excluded||backing.length)&&excludedRecording(project,a)){
     choice.onChecked?.('excluded')
     stats.checked++;stats.excluded=(stats.excluded||0)+1;continue
    }
    let digest=''
    // A worker can reduce freshly matched audio for later candidates.
    // Its evolving set of matches no longer has a reusable search key.
    if(choice.origin==='source folder'&&!staged.length){
     misses??=rememberSearch(project.target.pcm,key,foreground)
     digest=await recordingContent(a.pcm)
     active()
     if(digest&&misses.has(digest)){
      stats.checked++;stats.unchanged=(stats.unchanged||0)+1
      continue
     }
    }
    const result=await checkRecording(a)
    active()
    if(typeof noteSourceUse==='function'&&['matched','unmatched','overflow'].includes(result.state))
     noteSourceUse(project.target,choice.provider||'local',{compared:1})
    choice.onChecked?.(result.state)
    if(digest&&result.state==='unmatched')misses.add(digest)
    stats.checked++
    if(result.state==='duplicate')stats.duplicates++
    if(result.state==='overflow')stats.overflow++
    if(result.state==='matched'){
     remaining-=a.pcm.length
     choice.onMatch?.(a,result.take)
     staged.push({a,credit:choice.credit,origin:choice.origin,cache:{key,pcm:a.pcm,take:result.take}})
    }
   }
   active()
   prepared=staged
  }finally{worker.terminate();URL.revokeObjectURL(workerUrl)}
 }
 // Commands have finite deadlines. A large crate can span calls. Only a
 // live trace_sources command can commit the staged matches, and only once.
 async function advance(project,valid,signal,progress,deadline,commit){
  if(done)return true
  if(!task)task=collect(project,valid,signal,progress)
  let timer
  try{
   const ms=Math.max(0,Math.min(22000,deadline-Date.now()-4000))
   await Promise.race([task,new Promise<void>(resolve=>timer=setTimeout(resolve,ms))])
  }finally{clearTimeout(timer)}
  if(!valid()||signal.aborted)throw Error('The project changed while checking Crates.')
  if(!prepared||Date.now()>=deadline-2500)return false
  if(prepared.length){
   commit(prepared)
   stats.added=prepared.length
  }
  done=true;prepared=null;pending.length=0
  const skipped=stats.unreadable+stats.overflow
  progress((feed?'Source lookup':'Crates')+' · '+stats.checked+' checked · '+stats.added+' added'+(skipped?' · '+skipped+' skipped':'')+(stats.unavailable?' · '+stats.unavailable+' unavailable':''))
  return true
 }
 return {advance,summary}
}
// Search by sound before looking up any credits. Missing names and
// unavailable web access must not prevent an independent measurement.
function newSoundSearch(search,folder:boolean){
 if(!folder)return search?newCrateSearch(search.choices,search.unavailable):undefined
 let folderFiles=0,folderUnavailable=false
 const matches=[]
 const feed:SourceFeed=async function*(valid,signal,progress){
  for(const row of search?.choices||[])yield {...row,origin:'crate'}
  for await(const row of sourceFolder.choices(null,()=>valid()&&!signal.aborted,progress,()=>{folderUnavailable=true})){
   folderFiles++
   yield {title:'Folder recording',open:row.open,origin:'source folder'}
  }
 }
 const scan=newCrateSearch([],search?.unavailable||0,feed)
 const summary=()=>({...scan.summary(),bySound:true,folderFiles,folderUnavailable,crates:!!search,matches:matches.slice()})
 async function advance(project,valid,signal,progress,deadline,commit){
  return scan.advance(project,valid,signal,progress,deadline,batch=>{
   commit(batch)
   for(const {a,origin} of batch){
    const leads=typeof titleLibrary!=='undefined'?matchedPlaylistTitles(a,titleLibrary.active()):[]
    matches.push({asset:a.id,name:a.name,from:origin,...(leads.length&&{playlistLeads:leads.map(v=>({title:v.title,page:videoPage(v)}))})})
   }
  })
 }
 return {advance,summary}
}
function attachCrateMatches(batch){
 for(const {a,cache,credit,origin} of batch){
  if(!a.source&&typeof titleLibrary!=='undefined')saveSourceVideos(p,matchedPlaylistTitles(a,titleLibrary.active()))
  if(!a.source&&origin!=='source folder')a.autoCrate=true
  linkIndex.cache.set(a,cache)
  p.refs.push(a)
  if(credit){
   const entry=p.credits?.find(c=>creditKey(c)===credit)
   if(entry&&!entry.asset)p.credits=p.credits.map(c=>c===entry?{...c,asset:a.id}:c)
  }
 }
 dirty=true
 sniffSession++;sniffRunning=false;sniffResidual=false;sniffRank=null;sniffChoice=0
 render()
}
