// One foreground project per process. Bind to IPv4 loopback only.
// A browser session lives in memory. Commands are acknowledged by the browser,
// never inferred by the relay, and are never replayed across connections.
import http from 'node:http'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {readFileSync,existsSync} from 'node:fs'
import {randomBytes} from 'node:crypto'
import {pathToFileURL} from 'node:url'
import {checkTool,onlineTool} from './tools.mjs'
import {transferShelf,shelfPack} from './transfer-shelf.mjs'
import {mediaGuard} from './perception.mjs'
import {launchCodex} from './codex.mjs'
import {runVst} from './vst.mjs'
import {stemStatus,separateVocals} from './stem-fission.mjs'
import {lookupPublicPrint,lookupCatalogPrint} from './public-signatures.mjs'
import {publicSegments} from './signature-titles.mjs'
import {sendPublicMedia,searchYouTube,collectionPage} from './public-media.mjs'

const random=()=>randomBytes(32).toString('hex')
const companion=28
const studioOrigin='https://sample-sniffer-studio.terminallylazy.chatgpt.site'
const siteRoutes=new Set(['connect','start','codex','next','reply','end','candidate','import-track','collection','fingerprint','source-print','playlist-print','inventory','transfer-shelf','stem-status','stem-fission'].map(name=>'/bridge/'+name))
// Only the owner's studio may reach the companion. Restrict the actual
// requests too, since browsers cache preflight responses across launches.
// Read only the version line of fixed local executables. Never take
// a binary name, command flags or a path from the browser.
let checkingVersions
export function studioVersions(){
 if(checkingVersions)return checkingVersions
 const list=[
   ['yt-dlp','--ignore-config','--version'],
   ['ffmpeg','-version'],['deno','--version'],['codex','--version']
 ]
 checkingVersions=Promise.all(list.map(async([name,...args])=>{
  try{
   const {stdout}=await promisify(execFile)(name,args,{encoding:'utf8',timeout:6500,maxBuffer:32768,windowsHide:true,
    env:{PATH:process.env.PATH,LANG:'C',NO_COLOR:'1',DENO_NO_UPDATE_CHECK:'1'}})
   const version=stdout.split(/\r?\n/)[0].match(/(?:^|\s)(\d+(?:\.\d+){1,4}(?:[-+][\w.]+)?)(?:\s|$)/)?.[1]
   return {name,...(version?{version}:{problem:'Version unknown'})}
  }catch(e){return {name,problem:e.code==='ENOENT'?'Not installed':'Check failed'}}
 })).then(tools=>({companion,tools,stemFission:stemStatus()})).finally(()=>{checkingVersions=null})
 return checkingVersions
}
function siteAccess(req,res) {
  if (!siteRoutes.has(req.url)||!['OPTIONS','POST'].includes(req.method)) fail('Unavailable to this studio.',403)
  if (req.headers.cookie||req.headers.authorization) fail('Use a credential-free request.',403)
  const header=req.url==='/bridge/connect'?'x-studio-client':'x-studio-nonce'
  if (req.method==='OPTIONS') {
    const names=(req.headers['access-control-request-headers']||'').toLowerCase().split(',').map(s=>s.trim())
    if (req.headers['access-control-request-method']!=='POST'||!names.includes(header)||
        names.some(name=>name!==header&&name!=='content-type')) fail('Unexpected preflight.',403)
    res.setHeader('Access-Control-Allow-Methods','POST')
    res.setHeader('Access-Control-Allow-Headers','content-type, '+header)
    if (req.headers['access-control-request-private-network']==='true') res.setHeader('Access-Control-Allow-Private-Network','true')
  }
  res.setHeader('Access-Control-Allow-Origin',studioOrigin)
  res.setHeader('Vary','Origin, Access-Control-Request-Method, Access-Control-Request-Headers, Access-Control-Request-Private-Network')
}
function fail(message,status=400){throw Object.assign(Error(message),{status})}
function send(res,data,status=200){
  if(res.destroyed||res.writableEnded)return
  if(!res.headersSent)res.writeHead(status,{'Content-Type':'application/json'})
  res.end(JSON.stringify(data))
}
async function read(req,limit) {
  let size=0
  const raw=[]
  for await (const chunk of req) {
    if ((size+=chunk.length)>limit) fail('Request too large.',413)
    raw.push(chunk)
  }
  try{return JSON.parse(Buffer.concat(raw).toString())}catch{fail('Malformed request.')}
}

