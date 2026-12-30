// The producer chooses a single public video in the browser. The relay
// validates the approved IDs for Astra. Never accept URLs or custom options.
import {spawn,execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {createReadStream,createWriteStream} from 'node:fs'
import {mkdtemp,realpath,rm,stat} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pipeline} from 'node:stream/promises'
import {Transform} from 'node:stream'

const inputLimit=128*1024*1024
const outputLimit=160*1024*1024
const duration=1080
const error=(message,status=400)=>Object.assign(Error(message),{status})
const setup=()=>error('Direct import needs current yt-dlp with EJS, Deno and FFmpeg on this Mac. Install or update the tools, then reopen the helper.',503)
const unavailable=()=>error('No direct public recording was available for this track. Try sampling a playing tab.',422)
const tooLarge=()=>error('This recording exceeds the direct import limit. Sample a passage instead.',413)
const cancelled=()=>error('Import canceled.',499)

// Only metadata is requested. No format, media, cookies, stored preferences
// or stream URLs. The browser cannot supply arguments or fetch targets.
async function listTitles(target,start,size,signal){
  signal.throwIfAborted()
  const dir=await mkdtemp(join(tmpdir(),'sniffer-titles-'))
  try{
    const args=['--ignore-config','--no-plugin-dirs','--no-cache-dir','--no-js-runtimes','--no-remote-components',
      '--flat-playlist','--skip-download','--quiet','--no-warnings','--socket-timeout','7','--retries','1',
      '--extractor-retries','0','--playlist-start',String(start+1),'--playlist-end',String(start+size),
      '--print','%(.{id,title,channel,duration,live_status,playlist,playlist_id,playlist_channel,ie_key})j','--',target]
    const env={PATH:process.env.PATH,HOME:dir,TMPDIR:dir,LANG:'C.UTF-8',XDG_CONFIG_HOME:dir}
    if(process.env.SystemRoot)env.SystemRoot=process.env.SystemRoot
    const {stdout}=await promisify(execFile)('yt-dlp',args,{env,cwd:dir,encoding:'utf8',maxBuffer:2*1024*1024,
      timeout:size>8?30000:15500,signal,windowsHide:true,shell:false})
    return stdout.split('\n').filter(line=>line.trim()).map(line=>JSON.parse(line)).slice(0,size)
  }catch(e){
    signal.throwIfAborted()
    if(e.code==='ENOENT')throw error('YouTube search needs yt-dlp on this Mac.',503)
    throw error('Could not read public YouTube titles. Check the link and try again.',422)
  }finally{await rm(dir,{recursive:true,force:true})}
}
const cleanTitle=(s,n=240)=>typeof s==='string'?s.replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g,' ').trim().slice(0,n):''
const listId=id=>typeof id==='string'&&/^(?:PL|OLAK5uy_|UU|FL)[\w-]{6,90}$/.test(id)
function videoTitle({id,title,channel,duration,live_status,ie_key}){
  if(typeof id!=='string'||!/^[\w-]{11}$/.test(id)||ie_key&&ie_key!=='Youtube'||
     !cleanTitle(title)||/^\[(?:Private|Deleted) video\]$/i.test(title)||['is_live','is_upcoming'].includes(live_status))return
  return {id,title:cleanTitle(title),channel:cleanTitle(channel,120),
    seconds:Number.isFinite(duration)&&duration>0&&duration<=86400?Math.round(duration):null}
}
export async function searchYouTube(query,signal){
  if(typeof query!=='string'||query.trim().length<2||query.length>140||/[\\/@\x00-\x1f]|\.\.|(?:^|\s)~|(?:file|data|javascript|blob|https?):|www\./i.test(query))
    throw error('Use public search terms without links or file paths.')
  try{
    const rows=new Map()
    for(const raw of await listTitles('ytsearch8:'+query.trim(),0,8,signal)){
      const row=videoTitle(raw)
      if(row)rows.set(row.id,row)
    }
    return {rows:[...rows.values()]}
  }catch(e){
    signal.throwIfAborted()
    return {rows:[],problem:e.status===503?e.message:'YouTube metadata unavailable. Try a web search for direct video pages.'}
  }
}
// Channels yield playlist IDs. Playlists yield titles and canonical video
// IDs only. The user can stop between pages without losing a previous index.
export async function collectionPage(input,signal){
  if(!input||Object.keys(input).some(k=>!['channel','playlist','start'].includes(k)))throw error('Expected one public collection.')
  const {channel,playlist,start=0}=input
  if(!Number.isSafeInteger(start)||start<0||start>100000||start%500||Number(channel!==undefined)+Number(playlist!==undefined)!==1)throw error('Choose one collection page.')
  let target
  if(playlist!==undefined&&listId(playlist))target='playlist?list='+playlist
  else if(typeof channel==='string'&&/^(?:@[\p{L}\p{M}\p{N}_-][\p{L}\p{M}\p{N}_.-]{1,58}|UC[\w-]{22})$/u.test(channel)&&!channel.includes('..'))
    target=(channel[0]==='@'?'@'+encodeURIComponent(channel.slice(1)):'channel/'+channel)+'/playlists'
  else throw error('Use a public playlist or channel handle.')
  const entries=await listTitles('https://www.youtube.com/'+target,start,501,signal)
  if(!start&&!entries.length)throw error('No public entries were available for this collection.',422)
  const rows=[]
  for(const item of entries.slice(0,500)){
    if(channel){
      if(listId(item.id)&&cleanTitle(item.title))rows.push({id:item.id,title:cleanTitle(item.title)})
    }else if(item.playlist_id===playlist){
      const video=videoTitle(item)
      if(video)rows.push(video)
    }
  }
  return {title:cleanTitle(entries[0]?.playlist),owner:cleanTitle(entries[0]?.playlist_channel,120),
    count:Math.min(500,entries.length),rows,next:entries.length>500?start+500:null}
}

