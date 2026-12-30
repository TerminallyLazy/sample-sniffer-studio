// Only the provided target enters this analysis. Try two independent
// listening passes when the song has aligned repetitions. One subtracts
// a stable repeated layer, the other estimates what the cycles share.
// These diagnostic arrays are never played, exported or stored.
function repeatingLayer(pcm,pairs){
 const hz=44100,hop=5512,n=pcm.length
 if(!pairs?.length||n<5*hz)return null
 function relationship(start,shift,size,step=11){
  let xx=0,yy=0,xy=0
  for(let k=start;k<start+size;k+=step){
   const x=pcm[k],y=pcm[k+shift]
   xx+=x*x;yy+=y*y;xy+=x*y
  }
  return xx>1e-6&&yy>1e-6?xy/Math.sqrt(xx*yy):0
 }
 const offsets=new Set()
 for(const {first,again,speed,inverted} of pairs){
  if(inverted||Math.abs(1-speed)>.0004||first[1]-first[0]<.4)continue
  const offset=Math.round((again[0]-first[0])*hz)
  if(offset<hz*.4||offset>n/2+hop)continue
  if([...offsets].some(k=>Math.abs(k-offset)<6))continue
  const start=Math.round(first[0]*hz),size=Math.min(hz,Math.floor((first[1]-first[0])*hz),n-start-offset-16)
  let best=.4,lag=0
  for(let s=offset-10;s<=offset+10;s++){
   const c=relationship(start,s,size,8)
   if(c>best){best=c;lag=s}
  }
  if(!lag)continue
  for(let j=1;j<=3&&j*lag<n-hop*2;j++){
   offsets.add(lag*j);offsets.add(-lag*j)
  }
  if(offsets.size>=18)break
 }
 if(!offsets.size)return null
 const ramp=Float32Array.from({length:hop},(_,i)=>.5-.5*Math.cos(i*Math.PI/hop))
 const residual=new Float32Array(n)
 let active=0
 const block=hop*2
 for(let i=0;i+block<=n;i+=hop){
  const near=[]
  for(const offset of offsets){
   if(i+offset<0||i+block+offset>n)continue
   const value=relationship(i,offset,block,16)
   if(value>.28)near.push({offset,value})
  }
  if(near.length<2)continue
  near.sort((a,b)=>b.value-a.value)
  let a=0,b=0,best=0
  for(let j=0;j<Math.min(6,near.length);j++)for(let k=0;k<j;k++){
   const x=near[j],y=near[k]
   if(Math.abs(x.offset-y.offset)<hz*.3)continue
   const c=relationship(i+x.offset,y.offset-x.offset,block,13)
   const rank=c+.12*(x.value+y.value)
   if(c>=.86&&rank>best){best=rank;a=x.offset;b=y.offset}
  }
  if(!a)continue
  let yy=0,xy=0,xx=0
  for(let j=i;j<i+block;j+=4){
   const v=(pcm[j+a]+pcm[j+b])*.5
   yy+=v*v;xy+=pcm[j]*v;xx+=pcm[j]*pcm[j]
  }
  const gain=xy/(yy+1e-12)
  if(gain<.15||gain>4||xy*xy>.995*xx*yy)continue
  active+=hop
  for(let j=0;j<block;j++){
   const k=i+j,value=pcm[k]-gain*.5*(pcm[k+a]+pcm[k+b])
   residual[k]+=value*(j<hop?ramp[j]:1-ramp[j-hop])
  }
 }
 return active>1.6*hz?residual:null
}

