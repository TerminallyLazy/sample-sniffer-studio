// Inspect only RIFF headers on the UI thread. A long waveform can be several
// gigabytes. Never give the browser a whole-file ArrayBuffer for this path.
const waveName=/\.wav(?:e)?$/i
const waveRates=[11025,22050,44100,48000,88200,96000]
const waveLimit=7200*96000*4+16*1024*1024
const waveAdvice='Use 16-bit mono or stereo WAV, or see File guide for the command-line builder.'

function fileIssue(file){
 if(!file.size||!allowedFiles.test(file.name))return 'Choose a supported audio file.'
 if(file.size>waveLimit)return 'File too large. '+useBuilder
 if(file.size>fileLimit&&!waveName.test(file.name))return 'Over 128 MiB. '+waveAdvice
}

async function waveInfo(file,signal){
 const fail=()=>{throw Error('Incomplete or invalid WAV file. '+useBuilder)}
 const read=async(offset,size)=>{
  signal.throwIfAborted()
  if(offset+size>file.size)fail()
  const data=await file.slice(offset,offset+size).arrayBuffer()
  if(data.byteLength!==size)fail()
  return new DataView(data)
 }
 const tag=(view,offset)=>String.fromCharCode(...new Uint8Array(view.buffer,offset,4))
 const riff=await read(0,12)
 if(tag(riff,0)!=='RIFF'||tag(riff,8)!=='WAVE'||riff.getUint32(4,true)+8!==file.size)fail()
 let offset=12,format,data,chunks=0
 while(offset<file.size){
  if(++chunks>256)fail()
  const header=await read(offset,8)
  const name=tag(header,0),size=header.getUint32(4,true)
  offset+=8
  if(offset+size>file.size)fail()
  if(name==='fmt '){
   if(format||size<16)fail()
   const fmt=await read(offset,Math.min(40,size))
   const code=fmt.getUint16(0,true),channels=fmt.getUint16(2,true),rate=fmt.getUint32(4,true)
   const block=fmt.getUint16(12,true),bits=fmt.getUint16(14,true)
   // WAVE_FORMAT_EXTENSIBLE may describe compressed or floating-point
   // data. Accept only its PCM subtype and the full 16 valid bits.
   const pcmGuid=[1,0,0,0,0,0,16,0,128,0,0,170,0,56,155,113]
   const pcm=code===1||code===65534&&size>=40&&fmt.getUint16(16,true)>=22&&
    fmt.getUint16(18,true)===16&&pcmGuid.every((byte,i)=>fmt.getUint8(i+24)===byte)
   if(!pcm||bits!==16||![1,2].includes(channels))throw Error(waveAdvice)
   if(!waveRates.includes(rate))throw Error('Unsupported WAV sample rate. '+useBuilder)
   if(block!==channels*2||fmt.getUint32(8,true)!==rate*block)fail()
   format={rate,block}
  }else if(name==='data'){
   if(data)fail()
   data={offset,size}
  }
  offset+=size+(size%2)
 }
 if(!format||!data||offset!==file.size||data.size%format.block)fail()
 const samples=data.size/format.block
 return {...format,offset:data.offset,samples,seconds:samples/format.rate}
}
