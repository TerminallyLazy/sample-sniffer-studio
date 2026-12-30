// Whole-recording evidence is independent of the arrangement. A second,
// stricter test on each editable placement checks exact clip boundaries,
// time-stretched pitch and gain without modifying the project.
const reconcileChops=(()=>{
  const {SR,B,fingerprint,describe,align,measure}=forensics.probe
  const {min,max,abs,round,sqrt,floor,ceil}=Math
  const H=882
  const modes=[]
  for(let shift=-24;shift<=24;shift++){
    modes.push({rate:2**(shift/24),shift,pitch:0})
    if(shift&&!(shift%2))modes.push({rate:1,shift,pitch:shift/2})
  }
  for(const rate of [.75,1.25,1.5])modes.push({rate,shift:round(24*Math.log2(rate)),pitch:0})

  // Reject renamed, gain-adjusted and silence-padded copies of the mix.
  // Never trim the PCM sent to the index or returned as source positions.
  function active(pcm){
    let peak=0,lo=0,hi=pcm.length
    for(let k=0;k<pcm.length;k++)peak=max(peak,abs(pcm[k]))
    const gate=peak*.002
    while(lo<hi&&abs(pcm[lo])<=gate)lo++
    while(hi>lo&&abs(pcm[hi-1])<=gate)hi--
    return pcm.subarray(lo,hi)
  }
  function duplicate(a,b){
    if(!a.length||!b.length||abs(a.length-b.length)>.16*SR)return false
    const n=min(a.length,b.length)
    const delay=min(round(.16*SR),floor(.08*n))
    const points=Int32Array.from({length:96},(_,i)=>floor(n*(i+.5+.23*Math.sin(i))/96))
    // A lossy export may have a leading encoder delay. Probe a bounded range,
    // then check the whole overlap before excluding a candidate.
    let best=0,lag=0
    for(let offset=-delay;offset<=delay;offset++){
      let xy=0,xx=0,yy=0
      for(let i=0;i<points.length;i++){
        const k=points[i],j=k+offset
        if(j<0||j>=b.length)continue
        const x=a[k],y=b[j]
        xy+=x*y;xx+=x*x;yy+=y*y
      }
      const score=xy*xy/(xx*yy+1e-20)
      if(score>best){best=score;lag=offset}
    }
    if(best<.90)return false
    let xy=0,xx=0,yy=0
    for(let i=max(0,-lag),end=min(a.length,b.length-lag);i<end;i++){
      const x=a[i],y=b[i+lag]
      xy+=x*y;xx+=x*x;yy+=y*y
    }
    return xy*xy>.988*xx*yy
  }
  function index(ref,progress){
    const n=ceil(ref.pcm.length/H),data=new Float32Array(n*B),level=new Float32Array(n)
    const peaks=Array.from({length:B},()=>[])
    for(let i=0;i<n;i++){
      if(!(i%256))progress(i/n)
      const base=i*B
      level[i]=fingerprint(ref.pcm,i*H,data,base)
      if(level[i]<.0001)continue
      let top=0
      for(let j=0;j<B;j++)top=max(top,data[base+j])
      for(let k=1;k<B-1;k++){
        const x=data[base+k]
        if(x>top*.4&&x>data[base+k-1]&&x>=data[base+k+1])peaks[k].push(i)
      }
    }
    return {n,data,level,peaks}
  }
  // Reject steady tones. The position of a chord held unchanged is ambiguous
  // even when the sampled phases happen to line up.
  function distinctive(points){
    if(points.length<3)return false
    const first=points[0]
    for(const p of points.slice(1)){
      if(p.level<first.level*.08)continue
      let dot=0
      for(let k=0;k<B;k++)dot+=p.x[k]*first.x[k]
      if(dot<.955)return true
    }
    return false
  }
  function leads(ref,idx,q,len){
    const {data,level,n,peaks}=idx
    const anchors=[q[0],q.find(p=>abs(p.k-q[0].k)>len*.27)].filter(Boolean)
    const tests=q.slice(0,7),out=[]
    const weights=tests.map(p=>1/p.x[p.key])
    const offsets=new Float64Array(q.length)
    const norm=q.reduce((sum,p)=>sum+p.level**2,0)
    for(const {rate,pitch,shift} of modes){
      const size=round(len*rate),last=ref.pcm.length-size
      if(last<0||pitch&&len<.18*SR)continue
      const low=max(0,shift),high=min(B,B+shift)
      for(const reverse of [false,true]){
        for(let i=0;i<q.length;i++)offsets[i]=reverse?size-1-q[i].k*rate:q[i].k*rate
        const shortlist=[]
        for(const anchor of anchors){
          const list=peaks[anchor.key-shift]
          if(!list)continue
          const center=reverse?size-1-anchor.k*rate:anchor.k*rate
          for(let i=0;i<list.length;i++){
            let pos=round(list[i]*H-center)
            if(pos<-H||pos>last+H)continue
            pos=min(last,max(0,pos))
            // Cheap screen using the dominant partial in several frames.
            let value=0
            for(let j=0;j<tests.length;j++){
              const p=tests[j],b=p.key-shift
              if(b<0||b>=B)continue
              const frame=min(n-1,round((pos+offsets[j])/H))
              value+=min(1,data[frame*B+b]*weights[j])
              if(j===2&&value<.87)break
            }
            if(value<tests.length*.48||shortlist.length===4&&value<=shortlist[3].value)continue
            const prior=shortlist.findIndex(c=>abs(c.pos-pos)<H)
            if(prior!==-1){
              if(shortlist[prior].value>=value)continue
              shortlist.splice(prior,1)
            }
            shortlist.push({pos,value})
            shortlist.sort((a,b)=>b.value-a.value)
            if(shortlist.length>4)shortlist.pop()
          }
        }
        for(const {pos} of shortlist){
          let dot=0,power=0,env=0
          for(let j=0;j<q.length;j++){
            const frame=min(n-1,round((pos+offsets[j])/H)),base=frame*B-shift,p=q[j]
            for(let k=low;k<high;k++)dot+=p.x[k]*data[base+k]
            power+=level[frame]**2;env+=level[frame]*p.level
          }
          const spectral=dot/q.length,envelope=env/sqrt(norm*power+1e-20)
          const fit=.81*spectral+.19*envelope
          if(fit>(pitch ? .84 : .62))out.push({pos,size,rate,reverse,pitch,fit,spectral,envelope})
        }
      }
    }
    return out.sort((a,b)=>b.fit-a.fit)
  }

  // Resolve tape speeds between semitones. A first difference suppresses low
  // kicks, then a coarse-to-fine lag search fits one speed for the whole cut.
  // Sparse comparisons only select a trial. Nothing is accepted until the
  // full pitch/speed renderer checks every sample, including both edges.
  function speedFit(query,raw,h){
    const count=80,len=query.length
    const points=new Int32Array(count),offsets=new Int32Array(count),values=new Float32Array(count)
    let best=.4,winner=null,xx=0
    for(let i=0;i<count;i++){
      const j=points[i]=14+floor((len-14)*(i+(i*.61803398875%1))/count)
      const v=values[i]=query[j]-.86*query[j-13]
      xx+=v*v
    }
    function scan(rate,near,width,step){
      if(rate<.5||rate>2)return
      const size=round(len*rate),end=min(raw.length-size,near+width)
      const lag=(h.reverse?-1:1)*round(13*rate)
      for(let i=0;i<count;i++){
        const j=min(size-1,round(points[i]*rate))
        offsets[i]=h.reverse?size-1-j:j
      }
      for(let pos=max(0,near-width);pos<=end;pos+=step){
        let xy=0,yy=0
        for(let j=0;j<count;j++){
          const u=pos+offsets[j],v=raw[u]-.86*raw[u-lag]
          xy+=values[j]*v;yy+=v*v
        }
        const c=xy/sqrt(xx*yy+1e-18)
        if(c>best){best=c;winner={...h,rate,size,pos}}
      }
    }
    const step=max(.00072,18/len),countRates=ceil(h.rate*.026/step)
    const width=round(H*1.3+h.size*.014)
    for(let i=-countRates;i<=countRates;i++){
      const rate=h.rate+step*i
      scan(rate,round(h.pos+(h.size-len*rate)/2),width,8)
    }
    if(!winner||best<.48)return null
    for(const delta of [step/14,step/196]){
      const best=winner
      for(let i=-14;i<=14;i++)scan(best.rate+i*delta,best.pos,8+ceil(len*delta*14),1)
    }
    return winner
  }

  function verify(query,ref,h,points){
    const m=measure(query,ref,{...h},points)
    const {signal,correlation,spectral}=m
    if(correlation<.34||spectral<.55)return null
    // Require broadband support in separated parts. A single coincident hit
    // or a shared bass note cannot explain the whole placement.
    let xy=0,xx=0,yy=0,support=0
    for(let i=0;i<5;i++){
      let dot=0,a=0,b=0
      for(let k=max(11,floor(i*query.length/5));k<floor((i+1)*query.length/5);k++){
        const x=query[k]-query[k-11],y=(signal[k]||0)-signal[k-11]
        dot+=x*y;a+=x*x;b+=y*y
      }
      if(dot>.37*sqrt(a*b+1e-16))support++
      xy+=dot;xx+=a;yy+=b
    }
    const detail=xy/sqrt(xx*yy+1e-16)
    if(support<3||detail<.52||correlation<.58&&detail<.72)return null
    if(query.length<.16*SR&&(detail<.78||correlation<.74))return null
    const score=min(1,.52*detail+.28*correlation+.2*spectral)
    if(score<.64)return null
    return {asset:m.asset,sourceStart:m.sourceStart,sourceEnd:m.sourceEnd,rate:h.rate,
      pitch:h.pitch,reverse:h.reverse,gain:m.gain,score,correlation,spectral}
  }

  // Adjacent beats often belong to a single sustained sample. Carry a
  // measured tape speed across that boundary only after testing the next
  // placement independently. An edit or a new source can break the chain.
  function continuation(cut,ref,last,back=false){
    if(!last||last.pitch||last.score<.82||!cut.points)return
    const gap=back?cut.clip.at+cut.clip.duration-last.at:last.at+last.duration-cut.clip.at
    if(abs(gap)>.002)return
    const {reverse,rate}=last,size=round(cut.pcm.length*rate)
    const pos=reverse!==back?round(last.sourceStart*SR)-size:round(last.sourceEnd*SR)
    if(pos<0||pos+size>ref.pcm.length)return
    const h={pos,size,rate,pitch:0,reverse}
    if(align(cut.pcm,ref.pcm,h,false)<.44)return
    const found=verify(cut.pcm,ref,h,cut.points)
    if(found?.score>.82)return found
  }
  function search(query,points,ref,idx){
    const candidates=leads(ref,idx,points,query.length)
    let best=null,pitchTrials=0
    const check=h=>{
      const m=verify(query,ref,h,points)
      if(m&&(!best||m.score>best.score))best=m
    }
    for(const c of candidates.slice(0,6)){
      if(c.pitch&&pitchTrials>=1)continue
      const h={...c}
      const estimate=align(query,ref.pcm,h,false)
      if(estimate<(c.pitch ? .76 : .33))continue
      if(h.pitch)pitchTrials++
      check(h)
      if(best?.score>.88)return best
    }
    if(!best||best.score<.84){
      const tried=[]
      for(const h of candidates){
        if(h.pitch||h.fit<.69||tried.some(t=>t.reverse===h.reverse&&abs(t.pos-h.pos)<H*2&&abs(t.rate/h.rate-1)<.024))continue
        const fit=speedFit(query,ref.pcm,h)
        if(fit)check(fit)
        tried.push(h)
        if(tried.length===2||best?.score>.87)break
      }
    }
    return best
  }
  // Two unrelated sustained notes can have a high waveform correlation
  // after trying several offsets and speeds. Require phase agreement in
  // quieter parts of the spectrum as well as the dominant partials when
  // a cut would be the only evidence for this source at this time.
  const cutA=forensics.probe.fft(512),cutB=forensics.probe.fft(512)
  function coherentCut(pcm,ref,m){
    const query=pcm.subarray(round(m.at*SR),round((m.at+m.duration)*SR))
    const raw=renderClip([ref],[{id:'check',asset:m.asset,start:m.sourceStart,end:m.sourceEnd}],
      {slice:'check',rate:m.rate,pitch:m.pitch,reverse:m.reverse,gain:1,fade:0})
    let score=0,count=0,windows=0,consistent=0
    for(let i=1024;i+1024<=query.length;i+=1024){
      const a=cutA(query,i,4),b=cutB(raw,i,4)
      let aa=0,bb=0,weight=0,dot=0
      for(let k=4;k<238;k++){aa+=a[k];bb+=b[k]}
      if(aa<1e-10||bb<1e-10)continue
      for(let k=4;k<238;k++){
        if(a[k]<aa*1e-6||b[k]<bb*1e-6)continue
        dot+=(cutA.real[k]*cutB.real[k]+cutA.imag[k]*cutB.imag[k])/sqrt(a[k]*b[k]+1e-22)
        weight++
      }
      if(weight<8)continue
      score+=dot;count+=weight;windows++
      if(dot>.16*weight)consistent++
    }
    return count>=24&&score>.22*count&&consistent*2>=windows
  }
  function sameTake(a,b){
    return a===b||a.pcm===b.pcm||a.youtube?.id&&a.youtube.id===b.youtube?.id
  }
  // Revisit masked edges only at delays established by independent phase
  // tracks. Fit gains on one set of samples, then check the mixture on a
  // disjoint set. Nothing is rendered, stored or played back by this test.
  function jointSupport(target,at,tracks){
    const n=tracks.length
    const matrix=tracks.map(()=>new Float64Array(n+1))
    const values=new Float64Array(n)
    for(let k=at;k<at+H;k+=4){
      for(let i=0;i<n;i++){
        const v=values[i]=tracks[i].pcm[k+tracks[i].offset]
        const row=matrix[i]
        for(let j=0;j<=i;j++)row[j]+=v*values[j]
        row[n]+=v*target[k]
      }
    }
    // Cholesky factorization. Reject silence and nearly collinear takes,
    // which cannot independently establish two recordings.
    const power=matrix.map((a,i)=>a[i])
    for(let i=0;i<n;i++){
      const row=matrix[i]
      for(let j=0;j<=i;j++){
        let v=row[j]
        for(let k=0;k<j;k++)v-=row[k]*matrix[j][k]
        if(j===i){
          if(v<=max(1e-7,.01*power[i]))return
          row[i]=sqrt(v)
        }else{
          row[j]=v/matrix[j][j]
          row[n]-=row[j]*matrix[j][n]
        }
      }
      row[n]/=row[i]
    }
    for(let i=n-1;i>=0;i--){
      let v=matrix[i][n]
      for(let j=i+1;j<n;j++)v-=values[j]*matrix[j][i]
      values[i]=v/matrix[i][i]
    }
    let signal=0,residual=0
    for(let k=at+2;k<at+H;k+=4){
      let error=target[k]
      for(let i=0;i<n;i++)error-=values[i]*tracks[i].pcm[k+tracks[i].offset]
      residual+=error*error;signal+=target[k]*target[k]
    }
    if(signal<1e-6||residual>signal*.001)return
    const audible=tracks.filter((t,i)=>values[i]*t.polarity>0&&power[i]*values[i]**2>max(1e-6,signal*.0001,residual*16))
    if(audible.length<2)return
    for(const t of audible){
      const last=t.spans.at(-1)
      if(last?.end===at)last.end=at+H
      else t.spans.push({start:at,end:at+H})
    }
  }
  function refineLayers(matches,target,pcm){
    const groups=new Map(),tiles=new Map()
    // A weak segment can share the exact clock of its stronger neighbour.
    // Never infer a new recording or a new speed from the mixture alone.
    for(const m of matches){
      if(m.method!=='phase'||m.reverse||abs(m.rate-1)>.002)continue
      const from=round(m.at*SR),to=round((m.at+m.duration)*SR)
      const offset=m.nativeOffset??round(m.sourceStart*SR)-from
      const list=groups.get(m.asset)??[]
      let t=list.at(-1)
      if(!t||t.polarity!==m.polarity||from-t.end>SR||abs(offset-t.offset)>8){
        t={asset:m.asset,pcm:pcm.get(m.asset),start:from,offset,polarity:m.polarity,links:[],spans:[]}
        list.push(t);groups.set(m.asset,list)
      }
      if(m.nativeOffset!=null&&!t.locked){t.offset=offset;t.locked=true}
      t.end=to;t.links.push(m)
    }
    const tracks=[...groups.values()].flat().filter(t=>t.locked)
    if(tracks.length<2)return matches
    for(const t of tracks){
      const lo=max(0,-t.offset,t.start-SR),hi=min(target.length,t.pcm.length-t.offset,t.end+SR)
      for(let k=ceil(lo/H)*H;k+H<=hi;k+=H){
        const tile=tiles.get(k)??[]
        tile.push(t);tiles.set(k,tile)
      }
    }
    for(const [at,list] of [...tiles].sort((a,b)=>a[0]-b[0])){
      if(list.length<2)continue
      // At a cut, use only the nearest measured offset per recording.
      const near=new Map(),distance=t=>max(t.start-at,at-t.end,0)
      for(const t of list)if(!near.has(t.asset)||distance(t)<distance(near.get(t.asset)))near.set(t.asset,t)
      if(near.size>1)jointSupport(target,at,[...near.values()])
    }
    const replaced=new Set(),extra=[]
    for(const t of tracks){
      for(const span of t.spans){
        if(span.end-span.start<3*H)continue
        const touching=t.links.filter(m=>round(m.at*SR)<span.end&&round((m.at+m.duration)*SR)>span.start)
        if(!touching.length)continue
        const from=min(span.start,round(touching[0].at*SR)),end=max(span.end,round((touching.at(-1).at+touching.at(-1).duration)*SR))
        if(touching.length===1&&end-from<=round(touching[0].duration*SR)+H)continue
        if(from+t.offset<0||end+t.offset>t.pcm.length)continue
        const merged={...touching[0],at:from/SR,duration:(end-from)/SR,sourceStart:(from+t.offset)/SR,
          sourceEnd:(end+t.offset)/SR,rate:1,method:'joint'}
        for(const m of touching)replaced.add(m)
        t.links.splice(t.links.indexOf(touching[0]),touching.length,merged)
        extra.push(merged)
      }
    }
    return matches.concat(extra).filter(m=>!replaced.has(m))
  }
  function fitting(cut,ref,track){
    if(!track||track.polarity===-1)return null
    const {at,duration}=cut.clip,{rate,reverse}=track
    const size=round(cut.pcm.length*rate)
    const pos=round(SR*(reverse?track.sourceEnd-(at+duration-track.at)*rate:track.sourceStart+(at-track.at)*rate))
    if(pos<0||pos+size>ref.pcm.length)return null
    const h={pos,size,rate,pitch:0,reverse}
    if(align(cut.pcm,ref.pcm,h,false)<.44)return null
    return verify(cut.pcm,ref,h,cut.points)
  }
  // A quiet take may already have a few strong fragments. Extend a
  // fragment only where another independently checked phase path overlaps
  // it. The resulting single clock must fit both ends of every fragment.
  function interrupted(tracks,others){
    const weak=tracks.filter(m=>m.method==='phase'&&!m.masked&&m.phaseEvidence<12)
    if(weak.length<2)return false
    return weak.some(m=>others.some(t=>t.method==='phase'&&t.asset!==m.asset&&!t.masked&&
     t.phaseEvidence>m.phaseEvidence&&min(m.at+m.duration,t.at+t.duration)-max(m.at,t.at)>.18))
  }
  // A recovered clock must not become the basis for another recovery.
  // Keep its original, independently measured fragments available so
  // later candidates get the same evidence as a full comparison.
  function phaseAnchors(tracks){
    return tracks.flatMap(m=>m.masked?m.anchors||[]:m.method==='phase'?[m]:[])
  }
  function recoverPhases(tracks,proposals){
    if(!tracks.length)return proposals
    let result=tracks
    const end=m=>m.at+m.duration
    const first=m=>m.reverse?m.sourceEnd:m.sourceStart,last=m=>m.reverse?m.sourceStart:m.sourceEnd
    for(const q of proposals){
      const touched=result.filter(m=>min(end(m),end(q))-max(m.at,q.at)>.5/SR)
      if(!touched.length||touched.some(m=>m.method!=='phase'||m.asset!==q.asset||m.pitch||
        m.polarity!==q.polarity||m.reverse!==q.reverse||m.nativeOffset!=null&&q.nativeOffset!=null&&m.nativeOffset!==q.nativeOffset))continue
      if(!touched.some(m=>min(end(m),end(q))-max(m.at,q.at)>.16))continue
      const parts=[...touched,q]
      const left=parts.reduce((a,b)=>a.at<=b.at?a:b),right=parts.reduce((a,b)=>end(a)>=end(b)?a:b)
      const at=left.at,duration=end(right)-at
      if(touched.length===1&&duration-touched[0].duration<.015)continue
      const start=first(left),finish=last(right),slope=(finish-start)/duration
      const clock=t=>start+(t-at)*slope
      if(parts.some(m=>max(abs(clock(m.at)-first(m)),abs(clock(end(m))-last(m)))*SR>2.5))continue
      // Never sum overlapping observations or treat a reduced estimate
      // as a new independent source. Retain the weaker measured score.
      const phaseEvidence=min(...parts.map(m=>m.phaseEvidence))
      const joined={...q,anchors:phaseAnchors(touched),at,duration,sourceStart:min(start,finish),sourceEnd:max(start,finish),rate:abs(slope),
        phaseEvidence,score:min(1,phaseEvidence/16),observations:max(...parts.map(m=>m.observations)),
        clip:'scan-'+q.asset+'-'+round(at*SR)}
      result=result.filter(m=>!touched.includes(m)).concat(joined).sort((a,b)=>a.at-b.at)
    }
    return result
  }
  function compare(target,refs,placements,progress=()=>{},scan=null,cache=[],save=null){
    progress(0)
    const ignoredReferences=[],ambiguousReferences=new Set(),unique=new Set(),sources=[]
    const song=active(target.pcm),audio=new Map()
    for(const ref of refs){
      if(!ref?.pcm?.length||ref.id===target.id||sameTake(target,ref)||unique.has(ref.id)){
        if(ref?.id)ignoredReferences.push(ref.id)
        continue
      }
      const pcm=active(ref.pcm)
      if(duplicate(song,pcm)){ignoredReferences.push(ref.id);continue}
      // Equal audio in two differently labelled files is one unresolved
      // attribution, not evidence that two layers are playing together.
      for(const other of sources){
        if(sameTake(ref,other)||duplicate(pcm,audio.get(other))){
          ambiguousReferences.add(ref.id);ambiguousReferences.add(other.id)
        }
      }
      audio.set(ref,pcm)
      sources.push(ref);unique.add(ref.id)
    }
    const distinct=sources.filter(a=>!ambiguousReferences.has(a.id))
    const total=distinct.reduce((n,r)=>n+r.pcm.length,0)
    const windows=placements.filter(({at,duration})=>Number.isFinite(at)&&Number.isFinite(duration)&&
      at>=0&&duration>=.075&&round((at+duration)*SR)<=target.pcm.length)
    const cuts=[]
    if(distinct.length)for(const clip of windows){
      if(clip.duration>4)continue // The full-track pass still covers long placements.
      const pcm=target.pcm.subarray(round(clip.at*SR),round((clip.at+clip.duration)*SR))
      const points=describe(pcm)
      cuts.push({clip,pcm,points:distinctive(points)?points:null,candidates:[]})
    }
    const matches=[],edits=[],checkedReferences=[],placed=new Map()
    const whole=!!scan&&!!distinct.length
    // Reuse measurements of the very same decoded audio. Reconsider
    // duplicates and overlapping candidates every time the set changes.
    const saved=new Map(cache.map(item=>[item.id,item]))
    const grid=whole&&distinct.some(r=>!saved.has(r.id))&&scan.features(target.pcm,t=>progress(.04*t))
    let base=whole ? .04:0
    for(const ref of distinct){
      const portion=ref.pcm.length/total*(whole ? .96:1)
      const priorTake=saved.get(ref.id)
      const tracks=priorTake?.tracks??(whole?scan.match(grid,ref,t=>progress(base+portion*.55*t)):[])
      if(priorTake?.placements){
        placed.set(ref.id,priorTake.placements)
        for(const [i,m] of priorTake.placements)cuts[i].candidates.push(m)
        matches.push(...tracks)
        checkedReferences.push(ref.id)
        base+=portion;progress(min(1,base))
        continue
      }
      const status=t=>progress(min(1,base+portion*(whole ? .55+.45*t:t)))
      let idx
      const found=[]
      for(let i=0;i<cuts.length;i++){
        const cut=cuts[i],{at,duration}=cut.clip
        const prior=tracks.find(m=>m.at<=at+.035&&m.at+m.duration>=at+duration-.035)
        const overlap=tracks.some(m=>min(m.at+m.duration,at+duration)-max(m.at,at)>.04)
        let m=null
        if(cut.points){
          m=fitting(cut,ref,prior)||continuation(cut,ref,found[i-1])
          if(!m&&!overlap){
            idx??=index(ref,()=>{})
            m=search(cut.pcm,cut.points,ref,idx)
          }
        }
        found.push(m&&{...m,at,duration,clip:cut.clip.id})
        status(.96*(i+1)/cuts.length)
      }
      for(let i=cuts.length-1;i>=0;i--){
        const {clip}=cuts[i]
        if(!found[i]||found[i].score<.9){
          const prior=continuation(cuts[i],ref,found[i+1],true)
          if(prior&&(!found[i]||prior.score>found[i].score+.04))
            found[i]={...prior,at:clip.at,duration:clip.duration,clip:clip.id}
        }
        if(found[i])cuts[i].candidates.push(found[i])
      }
      if(save){
        const placements=[]
        for(let i=0;i<found.length;i++)if(found[i])placements.push([i,found[i]])
        placed.set(ref.id,placements)
        save({id:ref.id,tracks,placements})
      }
      matches.push(...tracks)
      checkedReferences.push(ref.id)
      base+=portion
      progress(min(1,base))
    }
    const byId=new Map(distinct.map(a=>[a.id,a]))
    for(const {candidates} of cuts){
      // A single placement may carry independent samples. Never collapse
      // the trace to the loudest one, or auto-select a replacement layer.
      for(const m of candidates){
        const overlaps=matches.filter(t=>min(t.at+t.duration,m.at+m.duration)-max(t.at,m.at)>.04)
        if(!overlaps.some(t=>t.asset===m.asset)){
          // A short, weak waveform fit without phase support is especially
          // prone to a false reversed hit in a layered mix.
          if(whole&&!m.pitch&&m.score<.82&&m.correlation<.74)continue
          if(whole&&m.correlation<.985&&!coherentCut(target.pcm,byId.get(m.asset),m))continue
          matches.push(m)
        }
        if(candidates.length===1&&!overlaps.some(t=>t.asset!==m.asset))edits.push(m)
      }
    }
    const pcm=new Map(distinct.map(a=>[a.id,a.pcm]))
    if(whole&&distinct.length>1&&scan.maskedGrid){
      const measured=matches.slice(),anchors=phaseAnchors(measured)
      let shared
      for(const a of distinct){
        const prior=measured.filter(m=>m.asset===a.id)
        if(prior.length&&!interrupted(prior,anchors))continue
        // Never use a partially measured reference to reduce itself.
        const grid=prior.length?scan.maskedGrid(target.pcm,anchors.filter(m=>m.asset!==a.id),pcm):
          (shared??=scan.maskedGrid(target.pcm,anchors,pcm)||false)
        if(!grid)continue
        const tracks=recoverPhases(prior,scan.maskedMatch(target.pcm,grid,a,()=>{}))
        if(!tracks.length||tracks===prior)continue
        for(const m of prior)matches.splice(matches.indexOf(m),1)
        matches.push(...tracks)
        if(save)save({id:a.id,tracks,placements:placed.get(a.id)||[]})
      }
    }
    const schedule=whole&&distinct.length>1?refineLayers(matches,target.pcm,pcm):matches
    schedule.sort((a,b)=>a.at-b.at||b.duration-a.duration)
    let activeHits=[]
    const verified=whole&&distinct.length>1?schedule.filter(m=>{
      activeHits=activeHits.filter(k=>k.at+k.duration>m.at)
      if(activeHits.some(k=>snifferDSP.explainedByLayer(m,k,target.pcm,pcm)))return false
      activeHits.push(m)
      return true
    }):matches
    progress(1)
    const safeEdits=whole&&distinct.length>1?edits.filter(m=>!verified.some(k=>k.asset!==m.asset&&
      min(k.at+k.duration,m.at+m.duration)-max(k.at,m.at)>.04)):edits
    return {matches:verified,edits:safeEdits,checked:whole?windows.length:cuts.length,
      checkedReferences,ignoredReferences,ambiguousReferences:[...ambiguousReferences],
      scannedSeconds:whole?target.pcm.length/SR:0,truncated:(whole?windows:cuts).length<placements.length&&!!distinct.length}
  }
  // The automatic search must coalesce a second copy before it becomes
  // another reference. Otherwise both copies become ambiguous in the map.
  compare.library=(target,known,placements,scan)=>{
    let grid
    const stored=known.map(a=>({asset:a,pcm:active(a.pcm)}))
    const measured=known.flatMap(a=>phaseAnchors(a.tracks||[])),audio=new Map(known.map(a=>[a.id,a.pcm]))
    let masked
    const shared={features:(pcm,progress)=>grid??=scan.features(pcm,progress),match:(x,ref,progress)=>{
      const tracks=scan.match(x,ref,progress)
      if(!scan.maskedGrid||!measured.length||tracks.length&&!interrupted(tracks,measured))return tracks
      if(masked===undefined)masked=scan.maskedGrid(target.pcm,measured,audio)||null
      return recoverPhases(tracks,scan.maskedMatch(target.pcm,masked,ref,progress))
    }}
    return (ref,progress,allow)=>{
      const pcm=active(ref.pcm)
      if(stored.some(k=>sameTake(k.asset,ref)||duplicate(pcm,k.pcm)))return {state:'duplicate'}
      let take
      const result=compare(target,[ref],placements,progress,shared,[],value=>take=value)
      if(result.ignoredReferences.length)return {state:'duplicate'}
      if(!result.matches.length)return {state:'unmatched'}
      if(!allow)return {state:'overflow'}
      const fresh=phaseAnchors(take?.tracks||[])
      if(fresh.length){
        measured.push(...fresh)
        audio.set(ref.id,ref.pcm)
        masked=undefined
      }
      stored.push({asset:ref,pcm})
      return {state:'matched',take}
    }
  }
  return compare
})()