// Estimate the sound shared by a group of aligned cycles. Speech in one
// cycle tends to occupy different frequency bins from speech in another.
// A robust estimate in each bin can retain the shared music when a
// sample-by-sample average is masked. No part of this signal leaves the worker.
function sharedSpectrum(pcm,pairs){
 if(!pairs?.length||pcm.length<5*44100)return null
 const hz=44100,n=1024,step=4,hop=n/4,bins=n/2-24
 const fft=forensics.probe.fft(n)
 const lags=[]
 const size=pcm.length
 function corr(x,y,len,inc){
  let xx=0,yy=0,xy=0
  for(let k=0;k<len;k+=inc){
   const a=pcm[x+k],b=pcm[y+k]
   xx+=a*a;yy+=b*b;xy+=a*b
  }
  return Math.abs(xx*yy)>1e-10?xy/Math.sqrt(xx*yy):0
 }
 for(const {first,again,speed,inverted} of pairs){
  if(inverted||Math.abs(speed-1)>.00025||first[1]-first[0]<.4)continue
  const guess=Math.round((again[0]-first[0])*hz)
  if(guess<hz*.35||guess>size*.64||lags.some(x=>Math.abs(x-guess)<=5))continue
  const start=Math.round(first[0]*hz),len=Math.min(hz*2,Math.floor((first[1]-first[0])*hz),size-start-guess-10)
  if(len<.32*hz)continue
  let best=.135,lag=0
  for(let j=guess-8;j<=guess+8;j++){
   const score=corr(start,start+j,len,7)
   if(score>best){best=score;lag=j}
  }
  if(lag>0&&!lags.some(k=>Math.abs(k-lag)<3))lags.push(lag)
  if(lags.length>=10)break
 }
 if(!lags.length)return null
 const offsets=[]
 function add(lag){
  if(lag>size-n*step||offsets.some(x=>Math.abs(x-lag)<4))return
  offsets.push(lag,-lag)
 }
 for(const lag of lags)add(lag)
 for(let j=2;j<=5;j++)for(const lag of lags)if(offsets.length<36)add(lag*j)
 if(offsets.length<2)return null
 const gain=Float64Array.from({length:n},(_,j)=>(1-Math.cos(j*2*Math.PI/n))/(3*n))
 const out=new Float32Array(size)
 const real=Array.from({length:6},()=>new Float64Array(bins)),imag=real.map(()=>new Float64Array(bins))
 const re=new Float64Array(n),im=new Float64Array(n)
 const stack=new Float64Array(real.length)
 function middle(source,bin,n){
  for(let i=0;i<n;i++){
   const v=source[i][bin]
   let j=i
   while(j>0&&stack[j-1]>v){stack[j]=stack[j-1];j--}
   stack[j]=v
  }
  return (stack[n>>1]+stack[(n-1)>>1])*.5
 }
 let active=0
 for(let start=0;start+n*step<=size;start+=hop*step){
  const left=Math.max(0,start-5*n*step),len=Math.min(11*n*step,size-left)
  const links=[]
  for(const offset of offsets){
   if(left+offset<0||left+len+offset>size)continue
   const r=corr(left,left+offset,len,47)
   if(r>.086)links.push({offset,r})
  }
  if(links.length<2)continue
  links.sort((a,b)=>b.r-a.r)
  const positions=[0]
  for(const {offset}of links){
   if(positions.some(j=>Math.abs(j-offset)<hz*.25))continue
   if(positions.length>1&&corr(left+positions[1],left+offset,len,41)<.064)continue
   positions.push(offset)
   if(positions.length===real.length)break
  }
  if(positions.length<3||links[1].r<.115)continue
  if(links[1].r<.99)active+=hop
  for(let i=0;i<positions.length;i++){
   fft(pcm,start+n*step/2+positions[i],step)
   real[i].set(fft.real.subarray(0,bins))
   imag[i].set(fft.imag.subarray(0,bins))
  }
  for(let b=1;b<bins;b++){
   re[n-b]=re[b]=middle(real,b,positions.length)
   im[n-b]=-(im[b]=middle(imag,b,positions.length))
  }
  const signal=fft.inverse(re,im)
  for(let j=0;j<n;j++){
   const value=signal[j]*gain[j],k=start+step*j
   out[k]+=value;out[k+1]+=value;out[k+2]+=value;out[k+3]+=value
  }
 }
 return active*step>1.6*hz?out:null
}

// A kick or snare can dominate an otherwise identifiable passage. Preserve
// the phase of the mix and reduce brief peaks using two local power medians,
// across time and across neighbouring frequencies. Work at 11,025 Hz like
// Chromaprint. The ring buffers cover only 13 frames, even on a long song.
// Search this diagnostic signal only at its native spacing and require
// evidence at the very same offset in the unprocessed mix.
function sustainedLayer(pcm){
 const n=512,step=4,hop=n/4,radius=6,width=2*radius+1,bins=242
 const fft=forensics.probe.fft(n)
 const ring=size=>Array.from({length:size},()=>new Float64Array(bins))
 const power=ring(width),real=ring(radius+1),imag=ring(radius+1)
 const re=new Float64Array(n),im=new Float64Array(n),window=new Float64Array(width)
 // Two Hann windows at 75% overlap give a constant gain of 1.5.
 const gain=Float64Array.from({length:n},(_,j)=>(1-Math.cos(j*2*Math.PI/n))/(3*n))
 const out=new Float32Array(pcm.length)
 let frame=0,attacks=0
 for(let centre=-n*step/2;centre<=pcm.length+(n/2+radius*hop)*step;centre+=hop*step,frame++){
  const p=fft(pcm,centre,step),slot=frame%(radius+1)
  power[frame%width].set(p.subarray(0,bins))
  real[slot].set(fft.real.subarray(0,bins));imag[slot].set(fft.imag.subarray(0,bins))
  if(frame<radius)continue
  const place=(frame-radius)%(radius+1),current=power[(frame-radius)%width]
  let transient=0
  for(let b=1;b<bins;b++){
   for(let j=0;j<width;j++)window[j]=power[j][b]
   const along=window.sort()[radius]
   for(let j=0;j<width;j++)window[j]=current[Math.min(bins-1,Math.abs(b+j-radius))]
   const across=window.sort()[radius]
   const ratio=along/(across+.22*current[b]+1e-10)
   if(ratio<.24&&current[b]>.0001)transient++
   const factor=.05+.95*Math.min(1,Math.sqrt(ratio))
   re[n-b]=re[b]=real[place][b]*factor
   im[n-b]=-(im[b]=imag[place][b]*factor)
  }
  if(transient>16)attacks++
  const signal=fft.inverse(re,im)
  const start=centre-step*(radius*hop+n/2)
  for(let j=Math.max(0,-start/step);j<n&&start+j*step<out.length;j++){
   const v=signal[j]*gain[j]
   for(let i=start+j*step;i<Math.min(out.length,start+(j+1)*step);i++)out[i]+=v
  }
 }
 return attacks>=3?out:null
}

