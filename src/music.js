// One dominant pulse (45–220 BPM) and major/minor key on the studio's
// 44.1 kHz mono clock. Confidence measures separation and consistency.
// Tempo changes, subdivisions and relative keys can admit several readings.
// beatOffset is the phase in seconds, not a bar or downbeat prediction.
const musical = (() => {
  const sr = 44100, tau = 2 * Math.PI, fps = 200
  const {abs, min, max, round, sqrt, log2, exp, floor} = Math
  const unit = x => min(1, max(0, x))
  const mod = (x,n) => x - n * floor(x/n)
  const wrap = (x,n) => x - n * round(x/n)
  const decimal = x => round(x * 100) / 100
  const median = a => {
    const s = a.slice().sort((x,y) => x-y), n = s.length
    return (s[(n - 1) >> 1] + s[n >> 1]) / 2
  }

  // Reject switch bounce. A gap over two seconds starts a fresh count.
  function tap(stamps) {
    let last, intervals = []
    for (const t of stamps) {
      if (!Number.isFinite(t)) continue
      const delta = t - last
      if (delta < 130) continue
      if (delta > 2000) intervals.length = 0
      else if (delta >= 130) intervals.push(delta)
      last = t
    }
    if (!intervals.length) return null
    const recent = intervals.slice(-12), typical = median(recent)
    let sum = 0, count = 0
    for (const d of recent) {
      const n = round(d/typical)
      if ((n === 1 || n === 2) && abs(d/n - typical) < .2 * typical) {
        sum += d
        count += n
      }
    }
    return count ? decimal(60000 * count / sum) : null
  }

  // Real input FFT with a reusable scratch area and centered Hann taper.
  function transform(size) {
    const win = new Float64Array(size), rev = new Uint16Array(size)
    const real = new Float64Array(size), imag = new Float64Array(size)
    const cos = new Float64Array(size/2), sin = new Float64Array(size/2)
    const out = new Float64Array(size/2)
    for (let i = 0; i < size; i++) {
      win[i] = .5 - .5 * Math.cos(tau * i/size)
      rev[i] = (rev[i >> 1] >> 1) | ((i & 1) * (size >> 1))
      if (i < size/2) {
        cos[i] = Math.cos(tau * i/size)
        sin[i] = -Math.sin(tau * i/size)
      }
    }
    return (pcm, center) => {
      let j = center - size/2
      for (let i = 0; i < size; i++,j++) {
        real[rev[i]] = j >= 0 && j < pcm.length ? pcm[j] * win[i] : 0
        imag[i] = 0
      }
      for (let w = 1, step = size/2; w < size; w *= 2, step >>= 1) {
        for (let b = 0; b < size; b += 2*w) {
          for (let i = b, k = 0; i < b+w; i++, k += step) {
            const j = i+w
            const x = real[j]*cos[k] - imag[j]*sin[k]
            const y = real[j]*sin[k] + imag[j]*cos[k]
            real[j] = real[i] - x
            imag[j] = imag[i] - y
            real[i] += x
            imag[i] += y
          }
        }
      }
      for (let i = 0; i < out.length; i++) out[i] = sqrt(real[i]**2 + imag[i]**2)
      return out
    }
  }
  const quick = transform(256), precise = transform(2048)

  // Sample the full duration for active regions, then analyze at most two
  // minutes of distributed audio. Keep the original time offset per window.
  function sections(pcm) {
    const width = 15 * sr, count = Math.ceil(pcm.length/width)
    let peak = 0
    const blocks = []
    for (let i = 0; i < count; i++) {
      const from = i * width, to = min(from + width, pcm.length)
      let power = 0
      for (let k = from; k < to; k++) {
        const sample = pcm[k] || 0
        power += sample * sample
      }
      const rms = sqrt(power / (to-from))
      peak = max(rms,peak)
      blocks.push({from, to, rms})
    }
    const active = blocks.filter(b => b.rms >= max(peak*.025, .000005) && b.to-b.from >= .4*sr)
    if (active.length <= 8) return active
    return Array.from({length:8}, (_,i) => active[floor((i+.5)*active.length/8)])
  }
  function decimate(pcm, block) {
    const x = new Float32Array(floor((block.to-block.from)/4))
    const gain = .02 / block.rms
    for (let i=0, k=block.from; i<x.length; i++,k+=4)
      x[i] = (pcm[k]+pcm[k+1]+pcm[k+2]+pcm[k+3]) * gain || 0
    return x
  }

  // Positive spectral changes, weighted toward the low/mid bands. A local
  // baseline keeps sustained tones and unchanging broadband noise out.
  function onsets(x, offset) {
    const n = Math.ceil(x.length * 4 * fps/sr)
    const prev = new Float64Array(128), flux = new Float32Array(n)
    prev.fill(sqrt(.005))
    let highest = 0, attacks = 0
    for (let i=0; i<n; i++) {
      const mag = quick(x, round(i*sr/(4*fps)))
      let change = 0, level = 0
      for (let j=1; j<122; j++) {
        const a = sqrt(mag[j] + .005)
        change += max(0, a-prev[j]) / sqrt(j+1)
        level += (a-sqrt(.005))/sqrt(j+1)
        prev[j] = a
      }
      flux[i] = change
      if (i>2 && i<n-3) {
        highest = max(change,highest)
        if (change > .22 * level && change > .025) attacks++
      }
    }
    if (attacks < 3) return []
    const peaks = []
    for (let i=offset ? 3 : 0; i<n-3; i++) {
      if (flux[i] < highest*.065 || flux[i] <= 1e-6) continue
      let sum = 0, maximum = true
      const lo = max(i-12,0), hi = min(n,i+13)
      for (let k=lo; k<hi; k++) {
        if (abs(k-i) <= 6 && (flux[k] > flux[i] || flux[k] === flux[i] && k<i)) maximum = false
        sum += flux[k]
      }
      const weight = flux[i] - 1.35 * sum/(hi-lo)
      if (!maximum || weight < highest*.045) continue
      const a = flux[i-1] || 0, b = flux[i+1] || 0
      const sub = .5 * (a-b)/(a+b-2*flux[i] || 1)
      const t = i === 0 ? 0 : i + sub + .74
      peaks.push({time:offset*fps+t, weight:min(weight/(highest||1),1.1)**1.3})
    }
    return peaks
  }

  // Estimate a metrical pulse by pooling inter-onset intervals up to eight
  // seconds. Candidate beats must also explain the timing of actual accents.
  function rhythm(parts) {
    const empty = {bpm:null, tempoConfidence:0, beatOffset:0, other:[]}
    const peaks = parts.flat()
    if (peaks.length < 4) return empty
    const bins = new Float32Array(fps*8+1)
    let total = 0
    for (const events of parts) {
      for (let i=0; i<events.length; i++) {
        const a=events[i]
        total+=a.weight
        for (let j=i+1; j<events.length; j++) {
          const b=events[j], gap=b.time-a.time
          if (gap > bins.length-1) break
          const k=floor(gap), weight=a.weight*b.weight
          bins[k]+=weight*(1-gap+k)
          if (k+1<bins.length) bins[k+1]+=weight*(gap-k)
        }
      }
    }
    const smooth = bins.map((_,i) => {
      let result=0
      for (let k=max(0,i-10); k<=min(bins.length-1,i+10); k++)
        result += bins[k] * exp(-((k-i)**2)/15)
      return result
    })
    const value = lag => {
      const k=floor(lag)
      return smooth[k]*(1-lag+k) + (smooth[k+1]||0)*(lag-k)
    }
    const scores = []
    let maxScore=0
    for (let t=450; t<=2200; t++) {
      const bpm=t/10, period=60*fps/bpm
      let score=0
      for(let j=1;j<=8 && j*period<bins.length;j++) {
        const support = value(j*period)
        score += support * (j===1?1.35:j===2?1.08:j===4?.96:.65)
      }
      maxScore=max(maxScore,score)
      scores.push({bpm,period,score})
    }
    if (!maxScore) return empty
    const candidates=[]
    for (let i=0; i<scores.length; i++) {
      const s=scores[i]
      if (s.score>maxScore*.24 && s.score>(scores[i-1]?.score||0) && s.score>=(scores[i+1]?.score||0))
        candidates.push(s)
    }
    function phase(events,period) {
      const votes = new Float64Array(Math.ceil(period))
      for (const e of events) {
        const t=mod(e.time,period)
        for(let j=round(t)-6;j<=round(t)+6;j++) {
          const bin=round(mod(j,period))%votes.length
          votes[bin]+=e.weight*exp(-((t-j)**2)/18)
        }
      }
      let best=0
      for(let i=1;i<votes.length;i++) if(votes[i]>votes[best])best=i
      return best
    }
    function rate(item) {
      let period=item.period
      const strength=item.score/maxScore
      let coverage=0, off=0, accuracy=0, count=0, hit=0
      // Refit using local beat numbers, avoiding accumulated drift across
      // a tempo change, a pause or a cut between sections.
      let xy=0,xx=0
      for (const events of parts) {
        if(events.length<3)continue
        const anchor=phase(events,period)
        let w=0,x=0,y=0,x2=0,s=0,first=Infinity,last=-Infinity
        for(const e of events) {
          const beat=round((e.time-anchor)/period)
          const error=abs(e.time-anchor-beat*period)
          const support=exp(-error*error/46)
          const v=e.weight*support
          coverage+=v
          off+=e.weight*exp(-((error-period/2)**2)/46)
          if(error>min(period*.15,8))continue
          first=min(first,beat);last=max(last,beat)
          hit++
          accuracy+=support
          w+=v; x+=v*beat; y+=v*e.time; s+=v*beat*e.time; x2+=v*beat*beat
        }
        if(last>first) {
          count+=last-first+1
          xy+=s-x*y/w
          xx+=x2-x*x/w
        }
      }
      if(xx>0&&abs(xy/xx-period)<period*.025)period=xy/xx
      const occupancy = unit(accuracy/max(count,1))
      const bpm=60*fps/period
      const meter=exp(-.45*log2(bpm/116)**2)
      const emphasis=coverage/total
      const score=(.58*strength+.42*emphasis+.32*off/total)*(.25+.75*occupancy)*(.73+.27*meter)
      return {bpm,period,score,occupancy,emphasis,hit}
    }
    const list=candidates.sort((a,b)=>b.score-a.score).slice(0,18).map(rate).sort((a,b)=>b.score-a.score)
    const best=list[0]
    if(!best||best.hit<4||best.occupancy<.36||best.emphasis<.10)return empty
    let {period,bpm}=best
    const next=list.filter(s=>abs(s.bpm-bpm)>bpm*.035)
    const margin=1-(next[0]?.score||0)/best.score
    const confidence=unit((.45*best.occupancy+.3*min(1,best.emphasis*2)+.25*unit(margin*4))*min(1,.43+.048*best.hit))
    if(confidence<.36)return empty
    // Snap sub-resolution differences to exact integer clocks. For long
    // performances retain fractions so a loop does not walk out of time.
    const span=(peaks.at(-1).time-peaks[0].time)/fps
    if(abs(bpm-round(bpm))<min(.45,2.5/span))bpm=round(bpm)
    bpm=decimal(bpm)
    period=60*fps/bpm
    let anchor=phase(peaks,period), drift=0, mass=0
    for (const e of peaks) {
      const d=wrap(e.time-anchor,period), weight=e.weight*exp(-d*d/48)
      mass+=weight;drift+=weight*d
    }
    anchor=wrap(anchor+drift/(mass||1),period)
    if(abs(anchor)<2.5)anchor=0
    const other=[]
    for(const v of [...next.filter(s=>s.score>best.score*.48).map(s=>s.bpm),bpm/2,bpm*2]) {
      if(other.length===2)break
      if(v>=40&&v<=240&&!other.some(x=>abs(x-v)<v*.04))other.push(decimal(v))
    }
    return {bpm,beatOffset:mod(anchor,period)/fps,tempoConfidence:decimal(confidence),other}
  }

  // Tonal input is downsampled once more. Quadratic interpolation in log
  // magnitude refines peak frequencies below the 2.69 Hz FFT resolution.
  function tonalFrames(x) {
    const y=new Float32Array(x.length >> 1)
    for(let i=1,j=2;i<y.length-1;i++,j+=2)
      y[i]=(x[j-1]+3*x[j]+3*x[j+1]+x[j+2])/8
    const frames=[]
    for(let center=600;center<y.length-350;center+=600) {
      const mag=precise(y,center)
      let peak=0, power=0
      for(let j=18;j<650;j++){peak=max(peak,mag[j]);power+=mag[j]*mag[j]}
      if(peak<.006||peak*peak<power*.035)continue
      const notes=[]
      for(let j=18;j<650;j++) {
        const m=mag[j]
        if (m<peak*.09||mag[j-1]>=m||mag[j+1]>m)continue
        const a=Math.log((mag[j-1]+1e-10)/m), b=Math.log((mag[j+1]+1e-10)/m)
        const partial=j+.5*(a-b)/(a+b)
        const midi=69+12*log2(partial*sr/(8*2048*440))
        // Reduce harmonics that would otherwise vote for non-chord notes.
        let harmonic=0
        for(const k of [2,3,4,5,6])if(partial/k>=18)
          harmonic=max(harmonic,mag[round(partial/k)]/m*(k===2?.28:.68))
        const strength=sqrt(m/peak)/(1+harmonic*harmonic)*(midi<36?.6:1)
        notes.push({pitch:midi,strength})
      }
      if (notes.length)frames.push(notes)
    }
    return frames
  }

  // Evaluate both modes for all tonic pitches. A pitch histogram alone is
  // ambiguous between relative keys. Include bass, dominant and local chord
  // evidence, and preserve alternatives for the producer.
  function tonality(frames) {
    const empty={key:null,keyConfidence:0,other:[]}
    if(frames.length<4)return empty
    let x=0,y=0,total=0
    for(const notes of frames)for(const note of notes){
      x+=note.strength*Math.cos(tau*note.pitch)
      y+=note.strength*Math.sin(tau*note.pitch)
      total+=note.strength
    }
    const coherence=Math.hypot(x,y)/total
    if(coherence<.28)return empty
    const tuning=Math.atan2(y,x)/tau
    const chroma=new Float64Array(12),roots=new Float64Array(24)
    let chords=0
    const sequence=[]
    for(const notes of frames){
      const c=new Float64Array(12)
      let amount=0,base=-1
      for(const {pitch,strength} of notes){
        const note=round(pitch-tuning)
        const v=strength*exp(-7*(pitch-tuning-note)**2)
        const pc=mod(note,12)
        if(v>.38&&base===-1)base=pc
        c[pc]+=v;amount+=v
      }
      if(amount<.12)continue
      const scale=max(1.5,amount)
      for(let i=0;i<12;i++)chroma[i]+=c[i]/scale
      let first=0,second=0,winning=-1
      for(let t=0;t<24;t++) {
        const root=t%12, third=(t+(t<12?4:3))%12, fifth=(t+7)%12
        if(c[root]<.15||c[third]<.12||c[fifth]<.10)continue
        const score=(c[root]*1.2+c[third]+c[fifth]*.9)/amount+(base===root?.21:0)
        if(score>first){second=first;first=score;winning=t}
        else second=max(score,second)
      }
      if(winning>=0&&first>.7&&first-second>.045) {
        roots[winning]+=first
        chords+=first
        const tail=sequence.at(-1)
        if(tail?.key===winning)tail.count++
        else sequence.push({key:winning,count:1})
      }
    }
    const density=chroma.reduce((a,b)=>a+b,0)
    const levels=Array.from(chroma).sort((a,b)=>b-a)
    if(density<2||levels[2]/density<.045||levels[0]/density<.112)return empty
    const major=[6.35,2.23,3.48,2.33,4.38,4.09,2.52,5.19,2.39,3.66,2.29,2.88]
    const minor=[6.33,2.68,3.52,5.38,2.60,3.53,2.54,4.75,3.98,2.69,3.34,3.17]
    const majors=['C','D♭','D','E♭','E','F','F♯','G','A♭','A','B♭','B']
    const minors=['C','C♯','D','D♯','E','F','F♯','G','G♯','A','B♭','B']
    // A repeated tonic at the start of a progression helps distinguish
    // rotations of the same chord loop in relative major and minor keys.
    const progression=sequence.filter(group=>group.count>=2)
    const opening=progression[0]?.key
    const repeats=frames.length>=45&&progression.slice(2).some(group=>group.key===opening)
    const ranking=[]
    for(let t=0;t<24;t++){
      const mode=t<12?major:minor, mean=mode.reduce((a,b)=>a+b)/12
      let xy=0,xx=0,yy=0
      for(let j=0;j<12;j++){
        const a=mode[j]-mean,b=chroma[(t+j)%12]-density/12
        xy+=a*b;xx+=a*a;yy+=b*b
      }
      const correlation=xy/sqrt(xx*yy+1e-12)
      const strength=(roots[t]+.36*roots[(t+7)%12]+.28*roots[(t+5)%12+(t<12?0:12)]+
        (t>=12?.21*roots[(t+7)%12+12]:0))/max(chords,frames.length*.15)
      const score=correlation+.43*strength+(t===opening&&repeats?.24:0)
      const name=t<12?majors[t]+' major':minors[t-12]+' minor'
      ranking.push({name,score,correlation})
    }
    ranking.sort((a,b)=>b.score-a.score)
    const best=ranking[0],gap=best.score-ranking[1].score
    if(best.correlation<.42)return empty
    const confidence=unit(.4*best.correlation+.3*coherence+.3*unit(gap/.38))*
      min(1,.38+frames.length/52)*(.5+.5*unit(gap/.14))
    return {key:best.name,keyConfidence:decimal(confidence),other:ranking.slice(1,3).map(s=>s.name)}
  }
  function analyze(pcm) {
    const parts=[], frames=[]
    if(pcm?.length>=.4*sr)for (const section of sections(pcm)) {
      const x=decimate(pcm,section)
      parts.push(onsets(x,section.from/sr))
      frames.push(...tonalFrames(x))
    }
    const pulse=rhythm(parts), key=tonality(frames)
    return {bpm:pulse.bpm,beatOffset:pulse.beatOffset,key:key.key,
      tempoConfidence:pulse.tempoConfidence,keyConfidence:key.keyConfidence,
      alternatives:{bpm:pulse.other,key:key.other}}
  }
  return {analyze,tap}
})()
