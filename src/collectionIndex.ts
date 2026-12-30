// A public collection contains video IDs and attribution metadata only.
// It never populates the audio table, crate, pending imports or sample map.
type ListSource={playlist?:string,channel?:string}
type TitleList={id:string,title:string,owner:string,count:number,rows:SourceVideo[]}
type TitleGroup={key:string,source:ListSource,title:string,updated:string,lists:TitleList[],missing:number}
function parseCollectionURL(text:string):ListSource|null{
 try{
  const raw=text.trim()
  if(!raw||raw.length>4096||/[\s\\]/.test(raw))return null
  const u=new URL(/^https?:\/\//i.test(raw)?raw:'https://'+raw)
  if(!/^(?:(?:www|m|music)\.)?youtube\.com$/.test(u.hostname)||u.username||u.password||u.port||!/^https?:$/.test(u.protocol))return null
  const path=decodeURIComponent(u.pathname).replace(/\/$/,'')
  const id=u.searchParams.get('list')
  if(path==='/playlist'&&id&&/^(?:PL|OLAK5uy_|UU|FL)[\w-]{6,90}$/.test(id))return {playlist:id}
  const channel=path.match(/^\/(@[\p{L}\p{M}\p{N}_-][\p{L}\p{M}\p{N}_.-]{1,58})(?:\/playlists)?$/u)?.[1]||
   path.match(/^\/channel\/(UC[\w-]{22})(?:\/playlists)?$/)?.[1]
  return channel&&!channel.includes('..')?{channel}:null
 }catch{return null}
}
function collectionURL(source:ListSource){
 return 'https://www.youtube.com/'+(source.channel?(source.channel[0]==='@'?source.channel:'channel/'+source.channel)+'/playlists':'playlist?list='+source.playlist)
}
const collectionKey=(source:ListSource)=>source.playlist||source.channel?.startsWith('@')&&source.channel.toLowerCase()||source.channel
async function loadTitleGroup(source:ListSource,getPage,progress,signal):Promise<TitleGroup>{
 const lists:TitleList[]=[]
 let title='',missing=0
 async function pages(key:ListSource){
  let start=0,count=0,title='',owner=''
  const rows=new Map()
  for(;;){
   signal.throwIfAborted()
   const page=await getPage({...key,start},signal)
   signal.throwIfAborted()
   if(!Array.isArray(page?.rows)||page.rows.length>500||!Number.isSafeInteger(page.count)||page.count<page.rows.length||
     page.count>500||page.next!==null&&page.next!==start+500)throw Error('Update the Mac helper and try again.')
   for(const row of page.rows)rows.set(row.id,row)
   if(!start){title=page.title;owner=page.owner}
   count+=page.count
   if(page.next===null)break
   start=page.next
   progress(title+' · '+count+' entries checked')
  }
  if(!rows.size)throw Error('No public titles were available for this collection.')
  return {title,owner,count,rows:[...rows.values()]}
 }
 if(source.channel){
  const catalog=await pages(source)
  title=catalog.owner||catalog.title||source.channel
  missing=catalog.count-catalog.rows.length
  for(const [i,entry] of catalog.rows.entries()){
   progress((i+1)+' / '+catalog.rows.length+' · '+entry.title)
   try{
    const list=await pages({playlist:entry.id})
    lists.push({...list,id:entry.id,title:list.title||entry.title})
   }catch(e){
    signal.throwIfAborted()
    if(!e.unavailable)throw e
    missing++
   }
  }
 }else{
  const list=await pages(source)
  lists.push({...list,id:source.playlist})
  title=list.title
 }
 if(!lists.length)throw Error('This channel has no readable public playlists.')
 return {key:collectionKey(source),source,title,updated:new Date().toISOString(),lists,missing}
}
function collectionWords(text:string){
 return text.normalize('NFKD').toLowerCase().replace(/[\u0300-\u036f'’]/g,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim()
}
function indexTitleGroups(groups:TitleGroup[]){
 const videos=new Map(),lists=new Map()
 let total=0
 for(const group of groups)for(const list of group.lists){
  if(lists.has(list.id))continue
  lists.set(list.id,list.title)
  total+=list.count
  for(const row of list.rows){
   if(!videos.has(row.id))videos.set(row.id,{row,origins:new Map(),words:collectionWords(row.title+' '+row.channel)})
   const item=videos.get(row.id)
   item.origins.set(list.id,{id:list.id,title:list.title,owner:list.owner,group:group.key,
     words:collectionWords(list.title+' '+list.owner+' '+group.title)})
  }
 }
 const terms=new Map<string,number>()
 for(const {words} of videos.values())for(const word of new Set<string>(words.split(' ')))terms.set(word,(terms.get(word)||0)+1)
 return {videos,lists,terms,total}
}
function lookupTitles(index,query:string,listId='',interactive=false){
 const exactId=interactive&&(index.videos.has(query.trim())?query.trim():
  query.trim().match(/^(?:https?:\/\/)?(?:(?:(?:www|m|music)\.)?youtube\.com\/(?:watch\?(?:[\w-]+=[^&]*&)*v=|shorts\/)|youtu\.be\/)([\w-]{11})(?:[?&#]|$)/i)?.[1])
 const phrase=exactId?'':collectionWords(query)
 const stop=new Set(['the','a','an','i','to','you','my','of','on','and','by','for','in','is','it','me','with','from','audio','official','original','version','video','youtube','recording','records','track','song','sample','samples','label','music'])
 const all=[...new Set(phrase.split(' ').filter(Boolean))]
 const tokens=all.filter(w=>!stop.has(w))
 if(all.length&&!tokens.length)tokens.push(...all)
 const rows=[]
 for(const {row,origins,words} of index.videos.values()){
  if(exactId&&row.id!==exactId)continue
  if(listId&&!origins.has(listId))continue
  const playlists=Array.from(origins.values(),({id,title,owner})=>({id,title,owner}))
  let score=0
  if(phrase){
   const match=' '+words+' ',exact=match.includes(' '+phrase+' ')
   const tags=' '+Array.from(origins.values(),o=>o.words).join(' ')+' '
   let hits=0
   for(const w of tokens){
    if(match.includes(' '+w+' ')){
     score+=Math.log(1+index.videos.size/(index.terms.get(w)||1))
     hits++
    }else if(tags.includes(' '+w+' ')){score+=.6;hits++}
   }
   if(exact)score+=18
   else if(interactive&&(match.includes(phrase)||tags.includes(phrase)))score+=2
   else if(!hits||hits<Math.min(2,tokens.length)||hits*2<tokens.length)continue
   if(!interactive&&tokens.every(w=>stop.has(w))&&!exact)continue
  }
  rows.push({score,info:{...row,playlists}})
 }
 if(phrase)rows.sort((a,b)=>b.score-a.score)
 return rows.map(r=>r.info)
}
// Cross-reference only recordings the audio engine has already matched.
// Links explain the title lookup. The file itself supplies the timing.
function matchedPlaylistTitles(asset,index){
 const linked=index.videos.get(asset.youtube?.id)
 if(linked)return [linked.row]
 const ids=asset.name.match(/(?:^|\[)([\w-]{11})(?:\]|$)/)
 const exact=ids&&index.videos.get(ids[1])
 if(exact)return [exact.row]
 const clean=s=>collectionWords(s.replace(/\.(?:wmv|mp[34]|wav|flv|avi|flac)$/i,''))
 const name=clean(asset.name)
 if(name.length<10||name.split(' ').length<3)return []
 return lookupTitles(index,asset.name).filter(v=>clean(v.title)===name||clean(v.channel+' '+v.title)===name).slice(0,4)
}