function featureDifferences(x){
 x-=x>>>1&0x55555555
 x=(x&0x33333333)+(x>>>2&0x33333333)
 return ((x+(x>>>4)&0x0f0f0f0f)*0x01010101)>>>24
}

// Once a tempo hypothesis has passed the full search, test for residual
// drift on four non-overlapping parts of the passage. A steadily growing
// offset can put the actual speed between two settings of the search grid.
// This only refines a measured interval. It cannot create a new candidate.
function refineTempo(words,row,q,s,n){
 if(n<36)return
 let x=0,y=0,xx=0,xy=0,yy=0
 for(let part=0;part<4;part++){
  const a=Math.max(3-s,Math.floor(n*part/4)),b=Math.min(row.length-s-3,Math.floor(n*(part+1)/4))
  if(b-a<6)return
  const score=[]
  for(let shift=-3;shift<=3;shift++){
   let sum=0
   for(let i=a;i<b;i++)sum+=featureDifferences(words[q+i]^row[s+i+shift])
   score.push(sum/(b-a))
  }
  // Three neighbouring distances locate the minimum between frames.
  const best=score.indexOf(Math.min(...score))
  if(!best||best===6||score[best]>11.5)return
  const curve=score[best-1]+score[best+1]-2*score[best]
  if(curve<1)return
  const offset=best-3+(score[best-1]-score[best+1])/(2*curve),time=(a+b-1)/2
  x+=time;y+=offset;xx+=time*time;xy+=time*offset;yy+=offset*offset
 }
 const covariance=4*xy-x*y,spread=4*xx-x*x
 const slope=covariance/spread
 if(Math.abs(slope)*n<.75||Math.abs(slope)>.04||covariance*covariance<.8*spread*(4*yy-y*y))return
 const first=s+(y-slope*x)/4,last=first+n*(1+slope)
 if(first<0||last>row.length)return
 return {first,last,slope}
}

// Compare a proposed position against the preceding and following
// offsets over exactly the same observations. Each pair contributes
// two displaced distances and two aligned distances, including at edges.
function adjacentGain(words,row,q,s,n,stride=1){
 const bits=featureDifferences
 let gain=0
 for(let j=1;j<n;j++){
  const a=words[Math.floor((q+j-1)*stride)],b=words[Math.floor((q+j)*stride)]
  const x=row[s+j-1],y=row[s+j]
  gain+=bits(a^y)+bits(b^x)-bits(a^x)-bits(b^y)
 }
 return gain
}

// For a subsecond cut the widest filters can be dominated by the sounds
// on either side. Align just the seven short classifiers to the same
// centres as passages.rs (FAST = 0x00ff3330). Require close agreement
// across the cut, a clean middle, or a sharp peak at the proposed offset.
function shortBandSupport(words,row,q,s,n){
 const narrow=(a,i)=>(a[i+3]&0x0300)|(a[i+4]&0xcc0000)|(a[i+6]&0x330030)|(a[i+7]&0x3000)
 const x=new Uint32Array(n),y=new Uint32Array(n)
 let errors=0,middle=0
 for(let j=0;j<n;j++){
  x[j]=narrow(words,q+j);y[j]=narrow(row,s+j)
  const d=featureDifferences(x[j]^y[j])
  errors+=d
  if(j>=2&&j<n-2)middle+=d
 }
 // Scale short_detail's 24-bit timing advantage over seven pairs.
 return errors*2<3*n||middle<=n-4||7*adjacentGain(x,y,0,0,n)>=24*(n-1)
}

