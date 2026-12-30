// A direct lookup accepts just a public identifier. Match a playlist
// entry to the bundled directory locally before contacting the Site.
async function browserFingerprint(row,signal:AbortSignal){
 const credits=await creditLibrary.load()
 signal.throwIfAborted()
 let choices
 if(row.recordingId)choices=credits.filter(r=>r.mbid===row.recordingId&&r.seconds)
 else{
  const keys=new Set(signaturePairs(row).map(([artist,title])=>catalogName(artist)+'\n'+catalogName(title)))
  if(!keys.size)return {status:'no-recording'}
  const delta=r=>Math.abs(r.seconds-row.seconds)-Math.log2(1+r.appearances)
  choices=credits.filter(r=>signatureDurationFits(row.seconds,r.seconds)&&keys.has(catalogName(r.artist)+'\n'+catalogName(r.title))).sort((a,b)=>delta(a)-delta(b))
  if(new Set(choices.map(c=>catalogName(c.artist)+'\n'+catalogName(c.title))).size>1)return {status:'ambiguous'}
 }
 if(!choices.length)return {status:'no-recording'}
 const recordingId=choices[0].mbid
 const response=await fetch('/catalog/fingerprint',{method:'POST',mode:'same-origin',referrerPolicy:'no-referrer',redirect:'error',
  headers:{'Content-Type':'application/json'},body:JSON.stringify({recordingId}),signal:AbortSignal.any([signal,AbortSignal.timeout(105000)])})
 const result=await response.json()
 if(!response.ok)throw Error(result.error||'Fingerprint lookup unavailable.')
 if(result.status==='found'){
  if(result.record?.mbid!==recordingId)throw Error('Fingerprint belongs to a different edition.')
  if(!row.recordingId){
   if(!signatureDurationFits(row.seconds,result.record.seconds))return {status:'no-print'}
   result.record.videos=[row.id]
  }
 }
 return result
}