// A continuation may inspect the current project and add new evidence, but
// cannot resubmit a completed edit merely by substituting a fresh revision.
const changes=new Set(['place_slice','arrange','program_rack','unload_recordings','acquire_audio','import_youtube','record_finding','export_sound_map'])
function operationKey(name,args){
  const {revision,...operation}=args
  return name+JSON.stringify(operation,(_,value)=>value&&typeof value==='object'&&!Array.isArray(value)
    ?Object.fromEntries(Object.keys(value).sort().map(k=>[k,value[k]])):value)
}

export function createRelay({page,token,apiKey,ask,codex=launchCodex,hosted=false}) {
  let readingCollection=false,playlistLookup=null
  if (!token || token.length<24) throw Error('Choose a SNIFFER_TOKEN with at least 24 characters.')
  const nonce=random()
  const siteNonce=hosted===true?random():null
  const html=page.replace('<head>','<head><meta name="sniffer-bridge" content="'+nonce+'" data-codex="1" data-key="'+(apiKey?'1':'0')+'">')
  let session=null
  function next(s) {
    if (!s?.wait) return
    const pending=[...s.jobs.values()].find(item=>!item.sent)
    if (!pending) {if(s.progress.length) s.wait({status:s.progress.shift()});return}
    pending.sent=true
    s.wait(pending.command)
  }
  function close(s) {
    if (!s||session!==s) return
    session=null
    s.abort.abort()
    clearTimeout(s.timeout)
    s.wait?.({closed:true})
    for (const job of s.jobs.values()) job.finish({error:'Connection closed.'})
  }
  function touch(s){
    clearTimeout(s.timeout)
    const importing=[...s.jobs.values()].some(job=>job.command.name==='import_youtube'||job.command.name==='find_fingerprint')
    s.timeout=setTimeout(()=>close(s),Math.max(0,Math.min(importing?260000:s.online?65000:45000,s.expires-Date.now()))).unref()
  }
  async function invoke(s,name,args,source,visualCode=undefined) {
    if (!s || session!==s || Date.now()>=s.expires) fail('Connect the studio first.',409)
    checkTool(name,args,source==='Codex')
    if(['inspect_sound','listen_layer','search_by_sound','update_sound_search','export_sound_map'].includes(name)&&
       (source!=='Codex'||!s.media))fail('Start a verified Astra investigation to use the sound tools.',403)
    if(name==='find_fingerprint'&&(!s.autoSources||!s.media||source!=='Codex'))fail('Public recording lookup is disabled.',403)
    if(name==='resolve_sources'&&(!s.autoSources||source!=='Codex'))fail('Automatic source lookup is off for this investigation.',403)
    if(name==='search_youtube'&&(!s.autoSources||source!=='Codex'||!s.media))fail('YouTube research is disabled.',403)
    if (onlineTool(name)&&(!s.online||source!=='Codex')) fail('Online audio was not enabled for this investigation.',403)
    if(name==='import_youtube'||name==='discover_audio'&&args.youtubeId!==undefined){
      if(source!=='Codex'||!s.youtubeIds.includes(args.youtubeId))fail('Use a video submitted with this investigation.',403)
    }
    if (name==='listen_chop'&&(!s.audio||source!=='MCP'&&source!=='Codex')) fail('Enable MCP audio sharing in the studio.',403)
    const key=source==='Codex'&&changes.has(name)?operationKey(name,args):null
    if(s.recovered){
      if(!s.inspected&&name!=='inspect_studio')fail('Resume by calling inspect_studio first.',409)
      if(!s.windows&&name!=='inspect_studio'&&!(name==='investigate_window'&&args.asset==='target'))
        fail('Check a fresh target passage with investigate_window before continuing.',409)
      if(key&&s.completed.has(key))fail('This action already completed. Inspect the checkpoint and continue with the next step.',409)
      if(name==='history'&&!s.newEdits)fail('Earlier changes are preserved during recovery.',409)
    }
    if (s.jobs.size>=8) fail('Studio busy. Try again.',429)
    let videos
    if(name==='search_youtube'&&!args.playlistsOnly&&!args.offset){
      const owner=s.runToken
      const key=args.query.trim().toLowerCase()
      if(!s.titles.has(key)){
        if(s.titles.size>=32)fail('Review the YouTube results already gathered.',429)
        if(s.searching)fail('Wait for the current YouTube search.',409)
        s.searching=true
        try{s.titles.set(key,await searchYouTube(args.query,s.abort.signal))}finally{s.searching=false}
      }
      if(session!==s||s.abort.signal.aborted||Date.now()>=s.expires||s.runToken!==owner||s.resuming)fail('This search is no longer active.',409)
      videos=s.titles.get(key)
    }
    return new Promise((resolve,reject)=>{
      // Catalog metadata and audio may require two sequential requests.
      // Keep the command below both the session lease and the MCP client timeout.
      const wait=name==='import_youtube'||name==='find_fingerprint'?250000:onlineTool(name)?50000:['rank_candidates','trace_sources','resolve_sources','investigate_window','listen_layer','search_by_sound','update_sound_search'].includes(name)?40000:15000
      const id=random(), deadline=Date.now()+wait
      const command={name,args,id,source,deadline,...(visualCode&&{visualCode}),...(videos&&{videos})}
      const settled=Promise.withResolvers()
      function finish(reply) {
        clearTimeout(timeout)
        s.jobs.delete(id)
        if (reply.error) reject(Error(String(reply.error)))
        else {
          if(source==='Codex'){
            if(name==='inspect_studio')s.inspected=true
            if(name==='investigate_window'&&(!s.recovered||args.asset==='target'&&reply.result?.audio?.[0]))s.windows++
            if(key)s.completed.add(key)
            if(s.recovered){
              if(['arrange','place_slice','program_rack','unload_recordings'].includes(name))s.newEdits++
              if(name==='history')s.newEdits--
            }
          }
          resolve(reply.result)
        }
        settled.resolve()
      }
      const timeout=setTimeout(()=>{
        if((key||name==='history')&&s.jobs.get(id)?.sent)s.uncertain=true
        finish({error:'Studio timed out. Inspect the session before retrying.'})
      },wait).unref()
      s.jobs.set(id,{command,finish,sent:false,settled:settled.promise})
      if(name==='import_youtube'||name==='find_fingerprint')touch(s)
      next(s)
    })
  }
  const server=http.createServer(async(req,res)=>{
    try {
      const host='127.0.0.1:'+server.address().port
      res.setHeader('Cache-Control','no-store')
      res.setHeader('X-Content-Type-Options','nosniff')
      res.setHeader('Content-Security-Policy',"frame-ancestors 'none'; base-uri 'none'; object-src 'none'")
      if (req.headers.host!==host) fail('Use http://'+host,403)
      const site=siteNonce!==null&&req.headers.origin===studioOrigin
      if (site) {
        siteAccess(req,res)
        if (req.method==='OPTIONS') return res.writeHead(204).end()
      } else if (req.headers.origin!==undefined&&req.headers.origin!=='http://'+host) fail('Unexpected origin.',403)
      if (req.method==='GET'&&req.url==='/bridge/health'&&siteNonce&&!req.headers.origin&&!req.headers['sec-fetch-site']) {
        return send(res,{companion,codex:true})
      }
      if(!site&&req.method==='GET'&&/^\/models\/[a-f0-9]{64}$/.test(req.url)){
        const file=new URL('../dist/models/'+req.url.slice(8),import.meta.url)
        if(!existsSync(file))fail('Model file unavailable.',404)
        res.writeHead(200,{'Content-Type':'application/octet-stream','Cross-Origin-Resource-Policy':'same-origin'}).end(readFileSync(file))
        return
      }
      if (req.method==='GET'&&['/','/index.html'].includes(req.url)) {
        res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end(html)
        return
      }
      if (req.method!=='POST'||!req.url.startsWith('/bridge/')) fail('Not found.',404)
      if(req.url==='/bridge/stem-fission'){
        if(req.headers['content-type']!=='application/octet-stream'||req.headers['content-encoding'])
          fail('Expected raw audio.',415)
      }else if (req.headers['content-type']!=='application/json') fail('Expected JSON.',415)
      if (site&&req.url==='/bridge/connect') {
        if (req.headers['x-studio-client']!=='sample-sniffer') fail('Invalid studio client.',403)
        const data=await read(req,128)
        if (!data||typeof data!=='object'||Array.isArray(data)||Object.keys(data).length) fail('Unexpected connection data.')
        return send(res,{nonce:siteNonce,codex:true,companion})
      }

      if (req.url==='/bridge/tool') {
        if (req.headers.origin) fail('MCP token required.',403)
        const owner=session
        const job=owner?.runToken&&req.headers.authorization==='Bearer '+owner.runToken
        if (!job && req.headers.authorization!=='Bearer '+token) fail('MCP token required.',403)
        const {name,args}=await read(req,65536)
        const s=session
        if (job) {
          if (s!==owner||!s.runToken||s.resuming||req.headers.authorization!=='Bearer '+s.runToken||s.abort.signal.aborted) fail('Analysis ended.',409)
          if (++s.calls>96) fail('Analysis tool limit reached.',429)
          checkTool(name,args,true)
          if(s.media&&!s.inspected&&name!=='inspect_studio')fail('Call inspect_studio first.',409)
          const run=code=>invoke(s,name,args,'Codex',code)
          const data=s.media?await s.media.call(name,args,run):await run()
          if(s.media&&(name==='update_sound_search'&&data.pending||name==='resolve_sources'&&data.finished===false||name==='trace_sources'&&!data.ready&&(data.pendingSoundScan||data.crateSearch&&!data.crateSearch.finished)))s.calls--
          // Recording each distinct source is required for lookup. A large
          // list must leave room for the actual trace and listening pass.
          if(s.autoSources&&name==='record_finding'&&Number.isInteger(data.newSourceNumber)&&data.newSourceNumber>0&&data.newSourceNumber<=128){
            const item='credit:'+data.newSourceNumber
            if(!s.pages.has(item)){s.pages.add(item);s.calls--}
          }
          // Cover each recording's first quieter-layer audition and one
          // listen per separated layer as part of the initial review.
          if(s.media&&((name==='inspect_sound'&&data.rows?.length&&
              (args.view==='cues'||args.offset>0&&['leads','repeats','checks','coverage'].includes(args.view)))||
              (name==='listen_layer'&&['under','vocals','instrumental'].includes(args.layer)))){
            const page=name+':sound:'+(args.view||args.layer)+':'+(args.recording??'')+':'+(args.offset||0)
            if(!s.pages.has(page)){s.pages.add(page);s.calls--}
          }
          // Reading the next page and submitting its listening notes belong
          // to the same trace. Charge repeats and retries as ordinary calls.
          if(s.media&&(name==='review_sources'||name==='trace_sources'&&data.ready&&data.offset>0)){
            const page=name+':'+data.mapRevision+':'+(data.savedRows?.join(',')??data.offset)
            if(!s.pages.has(page)){s.pages.add(page);s.calls--}
          }
          return send(res,s.media?{remainingStudioCalls:Math.max(0,96-s.calls),...data}:data)
        }
        if (!s?.mcp) fail('Enable live MCP control in the studio first.',409)
        return send(res,await invoke(s,name,args,'MCP'))
      }
      if ((!site&&req.headers.origin!=='http://'+host)||req.headers['x-studio-nonce']!==(site?siteNonce:nonce)) fail('Reconnect to the studio.',403)
      if(req.url==='/bridge/stem-fission'){
        const controller=new AbortController(),abort=()=>controller.abort()
        const signal=session?.site===site&&session.investigation?
          AbortSignal.any([session.abort.signal,controller.signal]):controller.signal
        res.once('close',abort)
        try{
          const vocals=await separateVocals(req,signal)
          if(res.destroyed)return
          res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':vocals.length})
          return res.end(vocals)
        }finally{res.off('close',abort)}
      }
      if(req.url==='/bridge/inventory'||req.url==='/bridge/stem-status'){
        const input=await read(req,128)
        if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length)fail('Unexpected tool request.')
        return send(res,req.url==='/bridge/stem-status'?stemStatus():await studioVersions())
      }
      if(req.url==='/bridge/transfer-shelf'){
        const input=await read(req,256)
        if(!input||typeof input!=='object'||Array.isArray(input))fail('Choose a recording catalog.')
        if(!Object.keys(input).length)return send(res,await transferShelf())
        if(Object.keys(input).length!==1||typeof input.id!=='string'||!/^[a-f0-9]{64}$/.test(input.id))fail('Select one catalog from this Mac.')
        const pack=await shelfPack(input.id)
        if(!pack)fail('Catalog changed or unavailable. Sync again.',404)
        return send(res,pack)
      }
      if(req.url==='/bridge/fingerprint'){
        const row=await read(req,4096)
        if(session||readingCollection||playlistLookup)return send(res,{status:'paused'})
        const controller=playlistLookup=new AbortController()
        const abort=()=>controller.abort()
        res.once('close',abort)
        try{
          return send(res,await lookupCatalogPrint(row,controller.signal))
        }catch(error){
          if(controller.signal.aborted&&!res.destroyed)return send(res,{status:'paused'})
          throw error
        }finally{res.off('close',abort);playlistLookup=null}
      }
      if(req.url==='/bridge/collection'){
        if(session||readingCollection)fail('Wait for the current operation to finish.',409)
        const controller=new AbortController()
        const abort=()=>controller.abort()
        res.once('close',abort);readingCollection=true
        try{
          const page=await collectionPage(await read(req,1024),controller.signal)
          return send(res,page)
        } finally {res.off('close',abort);readingCollection=false}
      }
      if (req.url==='/bridge/public-media'||req.url==='/bridge/import-track') {
        const controller=new AbortController()
        const abort=()=>{if(!res.writableEnded)controller.abort()}
        res.once('close',abort)
        try {
          const request=await read(req,1024)
          if(req.url==='/bridge/import-track'){
            if(!site||session)fail('Finish the current investigation before loading a song.',409)
            if(request?.approved!==true||typeof request.id!=='string'||Object.keys(request).length!==2)fail('Approve one YouTube recording in the studio.')
            return await sendPublicMedia({id:request.id,video:false},controller.signal,res)
          }
          return await sendPublicMedia(request,controller.signal,res)
        } finally {res.off('close',abort)}
      }
      if (req.url==='/bridge/vst') {
        // Only local UI actions may invoke a native effect. No MCP or Codex path.
        const controller=new AbortController()
        const abort=()=>controller.abort()
        res.once('close',abort)
        try {
          const request=await read(req,28*1024*1024)
          return send(res,await runVst(request,controller.signal))
        } finally {res.off('close',abort)}
      }
      const data=await read(req,req.url==='/bridge/ask'?38*1024*1024:req.url==='/bridge/reply'?8*1024*1024:8192)
      if (req.url==='/bridge/start') {
        if (site&&(data?.codex!==true||data.mcp!==false)) fail('Only a Codex investigation can start here.',403)
        if(data.codex===true&&codex===launchCodex&&data.mediaCheck!==true)fail('Reload the studio to enable the audio and vision check.',409)
        if (session) fail('Another connection is still active. Disconnect it or wait for expiry.',409)
        const investigation=data.codex===true
        const limitMinutes=investigation&&data.limitMinutes!==undefined?data.limitMinutes:0
        if(!Number.isInteger(limitMinutes)||limitMinutes<0||limitMinutes>1440)fail('Choose a valid time limit in minutes.')
        const youtubeIds=investigation&&data.youtube===true?data.youtubeIds??[]:[]
        if(!Array.isArray(youtubeIds)||youtubeIds.length>16||youtubeIds.some(id=>typeof id!=='string'||!/^[\w-]{11}$/.test(id)))fail('Submit up to 16 video IDs.')
        const preparing=youtubeIds.length>0&&data.prepareLinks===true
        // The browser's regular polls keep the lease alive. Losing the tab
        // still cancels the job. Allow time to deliver a timeout receipt.
        const expires=!investigation?Date.now()+1800000:limitMinutes&&!preparing?Date.now()+limitMinutes*60000+15000:Number.MAX_SAFE_INTEGER
        // Give the user's song priority over a long playlist lookup.
        // The playlist tab will retry just its interrupted row after the run.
        playlistLookup?.abort()
        const s=session={id:random(),site,investigation,checkMedia:investigation&&data.mediaCheck===true,
          autoSources:investigation&&data.mediaCheck===true&&data.credits===true&&data.autoSources===true,
          crateSearch:investigation&&data.crateSearch===true,credits:investigation&&data.credits===true,online:investigation&&data.online===true,
          youtubeIds,preparing,imports:0,limitMinutes,titles:new Map(),checkedPrints:new Set(),
          completed:new Set(),pages:new Set(),newEdits:0,progress:[],calls:0,windows:0,mcp:!investigation&&data.mcp===true,audio:investigation||data.audio===true,expires,
          jobs:new Map(),abort:new AbortController(),asking:false}
        touch(s)
        return send(res,{id:s.id,expires:s.expires})
      }
      const s=session
      if (!s || site!==s.site || data?.id!==s.id || Date.now()>=s.expires) fail('Studio connection expired.',409)
      touch(s)
      if (req.url==='/bridge/end') {
        close(s);return send(res,{ok:true})
      }
      if(req.url==='/bridge/playlist-print'){
        // Only a live sound tool can request this. The tab resolves its
        // own enabled playlist entry or an exact MusicBrainz directory ID.
        const task=s.jobs.get(data.job)
        const item=data.entry
        if(!s.autoSources||!s.started||!s.runToken||s.abort.signal.aborted||!task?.sent||task.requested||
           task.command.name!=='find_fingerprint'||task.command.source!=='Codex'||
           Object.keys(data).sort().join(',')!=='entry,id,job'||!item||
           (task.command.args.recordingId?item.recordingId!==task.command.args.recordingId:
            item.id!==task.command.args.videoId||Object.hasOwn(item,'recordingId')))
          fail('Select an enabled playlist entry in this investigation.',403)
        task.requested=true
        const controller=new AbortController(),abort=()=>controller.abort()
        res.once('close',abort)
        try{
          return send(res,await lookupCatalogPrint(item,AbortSignal.any([s.abort.signal,controller.signal])))
        }finally{res.off('close',abort)}
      }
      if(req.url==='/bridge/source-print'){
        // Resolve only public metadata returned by this investigation's live
        // search. The caller cannot supply an artist, title, URL or audio.
        if(!s.autoSources||!s.started||!s.runToken||s.abort.signal.aborted||
            Object.keys(data).sort().join(',')!=='id,spans,videoId'||typeof data.videoId!=='string')
          fail('Public recording lookup is off.',403)
        const item=[...s.titles.values()].flatMap(t=>t.rows||[]).find(r=>r.id===data.videoId)
        if(!item||!item.seconds||!item.channel||s.checkedPrints.has(item.id))fail('Choose an unchecked public search result.',409)
        const focus=publicSegments(item,data.spans)
        if(!focus)fail('Select recording details from a public search result.',400)
        s.checkedPrints.add(item.id)
        const controller=new AbortController(),abort=()=>controller.abort()
        res.once('close',abort)
        try{
          return send(res,await lookupPublicPrint(item,AbortSignal.any([s.abort.signal,controller.signal]),focus))
        }finally{res.off('close',abort)}
      }
      if (req.url==='/bridge/candidate') {
        if (!s.youtubeIds.length||!(s.preparing||s.runToken)) fail('Submit a YouTube link in Ask Astra first.',403)
        if (typeof data.youtubeId!=='string'||!/^[a-zA-Z0-9_-]{11}$/.test(data.youtubeId)||Object.keys(data).length!==2)
          fail('Choose one YouTube recording.')
        if(!s.youtubeIds.includes(data.youtubeId))fail('This link was not submitted for this investigation.',403)
        if (s.imports>=Math.max(4,s.youtubeIds.length)) fail('This investigation has reached the YouTube import limit.',429)
        s.imports++
        const controller=new AbortController()
        const abort=()=>{if(!res.writableEnded)controller.abort()}
        res.once('close',abort)
        try {
          const signal=AbortSignal.any([controller.signal,s.abort.signal])
          return await sendPublicMedia({id:data.youtubeId,video:false},signal,res)
        } finally {res.off('close',abort)}
      }
      if (req.url==='/bridge/next') {
        if (s.wait) fail('Poll already active.',409)
        const release=command=>{
          clearTimeout(timer)
          if (s.wait===release) s.wait=null
          send(res,command)
        }
        const timer=setTimeout(()=>release({}),7500).unref()
        res.on('close',()=>{if(s.wait===release) release({})})
        s.wait=release;next(s)
        return
      }
      if (req.url==='/bridge/reply') {
        const job=s.jobs.get(data.job)
        if (!job?.sent) fail('Command expired.',409)
        job.finish(data)
        return send(res,{ok:true})
      }
      if (req.url==='/bridge/codex') {
        if (!s.investigation||s.started||Object.keys(data).length!==1) fail('Start a fresh Codex analysis from the studio.',409)
        s.started=true
        // The analysis clock starts once the studio has opened the supplied
        // recordings. Each import has its own deadline and the tab must poll.
        if(s.preparing&&s.limitMinutes)s.expires=Date.now()+s.limitMinutes*60000+15000
        s.preparing=false
        s.runToken=random()
        const progress=message=>{
          if(session!==s) return
          if (s.progress.length<12) s.progress.push(message)
          next(s)
        }
        const resetMedia=()=>{
          if(s.checkMedia)s.media=mediaGuard({signal:s.abort.signal,notify:progress,autoSources:s.autoSources})
        }
        resetMedia()
        const recover=async()=>{
          if(session!==s||s.recovered||s.resuming||s.abort.signal.aborted||s.calls>94||s.uncertain)return null
          s.resuming=true
          s.progress.length=0
          // Discard unsent commands. Await receipts for any command already
          // handed to the browser before inspecting or mutating the project.
          for(const job of s.jobs.values())if(!job.sent)job.finish({error:'Command retired.'})
          if(s.jobs.size){
            progress('Recovering · checking the last studio action')
            await Promise.all([...s.jobs.values()].map(j=>j.settled))
          }
          if(session!==s||s.abort.signal.aborted||s.uncertain)return null
          resetMedia()
          s.recovered=true
          s.inspected=false
          s.windows=0
          s.runToken=random()
          s.resuming=false
          return s.runToken
        }
        const interrupted=()=>{if(!res.writableEnded)close(s)}
        res.once('close',interrupted)
        // Keep the long response open through quiet turns. Whitespace is
        // legal before the JSON result, including an eventual error receipt.
        const heartbeat=setInterval(()=>{
          if(res.destroyed||res.writableEnded)return
          if(!res.headersSent)res.writeHead(200,{'Content-Type':'application/json'})
          res.write(' \n')
        },30000).unref()
        try {
          const response=await codex({port:server.address().port,token:s.runToken,signal:s.abort.signal,online:s.online,youtube:!!s.youtubeIds.length,credits:s.credits,autoSources:s.autoSources,limitMinutes:s.limitMinutes,crateSearch:s.crateSearch,astraOnly:s.checkMedia,
            hasActivity:()=>s.calls>0,progress,recover})
          s.media?.finish()
          if (!s.inspected||!s.windows) fail('Codex returned without inspecting the session and audio. Review the project and retry.')
          return send(res,{response})
        } finally {
          clearInterval(heartbeat)
          s.runToken=null
          res.off('close',interrupted)
        }
      }
      if (req.url==='/bridge/ask') {
        if (!ask||s.investigation) fail('This studio uses ChatGPT Pro through Codex.',403)
        if (s.asking) fail('Wait for the current response.',409)
        if (!apiKey) fail('This model adapter is disabled.',403)
        s.asking=true
        try {
          const response=await ask({apiKey,prompt:data.prompt,state:data.state,audio:data.audio,limitMinutes:data.limitMinutes,
            video:data.video,invoke:(name,args)=>invoke(s,name,args,'Astra'),signal:s.abort.signal})
          return send(res,{response})
        } finally {s.asking=false}
      }
      fail('Unknown request.',404)
    } catch(error) {
      const result={error:error.message}
      if (['CODEX_SIGN_IN','CODEX_MISSING','CODEX_INTERRUPTED','ANALYSIS_LIMIT'].includes(error.code)) result.code=error.code
      send(res,result,error.status||400)
    }
  })
  server.stopStudio=()=>{
    close(session)
    server.close()
    server.closeAllConnections()
  }
  server.once('close',()=>close(session))
  return server
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const port=Number(process.env.SNIFFER_PORT||8787)
  const path=new URL('../dist/index.html',import.meta.url)
  const page=readFileSync(existsSync(path)?path:new URL('../index.html',import.meta.url),'utf8')
  const token=process.env.SNIFFER_TOKEN||random()
  const server=createRelay({page,token,hosted:process.env.SNIFFER_SITE==='1'})
  process.once('SIGTERM',server.stopStudio)
  process.once('SIGINT',server.stopStudio)
  server.listen(port,'127.0.0.1',()=>{
    console.log('Sample Sniffer at http://127.0.0.1:'+server.address().port)
    console.log('Use Analyze with Astra for ChatGPT Pro. Separate MCP access requires a connection in the studio.')
    if (!process.env.SNIFFER_TOKEN) console.log('For a separate manual MCP client, set SNIFFER_TOKEN before starting the server.')
  })
}