// A consensus can include sounds from neighbouring cycles. Before placing
// one on the timeline, require above-background agreement in the unmodified
// target at that same time, orientation, tuning and offset. This prevents a
// loop that skips a bar from automatically filling the gap.
function originalSupport(words,row,q,s,n,stride){
 const bits=featureDifferences
 let distance=0,control=0,count=0,close=0
 for(let j=0;j<n;j++){
  const frame=words[Math.floor((q+j)*stride)],error=bits(frame^row[s+j])
  distance+=error
  if(error<13)close++
  for(const k of [-13,-7,-4,4,7,13]){
   const i=s+j+k
   if(i<0||i>=row.length)continue
   control+=bits(frame^row[i]);count++
  }
 }
 if(!count||distance/n>=12||close<n*.57||control/count-distance/n<=2.15)return false
 // A short alignment can beat the distant controls after filtering even
 // when the original mix fits a neighbouring frame just as well. Check
 // both one-frame shifts on the same samples, excluding unmatched edges.
 return n>=18||adjacentGain(words,row,q,s,n,stride)>0
}

function recordingRates(){
 const pitch=[0,1,-1,2,-2,3,-3,4,-4,5,-5,6,-6,7,-7,12,-12]
 const deck=[1.35,1/1.35,1.006,.994,1.015,1/1.015]
 const forward=[...pitch.map(s=>2**(s/12)),...deck,
  ...Array.from({length:12},(_,i)=>2**((i-5.5)/12))]
 return [...forward,...pitch.map(s=>-(2**(s/12))),-1.35,-1/1.35]
}
// An analog transfer may play slightly fast or slow even before it is
// sampled. Search both directions with the same grid and fill the gaps
// around normal speed in eighths of a semitone. Keep the native stride
// here. The separate tempo search already tests independent time warps.
function transferRates(base){
 const fine=[]
 for(const n of [3,5,6,7,9,10,11,13,14,15])fine.push(2**(n/96),2**(-n/96))
 const forward=base.filter(x=>x>0).concat(fine)
 return fine.concat(forward.map(x=>-x).filter(x=>!base.includes(x)))
}
function recordingStrides(signed,phase,rates){
 if(phase>=0)return [1]
 const normalized=Math.abs(signed)
 if(normalized===1)return [1,...rates.filter(x=>x>0&&x!==1&&x>=.7&&x<=1.42)]
 if(Math.abs(normalized-1)<=.025||normalized<.65||normalized>1.6)return [1]
 // After compensating for the pitch, test playback rates that change
 // independently. The two initial settings cover a record player and a
 // change in pitch with the original tempo. Use only the primary index
 // for additional warps, because they repeat or skip measured frames.
 const strides=[1,normalized]
 for(let step=-6;step<=6;step++){
  const warp=2**(step/12),speed=normalized/warp
  if(step&&speed>=.72&&speed<=1.41&&Math.abs(warp-normalized)>.012)strides.push(warp)
 }
 return strides
}
// Large independent pitch and speed changes can change the observation
// window enough to erase a time-warped fingerprint. Keep the same frequency
// resolution but measure the mix again at the requested frame spacing.
function tempoMeasurements(){
 const scans=[]
 for(let pitch=-7;pitch<=7;pitch++){
  for(let offset=-10;offset<=10;offset++){
   if(Math.abs(offset)<4||Math.abs(pitch-offset)>5)continue
   scans.push({factor:2**(pitch/12),spacing:Math.round(1365*2**(offset/12))})
  }
 }
 return scans
}
// A borderline eight-frame hit with a strong narrow-filter match needs
// support at the same times in two other grids of the *original* mix.
// The four grids are separated by one quarter of a measurement step.
// Compare at the nearest frame on each, without trying adjacent offsets.
// Keep enough context at a cut boundary for the centred filters, including
// the trailing observations they need even on an isolated 1.5 second file.
const recordingPhases=[19,18.5,18.25,18.75]
function shortTimingSupport(engine,phases,phase,q,id,s){
 if(phase<0)return false
 let votes=0
 for(let i=0;i<recordingPhases.length;i++){
  if(i===phase||!phases[i])continue
  const at=q+Math.round(recordingPhases[i]-recordingPhases[phase])
  if(at<0||at+15>phases[i].length)continue
  const place=engine.word_buffer(15)
  new Uint32Array(engine.memory.buffer,place,15).set(phases[i].subarray(at,at+15))
  if(engine.supports_short(id,s)&&++votes>=2)return true
 }
 return false
}

