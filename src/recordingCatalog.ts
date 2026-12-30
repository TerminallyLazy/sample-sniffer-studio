// The collection determines which catalog signatures are in scope.
// Fingerprinting and alignment receive neither these labels nor any file paths.
type PrintID=number|string
type RecordingSignature={
 artist:string,title:string,print:PrintID,mbid?:string,acoustid?:string,archiveOf?:number,
 seconds:number,frames:number,videos:string[],related?:string[],signature:string,landmarks?:string,
 contributor?:{name:string,video:string,version:TransferVersion}
 edition?:{id:string,title:string,year:number}
 submission?:{date:string,meta:number,track:number,fingerprintDate?:string}
 alternate?:{print:number,seconds:number,frames:number,signature:string,lag:number,difference:number,margin:number}
 alternateOf?:number,lag?:number
}
type FingerprintPack={format:string,name:string,date:string,records:RecordingSignature[]}
const signatureDuration=(record:RecordingSignature)=>Math.min(record.seconds,record.frames*1365/11025)
const partialSignature=(record:RecordingSignature)=>signatureDuration(record)+4<record.seconds
const sameSignatureData=(a,b)=>a.signature===b.signature&&a.frames===b.frames&&a.seconds===b.seconds&&a.landmarks===b.landmarks
function signaturePage(record:{print:PrintID,contributor?:{video:string}}){
 if(record.contributor)return 'https://www.youtube.com/watch?v='+record.contributor.video
 if(typeof record.print==='number')return 'https://acoustid.org/fingerprint/'+record.print
 return typeof publicJukebox==='undefined'?'':publicJukebox.identify(record)?.page||''
}
const signatureLicense='https://creativecommons.org/licenses/by-sa/3.0/'
const signatureSource='https://acoustid.org/database'
function readSignaturePack(input):FingerprintPack{
 const fail=()=>{throw Error('Choose an AcoustID catalog in the Sample Sniffer JSON format.')}
 const text=(value,max)=>typeof value==='string'&&value.trim()&&value.length<=max&&!/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(value)
 const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value)
 if(input?.format!=='studio-prints-1'||!text(input.name,100)||!Array.isArray(input.records)||!input.records.length||
    input.records.length>6000||input.license!==signatureLicense||input.data!==signatureSource)fail()
 const day=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&
    Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value
 const keys=new Set()
 let sum=0
 const records=input.records.map(row=>{
  if(!row||!text(row.artist,240)||!text(row.title,320)||(row.mbid!==undefined&&!uuid(row.mbid))||!uuid(row.acoustid)||
     !Number.isSafeInteger(row.print)||row.print<=0||keys.has(row.print)||!Number.isInteger(row.seconds)||
     row.seconds<1||row.seconds>86400||!Number.isInteger(row.frames)||row.frames<11||
     row.frames>65535||row.frames*1365/11025>row.seconds+1||!Array.isArray(row.videos)||
     row.videos.length>128||row.videos.some(v=>typeof v!=='string'||!/^[-\w]{11}$/.test(v)))fail()
  if(row.related!==undefined&&(!Array.isArray(row.related)||!row.related.length||row.related.length>128||
     row.related.some(v=>typeof v!=='string'||!/^[-\w]{11}$/.test(v)||row.videos.includes(v))))fail()
  sum+=row.frames
  if(sum>6000000)throw Error('Use a smaller fingerprint catalog.')
  expandSignature(row.signature,row.frames)
  keys.add(row.print)
  const {artist,title,mbid,acoustid,print,seconds,frames,videos,signature}=row
  let alternate
  if(row.alternate!==undefined){
   const second=row.alternate
   if(!second||!Number.isSafeInteger(second.print)||second.print<=0||keys.has(second.print)||
     !Number.isInteger(second.seconds)||second.seconds<1||second.seconds>86400||!signatureDurationFits(seconds,second.seconds)||
     !Number.isInteger(second.frames)||second.frames<64||second.frames>65535||
     second.frames*1365/11025>second.seconds+1)fail()
   sum+=second.frames
   if(sum>6000000)throw Error('Use a smaller fingerprint catalog.')
   const agreement=signatureAgreement(row,second)
   if(!agreement)fail()
   keys.add(second.print)
   // Recompute the timing offset even for a catalog exported by Studio.
   // An imported label or prefilled score is never a second observation.
   alternate={print:second.print,seconds:second.seconds,frames:second.frames,signature:second.signature,...agreement}
  }
  let edition,submission
  // A public AcoustID submission can exist for a 45 with no MusicBrainz
  // credit. Keep its provenance and never synthesize a recording ID.
  if(row.submission!==undefined){
   const x=row.submission
   if(!x||!Number.isSafeInteger(x.track)||x.track<=0||!Number.isSafeInteger(x.meta)||x.meta<=0||
      !day(x.date)||(x.fingerprintDate!==undefined&&!day(x.fingerprintDate)))fail()
   submission={date:x.date,track:x.track,meta:x.meta,...(x.fingerprintDate?{fingerprintDate:x.fingerprintDate}:{})}
  }
  if(!mbid&&!submission)fail()
  if(row.edition!==undefined){
   const x=row.edition
   if(!mbid||!uuid(x?.id)||!text(x.title,320)||!Number.isInteger(x.year)||x.year<1877||x.year>9999)fail()
   edition={id:x.id,title:x.title,year:x.year}
  }
  return {artist,title,mbid,acoustid,print,seconds,frames,videos,signature,...(alternate?{alternate}:{}),...(row.related?{related:row.related.slice()}:{}),...(edition?{edition}:{}),...(submission?{submission}:{})}
 })
 return {format:input.format,name:input.name.trim(),date:/^\d{4}-\d{2}-\d{2}$/.test(input.date)?input.date:'',records}
}
// A catalog can overlap a previous import or a public lookup. Keep the
// first measurement for an ID, and accept aliases only for that same data.
// Resolve pairs before applying the playlist filter so a standalone copy of
// print B can't split one source into two leads or evade self-exclusion.
function mergeSignaturePacks(packs:FingerprintPack[],index=null){
 const unique=new Map<PrintID,RecordingSignature>(),independent=new Set<PrintID>()
 for(const pack of packs)for(const item of pack.records){
  const known=unique.get(item.print)
  if(known){
   if(known.acoustid!==item.acoustid||!sameSignatureData(known,item))continue
   if(!known.alternate&&item.alternate)known.alternate=item.alternate
   for(const id of item.videos)if(!known.videos.includes(id))known.videos.push(id)
   if(item.related)known.related=[...new Set([...(known.related||[]),...item.related])]
  }else unique.set(item.print,{...item,videos:item.videos.slice(),related:item.related?.slice()})
  if(!item.videos.length&&!item.related?.length)independent.add(item.print)
 }
 const paired=new Set<number>(),prints=new Set(unique.keys())
 for(const item of unique.values()){
  const other=item.alternate
  if(!other)continue
  const standalone=unique.get(other.print)
  if(paired.has(other.print)||standalone&&(standalone.acoustid!==item.acoustid||!sameSignatureData(standalone,other))){
   delete item.alternate
   continue
  }
  paired.add(item.print);paired.add(other.print)
  prints.add(other.print)
  if(!standalone)continue
  unique.delete(other.print)
  if(independent.has(other.print))independent.add(item.print)
  const related=new Set([...(item.related||[]),...(standalone.related||[])])
  for(const id of standalone.videos)if(!item.videos.includes(id)){
   const seconds=index?.videos.get(id)?.row.seconds
   if(seconds&&signatureDurationFits(seconds,item.seconds))item.videos.push(id)
   else related.add(id)
  }
  const rest=[...related].filter(id=>!item.videos.includes(id))
  if(rest.length)item.related=rest
  else delete item.related
 }
 return {unique,independent,prints}
}
function selectSignatures(index,packs:FingerprintPack[],targetVideo=''){
 const {unique,independent}=mergeSignaturePacks(packs,index)
 const videos=new Map<string,RecordingSignature>(),related=new Map<string,RecordingSignature>()
 const transfers=new Map<string,RecordingSignature>()
 const names=new Map<string,RecordingSignature[]>(),assigned=new Set<string>()
 // Keep explicit, reviewed playlist associations first. A new upload may
 // reuse an existing recording only with an unambiguous artist, title and
 // duration match. It still provides no evidence of what the target contains.
 // A contributor ID is explicit. It cannot expand to another upload by
 // name, or prevent a separate public measurement from being considered.
 for(const item of unique.values())if(!item.contributor)for(const id of item.videos)assigned.add(id)
 for(const item of unique.values()){
  if(!item.videos.length||item.contributor)continue
  const key=catalogName(item.artist)+'\n'+catalogName(item.title)
  if(!names.has(key))names.set(key,[])
  names.get(key).push(item)
 }
 for(const [id,{row}] of index.videos){
  if(assigned.has(id)||!row.seconds||!names.size)continue
  const possible=new Set<RecordingSignature>()
  for(const key of catalogKeys(row))for(const stamp of names.get(key)||[])
   if(signatureDurationFits(row.seconds,stamp.seconds))possible.add(stamp)
  if(possible.size===1)for(const stamp of possible)stamp.videos.push(id)
 }
 const self=new Set<string>(),selfPrints=new Set<string>(),excluded=new Set<string>()
 // The current upload is also hidden from title searches when it has no fingerprint.
 if(targetVideo&&index.videos.has(targetVideo))excluded.add(targetVideo)
 if(targetVideo)for(const item of unique.values())if(item.videos.includes(targetVideo)||item.related?.includes(targetVideo)){
  selfPrints.add(item.signature)
  if(item.alternate)selfPrints.add(item.alternate.signature)
  if(item.acoustid)self.add(item.acoustid)
  if(item.mbid)self.add(item.mbid)
 }
 let additional=0
 const rows:RecordingSignature[]=[]
 const priority=(row:RecordingSignature)=>partialSignature(row)?0:row.contributor?.version==='upload'?3:row.contributor?1:2
 for(const item of unique.values()){
  const links=item.videos.filter(v=>index.videos.has(v))
  const others=item.related?.filter(v=>index.videos.has(v)&&!links.includes(v))||[]
  if(selfPrints.has(item.signature)||(item.alternate&&selfPrints.has(item.alternate.signature))||
     (item.acoustid&&self.has(item.acoustid))||(item.mbid&&self.has(item.mbid))){
   for(const id of [...links,...others])excluded.add(id)
   continue
  }
  if(!links.length&&!others.length&&!independent.has(item.print))continue
  // Duration agreement governs whether we can even suggest a position
  // on the video. A contributor label never establishes synchronization.
  if(item.contributor&&links.length){
   const duration=index.videos.get(links[0]).row.seconds
   const fits=item.contributor.version==='upload'?Number.isFinite(duration)&&Math.abs(duration-item.seconds)<=2:
    signatureDurationFits(item.seconds,duration)
   if(!fits)others.push(links.pop())
  }
  if(!links.length&&!others.length&&!item.archiveOf)additional++
  const entry={...item,videos:links,related:others}
  rows.push(entry)
  if(entry.contributor)transfers.set(entry.contributor.video,entry)
  for(const id of links)if(!videos.has(id)||priority(entry)>priority(videos.get(id)))videos.set(id,entry)
  for(const id of others)if(!related.has(id)||partialSignature(related.get(id))&&!partialSignature(entry))related.set(id,entry)
 }
 // An upload can gain a closer transfer later. Still search the alternate
 // edition, but the playlist should count this video once at the best tier.
 for(const id of related.keys())if(videos.has(id))related.delete(id)
 for(const id of excluded)if(videos.has(id)||related.has(id))excluded.delete(id)
 // Include alternate measurements only after excluding the current song
 // and resolving playlist aliases. The playlist still counts each video once.
 const primary=rows.length
 const archivePrints=rows.filter(r=>typeof r.print==='string'&&!r.contributor).length
 const transferPrints=transfers.size,uploadPrints=rows.filter(r=>r.contributor?.version==='upload').length
 const transferLandmarks=rows.filter(r=>r.landmarks&&r.contributor).length
 const archiveLandmarks=rows.filter(r=>r.landmarks&&!r.contributor&&typeof r.print==='string').length
 const landmarkPrints=transferLandmarks+archiveLandmarks
 const seen=new Set(rows.map(row=>row.print))
 for(const row of rows.slice()){
  const other=row.alternate
  if(!other||seen.has(other.print))continue
  seen.add(other.print)
  const links=row.videos.filter(v=>signatureDurationFits(index.videos.get(v).row.seconds,other.seconds))
  const unlinked=row.videos.filter(v=>!links.includes(v))
  const {alternate,...base}=row
  rows.push({...base,print:other.print,seconds:other.seconds,frames:other.frames,signature:other.signature,
   alternateOf:row.print,lag:other.lag,videos:links,related:[...(row.related||[]),...unlinked]})
 }
 const coveredVideos=videos.size+related.size
 return {rows,videos,related,transfers,self,excluded,coverage:{...(archivePrints?{archivePrints}:{}),...(transferPrints?{transferPrints,uploadPrints}:{}),
  ...(landmarkPrints?{landmarkPrints,transferLandmarks,archiveLandmarks}:{}),
  videos:index.videos.size,coveredVideos,similarLength:videos.size,differentLength:related.size,
  titlesOnly:index.videos.size-coveredVideos-excluded.size,excludedVideos:excluded.size,available:rows.length,alternatePrints:rows.length-primary,
  partial:rows.filter(partialSignature).length,independent:additional,signatureSeconds:Math.round(rows.reduce((total,row)=>total+signatureDuration(row),0))}}
}

