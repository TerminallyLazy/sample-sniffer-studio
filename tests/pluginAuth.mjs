import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {randomBytes,createHash} from 'node:crypto'
import {pluginAuthSource} from '../scripts/plugin-auth.mjs'
import {route} from '../src/session.mjs'

const input=name=>readFileSync(new URL('../src/'+name+'.mjs',import.meta.url),'utf8').replace(/^export /gm,'')
const {pluginOrigin:site,pluginClientId:client_id,pluginCallback:redirect_uri,pluginResource:resource,publicPluginRequest,pluginStorage,sweepPluginStorage}=
 Function(pluginAuthSource()+['session','pluginStorage','publicPlugin'].map(input).join('\n')+
 ';return {pluginOrigin,pluginClientId,pluginCallback,pluginResource,publicPluginRequest,pluginStorage,sweepPluginStorage}')()

// Only bucket operations are in memory. The real provider issues, verifies,
// refreshes and revokes each dedicated test grant, without a network request.
class Bucket{
 data=new Map()
 async get(key){return this.data.get(key)??null}
 async put(key,value,{onlyIf,customMetadata}={}){
  if(onlyIf?.etagDoesNotMatch==='*'&&this.data.has(key))return null
  if(onlyIf?.etagMatches&&this.data.get(key)?.etag!==onlyIf.etagMatches)return null
  const row={key,etag:crypto.randomUUID(),customMetadata,text:async()=>value,json:async()=>JSON.parse(value)}
  this.data.set(key,row)
  return row
 }
 async delete(keys){for(const key of [keys].flat())this.data.delete(key)}
 async list({prefix,limit=1000}){
  const objects=[...this.data.values()].filter(o=>o.key.startsWith(prefix))
  return {objects:objects.slice(0,limit),truncated:objects.length>limit}
 }
}
function setup(){
 const env={BUCKET:new Bucket()}
 const send=(path,init={})=>publicPluginRequest(new Request(site+path,init),env)
 const form=(path,obj,headers={})=>send(path,{method:'POST',headers,body:new URLSearchParams(obj)})
 const api=async(access,method,params={})=>send('/plugin/mcp',{method:'POST',headers:{
   'Content-Type':'application/json',...(access&&{Authorization:'Bearer '+access})},
   body:JSON.stringify({jsonrpc:'2.0',method,id:1,params})})
 const flow=async(owner='demoA')=>{
  const verifier=randomBytes(36).toString('base64url')
  const query=new URLSearchParams({client_id,redirect_uri,resource,response_type:'code',scope:'studio.review offline_access',
   state:'test-run',code_challenge_method:'S256',code_challenge:createHash('sha256').update(verifier).digest('base64url')})
  const path='/plugin/authorize?'+query
  const headers={'oai-authenticated-user-id':owner}
  const sign=await send(path)
  assert.equal(sign.status,302)
  assert.equal(new URL(sign.headers.get('location')).searchParams.get('return_to'),path)
  const consent=await send(path,{headers})
  assert.equal(consent.status,200)
  const html=await consent.text()
  assert.match(html,/chatgpt\.com/)
  const handle=html.match(/name="handle" value="([^"]+)"/)[1]
  const cookie=consent.headers.get('set-cookie').split(';')[0]
  const decide=(decision='approve',user=owner)=>form('/plugin/authorize',{handle,decision},{'oai-authenticated-user-id':user,Origin:site,Cookie:cookie})
  return {decide,verifier}
 }
 const login=async(owner='demoA')=>{
  const {decide,verifier}=await flow(owner)
  const ok=await decide()
  assert.equal(ok.status,303)
  const callback=new URL(ok.headers.get('location'))
  assert.equal(callback.origin+callback.pathname,redirect_uri)
  assert.equal(callback.searchParams.get('state'),'test-run')
  assert.equal(callback.searchParams.get('iss'),site)
  const data={client_id,grant_type:'authorization_code',redirect_uri,resource,code:callback.searchParams.get('code'),code_verifier:verifier}
  const res=await form('/plugin/token',data)
  assert.equal(res.status,200)
  const token=await res.json()
  assert.ok(token.access_token&&token.refresh_token)
  assert.equal(token.expires_in,1800)
  return token
 }
 return {env,send,form,api,flow,login}
}

