// Chromaprint's public compressed representation, as written by fpcalc.
// This expands time-indexed acoustic features, never audio. Each frame
// contains a list of changed bit positions relative to the previous frame.
function expandSignature(encoded,expected){
 const invalid=()=>{throw Error('Invalid Chromaprint signature.')}
 if(!Number.isInteger(expected)||expected<1||expected>65535||typeof encoded!=='string'||
    encoded.length>Math.ceil(expected*17+16)||!/^[\w-]+={0,2}$/.test(encoded))invalid()
 const raw=atob(encoded.replaceAll('-','+').replaceAll('_','/'))
 const bytes=Uint8Array.from(raw,c=>c.charCodeAt(0))
 if(bytes.length<5||bytes[0]!==1||bytes[1]*65536+bytes[2]*256+bytes[3]!==expected)invalid()
 const read=(offset,bits)=>{
  if(offset+bits>bytes.length*8)invalid()
  const i=offset>>>3
  return ((bytes[i]|(bytes[i+1]<<8))>>>(offset&7))&((1<<bits)-1)
 }
 let end=32
 for(let count=0;count<expected;end+=3)if(!read(end,3))count++
 let overflow=Math.ceil(end/8)*8,index=0,bit=0,word=0
 const frames=new Uint32Array(expected)
 for(let pos=32;pos<end;pos+=3){
  let step=read(pos,3)
  if(!step){frames[index++]=word;bit=0;continue}
  if(step===7){step+=read(overflow,5);overflow+=5}
  bit+=step
  if(bit>32)invalid()
  word^=1<<(bit-1)
 }
 if(Math.ceil(overflow/8)!==bytes.length)invalid()
 return frames
}

// Compare two different submissions of one recording. These measurements
// need a stable shared clock before the editor can cross-check individual
// passages. Return the second recording's offset in frames. A renamed
// duplicate or a nearly constant sequence contributes no new evidence.
function signatureAgreement(first,second){
 const a=expandSignature(first.signature,first.frames),b=expandSignature(second.signature,second.frames)
 const size=Math.min(a.length,b.length)
 if(size<64||first.signature===second.signature)return
 const radius=Math.min(120,Math.floor(size*.15))
 const count=x=>{
  x-=x>>>1&0x55555555
  x=(x&0x33333333)+(x>>>2&0x33333333)
  return ((x+(x>>>4)&0x0f0f0f0f)*0x01010101)>>>24
 }
 function distance(shift){
  const start=Math.max(0,-shift),end=Math.min(a.length,b.length-shift)
  let sum=0
  for(let i=start;i<end;i++)sum+=count(a[i]^b[i+shift])
  return sum/(end-start)
 }
 let lag=0,best=Infinity
 for(let shift=-radius;shift<=radius;shift++){
  const error=distance(shift)
  if(error<best){best=error;lag=shift}
 }
 if(best<.35||best>7.5)return
 const margin=(distance(lag-7)+distance(lag+7))/2-best
 if(margin<5)return
 return {lag,difference:Math.round(best*100)/100,margin:Math.round(margin*100)/100}
}

// Store only the difference of a two-channel song for the extra local
// checks. The normal mono buffer and playback path are untouched. Ignore
// dual mono and very low level differences such as quantization noise.
function measureStereoSide(mid,left,right){
 if(!mid?.length||left?.length!==mid.length||right?.length!==mid.length)return
 const n=mid.length
 let distinct=false
 for(let i=0;i<n;i+=22050){
  const end=Math.min(i+22050,n)
  let centre=0,edge=0
  for(let j=i;j<end;j++){
   const a=left[j],b=right[j],d=(a-b)*.5
   // Refuse a different local file or decoder clock, even at equal length.
   if(!(Math.abs((a+b)*.5-mid[j])<.00001))return
   edge+=d*d;centre+=mid[j]*mid[j]
  }
  if(edge>Math.max((end-i)*1e-8,centre*.0001))distinct=true
 }
 if(!distinct)return
 const side=new Int16Array(n)
 for(let i=0;i<n;i++)side[i]=Math.min(32767,Math.max(-32768,Math.round((left[i]-right[i])*16384)))
 return side
}