// Short samples are often surrounded by different sounds at each repeat.
// Re-measure both occurrences in isolation. Neither the repeat itself nor
// an alignment found on just one side can fill the other occurrence.
function checkRepeatedCuts(engine,records,pcm,pairs,progress,memo,groups){
 const hz=44100,hop=1365/11025,mid=engine.delay()/22050
 const saved=memo?.input?.cuts,store=memo?.output
 const cuts=saved||[]
 const reuse=new Map()
 function window(span){
  const start=Math.max(0,Math.round(hz*span[0])),end=Math.min(pcm.length,Math.round(hz*span[1]))
  const key=start+'-'+end
  if(reuse.has(key))return reuse.get(key)
  const phases=[]
  for(const phase of recordingPhases){
   const guard=Math.round(phase*hop*hz),size=end-start+2*guard
   const ptr=engine.audio_buffer(size),audio=new Int16Array(engine.memory.buffer,ptr,size)
   audio.fill(0,0,guard);audio.fill(0,size-guard)
   for(let i=start;i<end;i++)audio[guard+i-start]=Math.max(-32768,Math.min(32767,pcm[i]*32767))
   const n=engine.measure(hz)
   phases.push(new Uint32Array(engine.memory.buffer,engine.measured_words(),n).slice())
  }
  const result={start:start/hz,end:end/hz,phases}
  reuse.set(key,result)
  return result
 }
 if(!memo?.input)for(const {first,again,speed} of pairs||[]){
  // A longer interval already has room for fully supported frames.
  if(Math.abs(speed-1)>.003||first[1]>again[0]||
     [first,again].some(([a,b])=>b-a<1.14||b-a>5.5))continue
  cuts.push([window(first),window(again)])
 }
 if(store&&cuts.length)store.cuts=cuts
 let passes=0,comparisons=0
 const checked=new Map()
 function placements(cut){
  if(checked.has(cut))return checked.get(cut)
  const {start,end,phases}=cut
  const found=[]
  for(const [phase,words] of phases.entries()){
   if(words.length<8)continue
   const ptr=engine.word_buffer(words.length)
   new Uint32Array(engine.memory.buffer,ptr,words.length).set(words)
   engine.use_signature()
   passes++
   const offset=start+mid-recordingPhases[phase]*hop
   const hits=[]
   for(const centred of [false,true]){
    const n=centred?engine.search_centred():engine.search(1)
    comparisons++
    const bins=new Uint32Array(engine.memory.buffer,engine.words(),n)
    for(let j=0;j<n;j+=6){
     const id=bins[j],q=bins[j+1],s=bins[j+2],frames=bins[j+3]
     const a=Math.max(start,offset+q*hop),b=Math.min(end,offset+(q+frames)*hop)
     if(b-a<frames*hop*.94)continue
     const t=mid+s*hop,u=Math.min(records[id].seconds,t+frames*hop)
     if(u<=t)continue
     const round=x=>Math.round(x*1000)/1000
     hits.push({id,q,s,cue:{start:round(a),end:round(b),sourceStart:round(t),sourceEnd:round(u),frames,
      rate:1,pitch:0,reverse:false,layer:'phrase',...(centred?{centred}:{}),difference:bins[j+4]/100,margin:bins[j+5]/100}})
    }
   }
   for(const hit of hits){
    const {id,q,s,cue}=hit
    if(cue.centred&&cue.frames===8&&cue.difference>3.6&&!shortTimingSupport(engine,phases,phase,q,id,s))continue
    found.push(hit)
   }
  }
  checked.set(cut,found)
  return found
 }
 for(const [index,[first,again]] of cuts.entries()){
  if(index%4===0)progress({layer:'phrase',index,total:cuts.length})
  const delta=again.start-first.start
  const unique=new Set()
  const a=placements(first),b=placements(again)
  for(const x of a)for(const y of b){
   if(x.id!==y.id)continue
   const v=x.cue,w=y.cue
   if(Math.abs((v.sourceStart-v.start)-(w.sourceStart-w.start+delta))>.17)continue
   if(Math.min(v.sourceEnd,w.sourceEnd)-Math.max(v.sourceStart,w.sourceStart)<.58)continue
   unique.add(x);unique.add(y)
  }
  for(const {id,cue} of unique)groups[id].push(cue)
 }
 return {passes,comparisons}
}

// Reduce only a directly measured foreground recording. A separate
// buffer receives overlapping predictions and never leaves this worker.
function behindRecording(target,sources){
 const {samples,weights,hop}=snifferDSP.reducedBlocks(target,sources)
 const blocks=weights.length,hz=44100
 const ranges=[]
 let i=0,duration=0
 while(i<blocks){
  if(!weights[i]){i++;continue}
  const from=i++
  let last=from,total=1
  while(i<blocks&&i-last<4){
   if(weights[i]){last=i;total++}
   i++
  }
  if(total*hop<1.5*hz)continue
  ranges.push([from*hop/hz,(last+2)*hop/hz])
  duration+=total*hop/hz
 }
 return ranges.length?{samples,duration,ranges}:null
}

// A transition into digital silence can share a short feature sequence
// with the end of an unrelated transfer. Keep only the amount of time
// with measurable samples in each 20 ms block, never the samples.
function audibleBlocks(pcm){
 const n=Math.ceil(pcm.length/882),prefix=new Uint32Array(n+1)
 for(let i=0;i<n;i++){
  const end=Math.min((i+1)*882,pcm.length)
  prefix[i+1]=prefix[i]
  for(let j=i*882;j<end;j++){
   if(Math.abs(pcm[j])>=1/32768){prefix[i+1]++;break}
  }
 }
 return prefix
}
function audiblePart(blocks,start,end){
 const a=Math.max(0,Math.floor(start*50)),b=Math.min(blocks.length-1,Math.ceil(end*50))
 return b>a?(blocks[b]-blocks[a])/(b-a):0
}

