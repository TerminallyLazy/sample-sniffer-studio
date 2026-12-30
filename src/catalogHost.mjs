// Browser-only catalog lookup. The only input crossing the network is
// an existing public MusicBrainz recording ID from the bundled directory.
// Never accept an address, audio, filenames, prompts or project data.
function createCatalogResolver(directory,resolve){
 const bad=(message,status)=>{throw Object.assign(Error(message),{status})}
 const reply=(value,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}})
 const busy=()=>bad('The public fingerprint service is busy. Try again later.',429)
 const pause=ms=>new Promise(next=>setTimeout(next,ms))
 // Coordinate cold requests across worker instances, including simultaneous
 // visitors. Do not reserve future calls on behalf of an abandoned request.
 async function slot(bucket,signal){
  const key='metadata/acoustid/next'
  for(let turn=0;turn<3;turn++){
   signal?.throwIfAborted()
   const prior=await bucket.get(key)
   const wait=prior?Number(await prior.text())-Date.now():0
   if(wait>12000)busy()
   if(wait>0){await pause(wait+30);continue}
   const onlyIf=prior?{etagMatches:prior.etag}:{etagDoesNotMatch:'*'}
   if(await bucket.put(key,String(Date.now()+10600),{onlyIf}))return
  }
  busy()
 }
 async function read(bucket,path,signal){
  if(!/^(?:mbid\/[a-f0-9-]{36}|fingerprint\/[0-9]{1,12})$/.test(path))bad('Unknown catalog entry.',400)
  await slot(bucket,signal)
  const timer=AbortSignal.timeout(15000)
  const res=await fetch('https://acoustid.org/'+path,{method:'GET',redirect:'error',credentials:'omit',
   headers:{Accept:'text/html','User-Agent':'SampleSniffer/41.0 (https://sample-sniffer-studio.terminallylazy.chatgpt.site/)'},
   signal:signal?AbortSignal.any([timer,signal]):timer})
  if(!res.ok){
   await res.body?.cancel()
   if(res.status===404||res.status===410)return ''
   if([403,429,503].includes(res.status)){
    const retry=res.headers.get('retry-after')||''
    const when=/^\d+$/.test(retry)?Date.now()+Number(retry)*1000:Date.parse(retry)||0
    await bucket.put('metadata/acoustid/next',String(Math.max(Date.now()+60000,when)))
    busy()
   }
   bad('The public fingerprint service is unavailable.',502)
  }
  if(!res.headers.get('content-type')?.startsWith('text/html'))bad('Unexpected catalog response.',502)
  const decoder=new TextDecoder()
  let text='',length=0
  for await(const chunk of res.body){
   length+=chunk.byteLength
   if(length>2097152)bad('This public catalog entry is too large.',502)
   text+=decoder.decode(chunk,{stream:true})
  }
  return text+decoder.decode()
 }
 return async function hostedFingerprint(req,env){
  const headers=req.headers
  if(req.method!=='POST')return reply({error:'Use POST.'},405)
  if(headers.get('origin')!==new URL(req.url).origin||headers.get('content-type')!=='application/json')return reply({error:'Use Sources & tools.'},403)
  if(!/^\d+$/.test(headers.get('content-length')||'')||Number(headers.get('content-length'))>96)return reply({error:'Choose one recording.'},413)
  try{
   const raw=await req.json().catch(()=>null)
   if(!raw||Object.keys(raw).length!==1||typeof raw.recordingId!=='string'||!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(raw.recordingId))
    bad('Choose a recording from the directory.',400)
   const key='metadata/recordings/v1/'+raw.recordingId
   const cached=await env.BUCKET.get(key)
   if(cached){
    const entry=await cached.json()
    if(entry.until>Date.now())return reply(entry.result)
   }
   const record=await directory(raw.recordingId)
   if(!record)bad('Choose a timed recording from the directory.',400)
   const result=await resolve([record],record.seconds,[],path=>read(env.BUCKET,path,req.signal))
   const days=result.status==='found'?14:1
   await env.BUCKET.put(key,JSON.stringify({until:Date.now()+days*86400000,result}))
   return reply(result)
  }catch(e){
   if([400,429,502].includes(e.status))return reply({error:e.message},e.status)
   return reply({error:'Fingerprint lookup unavailable. The built-in catalog is still searchable.'},503)
  }
 }
}
async function lookupBundledCredit(id){
 // Use the same compressed data as the searchable directory in the UI.
 const bytes=Uint8Array.from(atob(studioCreditZip),c=>c.charCodeAt(0))
 const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
 const groups=await new Response(stream).json()
 for(const [artist,rows] of groups){
  for(const [title,mbid,seconds] of rows){
   if(mbid===id&&Number.isInteger(seconds)&&seconds>0&&seconds<=86400&&artist.length<=240&&title.length<=320)
    return {artist,title,mbid,seconds}
  }
 }
}
const resolveHostedFingerprint=createCatalogResolver(lookupBundledCredit,lookupDescriptors)
