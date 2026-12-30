// Independent verification of a user- or agent-chosen passage. No file metadata
// enters the score. Sources stay intact and the weak index dies with the PCM.
const forensics = (() => {
  const SR=44100, H=441, N=1024, B=148, cache=new WeakMap()
  const r=n=>+n.toFixed(6), unit=n=>Math.max(0,Math.min(1,n))
  const range=(n,lo,hi)=>Number.isFinite(n)&&n>=lo&&n<=hi
  const nextFrame=()=>globalThis.scheduler?.yield?.()??new Promise(resolve=>setTimeout(resolve,0))
  const bands=['full','bass','mid','high']
  // Two Butterworth sections on each edge. These isolate *frequency ranges*;
  // drums, harmonics and vocals can all occupy the same band.
  function isolate(pcm,band='full'){
    if(!bands.includes(band))throw Error('Choose full, bass, mid or high.')
    if(band==='full')return pcm
    const out=pcm.slice()
    function edge(hz,high){
      const t=2*Math.PI*hz/SR,c=Math.cos(t),a=Math.sin(t)/Math.SQRT2
      const b0=(1+(high?c:-c))*.5/(1+a),b1=b0*(high?-2:2)
      const a1=-2*c/(1+a),a2=(1-a)/(1+a)
      for(let pass=0;pass<2;pass++){
        let x1=0,x2=0,y1=0,y2=0
        for(let j=0;j<out.length;j++){
          const x=out[j],y=b0*(x+x2)+b1*x1-a1*y1-a2*y2
          out[j]=y;x2=x1;x1=x;y2=y1;y1=y
        }
      }
    }
    if(band==='bass')edge(200,false)
    if(band==='mid'){edge(200,true);edge(2400,false)}
    if(band==='high')edge(2400,true)
    return out
  }
  function fft(n){
    const order=new Uint16Array(n),win=new Float64Array(n)
    const re=new Float64Array(n),im=new Float64Array(n),power=new Float64Array(n/2)
    const cos=new Float64Array(n/2),sin=new Float64Array(n/2)
    for(let i=0;i<n;i++){
      const t=2*Math.PI*i/n
      win[i]=.5-.5*Math.cos(t)
      order[i]=(order[i>>1]>>1)|((i&1)*(n>>1))
      if(i<n/2){cos[i]=Math.cos(t);sin[i]=-Math.sin(t)}
    }
    function transform(){
      for(let half=1,inc=n/2;half<n;half*=2,inc/=2){
        for(let pos=0;pos<n;pos+=2*half){
          for(let i=pos,j=pos+half,w=0;i<pos+half;i++,j++,w+=inc){
            const x=re[j]*cos[w]-im[j]*sin[w],y=re[j]*sin[w]+im[j]*cos[w]
            re[j]=re[i]-x;im[j]=im[i]-y;re[i]+=x;im[i]+=y
          }
        }
      }
    }
    function sample(pcm,center,step=1){
      let first=center-step*(n>>1)
      for(let j=0;j<n;j++,first+=step){
        let x=0
        if(first>=0&&first+step<=pcm.length){
          x=pcm[first]
          if(step===4)x=(x+pcm[first+1]+pcm[first+2]+pcm[first+3])*.25
        }
        re[order[j]]=x*win[j];im[j]=0
      }
      transform()
      for(let i=0;i<n/2;i++)power[i]=re[i]**2+im[i]**2
      return power
    }
    // The passage worker needs the complex bins and the real part of the
    // inverse cross spectrum. Keep the FFT and all scratch buffers reusable.
    sample.real=re
    sample.imag=im
    sample.inverse=(a,b)=>{
      for(let i=0;i<n;i++){re[order[i]]=a[i];im[order[i]]=-b[i]}
      transform()
      return re
    }
    return sample
  }
  const highRes=fft(4096),lowRes=fft(N)
  // Summarize linear power, not normalized display bins. Sample representative
  // Hann windows across the entire excerpt so long tracks cost the same.
  function inspect(pcm){
    const freqs=new Float64Array(2048),n=Math.max(1,Math.min(64,Math.ceil(pcm.length/2048)))
    for(let j=0;j<n;j++){
      const p=highRes(pcm,Math.floor((.5+j)*pcm.length/n))
      for(let k=1;k<p.length;k++)freqs[k]+=p[k]
    }
    let bass=0,mid=0,high=0,weighted=0,energy=0
    const peaks=[]
    for(let i=0;i<pcm.length;i++)energy+=pcm[i]*pcm[i]
    for(let k=1;k<freqs.length;k++){
      const hz=k*SR/4096,v=freqs[k]
      if(hz<200)bass+=v
      else if(hz<2400)mid+=v
      else high+=v
      weighted+=hz*v
      if(v>0&&v>=freqs[k-1]&&v>freqs[k+1])peaks.push(k)
    }
    const sum=bass+mid+high
    peaks.sort((a,b)=>freqs[b]-freqs[a])
    const peaksHz=peaks.filter(k=>freqs[k]>sum*.0006).slice(0,8).map(k=>{
      const a=Math.log(1e-20+freqs[k-1]),b=Math.log(1e-20+freqs[k]),c=Math.log(1e-20+freqs[k+1])
      return +((k+(.5*(a-c)/(a+c-2*b)||0))*SR/4096).toFixed(1)
    })
    return {peaksHz,bands:{bass:r(bass/(sum||1)),mid:r(mid/(sum||1)),high:r(high/(sum||1))},
      rmsDbfs:+(10*Math.log10(Math.max(1e-12,energy/(pcm.length||1)))).toFixed(2),centroidHz:Math.round(weighted/(sum||1))}
  }
  const logBins=Float64Array.from({length:N/2},(_,i)=>24*Math.log2(i*SR/(4*N*76)))
  const powerBand=new Float64Array(B)
  function fingerprint(pcm,center,x,base){
    const power=lowRes(pcm,center,4)
    powerBand.fill(0)
    for(let k=8;k<N/2&&logBins[k]<B-1;k++){
      const v=power[k]*Math.min(1,(k/18)**2),i=Math.floor(logBins[k]),u=logBins[k]-i
      powerBand[i]+=v*(1-u);powerBand[i+1]+=v*u
    }
    let total=0
    for(let k=0;k<B;k++){
      const value=.52*powerBand[k]+.24*((powerBand[k-1]||0)+(powerBand[k+1]||0))
      x[base+k]=Math.sqrt(value);total+=value
    }
    const norm=Math.sqrt(total)
    if(norm>1e-5)for(let k=0;k<B;k++)x[base+k]/=norm
    else x.fill(0,base,base+B)
    return norm
  }
  async function index(pcm,check){
    if(cache.has(pcm))return cache.get(pcm)
    const n=Math.ceil(pcm.length/H),data=new Float32Array(n*B),level=new Float32Array(n)
    const peaks=Array.from({length:B},()=>[])
    let last=performance.now()
    for(let i=0;i<n;i++){
      if(i%128===0&&performance.now()-last>=15){
        await nextFrame();check();last=performance.now()
      }
      const base=i*B
      level[i]=fingerprint(pcm,i*H,data,base)
      if(level[i]<.001)continue
      let top=0
      for(let j=0;j<B;j++)top=Math.max(top,data[base+j])
      for(let j=1;j<B-1;j++)if(data[base+j]>=top*.58&&data[base+j]>data[base+j-1]&&data[base+j]>=data[base+j+1])peaks[j].push(i)
    }
    const idx={n,data,level,peaks}
    cache.set(pcm,idx)
    return idx
  }
  const transforms=[]
  for(const pitch of [0,...Array.from({length:12},(_,i)=>[i+1,-i-1]).flat()]){
    transforms.push({rate:2**(pitch/12),pitch:0,shift:pitch*2})
    if(pitch)transforms.push({rate:1,pitch,shift:pitch*2})
  }
  for(const rate of [.75,1.25,1.5])transforms.push({rate,pitch:0,shift:Math.round(24*Math.log2(rate))})
  function describe(pcm){
    const points=[]
    // Rank anchors by strength but keep them away from the splice boundaries.
    const count=Math.max(5,Math.min(15,Math.round(pcm.length/1500)))
    for(let i=0;i<count;i++){
      const k=Math.floor(pcm.length*(i+.5)/count),x=new Float32Array(B)
      const level=fingerprint(pcm,k,x,0)
      if(level<.0001)continue
      let key=1
      for(let j=2;j<B-1;j++)if(x[j]>x[key])key=j
      points.push({k,x,level,key,strength:x[key]*Math.sqrt(level)})
    }
    return points.sort((a,b)=>b.strength-a.strength)
  }
  async function hypotheses(ref,idx,q,len,opts,check){
    let yielded=performance.now()
    const {data,peaks,n,level}=idx,out=[]
    const known=opts.sourceStart!==undefined?Math.round(opts.sourceStart*SR):null
    const models=opts.rate!==undefined||opts.pitch!==undefined?
      [{rate:opts.rate??1,pitch:opts.pitch??0,shift:Math.round(24*Math.log2(opts.rate??1)+2*(opts.pitch??0))}]:transforms
    const offsets=new Float64Array(q.length)
    const qnorm=q.reduce((s,p)=>s+p.level*p.level,0)
    for(const {rate,pitch,shift} of models){
      const size=Math.round(len*rate),last=ref.pcm.length-size
      if(last<0||known!==null&&known>last)continue
      const low=Math.max(0,shift),high=Math.min(B,B+shift)
      if(high<=low)continue
      for(const reverse of opts.reverse===undefined?[false,true]:[opts.reverse]){
        for(let j=0;j<q.length;j++)offsets[j]=reverse?size-1-q[j].k*rate:q[j].k*rate
        if(performance.now()-yielded>=14){
          await nextFrame();check();yielded=performance.now()
        }
        let best=null
        function consider(pos){
          if(pos< -H||pos>last+H)return
          pos=Math.max(0,Math.min(last,Math.round(pos)))
          let sum=0,norm=0,cross=0
          for(let j=0;j<q.length;j++){
            const {key,x,level:l}=q[j]
            const frame=Math.min(n-1,Math.max(0,Math.round((pos+offsets[j])/H))),base=frame*B-shift
            // Reject unrelated anchors before computing full spectral similarity.
            if(known===null&&j<3&&!(key>=low&&key<high&&data[base+key]>=x[key]*.1))return
            let dot=0
            for(let b=low;b<high;b++)dot+=data[base+b]*x[b]
            sum+=dot;norm+=level[frame]**2;cross+=l*level[frame]
            if(best&&.78*(sum+q.length-1-j)/q.length+.22<=best.fit)return
          }
          if(norm<1e-12)return
          const spectral=unit(sum/q.length),envelope=unit(cross/Math.sqrt(qnorm*norm+1e-20))
          const fit=.78*spectral+.22*envelope
          if(!best||fit>best.fit)best={pos,size,reverse,rate,pitch,fit,spectral,envelope,gain:Math.sqrt(qnorm/norm)}
        }
        if(known!==null)consider(known)
        else for(let j=0;j<Math.min(2,q.length);j++){
          const guide=q[j].key-shift
          for(let b=Math.max(1,guide-1);b<=Math.min(B-2,guide+1);b++){
            const list=peaks[b]
            for(let k=0;k<list.length;k++){
              if(k%1024===0&&performance.now()-yielded>=14){
                await nextFrame();check();yielded=performance.now()
              }
              consider(list[k]*H-offsets[j])
            }
          }
        }
        if(best)out.push(best)
      }
    }
    out.sort((a,b)=>b.fit-a.fit)
    return out.slice(0,10)
  }
  // Refine the offset on raw samples, independently of the coarse fingerprint.
  // Score against all audio after alignment to avoid a sparse-fit false positive.
  function align(query,source,h,fixed,radius=undefined){
    const count=128,local=new Int32Array(count),values=new Float32Array(count)
    // The first WSOLA grain retains the initial resampled waveform. Later
    // grains move independently, so only the attack can refine a pitch shift.
    const limit=h.pitch?Math.min(672,Math.floor(query.length*.18)):query.length
    const speed=h.rate*2**(h.pitch/12)
    let xx=0
    for(let i=0;i<count;i++){
      const j=Math.floor(limit*(i+(i*.61803398875%1))/count)
      const u=Math.min(h.size-1,Math.round(j*speed))
      local[i]=h.reverse?h.size-1-u:u
      values[i]=query[j];xx+=values[i]*values[i]
    }
    let best=h.pitch ? .6 : -2
    const extent=fixed?0:radius??Math.round(H*(h.pitch?2.5:1.6)),stop=Math.min(source.length-h.size,h.pos+extent)
    for(let pos=Math.max(0,h.pos-extent);pos<=stop;pos++){
      let xy=0,yy=0
      for(let i=0;i<count;i++){
        const y=source[pos+local[i]]
        xy+=values[i]*y;yy+=y*y
      }
      const corr=xy/Math.sqrt(xx*yy+1e-18)
      if(corr>best){best=corr;h.pos=pos}
    }
    return best
  }
  // Search around a spectral landmark, rather than assuming that a tape
  // machine stopped on an exact semitone. The search covers half a semitone
  // in either direction. It fits a single constant speed, never time warping.
  async function refineSpeed(query,source,h,fixed,check){
    const count=144,len=query.length,points=new Int32Array(count)
    const offsets=new Int32Array(count),values=new Float32Array(count)
    let energy=0,best=.55,result=null,last=performance.now()
    for(let i=0;i<count;i++){
      const j=Math.floor(len*(i+i*.61803398875%1)/count)
      points[i]=j;values[i]=query[j];energy+=values[i]**2
    }
    const lo=Math.max(.5,h.rate*2**(-1/24)),hi=Math.min(2,h.rate*2**(1/24))
    function scan(rate,near,width,step){
      rate=r(rate)
      if(rate<lo-1e-6||rate>hi+1e-6)return
      const size=Math.round(len*rate),end=Math.min(source.length-size,near+width)
      for(let j=0;j<count;j++){
        const u=Math.min(size-1,Math.round(points[j]*rate))
        offsets[j]=h.reverse?size-1-u:u
      }
      for(let pos=Math.max(0,near-width);pos<=end;pos+=step){
        let xy=0,yy=0
        for(let j=0;j<count;j++){
          const y=source[pos+offsets[j]]
          xy+=values[j]*y;yy+=y*y
        }
        const corr=xy/Math.sqrt(energy*yy+1e-18)
        if(corr>best){best=corr;result={...h,size,rate,pos}}
      }
    }
    // A fixed number of trials bounds the work, independent of song length.
    const delta=(hi-lo)/96,width=fixed?0:Math.round(2*H+h.size*.018)
    const stride=Math.max(1,Math.ceil(width/180))
    for(let i=0;i<=96;i++){
      if(i%8===0&&performance.now()-last>12){
        await nextFrame();check();last=performance.now()
      }
      const rate=lo+i*delta
      const center=fixed?h.pos:Math.round(h.pos+(h.size-len*rate)/2)
      scan(rate,center,width,stride)
    }
    if(!result)return null
    for(const step of [delta/16,delta/256]){
      const anchor=result
      for(let i=-16;i<=16;i++)
        scan(anchor.rate+i*step,anchor.pos,fixed?0:stride+Math.ceil(len*step*16),1)
    }
    return result
  }
  function measure(query,ref,h,points=null){
    const a=h.pos/SR,b=(h.pos+h.size)/SR
    const raw=renderClip([ref],[{id:'probe',asset:ref.id,start:a,end:b}],
      {slice:'probe',gain:1,pitch:h.pitch,rate:h.rate,reverse:h.reverse,fade:0})
    let xx=0,xy=0,yy=0
    for(let j=0;j<query.length;j++){
      const x=query[j],y=raw[j]||0
      xx+=x*x;xy+=x*y;yy+=y*y
    }
    const correlation=Math.max(-1,Math.min(1,xy/Math.sqrt(xx*yy+1e-20)))
    const gain=correlation>.3?xy/(yy||1):h.gain
    const level=Math.min(2,Math.max(.01,gain))
    const residualDbfs=+(10*Math.log10(Math.max(1e-12,(xx+level*level*yy-2*level*xy)/query.length))).toFixed(2)
    // Refined rates must earn their own spectral and envelope scores after
    // full rendering. The sparse search score is never exposed as evidence.
    if(points){
      let dot=0,ab=0,aa=0,bb=0
      const bins=new Float32Array(B)
      for(const p of points){
        const v=fingerprint(raw,p.k,bins,0)
        ab+=v*p.level;aa+=v*v;bb+=p.level*p.level
        for(let b=0;b<B;b++)dot+=bins[b]*p.x[b]
      }
      h.spectral=unit(dot/points.length)
      h.envelope=unit(ab/Math.sqrt(aa*bb+1e-18))
      h.fit=.78*h.spectral+.22*h.envelope
    }
    const score=unit(.62*h.fit+.38*Math.max(0,correlation))
    const scoreLabel=correlation>.7&&h.fit>.78?'Aligned':h.fit>.8?'Spectral lead':'Weak'
    return {asset:ref.id,name:ref.name,sourceStart:a,sourceEnd:b,rate:r(h.rate),pitch:h.pitch,reverse:h.reverse,
      signal:raw,residualDbfs,gain:r(level),score:r(score),scoreLabel,correlation:r(correlation),spectral:r(h.spectral),envelope:r(h.envelope)}
  }
  // Whole-song phase tracks can resolve speeds between the coarse search
  // steps, including on long windows and underneath another recording.
  // Use only their clocks as proposals. Re-render the actual selection and
  // measure it against the query (or its remainder) before accepting it.
  function mappedCandidate(query,points,ref,from,opts){
    if(!opts.alignments?.length||opts.sourceStart!==undefined||opts.rate!==undefined||opts.pitch!==undefined)return
    let best
    for(const m of opts.alignments){
      if(m.asset!==ref.id||(m.method!=='phase'&&m.method!=='joint')||m.pitch||
         (m.polarity??1)!==1||!range(m.rate,.5,2.5)||
         opts.reverse!==undefined&&opts.reverse!==!!m.reverse)continue
      const skip=from-Math.round(m.at*SR)
      if(skip<0||skip+query.length>Math.round(m.duration*SR))continue
      const rate=r(m.rate),size=Math.round(query.length*rate),reverse=!!m.reverse
      const pos=reverse?Math.round(m.sourceEnd*SR-skip*m.rate)-size:Math.round(m.sourceStart*SR+skip*m.rate)
      if(!Number.isSafeInteger(pos)||pos<0||pos+size>ref.pcm.length)continue
      const h={rate,size,reverse,pos,pitch:0,gain:1}
      align(query,ref.pcm,h,false,8)
      const measured=measure(query,ref,h,points)
      if(measured.correlation>.3&&measured.spectral>.55&&(!best||best.score<measured.score))best=measured
    }
    return best
  }
  function noFit(ref){
    return {asset:ref.id,name:ref.name,sourceStart:null,sourceEnd:null,rate:1,pitch:0,reverse:false,gain:1,
      score:0,scoreLabel:'No alignment',spectral:0,correlation:0,envelope:0}
  }
  // A second import of the target (even with a new name or ID) can yield a
  // perfect correlation. Exclude that trivial explanation from source ranking.
  function sameRecording(x,y){
    if(x===y)return true
    if(x.length!==y.length)return false
    for(let k=0;k<x.length;k++)if(x[k]!==y[k])return false
    return true
  }
  async function rank(project,opts={},onProgress){
    const {start=0,duration=.5,asset,sourceStart,rate,pitch,reverse,subtractAsset}=opts
    const pcm=project.target.pcm,from=Math.round(start*SR)
    if(!range(start,0,pcm.length/SR)||!range(duration,.075,4)||
       rate!==undefined&&!range(rate,.5,2.5)||pitch!==undefined&&!range(pitch,-12,12)||
       reverse!==undefined&&typeof reverse!=='boolean')throw Error('Select 75 ms to 4 seconds in the target and valid playback settings.')
    let query=pcm.subarray(from,Math.round((start+duration)*SR))
    if(query.length<Math.floor(.075*SR))throw Error('Select at least 75 ms of target audio.')
    const check=()=>{if(opts.signal?.aborted||opts.valid&&!opts.valid())throw Error('Comparison canceled.')}
    check()
    const refs=project.refs.filter(a=>a.id!==project.target.id&&a.id!==subtractAsset&&(asset===undefined||asset===a.id))
    if(subtractAsset!==undefined&&!refs.length)throw Error('Select another reference to compare after subtraction.')
    if(asset!==undefined&&!refs.length)throw Error('Select a supplied reference recording.')
    if(sourceStart!==undefined&&!asset)throw Error('Choose a reference asset ID for a fixed sourceStart, or omit sourceStart to check all references.')
    if(sourceStart!==undefined&&!range(sourceStart,0,refs[0].pcm.length/SR))throw Error('Choose a source offset within the selected recording.')
    let removal
    if(subtractAsset!==undefined){
      if(typeof subtractAsset!=='string'||!subtractAsset.trim())throw Error('Choose a reference ID to subtract.')
      // Playback constraints apply only to the second source. Find the first
      // independently, with the same cancellation checks as a normal search.
      const first=await rank(project,{start,duration,asset:subtractAsset,signal:opts.signal,valid:opts.valid,alignments:opts.alignments})
      check()
      const subtracted=first.results[0]
      // A positive-gain clip cannot cancel a polarity-inverted recording.
      if(!subtracted.score||subtracted.correlation<=.45||subtracted.spectral<=.65)
        throw Error('The selected reference lacks a convincing independent alignment for subtraction.')
      const slice={id:'first',asset:subtractAsset,start:subtracted.sourceStart,end:subtracted.sourceEnd}
      const signal=renderClip(project.refs,[slice],{...subtracted,slice:slice.id,fade:0})
      const remaining=query.slice()
      let before=0,after=0
      for(let i=0;i<remaining.length;i++){
        before+=query[i]**2
        remaining[i]-=signal[i]||0
        after+=remaining[i]**2
      }
      if(!(after<before))throw Error('The rendered alignment did not reduce the passage energy.')
      // Avoid turning floating point residue into a spurious second source.
      if(after<before*1e-9)remaining.fill(0)
      query=remaining
      removal={subtracted,caution:'Only the remainder was ranked. Timing, gain and pitch errors can leave traces of the first source. A match cannot confirm a separate layer.'}
    }
    const q=describe(query),spectrum=inspect(query),results=[]
    for(const ref of refs){
      check()
      let winner=q.length&&mappedCandidate(query,q,ref,from,opts)||noFit(ref)
      if(q.length&&winner.score<=.998){
        const idx=await index(ref.pcm,check)
        const trials=await hypotheses(ref,idx,q,query.length,opts,check)
        const candidates=rate===undefined&&pitch===undefined&&query.length<=SR?
          trials.filter(h=>!h.pitch&&h.fit>.78).slice(0,2).map(h=>({...h})):[]
        let transposed=false
        for(const h of trials){
          // An independent pitch shift is a timbral lead. Evaluate just the
          // strongest one with the same time-preserving renderer as the DAW.
          if(h.pitch){
            if(transposed||h.fit<.72&&sourceStart===undefined)continue
            transposed=true
          }
          align(query,ref.pcm,h,sourceStart!==undefined)
          const found=measure(query,ref,h)
          if(found.score>winner.score)winner=found
          if(winner.score>.998)break
        }
        for(const candidate of candidates){
          if(winner.correlation>.97)break
          const refined=await refineSpeed(query,ref.pcm,candidate,sourceStart!==undefined,check)
          if(!refined)continue
          const found=measure(query,ref,refined,q)
          if(found.scoreLabel==='Aligned'&&found.correlation>winner.correlation+.04&&found.score>winner.score)
            winner=found
        }
      }
      check()
      if(winner.signal){
        winner.spectrum=inspect(winner.signal)
        delete winner.signal
        if(sameRecording(pcm,ref.pcm)){
          winner.scoreLabel='Same recording'
          winner.score=0
        }
      }
      results.push(winner)
      onProgress?.(winner)
      if(refs.length>1)await nextFrame()
    }
    check()
    results.sort((a,b)=>b.score-a.score)
    const ambiguous=results[0]?.score>0&&results[1]?.score>0&&results[0].score-results[1].score<.04
    return {start:from/SR,duration:query.length/SR,results,spectrum,ambiguous:!!ambiguous,...removal,
      method:'Spectral landmarks, loudness contour and signed PCM correlation after rendering. Waveform clocks from Trace can propose a speed for a fresh measurement. Up to one second, close spectral leads can also be refined at a constant tape speed. Residual is measured after gain. Spectra use full-band audio. A duplicate target scores zero. Similarity is not a probability or a credit. A null source position means no alignment passed the coarse search.'}
  }
  // Reconciliation in the worker verifies each linked cut with the same
  // fingerprints and full rendered signal as an individual A/B comparison.
  return {rank,isolate,inspect,bands,probe:{SR,B,fingerprint,describe,align,measure,fft}}
})()