// Reuse both positive and negative comparisons. The public number alone
// is insufficient, since a replacement pack can reuse the number. Rebuild
// all labels and links from the current selection on every update.
function recordingPlan(rows,previous){
 const fresh=[],placements=[],kept=[]
 const freshPeaks=new Set<number>()
 let reused=0,landmarkReused=0
 for(const [id,row] of rows.entries()){
  const prior=previous?.get(row.print)
  if(prior&&sameSignatureData(prior,row)&&prior.acoustid===row.acoustid){
   if(prior.hit)kept.push({...prior.hit,id})
   if(prior.landmarkChecked)landmarkReused++
   reused++
  }else{
   placements.push(id);fresh.push(row)
   if(row.landmarks)freshPeaks.add(id)
  }
 }
 const removed=(previous?.size||0)-reused
 function combine(result){
  const groups=kept.concat(result.groups.map(hit=>({...hit,id:placements[hit.id]})))
   .sort((a,b)=>Number(a.possibleSameRecording)-Number(b.possibleSameRecording)||a.cues[0].start-b.cues[0].start||a.id-b.id)
  const updated=new Map()
  if(result.searched===fresh.length){
   const byId=new Map(groups.map(hit=>[hit.id,hit]))
   // An unavailable peak pass must be retried. Keep completed baseline
   // comparisons for all other rows, including previous peak checks.
   for(const [id,{print,signature,seconds,frames,acoustid,landmarks}] of rows.entries()){
    if(result.landmarkProblem&&freshPeaks.has(id))continue
    // A short query can finish without any eligible peak windows. Keep
    // that zero on replay instead of counting every available descriptor.
    const landmarkChecked=landmarks&&(freshPeaks.has(id)?result.landmarkSearched===freshPeaks.size:previous?.get(print)?.landmarkChecked)
    updated.set(print,{signature,seconds,frames,acoustid,landmarks,landmarkChecked,hit:byId.get(id)})
   }
  }
  const identity=({id})=>rows[id].alternateOf||rows[id].archiveOf||rows[id].print
  const newLeads=new Set(groups.map(identity)).size-new Set(kept.map(identity)).size
  const landmarkSearched=landmarkReused+(result.landmarkSearched||0)
  return {updated,groups,landmarkSearched,work:{compared:result.searched,reused,removed,newLeads}}
 }
 return {fresh,reused,removed,combine}
}


