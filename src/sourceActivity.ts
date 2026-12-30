// Only counters for the active decoded song. Never retain filenames,
// public queries or folder handles in the investigation summary.
const sourceEvents=new WeakMap<Float32Array,Map<string,Record<string,number>>>()
function noteSourceUse(target,provider:string,values:Record<string,number>){
 if(!target?.pcm?.length)return
 const events=sourceEvents.get(target.pcm)||new Map()
 const totals=events.get(provider)||{}
 for(const [key,value] of Object.entries(values))if(Number.isSafeInteger(value)&&value>0)
  totals[key]=(totals[key]||0)+value
 events.set(provider,totals)
 sourceEvents.set(target.pcm,events)
}
// Index measured leads by their actual identities. Titles, artist names
// and matching durations never turn an unrelated recording into a lead.
function catalogLeadIndex(candidates=[]){
 const index={acoustid:new Map(),musicbrainz:new Map(),youtube:new Map(),jukebox:new Map(),transfers:new Map()}
 const count={acoustid:0,musicbrainz:0,youtube:0,jukebox:0}
 const origins=candidates.map((c,recording)=>{
  const providers=[]
  const add=(key,values)=>{
   let present=false
   for(const id of values){
    if(!id)continue
    if(!index[key].has(id))index[key].set(id,recording)
    present=true
   }
   if(present){providers.push(key);count[key]=(count[key]||0)+1}
  }
  if(typeof c.print==='number')add('acoustid',[c.page,c.alternateOf,c.second?.page])
  add('musicbrainz',[c.mbid])
  const videos=[...(c.videos||[]),...(c.otherLengths||[])].map(v=>v.id)
  add('youtube',[c.contributor?.video,...videos])
  if(c.contributor)add('transfers',[c.contributor.video])
  add('jukebox',[c.transfer?.page])
  return providers
 })
 function position(key,row){
  if(key==='acoustid')return index.acoustid.get(signaturePage(row))
  if(key==='musicbrainz')return index.musicbrainz.get(row.mbid)
  if(key==='youtube')return index.youtube.get(row.id)
  if(key==='transfers')return index.transfers.get(row.contributor?.video||row.video)
  if(key==='jukebox')return index.jukebox.get('https://www.loc.gov/item/jukebox-'+row.id+'/')
 }
 return {count,origins,position}
}
function publicPrintCount(coverage){
 return Math.max(0,coverage.available-(coverage.archivePrints||0)-(coverage.transferPrints||0))
}
// Public research can identify a video outside the enabled playlists.
// Keep those results searchable for this song without changing the catalog.
function songVideoIndex(index,candidates=[],saved=[]){
 const metadata=new Map(saved.map(v=>[v.id,v]))
 const videos=new Map(index.videos)
 for(const c of candidates)for(const item of [...(c.videos||[]),...(c.otherLengths||[])]){
  if(videos.has(item.id)||!item.title)continue
  const row={...item,seconds:item.seconds??metadata.get(item.id)?.seconds??null,researchOnly:true}
  videos.set(item.id,{row,origins:new Map(),words:collectionWords(item.title+' '+(item.channel||''))})
 }
 return {...index,videos}
}
// A completed comparison can be inconclusive. Only a measured passage
// can provide a link into Trace.
function referenceStatus(index,asset:string,links){
 const matches=links.filter(m=>m.asset===asset)
 if(matches.length)return {label:'In Trace',matches}
 const label=!index||index.pending?'Comparing…':index.problem?'Check failed':
  index.ignoredReferences.includes(asset)?'Skipped':index.ambiguousReferences.includes(asset)?'Ambiguous':
  !index.checkedReferences.includes(asset)?'Unchecked':index.partial?'Partial scan':'No match'
 return {label,matches}
}
function sourceSummary(project){
 const target=project.target,index=titleLibrary.active()
 const {coverage}=soundCatalog.select(index,target.youtube?.id)
 const clues=trackClues.get(target.pcm),catalog=clues?.catalog
 const complete=catalog?.status==='complete'
 const change=complete&&catalogChanges(target)
 const links=project.refs?.length?getSourceLinks(project):[]
 const byPage=key=>project.refs.filter(a=>a.source?.page?.startsWith(key)&&links.some(m=>m.asset===a.id)).length
 const counts=sourceEvents.get(target.pcm)
 const usage=key=>({...counts?.get(key)})
 const archive=complete?catalog.archivePrints||0:0
 const transfers=complete?catalog.transferPrints||0:0
 // A peak pass revisits files already counted above. A partial total
 // shared by two catalogs cannot establish which files were checked.
 function peaks(key){
  const available=coverage[key]||0,planned=complete?catalog[key]||0:0
  const total=catalog?.landmarkPrints||0,actual=catalog?.landmarkSearched||0
  const checked=!planned||!actual?0:actual===total?planned:planned===total?actual:null
  return {landmarkPrints:available,...(checked!==null?{landmarkSearched:checked}:{}),
   ...(planned&&catalog.landmarkProblem?{landmarkUnavailable:true}:{})}
 }
 const {count}=catalogLeadIndex(catalog?.candidates)
 const providers=[
  {id:'acoustid',name:'AcoustID',kind:'fingerprints',available:publicPrintCount(coverage),
   checked:complete?Math.max(0,catalog.searched-archive-transfers):0,...usage('acoustid')},
  {id:'musicbrainz',name:'MusicBrainz',kind:'recording credits',available:creditData.records,artists:creditData.artists,...usage('musicbrainz')},
  {id:'youtube',name:'YouTube',kind:'playlist titles',available:index.videos.size,playlists:index.lists.size,bySound:coverage.coveredVideos,
   titleOnly:coverage.titlesOnly,excluded:coverage.excludedVideos,savedLinks:project.sourceVideos?.length||0,...usage('youtube')},
  {id:'transfers',name:'Contributor files',kind:'full-file fingerprints',
   available:coverage.transferPrints||0,declaredUploads:coverage.uploadPrints||0,checked:transfers,...peaks('transferLandmarks')},
  {id:'jukebox',name:'National Jukebox',kind:'full recordings',enabled:publicJukebox.enabled,available:coverage.archivePrints||0,
   checked:archive,linked:byPage('https://www.loc.gov/'),...peaks('archiveLandmarks'),...usage('jukebox')},
  {id:'commons',name:'Wikimedia Commons',kind:'public recordings',linked:byPage('https://commons.wikimedia.org/'),...usage('commons')},
  {id:'archive',name:'Internet Archive',kind:'public recordings',linked:byPage('https://archive.org/'),...usage('archive')},
  {id:'local',name:'On this device',kind:'loaded references',available:project.refs.length,folder:sourceFolder.connected,...usage('local')}
 ]
 return {status:catalog?.status||'unscanned',stale:!!(change?.changed&&!change.retryPeaks),available:coverage.available,checked:complete?catalog.searched:0,
  landmarkPrints:coverage.landmarkPrints||0,landmarkSearched:complete?catalog.landmarkSearched||0:0,
  ...(change?.retryPeaks?{retryPeaks:true}:{}),
  leads:catalog?.candidates?.length||0,reductions:catalog?.reductions?.length||0,linked:new Set(links.map(m=>m.asset)).size,passages:links.length,
  providers:providers.map(r=>count[r.id]?{...r,leads:count[r.id]}:r),scope:'Current song in this tab. Checked counts measured catalog fingerprints. Peak checks revisit a subset of Jukebox transfers and contributor files. Available credits and saved links do not imply audio verification. Searches, lookups and comparisons are cumulative. Linked counts use the current Trace. Providers can share a lead. Use inspect_sound leads with the provider ID as query for catalog hits and inspect_sound coverage for individual videos.'}
}
function signatureList(scope,query=''){
 const key=collectionWords(query),parts=key?key.split(' '):[]
 const rows=[]
 for(const r of scope.rows){
  if(typeof r.print!=='number'||r.alternateOf)continue
  const words=collectionWords(r.artist+' '+r.title+' '+(r.edition?.title||'')+' '+r.print)
  if(query!==r.mbid&&!parts.every(t=>words.includes(t)))continue
  rows.push(r)
 }
 return rows.sort((a,b)=>a.artist.localeCompare(b.artist)||a.title.localeCompare(b.title))
}
function signatureDetail(r){
 return {artist:r.artist,title:r.title,edition:r.edition?.title,year:r.edition?.year,
  ...(r.mbid&&{recording:'https://musicbrainz.org/recording/'+r.mbid}),
  ...(r.acoustid&&{track:'https://acoustid.org/track/'+r.acoustid}),
  ...(r.contributor?{contributor:r.contributor,videoPage:signaturePage(r),hasLandmarks:!!r.landmarks}:{fingerprint:signaturePage(r)}),seconds:r.seconds,
  measuredSeconds:Math.round(signatureDuration(r)*100)/100,partial:partialSignature(r),
  ...(r.alternate&&{alternate:signaturePage(r.alternate)}),videos:r.videos.length,otherLengths:r.related?.length||0}
}
