// SPDX-License-Identifier: MIT
// The public directory client and the original Sites client call the same
// studio tools. Only the first-party Site sees the visitor identity header.
// This OAuth grant allows access to explicit reviews, never model inference.
const publicPluginPaths=new Set(['/plugin/mcp','/plugin/authorize','/plugin/token','/plugin/connections',
 '/.well-known/oauth-protected-resource/plugin/mcp','/.well-known/oauth-authorization-server'])
const pluginHTTP=(message,status=400)=>new Response(message,{status,headers:{'Cache-Control':'no-store','Content-Type':'text/plain; charset=utf-8'}})
const pluginEscape=s=>String(s).replace(/[<>"'&]/g,c=>'&#'+c.charCodeAt(0)+';')
function pluginPage(title,body,headers=new Headers()){
 headers.set('Content-Type','text/html; charset=utf-8')
 headers.set('Cache-Control','private, no-store')
 headers.set('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'")
 // Form posts must retain the same-site Origin, without including the OAuth query.
 headers.set('Referrer-Policy','strict-origin')
 headers.set('X-Frame-Options','DENY')
 headers.set('X-Content-Type-Options','nosniff')
 return new Response('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
  '<title>'+title+' · Sample Sniffer</title><style>*{box-sizing:border-box}body{color-scheme:dark;background:#171817;color:#f6f3ed;font:16px/1.55 system-ui,sans-serif;margin:0;display:grid;min-height:100svh;place-items:center;padding:16px}main{max-width:480px;background:linear-gradient(#2f302f,#222322);border:1px solid #545652;border-radius:18px;box-shadow:0 16px 46px #0006,inset 0 1px #fff1;padding:clamp(20px,5vw,34px)}.brand{font-weight:700;letter-spacing:-.03em}.brand:before{display:inline-block;content:"";width:27px;height:17px;background:repeating-linear-gradient(90deg,#ff702d 0 7px,transparent 7px 10px);transform:skewX(-20deg);margin-right:10px;vertical-align:-2px}h1{font-size:25px;line-height:1.2;letter-spacing:-.035em}p{color:#d5d5ce}small{display:block;font-size:14px;color:#c0c1bc}a{color:#acdedd}form{display:flex;flex-wrap:wrap;gap:12px;margin:24px 0 14px}button{flex:1;color:#eee;border-radius:8px;font:600 15px/1.3 system-ui;background:#393a37;border:1px solid #62635f;min-height:44px;padding:9px 16px;cursor:pointer}button:last-child{color:#201409;background:#ff8b4b;border-color:#ffa869}button:focus-visible,a:focus-visible{outline:3px solid #9ddeeb;outline-offset:4px}</style></head>'+
  '<body><main><div class="brand">Sample Sniffer</div><h1>'+title+'</h1>'+body+
  '<small><a href="/privacy" target="_blank" rel="noreferrer">Privacy</a> · <a href="/support#live" target="_blank" rel="noreferrer">Help</a></small></main></body></html>',{headers})
}
function pluginSignIn(url){
 const target=new URL('/signin-with-chatgpt',pluginOrigin)
 target.searchParams.set('return_to',url.pathname+url.search)
 return new Response(null,{status:302,headers:{Location:target.href,'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer'}})
}
async function pluginConsent(request,env){
 const url=new URL(request.url),owner=env.EXAMPLE_OWNER||request.headers.get('oai-authenticated-user-id')
 const oauth=env.OAUTH_PROVIDER
 if(!['/plugin/authorize','/plugin/connections'].includes(url.pathname))return pluginHTTP('Not found.',404)
 if(!['GET','POST'].includes(request.method))return pluginHTTP('Use GET or POST.',405)
 const post=request.method==='POST'
 if(post&&(!owner||request.headers.get('origin')!==pluginOrigin||
   !request.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded')))return pluginHTTP('Return to the studio to continue.',403)
 if(url.pathname==='/plugin/connections'){
  if(!owner)return pluginSignIn(url)
  const userId=await pluginOwnerId(owner)
  const {items}=await oauth.listUserGrants(userId,{limit:12})
  if(post){
   if((await request.formData()).get('decision')!=='remove')return pluginHTTP('Choose Disconnect.')
   for(const item of items)await oauth.revokeGrant(item.id,userId)
   return new Response(null,{status:303,headers:{Location:pluginOrigin+'/plugin/connections','Cache-Control':'private, no-store'}})
  }
  return pluginPage(env.EXAMPLE_OWNER?'Tide Pool connection':'ChatGPT connection',items.length?
   '<p>ChatGPT can access live reviews that you share with this account. Disconnecting stops the public plugin from requesting more data. End an open review in the studio to delete its excerpts.</p><form method="post"><button name="decision" value="remove">Disconnect ChatGPT</button></form>':
   '<p>You’re signed in. Enable Sample Sniffer in ChatGPT to connect, or return to your studio tab and choose Check again.</p><p><a href="/">Open studio</a></p>')
 }
 if(!post){
  const auth=await oauth.parseAuthRequest(request)
  if(auth.clientId!==pluginClientId||!registeredPluginClient.redirectUris.includes(auth.redirectUri)||auth.codeChallengeMethod!=='S256'||!auth.codeChallenge||
     !auth.scope.includes(pluginScope)||auth.scope.some(k=>k!==pluginScope&&k!=='offline_access'))
    return pluginHTTP('Start the connection from the Sample Sniffer plugin in ChatGPT.')
  if(!owner)return pluginSignIn(url)
  const details=await oauth.describeConsent(auth)
  const consent=await oauth.beginConsent({...auth,studioOwner:await pluginOwnerId(owner)})
  return pluginPage(env.EXAMPLE_OWNER?'Connect the Tide Pool demo?':'Connect '+pluginEscape(details.clientName)+'?',
   (env.EXAMPLE_OWNER?'<p>Only this example is available. <a href="/demo/studio">Return to the demo</a> to sign out.</p>':'')+
   '<p>Allow ChatGPT to find and use a live review you start under this account. It can inspect track names and timing, request audio clips and video frames, control playback and propose edits. You decide which edits to apply.</p>'+
   '<p>Each review lasts 30 minutes. If more than one is open, you choose which one to share by copying its request. You can end it at any time. Connecting alone sends no recordings.</p>'+
   '<small>Access goes to <strong>'+pluginEscape(details.redirectHost)+'</strong> '+(env.EXAMPLE_OWNER?'until this demo ends, up to two hours.':'for up to 7 days. You can disconnect in the studio.')+'</small>'+
   '<form method="post" action="/plugin/authorize"><input type="hidden" name="handle" value="'+pluginEscape(consent.handle)+'">'+
   '<button name="decision" value="deny">Cancel</button><button name="decision" value="approve">Connect</button></form>',consent.headers)
 }
 const data=await request.formData(),handle=data.get('handle')
 if(typeof handle!=='string'||!handle||handle.length>256)return pluginHTTP('Restart the connection in ChatGPT.')
 const result=data.get('decision')==='approve'?await oauth.approveConsent(request,handle):await oauth.denyConsent(request,handle)
 const userId=await pluginOwnerId(owner)
 if(result.request.studioOwner!==userId)return pluginHTTP('The signed-in account changed. Reconnect in ChatGPT.',403)
 if(!result.redirectTo){
  const {redirectTo}=await oauth.completeAuthorization({request:result.request,userId,metadata:{},
   scope:result.request.scope,props:{owner},revokeExistingGrants:true})
  result.headers.set('Location',redirectTo)
 }
 result.headers.set('Referrer-Policy','no-referrer')
 return new Response(null,{status:303,headers:result.headers})
}
const publicPluginAuth=new StudioOAuthProvider({
 apiRoute:'/plugin/mcp',authorizeEndpoint:'/plugin/authorize',tokenEndpoint:'/plugin/token',
 accessTokenTTL:1800,refreshTokenTTL:7*86400,allowTokenExchangeGrant:false,
 scopesSupported:[pluginScope,'offline_access'],requiredScopes:[pluginScope],
 resourceMetadata:{resource:pluginResource,authorization_servers:[pluginOrigin]},
 defaultHandler:{fetch:pluginConsent},
 apiHandler:{async fetch(request,env,ctx){
  if(request.method!=='POST')return pluginHTTP('Use POST.',405)
  if(!ctx.props?.owner||ctx.auth?.clientId!==pluginClientId)return pluginHTTP('Connect Sample Sniffer in ChatGPT.',401)
  if(examplePrincipal(ctx.props.owner)&&!await exampleActive(env,ctx.props.owner))return pluginHTTP('This demo has ended.',401)
  return rpc(request,env.BUCKET,ctx.props.owner,[{type:'oauth2',scopes:[pluginScope]}])
 }}
})
async function publicPluginRequest(request,env,ctx){
 const url=new URL(request.url)
 if(url.origin!==pluginOrigin||!publicPluginPaths.has(url.pathname))return pluginHTTP('Not found.',404)
 if(url.href.length>8192||Number(request.headers.get('content-length'))>65536)return pluginHTTP('Request too large.',413)
 const origin=request.headers.get('origin')
 if(url.pathname==='/plugin/mcp'&&origin&&origin!==pluginOrigin&&origin!=='https://chatgpt.com')return pluginHTTP('Forbidden.',403)
 try{
  // Every request has its own helpers and verified OAuth context. Never reuse
  // the account signed into the calling browser for a plugin tools/call.
  const interactive=url.pathname==='/plugin/authorize'||url.pathname==='/plugin/connections'
  const EXAMPLE_OWNER=interactive?await exampleOwner(request,env):null
  return await publicPluginAuth.fetch(request,{BUCKET:env.BUCKET,OAUTH_KV:pluginStorage(env.BUCKET),EXAMPLE_OWNER,SNIFFER_DEMO_DIGEST:env.SNIFFER_DEMO_DIGEST},
    {waitUntil:work=>ctx?.waitUntil?.(work)})
 }catch(err){
  if(err?.redirectTo&&new URL(err.redirectTo).origin==='https://chatgpt.com')
   return new Response(null,{status:302,headers:{Location:err.redirectTo,'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}})
  return pluginHTTP('The connection could not be completed. Start again from ChatGPT.',400)
 }
}