// Peak matches may depend on another recording at the same instant.
// When a peak-capable file changes, check that cohort together again.
// Otherwise a new foreground could hide a previous miss, or a removed
// foreground could leave a stale masked alignment in the saved results.
// Existing Chromaprint-only measurements stay reusable throughout.
function planOverlappingSounds(rows,previous){
 if(!previous?.size)return recordingPlan(rows,previous)
 const same=(r,p)=>p&&sameSignatureData(r,p)&&r.acoustid===p.acoustid
 const peaks=rows.filter(r=>r.landmarks)
 const intact=peaks.filter(r=>same(r,previous.get(r.print)))
 if(!intact.length||intact.length===peaks.length&&intact.length===[...previous.values()].filter(p=>p.landmarks).length)
  return recordingPlan(rows,previous)
 const checks=new Map(previous)
 for(const r of intact)checks.delete(r.print)
 const plan=recordingPlan(rows,checks)
 return {...plan,rechecked:intact.length,combine(result){
  const next=plan.combine(result)
  const seen=new Set(next.groups.map(({id})=>rows[id].alternateOf||rows[id].archiveOf||rows[id].print))
  const before=new Set(rows.filter(r=>same(r,previous.get(r.print))&&previous.get(r.print).hit).map(r=>r.alternateOf||r.archiveOf||r.print))
  next.work={...next.work,rechecked:intact.length,newLeads:[...seen].filter(id=>!before.has(id)).length}
  return next
 }}
}

// Two impressions of the same record can start a little apart. Check each
// observation on its own source clock and on the shared target clock. The
// result is evidence about one passage, never a second sampled recording.
function groupRecordingHits(groups,rows){
 const hits=new Map<PrintID,any>()
 for(const result of groups){
  const row=rows[result.id],key=row.alternateOf||row.print
  if(!hits.has(key))hits.set(key,{})
  hits.get(key)[row.alternateOf?'second':'first']=result
 }
 const overlap=(a,b)=>Math.min(a.end,b.end)-Math.max(a.start,b.start)
 const at=(c,t)=>c.reverse?c.sourceEnd-(t-c.start)*c.rate:c.sourceStart+(t-c.start)*c.rate
 const agrees=(a,b,shift)=>{
  if(a.reverse!==b.reverse||Math.abs(a.pitch-b.pitch)>.55||Math.abs(a.rate/b.rate-1)>.035)return false
  if(overlap(a,b)<Math.max(.5,.6*Math.min(a.end-a.start,b.end-b.start)))return false
  return [Math.max(a.start,b.start),Math.min(a.end,b.end)].every(t=>Math.abs(at(b,t)-at(a,t)-shift)<.32)
 }
 const results=[]
 for(const {first,second} of hits.values()){
  if(!first||!second){results.push(first||second);continue}
  const alt=rows[second.id],offset=alt.lag*1365/11025
  const cues=first.cues.map(cue=>{
   const match=second.cues.filter(other=>agrees(cue,other,offset)).sort((a,b)=>overlap(cue,b)-overlap(cue,a))[0]
   if(!match)return cue
   const from=Math.max(cue.start,match.start),to=Math.min(cue.end,match.end)
   return {...cue,agreement:{from,to,observation:match}}
  })
  for(const other of second.cues){
   // Preserve genuinely different occurrences on the second clock. Two
   // conflicting alignments at the same instant do not count as agreement.
   if(!first.cues.some(c=>overlap(c,other)>.45*Math.min(c.end-c.start,other.end-other.start)))
    cues.push({...other,secondary:true})
  }
  const detail={print:alt.print,page:signaturePage(alt),seconds:alt.seconds,
   fingerprintSeconds:+signatureDuration(alt).toFixed(2),offset:+offset.toFixed(3)}
  results.push({...first,possibleSameRecording:first.possibleSameRecording||second.possibleSameRecording,
   second:detail,cues:cues.sort((a,b)=>a.start-b.start)})
 }
 return results.sort((a,b)=>Number(a.possibleSameRecording)-Number(b.possibleSameRecording)||a.cues[0].start-b.cues[0].start||a.id-b.id)
}

// Place a selection on the original song clock. The fingerprint and its
// optional second transfer each keep their own source clock. A selection
// is too short to establish that two entire recordings correspond.
function placeSelection(report,start:number,end:number){
 const time=t=>Math.max(start,Math.min(end,Math.round((t+start)*1000)/1000))
 const move=cue=>({...cue,start:time(cue.start),end:time(cue.end),
  ...(cue.archiveObservation?{archiveObservation:move(cue.archiveObservation)}:{}),
  ...(cue.alternateTiming?{alternateTiming:move(cue.alternateTiming)}:{})})
 const candidates=report.candidates.map(c=>({...c,possibleSameRecording:false,cues:c.cues.map(cue=>{
  const pair=cue.agreement
  return !pair?move(cue):{...move(cue),agreement:{
   from:time(pair.from),to:time(pair.to),observation:move(pair.observation)}}
 })}))
 return {...report,selection:{start,end},candidates}
}

// Window checks are extra evidence for the current investigation. Keep
// the baseline groups intact. A short observation may add a placement
// but cannot displace a stronger whole-song result or duplicate a repeat.
function sharedPeakContext(rows,matches){
 if(!matches.some(m=>m.cues.some(c=>c.maskedPeaks||c.alternateTiming?.maskedPeaks)))return
 // Keep this only in the private window cache. A descriptor from another
 // recording can affect the masking step, but never leaves the browser.
 return rows.filter(r=>r.landmarks).map(r=>({print:r.print,landmarks:r.landmarks}))
}
function combineWindowChecks(rows,baseline,windows,seconds){
 const ids=new Map(rows.map((r,id)=>[r.print,id]))
 const groups=new Map<number,any>()
 for(const hit of baseline)groups.set(hit.id,{...hit,cues:hit.cues.slice()})
 for(const win of windows){
  const validMask=!win.peakContext||win.peakContext.every(({print,landmarks})=>rows[ids.get(print)]?.landmarks===landmarks)
  for(const item of win.matches){
   const id=ids.get(item.print),row=rows[id]
   if(!row||!sameSignatureData(row,item)||row.acoustid!==item.acoustid)continue
   const hit=groups.get(id)||{id,cues:[],possibleSameRecording:false}
   for(let cue of item.cues){
    if(!validMask){
     if(cue.maskedPeaks)continue
     if(cue.alternateTiming?.maskedPeaks){const {alternateTiming,...primary}=cue;cue=primary}
    }
    // Do not grow the edges of a long alignment through partial checks.
    if(hit.cues.some(c=>Math.min(c.end,cue.end)-Math.max(c.start,cue.start)>.05))continue
    hit.cues.push(win.under?{...cue,layer:'under',...(win.depth>1&&{reducedLayers:win.depth})}:{...cue,window:{start:win.start,end:win.end}})
   }
   if(!hit.cues.length)continue
   hit.cues.sort((a,b)=>a.start-b.start)
   hit.possibleSameRecording=hit.possibleSameRecording||longRecordingAlignment(hit.cues,seconds,row.seconds)
   groups.set(id,hit)
  }
 }
 return [...groups.values()]
}

