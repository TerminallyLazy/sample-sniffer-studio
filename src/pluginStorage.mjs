// SPDX-License-Identifier: MIT
// Per-request KV interface for Workers OAuth Provider. R2 is the site's
// existing durable store. OAuth records never share keys with audio or models.
const grantPrefix='connections/v1/'
const pluginClientId='sample-sniffer-chatgpt'
const pluginScope='studio.review'
const pluginCallback='https://chatgpt.com/connector_platform_oauth_redirect'
// The publisher dashboard also assigns a fixed callback for this connector.
const pluginDirectoryCallback='https://chatgpt.com/connector/oauth/dAc4fkNplbwX'
const pluginOrigin='https://sample-sniffer-studio.terminallylazy.chatgpt.site'
const pluginResource=pluginOrigin+'/plugin/mcp'

// This client is public and fixed to the registered ChatGPT callback. The
// provider enforces authorization code + PKCE, audience, scopes and expiry.
const registeredPluginClient={
 clientId:pluginClientId,clientName:'ChatGPT',clientUri:'https://chatgpt.com/',
 redirectUris:[pluginCallback,pluginDirectoryCallback],responseTypes:['code'],grantTypes:['authorization_code','refresh_token'],
 tokenEndpointAuthMethod:'none',authMethodExplicit:true
}
function pluginStorage(bucket){
 const reads=new Map()
 const objectKey=key=>{
  if(typeof key!=='string'||key.length>500||!/^(grant|token|transaction):/.test(key))throw Error('Invalid grant record.')
  return grantPrefix+encodeURIComponent(key)
 }
 const decode=(data,options)=>options==='json'||options?.type==='json'?JSON.parse(data):data
 const now=()=>Math.floor(Date.now()/1000)
 return {
  async get(key,options){
   if(key.startsWith('client:'))return key==='client:'+pluginClientId?decode(JSON.stringify(registeredPluginClient),options):null
   const path=objectKey(key),file=await bucket.get(path)
   if(!file)return null
   const expiry=Number(file.customMetadata?.expires)
   if(!Number.isSafeInteger(expiry)||expiry<=now())return null
   reads.set(path,file.etag)
   return decode(await file.text(),options)
  },
  async put(key,value,options={}){
   const path=objectKey(key)
   const expires=options.expiration??(now()+Number(options.expirationTtl))
   if(!Number.isSafeInteger(expires)||expires<=now()||expires>now()+8*86400)
    throw Error('A bounded authorization lifetime is required.')
   const customMetadata={expires:String(expires)}
   if(options.metadata)customMetadata.grant=JSON.stringify(options.metadata)
   // Do not let two simultaneous exchanges replace the same grant.
   const onlyIf=reads.has(path)?{etagMatches:reads.get(path)}:{etagDoesNotMatch:'*'}
   const saved=await bucket.put(path,value,{customMetadata,onlyIf})
   if(!saved)throw Error('Authorization changed. Reconnect from ChatGPT.')
   reads.set(path,saved.etag)
  },
  async list({prefix,limit=1000,cursor}={}){
   const page=await bucket.list({prefix:objectKey(prefix),limit:Math.min(limit,1000),...(cursor&&{cursor}),include:['customMetadata']})
   const keys=[]
   for(const item of page.objects){
    const expiration=Number(item.customMetadata?.expires)
    if(!(expiration>now()))continue
    const name=decodeURIComponent(item.key.slice(grantPrefix.length))
    const metadata=item.customMetadata?.grant
    keys.push({name,expiration,...(metadata&&{metadata:JSON.parse(metadata)})})
   }
   return {keys,list_complete:!page.truncated,...(page.truncated&&{cursor:page.cursor})}
  },
  async delete(key){
   const path=objectKey(key)
   await bucket.delete(path)
   reads.delete(path)
  }
 }
}

// Expiry is enforced on every read even if no one visits. Reclaim storage in
// bounded batches as the site is opened. Only expired, immutable-expiry keys
// are removed. A grant that has already expired cannot be refreshed.
async function sweepPluginStorage(bucket){
 if(!bucket?.list)return
 const checkpoint='connections/sweep',now=Date.now()
 try{
  const old=await bucket.get(checkpoint),state=old&&await old.json()
  if(state?.next>now)return
  const cursor=state?.cursor
  let page
  try{page=await bucket.list({prefix:grantPrefix,limit:100,include:['customMetadata'],...(cursor&&{cursor})})}catch{if(!cursor)return}
  const next=page?.truncated?page.cursor:null
  const claimed=await bucket.put(checkpoint,JSON.stringify({next:now+(next?60000:300000),cursor:next}),
   {onlyIf:old?{etagMatches:old.etag}:{etagDoesNotMatch:'*'}})
  if(!claimed||!page)return
  const stale=page.objects.filter(o=>o.key.startsWith(grantPrefix)&&Number(o.customMetadata?.expires)*1000<now-300000)
  if(stale.length)await bucket.delete(stale.map(o=>o.key))
 }catch{/* Maintenance never blocks opening a project. */}
}
