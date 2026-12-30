// Shared by the Site and the desktop companion. Read public acoustic
// measurements only. The caller selects the service and owns its throttle.
import {catalogName,signatureDurationFits,recordingSupport} from './signature-titles.mjs'
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i
function issue(message,status=502){throw Object.assign(Error(message),{status})}

const clock=text=>text.split(':').reduce((a,t)=>a*60+Number(t),0)
// The fingerprint with the most submissions can be a different song or
// a cover. A competing credit with at least as much support needs review.
// Allow common extended titles and added artist names on the same release.
function disputedRecording(support){
 if(!support||support.current.count>support.other.count)return false
 const parts=r=>r.credit.split(' — ').map(catalogName)
 const [artist,title]=parts(support.current),[other,track]=parts(support.other)
 if(!artist||!title||!other||!track)return true
 const longer=(a,b)=>a.length>=5&&b.startsWith(a+' ')
 if(artist===other&&(longer(title,track)||longer(track,title)))return false
 if(title===track&&(' '+artist+' ').includes(' '+other+' '))return false
 if(title===track&&(' '+other+' ').includes(' '+artist+' '))return false
 return true
}
export function printForRecording(page,seconds,exclude=new Set(),mbid,disputed=new Set()){
 if(!page||page.includes('No AcoustIDs are linked'))return
 const candidates=[]
 const rows=[...page.matchAll(/<tr data-letter=[^>]*>([\s\S]*?)<\/tr>/g)]
 if(!rows.length)issue('AcoustID returned an unfamiliar recording page.')
 for(const [,block] of rows){
  const acoustid=block.match(/href="\/track\/([0-9a-f-]{36})"/i)?.[1]
  const id=block.match(/href="\/fingerprint\/(\d{1,12})"/)?.[1]
  const values=[...block.matchAll(/<td class="num">([^<]+)<\/td>/g)]
  if(!uuid.test(acoustid)||!id||exclude.has(Number(id))||values.length<2)continue
  const durations=(values[1][1].match(/\d+:\d+(?::\d+)?/g)||[]).map(clock)
  const count=Number(values[0][1].replaceAll(',',''))
  if(!durations.length||!Number.isFinite(count))continue
  const delta=Math.min(...durations.map(n=>Math.abs(n-seconds)))
  if(delta>Math.max(15,seconds*.1))continue
  candidates.push({acoustid,print:Number(id),rank:delta/5-Math.log2(1+count)})
 }
 for(const candidate of candidates.sort((a,b)=>a.rank-b.rank)){
  if(!disputedRecording(recordingSupport(page,candidate.acoustid,mbid)))return candidate
  disputed.add(candidate.print)
 }

}

// Standard fpcalc / Chromaprint algorithm 1 encoding. The on-disk catalog
// contains the same measurements as the contributor page, in compact form.
export function encodePrint(values){
 if(!Array.isArray(values)||values.length<11||values.length>65535||
    values.some(n=>!Number.isInteger(n)||n< -2147483648||n>4294967295))issue('Invalid acoustic measurements.')
 const bytes=new Uint8Array(4+Math.ceil(values.length*16))
 bytes[0]=1;bytes[1]=values.length>>>16;bytes[2]=values.length>>>8;bytes[3]=values.length
 const tails=[]
 let at=32,previous=0
 function put(value,count){
  const index=at>>>3,offset=at&7
  bytes[index]|=value<<offset
  if(offset+count>8)bytes[index+1]|=value>>>(8-offset)
  at+=count
 }
 for(const value of values){
  let change=(value^previous)>>>0,prior=0
  while(change){
   const bit=32-Math.clz32(change&-change),delta=bit-prior
   put(Math.min(delta,7),3)
   if(delta>=7)tails.push(delta-7)
   change&=change-1;prior=bit
  }
  put(0,3);previous=value
 }
 at=Math.ceil(at/8)*8
 for(const tail of tails)put(tail,5)
 let result=''
 for(let i=0;i<Math.ceil(at/8);i+=16384)result+=String.fromCharCode(...bytes.subarray(i,Math.min(i+16384,Math.ceil(at/8))))
 return btoa(result).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')
}

export function parsePublicPrint(page,seconds){
 if(!page)return
 const time=page.match(/File length<\/div><div class="value">([0-9:]+)</)?.[1]
 const raw=page.match(/data-fp="(\[[\s0-9,\-]+\])"/)?.[1]
 if(!time||!raw)issue('AcoustID returned an unfamiliar fingerprint page.')
 const duration=clock(time)
 if(!signatureDurationFits(seconds,duration))return
 let frames
 try{frames=JSON.parse(raw)}catch{issue('AcoustID returned invalid measurements.')}
 if(frames.length<12||frames.length*1365/11025>duration+1||new Set(frames).size<Math.min(15,frames.length/2))return
 return {seconds:duration,frames:frames.length,signature:encodePrint(frames)}
}
export async function lookupDescriptors(choices,seconds,videos,read){
 const checked=new Set(),disputed=new Set()
 for(const {artist,title,mbid} of choices.slice(0,2)){
  const page=await read('mbid/'+mbid)
  // The representative fingerprint can belong to another edit.
  for(let attempt=0;attempt<2;attempt++){
   const info=printForRecording(page,seconds,checked,mbid,disputed)
   if(!info)break
   const {acoustid,print}=info
   checked.add(print)
   const detail=await read('fingerprint/'+print)
   if(!detail)continue
   const track=detail.match(/Part of track\s*<a[^>]*href="\/track\/([a-f0-9-]{36})"/i)?.[1]
   if(track!==acoustid){disputed.add(print);continue}
   const record=parsePublicPrint(detail,seconds)
   if(record)return {status:'found',record:{artist,title,mbid,acoustid,print,videos,...record}}
  }
 }
 return {status:disputed.size?'ambiguous':'no-print'}
}
