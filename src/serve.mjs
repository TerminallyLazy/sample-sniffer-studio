export default {
  async fetch(request,env,ctx){
    const path=new URL(request.url).pathname
    if(path==='/demo'||path.startsWith('/demo/'))return reviewerRequest(request,env)
    if(publicPluginPaths.has(path))return publicPluginRequest(request,env,ctx)
    if(path==='/review/access'&&request.method==='GET'){
      return Response.json({signedIn:!!request.headers.get('oai-authenticated-user-id')},
       {headers:{'Cache-Control':'private, no-store','Cross-Origin-Resource-Policy':'same-origin'}})
    }
    if(path==='/.well-known/openai-apps-challenge'&&request.method==='GET'&&env.SNIFFER_DOMAIN_CHALLENGE)
      return new Response(env.SNIFFER_DOMAIN_CHALLENGE,{headers:{'Content-Type':'text/plain','Cache-Control':'no-store'}})
    if(path==='/Tide-Pool.sniff'&&request.method==='GET'){
      return new Response(calibrationFile(),{headers:{'Content-Type':'application/octet-stream',
        'Content-Disposition':'attachment; filename="Tide-Pool.sniff"','Cache-Control':'public, max-age=3600','X-Content-Type-Options':'nosniff'}})
    }
    if(request.method==='GET'){
      const page=publicStudioPage(path)
      if(page)return page
    }
    if(path==='/catalog/fingerprint')return resolveHostedFingerprint(request,env)
    if(path.startsWith('/models/'))return modelAsset(request,env,path)
    if(path==='/Connect-Sample-Sniffer.zip'&&request.method==='GET'){
      return new Response(Uint8Array.from(atob(helperZip),c=>c.charCodeAt(0)),{headers:{
        'Content-Type':'application/zip','Content-Disposition':'attachment; filename="Connect-Sample-Sniffer.zip"',
        'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'
      }})
    }
    if(path==='/mcp'||path.startsWith('/review/'))return route(request,env)
    if(path!=='/'&&path!=='/index.html')return new Response('Not found',{status:404})
    if(request.method==='GET'&&ctx?.waitUntil&&env.BUCKET){
      ctx.waitUntil(sweepReviewStorage(env.BUCKET))
      ctx.waitUntil(sweepPluginStorage(env.BUCKET))
    }
    return new Response(request.method==='HEAD'?null:studioPageBody(),{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff','Referrer-Policy':'strict-origin-when-cross-origin'}})
  }
}
