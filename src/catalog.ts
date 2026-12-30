// A search grants only opaque, project-bound handles for specific public recordings.
// Web links in an agent report and embedded players never become fetch targets.
type CatalogRow={key:string,title:string,license:string,page:string,seconds:number|null}
type CatalogEntry=CatalogRow & {url?:string,identifier?:string,query?:string}
const catalogCache=new WeakMap<Project,Map<string,CatalogEntry>>()
const catalogText=(s:any)=>typeof s==='string'?s.replace(/<[^>]*>/g,' ').replace(/[\x00-\x1f\x7f]/g,' ').replace(/\s+/g,' ').trim().slice(0,480):''
const catalogDuration=(v:any)=>{
 if(v==null||v==='')return null
 const n=String(v).split(':').reduce((s,v)=>s*60+Number(v),0)
 return Number.isFinite(n)&&n>0?n:null
}
const catalogLimit=24*1024*1024
function catalogLocation(url:string,archive:boolean,jukebox=false){
 if(jukebox){
  if(!publicJukebox.allows(url))throw Error('Unknown National Jukebox recording.')
  return
 }
 const u=new URL(url)
 if(u.protocol!=='https:'||u.port||u.username||u.password)throw Error('Invalid recording URL.')
 if(archive?!/^(?:[\w-]+\.)*archive\.org$/.test(u.hostname):u.hostname!=='upload.wikimedia.org'||!/^\/wikipedia\/commons\/[0-9a-f]\/[0-9a-f]{2}\/[^/]+$/i.test(u.pathname))throw Error('Unknown audio provider.')
}
async function catalogRead(url:string,kind:'json'|'archive'|'commons'|'jukebox'='json',cancel?:AbortSignal){
 const json=kind==='json',max=json?4*1024*1024:catalogLimit
 if(!json)catalogLocation(url,kind==='archive',kind==='jukebox')
 const timeout=AbortSignal.timeout(json?12000:kind==='jukebox'?65000:30000)
 const signal=cancel?AbortSignal.any([cancel,timeout]):timeout
 const headers=json&&url.startsWith('https://commons.wikimedia.org/')?
  {'Api-User-Agent':'SampleSniffer/32.0 (https://sample-sniffer-studio.terminallylazy.chatgpt.site/; audio catalog)'}:undefined
 const response=await fetch(url,{mode:'cors',referrerPolicy:'no-referrer',credentials:'omit',redirect:kind==='archive'?'follow':'error',signal,headers})
 if(!response.ok||!response.body||Number(response.headers.get('content-length'))>max)throw Error('Recording unavailable or oversized.')
 if(!json&&response.url)catalogLocation(response.url,kind==='archive',kind==='jukebox')
 const reader=response.body.getReader(),parts:Uint8Array[]=[]
 let size=0
 for(;;){
  const {done,value}=await reader.read()
  if(done)break
  size+=value.byteLength
  if(size>max){await reader.cancel();throw Error('Recording too large.')}
  parts.push(value)
 }
 const blob=new Blob(parts)
 return json?JSON.parse(await blob.text()):blob
}
async function commonsAudio(query:string,titles:string[]=[],signal?:AbortSignal){
 const args=new URLSearchParams({action:'query',format:'json',formatversion:'2',origin:'*',prop:'imageinfo',iiprop:'url|size|mime|metadata|extmetadata',iiextmetadatafilter:'LicenseShortName|LicenseUrl'})
 if(titles.length)args.set('titles',titles.join('|'))
 else for(const [key,value] of Object.entries({generator:'search',gsrsearch:query+' filetype:audio',gsrnamespace:'6',gsrlimit:'24'}))args.set(key,value)
 const data=await catalogRead('https://commons.wikimedia.org/w/api.php?'+args,'json',signal)
 if(data.error)throw Error('Commons search unavailable.')
 const result:CatalogEntry[]=[]
 for(const row of (data.query?.pages||[]).sort((a,b)=>a.index-b.index)){
  const info=row.imageinfo?.[0]
  if(!info||info.size>catalogLimit||!(/^(?:audio\/|application\/ogg)/i.test(info.mime)))continue
  const license=catalogText(info.extmetadata?.LicenseShortName?.value)
  if(!/^(?:CC0(?: 1\.0)?|public domain|PD|CC BY(?:-SA)?(?: \d\.\d)?)$/i.test(license))continue
  const seconds=catalogDuration(info.metadata?.find?.(m=>m.name==='length'||m.name==='duration')?.value)
  if(seconds&&seconds>420)continue
  try{catalogLocation(info.url,false)}catch{continue}
  const title=catalogText(row.title).replace(/^File:/,'').replace(/\.(ogg|flac|mp3|wav|oga|opus)$/i,'')
  const page='https://commons.wikimedia.org/wiki/'+encodeURIComponent(row.title.replaceAll(' ','_'))
  if(title&&page.length<2048)result.push({key:crypto.randomUUID(),url:info.url,title,license,seconds,page})
 }
 return result
}
const archiveRights=(v:any)=>{
 const found=typeof v==='string'&&v.match(/^https?:\/\/creativecommons\.org\/(publicdomain\/(?:zero|mark)|licenses\/by(?:-sa)?)\/(\d\.\d)\/?$/i)
 if(!found)return ''
 return ({zero:'CC0',mark:'Public domain',by:'CC BY','by-sa':'CC BY-SA'}[found[1].split('/')[1].toLowerCase()]||'')+' '+found[2]
}
async function archiveAudio(query:string,signal?:AbortSignal){
 const terms=query.match(/[\p{L}\p{N}]+/gu)
 if(!terms)return []
 // Match actual titles or creators. A mention in a long description
 // or review should not crowd out recordings named by the producer.
 const words=terms.map(t=>'(title:"'+t+'" OR creator:"'+t+'")').join(' AND ')
 const args=new URLSearchParams({q:'mediatype:audio AND ('+words+') AND licenseurl:*',rows:'60',output:'json'})
 for(const k of ['identifier','title','licenseurl','creator'])args.append('fl[]',k)
 const reply=await catalogRead('https://archive.org/advancedsearch.php?'+args,'json',signal)
 if(!reply.response?.docs)throw Error('Archive search unavailable.')
 const result:CatalogEntry[]=[]
 for(const row of reply.response.docs){
  const license=archiveRights(row.licenseurl),identifier=row.identifier
  if(!license||typeof identifier!=='string'||!/^[a-z0-9][a-z0-9_.-]{0,159}$/i.test(identifier))continue
  const artist=catalogText(row.creator),name=catalogText(row.title)
  const title=(!artist||name.toLowerCase().startsWith(artist.toLowerCase())?name:[artist,name].filter(Boolean).join(' — ')).slice(0,480)
  if(title)result.push({identifier,key:crypto.randomUUID(),query,title,license,page:'https://archive.org/details/'+identifier,seconds:null})
 }
 const phrase=terms.join(' ').toLowerCase()
 const rank=r=>Number(r.title.toLowerCase().includes(phrase))*500-r.title.length
 return result.sort((a,b)=>rank(b)-rank(a))
}
async function archiveItem(identifier:string,signal:AbortSignal):Promise<CatalogEntry|null>{
 if(!/^[a-z0-9][a-z0-9_.-]{0,159}$/i.test(identifier))throw Error('Invalid archive identifier.')
 const {metadata:m}=await catalogRead('https://archive.org/metadata/'+identifier,'json',signal)
 if(m?.identifier!==identifier)throw Error('Archive item unavailable.')
 if(m.mediatype!=='audio')return null
 const title=[catalogText(m.creator),catalogText(m.title)].filter(Boolean).join(' — ').slice(0,480)
 return {identifier,query:title,key:crypto.randomUUID(),title,license:archiveRights(m.licenseurl),page:'https://archive.org/details/'+identifier,seconds:null}
}
async function archiveFile(row:CatalogEntry,signal?:AbortSignal){
 const data=await catalogRead('https://archive.org/metadata/'+row.identifier,'json',signal)
 if(data.metadata?.identifier!==row.identifier||data.metadata?.mediatype!=='audio'||archiveRights(data.metadata?.licenseurl)!==row.license||data.is_dark||data.metadata['access-restricted-item']==='true')throw Error('Catalog access changed.')
 const tokens=row.query.toLowerCase().match(/[\p{L}\p{N}]+/gu)||[]
 const files=data.files.filter(f=>typeof f.name==='string'&&/\.(mp3|ogg|flac|wav)$/i.test(f.name)&&!/[\\\/\x00-\x1f]/.test(f.name)&&!f.private&&Number(f.size)>0&&Number(f.size)<=catalogLimit&&catalogDuration(f.length)<=420)
 const score=f=>tokens.filter(t=>(f.name+' '+catalogText(f.title)).toLowerCase().includes(t)).length+(/\.mp3$/i.test(f.name)?.1:0)
 const file=files.sort((a,b)=>score(b)-score(a))[0]
 if(!file)throw Error('No supported audio within the size limit.')
 return {url:'https://archive.org/download/'+row.identifier+'/'+encodeURIComponent(file.name),title:catalogText(file.title)||catalogText(file.name.replace(/\.\w+$/,''))||row.title}
}
async function readCatalogTake(row:CatalogEntry,valid:()=>boolean,signal?:AbortSignal){
 const check=()=>{if(!valid()||signal?.aborted)throw Error('Catalog lookup stopped.')}
 check()
 const source=row.identifier?await archiveFile(row,signal):row
 check()
 const blob=await catalogRead(source.url,row.identifier?'archive':'commons',signal)
 check()
 const a:AudioAsset=await decode(new File([blob],source.title+'.audio'))
 check()
 if(secs(a)>420)throw Error('Choose a catalog recording under seven minutes.')
 a.source={license:row.license,page:row.page}
 return a
}
type CatalogProviderReport={id:string,status:'ok'|'unavailable',available?:number,returned:number}
async function discoverAudio(query:string,take:number,valid:()=>boolean,provider='both',signal?:AbortSignal,reports?:CatalogProviderReport[]){
 const project=p
 if(!valid()||typeof query!=='string'||query.trim().length<2||query.length>140||/[\x00-\x1f]|:\/\/|www\./i.test(query)||!Number.isInteger(take)||take<1||take>8)throw Error('Enter a public artist, title or musical description.')
 const providers=['commons','archive'].filter(id=>id===provider||provider==='both')
 if(!providers.length)throw Error('Choose a recording catalog.')
 const sources=await Promise.allSettled(providers.map(id=>id==='commons'?commonsAudio(query,[],signal):archiveAudio(query,signal)))
 if(!valid()||project!==p)throw Error('Search canceled.')
 if(typeof noteSourceUse==='function')sources.forEach((s,i)=>noteSourceUse(project.target,providers[i],
  s.status==='fulfilled'?{searches:1,results:s.value.length}:{errors:1}))
 if(sources.every(s=>s.status==='rejected'))throw Error(providers.length===1?'The catalog is unavailable. Please try again.':'Both catalogs are unavailable. Add a recording from your device.')
 const cache=catalogCache.get(p)||new Map<string,CatalogEntry>()
 catalogCache.set(p,cache)
 const result:CatalogRow[]=[]
 const counts=sources.map(()=>0)
 for(let i=0;i<take;i++)for(const [index,s] of sources.entries()){
  if(s.status!=='fulfilled'||!s.value[i]||result.length>=take)continue
  const item=s.value[i],{key,title,license,page,seconds}=item
  cache.set(key,item);result.push({key,title,license,page,seconds})
  counts[index]++
 }
 // A partial response must distinguish an empty catalog from a failed lookup.
 if(reports)sources.forEach((s,i)=>reports.push(s.status==='fulfilled'?
  {id:providers[i],status:'ok',available:s.value.length,returned:counts[i]}:
  {id:providers[i],status:'unavailable',returned:0}))
 while(cache.size>128)cache.delete(cache.keys().next().value)
 return result
}
async function acquireAudio(key:string,valid:()=>boolean,studio=false){
 const project=p,cache=catalogCache.get(p),row=cache?.get(key)
 if(!row||!valid())throw Error('Select a current search result.')
 const {license,page}=row
 const check=()=>{
  if(!valid()||p!==project||!cache.has(key))throw Error('Acquisition canceled.')
  if(p.refs.some(a=>a.source?.page===page))throw Error('This source is already in the project.')
  if(assets().length>128||!studio&&assets().filter(a=>a.source).length>=8)throw Error('Remove an online reference before adding another.')
 }
 check()
 const a=await readCatalogTake(row,()=>{check();return true})
 const seconds=secs(a)
 const limit=studio?projectAudioSeconds:1080
 if(assets().reduce((n,x)=>n+secs(x),seconds)>limit)throw Error('Keep the combined audio under '+(limit/60)+' minutes.')
 check()
 p.refs.push(a);cache.delete(key);dirty=true
 sniffSession++;sniffRunning=false;sniffResidual=false;sniffRank=null;sniffChoice=0
 saveInvestigationFinding({id:id(),note:a.name,reason:license+' · Reference added for listening. The recording has not yet been compared.',confidence:'Catalog recording',urls:[page]})
 render()
 if(typeof referenceArrived==='function')referenceArrived(a)
 return {asset:a.id,name:a.name,license,page,seconds}
}
function catalogDialog(){
 if(reviewSession||studioBridge.codexRunning||busy)return notify('Let the agent search during an investigation, or end the session to add a reference.')
 const project=p
 const agent=studioBridge.codexAvailable
 openDialog('Find a recording',`<div class="inspectTrack">
  ${agent?'<button class="btn primary" id="agentSearch">'+svg('ScanLine',16)+'Find sources with Codex'+'</button>':''}
  <label>Artist or title<input type="text" id="catalogQuery" maxlength="140" placeholder="Search or paste a YouTube link"></label>
  <div class="dialogActions"><button class="btn" id="videoSearch">YouTube</button><button class="btn" id="catalogSearch">Commons &amp; Archive</button></div>
  <p id="catalogStatus" role="status"></p><div id="catalogList"></div></div>`)
 if(agent)$('agentSearch').onclick=()=>analyzeCrateItem({asset:p.target,title:p.target.name})
 const field=$('catalogQuery'),status=$('catalogStatus'),list=$('catalogList'),search=$('catalogSearch')
 const valid=()=>p===project&&dialog.open&&field===$('catalogQuery')&&!reviewSession&&!studioBridge.codexRunning&&!busy
 field.focus()
 const youtube=$('videoSearch')
 field.oninput=()=>{youtube.textContent=parseCrateLink(field.value)?'Add from YouTube':'YouTube'}
 youtube.onclick=()=>{
  const cue=parseCrateLink(field.value)
  if(cue)return receiveStudioLink(cue,'reference')
  if(!field.value.trim()){field.focus();return}
  window.open('https://www.youtube.com/results?search_query='+encodeURIComponent(field.value.trim()),'_blank','noopener,noreferrer')
 }
 field.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();(parseCrateLink(field.value)?youtube:search).click()}}
 search.onclick=async()=>{
  search.disabled=true;list.replaceChildren();status.textContent='Searching both catalogs…'
  try{
   const rows=await discoverAudio(field.value.trim(),8,valid)
   if(!valid())return
   status.textContent=rows.length?'Choose a recording to add to References.':'No eligible recordings found. Try another title or add a file.'
   list.innerHTML=rows.map((r,i)=>`<div class="row"><div><a href="${esc(r.page)}" target="_blank" rel="noopener noreferrer">${esc(r.title)}</a><small>${esc(r.license)} · ${r.page.includes('commons.wikimedia')?'Commons':'Internet Archive'}${r.seconds?' · '+timecode(r.seconds):''}</small></div><div class="spacer"></div><button class="btn compact" data-acquire="${i}">Add</button></div>`).join('')
   for(const btn of list.querySelectorAll('[data-acquire]'))btn.onclick=async()=>{
    const row=rows[+btn.dataset.acquire]
    search.disabled=true;for(const b of list.querySelectorAll('button'))b.disabled=true
    status.textContent='Loading '+row.title+'…'
    try{
     await acquireAudio(row.key,valid)
     if(valid()){dialog.close();notify('Reference ready. Select a passage and press Compare.')}
    }catch(e){if(valid())status.textContent=e.message||'Recording unavailable.'}
    finally{search.disabled=false;for(const b of list.querySelectorAll('button'))b.disabled=false}
   }
  }catch(e){if(valid())status.textContent=e.message}
  finally{search.disabled=false}
 }
}

