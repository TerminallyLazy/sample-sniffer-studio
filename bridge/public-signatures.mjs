// Public, precomputed acoustic descriptors only. No media input, arbitrary
// destinations, credentials, or query derived from a song in the studio.
import {setTimeout as wait} from 'node:timers/promises'
import {catalogName,signaturePairs,signatureDurationFits} from './signature-titles.mjs'
import {lookupDescriptors} from './descriptor.mjs'
export {printForRecording,encodePrint,parsePublicPrint} from './descriptor.mjs'

const client='SampleSniffer/32.0 (https://sample-sniffer-studio.terminallylazy.chatgpt.site/)'
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i
const valid=(value,limit)=>typeof value==='string'&&value.trim()&&value.length<=limit&&!/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(value)
function issue(message,status=502){throw Object.assign(Error(message),{status})}

// New lookups share one throttle per service in this companion process.
// Respect Retry-After as well as the spacing of ordinary successful reads.
const mb={name:'MusicBrainz',url:'https://musicbrainz.org/ws/2/recording?',type:'application/json',gap:1300,next:0}
const ac={name:'AcoustID',url:'https://acoustid.org/',type:'text/html',gap:10600,next:0}
async function get(service,path,signal,attempt=0){
 const pause=service.next-Date.now()
 const unavailable=service.name+' is busy. Try again later.'
 if(pause>40000)issue(unavailable,429)
 if(pause>0)await wait(pause,null,{signal})
 signal.throwIfAborted()
 service.next=Date.now()+service.gap
 try{
  const response=await fetch(service.url+path,{credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',
   headers:{'User-Agent':client,Accept:service.type},signal:AbortSignal.any([signal,AbortSignal.timeout(15000)])})
  if(!response.ok){
   await response.body?.cancel()
   if(response.status===404||response.status===410)return ''
   if([403,429,503].includes(response.status)){
    const text=response.headers.get('retry-after')||''
    const interval=/^\d+$/.test(text)?Number(text)*1000:Date.parse(text)-Date.now()
    const delay=Math.max(Number.isFinite(interval)?interval:0,response.status===503?4000*2**attempt+Math.random()*1500:60000)
    service.next=Math.max(service.next,Date.now()+delay)
    if(service===mb&&response.status===503&&attempt<4&&delay<=40000)return get(service,path,signal,attempt+1)
    issue(unavailable,429)
   }
   issue(service.name+' returned HTTP '+response.status+'. Try again later.')
  }
  if(!response.headers.get('content-type')?.startsWith(service.type)){
   await response.body?.cancel()
   issue('Unexpected response from '+service.name+'.')
  }
  const data=[]
  let size=0
  for await(const chunk of response.body){
   size+=chunk.length
   if(size>2*1024*1024)issue('The '+service.name+' entry is too large for this lookup.')
   data.push(chunk)
  }
  return Buffer.concat(data).toString('utf8')
 }catch(e){
  signal.throwIfAborted()
  if(e.status)throw e
  issue('Could not reach '+service.name+'. Check the connection and try again.')
 }
}

function rankRecordings(row,pairs,items){
 const rows=new Map()
 const keys=pairs.map(([a,t])=>catalogName(a)+'\n'+catalogName(t))
 for(const {artist,title,mbid,seconds,appearances} of items){
  if(!uuid.test(mbid)||!valid(artist,240)||!valid(title,320))continue
  const index=keys.indexOf(catalogName(artist)+'\n'+catalogName(title))
  if(index<0||seconds&&!signatureDurationFits(row.seconds,seconds))continue
  const rank=index*1.25+(seconds?Math.abs(seconds-row.seconds):12)-Math.log2(1+appearances)
  rows.set(mbid,{artist,title,mbid,rank})
 }
 return [...rows.values()].sort((a,b)=>a.rank-b.rank)
}

export function findCatalogRecordings(row,pairs,items){
 const candidates=[]
 for(const item of items){
  if(!uuid.test(item?.id)||item.video||!Array.isArray(item['artist-credit']))continue
  // Don't substitute a performance, mix or short edit for a studio cut.
  if(/\b(live|karaoke|demo|edit|instrumental|remix|mix|alternate|cover|performance)\b/i.test(item.disambiguation||''))continue
  const artist=item['artist-credit'].map(c=>(c?.name||'')+(c?.joinphrase||'')).join('').trim()
  candidates.push({artist,title:item.title,mbid:item.id,seconds:item.length/1000,appearances:item.releases?.length||0})
 }
 return rankRecordings(row,pairs,candidates)
}

