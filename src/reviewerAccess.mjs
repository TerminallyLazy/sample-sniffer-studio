// SPDX-License-Identifier: MIT
// The directory review account has a machine-generated 256-bit password.
// Store only its domain-separated digest in the Site configuration. Each
// successful login creates a separate principal with its own expiring grants.
const exampleCookie='__Host-sniffer-example'
const exampleTTL=2*60*60
const exampleKey=owner=>grantPrefix+'demo/'+owner.slice(5)
const examplePrincipal=owner=>/^demo:[0-9a-f]{64}$/.test(owner)
const exampleConfigured=env=>/^[0-9a-f]{64}$/.test(env.SNIFFER_DEMO_DIGEST||'')
const examplePageHeaders=()=>new Headers({'X-Robots-Tag':'noindex, nofollow','Cache-Control':'no-store','Referrer-Policy':'no-referrer'})
const exampleRedirect=(path,cookie)=>{
 const headers=examplePageHeaders()
 headers.set('Location',pluginOrigin+path)
 if(cookie!==undefined)headers.set('Set-Cookie',exampleCookie+'='+cookie+'; Path=/; Max-Age='+(cookie?exampleTTL:0)+'; Secure; HttpOnly; SameSite=Lax')
 return new Response(null,{status:303,headers})
}
function exampleLogin(error=false){
 const headers=examplePageHeaders()
 const page=pluginPage('Tide Pool',
  '<p>Use the demo account to review three original sounds. Your regular studio and saved projects stay separate.</p>'+
  (error?'<p role="alert">Check your demo username and password.</p>':'')+
  '<form method="post" action="/demo" style="display:grid;gap:16px">'+
  ['username','password'].map((key,i)=>'<label>Demo '+key+'<input required name="'+key+'" type="'+(i?'password':'text')+'" autocomplete="'+(i?'current-password':'username')+'" maxlength="120" style="display:block;width:100%;margin-top:6px;border:1px solid #777873;border-radius:7px;padding:10px;font:inherit;background:#161718;color:#faf9f6"></label>').join('')+
  '<button type="submit">Open demo</button></form><p><a href="/">Open my regular studio</a></p>',headers)
 return error?new Response(page.body,{status:401,headers:page.headers}):page
}
async function exampleActive(env,owner){
 if(!examplePrincipal(owner)||!exampleConfigured(env))return false
 const record=await env.BUCKET.get(exampleKey(owner))
 if(!record||Number(record.customMetadata?.expires||0)<=Date.now()/1000)return false
 return await record.text()===await pluginOwnerId('example-revision/'+env.SNIFFER_DEMO_DIGEST)
}
async function exampleOwner(req,env){
 if(!exampleConfigured(env))return null
 const value=(req.headers.get('Cookie')||'').split(';').map(p=>p.trim()).find(p=>p.startsWith(exampleCookie+'='))?.slice(exampleCookie.length+1)
 if(!/^[0-9a-f]{64}$/.test(value||''))return null
 const owner='demo:'+await pluginOwnerId('example-session/'+value)
 return await exampleActive(env,owner)?owner:null
}
async function endExample(env,owner){
 if(!examplePrincipal(owner))return
 // Close access before cleaning up transient evidence.
 await env.BUCKET.delete(exampleKey(owner))
 const prefix=await reviewPrefix(owner)
 const page=await env.BUCKET.list({prefix,limit:20})
 for(const item of page.objects){
  const code=item.key.slice(prefix.length)
  if(!validCode(code)||!item.key.startsWith(prefix))continue
  const state=await authorize(env.BUCKET,code,owner)
  if(state?.paired)await purge(env.BUCKET,code)
  await env.BUCKET.delete(item.key)
 }
}
async function reviewerRequest(request,env){
 const url=new URL(request.url),path=url.pathname
 if(url.origin!==pluginOrigin||!exampleConfigured(env))return pluginHTTP('Not found.',404)
 const owner=await exampleOwner(request,env)
 if(path.startsWith('/demo/review/')){
  if(path==='/demo/review/access'&&request.method==='GET')return json({signedIn:!!owner})
  if(!owner)return json({error:'Open the demo again.'},403)
  return route(request,env,owner)
 }
 const get=request.method==='GET'
 if(get&&path==='/demo')return owner?exampleRedirect('/demo/studio'):exampleLogin()
 if(get&&path==='/demo/studio'){
  if(!owner)return exampleRedirect('/demo')
  const headers=examplePageHeaders()
  headers.set('Content-Type','text/html; charset=utf-8')
  // Preserve the Origin on the same-site logout form without sending paths.
  headers.set('Referrer-Policy','strict-origin')
  headers.set('Content-Security-Policy',"default-src 'self'; connect-src 'self' blob:; img-src 'self' data: blob:; media-src 'self' data: blob:; font-src data:; style-src 'unsafe-inline'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob:; worker-src blob:; frame-src 'none'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'")
  headers.set('Permissions-Policy','camera=(), microphone=(), display-capture=()')
  return new Response(studioPage.replace('/* EXAMPLE CONTEXT */',()=>exampleContext),{headers})
 }
 if(!['/demo','/demo/logout'].includes(path))return pluginHTTP('Not found.',404)
 if(request.method!=='POST'||request.headers.get('origin')!==pluginOrigin||
    request.headers.get('content-type')?.split(';')[0]!=='application/x-www-form-urlencoded')return pluginHTTP('Return to the demo to continue.',403)
 if(path==='/demo/logout'){
  if(owner)await endExample(env,owner)
  return exampleRedirect('/demo','')
 }
 if(Number(request.headers.get('content-length'))>1024)return pluginHTTP('Form too long.',413)
 const form=new URLSearchParams(await request.text())
 const name=form.get('username')||'',pass=form.get('password')||''
 if(!/^[a-z0-9_-]{4,60}$/.test(name)||!/^[a-zA-Z0-9_-]{43}$/.test(pass)||
    await pluginOwnerId('example-login/'+name+'\n'+pass)!==env.SNIFFER_DEMO_DIGEST)return exampleLogin(true)
 if(owner)await endExample(env,owner)
 const session=Array.from(crypto.getRandomValues(new Uint8Array(32)),v=>v.toString(16).padStart(2,'0')).join('')
 const key=exampleKey('demo:'+await pluginOwnerId('example-session/'+session))
 const expires=String(Math.floor(Date.now()/1000)+exampleTTL)
 const stored=await env.BUCKET.put(key,await pluginOwnerId('example-revision/'+env.SNIFFER_DEMO_DIGEST),
   {onlyIf:{etagDoesNotMatch:'*'},customMetadata:{expires}})
 return stored?exampleRedirect('/demo/studio',session):pluginHTTP('Open the demo again.',503)
}
function checkExampleAssets(assets,investigation,doc){
 const rows=[['target','tidepool','Tide Pool',14],['surf','surf','Surf',3],['shingle','shingle','Shingle',3],['undertow','undertow','Undertow',3],['rebuild','rebuild','Rebuilt layer',14]]
 if(assets?.length!==rows.length||doc?.length!==14||!investigation.openInChat||investigation.onlineAudio||investigation.youtube||
    !assets.every(({asset,id,name,seconds,video,online,youtube},i)=>!video&&!online&&!youtube&&
      [asset,id,name,seconds].every((value,k)=>value===rows[i][k])))fail('The demo only shares Tide Pool.')
}
