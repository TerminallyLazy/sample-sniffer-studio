// Read local metadata before allocating a decoded buffer. The media element
// never plays the file. The CSP permits only URLs made on this page.
function probeFile(file,signal){
 const media=new Audio()
 const url=URL.createObjectURL(file)
 let stop
 return new Promise((resolve,reject)=>{
  stop=()=>reject(signal.reason)
  signal.addEventListener('abort',stop,{once:true})
  media.preload='metadata'
  media.onerror=()=>reject(Error('Could not read this file. '+useBuilder))
  media.onloadedmetadata=()=>{
   if(!Number.isFinite(media.duration))reject(Error('Unknown duration. '+useBuilder))
   else resolve(media.duration)
  }
  media.onabort=()=>reject(Error('File read interrupted.'))
  media.src=url
 }).finally(()=>{
  signal.removeEventListener('abort',stop)
  media.onerror=media.onloadedmetadata=media.onabort=null
  media.removeAttribute('src')
  media.load()
  URL.revokeObjectURL(url)
 })
}

function startWorker(){
 const url=URL.createObjectURL(new Blob([workerText],{type:'text/javascript'}))
 try{return new Worker(url)}
 finally{URL.revokeObjectURL(url)}
}

function askWorker(worker,signal,data,buffers,progress){
 signal.throwIfAborted()
 let stop
 return new Promise((resolve,reject)=>{
  stop=()=>reject(signal.reason)
  signal.addEventListener('abort',stop,{once:true})
  worker.onmessage=({data})=>{
   if(data.through!==undefined){progress(data.through);return}
   if(data.error)reject(Error(data.error))
   else resolve(data)
  }
  worker.onerror=worker.onmessageerror=()=>reject(Error('Could not run the fingerprint engine. '+useBuilder))
  worker.postMessage(data,buffers)
 }).finally(()=>{
  signal.removeEventListener('abort',stop)
  worker.onmessage=worker.onerror=worker.onmessageerror=null
 })
}

async function measureFile(row,decoder,worker,signal,progress){
 const {video,title,artist,version,file}=row
 checkExpectedDuration(row)
 const issue=fileIssue(file)
 if(issue)throw Error(issue)
 const direct=waveName.test(file.name)&&(file.size>fileLimit||row.seconds>decodeSeconds)
 const duration=direct?null:await probeFile(file,signal)
 if(direct||duration>decodeSeconds){
  if(!waveName.test(file.name))throw Error('Over 20 minutes. '+waveAdvice)
  const wave=await waveInfo(file,signal)
  checkDuration(row,wave.seconds)
  const {words,landmarks}=await askWorker(worker,signal,{file,wave},[],fraction=>progress(fraction,wave.seconds))
  return makeTransferRecord({video,title,artist,version,seconds:wave.seconds,words,landmarks})
 }
 signal.throwIfAborted()
 const encoded=await file.arrayBuffer()
 signal.throwIfAborted()
 const audio=await decoder.decodeAudioData(encoded).catch(()=>{
  throw Error('Audio decoding failed. '+useBuilder)
 })
 signal.throwIfAborted()
 if(audio.numberOfChannels>2)throw Error('Select a mono or stereo recording.')
 const seconds=audio.duration
 checkDuration(row,seconds)
 if(Math.abs(duration-seconds)>2)throw Error('Incomplete decode. '+useBuilder)
 const channels=Array.from({length:audio.numberOfChannels},(_,index)=>audio.getChannelData(index))
 const {words,landmarks}=await askWorker(worker,signal,{channels,rate:audio.sampleRate},channels.map(ch=>ch.buffer))
 return makeTransferRecord({video,title,artist,version,seconds,words,landmarks})
}
