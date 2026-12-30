// A web page suggests a recording. Its address never becomes a media URL.
// Resolve a provider ID against catalog metadata and measure each candidate
// locally before the reference can enter a project or reach the model.
type SourcePage={provider:'commons'|'archive',id:string}
function sourcePage(raw:string):SourcePage|null{
 try{
  const page=new URL(raw)
  if(page.protocol!=='https:'||page.port||page.username||page.password)return null
  const path=decodeURIComponent(page.pathname)
  if(page.hostname==='commons.wikimedia.org'){
   const match=path.match(/^\/wiki\/(File:[^|\\/\x00-\x1f#?]{1,250}\.(?:ogg|oga|mp3|wav|flac|opus))$/i)
   if(match)return {provider:'commons',id:match[1].replaceAll('_',' ')}
  }
  if(page.hostname==='archive.org'){
   const match=path.match(/^\/details\/([a-z0-9][a-z0-9_.-]{0,159})\/?$/i)
   if(match)return {provider:'archive',id:match[1]}
  }
 }catch{}
 return null
}
const catalogID=(page:SourcePage)=>page.provider+'|'+page.id
const publicRecording=(row:CatalogEntry)=>/^(?:CC0|public domain|PD)(?: 1\.0)?$/i.test(row.license)
const sourceTokens=(text:string)=>creditWords(text).split(' ').filter(x=>x&&!['the','a','an','feat','ft','official','audio','video'].includes(x))
function matchesSourceName(artist:string,title:string,label:string){
 const name=' '+creditWords(label)+' '
 const who=creditArtist(artist),what=creditWords(title)
 const includes=(text:string)=>text&&name.includes(' '+text+' ')
 return !!(who&&what&&who!==what&&(includes(who)||includes('the '+who))&&includes(what))
}
function savedCatalogName(credit,filename:string){
 const clean=(name:string)=>creditWords(name.replace(/\.[a-z0-9]+$/i,''))
 const title=clean(filename)
 return title.length>=8&&title.split(' ').length>=2&&credit.urls.some(url=>{
  const file=sourcePage(url)
  return file?.provider==='commons'&&clean(file.id.slice(5))===title
 })
}
function savedSourceFits(credit,choice:TrackChoice){
 if(choice.linked&&credit.urls.some(url=>parseCrateLink(url)?.id===choice.linked.videoId))return true
 return [choice.title,choice.file?.name].some(name=>name&&(matchesSourceName(credit.artist,credit.title,name)||savedCatalogName(credit,name)))
}
function orderedOpenSources(rows:CatalogEntry[],query:string,direct=false){
 const tokens=[...new Set(sourceTokens(query))]
 const score=(row:CatalogEntry)=>{
  const label=sourceTokens(row.title)
  // Do not substitute an edited copy for a source unless that edit is the lead.
  if(['reversed','backwards','remix','nightcore','sped','slowed','karaoke','cover'].some(t=>label.includes(t)&&!tokens.includes(t)))return -1
  const hits=tokens.filter(t=>label.includes(t)).length
  if(!direct&&(!hits||hits<Math.min(2,tokens.length)||hits*2<tokens.length))return -1
  return hits*5+(/\.wav$/i.test(row.page)?1:0)+(/\.flac$/i.test(row.page)?.5:0)
 }
 return rows.filter(row=>publicRecording(row)&&score(row)>=0).sort((a,b)=>score(b)-score(a))
}
function publicSourceQuery(raw:string){
 if(typeof raw!=='string'||/[\x00-\x1f]|:\/\/|www\.|[\\/@]|(?:^|\s)~|\.\./i.test(raw))return ''
 return raw.trim().replace(/[^\p{L}\p{N}' -]+/gu,' ').replace(/\s+/g,' ').trim().slice(0,140)
}

// Only names in the bundled catalog can leave the browser during an
// automated public search. Never derive a network query from a filename,
// a prompt, an imported fingerprint pack, or a saved project credit.
function browserSourceQueries(candidates,records){
 const index=new Map(records.map(r=>[r.print,r]))
 const queries=new Set<string>()
 for(const candidate of candidates){
  if(candidate.transfer||candidate.possibleSameRecording||!candidate.cues?.length)continue
  const row=index.get(candidate.print)
  if(!row||row.acoustid!==candidate.acoustid||row.mbid!==candidate.mbid)continue
  const query=publicSourceQuery(row.artist+' '+row.title)
  if(query.length>1)queries.add(query)
 }
 return [...queries]
}

function newSourceLookup(initialCredits=[],alreadyScannedFolder=false,videoIds=new Set<string>(),archivesOnly=false){
 const searchedIds=new Set<string>()
 const seenPages=new Set<string>(),seenFiles=new Set<File>(),seenQueries=new Set<string>()
 const handled=new Set<string>(),resolved=new Set<string>(),matches=[]
 const counts={checked:0,added:0,duplicates:0,unreadable:0,overflow:0,excluded:0}
 let running=false,scan=null,finished=false,catalogErrors=0,unavailable=0,local=0,online=0,folder=0,folderUnavailable=false,requests=0
 let noLead=''
 const summary=()=>{
  const live=scan?.summary()
  const stats={...counts}
  if(live)for(const k of Object.keys(stats))stats[k]+=live[k]??0
  return {finished,requests,leads:handled.size,local,folder,folderUnavailable,online,catalogErrors,unavailable,...stats,matches:[...matches],...(noLead&&{noLead})}
 }
 const noteKey=c=>creditKey(c)+'|'+[...c.urls].sort().join(' ')
 const previous=new Set((initialCredits||[]).map(noteKey))
 const activeCredit=(c,project)=>{
  const a=creditedAudio(c,project)
  return a&&getSourceLinks(project).some(m=>m.asset===a.id)
 }
 function sourceFeed(project,leads,queries:string[],pages:SourcePage[],videos:Set<string>):SourceFeed{
  return async function*(valid,signal,progress){
   function check(){if(!valid()||signal.aborted)throw Error('Source lookup stopped.')}
   function matched(c){
    resolved.add(creditKey(c))
    // An already verified local copy may also appear in the model's list
    // of direct pages or as an alternate encoding in a later text search.
    for(const raw of c.urls){
     const page=sourcePage(raw)
     if(page)seenPages.add(catalogID(page))
    }
   }
   const eligible=leads.filter(c=>{
    if(!activeCredit(c,project))return true
    matched(c);return false
   })
   // Read only local names and IDs first. Never pass a crate inventory to the model.
   if(eligible.length||videos.size){
    progress('Checking saved takes against source leads')
    const library=await studioLibraryChoices()
    check()
    unavailable=Math.max(unavailable,library.unavailable)
    const inUse=new Set([project.target,...project.refs,...(project.backing||[])].map(a=>studioFiles.get(a.pcm)))
    for(const c of eligible){
     const key=creditKey(c)
     for(const choice of library.found){
      check()
      if(resolved.has(key))break
      if(!choice.file||inUse.has(choice.file)||seenFiles.has(choice.file)||!savedSourceFits(c,choice))continue
      if(choice.linked&&choice.linked.videoId===project.target.youtube?.id)continue
      seenFiles.add(choice.file);local++
      yield {...choice,credit:key,origin:'crate',onMatch:()=>matched(c)}
     }
    }
    for(const choice of library.found){
     check()
     const id=choice.linked?.videoId
     if(!id||id===project.target.youtube?.id||!videos.has(id)||!choice.file||inUse.has(choice.file)||seenFiles.has(choice.file))continue
     seenFiles.add(choice.file);local++
     yield {...choice,origin:'crate'}
    }
   }
   const pending=eligible.filter(c=>!resolved.has(creditKey(c)))
   if(pending.length&&!alreadyScannedFolder){
    for await(const row of sourceFolder.choices(pending,()=>valid()&&!signal.aborted,progress,()=>{folderUnavailable=true})){
     check()
     const key=creditKey(row.credit)
     if(resolved.has(key))continue
     folder++
     yield {title:row.credit.title,credit:key,origin:'source folder',open:row.open,onMatch:()=>matched(row.credit)}
     if(pending.every(c=>resolved.has(creditKey(c))))break
    }
   }
   // A lead may give a precise catalog page, a public name, or both.
   // Check direct pages first. All network endpoints are chosen by the studio.
   async function attempt<T>(provider:string,task:Promise<T[]>){
    try{
     const rows=await task
     check()
     if(typeof noteSourceUse==='function')noteSourceUse(project.target,provider,{searches:1,results:rows.length})
     return rows
    }catch{
     check();catalogErrors++
     if(typeof noteSourceUse==='function')noteSourceUse(project.target,provider,{errors:1})
     return []
    }
   }
   async function* probe(rows:CatalogEntry[],query:string,c?,direct=false){
    const key=c&&creditKey(c)
    let tested=0
    for(const row of orderedOpenSources(rows,query,direct)){
     check()
     if((key&&resolved.has(key))||(!direct&&tested>=4))return
     const page=sourcePage(row.page)
     if(!page||seenPages.has(catalogID(page))||project.refs.some(a=>a.source?.page===row.page))continue
     seenPages.add(catalogID(page));online++;tested++
     const link=c&&(direct||matchesSourceName(c.artist,c.title,row.title))?key:undefined
     yield {title:row.title,provider:page.provider,credit:link,open:()=>readCatalogTake(row,valid,signal),onMatch:()=>{if(link)matched(c)}}
    }
   }
   const publicName=c=>publicSourceQuery((c.artist+' '+c.title).replace(/(\p{L})\s*\/\s*(?=\p{L})/gu,'$1 '))
   const direct=new Map<string,{page:SourcePage,credit?:any}>()
   for(const c of eligible)if(!resolved.has(creditKey(c)))for(const link of c.urls){
    const page=sourcePage(link)
    if(page)direct.set(catalogID(page),{page,credit:c})
   }
   for(const page of pages)if(!direct.has(catalogID(page)))direct.set(catalogID(page),{page})
   const entries=[...direct.values()].filter(({page})=>!seenQueries.has(catalogID(page))&&!seenPages.has(catalogID(page)))
   const files=entries.filter(x=>x.page.provider==='commons')
   if(entries.length)progress('Checking '+entries.length+' catalog pages')
   for(let i=0;i<files.length;i+=24){
    check()
    const batch=files.slice(i,i+24)
    const rows=await attempt('commons',commonsAudio('',batch.map(x=>x.page.id),signal))
    for(const {page,credit} of batch)seenQueries.add(catalogID(page))
    for(const row of orderedOpenSources(rows,'',true)){
     const file=batch.find(x=>x.page.id===sourcePage(row.page)?.id)
     if(file)yield* probe([row],file.credit?publicName(file.credit):'',file.credit,true)
    }
   }
   for(const {page,credit} of entries){
    if(page.provider!=='archive')continue
    check()
    seenQueries.add(catalogID(page))
    const rows=await attempt('archive',archiveItem(page.id,signal).then(row=>row?[row]:[]))
    yield* probe(rows,credit?publicName(credit):'',credit,true)
   }
   const names=[...eligible.map(credit=>({query:publicName(credit),credit})),...queries.map(query=>({query,credit:null}))]
   for(const {query,credit} of names){
    check()
    if(query.length<2||seenQueries.has(creditWords(query))||credit&&resolved.has(creditKey(credit)))continue
    seenQueries.add(creditWords(query));requests++
    progress('Searching public recordings · '+query)
    const [commons,archive]=await Promise.all([attempt('commons',commonsAudio(query,[],signal)),attempt('archive',archiveAudio(query,signal))])
    yield* probe([...commons,...archive],query,credit)
   }
  }
 }
 async function advance(project,args,valid,signal,progress,deadline,commit){
  if(running)throw Error('A source lookup is already running. Wait for it to finish.')
  if(!valid()||signal.aborted)throw Error('Source lookup stopped.')
  running=true
  try{
   if(!scan){
    const leads=archivesOnly?[]:(project.credits||[]).filter(c=>!handled.has(noteKey(c)))
    const queries=[...new Set<string>((args.queries||[]).map(publicSourceQuery).filter(q=>q.length>=2))]
    const pages=(args.pages||[]).map(sourcePage).filter(Boolean)
    // A supplied-only request must not cause old citations from a reopened
    // project to trigger a folder scan or network request. Newly cited
    // recordings still have to be resolved before the run can finish.
    const videos=new Set(archivesOnly?[]:[...videoIds].filter(id=>!searchedIds.has(id)))
    if(!queries.length&&!pages.length&&!videos.size){
     const reason=args.noLead?.trim()
     if(reason&&leads.every(c=>previous.has(noteKey(c)))){
      noLead=reason
      finished=true
      return summary()
     }
     if(!leads.length){
      if(handled.size||seenQueries.size||noLead)return summary()
      throw Error('Save supported recordings with record_finding, give a public search phrase or catalog page, or explain why the research found no usable lead.')
     }
    }
    noLead=''
    for(const c of leads)handled.add(noteKey(c))
    finished=false
    for(const id of videos)searchedIds.add(id)
    scan=newCrateSearch([],0,sourceFeed(project,leads,queries,pages,videos))
   }
   const done=await scan.advance(project,valid,signal,progress,deadline,batch=>{
    commit(batch)
    for(const {a,origin} of batch)matches.push({asset:a.id,name:a.name,from:a.source?.page||origin||'saved recording',license:a.source?.license})
   })
   if(done){
    const state=scan.summary()
    for(const k of Object.keys(counts))counts[k]+=state[k]??0
    scan=null
    finished=archivesOnly||![...videoIds].some(id=>!searchedIds.has(id))&&!(project.credits||[]).some(c=>!handled.has(noteKey(c)))
   }
   return summary()
  }finally{running=false}
 }
 return {advance,summary,needsLookup:c=>!!c&&!handled.has(noteKey(c))}
}
