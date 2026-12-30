// SPDX-License-Identifier: MIT
// Immutable open model assets. This route has no account data, URL inputs,
// audio upload or inference. The browser validates each part again on read.
async function modelAsset(request,env,path){
 const digest=path.slice(8),length=studioWeights[digest]
 if(!/^[0-9a-f]{64}$/.test(digest)||!Number.isSafeInteger(length))return new Response(null,{status:404})
 const key='models/q8/'+digest
 if(request.method==='GET'||request.method==='HEAD'){
  const asset=await (request.method==='HEAD'?env.BUCKET.head(key):env.BUCKET.get(key))
  if(!asset||asset.size!==length)return new Response(null,{status:404})
  return new Response(asset.body??null,{headers:{
   'Content-Type':'application/octet-stream','Content-Length':String(length),
   'X-Content-Type-Options':'nosniff','Cache-Control':'private, max-age=31536000, immutable',
   'Cross-Origin-Resource-Policy':'same-origin',ETag:'"'+digest+'"'
  }})
 }
 // The private release step can seed only the exact published model bytes.
 // Leave this switch unset in ordinary deployments.
 if(request.method==='PUT'&&env.SNIFFER_MODEL_SEED==='private-release'&&
    request.headers.get('origin')===new URL(request.url).origin&&
    request.headers.get('content-type')==='application/octet-stream'){
  if(request.headers.get('content-length')!==String(length))return new Response(null,{status:413})
  const body=await request.arrayBuffer()
  const sha=await crypto.subtle.digest('SHA-256',body)
  const sum=Array.from(new Uint8Array(sha),x=>x.toString(16).padStart(2,'0')).join('')
  if(sum!==digest||body.byteLength!==length)return new Response(null,{status:422})
  const saved=await env.BUCKET.put(key,body,{onlyIf:{etagDoesNotMatch:'*'},sha256:sha})
  return new Response(null,{status:saved?201:204})
 }
 return new Response(null,{status:405,headers:{Allow:'GET, HEAD'}})
}
