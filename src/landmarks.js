// SPDX-License-Identifier: MIT
// Independent short-fragment index. Each overlapping window keeps at most
// four quantized spectral peak positions. No phase, level or samples leave
// the measuring process. All clocks use the centre of the analysis window.
const spectralMarks=(()=>{
 const hz=11025,size=1024,hop=800,maximum=7200*hz,header=5
 const frames=n=>n<size?0:1+Math.floor((n-size)/hop)
 const invalid=()=>{throw Error('Invalid spectral landmarks or recording length.')}
 function pack(bytes){
  let raw=''
  for(let p=0;p<bytes.length;p+=8192)raw+=String.fromCharCode(...bytes.subarray(p,p+8192))
  return btoa(raw).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')
 }
 function unpack(text,seconds){
  if(typeof text!=='string'||text.length>74*7200+32||!Number.isFinite(seconds)||
   seconds<=0||seconds>7200||!/^[\w-]+$/.test(text)||text.length%4===1)invalid()
  const raw=atob(text.replaceAll('-','+').replaceAll('_','/'))
  if(raw.length<header+4||raw.charCodeAt(0)!==1)invalid()
  const bytes=new Uint8Array(raw.length)
  for(let i=0;i<bytes.length;i++)bytes[i]=raw.charCodeAt(i)
  const n=new DataView(bytes.buffer).getUint32(1,true)
  if(n>maximum||Math.abs(n/hz-seconds)>.001||bytes.length!==header+4*frames(n)||pack(bytes)!==text)invalid()
  const data=bytes.subarray(header)
  for(let i=0;i<data.length;i+=4){
   let last=0
   for(let j=0;j<4;j++){
    const f=data[i+j]
    if((f===0&&last)||(f&&last&&f-last<3))invalid()
    last=f
   }
  }
  return data
 }

 // Quantize frequencies on a logarithmic axis. A pitch shift then adds
 // an approximately constant offset to every peak in the window.
 const steps=45,base=93.75
 function spectrum(){
  const re=new Float64Array(size),im=new Float64Array(size),power=new Float64Array(size/2)
  const order=new Uint16Array(size),window=new Float64Array(size)
  const sine=new Float64Array(size/2),cosine=new Float64Array(size/2)
  for(let i=0;i<size;i++){
   order[i]=(order[i>>>1]>>>1)|((i&1)*(size>>>1))
   window[i]=.5-.5*Math.cos(2*Math.PI*i/(size-1))
   if(i<size/2){sine[i]=-Math.sin(2*Math.PI*i/size);cosine[i]=Math.cos(2*Math.PI*i/size)}
  }
  const bin=new Uint16Array(size/2),level=new Float64Array(size/2)
  return (samples,start,out)=>{
   for(let i=0;i<size;i++)re[order[i]]=samples[start+i]*window[i]
   im.fill(0)
   for(let half=1;half<size;half*=2){
    const span=2*half,stride=size/span
    for(let begin=0;begin<size;begin+=span){
     for(let a=begin,b=a+half,k=0;a<begin+half;a++,b++,k+=stride){
      const r=cosine[k]*re[b]-sine[k]*im[b],v=sine[k]*re[b]+cosine[k]*im[b]
      re[b]=re[a]-r;im[b]=im[a]-v
      re[a]+=r;im[a]+=v
     }
    }
   }
   let total=0
   for(let i=0;i<power.length;i++)total+=(power[i]=re[i]*re[i]+im[i]*im[i])
   out.fill(0)
   if(total<1e-6)return 0
   // Select distinct local maxima. Reject tiny sidelobes of a loud
   // sinusoid and repeated peaks belonging to one broad spectral feature.
   let count=0
   for(let i=9;i<440;i++){
    const a=power[i-1],b=power[i],c=power[i+1]
    if(b<total*.0001||b<=a||b<c)continue
    let j=count++
    while(j&&level[j-1]<b){level[j]=level[j-1];bin[j]=bin[j-1];j--}
    level[j]=b;bin[j]=i
   }
   let found=0
   for(let p=0;p<count&&found<out.length;p++){
    const i=bin[p],a=Math.log(power[i-1]+1e-30),b=Math.log(power[i]),c=Math.log(power[i+1]+1e-30)
    const exact=i+.5*(c-a)/(2*b-a-c)
    const f=1+steps*Math.log2(exact*hz/(size*base))
    if(f<.5||f>=255.5)continue
    let j=0
    while(j<found&&Math.abs(out[j]-f)>=3)j++
    if(j===found)out[found++]=f
   }
   return found
  }
 }

 function encoder(rate){
  if(rate!==hz)throw Error('Measure spectral landmarks at 11,025 Hz.')
  const measure=spectrum(),scratch=new Float64Array(4),tail=new Float32Array(size)
  let filled=0,n=0,index=header,bytes=new Uint8Array(1024)
  function push(pcm){
   if(!bytes||!(pcm instanceof Int16Array)||n+pcm.length>maximum)invalid()
   n+=pcm.length
   for(let i=0;i<pcm.length;){
    const stop=Math.min(pcm.length,i+size-filled)
    while(i<stop)tail[filled++]=pcm[i++]/32768
    if(filled<size)break
    measure(tail,0,scratch)
    scratch.sort()
    if(index+4>bytes.length){
     const next=new Uint8Array(2*bytes.length)
     next.set(bytes);bytes=next
    }
    for(let j=0;j<4;j++)bytes[index++]=Math.round(scratch[j])
    tail.copyWithin(0,hop);filled=size-hop
   }
  }
  function finish(){
   if(!bytes||n<size)invalid()
   bytes[0]=1
   new DataView(bytes.buffer).setUint32(1,n,true)
   const result=pack(bytes.subarray(0,index))
   bytes=null
   return result
  }
  return {push,finish}
 }

 // Decimate using a symmetric low-pass kernel to keep analysis clocks
 // aligned, including a short clip whose samples start at a nonzero phase.
 function downsample(pcm,rate){
  if(rate===hz)return pcm
  const m=32,weights=new Float64Array(m+1)
  for(let j=0;j<=m;j++){
   const angle=Math.PI*j/m
   weights[j]=(j?Math.sin(Math.PI*.24*j)/(Math.PI*j):.24)*(.42+.5*Math.cos(angle)+.08*Math.cos(2*angle))
  }
  const out=new Float32Array(pcm.length>>>2)
  for(let i=0;i<out.length;i++){
   const at=i*4
   let s=weights[0]*pcm[at]
   for(let j=1;j<=m;j++)s+=weights[j]*((pcm[at-j]||0)+(pcm[at+j]||0))
   out[i]=s
  }
  return out
 }

 // Build a lookup on the song alone. Four simultaneous peaks define
 // three frequency intervals unaffected by a change of playback rate.
 // Treat the original tuning as unknown and allow sub-bin rounding.
 const stride=100,period=hop/hz,baseTime=size*.5/hz,width=320
 const buckets=1<<20
 function hasPeak(data,i,f,tol=1){
  if(i<0||i>=data.length)return false
  for(let j=i;j<i+4;j++)if(data[j]&&Math.abs(data[j]-f)<=tol)return true
  return false
 }
 function indexSong(samples,mask,index){
  const measure=spectrum(),peaks=new Float64Array(mask?28:24)
  const n=1+Math.floor((samples.length-size)/stride)
  // 35 four-peak subsets of the seven strongest peaks, two rounding
  // phases per subset. Reuse the same buffers for one masked pass.
  const length=1+n*35*2
  if(!index)index={n,bins:new Uint8Array(n*width),exact:new Int8Array(n*width),
   head:new Uint32Array(buckets),counts:new Uint16Array(buckets),
   key:new Uint32Array(length),where:new Uint32Array(length),prior:new Uint32Array(length)}
  const {bins,exact,head,counts,key,where,prior}=index
  if(mask){bins.fill(0);exact.fill(0);head.fill(0);counts.fill(0)}
  let used=0
  for(let q=0;q<n;q++){
   const lead=mask?.[q]
   if(mask&&!lead)continue
   let count=measure(samples,q*stride,peaks)
   // Suppress the frequencies predicted by the accepted foreground at
   // this instant. Only the local peak list changes, never the audio.
   if(lead){
    const {cue,data}=lead
    const stamp=(q*stride/hz+baseTime-cue.start)*cue.rate
    const t=cue.reverse?cue.sourceEnd-stamp:cue.sourceStart+stamp
    const k=4*Math.round((t-baseTime)/period),offset=steps/12*cue.pitch
    let kept=0
    for(let j=0;j<count;j++){
     if(!hasPeak(data,k,peaks[j]-offset,2))peaks[kept++]=peaks[j]
    }
    count=kept
   }
   for(let i=0;i<count;i++){
    const pos=q*width+32+Math.round(peaks[i])
    // Weaker peaks can confirm an alignment but never seed it. After
    // masking, downweight the extra peaks promoted into the top ranks.
    const quality=i<4?5:i<8?3:i<(mask?16:20)?2:1
    const f=Math.round((peaks[i]-Math.round(peaks[i]))*64)
    exact[pos]=f
    exact[pos+1]=f-64
    exact[pos-1]=f+64
    bins[pos]=quality
    bins[pos+1]=bins[pos-1]=i<(mask?12:16)?1:0
   }
   if(count<4)continue
   const top=peaks.subarray(0,Math.min(count,7)).sort()
   for(let a=0;a<top.length-3;a++)for(let b=a+1;b<top.length-2;b++)
   for(let c=b+1;c<top.length-1;c++)for(let d=c+1;d<top.length;d++){
    let last=0
    for(let phase=0;phase<1;phase+=.5){
     const x=Math.floor(top[a]+phase),y=Math.floor(top[b]+phase)
     const z=Math.floor(top[c]+phase),w=Math.floor(top[d]+phase)
     if(w-x<29)continue
     const k=(y-x)<<16|(z-y)<<8|(w-z)
     if(k===last)continue
     last=k
     const bucket=Math.imul(k,0x9e3779b9)>>>12
     // Very frequent patterns have little discriminatory power.
     if(counts[bucket]>=256)continue
     counts[bucket]++
     const fine=Math.round(32*(top[a]+top[b]+top[c]+top[d]-x-y-z-w))
     key[++used]=k|(x<<24)
     where[used]=(q<<8)|Math.min(255,128+fine)
     prior[used]=head[bucket];head[bucket]=used
    }
   }
  }
  return index
 }
 function score(data,i,bins,pos){
  if(!data[i]||pos<0||pos>=bins.length)return 0
  return bins[pos+data[i]]+bins[pos+data[i+1]]+bins[pos+data[i+2]]+bins[pos+data[i+3]]
 }

 // Walk out from an anchor in each direction. Allow one short step of
 // local jitter, then fit a single clock to all the contributing frames.
 function alignment(data,anchor,frame,delta,seed,index,seconds,duration){
  const {bins,n}=index,pitch=Math.round(seed)
  let low=anchor,high=anchor,frames=0,strong=0,total=0,contrast=0
  let frequency=0,weight=0,regX=0,regY=0,regXX=0,regXY=0
  for(const sign of [1,-1]){
   let centre=frame,skip=0
   for(let j=sign===1?0:1;;j++){
    const i=anchor+sign*j*4
    if(i<0||i>=data.length)break
    if(j)centre+=sign*delta
    const target=Math.round(centre)
    if(target<0||target>=n)break
    let best=target,value=score(data,i,bins,target*width+32+pitch)
    for(let r=-1;r<=1;r+=2){
     const q=target+r
     if(q<0||q>=n)continue
     const v=score(data,i,bins,q*width+32+pitch)
     if(v>value+1){value=v;best=q}
    }

    if(value<5){
     if(++skip>2)break
     continue
    }
    skip=0
    centre+=(best-target)*.7
    if(j*period>12&&Math.abs(best-frame-sign*j*delta)>.015*Math.abs(j*delta)+3)break
    low=Math.min(low,i);high=Math.max(high,i)
    const x=(i-anchor)/4
    regX+=x;regY+=best;regXX+=x*x;regXY+=x*best
    frames++;total+=value
    if(value>=11)strong++
    const pos=best*width+32+pitch
    for(let k=i;k<i+4;k++){
     if(!data[k]||!bins[pos+data[k]])continue
     const fine=index.exact[pos+data[k]]
     if(Math.abs(fine/64+pitch-seed)<.69){frequency+=fine;weight++}
    }
    const before=best>=4?score(data,i,bins,pos-width*4):0
    const after=best+4<n?score(data,i,bins,pos+width*4):0
    if(2*value>before+after+5)contrast++
   }
  }
  let observations=(high-low)/4+1
  if(frames<6||strong<3||frames<observations*.56||total<frames*7.7||
     contrast<frames*.35||!weight)return
  // Short cuts have a precise pitch estimate but little timing baseline.
  // Longer cuts give the fitted clock more weight. Reject disagreement.
  const reverse=delta<0,physical=pitch+frequency/(64*weight)
  const initial=2**(physical/steps),slope=(frames*regXY-regX*regY)/(frames*regXX-regX*regX)
  const timing=8/Math.abs(slope)
  if(Math.abs(initial/timing-1)>.035)return
  const ratio=Math.min(.95,Math.max(0,(frames-8)/30))
  const rate=initial*(1-ratio)+timing*ratio
  const drift=Math.sign(delta)*8/rate
  const origin=(regY-drift*regX)/frames
  let first=origin+drift*(low-anchor)/4,last=origin+drift*(high-anchor)/4
  const tolerance=(physical-pitch)*64
  const power=k=>{
   if(!(bins[k]||index.exact[k])||Math.abs(index.exact[k]-tolerance)>43)return 0
   const rank=bins[k+Math.round(index.exact[k]/64)]
   return rank===5?4:rank===3?3:2
  }
  // Keep the highest-scoring contiguous part supported at that fixed
  // rate. This trims stray matches on either side of a genuine cut.
  const step=drift/4
  let running=0,best=0,left=low,right=high,begin=low
  for(let i=low;i<=high;i+=4){
   const q=Math.round(first+(i-low)*step)
   let benefit=observations>=28?-9:-12
   if(q>=0&&q<n){
    const pos=q*width+32+pitch
    for(let j=i;j<i+4;j++){
     if(!data[j])continue
     const v=power(pos+data[j])
     if(v)benefit+=v+2
    }
   }
   running+=benefit
   if(running<=0){running=0;begin=i+4}
   if(running>best){best=running;left=begin;right=i}
  }
  if(best<19||right-left<24||anchor<left||anchor>right)return
  first+=step*(left-low);last-=step*(high-right)
  low=left;high=right;observations=(right-left)/4+1
  // Test frequency diversity and compare the fitted clock with nearby
  // offsets. A sustained pitch or a repeated harmonic can match peaks
  // without carrying meaningful independent timing evidence.
  const seen=new Set()
  frames=0
  let peaks=0,hits=0,perfect=0,info=0,focused=0,uncommon=0,unstable=0,peakScore=0,nearPower=0
  for(let i=low;i<=high;i+=4){
   const q=Math.round(first+(i-low)*step)
   if(q<0||q>=n)continue
   let correspond=0,found=0
   for(let j=i;j<i+4;j++){
    const f=data[j]
    if(!f)continue
    const k=q*width+32+pitch+f
    const nearby=power(k+4*width)+power(k-4*width)
    nearPower+=nearby
    const value=power(k)
    if(!value)continue
    found++;hits++;peakScore+=value
    const novel=!hasPeak(data,i-4,f)&&!hasPeak(data,i+4,f)
    if(novel)unstable++
    if(!nearby)focused++
    if(novel&&!nearby)uncommon++
    seen.add(f)
    if(value>=3)correspond++
    const repeated=bins[k-width*4]>1||bins[k+width*4]>1
    info+=repeated ? .5 : 1
   }
   if(found>=2){frames++;peaks+=found}
   if(correspond===4)perfect++
  }
  if(peaks<26||hits<observations*1.85||seen.size<15||unstable<7)return
  const gain=peakScore-nearPower/2
  // Dense cuts retain several complete constellations. A weaker layer
  // instead needs many changing peaks that disappear off the fitted clock.
  const dense=peakScore>=observations*11.9&&perfect>=3&&hits>=observations*3.1&&focused>=3&&gain>=30
  // Below one second, sparse hits have fewer independent frames to
  // establish a clock. Require better separation from adjacent timings.
  const sparse=peaks>=30&&hits>=observations*2.35&&seen.size>=19&&info>=20&&uncommon>=5&&
   gain>=(observations<14?60:48)&&peakScore>=.91*(nearPower+10)&&peakScore>=observations*7.5
  const sustained=observations>=28&&seen.size>=34&&unstable>=18&&uncommon>=11&&focused>=13&&
   peakScore>=observations*6.2&&gain>=65&&gain>=observations*1.85
  if(!dense&&!sparse&&!sustained)return
  const start=Math.max(0,baseTime+Math.min(first,last)*stride/hz-.5*period/rate)
  const end=Math.min(seconds,baseTime+Math.max(first,last)*stride/hz+.5*period/rate)
  const sourceStart=Math.max(0,baseTime+period*(low/4-.5))
  const sourceEnd=Math.min(duration,baseTime+period*(high/4+.5))
  // Preserve sub-millisecond-per-second rate differences when a long
  // placement would otherwise drift across the mask's nearest frame.
  const round=v=>Math.round(v*1000)/1000||0
  return {start:round(start),end:round(end),sourceStart:round(sourceStart),sourceEnd:round(sourceEnd),rate:end-start>30?Math.round(rate*100000)/100000:round(rate),
   reverse,layer:'mix',landmark:true,pitch:round(12*Math.log2(rate)),frames,peaks,quality:Math.round(peakScore*100/(16*observations))}
 }

 const spacing=Float64Array.from({length:8192},(_,i)=>8/2**((i-4096)/(128*steps)))
 function check(data,index,seconds,duration){
  const {bins,head,counts,key,prior,where,n}=index
  const cues=[]
  let comparisons=0
  for(let i=0;i<data.length;i+=4){
   const a=data[i],b=data[i+1],c=data[i+2],d=data[i+3]
   if(a===0||d-a<29)continue
   let unique=false
   for(let t=i;t<i+4;t++)if(!hasPeak(data,i-4,data[t])&&!hasPeak(data,i+4,data[t])){unique=true;break}
   if(!unique)continue
   const k=(b-a)<<16|(c-b)<<8|(d-c)
   const bucket=Math.imul(k,0x9e3779b9)>>>12
   if(counts[bucket]>=256)continue
   for(let m=head[bucket];m;m=prior[m]){
    if((key[m]&0xffffff)!==k)continue
    const basePitch=(key[m]>>>24)-a
    if(Math.abs(basePitch)>28)continue
    const q=where[m]>>>8,offset=(where[m]&255)-128
    const residual=basePitch+offset/128,pitch=Math.round(residual)
    const pos=q*width+32+pitch
    if(score(data,i,bins,pos)*2<=7+(q>=4?score(data,i,bins,pos-4*width):0)+(q+4<n?score(data,i,bins,pos+4*width):0))continue
    const delta=spacing[4096+basePitch*128+offset]
    // Check the adjacent frames in both directions before the more
    // expensive clock fit. A lone four-peak coincidence is insufficient.
    const one=Math.round(delta),two=Math.round(2*delta)
    comparisons++
    for(let sign=1;sign>=-1;sign-=2){
     const h1=sign*one*width,h2=sign*two*width
     const v=(score(data,i-4,bins,pos-h1)>=9)+(score(data,i+4,bins,pos+h1)>=9)
     if(!v)continue
     const v2=(score(data,i-8,bins,pos-h2)>=9)+(score(data,i+8,bins,pos+h2)>=9)
     if(v+v2<2)continue
     const h3=sign*Math.round(3*delta)*width,h4=sign*Math.round(4*delta)*width
     const support=score(data,i-12,bins,pos-h3)+score(data,i+12,bins,pos+h3)+
      score(data,i-16,bins,pos-h4)+score(data,i+16,bins,pos+h4)
     if(support<10)continue
     if(cues.some(cue=>cue.reverse===(sign<0)&&Math.abs(cue.rate*delta/8-1)<.03&&
        i/4*period+baseTime>=cue.sourceStart-.1&&i/4*period+baseTime<=cue.sourceEnd+.1&&
        Math.abs((q*stride/hz+baseTime-cue.start)*cue.rate-
        (cue.reverse?cue.sourceEnd-(i/4*period+baseTime):i/4*period+baseTime-cue.sourceStart))<.06))continue
     const cue=alignment(data,i,q,sign*delta,residual,index,seconds,duration)
     if(cue)cues.push(cue)
    }
   }
  }
  // Prefer longer, clearer placements and resolve close ties in favour of
  // direct playback. Preserve plausible repeats with distinct source clocks.
  const priority=c=>c.quality*Math.min(1,.68+.01*c.frames)*(Math.abs(c.rate-1)<.005&&!c.reverse?1.08:1)
  const at=(c,t)=>c.reverse?c.sourceEnd-(t-c.start)*c.rate:c.sourceStart+(t-c.start)*c.rate
  cues.sort((a,b)=>priority(b)-priority(a)||b.frames-a.frames)
  const kept=[]
  for(const cue of cues){
   const duplicate=kept.some(c=>{
    if(c.reverse!==cue.reverse||Math.abs(c.rate/cue.rate-1)>=.04)return false
    const a=Math.max(c.start,cue.start),b=Math.min(c.end,cue.end)
    if(b-a>.65*(cue.end-cue.start)&&c.quality>cue.quality*1.09)return true
    return Math.abs(c.rate/cue.rate-1)<.03&&b-a>.35*Math.min(c.end-c.start,cue.end-cue.start)&&
     Math.abs(at(c,(a+b)/2)-at(cue,(a+b)/2))<.18
   })
   if(!duplicate)kept.push(cue)
  }
  for(const cue of kept)delete cue.quality
  return {cues:kept,comparisons}
 }

 function search(pcm,rate,records,progress){
  if(!(pcm instanceof Float32Array)||!Array.isArray(records))invalid()
  if(rate!==hz&&rate!==4*hz)throw Error('Use 44,100 or 11,025 Hz for landmark search.')
  const seconds=pcm.length/rate
  if(seconds<.5||!records.length)return {groups:[],comparisons:0,passes:0}
  const rows=records.map(({landmarks,seconds})=>unpack(landmarks,seconds))
  const samples=downsample(pcm,rate),index=indexSong(samples)
  const groups=new Array(records.length),mask=new Array(index.n)
  let comparisons=0,passes=2
  for(let id=0;id<records.length;id++){
   const duration=records[id].seconds,data=rows[id]
   const {cues,comparisons:count}=check(data,index,seconds,duration)
   comparisons+=count
   if(cues.length){
    const possibleSameRecording=sameRecording(cues,seconds,duration)
    groups[id]={id,cues,possibleSameRecording}
    if(!possibleSameRecording&&records.length>1)for(const cue of cues){
     const lead={cue,data}
     const begin=Math.max(0,Math.round((cue.start-baseTime)*hz/stride))
     const end=Math.min(index.n,Math.round((cue.end-baseTime)*hz/stride))
     for(let q=begin;q<end;q++){
      if(!mask[q]||mask[q].cue.peaks<cue.peaks)mask[q]=lead
     }
    }
   }
   if(id+1<records.length)progress(.7*(id+1)/records.length)
  }

  // Revisit only measured foreground intervals, once. A lead must still
  // pass the same tests and cannot corroborate its own foreground match.
  if(mask.some(Boolean)){
   progress(.7)
   // A short coincidence inside a much stronger placement
   // can reflect shared harmonics. Keep it only if a second search
   // still detects it after ignoring that foreground's peaks.
   for(const group of groups)if(group&&!group.possibleSameRecording){
    group.cues=group.cues.filter(cue=>{
     if(cue.frames*period>=1)return true
     const middle=(cue.start+cue.end)/2
     const lead=mask[Math.round((middle-baseTime)*hz/stride)]?.cue
     if(!lead||lead.peaks<3*cue.peaks||lead.peaks<3.6*lead.frames)return true
     const overlap=Math.min(lead.end,cue.end)-Math.max(lead.start,cue.start)
     return overlap<.9*(cue.end-cue.start)||lead.end-lead.start<2*(cue.end-cue.start)
    })
    if(!group.cues.length)groups[group.id]=undefined
   }
   indexSong(samples,mask,index)
   passes+=2
   for(let id=0;id<records.length;id++){
    const group=groups[id],duration=records[id].seconds
    if(!group?.possibleSameRecording){
     const {cues,comparisons:count}=check(rows[id],index,seconds,duration)
     comparisons+=count
     const merged=group?.cues||[]
     for(const cue of cues){
      if(merged.some(c=>c.start<cue.end&&cue.start<c.end))continue
      merged.push({...cue,maskedPeaks:true})
     }
     if(merged.length)groups[id]={id,cues:merged,possibleSameRecording:sameRecording(merged,seconds,duration)}
    }
    progress(.7+.3*(id+1)/records.length)
   }
  }else progress(1)
  return {groups:groups.filter(Boolean),comparisons,passes,searched:records.length}
 }

 // Count only unique coverage on each clock, even for overlapping repeats.
 function sameRecording(cues,seconds,duration){
  const covered=span(cues,'sourceStart','sourceEnd'),heard=span(cues,'start','end')
  const threshold=Math.min(75,Math.max(14,Math.min(seconds,duration)*.55))
  return covered>threshold&&heard>threshold||
   Math.abs(seconds-duration)<.15&&covered>duration*.75&&heard>seconds*.75
 }
 function span(cues,startKey,endKey){
  let covered=0,end=0
  for(const cue of [...cues].sort((a,b)=>a[startKey]-b[startKey])){
   covered+=Math.max(0,cue[endKey]-Math.max(end,cue[startKey]))
   end=Math.max(end,cue[endKey])
  }
  return covered
 }
 return {encoder,unpack,search}
})()
function createLandmarks(rate){return spectralMarks.encoder(rate)}
function makeLandmarks(pcm,rate){
 const stream=createLandmarks(rate)
 stream.push(pcm)
 return stream.finish()
}
function validateLandmarks(text,seconds){
 spectralMarks.unpack(text,seconds)
 return true
}
function searchLandmarks(pcm,rate,records,progress=()=>{}){
 return spectralMarks.search(pcm,rate,records,progress)
}