function usableReduction(under,start,end){
 return end-start>=1.5&&under.ranges.some(([a,b])=>Math.min(b,end)-Math.max(a,start)>=.6*(end-start))
}

// The reduced samples stay inside the original worker. Limit both methods
// to intervals where the foreground prediction actually had support.
function checkReducedPeaks(under,records,blocks,progress){
 const ids=[],sources=[]
 for(const [id,{landmarks,seconds}] of records.entries())if(landmarks){
  ids.push(id);sources.push({landmarks,seconds})
 }
 if(!ids.length)return
 try{
  let last=-1
  const result=searchLandmarks(under.samples,44100,sources,fraction=>{
   const index=Math.min(99,Math.floor(fraction*100))
   if(index>last){last=index;progress({layer:'underPeaks',index,total:100})}
  })
  const groups=[]
  for(const {id,cues} of result.groups){
   const kept=cues.filter(({start,end})=>usableReduction(under,start,end)&&audiblePart(blocks,start,end)>=.65)
   // A reduced segment alone cannot identify the whole target as a copy.
   if(kept.length)groups.push({id,cues:kept.map(c=>({...c,layer:'under'}))})
  }
  return {...result,groups,ids}
 }catch{return {problem:'Sound peak search was interrupted on a quieter layer.'}}
}

