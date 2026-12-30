const requestLimit=12*1024*1024
const fileLimit=128*1024*1024
const decodeSeconds=1200
const useBuilder='See File guide for the command-line builder.'
const allowedFiles=/\.(?:wav|wave|aiff?|mp3|flac|m4a|aac|oga|ogg|opus|weba|webm|mp4|m4v|mov)$/i
const videoID=/^[\w-]{11}$/

function readRecordingRequest(data){
 function label(value,max,fallback=''){
  const text=typeof value==='string'?value.trim():''
  return text?transferLabel(text,max):fallback
 }
 if(data?.format!=='studio-request-1'||!Array.isArray(data.entries)||!data.entries.length)
  throw Error('Open a recording request exported from Sample Sniffer.')
 if(data.entries.length>6000)throw Error('Split the request into groups of up to 6,000 recordings.')
 const seen=new Set()
 const entries=data.entries.map((source,index)=>{
  const {video,seconds=0}=source||{}
  const title=label(source?.title,320)
  if(typeof video!=='string'||!videoID.test(video)||!title||!Number.isFinite(seconds)||seconds<0)
   throw Error('Check the video ID, title and duration in row '+(index+1)+'.')
  if(seen.has(video))throw Error('The request lists '+video+' more than once.')
  seen.add(video)
  // Only copy request metadata. A request can never assign a local file,
  // claim a particular edition, supply a fingerprint or set an export target.
  return {video,title,artist:label(source.artist,240,'Unknown artist'),channel:label(source.channel,240),seconds}
 })
 return {name:label(data.name,100,'Sample Sniffer'),entries}
}

// An opaque video ID is case-sensitive. No title guesses or first-file wins.
// The contributor can explicitly attach any supported file to a chosen row.
function fileMatches(entries,files){
 const ready=new Map(entries.filter(row=>!row.file&&!row.record&&!row.saved).map(row=>[row.video,row]))
 const matches=new Map()
 let ignored=0
 for(const file of files){
  if(file.name.startsWith('.'))continue
  const stem=file.name.replace(allowedFiles,'')
  const video=videoID.test(stem)?stem:stem.match(/\[([\w-]{11})\]$/)?.[1]
  const row=ready.get(video)
  if(!row||stem===file.name){ignored++;continue}
  if(matches.has(row)){
   if(matches.get(row))ignored++
   ignored++
   matches.set(row,null)
  }else matches.set(row,file)
 }
 return {pairs:Array.from(matches).filter(([,file])=>file),ignored}
}

function checkExpectedDuration(row){
 if(!Number.isFinite(row.seconds)||row.seconds<5||row.seconds>7200)
  throw Error('The request needs a video duration between 5 seconds and 2 hours.')
}

function checkDuration(row,seconds){
 checkExpectedDuration(row)
 if(!Number.isFinite(seconds)||seconds<5)throw Error('Select a full recording of at least 5 seconds.')
 if(seconds>7200)throw Error('Select a recording of up to 2 hours.')
 const tolerance=row.version==='upload'?2:Math.max(3,Math.min(15,row.seconds*.055))
 if(Math.abs(seconds-row.seconds)>tolerance)
  throw Error('File '+clock(seconds)+' · expected '+clock(row.seconds)+'. Check the recording and edition.')
}

function clock(seconds){
 const n=Math.round(seconds)
 const pair=value=>String(value).padStart(2,'0')
 return (n>=3600?Math.floor(n/3600)+':'+pair(Math.floor(n/60)%60):Math.floor(n/60))+':'+pair(n%60)
}

// Leave room for the UTF-8 envelope. A full part is always exportable.
// A batch split pauses before the next file, never halfway through a song.
function recordBytes(record){
 return new TextEncoder().encode(JSON.stringify(record)).length+1
}

function fitsCatalog(rows,record){
 let frames=record.frames,bytes=recordBytes(record)
 for(const row of rows){
  if(!row.record)continue
  frames+=row.record.frames
  bytes+=row.bytes
 }
 return frames<=6000000&&bytes<28*1024*1024-2048
}

function catalogText(request,date){
 const records=request.entries.filter(row=>row.record).map(row=>row.record)
 if(!records.length)throw Error('Measure at least one recording first.')
 // Studio keys catalogs by name and rejects overlapping video IDs. The
 // first measured ID distinguishes disjoint exports of the same request.
 const name=request.name.slice(0,86).trim()+' · '+records[0].video
 const pack=readTransferPack({format:'studio-transfers-1',name,date,records})
 return JSON.stringify(exportTransferPack(pack))
}
