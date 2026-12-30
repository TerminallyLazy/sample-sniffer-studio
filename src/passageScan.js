// Whole-recording search. Landmarks suggest positions, then independent
// phase measurements establish the trajectory through the two recordings.
// Neither the editable beat grid nor a recording's title votes for a match.
const passageScan=(()=>{
 const {SR,fft}=forensics.probe,{abs,max,min,floor,round,ceil,sqrt,log,log2}=Math
 const N=1024,H=882,TOP=12,Q=384,BINS=452,RATES=128
 const fftX=fft(N),fftY=fft(N)
 const logs=new Float64Array(512),sums=new Float64Array(513)
 function features(pcm,progress){
  const n=ceil(pcm.length/H)
  const bins=new Float32Array(n*BINS),peaks=new Float32Array(n*TOP),counts=new Uint8Array(n)
  const factors=new Float32Array(TOP)
  for(let i=0;i<n;i++){
   if(!(i%256))progress(i/n)
   const power=fftX(pcm,i*H,4),base=i*BINS
   let peak=0
   for(let k=5;k<BINS;k++)peak=max(peak,power[k])
   if(peak<1e-8)continue
   const noise=sqrt(peak)*.0004
   for(let k=0;k<480;k++){
    logs[k]=log(sqrt(power[k])+noise)
    sums[k+1]=sums[k]+logs[k]
   }
   let norm=0,count=0
   for(let k=8;k<BINS;k++){
    const v=logs[k]-(sums[k+9]-sums[k-8])/17
    bins[base+k]=v
    norm+=v*v
    if(k<17||logs[k]<=logs[k-1]||logs[k]<logs[k+1]||v<.45)continue
    const strength=v+.14*logs[k]
    if(count>=TOP&&strength<=factors[TOP-1])continue
    const pos=i*TOP
    let j=min(TOP-1,count)
    count=min(count+1,TOP)
    while(j>0&&strength>factors[j-1]){
     peaks[pos+j]=peaks[pos+j-1];factors[j]=factors[j-1];j--
    }
    factors[j]=strength
    peaks[pos+j]=k+.5*(logs[k-1]-logs[k+1])/(logs[k-1]+logs[k+1]-2*logs[k])
   }
   if(norm<1e-6)continue
   const scale=1/sqrt(norm)
   for(let k=8;k<BINS;k++)bins[base+k]*=scale
   counts[i]=count
   peaks.subarray(i*TOP,i*TOP+counts[i]).sort()
  }
  // Remove stationary spectral colour. A held tone cannot locate a passage.
  const avg=new Float64Array(BINS)
  let total=0
  for(let i=0;i<n;i++){
   if(counts[i]<3)continue
   for(let k=8;k<BINS;k++)avg[k]+=bins[BINS*i+k]
   total++
  }
  if(total>8)for(let i=0;i<n;i++){
   if(counts[i]<3)continue
   const base=i*BINS
   let norm=0
   for(let k=8;k<BINS;k++){
    bins[base+k]-=avg[k]/total
    norm+=bins[base+k]**2
   }
   if(norm<.01){counts[i]=0;continue}
   const a=1/sqrt(norm)
   for(let k=8;k<BINS;k++)bins[base+k]*=a
  }
  return {pcm,n,bins,peaks,counts}
 }

 // The two ratios of three peaks survive a tape-speed change. The highest
 // peak determines a trial speed. Very common shapes (e.g. pure harmonic
 // stacks) carry little positional information and are left out of the index.
 function triangles(data,i,add){
  const a=data.peaks,start=i*TOP,end=start+data.counts[i]
  for(let k=start+2;k<end;k++){
   const f=a[k]
   if(f<55)continue
   const scale=Q/f
   for(let j=start+1;j<k;j++){
    const key=floor(a[j]*scale)*Q
    for(let h=start;h<j;h++)add(key+floor(a[h]*scale),f,i)
   }
  }
 }
 function catalogue(data){
  const offsets=new Uint32Array(Q*Q+1),cap=max(26,round(data.n*.009))
  const count=k=>offsets[k]++
  for(let i=0;i<data.n;i++)triangles(data,i,count)
  let total=0
  for(let k=0;k<offsets.length;k++){
   const num=offsets[k]
   offsets[k]=total
   if(num<=cap)total+=num
  }
  const frames=new Uint32Array(total),freq=new Float32Array(total),cursor=offsets.slice()
  function push(key,f,i){
   const j=cursor[key]
   if(j<offsets[key+1]){
    frames[j]=i;freq[j]=f;cursor[key]++
   }
  }
  for(let i=0;i<data.n;i++)triangles(data,i,push)
  return {offsets,frames,freq}
 }

 // A match has to survive the original audio. Normalize phase by frequency
 // so shared bass, level changes and reversed electrical polarity do not
 // drown out timing evidence in the rest of the spectrum.
 const real=new Float64Array(N),imag=new Float64Array(N),tmp=new Float32Array(N)
 function phase(x,y,i,pos,rate,tolerance){
  const center=i*H
  fftX(x.pcm,center,4)
  const pcm=y.pcm
  for(let j=0,k=pos-rate*2*N;j<N;j++,k+=rate*4){
   const a=floor(k),v=k-a
   tmp[j]=a<0||a+4>=pcm.length?0:(pcm[a]*(1-v)+pcm[a+1]+pcm[a+2]+pcm[a+3]+pcm[a+4]*v)*.25
  }
  fftY(tmp,N/2)
  let sum=0
  for(let k=8;k<480;k++){
   const a=fftX.real[k],b=fftX.imag[k],c=fftY.real[k],d=fftY.imag[k]
   real[k]=a*c+b*d;imag[k]=a*d-b*c
   sum+=sqrt(real[k]*real[k]+imag[k]*imag[k])
  }
  if(sum<1e-8)return null
  let energy=0
  const floorPower=sum*1e-6
  for(let k=8;k<480;k++){
   const strength=sqrt(real[k]*real[k]+imag[k]*imag[k])
   const w=1/(strength+floorPower)
   real[N-k]=(real[k]*=w);imag[N-k]=-(imag[k]*=w)
   energy+=2*(strength*w)**2
  }
  if(energy<65)return null
  const corr=fftY.inverse(real,imag)
  const radius=min(300,ceil(tolerance/(4*abs(rate))))
  let best=0,lag=0
  for(let d=-radius;d<=radius;d++){
   const value=corr[(d+N)%N]
   if(abs(value)>abs(best)){best=value;lag=d}
  }
  const z=abs(best)/sqrt(energy)
  if(z<3.65)return null
  const left=corr[(lag+N-1)%N],right=corr[(lag+N+1)%N]
  const delta=.5*(left-right)/(left+right-2*best)||0
  const at=pos+(lag+delta)*rate*4
  if(at<0||at>=pcm.length)return null
  return {i,pos:at,rate,z,sign:Math.sign(best)}
 }

 function similarity(x,y,i,j,speed){
  const base=i*BINS,ref=j*BINS
  let dot=0,xx=0,yy=0
  const lo=max(8,ceil(8*speed)),hi=min(BINS,floor((BINS-1)*speed))
  for(let k=lo;k<hi;k++){
   const b=k/speed,h=floor(b),f=b-h
   const vx=x.bins[base+k],vy=y.bins[ref+h]*(1-f)+y.bins[ref+h+1]*f
   dot+=vx*vy;xx+=vx*vx;yy+=vy*vy
  }
  return dot/sqrt(xx*yy+1e-10)
 }
 function seeds(x,y,progress){
  const {offsets,frames,freq}=catalogue(y)
  const tally=new Uint16Array((RATES+1)*y.n),speeds=new Float32Array(tally.length)
  const touched=new Uint32Array(min(tally.length,TOP**3*max(26,ceil(y.n*.009))))
  const hits=[]
  let used=0
  function vote(key,f){
   for(let k=offsets[key];k<offsets[key+1];k++){
    const ratio=f/freq[k]
    if(ratio<.499||ratio>2.004)continue
    const bin=round((log2(ratio)+1)*RATES/2)
    const id=bin*y.n+frames[k]
    if(!tally[id])touched[used++]=id
    tally[id]++;speeds[id]+=ratio
   }
  }
  for(let i=0;i<x.n;i++){
   if(!(i%64))progress(i/x.n)
   triangles(x,i,vote)
   const positions=[]
   for(let k=0;k<used;k++){
    const id=touched[k],votes=tally[id],speed=speeds[id]/votes
    tally[id]=0;speeds[id]=0
    if(votes<4)continue
    const j=id%y.n
    // During the single-song pass, look only backwards in the recording.
    // The exact self-match and its immediate neighbours are never clues.
    if(x===y&&j>=i-14)continue
    const similarityAtFrame=similarity(x,y,i,j,speed)
    if(similarityAtFrame<.18)continue
    const before=i>1&&j>4&&j+4<y.n&&i+2<x.n
    if(before&&similarityAtFrame<.5){
     const t=round(2*speed)
     let dot=0,aa=0,bb=0
     const hi=min(BINS,floor((BINS-1)*speed))
     for(let m=max(8,ceil(8*speed));m<hi;m+=2){
      const o=j*BINS+round(m/speed),p=i*BINS+m
      const a=x.bins[p+2*BINS]-x.bins[p-2*BINS]
      const b=y.bins[o+t*BINS]-y.bins[o-t*BINS]
      aa+=a*a;bb+=b*b;dot+=a*b
     }
     const contrast=abs(dot)/sqrt(aa*bb+1e-10)
     if(contrast<.15)continue
     const v=max(similarity(x,y,i-2,j-t,speed)+similarity(x,y,i+2,j+t,speed),
                 similarity(x,y,i-2,j+t,speed)+similarity(x,y,i+2,j-t,speed))
     if(v+.6*similarityAtFrame+contrast<.85)continue
    }
    positions.push({i,j,speed,weight:similarityAtFrame*sqrt(votes)})
   }
   // Limit hypotheses for one instant, never the number of instants searched.
   if(positions.length>10)positions.sort((a,b)=>b.weight-a.weight)
   hits.push(...positions.slice(0,10))
   used=0
  }
  return hits.sort((a,b)=>b.weight-a.weight)
 }

 function follow(x,y,seed,dir,covered){
  const path=[]
  let last=seed,rate=seed.rate
  for(let i=seed.i+dir;i>=0&&i<x.n&&!covered[i];i+=dir){
   const delta=(i-last.i)*H
   if(x===y&&last.pos+delta*rate>=(i-12)*H)break
   if(abs(i-last.i)>4)break
   const pos=last.pos+delta*rate
   if(pos<0||pos>=y.pcm.length)break
   const hit=phase(x,y,i,pos,rate,11+abs(delta)*.009)
   if(!hit||hit.z<3.85||hit.z<5&&hit.sign!==last.sign)continue
   const measured=(hit.pos-last.pos)/delta
   if(abs(measured-rate)>.011)continue
   rate+=.38*(measured-rate)
   if(abs(rate/seed.rate-1)>.025)break
   hit.rate=rate
   path.push(hit)
   last=hit
  }
  return path
 }
 // A quiet layer may have no dominant triplet. Also compare binary spectral
 // shapes over 260 ms at native speed. Only the phase check can accept a hit.
 function sketches(d){
  const data=new Int32Array(d.n*6)
  for(let i=1;i<d.n-1;i++){
   for(let j=0;j<6;j++){
    let mask=0
    for(let k=0;k<32;k++){
     const b=i*BINS+26+2*(j*32+k)
     const y=d.bins[b]
     mask=(mask<<1)|(y>0)
    }
    data[i*6+j]=mask
   }
  }
  return data
 }
 function pop(v){
  v=v-((v>>>1)&0x55555555)
  v=(v&0x33333333)+((v>>>2)&0x33333333)
  return (((v+(v>>>4))&0x0f0f0f0f)*0x01010101)>>>24
 }
 function overlay(x,y,covered,add,progress){
  const a=x.mask??=sketches(x),b=sketches(y)
  for(let i=6;i<x.n-6;i+=6){
   if(!(i%192))progress(i/x.n)
   if(covered[i]||x.counts[i]<3)continue
   let best=636,bestJ=-1
   for(let j=6;j<y.n-6;j++){
    let score=0
    for(let k=-36;k<=36;k+=12){
     const l=i*6+k,r=j*6+k
     score+=pop(a[l]^b[r])+pop(a[l+1]^b[r+1])+pop(a[l+2]^b[r+2])
     score+=pop(a[l+3]^b[r+3])+pop(a[l+4]^b[r+4])+pop(a[l+5]^b[r+5])
    }
    if(score<best){best=score;bestJ=j}
   }
   if(bestJ>=0)add({i,j:bestJ,speed:1})
  }
 }
 // A single vocal pulse can look impressive in four adjacent, overlapping
 // 93 ms FFT windows. Test the predicted *original* waveforms in disjoint
 // 20 ms blocks before letting such a hit occupy part of the target. Use a
 // second difference to avoid counting the shared pitch as evidence.
 function nativeOffset(path,sign){
  // In a dense mix, the highest-energy bands can belong to other takes.
  // Independent peaks at a common sample offset still support a quiet part.
  if(path.length<9||path[0].rate<0)return null
  const votes=new Map()
  for(const h of path){
   if(h.sign!==sign||h.z<5)continue
   const offset=round(h.pos-h.i*H)
   const v=votes.get(offset)??{first:h.i,hits:0}
   votes.set(offset,v)
   if(++v.hits>=7&&h.i-v.first>=8)return offset
  }
  return null
 }
 function supportsPath(x,y,path,quality,sign,anchored){
  const last=path.length-1
  let strong=0,support=0,first=-1,raw=0
  const sample=k=>{
   const j=floor(k)
   return y[j]+(k-j)*(y[j+1]-y[j])
  }
  for(let i=0;i<=last;i++){
   const h=path[i],a=path[max(0,i-1)],b=path[min(last,i+1)]
   const rate=(b.pos-a.pos)/((b.i-a.i)*H),center=h.i*H
   // Phase uses averages of four samples, centered at sample 1.5.
   const pos=h.pos+1.5*(1-rate)
   if(center<H/2||center+H/2>=x.length||pos<abs(rate)*H/2+4||pos+abs(rate)*H/2+4>=y.length)continue
   if(anchored){
    let xx=0,yy=0,xy=0
    for(let k=-420;k<420;k+=3){
     const dx=x[center+k],dy=sample(pos+k*rate)
     xx+=dx*dx;yy+=dy*dy;xy+=dx*dy
    }
    if(sign*xy>.35*sqrt(xx*yy+1e-16)&&++raw>=3)return true
   }
   let best=0
   for(let lag=-2;lag<=2;lag++){
    let xx=0,yy=0,xy=0
    for(let k=-420;k<420;k+=3){
     const t=center+k,u=pos+k*rate+lag
     const dx=2*x[t]-x[t-3]-x[t+3],dy=2*sample(u)-sample(u-3*rate)-sample(u+3*rate)
     xx+=dx*dx;yy+=dy*dy;xy+=dx*dy
    }
    best=max(best,sign*xy/sqrt(xx*yy+1e-16))
   }
   if(best>.85)strong++
   if(best>.32){
    if(first<0)first=h.i
    support++
    if(h.i-first>=2&&(strong>=2&&quality>=11||support>=3&&(quality>=16||anchored)||support>=6&&h.i-first>=18))return true
   }
  }
  return false
 }
 function trace(x,y,progress){
  const candidates=seeds(x,y,p=>progress(p*.58)),covered=new Uint8Array(x.n)
  const paths=[]
  function test(hit){
   if(!hit||hit.z<5.25||covered[hit.i]||x===y&&hit.pos>=(hit.i-12)*H)return
   const path=[...follow(x,y,hit,-1,covered).reverse(),hit,...follow(x,y,hit,1,covered)]
   // A single transient, or several peaks with unrelated delays or
   // polarity, cannot establish the surrounding passage.
   while(path.length>=4&&(path[0].z<4.3||path[1].i-path[0].i>1))path.shift()
   while(path.length>=4&&(path.at(-1).z<4.3||path.at(-1).i-path.at(-2).i>1))path.pop()
   if(path.length<4)return
   const strong=path.filter(h=>h.z>=5)
   const same=strong.filter(h=>h.sign===hit.sign).length
   if(same<3||same<strong.length*.65)return
   const quality=path.reduce((n,h)=>n+h.z,0)/path.length
   if(quality<5.6||path.length<9&&(quality<6.8||max(...strong.map(h=>h.z))<9.5))return
   // Near an established sample, only an independently traced continuation
   // at the same delay, speed and polarity can use weaker waveform evidence.
   // Never bridge the gap itself or seed an unrelated take from this one.
   const anchored=paths.some(p=>{
    const edge=p[0].i<path[0].i?p.at(-1):p[0],near=edge.i<path[0].i?path[0]:path.at(-1)
    const gap=(near.i-edge.i)*H
    return abs(gap)<SR&&edge.sign===hit.sign&&abs(edge.rate-near.rate)<.002&&
     abs(edge.pos+gap*edge.rate-near.pos)<12
   })
   path.nativeOffset=nativeOffset(path,hit.sign)
   if(!supportsPath(x.pcm,y.pcm,path,quality,hit.sign,anchored||path.nativeOffset!=null))return
   paths.push(path)
   for(let m=path[0].i;m<=path.at(-1).i;m++)covered[m]=1
  }
  for(let n=0;n<candidates.length;n++){
   if(!(n%128))progress(.58+.24*n/candidates.length)
   const {i,j,speed}=candidates[n]
   if(covered[i])continue
   const forward=phase(x,y,i,j*H,speed,H*.85)
   const reverse=forward?.z>7?null:phase(x,y,i,j*H,-speed,H*.85)
   test(!reverse||forward?.z>reverse.z?forward:reverse)
  }
  progress(.82)
  if(x!==y)overlay(x,y,covered,({i,j})=>test(phase(x,y,i,j*H,1,H*.7)),p=>progress(.82+.14*p))
  // Check for an interrupted take near either end of a known phrase.
  // This only supplies a search centre. Gaps need fresh independent support.
  const anchors=paths.flatMap(path=>[[path[0],-1],[path.at(-1),1]])
  for(const [anchor,dir] of anchors){
   for(let k=4;k<=42;k+=4){
    const i=anchor.i+k*dir
    if(i<0||i>=x.n||covered[i])break
    const guess=anchor.pos+dir*k*H*anchor.rate
    if(guess<0||guess>=y.pcm.length)break
    for(const drift of [0,.004,-.004]){
     test(phase(x,y,i,guess,anchor.rate+drift,980))
     if(covered[i])break
    }
   }
  }
  progress(1)
  return paths.sort((a,b)=>a[0].i-b[0].i)
 }

 // A 93 ms phase window still has evidence when it straddles a cut. For
 // sufficiently coherent edges, locate the change in high-frequency
 // covariance in 2 ms blocks. Leave masked or drifting edges on the grid.
 function boundary(x,y,edge,dir,shift,slope,sign){
  const width=88
  function sample(i){
   const j=floor(i),v=i-j
   return y[j]+v*(y[j+1]-y[j])
  }
  function score(left,right,lag){
   let xx=0,yy=0,xy=0
   for(let t=left;t<right;t+=2){
    const i=edge+dir*t,j=shift+slope*i+lag
    if(i<8||i>=x.length-1||j<18||j>=y.length-19)continue
    const a=x[i]+x[i+1]-x[i-7]-x[i-6]
    const b=sample(j)+sample(j+slope)-sample(j-7*slope)-sample(j-6*slope)
    xx+=a*a;yy+=b*b;xy+=a*b
   }
   return sign*xy/sqrt(xx*yy+1e-16)
  }
  let best=0,lag=0
  for(let d=-5;d<=5;d++){
   const correlation=score(16*width,26*width,d)
   if(correlation>best){best=correlation;lag=d}
  }
  if(best<.52)return edge
  let change=0,minimum=0,total=0
  for(let k=-10;k<20;k++){
   total+=score(k*width,(k+1)*width,lag)-best*.5
   if(total<minimum){minimum=total;change=k+1}
  }
  if(minimum>-.8||total-minimum<1.2||change>=19)return edge
  return edge+dir*change*width
 }
 function interval(path,asset,pcm,lo,hi){
  const first=path[0],last=path.at(-1)
  let sw=0,st=0,ss=0,stt=0,sts=0,sign=0
  for(const h of path){
   const w=h.z,t=(h.i-first.i)*H,s=h.pos-first.pos
   sw+=w;st+=w*t;ss+=w*s;stt+=w*t*t;sts+=w*t*s;sign+=w*h.sign
  }
  // Fit the average speed to the measured positions; retain both clocks.
  const slope=(sw*sts-st*ss)/(sw*stt-st*st)
  const rate=abs(slope),reverse=slope<0
  if(!(rate>=.48&&rate<=2.05))return null
  const shift=first.pos+(ss-slope*st)/sw-slope*first.i*H
  const u=-shift/slope,v=(asset.pcm.length-shift)/slope
  const left=(first.i-.5)*H,right=(last.i+.5)*H
  const from=ceil(max(0,lo,min(u,v),boundary(pcm,asset.pcm,left,1,shift,slope,Math.sign(sign))))
  const to=floor(min(pcm.length,hi,max(u,v),boundary(pcm,asset.pcm,right,-1,shift,slope,Math.sign(sign))))
  if(to-from<.06*SR)return null
  const start=round(shift+(reverse?to:from)*slope),end=round(shift+(reverse?from:to)*slope)
  const evidence=sw/path.length
  return {asset:asset.id,at:from/SR,duration:(to-from)/SR,sourceStart:start/SR,sourceEnd:end/SR,
   rate,pitch:0,reverse,polarity:sign<0?-1:1,score:min(1,evidence/16),phaseEvidence:evidence,
   ...(path.nativeOffset!=null&&{nativeOffset:path.nativeOffset}),observations:path.length,method:'phase',windowOnly:true,clip:'scan-'+asset.id+'-'+from}
 }
 // Old transfers can drift in speed or change EQ within a measured take.
 // Look either side of an established phase track for a sequence of matching
 // changes across frequency bands. Never use this pass to identify a new take.
 const fluxFFT=fft(512),hop=SR/100,channels=24
 function changes(pcm,origin,rate,frames){
  const out=new Float32Array(frames*channels),history=new Float32Array(3*channels)
  const bins=Array.from({length:channels+1},(_,b)=>round((14+6*b)/abs(rate)))
  for(let i=0;i<frames+3;i++){
   const power=fluxFFT(pcm,round(origin+(i-1.5)*hop*rate),4)
   let mean=0
   for(let b=0;b<channels;b++){
    let energy=0
    for(let k=bins[b];k<min(254,bins[b+1]);k++)energy+=power[k]
    const v=log(energy+1e-6),slot=i%3*channels+b
    const change=v-history[slot]
    history[slot]=v
    if(i>=3){out[(i-3)*channels+b]=change;mean+=change}
   }
   // Suppress shared level changes (fades, volume envelopes and drum beats).
   if(i>=3)for(let b=0;b<channels;b++)out[(i-3)*channels+b]-=.7*mean/channels
  }
  return out
 }
 function driftPass(x,asset,anchor,lo,hi){
  const from=ceil(lo*100),to=floor(hi*100),frames=to-from
  if(frames<80)return []
  const v=anchor.reverse?-anchor.rate:anchor.rate
  const source=t=>(anchor.reverse?anchor.sourceEnd:anchor.sourceStart)+v*(t-anchor.at)
  const length=asset.pcm.length/SR,margin=220
  const X=changes(x,(from-20)*hop,1,frames+41)
  const Y=changes(asset.pcm,source((from-20-margin)/100)*SR,v,frames+41+margin*2)
  // Choose each delay using one set of bands. Test it on the unused bands
  // at exactly that delay. Only the middle 200 ms contributes coverage.
  function score(i,j,start,stop,which,step){
   let ab=0,aa=0,bb=0
   const last=(i+stop)*channels
   for(let k=(i+start)*channels+which,q=(j+start)*channels+which;k<last;k+=step,q+=step){
    const a=X[k],b=Y[q]
    aa+=a*a;bb+=b*b;ab+=a*b
   }
   return ab/sqrt(aa*bb+1e-6)
  }
  const found=[],run=[]
  function flush(){
   while(run.length&&run[0].strength<.36)run.shift()
   while(run.length&&run.at(-1).strength<.36)run.pop()
   if(run.length>=4&&run.filter(h=>h.strength>=.42).length>=3){
    let mean=0,quality=0
    for(const h of run){mean+=h.delay;quality+=h.strength}
    mean/=run.length;quality/=run.length
    const center=(run[0].i+run.at(-1).i)*.5
    let xy=0,xx=0
    for(const h of run){xy+=(h.i-center)*(h.delay-mean);xx+=(h.i-center)**2}
    const drift=xy/xx
    const at=(run[0].i+from-10)/100,duration=run.length*.2
    const pos=i=>source((from+i+mean+drift*(i-center))/100)
    const first=pos(run[0].i-10),last=pos(run.at(-1).i+10)
    const start=min(first,last),end=max(first,last)
    if(quality>.43&&start>=0&&end<=length&&abs(drift)<.04&&
       run.every(h=>abs(h.delay-mean-drift*(h.i-center))<3)){
     found.push({asset:asset.id,at,duration,sourceStart:start,sourceEnd:end,rate:(end-start)/duration,
      pitch:0,reverse:v<0,polarity:0,score:quality,observations:run.length,method:'spectral',
      windowOnly:true,clip:'bands-'+asset.id+'-'+round(at*SR)})
    }
   }
   run.length=0
  }
  for(let i=10;i+10<=frames;i+=20){
   let best=.29,delay=null
   for(let d=-margin;d<=margin;d++){
    const pos=source((from+i+d)/100)
    if(pos<.1*abs(v)||pos>length-.1*abs(v))continue
    const value=score(i,i+margin+d,0,40,0,2)
    if(value>best){best=value;delay=d}
   }
   if(delay===null){flush();continue}
   const j=i+margin+delay
   const independent=score(i,j,0,40,1,2)
   const strength=(best+independent)/2
   if(independent<.24||score(i,j,10,30,0,1)<.16){flush();continue}
   if(run.length&&abs(run.at(-1).delay-delay)>3)flush()
   run.push({i,delay,strength})
  }
  flush()
  return found
 }
 // A strong foreground accent can split a continuous phase path into
 // two detections. Join only touching intervals whose original and song
 // clocks both describe a single straight line to within one sample.
 // A loop restart, gap, polarity change or independent speed edit stays
 // visible. This only runs on scanner output, before any manual edits.
 function continuousPhases(tracks){
  const out=[]
  for(const b of tracks){
   const a=out.at(-1)
   const adjacent=a&&a.method==='phase'&&b.method==='phase'&&a.asset===b.asset&&
     a.reverse===b.reverse&&a.nativeOffset===b.nativeOffset&&a.polarity===b.polarity&&
     a.pitch===b.pitch&&round((a.at+a.duration)*SR)===round(b.at*SR)&&
     round((a.reverse?a.sourceStart:a.sourceEnd)*SR)===round((b.reverse?b.sourceEnd:b.sourceStart)*SR)
   if(adjacent){
    const duration=b.at+b.duration-a.at
    const sourceStart=a.reverse?b.sourceStart:a.sourceStart
    const sourceEnd=a.reverse?a.sourceEnd:b.sourceEnd
    const rate=(sourceEnd-sourceStart)/duration
    const expected=a.reverse?sourceEnd-rate*a.duration:sourceStart+rate*a.duration
    if(abs(expected-(a.reverse?a.sourceStart:a.sourceEnd))*SR<=1&&
       abs(a.rate-rate)*a.duration*SR<=1&&abs(b.rate-rate)*b.duration*SR<=1){
     const observations=a.observations+b.observations
     const phaseEvidence=(a.phaseEvidence*a.observations+b.phaseEvidence*b.observations)/observations
     out[out.length-1]={...a,duration,sourceStart,sourceEnd,rate,observations,phaseEvidence,score:min(1,phaseEvidence/16)}
     continue
    }
   }
   out.push(b)
  }
  return out
 }
 function checkDrift(tracks,target,asset){
  const result=[]
  // Keep the original phase boundaries. Fill only independently supported
  // portions of surrounding gaps, including when an edit changed the offset.
  for(let i=0;i<=tracks.length;i++){
   const left=tracks[i-1],right=tracks[i],lo=left?left.at+left.duration:0,hi=right?right.at:target.length/SR
   const usable=m=>m&&m.duration>=.35&&m.observations>=12&&m.phaseEvidence<14&&m.rate>=.68&&m.rate<=1.7
   if(hi-lo>=.8&&(usable(left)||usable(right))){
    const mid=usable(left)&&usable(right)?(lo+hi)*.5:usable(left)?hi:lo
    if(usable(left))result.push(...driftPass(target,asset,left,lo,min(lo+8,mid)))
    if(usable(right))result.push(...driftPass(target,asset,right,max(hi-8,mid),hi))
   }
   if(right)result.push(right)
  }
  return result
 }
 // These pairs live on the target's own clock. They can guide listening
 // and recognition but can never count as an independent source match.
 function repeats(pcm,progress=()=>{}){
  if(pcm.length<.6*SR)return []
  const song=features(pcm,p=>progress(.15*p)),asset={pcm,id:'self'}
  const paths=trace(song,song,p=>progress(.15+.85*p))
  const out=[]
  for(const path of paths){
   const m=interval(path,asset,pcm,0,pcm.length)
   if(!m||m.duration<.16||m.phaseEvidence<6||m.at-m.sourceStart<.25||m.sourceStart<0)continue
   // A repeated loop may continue through several periods. Show just
   // one independent pair, trimming any overlap from the far edge.
   if(m.reverse&&m.sourceEnd>m.at)continue
   const span=m.reverse?m.duration:min(m.duration,(m.at-m.sourceStart)/m.rate)
   if(span<.16)continue
   const time=n=>round(n*10000)/10000
   const first=[time(m.sourceStart),time(m.sourceStart+span*m.rate)]
   const again=[time(m.at),time(m.at+span)]
   if(first[1]>again[0]||again[1]>pcm.length/SR+.0001)continue
   out.push({first,again,speed:time(m.reverse?-m.rate:m.rate),inverted:m.polarity<0,
     weight:min(6,span)*min(m.phaseEvidence,20)})
  }
  out.sort((a,b)=>b.weight-a.weight)
  // A sequence of repeated drums must not crowd out other sections.
  const unique=[],extra=[]
  for(const row of out){
   const dupe=unique.some(k=>abs(k.first[0]-row.first[0])<.2||abs(k.again[0]-row.again[0])<.6)
   const {weight,...pair}=row
   ;(dupe?extra:unique).push(pair)
   if(unique.length===32)break
  }
  return [...unique,...extra].slice(0,32)
 }
 // A quiet recording can lack even one dominant landmark in the mix.
 // A reduced signal may suggest a trajectory, never validate one. Require
 // fresh phase peaks and signed waveform support in the untouched target.
 function maskedGrid(pcm,tracks,audio){
  const rows=tracks.filter(m=>m.method==='phase'&&!m.masked&&!m.pitch&&m.duration>=1.7&&
   m.phaseEvidence>=6&&m.observations>=20&&audio.has(m.asset))
   .sort((a,b)=>b.phaseEvidence-a.phaseEvidence).map(link=>({link,pcm:audio.get(link.asset)}))
  if(!rows.length)return
  const reduced=snifferDSP.reducedBlocks(pcm,rows)
  let count=0
  for(const weight of reduced.weights)if(weight)count++
  if(count*reduced.hop<SR*1.5)return
  return features(reduced.samples,()=>{})
 }
 function checkMask(pcm,asset,m){
  if(m.method!=='phase'||m.duration<1.6||m.phaseEvidence<8||m.observations<40)return
  const step=m.reverse?-m.rate:m.rate,ref=asset.pcm
  const start=round(m.at*SR),origin=round((m.reverse?m.sourceEnd:m.sourceStart)*SR)
  function sample(t){
   const j=floor(t)
   return ref[j]+(t-j)*(ref[j+1]-ref[j])
  }
  const end=start+round(m.duration*SR)
  let windows=0,peaks=0,evidence=0,raw=0,first=-1,last=-1,longest=0
  // Adjacent tests use disjoint 93 ms phase windows. Do not search
  // again for a convenient rate, direction, polarity or waveform delay.
  for(let i=ceil((start+2048)/H);i*H+2048<=end;i+=5){
   const center=i*H,at=origin+(center-start)*step
   windows++
   const hit=phase({pcm},asset,i,at,step,12)
   if(!hit||hit.sign!==m.polarity||hit.z<5.25||abs(hit.pos-at)>5)continue
   if(first<0)first=i
   if(last>=0&&i-last>25){
    // In a gap, check a staggered set of windows for continuity only.
    // Never count these overlapping measurements in the peak total.
    for(let j=last+2;j<i;j+=5){
     const pos=origin+(j*H-start)*step,other=phase({pcm},asset,j,pos,step,12)
     if(!other||other.z<5.25||other.sign!==m.polarity||abs(other.pos-pos)>5)continue
     longest=max(longest,j-last)
     last=j
    }
   }
   if(last>=0)longest=max(longest,i-last)
   last=i
   peaks++;evidence+=hit.z
   let xx=0,xy=0,yy=0,dd=0,de=0,ee=0
   for(let k=-800;k<800;k+=2){
    const t=center+k,u=at+k*step
    const x=pcm[t],y=sample(u)
    const d=2*x-pcm[t-4]-pcm[t+4],e=2*y-sample(u-4*step)-sample(u+4*step)
    xx+=x*x;xy+=x*y;yy+=y*y;dd+=d*d;de+=d*e;ee+=e*e
   }
   if(m.polarity*xy>.12*sqrt(xx*yy+1e-15)&&m.polarity*de>.12*sqrt(dd*ee+1e-15))raw++
  }
  if(peaks<max(10,windows*.27)||raw<max(6,windows*.14)||evidence<6*peaks||
    first*H-start>SR||end-last*H>SR||longest*H>1.2*SR)return
  const quality=evidence/peaks
  return {...m,masked:true,phaseEvidence:quality,observations:peaks,score:min(1,quality/16)}
 }
 function maskedMatch(pcm,grid,asset,progress){
  if(!grid)return []
  return match(grid,asset,progress).map(m=>checkMask(pcm,asset,m)).filter(Boolean)
 }
 function match(x,asset,progress){
  const y=features(asset.pcm,t=>progress(.15*t))
  const paths=trace(x,y,t=>progress(.15+.85*t))
  const tracks=paths.map((p,i)=>{
   const prev=paths[i-1],next=paths[i+1]
   const lo=prev?(prev.at(-1).i+p[0].i)*H/2:0
   const hi=next?(next[0].i+p.at(-1).i)*H/2:x.pcm.length
   return interval(p,asset,x.pcm,lo,hi)
  }).filter(Boolean)
  return continuousPhases(checkDrift(tracks,x.pcm,asset))
 }
 return {features,repeats,continuousPhases,match,maskedGrid,maskedMatch}
})()
