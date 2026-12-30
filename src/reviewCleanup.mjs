// One page per visit, shared across Worker instances. A stopped pass leaves
// its cursor in place so the next visitor can retry after the lease expires.
export async function sweepReviewStorage(bucket){
 if(!bucket?.list)return
 const now=Date.now(),minute=60000,marker='review/.sweep-v1',lock='review/.lease-v1',limit=24
 // These are the only keys session.mjs creates. The bare key holds media.
 const suffixes=['','/stage','/activity','/command','/window','/result','/state']
 try{
  const prior=await bucket.get(marker)
  const saved=prior?await prior.json():null
  if(saved?.next>now)return
  const cursor=typeof saved?.cursor==='string'?saved.cursor:null
  // Separate keys avoid back-to-back writes to a single R2 object. A late
  // worker cannot replace a checkpoint that another visitor has advanced.
  const condition=object=>({onlyIf:object?{etagMatches:object.etag}:{etagDoesNotMatch:'*'}})
  const lease=await bucket.get(lock)
  if(lease&&await lease.json()>now)return
  if(!await bucket.put(lock,String(now+minute),condition(lease)))return
  const write=(cursor,delay)=>bucket.put(marker,JSON.stringify({cursor,next:now+delay}),condition(prior))
  let page
  try{
   page=await bucket.list({prefix:'review/',limit,...(cursor&&{cursor})})
  }catch{
   // A rejected continuation token must not block all future passes.
   if(cursor)await write(null,minute)
   return
  }
  const groups=new Map(),remove=[]
  for(const item of page.objects.slice(0,limit)){
   const match=/^(review\/[0-9a-f]{32})(.*)$/.exec(item.key)
   if(!match||!suffixes.includes(match[2]))continue
   // Review codes are single-use. Even the oldest part must be past a
   // complete 30-minute review plus a grace period before we inspect it.
   if(item.uploaded instanceof Date&&item.uploaded.getTime()>now-35*minute)continue
   if(!groups.has(match[1]))groups.set(match[1],[])
   groups.get(match[1]).push(item)
  }
  for(const [root,items] of groups){
   try{
    const state=await bucket.get(root+'/state')
    if(state===null){
     // /state is written last. An interrupted start or partial delete may
     // strand files. Remove only the individual keys R2 dates over a day old.
     for(const item of items)if(item.uploaded instanceof Date&&item.uploaded.getTime()<=now-1440*minute)remove.push(item.key)
     continue
    }
    const expires=(await state.json())?.expires
    if(Number.isSafeInteger(expires)&&expires>0&&expires<=now-5*minute)
     for(const suffix of suffixes)remove.push(root+suffix)
   }catch{
    // A failed read or malformed state is not evidence of expiry.
   }
  }
  if(remove.length)await bucket.delete(remove)
  const next=page.truncated?page.cursor:null
  await write(next,next?minute:5*minute)
 }catch{
  // Cleanup is best effort and must never fail a page visit.
 }
}
