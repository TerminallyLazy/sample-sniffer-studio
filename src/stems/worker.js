// SPDX-License-Identifier: MIT
// This worker has one network operation: reading pinned, public model parts
// from its own origin. Input audio and questions stay in transferred buffers.
const modelCacheName='sample-sniffer-weights-v1'
async function verifiedShard(bytes,digest,length){
 if(bytes.byteLength!==length)return false
 const hash=await crypto.subtle.digest('SHA-256',bytes)
 return Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('')===digest
}
async function loadShards(manifest,load,update){
 let cache
 try{cache=await caches.open(modelCacheName)}catch{}
 const total=manifest.shards.reduce((sum,[,n])=>sum+n,0)
 let index=0,loaded=0,fetched=0,failed=false,stored=0
 async function next(){
  while(!failed){
   const part=manifest.shards[index++]
   if(!part)return
   const [id,size,entries]=part
   const url=self.origin+'/models/'+id
   let bytes,hit=false
   if(cache){
    try{
     const r=await cache.match(url)
     if(r){
      const data=await r.arrayBuffer()
      if(await verifiedShard(data,id,size)){bytes=data;hit=true}
      else await cache.delete(url)
     }
    }catch{}
   }
   if(!hit){
    for(let retry=0;retry<3;retry++){
     try{
      const r=await fetch(url,{cache:'no-store',mode:'same-origin',redirect:'error',referrerPolicy:'no-referrer'})
      if(!r.ok)throw Error('Model file unavailable.')
      const data=await r.arrayBuffer()
      if(!await verifiedShard(data,id,size))throw Error('Model file did not pass verification.')
      bytes=data;fetched+=size;break
     }catch(err){
      if(retry===2){failed=true;throw Error('Could not load the model. Check the connection and try again.')}
      await new Promise(resolve=>setTimeout(resolve,300*(retry+1)))
     }
    }
    if(cache){
     try{await cache.put(url,new Response(bytes));stored+=size}catch{}
    }
   }else stored+=size
   if(failed)return
   load(bytes,entries)
   loaded+=size
   update({loaded,total,fetched,stored})
  }
 }
 await Promise.all(Array.from({length:3},next))
 return {total,stored,fetched}
}
let network,engine
const send=detail=>self.postMessage(detail)
const decodeCPU=()=>Uint8Array.from(atob(cpuProgram),c=>c.charCodeAt(0))
async function handleModel(data){
 if(data.task==='intent'){
  engine=await openStemCPU(decodeCPU())
  const text=createSentenceEncoder(engine)
  await loadShards(intentManifest,text.load,progress=>send({progress}))
  const result=text.classify(data.question)
  send({result})
  return
 }
 if(data.task==='open'){
  if(!data.cpu){
   try{engine=await openStemGPU()}catch{}
  }
  if(!engine){
   engine=await openStemCPU(decodeCPU())
  }
  send({device:engine.device})
  network=createStemNetwork(engine,(stage,done,total)=>send({stage,done,total}))
  const storage=await loadShards(weightManifest,network.load,progress=>send({progress}))
  await engine.step(true)
  send({ready:true,device:engine.device,storage})
  return
 }
 if(data.task==='separate'){
  const input=data.pcm
  if(!network||!(input instanceof Float32Array)||input.length<22050||input.length>64*44100||!input.every(Number.isFinite))
   throw Error('Choose 0.5 to 64 seconds per section.')
  const vocals=await separateSong(input,network.separate,(part,count)=>send({part,count}))
  self.postMessage({vocals},[vocals.buffer])
  return
 }
 throw Error('Unknown browser model operation.')
}
self.onmessage=event=>{
 handleModel(event.data).catch(error=>{
  engine?.close()
  send({problem:error?.message||'The model stopped.',device:engine?.device})
 })
}