function validate(data){
  if(!data||typeof data!=='object'||Array.isArray(data)||
     typeof data.id!=='string'||!/^[a-zA-Z0-9_-]{11}$/.test(data.id)||
     data.video!==undefined&&typeof data.video!=='boolean'||
     Object.keys(data).some(k=>!['id','video'].includes(k)))
    throw error('Choose one video from the crate.')
}

// Keep collector settings, browser credentials, proxies and studio secrets out
// of the child environment. A direct HTTPS format must be publicly exposed.
function downloadArgs(id,video){
  // Prefer audio-only. A muxed direct stream can supply audio when no separate
  // one is listed. For a video take the output is 360p, so favor that size
  // before a higher resolution. Skip overlarge options before format selection.
  // Unknown lengths are still bounded by the byte counter below.
  const direct='[protocol=https][filesize<=?'+inputLimit+'][filesize_approx<=?'+inputLimit+']'
  const av='best'+direct+'[height<=360]/best'+direct+'[height<=720]'
  return ['--ignore-config','--no-plugin-dirs','--no-cache-dir','--no-js-runtimes','--js-runtimes','deno',
    '--no-remote-components','--no-playlist','--no-progress','--quiet','--no-warnings',
    '--socket-timeout','12','--retries','1','--fixup','never','--max-filesize',String(inputLimit),
    '--match-filters','availability = public & !is_live & !has_drm & duration > 0 & duration <= '+duration,
    '--format',video?av:'bestaudio'+direct+'/'+av,
    '--output','-','--','https://www.youtube.com/watch?v='+id]
}

function transcodeArgs(video){
  // Accept only ordinary media containers from the bounded local file.
  const settings=video?[
    '-map','0:v:0','-vf',"scale=640:360:force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1,fps=12",
    '-c:v','libx264','-preset','veryfast','-threads','2','-crf','24','-maxrate','800k',
    '-bufsize','1600k','-pix_fmt','yuv420p','-c:a','aac','-b:a','128k','-movflags','+faststart'
  ]:['-vn','-c:a','pcm_s16le']
  return ['-nostdin','-v','error','-xerror','-n','-threads','2','-filter_threads','2',
    '-protocol_whitelist','file','-format_whitelist','mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,ogg',
    '-i','track','-map_metadata','-1','-map_chapters','-1','-sn','-dn',
    '-map','0:a:0','-ar','44100','-ac','1',...settings,'-t',String(duration),
    '-fs',String(outputLimit),video?'result.mp4':'result.wav']
}