const soundCatalog=(()=>{
 const extra=new Map<string,FingerprintPack>()
 const lookups=new Map<string,{lookup:string,checked:number,status?:string,record?:RecordingSignature}>()
 const prefix='\u0001lookup/'
 let cache=new WeakMap(),epoch=0,saved=true
 function update(){cache=new WeakMap();epoch++}
 async function local(name:string,value?:any){
  const db=await new Promise<IDBDatabase>((resolve,reject)=>{
   const request=indexedDB.open('sniffer-print-packs',1)
   request.onupgradeneeded=()=>request.result.createObjectStore('packs')
   request.onsuccess=()=>resolve(request.result)
   request.onerror=()=>reject(request.error)
  })
  try{
   return await new Promise<any[]>((resolve,reject)=>{
    const tx=db.transaction('packs',name?'readwrite':'readonly'),store=tx.objectStore('packs')
    const op=name===prefix?store.delete(IDBKeyRange.bound(prefix,prefix+'\uffff')):
     name?(value?store.put(value,name):store.delete(name)):store.getAll()
    tx.oncomplete=()=>resolve(op.result)
    tx.onabort=()=>reject(tx.error)
   })
  }finally{db.close()}
 }
 const publicRecord=(id:string,record:any)=>{
  const directory=id.startsWith('mb:')
  if(!record||record.related||(directory?record.videos?.length!==0||!record.mbid||id!=='mb:'+record.mbid:
    record.videos?.length!==1||record.videos[0]!==id))throw Error('Unexpected fingerprint association.')
  return readSignaturePack({...builtInSignatures,records:[record]}).records[0]
 }
 function addedCatalog(data,stored=false):FingerprintPack{
  const pack=data?.format==='studio-transfers-1'?readTransferPack(data):
   readSignaturePack(stored?{...data,license:signatureLicense,data:signatureSource}:data)
  if(extra.has(pack.name))throw Error('That catalog is already loaded. Remove it before adding a new edition.')
  if(pack.format==='studio-transfers-1'){
   const ids=new Set(pack.records.map(row=>row.print)),measurements=new Set(pack.records.map(row=>row.signature))
   for(const other of extra.values())if(other.format==='studio-transfers-1')for(const row of other.records)
    if(ids.has(row.print)||measurements.has(row.signature))
     throw Error('A video or fingerprint already appears in another contributor catalog. Remove the overlap before importing.')
  }
  return pack
 }
 const ready=local('').then(records=>{
  for(const item of records){
   try{
    if(item.lookup){
     const {lookup,checked,record}=item
     if(!/^(?:[\w-]{11}|mb:[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})$/.test(lookup)||!Number.isSafeInteger(checked))continue
     lookups.set(lookup,{lookup,checked,status:item.status,record:record?publicRecord(lookup,record):undefined})
     continue
    }
    const pack=addedCatalog(item,true)
    extra.set(pack.name,pack)
   }catch{saved=false}
  }
  update()
 }).catch(()=>{saved=false})
 function discovered(){
  const records=Array.from(lookups.values()).flatMap(x=>x.record?[x.record]:[])
  const {gaps,...source}=builtInSignatures
  return {...source,name:'Recording lookups',date:new Date().toISOString().slice(0,10),records}
 }
 const packs=(incoming?:FingerprintPack)=>[builtInSignatures,...(typeof publicJukebox!=='undefined'&&publicJukebox.enabled?[publicJukebox.pack]:[]),...extra.values(),...(incoming?[incoming]:[]),discovered()]
 const select=(index=titleLibrary.active(),video='')=>{
  let result=cache.get(index)
  if(!result||result.video!==video){
   result={index,video,epoch,...selectSignatures(index,packs(),video)}
   cache.set(index,result)
  }
  return result
 }
 const frameCount=r=>r.frames+(r.alternate?.frames||0)
 const capacity=()=>packs().reduce((n,p)=>p.records.reduce((s,r)=>s+frameCount(r),n),0)
 async function remember(id:string,result){
  if(!['found','no-recording','ambiguous','no-print'].includes(result?.status))throw Error('Could not read the catalog result.')
  const record=result.status==='found'?publicRecord(id,result.record):undefined
  if(record){
   const known=packs().flatMap(p=>p.records).find(r=>r.print===record.print)
   if(known&&(known.acoustid!==record.acoustid||!sameSignatureData(known,record)))
    throw Error('The catalog reports conflicting fingerprints. No new measurement was added.')
  }
  if(record&&capacity()+frameCount(record)>8000000)throw Error('Remove another added catalog before continuing.')
  const value={lookup:id,checked:Date.now(),status:result.status,record}
  lookups.set(id,value)
  if(record)update()
  try{await local(prefix+id,value)}catch{saved=false}
  return !!record
 }
 async function clearLookups(){
  lookups.clear();update()
  try{await local(prefix)}catch{saved=false}
 }
 function recentlyChecked(id:string){
  const item=lookups.get(id)
  return !!item&&(!!item.record||Date.now()-item.checked<14*86400000)
 }
 function gap(id:string){
  const code=lookups.get(id)?.status||builtInSignatures.gaps?.[id]
  if(code==='no-recording')return 'No confident recording ID'
  if(code==='no-print')return 'No matching fingerprint'
  if(code==='no-version'||code==='timing')return 'No close duration match'
  if(code==='ambiguous')return 'Multiple possible versions'
  return ''
 }
 function exportFound(){
  const pack=discovered(),found=new Map<number,RecordingSignature>()
  for(const item of pack.records){
   const known=found.get(item.print)
   if(!known)found.set(item.print,{...item,videos:item.videos.slice()})
   else if(!item.videos.length)known.videos=[]
   else if(known.videos.length&&!known.videos.includes(item.videos[0]))known.videos.push(item.videos[0])
  }
  return {...pack,records:Array.from(found.values())}
 }
 async function add(file:File){
  if(file.size>28*1024*1024)throw Error('Choose a JSON catalog under 28 MB.')
  const text=await file.text()
  let data
  try{data=JSON.parse(text)}catch{throw Error('Choose a valid JSON catalog.')}
  await ready
  const pack=addedCatalog(data)
  const seen=mergeSignaturePacks(packs()).prints
  const expanded=mergeSignaturePacks(packs(pack)).prints
  const added=[...expanded].filter(id=>!seen.has(id)).length
  if(!added)throw Error('This catalog adds no new fingerprints. Each entry can have one alternate measurement.')
  if(capacity()+pack.records.reduce((s,r)=>s+frameCount(r),0)>8000000)
   throw Error('Remove another added catalog before loading this one.')
  extra.set(pack.name,pack);update()
  try{await local(pack.name,pack.format==='studio-transfers-1'?exportTransferPack(pack):pack)}catch{saved=false}
  return added
 }
 async function remove(name:string){
  if(!extra.has(name))return
  extra.delete(name);update()
  try{await local(name)}catch{saved=false}
 }
 function setJukebox(value:boolean){
  if(publicJukebox.enabled===value)return
  if(value&&capacity()+publicJukebox.pack.records.reduce((s,r)=>s+frameCount(r),0)>8000000)
   throw Error('Remove another added catalog before loading this one.')
  if(!publicJukebox.set(value))saved=false
  update()
 }
 return {ready,select,add,remove,extra,setJukebox,remember,clearLookups,recentlyChecked,gap,exportFound,lookups,get saved(){return saved}}
})()