test('the public directory entry advertises one registered PKCE client flow and requires a grant',async()=>{
 const {send,api}=setup()
 const metadata=await (await send('/.well-known/oauth-authorization-server')).json()
 assert.equal(metadata.issuer,site)
 assert.deepEqual(metadata.code_challenge_methods_supported,['S256'])
 assert.deepEqual(metadata.protected_resources,[resource])
 assert.equal(metadata.authorization_response_iss_parameter_supported,true)
 const challenge=await api(null,'tools/list')
 assert.equal(challenge.status,401)
 const uri=challenge.headers.get('www-authenticate').match(/resource_metadata="([^"]+)"/)[1]
 const protectedResource=await (await send(new URL(uri).pathname)).json()
 assert.equal(protectedResource.resource,resource)
 assert.deepEqual(protectedResource.authorization_servers,[site])
 assert.deepEqual(protectedResource.scopes_supported,['studio.review'])
})
test('consent can be declined and is tied to the Site account',async()=>{
 const {flow}=setup()
 const denial=await (await flow()).decide('deny')
 assert.equal(denial.status,303)
 assert.equal(new URL(denial.headers.get('location')).searchParams.get('error'),'access_denied')
 const other=await (await flow()).decide('approve','demoB')
 assert.equal(other.status,403)
})
test('ChatGPT can review its own studio, refresh access, and explicitly disconnect',async()=>{
 const {env,api,login,form,send}=setup()
 const headers={'oai-authenticated-user-id':'demoA',Origin:site}
 const opened=await route(new Request(site+'/review/start',{method:'POST',headers:{...headers,'Content-Type':'application/json'},
  body:JSON.stringify({doc:{clips:[],slices:[],length:8},wave:'AQID',previews:[]})}),env)
 assert.equal(opened.status,200)
 const {code}=await opened.json()
 const A=await login(),B=await login('demoB')
 const list=await (await api(A.access_token,'tools/list')).json()
 assert.equal(list.result.tools.length,12)
 for(const t of list.result.tools){
  for(const k of ['openWorldHint','destructiveHint','readOnlyHint'])assert.equal(typeof t.annotations[k],'boolean',t.name+' '+k)
 }
 assert.ok(list.result.tools.some(t=>t.name==='trace_sources'))
 assert.ok(list.result.tools.every(t=>t.securitySchemes[0].scopes[0]==='studio.review'))
 const inspect=async key=>(await api(key,'tools/call',{name:'inspect_session',arguments:{code}})).json()
 assert.equal((await inspect(B.access_token)).result.isError,true)
 const result=await inspect(A.access_token)
 assert.equal(JSON.parse(result.result.content[0].text).length,8)
 const refreshed=await form('/plugin/token',{client_id,resource,grant_type:'refresh_token',refresh_token:A.refresh_token})
 assert.equal(refreshed.status,200)
 const access=(await refreshed.json()).access_token
 assert.equal((await api(access,'tools/list')).status,200)
 assert.match(await (await send('/plugin/connections',{headers})).text(),/Disconnect ChatGPT/)
 assert.equal((await form('/plugin/connections',{decision:'remove'},headers)).status,303)
 assert.equal((await api(access,'tools/list')).status,401)
 assert.equal((await api(B.access_token,'tools/list')).status,200)
})
test('grant expiry applies independently of the next cleanup visit',async()=>{
 const bucket=new Bucket(),store=pluginStorage(bucket)
 await store.put('transaction:test','example',{expirationTtl:600})
 assert.equal(await store.get('transaction:test'),'example')
 const obj=Array.from(bucket.data.values())[0]
 obj.customMetadata.expires=String(Math.floor(Date.now()/1000)-400)
 assert.equal(await store.get('transaction:test'),null)
 await sweepPluginStorage(bucket)
 assert.equal(await bucket.get(obj.key),null)
})