async function run(tool,args,dir,signal,receive=false){
  if(signal.aborted)throw cancelled()
  const env={PATH:process.env.PATH,HOME:dir,TMPDIR:dir,LANG:'C.UTF-8',XDG_CONFIG_HOME:dir,DENO_NO_UPDATE_CHECK:'1'}
  if(process.env.SystemRoot)env.SystemRoot=process.env.SystemRoot
  const group=process.platform!=='win32'
  const child=spawn(tool,args,{cwd:dir,env,stdio:['ignore',receive?'pipe':'ignore','ignore'],
    detached:group,windowsHide:true,shell:false})
  let failure
  const terminate=()=>{
    if(!child.pid)return
    try{
      if(group)process.kill(-child.pid,'SIGKILL')
      else child.kill('SIGKILL')
    }catch{}
  }
  function stop(reason){failure ||=reason;terminate()}
  const cancel=()=>stop(cancelled())
  const preflight=tool==='ffmpeg'&&args[0]==='-version'
  const deadline=setTimeout(()=>stop(preflight?setup():error('Direct import timed out. Try sampling a passage instead.',504)),
    preflight?8000:receive?120000:90000)
  signal.addEventListener('abort',cancel,{once:true})
  process.once('exit',terminate)
  try{
    const closed=new Promise(resolve=>{
      child.once('error',()=>{failure ||=setup()})
      child.once('close',resolve)
    })
    let bytes=0,download
    if(receive){
      const limit=new Transform({transform(chunk,encoding,done){
        bytes+=chunk.length
        if(bytes>inputLimit)return done(tooLarge())
        done(null,chunk)
      }})
      download=pipeline(child.stdout,limit,createWriteStream(join(dir,'track'),{flags:'wx',mode:0o600}))
        .catch(e=>stop(e?.status===413?e:unavailable()))
    }
    const [status]=await Promise.all([closed,download])
    if(failure)throw failure
    if(preflight&&status!==0||tool==='yt-dlp'&&status===2)throw setup()
    if(status!==0||receive&&!bytes)throw unavailable()
  }finally{
    clearTimeout(deadline)
    signal.removeEventListener('abort',cancel)
    process.off('exit',terminate)
  }
}

let busy=false
export async function sendPublicMedia(data,signal,response){
  validate(data)
  if(busy)throw error('A track is already being imported.',409)
  if(signal.aborted)throw cancelled()
  busy=true
  let dir
  try{
    dir=await mkdtemp(join(await realpath(tmpdir()),'sample-sniffer-media-'))
    await run('ffmpeg',['-version'],dir,signal)
    await run('yt-dlp',downloadArgs(data.id,data.video),dir,signal,true)
    await run('ffmpeg',transcodeArgs(data.video),dir,signal)
    const path=join(dir,data.video?'result.mp4':'result.wav')
    const result=await stat(path)
    if(result.size>=outputLimit)throw tooLarge()
    if(!result.isFile()||result.size<=44)throw unavailable()
    if(signal.aborted)throw cancelled()
    response.writeHead(200,{'Content-Type':data.video?'video/mp4':'audio/wav','Content-Length':result.size})
    // A disconnected or stalled tab cannot reserve the import slot indefinitely.
    await pipeline(createReadStream(path),response,{signal:AbortSignal.any([signal,AbortSignal.timeout(60000)])})
  }catch(e){
    if(response.headersSent){response.destroy();return}
    throw e?.status?e:unavailable()
  }finally{
    try{if(dir)await rm(dir,{recursive:true,force:true,maxRetries:2})}
    finally{busy=false}
  }
}
