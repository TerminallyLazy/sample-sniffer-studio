// Launch with a stdio MCP client. The local relay token and API key are never
// arguments to the model. This process needs only SNIFFER_TOKEN.
import {createInterface} from 'node:readline'
import {tools as standard, investigationTools, onlineTool, checkTool} from './tools.mjs'
const investigation=process.env.SNIFFER_CODEX==='1'
const tools=investigation?investigationTools.filter(t=>t.name==='resolve_sources'||t.name==='search_youtube'||t.name==='find_fingerprint'?process.env.SNIFFER_RESOLVE==='1':
 t.name==='import_youtube'?process.env.SNIFFER_YOUTUBE==='1':!onlineTool(t.name)||process.env.SNIFFER_ONLINE==='1'):standard

const write = msg => process.stdout.write(JSON.stringify({jsonrpc:'2.0',...msg})+'\n')
const error = (id,code,message) => write({id,error:{code,message}})
const text = value => ({type:'text',text:typeof value==='string'?value:JSON.stringify(value)})
const versions = ['2025-11-25','2025-06-18','2025-03-26','2024-11-05']
const modernVersion='2026-07-28',serverInfo={name:'sample-sniffer-local',version:'2.4.0'}
const prefix='io.modelcontextprotocol/'
let initialized = false
async function call(params) {
  try {
    const {name,arguments:args={}}=params
    if(!tools.some(t=>t.name===name))throw Error('Unknown studio tool.')
    checkTool(name,args,investigation)
    if (!process.env.SNIFFER_TOKEN) throw Error('Configure SNIFFER_TOKEN in the MCP client.')
    const port=Number(process.env.SNIFFER_PORT||8787)
    const wait=name==='import_youtube'||name==='find_fingerprint'?255000:onlineTool(name)?55000:
      ['rank_candidates','trace_sources','resolve_sources','search_youtube','investigate_window','listen_layer','search_by_sound','update_sound_search'].includes(name)?48000:20000
    const request=async fields=>{
      const response=await fetch('http://127.0.0.1:'+port+'/bridge/tool',{
        method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+process.env.SNIFFER_TOKEN},
        body:JSON.stringify({name,args:fields}),signal:AbortSignal.timeout(wait),redirect:'error'
      })
      const data=await response.json()
      if(!response.ok)throw Error(data.error||'Control refused.')
      return data
    }
    // One recording lookup can span several browser commands. Keep each
    // command within its own lease and leave time to return a pending result
    // before the Codex tool timeout. Never replay the original search terms.
    const deadline=Date.now()+240000
    let data=await request(args)
    if(name==='resolve_sources'){
      for(let page=1;page<5&&data.finished===false&&Date.now()+wait<=deadline;page++){
        if(!data.revision)break
        const next={revision:data.revision}
        checkTool(name,next,investigation)
        data=await request(next)
      }
    }
    const {audio=[],stills=[],chart,...result}=data
    if (stills.length) result.frameSeconds=stills.map(item=>item.time)
    return {content:[text(result),...audio.map(data=>({type:'audio',mimeType:'audio/wav',data})),
      ...(chart?[{type:'image',mimeType:'image/jpeg',data:chart}]:[]),
      ...stills.map(({data})=>({type:'image',mimeType:'image/jpeg',data}))]}
  } catch (err) {
    return {isError:true,content:[text(err.message==='fetch failed'?'Start the local Sample Sniffer server.':err.message)]}
  }
}
const input=createInterface({input:process.stdin,crlfDelay:Infinity})
for await (const line of input) {
  let message
  try {message=JSON.parse(line)}
  catch {error(null,-32700,'Parse error'); continue}
  if (message?.jsonrpc!=='2.0'||typeof message.method!=='string') {
    error(null,-32600,'Invalid request'); continue
  }
  const {id,method,params={}}=message
  if (id===undefined) continue
  let result
  const meta=params?._meta,version=meta?.[prefix+'protocolVersion']
  const modern=version!==undefined||method==='server/discover'
  if (modern && version && version!==modernVersion) {
    write({id,error:{code:-32022,message:'Unsupported protocol version',data:{supported:[modernVersion,...versions],requested:version}}})
    continue
  }
  const capabilities=meta?.[prefix+'clientCapabilities']
  if (modern && (!version||!capabilities||typeof capabilities!=='object'||Array.isArray(capabilities))) {
    error(id,-32602,'Include protocolVersion and clientCapabilities metadata.');continue
  }
  if (method==='server/discover') result={supportedVersions:[modernVersion,...versions],capabilities:{tools:{}}}
  else if (method==='initialize'&&!modern) {
    result={protocolVersion:versions.includes(params?.protocolVersion)?params.protocolVersion:versions[0],
      capabilities:{tools:{}},serverInfo}
    initialized=true
  } else if (method==='ping') result={}
  else if (!modern&&!initialized) {error(id,-32002,'Initialize first'); continue}
  else if (method==='tools/list') result={tools}
  else if (method==='tools/call') result=await call(params)
  else {error(id,-32601,'Method not found');continue}
  // The 2026-07-28 discovery and catalog results require both cache hints.
  // Tool availability depends on the producer's choices for this run.
  if (modern && (method==='server/discover'||method==='tools/list')) {
    result.ttlMs=0
    result.cacheScope='private'
  }
  if (modern) result={resultType:'complete',...result,_meta:{[prefix+'serverInfo']:serverInfo}}
  write({id,result})
}