// A follow-up search can reuse the target measurements for the exact
// same PCM and repeat map. The layer snapshots live in memory in this tab.
// They travel separately from the public results and never appear in a map.
function scanRecordingIndex(engine,records,pcm,pairs,progress,memo=null,part=null,side=null,foreground=null){
 const under=foreground?behindRecording(pcm,foreground):null
 if(foreground&&!under)return {groups:[],passes:0,comparisons:0,searched:0,reducedSeconds:0}
 const replay=memo?.input
 if(replay&&(!replay.mix||replay.samples!==pcm.length))throw Error('The song measurements changed.')
 if(memo&&!replay)memo.output={samples:pcm.length}
 const hz=44100,seconds=pcm.length/hz,hop=1365/11025
 const delay=engine.delay(),centre=delay/22050
 const precision=value=>Math.round(value*1000)/1000
 const candidates=records.map(()=>[])
 const original=[],fineMix=[],reference=[],shortChecks=[]
 const presence={}
 let checked=0
 for(const record of records){
  const words=expandSignature(record.signature,record.frames)
  reference.push(words)
  const ptr=engine.word_buffer(words.length)
  new Uint32Array(engine.memory.buffer,ptr,words.length).set(words)
  if(engine.add_reference()!==++checked)throw Error('This fingerprint collection exceeds the capacity of the sound index.')
 }
 engine.seal()
 const rates=recordingRates(),fineRates=transferRates(rates)
 const directional=part==='forward'||part==='reverse'
 const layers=['mix','sustained','fine','common','fineShared','residual','side','left','right','tempo']
 let passes=0,comparisons=0
 function listen(audio,layer){
  const saved=replay?.[layer],store=memo?.output?(memo.output[layer]=[]):null
  // A short cut can fall across the analysis grid. Recheck at the other
  // quarter-frame phases. Silent guard samples supply context at file edges
  // and never count as observed audio.
  const tempo=layer==='tempo',fine=layer==='fine'||layer==='fineShared'
  const observed=layer==='fineShared'?fineMix:original
  const sourceLayer=layer==='fineShared'?'common':fine?'mix':layer
  const activity='active_'+(layer==='tempo'?'mix':sourceLayer)
  const blocks=replay?.[activity]||(!saved&&(presence[activity]??=audibleBlocks(audio)))
  if(store)memo.output[activity]=blocks
  const channel=layer==='left'||layer==='right'||layer==='side'
  const schedule=tempo?tempoMeasurements():null
  // Include small speed differences between transfers for every channel.
  // Reserve the extra phases and independent tempo changes for the mix.
  const phases=tempo||channel||fine||under?[]:recordingPhases
  const tests=under?rates.concat(fineRates):fine?fineRates:rates
  const total=tempo?schedule.length:tests.length+phases.length
  const priority=layers.indexOf(layer)*1024
  const goal=directional?tests.filter(x=>(x<0)===(part==='reverse')).length+(part==='forward'?phases.length:0):total
  let padding=0,done=0,loaded=false
  for(let index=0;index<total;index++){
   const phase=tempo?-1:index-tests.length
   const signed=tempo?schedule[index].factor:phase<0?tests[index]:1
   const scale=tempo?schedule[index].spacing/1365:1
   // The fixed FFT length is independent of the frame spacing. Only
   // the analysis steps after it stretch in the query's time coordinate.
   const frameCentre=tempo?((delay-4096)*scale+4096)/22050:centre
   // A complete playback-rate grid stays with its original mix and
   // supporting layers. Only the forward pass needs the quarter frames.
   if(directional&&(signed<0)!==(part==='reverse'))continue
   if(!loaded||phase>=0){
    loaded=true
    const guard=Math.round((phase<0?(seconds<8?recordingPhases[0]:0):phases[phase])*hop*hz)
    padding=guard/hz
    if(!saved){
     const ptr=engine.audio_buffer(audio.length+2*guard)
     const target=new Int16Array(engine.memory.buffer,ptr,audio.length+2*guard)
     target.fill(0,0,guard);target.fill(0,guard+audio.length)
     for(let i=0;i<audio.length;i++)target[i+guard]=Math.max(-32768,Math.min(32767,audio[i]*32767))
    }
   }
   const rate=Math.round(hz/signed)
   // Normalizing the playback rate changes the query's time axis. Restore
   // both clocks, including the centre of the feature extraction window.
   const k=hz/Math.abs(rate),reverse=rate<0
   if((seconds+2*padding)*k<3.58)continue
   if(done++%5===0)progress({layer,index:done-1,total:goal})
   let grid
   if(saved){
    const words=saved[index]
    if(tempo)grid=words
    if(!words)continue
    const ptr=engine.word_buffer(words.length)
    new Uint32Array(engine.memory.buffer,ptr,words.length).set(words)
    engine.use_signature()
    if(sourceLayer==='mix')(fine?fineMix:original)[index]=words
   }else{
    const countFrames=tempo?engine.measure_stride(rate,schedule[index].spacing):engine.measure(rate)
    if(countFrames<8)continue
    if(store||sourceLayer==='mix'||tempo){
     const words=new Uint32Array(engine.memory.buffer,engine.measured_words(),countFrames).slice()
     if(tempo)grid=words
     if(store)store[index]=words
     if(sourceLayer==='mix')(fine?fineMix:original)[index]=words
    }
   }
   passes++
   const strides=under||tempo||fine||channel||layer==='sustained'?[1]:recordingStrides(signed,phase,rates)
   // The shorter filters can also support a sped-up or reversed cut.
   // Use the newly measured frames at their native stride. Interpolating
   // time here would repeat or skip observations and weaken the check.
   const detail=(layer==='mix'||layer==='sustained'||fine)&&(phase>=0||reverse||Math.abs(k-1)>.02)
   for(let pass=0;pass<strides.length+Number(detail);pass++){
    const centred=pass===strides.length,stride=centred?1:strides[pass]
    const count=centred?engine.search_centred():engine.search(stride)
    comparisons++
    const bins=new Uint32Array(engine.memory.buffer,engine.words(),count)
    for(let j=0;j<count;j+=6){
     const id=bins[j],q=bins[j+1],s=bins[j+2],n=bins[j+3]
     // Independent tempo hypotheses must explain a longer sequence
     // than a direct comparison, even when the spectrum is distinctive.
     // Narrow filters at octave shifts can match a repeating pattern
     // with the same pitch classes. Require the same sustained evidence
     // as a fine-speed hit, without excluding short full-band matches.
     const octave=k<.65||k>1.6
     if((tempo||under)&&n<16||(fine||octave)&&centred&&n<14||(channel||fine)&&n<11)continue
     // At a changed speed or in reverse we have only one time grid.
     // Eight centred frames use 15 raw observations. Require the raw
     // sequence to beat its one-frame shifts by a bit per comparison.
     if(layer==='mix'&&centred&&n===8&&phase<0){
      const raw=n+7
      if(adjacentGain(original[index],reference[id],q,s,raw)<2*(raw-1))continue
     }
     // Below one second, a transformed narrow-window hit above the
     // normal 3.1-bit limit needs support from the shorter filters.
     // After drum reduction, check those filters on the original mix
     // so a transient outside the proposed cut cannot supply the match.
     if((layer==='mix'||layer==='sustained')&&centred&&phase<0&&n<11&&n*hop<k&&bins[j+4]>310&&
       (!original[index]||!shortBandSupport(original[index],reference[id],q,s,n)))continue
     const a=(frameCentre+q*hop*stride*scale)/k-padding,b=(frameCentre+(q+n)*hop*stride*scale)/k-padding
     const start=Math.max(0,reverse?seconds-b:a),end=Math.min(seconds,reverse?seconds-a:b)
     if(end-start<.5||start<0||end>seconds||end-start<(b-a)*.94)continue
     if(blocks&&audiblePart(blocks,start,end)<(under ? .65 : .2))continue
     if(under&&!usableReduction(under,start,end))continue
     const refined=tempo&&refineTempo(grid,reference[id],q,s,n)
     const sourceStart=centre+(refined?refined.first:s)*hop
     const sourceEnd=Math.min(records[id].seconds,centre+(refined?refined.last:s+n)*hop)
     if(sourceEnd<=sourceStart)continue
     if((sourceLayer==='common'||layer==='sustained')&&(!observed[index]||!originalSupport(observed[index],reference[id],q,s,n,stride)))continue
     const cue={start:precision(start),end:precision(end),sourceStart:precision(sourceStart),sourceEnd:precision(sourceEnd),
      rate:precision(k/(stride*scale)*(refined?1+refined.slope:1)),...(refined?{refined:true}:{}),pitch:precision(12*Math.log2(k)),reverse,layer:sourceLayer,frames:n,...(centred?{centred:true}:{}),
      difference:bins[j+4]/100,margin:bins[j+5]/100}
     // A shortest-window match after transient reduction must also
     // survive two grids of the unmodified signal. At an altered speed
     // those grids do not exist, so wait for a longer observation.
     if(part)cue.scanOrder=priority+index
     if(centred&&n===8&&(layer==='sustained'||cue.difference>3.6)){
      if(part)cue.scanOrder+=layers.length*1024
      if(phase>=0)shortChecks.push({cue,phase,q,id,s})
     }else candidates[id].push(cue)
    }
   }
  }
 }
 // Keep both shared-layer checks beside their unprocessed observations.
 // Other workers can handle subtraction, channel and tempo checks.
 function listenResidual(){
  const layer=repeatingLayer(pcm,pairs)
  if(layer)listen(layer,'residual')
 }
 function listenStereo(){
  if(side&&side.length===pcm.length){
   // Reuse one working buffer. Centre reduction cannot reveal material
   // shared equally by both channels. The original mix always runs first.
   const lane=new Float32Array(pcm.length)
   for(const layer of ['side','left','right'])listen(stereoListeningLane(pcm,side,layer,lane),layer)
  }
 }
 if(checked&&under){
  listen(under.samples,'under')
 }else if(checked&&part==='channels'){
  listenStereo()
 }else if(checked&&part==='tempo'){
  listenResidual()
  listenStereo()
  listen(pcm,'tempo')
 }else if(checked&&replay){
  for(const layer of layers)if(replay[layer])listen(null,layer)
 }else if(checked){
  listen(pcm,'mix')
  {
   progress({layer:'sustained',index:0,total:rates.length+4})
   const sustained=sustainedLayer(pcm)
   if(sustained)listen(sustained,'sustained')
  }
  listen(pcm,'fine')
  {
   const shared=sharedSpectrum(pcm,pairs)
   if(shared){listen(shared,'common');listen(shared,'fineShared')}
  }
  if(!part){listenResidual();listenStereo()}
  if(!part&&seconds>=3)listen(pcm,'tempo')
 }
 if(shortChecks.length){
  const mix=original.slice(rates.length)
  for(const {cue,phase,q,id,s} of shortChecks)if(shortTimingSupport(engine,mix,phase,q,id,s))candidates[id].push(cue)
 }
 if(checked&&!under&&(!part||part==='main'||part==='forward')){
  const extra=checkRepeatedCuts(engine,records,pcm,pairs,progress,memo,candidates)
  passes+=extra.passes;comparisons+=extra.comparisons
 }
 const stereo=!!(replay?.side||side&&side.length===pcm.length)&&(!part||part==='channels'||part==='tempo')
 const result={candidates,passes,comparisons,...(stereo?{stereo:true}:{})}
 if(part)return result
 const finished=finishRecordingScan(records,seconds,[result])
 if(under){
  finished.reducedSeconds=precision(under.duration)
  const peaks=checkReducedPeaks(under,records,presence.active_under,progress)
  if(peaks)finished.reducedPeaks=peaks
 }
 return finished
}
if(typeof self!=='undefined')self.onmessage=async({data})=>{
 try{
  const binary=Uint8Array.from(atob(data.wasm),c=>c.charCodeAt(0))
  const {instance}=await WebAssembly.instantiate(binary)
  const memo=data.cacheMix===false?null:{input:data.measures}
  const result=scanRecordingIndex(instance.exports,data.records,data.pcm,data.pairs,progress=>postMessage({progress}),memo,data.part,data.side,data.foreground)
  const transfer=[]
  if(memo?.output)for(const section of Object.values(memo.output)){
   if(Array.isArray(section))for(const words of section)if(words?.buffer)transfer.push(words.buffer)
  }
  postMessage({result,measures:memo?.output},transfer)
 }catch(e){postMessage({error:e.message||'Cannot search these fingerprints.'})}
}