const catalogStamps=new WeakMap<object,{index:any,video:string,epoch:number,primaryGroups?:any[]}>()
function landmarkStatus(coverage,result?,landmarkSearched=result?.landmarkSearched||0){
 if(!coverage.landmarkPrints)return {}
 return {landmarkSearched,...(result?.landmarkProblem?{landmarkProblem:result.landmarkProblem}:{})}
}
// An explicit update by the producer or Astra carries previous research
// forward. Ordinary investigations always start from the local selection.
// Store the metadata needed to de-duplicate public checks, never the PCM.
const publicTrail=new WeakMap<object,{stamp:any,records:Map<number,any>,hits:any[],stats:any}>()
// Store only measurements and coordinates in this tab. The source labels,
// catalog counts and enabled playlists are resolved afresh after each edit.
const windowTrail=new WeakMap<object,{stamp:any,windows:any[]}>()
function windowStamp(report){
 return catalogStamps.get(report)||publicTrail.get(report)?.stamp||windowTrail.get(report)?.stamp
}
function applyWindowChecks(target,prior,next,added=null){
 const old=windowTrail.get(prior)
 if(!old&&!added)return next
 const base=catalogHistory.get(target.pcm),stamp=windowStamp(next)
 const {index,video,epoch,rows}=soundCatalog.select(titleLibrary.active(),target.youtube?.id)
 if(!base||stamp?.index!==index||stamp.video!==video||stamp.epoch!==epoch||base.video!==video)return next
 // Keep the current Chromaprint observations available for layered and
 // window checks after a failed peak pass, outside the reusable cache.
 let groups=stamp.primaryGroups
 if(!groups){
  const plan=recordingPlan(rows,base.results)
  if(plan.fresh.length||plan.removed)return next
  groups=plan.combine({groups:[],searched:0}).groups
 }
 const windows=added?[...(old?.windows||[]),added]:old.windows
 const mixed=combineWindowChecks(rows,groups,windows,target.pcm.length/44100)
 const candidates=recordingHits({groups:mixed},rows,index)
 const reductions=windows.filter(w=>w.under).map(({depth,reducedSeconds,searched,leads,landmarkSearched,landmarkProblem})=>
  ({depth,reducedSeconds,searched,leads,...(landmarkSearched&&{landmarkSearched}),...(landmarkProblem&&{landmarkProblem})}))
 const report={...next,windows:windows.filter(w=>!w.under).map(({start,end,searched,leads,landmarkSearched,landmarkProblem})=>
  ({start,end,searched,leads,landmarkSearched,landmarkProblem})),
  ...(reductions.length&&{reductions}),
  candidates:[...candidates,...next.candidates.filter(c=>c.origin==='public research')]}
 windowTrail.set(report,{stamp,windows})
 const trail=publicTrail.get(next)
 if(trail)publicTrail.set(report,trail)
 return report
}
// Fingerprint and direct waveform scans run concurrently. A partial
// direct scan can contain only the first few references. Wait for the
// complete set before deciding which foreground tracks to reduce.
async function waitForPhaseSources(project,signal,progress,deadline=Infinity){
 if(!project.refs.length)return true
 signal.throwIfAborted()
 syncSourceLinks()
 const index=linkIndex
 if(!sameLinkAudio(index,project))throw Error('The selected recordings changed.')
 if(!index.pending)return true
 progress('Waiting for Trace to finish checking all references')
 await new Promise<void>(resolve=>{
  let timer
  function finish(){
   clearTimeout(timer)
   signal.removeEventListener('abort',finish)
   resolve()
  }
  signal.addEventListener('abort',finish,{once:true})
  if(Number.isFinite(deadline))timer=setTimeout(finish,Math.max(0,deadline-Date.now()-4800))
  index.done.then(finish,finish)
 })
 signal.throwIfAborted()
 if(!sameLinkAudio(linkIndex,project))throw Error('The selected recordings changed.')
 return !linkIndex.pending
}
// Work only from this target's physical phase alignments. Discard edits,
// estimated spectral clocks and any reference that has since been unloaded.
function knownPhaseSources(project){
 if(!sameLinkAudio(linkIndex,project)||linkIndex.pending)return []
 const links=getSourceLinks(project),rows=[]
 for(const a of project.refs){
  const tracks=links.filter(m=>m.asset===a.id)
  if(tracks?.some(m=>m.method==='phase'||m.method==='joint'))rows.push({a,tracks})
 }
 return rows
}
// Send the worker only the matched audio plus a short interpolation
// margin. Names, identifiers, file locations and project edits stay here.
function foregroundSegments(rows,replay=new WeakMap(),depth=1){
 const fragments=[]
 for(const {a,tracks} of rows){
  for(const m of tracks){
   if(m.asset!==a.id||(m.method!=='phase'&&m.method!=='joint')||m.pitch||
     !(m.duration>=1.7&&m.phaseEvidence>=6&&m.observations>=20&&m.rate>=.48&&m.rate<=2.05)||
     !(m.at>=0&&m.sourceStart>=0&&m.sourceEnd>m.sourceStart&&frame(m.sourceEnd)<=a.pcm.length))continue
   fragments.push({m,a})
  }
 }
 fragments.sort((x,y)=>y.m.phaseEvidence-x.m.phaseEvidence)
 const selected=[]
 // At each depth, require that many distinct, phase-aligned
 // recordings in the same blocks before copying any audio. A second
 // placement of the same recording never counts as another layer.
 const hop=depth>1?8192:4096
 const taken=new Map<number,Set<Float32Array>>(),indices=new Map<Float32Array,number>()
 const choices=[]
 let overlap=0
 for(const {m,a} of fragments){
  const first=Math.ceil(m.at*44100/hop),last=Math.floor((m.at+m.duration)*44100/hop)-1
  let fresh=false
  for(let k=first;k<last;k++){
   const group=taken.get(k)||new Set()
   if(group.size===depth||group.has(a.pcm))continue
   group.add(a.pcm);taken.set(k,group)
   if(group.size===depth)overlap++
   fresh=true
  }
  if(fresh)choices.push({m,a,first,last})
 }
 if(overlap*hop<44100*1.5)return selected
 for(const {m,a,first,last} of choices){
  let useful=false
  for(let k=first;k<last;k++){
   const group=taken.get(k)
   if(group?.size===depth&&group.has(a.pcm)){useful=true;break}
  }
  if(!useful)continue
  const lo=Math.max(0,frame(m.sourceStart)-16),hi=Math.min(a.pcm.length,frame(m.sourceEnd)+16)
  if(!indices.has(a.pcm))indices.set(a.pcm,indices.size)
  const link={...(depth>1&&{depth,layerIndex:indices.get(a.pcm)}),sourceStart:m.sourceStart-lo/44100,sourceEnd:m.sourceEnd-lo/44100,at:m.at,duration:m.duration,
    rate:m.rate,reverse:m.reverse,polarity:m.polarity}
  const saved=replay.get(a.pcm)||[]
  // Replay on the same local clock as the worker. Absolute sample
  // offsets can round fractional delays differently on long recordings.
  saved.push({order:selected.length,link,lo,hi})
  replay.set(a.pcm,saved)
  selected.push({link,pcm:a.pcm.slice(lo,hi)})
 }
 return selected
}
// A lead may sit on the second fingerprint or the archive transfer.
// Keep only phase coordinates keyed by the original PCM. An unloaded or
// replaced source cannot be recovered from an exported measurement.
function underCue(cue){
 return [cue,cue.agreement?.observation,cue.archiveObservation].find(x=>x?.layer==='under')
}
function previewForeground(project,report,cue){
 const measured=underCue(cue)
 if(!measured)return []
 const pass=windowTrail.get(report)?.windows.find(w=>w.under&&(w.depth||1)===(measured.reducedLayers||1)&&w.matches.some(row=>row.cues.some(c=>
   c.start===measured.start&&c.end===measured.end&&c.reverse===measured.reverse&&
   c.sourceStart===measured.sourceStart&&c.sourceEnd===measured.sourceEnd)))
 if(!pass?.replay)return []
 const relevant=([start,end])=>start<measured.end+.55&&end>measured.start-.55
 const rows=project.refs.flatMap(({pcm})=>(pass.replay.get(pcm)||[])
   .filter(({link})=>relevant([link.at,link.at+link.duration]))
   .map(({link,order,lo,hi})=>({link,pcm:pcm.subarray(lo,hi),order}))).sort((a,b)=>a.order-b.order)
 // Unloading even one contributing reference invalidates this audition.
 if(pass.spans&&rows.length!==pass.spans.filter(relevant).length)return []
 return rows
}
function hearUnderSource(project,report,cue,first,last){
 const sources=previewForeground(project,report,cue)
 if(!sources.length)return
 const {samples,weights}=snifferDSP.reducedBlocks(project.target.pcm,sources,first,last)
 if(!weights.some(Boolean))return
 let peak=1
 for(const sample of samples)peak=Math.max(peak,Math.abs(sample))
 if(peak>1)for(let i=0;i<samples.length;i++)samples[i]/=peak
 return samples
}
async function checkUnderSources(target,prior,sources,signal,progress,previousResults=null,depth=0){
 // A fixed set of local references can already contain several layers.
 // An archive lookup feeds the next measured source back between passes.
 if(!depth){
  let next
  for(let i=1;i<=sources.length;i++){
   const more=await checkUnderSources(target,next||prior,sources,signal,progress,previousResults,i)
   if(!more)break
   next=more
  }
  return next
 }
 if(!prior?.searched||prior.status!=='complete'||!sources.length)return
 signal.throwIfAborted()
 const {index,video,epoch,rows:available}=soundCatalog.select(titleLibrary.active(),target.youtube?.id)
 const stamp=windowStamp(prior)
 if(!stamp||stamp.index!==index||stamp.video!==video||stamp.epoch!==epoch)return
 // Recheck shared peaks as a group, even on a quieter layer.
 const rows=previousResults?planOverlappingSounds(available,previousResults).fresh:available
 if(!rows.length)return
 const replay=new WeakMap()
 const foreground=foregroundSegments(sources,replay,depth)
 if(!foreground.length)return
 progress(depth===1?'Checking for quieter layers':'Checking under '+depth+' recordings')
 const result=await runSignatureWorker(target.pcm,[],rows,signal,progress,false,foreground)
 signal.throwIfAborted()
 if(!result.searched||index!==titleLibrary.active()||soundCatalog.select(index,video).epoch!==epoch)return
 const confirmed=new Set(sources.map(({a})=>a.source?.page).filter(Boolean))
 const groups=result.groups.filter(({id})=>!confirmed.has(rows[id].contributor?signaturePage(rows[id]):publicJukebox.identify(rows[id])?.page))
 const matches=groups.map(hit=>{
  const {print,signature,seconds,frames,acoustid,landmarks}=rows[hit.id]
  return {print,signature,seconds,frames,acoustid,landmarks,cues:hit.cues}
 })
 const spans=foreground.map(({link})=>[link.at,link.at+link.duration])
 const pass={under:true,depth,replay,spans,peakContext:sharedPeakContext(rows,matches),reducedSeconds:result.reducedSeconds,searched:result.searched,
  ...(result.landmarkSearched&&{landmarkSearched:result.landmarkSearched}),...(result.landmarkProblem&&{landmarkProblem:result.landmarkProblem}),
  leads:recordingHits({groups},rows,index).length,matches}
 const next=applyWindowChecks(target,prior,prior,pass)
 if(next!==prior)return next
}

