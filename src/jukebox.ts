// A Jukebox transfer has its own complete fingerprint, label and clock.
// Only the built-in item metadata can resolve that number into an audio
// request. Neither a user catalog, a project nor a message can add URLs.
const publicJukebox=(()=>{
 const preference='sample-sniffer-national-jukebox-v1'
 let enabled=true
 try{enabled=localStorage.getItem(preference)!=='off'}catch{}
 const byPrint=new Map(),allowed=new Map<string,{bytes:number,sha256:string}>()
 const submitted=new Map(jukeboxSignatures.records.map(row=>[row.archive.id,row]))
 const records=[...jukeboxSignatures.records]
 let nextCheck=0
 async function read(url:string,signal:AbortSignal){
  const known=allowed.get(url)
  if(!known||!enabled)throw Error('Unknown National Jukebox recording.')
  signal.throwIfAborted()
  const now=Date.now(),when=Math.max(now,nextCheck)
  nextCheck=when+7100
  if(when>now)await new Promise<void>((resolve,reject)=>{
   const cancel=()=>{clearTimeout(timer);reject(Error('Archive comparison stopped.'))}
   const timer=setTimeout(()=>{signal.removeEventListener('abort',cancel);resolve()},when-now)
   signal.addEventListener('abort',cancel,{once:true})
  })
  signal.throwIfAborted()
  if(!enabled)throw Error('Archive comparison stopped.')
  const data=await catalogRead(url,'jukebox',signal)
  if(data.size!==known.bytes)throw Error('The archive file has changed.')
  const digest=await crypto.subtle.digest('SHA-256',await data.arrayBuffer())
  if(Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')!==known.sha256)
   throw Error('The archive file has changed.')
  signal.throwIfAborted()
  return data
 }
 for(const item of jukeboxSignatures.transfers){
  const {id,date,number,label,matrix,take,file,secs,title,artist,signature,frames,bytes,sha256}=item
  if(!/^\d{1,10}$/.test(id)||!/^19(?:[01]\d|2[0-2])-\d\d-\d\d$/.test(date)||
     !/^dlc_victor_\d+_\d+_[bc]\d+_\d+$/.test(file)||!Number.isFinite(secs)||secs<=0||secs>420||
     !Number.isInteger(bytes)||bytes<=0||bytes>6e6||!/^[a-f0-9]{64}$/.test(sha256)||
     !Number.isInteger(frames)||Math.abs(secs-frames*1365/11025)>4)
   throw Error('Invalid National Jukebox entry.')
  const page='https://www.loc.gov/item/jukebox-'+id+'/'
  const url='https://tile.loc.gov/storage-services/service/mbrsrs/mbrsjukebox/'+file+'/'+file+'.mp3'
  const transfer={page,date,number,label,matrix,take,title,seconds:secs}
  const credit=submitted.get(id)
  const row={print:'jukebox-'+id,artist,title,seconds:secs,frames,signature,videos:[],
   ...(item.landmarks?{landmarks:item.landmarks}:{}),
   ...(credit?{archiveOf:credit.print,mbid:credit.mbid,acoustid:credit.acoustid}:{})}
  if(allowed.has(url)||byPrint.has(row.print))throw Error('Duplicate National Jukebox entry.')
  allowed.set(url,{bytes,sha256})
  records.push(row)
  byPrint.set(row.print,{row,print:row,transfer,url,secs})
  if(!credit)continue
  if(credit.archive.file!==file||credit.archive.matrix!==matrix||credit.archive.take!==take)
   throw Error('National Jukebox transfer mismatch.')
  for(const print of credit.alternate?[credit,credit.alternate]:[credit]){
   byPrint.set(print.print,{row:credit,print,transfer,url,secs})
  }
 }
 const pack={...jukeboxSignatures,records}
 function identify(row){
  const entry=byPrint.get(row.print)
  if(enabled&&entry&&entry.row.acoustid===row.acoustid&&entry.row.mbid===row.mbid&&
   entry.print.signature===row.signature&&entry.print.seconds===row.seconds&&entry.print.frames===row.frames)
   return entry.transfer
 }
 // Dates, titles and matrix numbers can link catalog records but cannot
 // establish that two transfers share a clock. Keep their timings separate.
 function combine(candidates){
  const full=new Map(candidates.filter(c=>c.archiveFingerprint).map(c=>[c.transfer.page,c]))
  if(!full.size)return candidates
  const results=[]
  for(const c of candidates){
   if(c.archiveFingerprint)continue
   const archive=full.get(c.transfer?.page)
   if(!archive){results.push(c);continue}
   full.delete(c.transfer.page)
   const overlap=(a,b)=>Math.min(a.end,b.end)-Math.max(a.start,b.start)
   const cues=c.cues.map(h=>({...h}))
   for(const cue of archive.cues){
    const same=cues.filter(h=>!h.archiveObservation&&!h.archiveClock&&h.reverse===cue.reverse&&
     overlap(h,cue)>.45*Math.min(h.end-h.start,cue.end-cue.start))
     .sort((a,b)=>overlap(b,cue)-overlap(a,cue))[0]
    if(same)same.archiveObservation=cue
    else cues.push(cue)
   }
   results.push({...c,archiveFingerprint:archive.archiveFingerprint,cues:cues.sort((a,b)=>a.start-b.start),
    possibleSameRecording:c.possibleSameRecording||archive.possibleSameRecording})
  }
  return results.concat([...full.values()]).sort((a,b)=>Number(a.possibleSameRecording)-Number(b.possibleSameRecording)||
   a.cues[0].start-b.cues[0].start)
 }
 function pending(project,report,previous=new Set<string>()){
  const work=new Map()
  if(!enabled||report?.status!=='complete')return []
  const loaded=new Set([project.target,...project.refs,...(project.backing||[])].map(a=>a.source?.page))
  for(const hit of report.candidates){
   const item=byPrint.get(hit.print)
   if(!item||hit.possibleSameRecording||!hit.cues.length||item.row.mbid!==hit.mbid||item.row.acoustid!==hit.acoustid||
      item.transfer.page!==hit.transfer?.page)continue
   const page=item.transfer.page
   // An entire-studio unload leaves only the source identity. Skip the
   // transfer here, before fetching audio or offering it for review.
   if(!previous.has(page)&&!loaded.has(page)&&!project.excluded?.has('page:'+page))work.set(page,item)
  }
  return Array.from(work.values())
 }
 function set(value:boolean){
  enabled=value
  try{localStorage.setItem(preference,value?'on':'off');return true}catch{return false}
 }
 return {pack,combine,get enabled(){return enabled},get count(){return allowed.size},
  set,identify,pending,read,allows:(url:string)=>allowed.has(url)}
})()

// Explicit verification and Astra both use the ordinary waveform matcher.
// A fingerprint alone never creates a reference or a Trace connection.
function archiveReview(allowArchive=true){
 const seen=new Set<string>(),checked=[]
 const reduced=new WeakSet<Float32Array>()
 let active=null,next=null,baseline=null,problem=''
 const summary=()=>({finished:!active,attempted:seen.size,results:[...checked],...(problem&&{layerCheck:problem})})
 async function advance(project,report,valid,signal,progress,deadline,commit){
  if(!active){
   if(report?.searched&&project.refs.length&&!await waitForPhaseSources(project,signal,progress,deadline))return false
   if(!valid()||signal.aborted)throw Error('The project changed during the source comparison.')
   const batch=allowArchive?publicJukebox.pending(project,report,seen):[]
   const sources=report?.searched?knownPhaseSources(project):[]
   if(!batch.length&&!sources.some(({a})=>!reduced.has(a.pcm)))return true
   baseline=report;next=null
   const feed:SourceFeed=async function*(live,abort,update){
    // Process each file through the same waveform matcher, including
    // those first identified beneath another recording.
    async function* compare(items){
     for(const item of items){
      if(!live()||abort.aborted||!publicJukebox.enabled)throw Error('Archive comparison stopped.')
      const {transfer,url,row,secs:duration}=item
      const title=row.artist+' — '+transfer.title
      const stat={page:transfer.page,recording:row.mbid||row.print,title,status:'waiting'}
      checked.push(stat);seen.add(transfer.page)
      yield {title,provider:'jukebox',open:async()=>{
       update('Library of Congress · '+seen.size+' · '+transfer.title)
       const check=()=>{if(!live()||abort.aborted||!publicJukebox.enabled)throw Error('Archive comparison stopped.')}
       stat.status='unavailable'
       const bytes=await publicJukebox.read(url,abort)
       check()
       const a=await decode(new File([bytes],'recording.mp3',{type:'audio/mpeg'}))
       check()
       if(!a.pcm.length||Math.abs(secs(a)-duration)>3)throw Error('Archive transfer duration changed.')
       a.source={page:transfer.page,license:'Public domain · Citizen DJ Project, Library of Congress, National Jukebox'}
       a.name=title
       stat.status='decoded'
       return a
      },onMatch:(a,take)=>{
       reduced.add(a.pcm)
       if(take?.tracks?.length)sources.push({a,tracks:take.tracks})
      },onChecked:state=>{stat.status=state}}
     }
    }
    yield* compare(batch)
    if(!sources.length||!live()||abort.aborted)return
    for(const {a} of sources)reduced.add(a.pcm)
    // Each deeper pass needs another distinct measured recording in
    // the same blocks. Recheck every lead against the original mix.
    for(let depth=1;depth<=sources.length&&live()&&!abort.aborted;depth++){
     let more
     try{
      more=await checkUnderSources(project.target,next||report,sources,abort,update,null,depth)
     }catch(error){
      abort.throwIfAborted()
      problem=error.message||'Quieter layers could not be checked.'
      update('Layer check unavailable · '+problem)
     }
     if(!more||trackClues.get(project.target.pcm)?.catalog!==report)break
     next=more
     if(allowArchive&&live()&&!abort.aborted)yield* compare(publicJukebox.pending(project,next,seen))
    }
   }
   active=newCrateSearch([],0,feed)
  }
  const ready=await active.advance(project,valid,signal,progress,deadline,commit)
  if(ready){
   const state=trackClues.get(project.target.pcm)
   if(next&&state?.catalog===baseline&&valid()&&!signal.aborted){
    state.catalog=next
    mapProgress()
   }
   active=null;next=null;baseline=null
  }
  return ready
 }
 return {advance,summary}
}

function archiveAction(report){
 if(report.selection)return ''
 const list=publicJukebox.pending(p,report)
 if(!list.length)return ''
 return '<div class="archiveAction"><div><strong>'+list.length+
  (list.length===1?' Library of Congress recording':' Library of Congress recordings')+'</strong><small>Only waveform matches enter Trace.</small></div>'+
  '<button type="button" class="btn compact" id="checkArchive"'+(linkBlocked()||studioBridge.active?' disabled':'')+'>Verify audio</button></div>'
}
async function checkPublicTransfers(target){
 if(linkBlocked()||studioBridge.active||p.target!==target)return
 const project=p,report=trackClues.get(target.pcm)?.catalog
 const work=publicJukebox.pending(project,report)
 if(!work.length)return notify('No additional transfers to check.')
 const review=archiveReview(),session=new AbortController()
 openDialog('Compare archive audio','<section class="sourceFolder" id="archiveReview"><div class="folderState">'+svg('AudioLines',23)+
  '<div><strong>Library of Congress</strong><small id="archiveStatus" role="status">Checking recordings…</small></div></div>'+
  '<p id="archiveNote">Stop to keep the current references.</p>'+
  '<div class="dialogActions"><button type="button" class="btn" id="archiveStop">Stop</button></div></section>')
 const view=$('archiveReview'),line=$('archiveStatus'),button=$('archiveStop')
 const valid=()=>view.isConnected&&dialog.open&&project===p&&p.target===target&&!linkBlocked()&&!studioBridge.active&&!session.signal.aborted
 const close=()=>{if(!view.isConnected||!dialog.open)session.abort()}
 dialog.addEventListener('close',close)
 button.onclick=()=>{session.abort();dialog.close()}
 try{
  let staged=[]
  while(!await review.advance(project,report,valid,session.signal,s=>{if(valid())line.textContent=s},
     Date.now()+28000,batch=>{staged=batch}))if(!valid())return
  if(!valid())return
  const results=review.summary().results
  const unavailable=results.filter(r=>r.status==='unavailable').length
  if(staged.length)attachCrateMatches(staged)
  syncWorkspaceControls()
  line.textContent=(results.length-unavailable)+' of '+results.length+' read · '+staged.length+' added to Trace'
  $('archiveNote').textContent=[staged.length?'Listen to the aligned passages in Trace.':'No new sources attached.',
   unavailable?unavailable+' unavailable. Retry from Evidence.':'',
   review.summary().layerCheck||'',
   results.length-unavailable>staged.length?'Duplicate, excluded, oversized or unmatched recordings stay out of the project.':''].filter(Boolean).join(' ')
  button.textContent='Done'
  if(project.refs.length){
   const trace=document.createElement('button')
   trace.className='btn primary';trace.textContent='View Trace';trace.id='archiveTrace'
   trace.onclick=()=>{dialog.close();openStudioTrace()}
   button.before(trace)
  }
 }catch(e){
  if(valid()){line.textContent='Archive comparison interrupted.';$('archiveNote').textContent=e.message;button.textContent='Close'}
 }finally{dialog.removeEventListener('close',close);session.abort()}
}
