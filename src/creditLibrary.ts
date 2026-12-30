// A local index of public credits. Browsing never calls an outside service.
// A directory entry is metadata. Only a separate fingerprint lookup can
// make a recording available to the sound search.
const creditLibrary=(()=>{
 let pending:Promise<any>,entries
 function build(groups){
  const rows=[]
  for(const [artist,list] of groups)for(const [title,mbid,seconds,appearances] of list){
   const search=collectionWords(artist+' '+title)
   rows.push({artist,title,mbid,seconds,appearances,search})
  }
  rows.sort((a,b)=>a.artist.localeCompare(b.artist)||a.title.localeCompare(b.title)||b.appearances-a.appearances)
  return rows
 }
 async function load(){
  if(entries)return entries
  if(!pending)pending=(async()=>{
   const compressed=Uint8Array.from(atob(creditData.gzip),c=>c.charCodeAt(0))
   const stream=new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip'))
   const rows=build(await new Response(stream).json())
   if(rows.length!==creditData.records)throw Error('The recording directory is incomplete.')
   entries=rows
   return entries
  })().finally(()=>{pending=undefined})
  return pending
 }
 function filter(rows,query){
  const text=collectionWords(query)
  if(!text)return rows
  const parts=[...new Set(text.split(' '))]
  return rows.filter(row=>row.mbid===query||parts.every(t=>row.search.includes(t)))
   .sort((a,b)=>Number(b.search===text)-Number(a.search===text)||
    Number(b.search.includes(text))-Number(a.search.includes(text))||
    b.appearances-a.appearances||a.search.length-b.search.length)
 }
 return {load,filter}
})()
const creditKeyForId=mbid=>'mb:'+mbid
function lookupCredit(row,catalog){
 return Boolean(row.seconds&&row.artist.length<=240&&row.title.length<=320&&!catalog.has(row.mbid)&&
  !soundCatalog.recentlyChecked(creditKeyForId(row.mbid)))
}
function indexedCredits(scope){
 const index=new Map()
 for(const r of scope.rows)if(r.mbid&&typeof r.print==='number'&&!index.has(r.mbid))index.set(r.mbid,r)
 return index
}
async function inspectDirectory(project,run,args,valid){
 const rows=creditLibrary.filter(await creditLibrary.load(),args.query||'')
 if(!valid())throw Error('The song changed during the directory search.')
 noteSourceUse(project.target,'musicbrainz',{pages:1})
 const ids=indexedCredits(soundCatalog.select(titleLibrary.active()))
 const selected=args.filter==='sound'?rows.filter(r=>ids.has(r.mbid)):
  args.filter==='lookup'?rows.filter(r=>lookupCredit(r,ids)):rows
 // Filter before paging. Only the eligible rows actually returned in this
 // investigation may supply a recording ID for a subsequent lookup.
 const view=soundToolPage('directory',selected,args.offset)
 const records=view.rows.map(({artist,title,seconds,mbid,appearances})=>{
  const row=ids.get(mbid)
  const eligible=run.lookup&&lookupCredit({artist,title,seconds,mbid},ids)
  if(eligible)(run.directoryRows??=new Set()).add(mbid)
  return {artist,title,seconds:seconds||null,appearances,mbid,page:'https://musicbrainz.org/recording/'+mbid,
   ...(row?{fingerprint:signaturePage(row)}:eligible?{recordingId:mbid}:{})}
 })
 const hint=run.lookup?'For a relevant timed edition use its recordingId with find_fingerprint, then update_sound_search.':'Public fingerprint lookup is off for this investigation.'
 return {...view,rows:records,scope:'Bundled MusicBrainz credits. Search artist and title. No audio has been checked here. '+hint+' Different editions can have different clocks.'}
}