// Called after the normal sound search, for passages Astra actually opens.
// This runs in the browser with full-band target samples. A filtered audition
// changes what Astra hears but never what counts as the original song.
async function checkListeningWindow(target,prior,first,last,signal,progress){
 const {index,video,epoch,rows,coverage}=soundCatalog.select(titleLibrary.active(),target.youtube?.id)
 const stamp=windowStamp(prior)
 if(!rows.length||!stamp||stamp.index!==index||stamp.video!==video||stamp.epoch!==epoch)return
 const start=first/44100,end=last/44100,selection={start,end}
 const result=await runSignatureWorker(isolateSongSamples(target.pcm,first,last),[],rows,signal,progress,false)
 signal.throwIfAborted()
 if(index!==titleLibrary.active()||soundCatalog.select(index,video).epoch!==epoch)return
 if(!result.searched)return
 const matches=result.groups.map(hit=>{
  const {print,signature,seconds,frames,acoustid,landmarks}=rows[hit.id]
  const cues=placeSelection({candidates:[hit]},start,end).candidates[0].cues
  return {print,signature,seconds,frames,acoustid,landmarks,cues}
 })
 const candidates=placeSelection({candidates:recordingHits(result,rows,index)},start,end).candidates
 // A short listen cannot clear a warning already supported by a long
 // alignment on both clocks.
 const self=new Set(prior.candidates.filter(c=>c.possibleSameRecording).map(c=>c.acoustid||c.print))
 for(const c of candidates)if(self.has(c.acoustid||c.print))c.possibleSameRecording=true
 const landmarks=landmarkStatus(coverage,result)
 const win={...selection,...landmarks,peakContext:sharedPeakContext(rows,matches),searched:result.searched,leads:candidates.length,matches}
 const next=applyWindowChecks(target,prior,prior,win)
 if(next===prior)return
 const detail={...coverage,...landmarks,selection,status:'complete',searched:result.searched,candidates,...(result.stereo?{stereo:true}:{}),
  scope:'Selected full-band target samples against the enabled local fingerprints. Times use the original song and catalog clocks. A lead is not proof of sampling. Whole-song placements take priority in Trace.'}
 return {next,summary:compactCatalogReport(detail),selection:detail}
}
function rememberPublicChecks(prior,report,rows,leads){
 const history=publicTrail.get(prior)
 const focus=windowTrail.get(prior)
 if(focus)windowTrail.set(report,focus)
 const records=new Map<number,any>(history?.records)
 for(const row of rows)records.set(row.print,{duration:signatureDuration(row),partial:partialSignature(row),acoustid:row.acoustid,mbid:row.mbid})
 publicTrail.set(report,{stamp:windowStamp(prior),records,hits:[...(history?.hits||[]),...leads],stats:report.publicSearch})
}
function withPreviousResearch(target,previous,next){
 const trail=publicTrail.get(previous)
 if(!trail)return applyWindowChecks(target,previous,next)
 const scope=soundCatalog.select(titleLibrary.active(),target.youtube?.id)
 const current=new Set(scope.rows.map(r=>r.print))
 const all=target.youtube?.id&&!scope.self?soundCatalog.select(titleLibrary.active()):null
 const self=all&&(all.videos.get(target.youtube.id)||all.related.get(target.youtube.id))
 const records=[...trail.records].filter(([number,row])=>!current.has(number)&&
  !scope.self?.has(row.acoustid)&&!scope.self?.has(row.mbid)&&
  !(self&&(self.acoustid&&self.acoustid===row.acoustid||self.mbid&&self.mbid===row.mbid)))
 const include=new Set(records.map(([number])=>number))
 const hits=trail.hits.filter(c=>include.has(c.print))
 const count=records.length
 const combined={...next,status:count?'complete':next.status,
  publicSearch:{...trail.stats,retained:count},publicChecks:previous.publicChecks,
  available:next.available+count,searched:next.searched+count,
  partial:next.partial+records.filter(([,r])=>r.partial).length,
  signatureSeconds:next.signatureSeconds+Math.round(records.reduce((s,[,r])=>s+r.duration,0)),
  candidates:[...next.candidates,...hits]}
 publicTrail.set(combined,{...trail,stamp:catalogStamps.get(next)})
 return applyWindowChecks(target,previous,combined)
}
// Both the producer and Astra can check newly available measurements.
// Keep the previous view, public checks and listening windows together.
// Only publish when the same project is active and the check has finished.
async function refreshRecordingSearch(project,previous,signal,update,active){
 const target=project.target,before=catalogHistory.get(target.pcm)
 const next=await searchRecordingCatalog(target,previous.pairs,signal,update)
 const pending=catalogHistory.get(target.pcm)
 let finished=false
 try{
  if(!active()||trackClues.get(target.pcm)!==previous)return
  if(next.status==='error'||next.status==='short')throw Error(recordingOutcome(next)+' The previous results are unchanged.')
  let catalog=withPreviousResearch(target,previous.catalog,next),layerProblem=''
  if(next.work?.compared&&project.refs.length){
   const prior=before?.pairs===previous.pairs&&before?.video===(target.youtube?.id||'')?before.results:null
   try{
    await waitForPhaseSources(project,signal,update)
    if(!active())return
    const more=await checkUnderSources(target,catalog,knownPhaseSources(project),signal,update,prior)
    if(more){
     const extra=Math.max(0,more.candidates.length-catalog.candidates.length)
     more.work={...more.work,newLeads:more.work.newLeads+extra}
     catalog=more
    }
   }catch(error){
    signal.throwIfAborted()
    layerProblem=error.message||'Could not check for quieter layers.'
   }
  }
  if(!active()||trackClues.get(target.pcm)!==previous)return
  const stamp=windowStamp(catalog),now=soundCatalog.select(titleLibrary.active(),target.youtube?.id)
  if(stamp?.index!==now.index||stamp.video!==now.video||stamp.epoch!==now.epoch)
   throw Error('The enabled catalog changed again. Check for updates.')
  finished=true
  return {catalog,layerProblem}
 }finally{
  // A canceled second pass must not make new rows look already checked.
  if(!finished&&trackClues.get(target.pcm)===previous&&catalogHistory.get(target.pcm)===pending){
   if(before)catalogHistory.set(target.pcm,before)
   else catalogHistory.delete(target.pcm)
  }
 }
}
function currentRecordingScan(target){
 const report=trackClues.get(target.pcm)?.catalog
 const prior=catalogStamps.get(report)
 if(!prior||report.landmarkProblem||!currentStemSearch(target,report))return false
 const choice=soundCatalog.select(titleLibrary.active(),target.youtube?.id)
 return prior.index===choice.index&&prior.video===choice.video&&prior.epoch===choice.epoch
}
// These weak maps never enter a session transcript, stored project or
// exported map. The target sample buffer is immutable in Studio. Also
// require the identical repeat map before reusing its derived measurements.
let songMeasures=new WeakMap<Float32Array,{pairs:any,data:any}>()
const catalogHistory=new WeakMap<Float32Array,{pairs:any,video:string,results:Map<PrintID,any>,stereo?:boolean,leads?:Set<string>}>()
function planCatalogCheck(target,pairs,choice){
 const before=catalogHistory.get(target.pcm)
 const prior=before?.pairs===pairs&&before?.video===choice.video?before?.results:null
 return planOverlappingSounds(choice.rows,prior)
}
function catalogChanges(target){
 const clues=trackClues.get(target.pcm)
 if(!clues?.catalog||clues.catalog.status==='short'||target.pcm.length<.5*44100)return
 const choice=soundCatalog.select(titleLibrary.active(),target.youtube?.id)
 const {fresh,reused,removed,rechecked}=planCatalogCheck(target,clues.pairs,choice)
 const stamp=windowStamp(clues.catalog)
 const changed=stamp&&(stamp.index!==choice.index||stamp.video!==choice.video||stamp.epoch!==choice.epoch)
 const retryPeaks=!changed&&!removed&&clues.catalog.landmarkProblem&&fresh.length&&fresh.every(row=>row.landmarks)
 return {pending:fresh.length,reused,removed,...(rechecked?{rechecked}:{}),...(retryPeaks?{retryPeaks:true}:{}),changed:!!(changed||fresh.length||removed),available:choice.rows.length}
}
let selectedReader:string
function chooseFingerprintReader(){
 if(!selectedReader){
  // Validate the vector version once in this tab. The portable module uses
  // the same classifiers and needs no SIMD instructions.
  selectedReader=WebAssembly.validate(Uint8Array.from(atob(signatureWasm),c=>c.charCodeAt(0)))?signatureWasm:scalarWasm
 }
 return selectedReader
}
// The project and the player keep their existing mono samples. Keep a
// weak reference to the original two-channel decode, and at most one song's
// difference signal. A file can be read again locally if the browser freed
// its AudioBuffer. No other recording is opened for this check.
const stereoInputs=new WeakMap<Float32Array,WeakRef<AudioBuffer>>()
const stereoCuts=new WeakMap<Float32Array,{source:Float32Array,first:number,last:number}>()
let sideCache=new WeakMap<Float32Array,Int16Array|null>()
function isolateSongSamples(source:Float32Array,first:number,last:number){
 const cut=source.slice(first,last)
 if(stereoInputs.has(source))stereoCuts.set(cut,{source,first,last})
 return cut
}
async function localStereoSide(pcm:Float32Array,signal:AbortSignal,progress){
 const cut=stereoCuts.get(pcm),original=cut?.source||pcm
 const input=stereoInputs.get(original)
 if(!input)return
 if(!sideCache.has(original)){
  try{
   let audio=input.deref()
   if(!audio){
    const file=studioFiles.get(original)
    if(!file)return
    progress('Checking the stereo channels on this device…')
    const data=await file.arrayBuffer()
    signal.throwIfAborted()
    audio=(typeof readStudioWave==='function'&&readStudioWave(data))||await new OfflineAudioContext(1,1,44100).decodeAudioData(data)
   }
   signal.throwIfAborted()
   if(audio.numberOfChannels!==2||audio.sampleRate!==44100)return
   const side=measureStereoSide(original,audio.getChannelData(0),audio.getChannelData(1))
   sideCache=new WeakMap()
   sideCache.set(original,side||null)
  }catch(e){
   signal.throwIfAborted()
   // A missing local file must not prevent checking the mix in the project.
   return
  }
 }
 const side=sideCache.get(original)
 if(!side)return
 // Copy the selected samples. Cloning a typed-array view would also copy
 // the rest of the song into an otherwise isolated selection worker.
 return cut?side.slice(cut.first,cut.last):side
}
async function runSignatureWorker(pcm,pairs,rows,signal,progress,cacheMix=true,foreground=null){
 if(foreground)cacheMix=false
 signal.throwIfAborted()
 const previous=cacheMix?songMeasures.get(pcm):undefined
 const measures=previous?.pairs===pairs?previous?.data:undefined
 const withPeaks=!foreground&&rows.some(r=>r.landmarks)
 const side=foreground||measures&&!withPeaks?undefined:await localStereoSide(pcm,signal,progress)
 signal.throwIfAborted()
 const seconds=pcm.length/44100,wasm=chooseFingerprintReader()
 const records=rows.map(({signature,seconds,frames,landmarks})=>({signature,seconds,frames,...(foreground&&landmarks?{landmarks}:{})}))
 // Parallel timing probes are useful on long songs. Bound the extra copy
 // of the index and PCM, and stay on one worker for small and cached jobs.
 const cores=navigator.hardwareConcurrency||1,memory=(navigator as any).deviceMemory||4
 const frames=records.reduce((sum,r)=>sum+r.frames,0)
 const parallel=cacheMix&&!measures&&cores>=6&&memory>=4&&seconds>=30&&seconds<=480&&frames<=1800000
 // Extra workers keep their own index, target and scratch buffers.
 // Only split directions on desktops with room for these extra copies.
 const directions=parallel&&cores>=(side?10:8)&&memory>=8&&seconds>=45&&seconds<=270
 const label={mix:'Mix',fine:'Fine speed',fineShared:'Repeat speeds',left:'Left channel',right:'Right channel',side:'Center reduced',tempo:'Tempo',phrase:'Repeats',sustained:'Drum reduction',common:'Shared sounds',residual:'Remainder',under:'Quieter layers',underPeaks:'Quieter peaks'}
 const describe=rows.length.toLocaleString()+(rows.length===1?' fingerprint':' fingerprints')
 async function run(split){
  const workers:Worker[]=[],status:string[]=[]
  const url=URL.createObjectURL(new Blob([signatureScript],{type:'text/javascript'}))
  const tasks=!split?[null]:directions?['forward','reverse',...(side?['channels']:[]),'tempo']:['main','tempo']
  let cancel
  const aborted=new Promise<never>((_,reject)=>{
   cancel=()=>reject(Error('Sound scan stopped.'))
   signal.addEventListener('abort',cancel,{once:true})
  })
  try{
   const work=Promise.all(tasks.map((part,id)=>new Promise<any>((resolve,reject)=>{
    signal.throwIfAborted()
    const worker=new Worker(url)
    workers.push(worker)
    worker.onerror=worker.onmessageerror=()=>reject(Error('The fingerprint reader could not start. Try a current browser with WebAssembly.'))
    worker.onmessage=({data})=>{
     if(data.error)return reject(Error(data.error))
     if(data.progress){
      const {layer,index,total}=data.progress
      status[id]=(part==='reverse'?'Reverse · ':'')+label[layer]+' '+(index+1)+'/'+total
      progress([describe,...status.filter(Boolean)].join(' · '))
      return
     }
     status[id]=''
     worker.terminate()
     resolve(data)
    }
    const channels=!part||part==='channels'||(part==='tempo'&&!directions)
    const request={wasm,cacheMix,part,records,side:channels&&!measures?side:undefined,pcm:measures?{length:pcm.length}:pcm,
      pairs:measures?undefined:pairs,measures,foreground}
    worker.postMessage(request,foreground?foreground.map(f=>f.pcm.buffer):[])
   })))
   return await Promise.race([work,aborted])
  }finally{
   signal.removeEventListener('abort',cancel)
   for(const worker of workers)worker.terminate()
   URL.revokeObjectURL(url)
  }
 }
 const cancelPeaks=new AbortController()
 const peaks=()=>runLandmarkPass(pcm,rows,AbortSignal.any([signal,cancelPeaks.signal]),progress,side)
  .catch(()=>({problem:'Sound peak search was interrupted. Rescan to retry.'}))
 let extra=withPeaks&&cores>=4&&memory>=4&&seconds<=480?peaks():null
 let replies,peaksResult
 try{
  try{replies=await run(parallel)}
  catch(e){
   signal.throwIfAborted()
   if(!parallel)throw e
   // A browser can restrict this tab to a single worker. Keep all passes.
   progress('Continuing on one worker · '+describe)
   replies=await run(false)
  }
  if(withPeaks)peaksResult=await (extra||peaks())
 }finally{cancelPeaks.abort()}
 signal.throwIfAborted()
 const primary=replies.length===1?replies[0].result:finishRecordingScan(records,seconds,replies.map(r=>r.result))
 const {reducedPeaks,...baseline}=primary
 const result=peaksResult||reducedPeaks?mergeLandmarkPass(baseline,peaksResult||reducedPeaks,records,seconds):primary
 if(cacheMix&&result.searched&&replies[0].measures){
  // Bound the worker snapshot to the latest song in this tab.
  songMeasures=new WeakMap()
  const data=mergeRecordingMeasures(replies.map(r=>r.measures))
  songMeasures.set(pcm,{pairs,data})
 }
 return {...result,reusedMeasures:!!measures}
}
function recordingHits(result,rows,index){
 const candidates=groupRecordingHits(result.groups,rows).map(({id,cues,possibleSameRecording,second})=>{
  const row=rows[id]
  const transfer=row.contributor||typeof publicJukebox==='undefined'?undefined:publicJukebox.identify(row)
  const complete=transfer&&typeof row.print==='string'
  const page=complete?transfer.page:signaturePage(row),fingerprintSeconds=+signatureDuration(row).toFixed(2)
  return {...(transfer?{transfer}:{}),artist:row.artist,title:row.title,print:row.print,mbid:row.mbid,acoustid:row.acoustid,
   page,recording:row.mbid?'https://musicbrainz.org/recording/'+row.mbid:complete||row.contributor?page:'https://acoustid.org/track/'+row.acoustid,seconds:row.seconds,
   ...(row.contributor?{contributor:row.contributor,origin:'contributor catalog'}:{}),
   ...(complete?{archiveFingerprint:{page,fingerprintSeconds,seconds:row.seconds}}:{}),
   ...(row.submission?{submission:row.submission}:{}),
   ...(second?{second}:{}),...(row.alternateOf?{alternateOf:signaturePage({print:row.alternateOf})}:{}),
   ...(row.edition?{edition:{...row.edition,page:'https://musicbrainz.org/release/'+row.edition.id}}:{}),
   ...(row.related?.length?{otherLengths:row.related.map(id=>{
    const video=index.videos.get(id).row
    return {id,title:video.title,channel:video.channel,page:videoPage(video),seconds:video.seconds}
   })}:{}),
   fingerprintSeconds,videos:row.videos.map(id=>{
    const video=index.videos.get(id).row
    return {id,title:video.title,channel:video.channel,page:videoPage(video)}
   }),possibleSameRecording,cues:complete?cues.map(cue=>({...cue,archiveClock:true})):cues}
 })
 return typeof publicJukebox==='undefined'?candidates:publicJukebox.combine(candidates)
}
async function searchRecordingCatalog(target,pairs,signal,progress,cacheMix=true){
 await Promise.all([titleLibrary.ready,soundCatalog.ready])
 signal.throwIfAborted()
 const choice=soundCatalog.select(titleLibrary.active(),target.youtube?.id)
 const {rows,index,video,epoch,coverage}=choice
 const publicData=rows.some(row=>typeof row.print==='number')
 const base={...coverage,...landmarkStatus(coverage),searched:0,candidates:[],...(coverage.archivePrints?{archiveData:jukeboxSignatures.transferSource}:{}),
  ...(publicData?{data:signatureSource,license:signatureLicense}:{}),
  scope:(coverage.landmarkPrints?'Local Chromaprint and sound peak alignment.':'Local Chromaprint alignment.')+
   (publicData?' AcoustID data and license apply to public fingerprints.':'')+
   (coverage.archivePrints?' The searched total includes '+coverage.archivePrints+' complete Library of Congress fingerprints. For archiveClock or archiveObservation use the Library transfer time. Check archiveAudio and Trace for waveform confirmation.':'')+
   (coverage.transferPrints?' For contributor catalogs, transferPrints counts full recordings. The uploadPrints subset uses contributor-declared upload versions. Video timing is unverified.':'')+
   ' Video associations use metadata. Source times are relative to the fingerprint. A similar passage does not establish sample use or direction.'}
 if(target.pcm.length<.5*44100)return {...base,status:'short'}
 try{
  const plan=planCatalogCheck(target,pairs,choice)
  const result=plan.fresh.length?await runSignatureWorker(target.pcm,pairs,plan.fresh,signal,progress,cacheMix):
   {groups:[],passes:0,comparisons:0,searched:0,reusedMeasures:false}
  signal.throwIfAborted()
  if(index!==titleLibrary.active()||epoch!==soundCatalog.select(index,video).epoch)throw Error('The catalog changed. Scan again.')
  const {updated,groups,work,landmarkSearched}=plan.combine(result)
  let candidates=recordingHits({groups},rows,index)
  const searched=work.compared+work.reused
  let stemFission,primaryGroups=result.landmarkProblem?groups:undefined
  if(cacheMix&&searched&&searched===rows.length){
   const {groups:combined,...info}=await searchStemLayers(target,rows,groups,signal,progress)
   signal.throwIfAborted()
   if(index!==titleLibrary.active()||epoch!==soundCatalog.select(index,video).epoch)throw Error('The catalog changed. Scan again.')
   stemFission=info
   if(combined){
    const merged=recordingHits({groups:combined},rows,index)
    const count=list=>list.reduce((n,c)=>n+c.cues.length,0)
    stemFission.added=Math.max(0,merged.length-candidates.length)
    stemFission.cues=Math.max(0,count(merged)-count(candidates))
    // Keep separated observations available to later selection and
    // quieter-layer checks without polluting the original mix cache.
    primaryGroups=combined
    candidates=merged
   }
  }
  const before=catalogHistory.get(target.pcm)
  const stereo=result.stereo||work.reused&&before?.stereo
  const leads=new Set<string>(candidates.map(c=>c.transfer?.page||c.alternateOf||c.page))
  if(stemFission){
   const seen=before?.pairs===pairs&&before.video===video?before.leads:null
   work.newLeads=[...leads].filter(key=>!seen?.has(key)).length
  }
  const report={...base,...landmarkStatus(coverage,result,landmarkSearched),...(stereo?{stereo:true}:{}),status:!rows.length?'empty':searched?'complete':'short',searched,
   passes:result.passes,comparisons:result.comparisons,candidates,...(stemFission&&{stemFission}),
   work:{...work,reusedMeasures:result.reusedMeasures}}
  if(cacheMix&&result.searched===plan.fresh.length)catalogHistory.set(target.pcm,{pairs,video,results:updated,stereo:!!stereo,leads})
  if(cacheMix)catalogStamps.set(report,{index,video,epoch,...(primaryGroups&&{primaryGroups})})
  return report
 }catch(e){
  signal.throwIfAborted()
  return {...base,status:'error',problem:e.message||'Could not compare the sound catalog.'}
 }
}
function compactCatalogReport(report){
 if(!report)return
 const {candidates,passes,comparisons,data,license,scope,publicChecks,...summary}=report
 const peaks=summary.landmarkPrints?' landmarkSearched counts sound peak checks within the recording total, including reused checks. cue.landmark marks an alignment by peaks. cue.landmarkSupport means peaks and Chromaprint agree on a passage.'+
  (summary.landmarkProblem?summary.selection?' Repeat this window to retry the peak check.':' Retry interrupted peak checks with update_sound_search.':''):''
 const listening=report.stereo?' Local channel checks use left, right or side (left minus right). Overlapping sources can share a song interval. investigate_window returns a mono mix. Use listen_layer with layer left, right or side plus start and duration to hear channel evidence alongside the mix.':''
 const reduced=report.reductions?.length?' A cue marked under was found by temporarily reducing matched foreground audio. reducedLayers counts how many recordings were reduced at once, default one. Use inspect_sound view cues for listen_layer indexes. Check the direct waveform map against the original mix before calling it a second source.':''
 // Earlier archive reports called AcoustID rows contributor prints. Keep
 // that contract only when there are no independent contributor files.
 const counts=summary.status!=='complete'||summary.searched<summary.available?{}:summary.transferPrints||summary.landmarkPrints?
  {acoustidPrintsSearched:summary.searched-(summary.archivePrints||0)-(summary.transferPrints||0),transferPrintsSearched:summary.transferPrints||0}:
  summary.archivePrints?{contributorPrintsSearched:summary.searched-summary.archivePrints}:{}
 return {...summary,...counts,totalCandidates:candidates.length,scope:scope+peaks+listening+reduced,
  candidates:candidates.map(c=>({artist:c.artist,title:c.title,
   ...(c.contributor?{contributor:c.contributor,videoPage:c.page}:{signature:c.page}),
   second:c.second,alternateOf:c.alternateOf,recording:c.recording,publicSubmission:c.submission,documentedEdition:c.edition,archiveTransfer:c.transfer,archiveFingerprint:c.archiveFingerprint,origin:c.origin||'enabled catalog',
   possibleSameRecording:c.possibleSameRecording,playlistPages:c.videos.map(v=>v.page),otherLengths:c.otherLengths,sourceSeconds:c.seconds,signatureSeconds:c.fingerprintSeconds,
   totalCues:c.cues.length,cues:c.cues.slice(0,5)}))}
}