// Use exactly the same mono view for a channel search and for audition.
// Only the preview gets level compensation, never the detector.
function stereoListeningLane(mid,side,layer,output=new Float32Array(mid.length)){
 if(side?.length!==mid.length||output.length!==mid.length)throw Error('Stereo timing changed.')
 if(layer==='side')for(let i=0;i<mid.length;i++)output[i]=side[i]/32768
 else{
  const scale=layer==='left'?1/32768:-1/32768
  for(let i=0;i<mid.length;i++)output[i]=mid[i]+side[i]*scale
 }
 return output
}
function auditionStereoLead(mid,side,layer){
 const lane=stereoListeningLane(mid,side,layer)
 let goal=0,level=0,peak=0
 for(let i=0;i<lane.length;i++){
  level+=lane[i]*lane[i];goal+=mid[i]*mid[i]
  peak=Math.max(peak,Math.abs(lane[i]))
 }
 // The difference can be much quieter than the original. Bring it closer
 // to the mix level without exceeding a fourfold gain or 90% peak.
 const gain=Math.min(.9/(peak+1e-9),layer==='side'?Math.max(1,Math.min(4,Math.sqrt(goal/(level+1e-9)))):1)
 for(let i=0;i<lane.length;i++)lane[i]*=gain*Math.min(i/176,(lane.length-1-i)/176,1)
 return lane
}

// Keep only one alignment for the same passage in the same recording.
// Repetitions elsewhere, or other sources at exactly the same moment, survive.
function combineRecordingCues(hits){
 const overlap=(a,b)=>Math.min(a.end,b.end)-Math.max(a.start,b.start)
 const strength=h=>(1-h.difference/17)**2*Math.sqrt(Math.min(h.frames,115))*(h.layer==='mix'?1:.92)
 const filtered=[]
 for(const h of hits.sort((a,b)=>Number(a.layer==='phrase')-Number(b.layer==='phrase')||strength(b)-strength(a))){
  let keep=true
  for(const v of filtered){
   const shared=overlap(h,v)
   if(shared<=0)continue
   const sameSpot=shared>.55*Math.min(h.end-h.start,v.end-v.start)
   const t=Math.max(h.start,v.start)
   const source=x=>x.reverse?x.sourceEnd-(t-x.start)*x.rate:x.sourceStart+(t-x.start)*x.rate
   if(h.reverse===v.reverse&&Math.abs(h.rate-v.rate)<.024&&Math.abs(source(h)-source(v))<.45&&shared>.4){
    // Keep the tighter alignment. Extending through weak neighbours would
    // turn uncertain margins into measured time in the exported map.
    keep=false;break
   }
   if(sameSpot){keep=false;break}
  }
  if(keep)filtered.push(h)
 }
 return filtered.sort((a,b)=>a.start-b.start)
}

// Repeating one sampled bar for an entire song does not make the two
// recordings identical. Look for sustained coverage on both time axes.
function longRecordingAlignment(cues,target,reference){
 let covered=0,end=0
 for(const cue of [...cues].sort((a,b)=>a.sourceStart-b.sourceStart)){
  covered+=Math.max(0,cue.sourceEnd-Math.max(end,cue.sourceStart))
  end=Math.max(end,cue.sourceEnd)
 }
 const duration=cues.reduce((s,c)=>s+c.end-c.start,0)
 const minimum=Math.min(75,Math.max(14,Math.min(target,reference)*.55))
 return covered>minimum&&duration>minimum
}

// A direction split creates complementary sparse arrays of measurements.
// Preserve their original indices for a later search of the same song.
function mergeRecordingMeasures(pieces){
 const data=pieces[0]
 for(const next of pieces.slice(1)){
  for(const [key,grid] of Object.entries(next)){
   if(key.startsWith('active_')){data[key]??=grid;continue}
   if(!Array.isArray(grid))continue
   if(!data[key])data[key]=grid
   else grid.forEach((words,i)=>{if(words)data[key][i]=words})
  }
 }
 return data
}

// Restore the serial search order before suppressing duplicate alignments.
// This makes tie breaks independent of worker order and thread count.
function finishRecordingScan(records,seconds,parts){
 const candidates=parts[0].candidates
 let passes=0,comparisons=0
 for(const part of parts){
  passes+=part.passes;comparisons+=part.comparisons
 }
 const groups=[]
 for(const [id,base] of candidates.entries()){
  const raw=parts.length===1?base:parts.flatMap(part=>part.candidates[id])
  if(!raw.length)continue
  if(parts.length>1){
   raw.sort((a,b)=>(a.scanOrder??Infinity)-(b.scanOrder??Infinity))
   for(const h of raw)delete h.scanOrder
  }
  const cues=combineRecordingCues(raw)
  const possibleSameRecording=longRecordingAlignment(cues,seconds,records[id].seconds)
  groups.push({id,cues,possibleSameRecording})
 }
 groups.sort((a,b)=>Number(a.possibleSameRecording)-Number(b.possibleSameRecording)||a.cues[0].start-b.cues[0].start)
 return {searched:passes?records.length:0,passes,comparisons,groups,...(parts.some(part=>part.stereo)?{stereo:true}:{})}
}