// Small CC0 directory of recording IDs for artists in the starting
// collections. This avoids an online title search for known records.
// A name match still needs a real fingerprint and a local sound comparison.
let directory
export async function directoryRecordings(row,pairs){
 if(!directory){
  const {credits}=await import('./credit-directory.mjs')
  directory=new Map()
  for(const [artist,items] of credits){
   const key=catalogName(artist)
   if(!directory.has(key))directory.set(key,[])
   directory.get(key).push([artist,items])
  }
 }
 const candidates=[]
 for(const key of new Set(pairs.map(pair=>catalogName(pair[0])))){
  for(const [artist,items] of directory.get(key)||[]){
   for(const [title,mbid,seconds,appearances] of items)candidates.push({artist,title,mbid,seconds,appearances})
  }
 }
 return rankRecordings(row,pairs,candidates)
}

// Only locally bundled recording IDs can start a lookup. A caller cannot
// supply a title, an artist, a duration, a path or an external location.
let byRecording
export async function directoryEntry(id){
 if(typeof id!=='string'||!uuid.test(id))return
 if(!byRecording){
  const {credits}=await import('./credit-directory.mjs')
  byRecording=new Map()
  for(const [artist,items] of credits)for(const [title,mbid,seconds] of items){
   if(Number.isInteger(seconds)&&seconds>0&&seconds<=86400&&valid(artist,240)&&valid(title,320))
    byRecording.set(mbid,{artist,title,mbid,seconds})
  }
 }
 return byRecording.get(id)
}
function publicDescriptor(choices,seconds,videos,signal){
 return lookupDescriptors(choices,seconds,videos,path=>get(ac,path,signal))
}
export async function lookupCatalogPrint(row,signal){
 if(!row||!Object.hasOwn(row,'recordingId'))return lookupPublicPrint(row,signal)
 if(Object.keys(row).length!==1)issue('Choose a recording from the MusicBrainz directory.',400)
 const choice=await directoryEntry(row.recordingId)
 if(!choice)issue('Choose a timed recording from the MusicBrainz directory.',400)
 if(active)issue('A public fingerprint lookup is already running.',409)
 signal.throwIfAborted()
 active=true
 try{return await publicDescriptor([choice],choice.seconds,[],signal)}
 finally{active=false}
}
let active=false
export async function lookupPublicPrint(row,signal,focus){
 if(!row||Object.keys(row).sort().join(',')!=='channel,id,seconds,title'||
    !/^[\w-]{11}$/.test(row.id)||typeof row.id!=='string'||!valid(row.title,320)||!valid(row.channel,240)||
    !Number.isInteger(row.seconds)||row.seconds<=0||row.seconds>86400)issue('Choose a public playlist entry with a duration.',400)
 if(active)issue('A public fingerprint lookup is already running.',409)
 active=true
 try{
  const pairs=focus?[focus]:signaturePairs(row)
  if(!pairs.length)return {status:'no-recording'}
  let choices=await directoryRecordings(row,pairs)
  if(!choices.length){
   const quote=v=>'"'+v.replace(/["\\]/g,' ').replace(/\s+/g,' ').trim()+'"'
   const query=pairs.map(([a,b])=>'(artist:'+quote(a)+' AND recording:'+quote(b)+')').join(' OR ')
   let raw
   try{raw=await get(mb,new URLSearchParams({query,fmt:'json',limit:'30'}).toString(),signal)}
   catch(error){
    // The next playlist entry may have a local recording ID. Skip the
    // unavailable service during backoff, without caching a false miss.
    if(!focus&&error.status===429)return {status:'deferred'}
    throw error
   }
   let data
   try{data=JSON.parse(raw)}catch{}
   if(!Array.isArray(data?.recordings))issue('MusicBrainz did not return a recording list.')
   choices=findCatalogRecordings(row,pairs,data.recordings)
  }
  if(!choices.length)return {status:'no-recording'}
  const best=choices[0]
  if(choices.some(other=>catalogName(other.artist)!==catalogName(best.artist)||catalogName(other.title)!==catalogName(best.title)))
   return {status:'ambiguous'}
  return await publicDescriptor(choices,row.seconds,[row.id],signal)
 }finally{active=false}
}
