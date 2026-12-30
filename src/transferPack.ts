// Shared by the offline builders and Studio. A contributor supplies one
// measurement per video, never media, a file location or a download URL.
// The version is the contributor's description of the recording clock.
type TransferVersion='upload'|'recording'
type TransferDetails={video:string,title:string,artist:string,version:TransferVersion,seconds:number,landmarks?:string}
type TransferRecord=TransferDetails&{frames:number,signature:string}

function transferLabel(value:string,max:number){
 if(typeof value!=='string'||!value.trim()||value.length>max||
    /[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]|[a-z][\w+.-]*:\/\//i.test(value))
  throw Error('Use plain text for the catalog, title and artist.')
 return value.trim()
}
function transferDetails(row:TransferDetails,frames:number):TransferDetails{
 const {video,version,seconds,landmarks}=row
 if(typeof video!=='string'||!/^[-\w]{11}$/.test(video))throw Error('Use an 11-character video ID.')
 if(version!=='upload'&&version!=='recording')throw Error('Choose upload or recording for the source version.')
 if(!Number.isFinite(seconds)||seconds<5||seconds>7200)throw Error('Use a recording between 5 seconds and 2 hours.')
 // Algorithm 1 has a 28,666-sample delay and a 1,365-sample stride.
 // Allow one boundary frame for resampling or rounding the PCM duration.
 const expected=Math.floor((seconds*11025-28666)/1365)
 if(!Number.isInteger(frames)||Math.abs(frames-expected)>1)
  throw Error('The fingerprint does not cover the stated recording length.')
 // Optional spectral peaks live on this same measured clock. Older packs
 // still participate in Chromaprint alignment without a second pass.
 if(landmarks!==undefined){
  if(typeof landmarks!=='string'||!landmarks)throw Error('Invalid recording landmarks.')
  validateLandmarks(landmarks,seconds)
 }
 return {video,title:transferLabel(row.title,320),artist:transferLabel(row.artist,240),version,seconds,
  ...(landmarks!==undefined?{landmarks}:{})}
}

// Chromaprint algorithm 1. Encode changes in bit position, then the
// overflow values in a byte-aligned tail. Use the same bytes in a browser
// and in Node, without a Buffer dependency.
function encodeTransferWords(words:Uint32Array){
 const bytes=new Uint8Array(4+words.length*16),tails:number[]=[]
 bytes[0]=1
 bytes[2]=words.length>>>8
 bytes[3]=words.length
 let pos=32,previous=0
 const write=(value:number,bits:number)=>{
  const i=pos>>>3,offset=pos&7
  bytes[i]|=value<<offset
  if(offset+bits>8)bytes[i+1]|=value>>>(8-offset)
  pos+=bits
 }
 const distinct=new Set<number>()
 for(const word of words){
  if(distinct.size<15)distinct.add(word)
  let changes=word^previous,prior=0
  while(changes){
   const bit=32-Math.clz32(changes&-changes),delta=bit-prior
   write(Math.min(7,delta),3)
   if(delta>=7)tails.push(delta-7)
   changes&=changes-1
   prior=bit
  }
  write(0,3)
  previous=word
 }
 if(distinct.size<Math.min(15,words.length/2))throw Error('Too little variation in the recording fingerprint.')
 pos=Math.ceil(pos/8)*8
 for(const tail of tails)write(tail,5)
 const length=Math.ceil(pos/8)
 let raw=''
 for(let i=0;i<length;i+=8192)raw+=String.fromCharCode(...bytes.subarray(i,Math.min(i+8192,length)))
 return btoa(raw).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')
}
function makeTransferRecord(input:TransferDetails&{words:Uint32Array}):TransferRecord{
 if(!(input?.words instanceof Uint32Array))throw Error('Use measured Chromaprint frames.')
 const frames=input.words.length
 return {...transferDetails(input,frames),frames,signature:encodeTransferWords(input.words)}
}
function readTransferPack(data){
 const fields=(item,keys:string[])=>item&&typeof item==='object'&&!Array.isArray(item)&&
  Object.keys(item).length===keys.length&&keys.every(key=>Object.hasOwn(item,key))
 if(!fields(data,['format','name','date','records'])||data.format!=='studio-transfers-1'||
    !Array.isArray(data.records)||!data.records.length||data.records.length>6000||
    typeof data.date!=='string'||!/^\d{4}-\d\d-\d\d$/.test(data.date)||
    !Number.isFinite(Date.parse(data.date))||new Date(data.date).toISOString().slice(0,10)!==data.date)
  throw Error('Choose a valid recording catalog with up to 6,000 fingerprints.')
 const name=transferLabel(data.name,100)
 const keys=['video','title','artist','version','seconds','frames','signature']
 const seen=new Set<string>(),measurements=new Set<string>()
 let total=0
 function readRow(row){
  if(!fields(row,row?.landmarks===undefined?keys:[...keys,'landmarks']))
   throw Error('Unexpected recording fields in the fingerprint catalog.')
  const {frames,signature}=row
  const details=transferDetails(row,frames)
  const {video,version}=details
  if(seen.has(video))throw Error('Keep one fingerprint per video in the recording catalog.')
  seen.add(video)
  total+=frames
  if(total>6000000)throw Error('Use a smaller fingerprint catalog.')
  // Check the compressed header and every frame, including the final
  // overflow bits. Reject hidden trailing data and noncanonical encodings.
  const words=expandSignature(signature,frames)
  if(encodeTransferWords(words)!==signature)throw Error('Invalid recording fingerprint encoding.')
  if(measurements.has(signature))throw Error('The same fingerprint was assigned to more than one video.')
  measurements.add(signature)
  return {...details,frames,signature,print:'transfer-'+video,videos:[video],contributor:{name,video,version}}
 }
 const records=Array.from(data.records,(row,i)=>{
  try{return readRow(row)}
  catch(error){throw Error('Recording '+(i+1)+' · '+error.message)}
 })
 return {format:data.format,name,date:data.date,records}
}
function exportTransferPack(pack){
 if(pack?.format!=='studio-transfers-1')throw Error('Choose a contributor catalog.')
 const {format,name,date}=pack
 return {format,name,date,records:pack.records.map(({video,title,artist,version,seconds,frames,signature,landmarks})=>
  ({video,title,artist,version,seconds,frames,signature,...(landmarks!==undefined?{landmarks}:{})}))}
}
