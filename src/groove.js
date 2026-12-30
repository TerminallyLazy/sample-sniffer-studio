// Non-destructive performance engine. 44.1 kHz, mono sources, stereo returns.
// One absolute frame clock is shared by the sequencer, playhead and mixdown.
const groove = (() => {
  const hz = 44100, tau = 2 * Math.PI;
  const channels = Object.freeze(['samples','pads','kick','snare','hats','perc','synth']);
  const voices = Object.freeze(['Kick','Snare','Closed hat','Open hat','Clap','Tom','Rim','Cowbell']);
  const drumBus = ['kick','snare','hats','hats','perc','perc','perc','perc'];
  const controls = {
    level:[0,2,1], pan:[-1,1,0], filter:[60,20000,20000], drive:[0,1,0],
    compression:[0,1,0], delay:[0,1,0], reverb:[0,1,0]
  };
  const synthControls = {
    attack:[.001,1,.008], release:[.02,2,.22], cutoff:[60,20000,3200],
    resonance:[0,1,.2], detune:[0,30,7], gate:[.1,4,.8]
  };
  const frame = seconds => Math.round(seconds * hz);
  const bounded = (n,lo,hi,fallback) => Number.isFinite(n) ? Math.min(hi,Math.max(lo,n)) : fallback;
  const choose = (value,options) => options.includes(value) ? value : options[0];
  const list = (n,fn) => Array.from({length:n},(_,i) => fn(i));
  const fields = (limits,fn) => Object.fromEntries(Object.keys(limits).map(k=>[k,fn(k,limits[k])]));
  const steps = (x,lo,hi) => list(16,i => bounded(x?.[i],lo,hi,0));
  const grid = (x,n,lo=0,hi=1) => list(n,i => steps(x?.[i],lo,hi));
  const pair = n => [new Float32Array(n),new Float32Array(n)];

  // Never keep input objects or dynamically merge untrusted project fields.
  function clean(raw,p) {
    const slices=p?.slices || [];
    const byId=new Map(slices.map(s=>[s.id,s]));
    const padMap=list(16,i=>{
      const key=raw?.padMap?.[i] ?? slices[i]?.id;
      return typeof key==='string' && /^[a-zA-Z0-9_-]{1,96}$/.test(key) && (key.length<=32||byId.has(key)) && !Object.hasOwn(Object.prototype,key) && key!=='prototype' ? key : '';
    });
    const padParams=list(16,i=>{
      const pad=raw?.padParams?.[i], slice=byId.get(padMap[i]);
      const maxTrim=slice?Math.max(0,slice.end-slice.start-1/hz):1800;
      const trimStart=bounded(pad?.trimStart,0,maxTrim,0);
      return {pitch:bounded(pad?.pitch,-24,24,0),rate:bounded(pad?.rate,.25,2.5,1),
        reverse:pad?.reverse===true,loop:pad?.loop===true,gain:bounded(pad?.gain,0,2,1),trimStart,
        trimEnd:bounded(pad?.trimEnd,0,maxTrim-trimStart,0)};
    });
    const synth=fields(synthControls,(k,limit)=>bounded(raw?.synth?.[k],...limit));
    synth.wave=choose(raw?.synth?.wave,['saw','square','sine','triangle']);
    const strips={};
    for(const bus of channels) {
      const c=raw?.channels?.[bus];
      const strip=fields(controls,(k,limit)=>bounded(c?.[k],...limit));
      strip.mute=c?.mute===true;
      strip.solo=c?.solo===true;
      strip.auto=fields(controls,(k,[lo,hi])=>list(16,i=>bounded(c?.auto?.[k]?.[i],lo,hi,null)));
      strips[bus]=strip;
    }
    const notes=list(16,i=>{
      const chord=raw?.notes?.[i];
      if(!Array.isArray(chord))return [];
      return [...new Set(chord.slice(0,32).filter(n=>Number.isInteger(n)&&n>=24&&n<=96))].slice(0,12);
    });
    return {enabled:raw?.enabled===true,mono:raw?.mono!==false,kit:choose(raw?.kit,['808','909']),
      swing:bounded(raw?.swing,0,.75,0),drums:grid(raw?.drums,8),pads:grid(raw?.pads,16),
      tune:list(8,i=>bounded(raw?.tune?.[i],-12,12,0)),decay:list(8,i=>bounded(raw?.decay?.[i],.2,2,1)),
      padMap,padParams,padPitch:grid(raw?.padPitch,16,-24,24),notes,synth,channels:strips};
  }
  const create=p=>clean(null,p);
  const hasSequence=g=>!!g&&(g.drums.some(l=>l.some(Boolean))||g.notes.some(l=>l.length)||
    g.pads.some((l,i)=>g.padMap[i]&&l.some(Boolean)));
  function preset(g,name) {
    if(!['empty','pulse','break','acid'].includes(name))throw Error('Unknown sequence preset.');
    g.drums=grid(null,8);g.pads=grid(null,16);g.padPitch=grid(null,16);
    g.notes=list(16,()=>[]);
    g.enabled=name!=='empty';
    g.swing=0;
    if(!g.enabled)return g;
    function row(voice,pattern){
      g.drums[voice]=Array.from(pattern,c=>c==='.'?0:Number(c)/9);
    }
    if(name==='pulse'){
      g.kit='909';
      row(0,'9...8...9...8...');row(2,'..7...7...7..4..');
      row(3,'..............7.');row(4,'....7.......8...');
      row(6,'...3.......5....');
      g.notes[2]=[45,52,60];g.notes[10]=[41,48,57];
      Object.assign(g.synth,{wave:'triangle',gate:2.1,attack:.008,release:.19,cutoff:3500,resonance:.18,detune:7});
    }else if(name==='break'){
      g.kit='808';g.swing=.23;
      row(0,'9.....8..7.6....');row(1,'....9..3....9..4');
      row(2,'6.53..5.7.36..53');row(3,'....6.......5...');
      row(5,'..........4....5');row(6,'..3......3......');
      g.notes[0]=[33];g.notes[6]=[36];g.notes[9]=[31];g.notes[14]=[40];
      Object.assign(g.synth,{wave:'sine',gate:1.7,attack:.004,release:.17,cutoff:800,resonance:.1,detune:7});
    }else{
      g.kit='909';g.swing=.06;
      row(0,'9...8...9...8.5.');row(1,'....6.......7...');
      row(2,'5.63..535.63..53');row(3,'......5.......6.');
      row(7,'...3.......3....');
      [36,48,null,39,36,null,43,48,36,51,null,46,43,null,39,34].forEach((n,i)=>{if(n)g.notes[i]=[n]});
      Object.assign(g.synth,{wave:'saw',gate:.72,attack:.002,release:.07,cutoff:880,resonance:.78,detune:4});
    }
    return g;
  }

  const division=p=>15/bounded(p.bpm,20,400,120);
  const bar=p=>16*division(p);
  function clock(p,g,layered=false,loop=false){
    const stride=loop?frame(bar(p))/16:division(p)*hz;
    const origin=layered?frame(bounded(p.beatOffset,0,2100,0)):0;
    const at=n=>origin+Math.round((n+(n&1?g.swing:0))*stride);
    const index=t=>{
      const even=2*Math.floor((t-origin)/(2*stride));
      if(t>=at(even+2))return even+2;
      return t>=at(even+1)?even+1:even;
    };
    return {at,index,stride};
  }
  const gridClock=(p,layered=false)=>clock(p,{swing:bounded(p.groove?.swing,0,.75,0)},layered);
  const stepTime=(p,n)=>gridClock(p).at(n)/hz;
  const step=(p,t)=>gridClock(p).index(frame(t))&15;
  const songStep=(p,t)=>gridClock(p,true).index(frame(t))&15;

  // Shared one-shots are immutable. Limit memory across preset and dial changes.
  const cache=new Map();
  let used=0;
  function cached(key,build){
    if(cache.has(key))return cache.get(key);
    const pcm=build();
    while(cache.size>0&&(cache.size>=128||used+pcm.length>hz*38)){
      const oldest=cache.keys().next().value;
      used-=cache.get(oldest).length;cache.delete(oldest);
    }
    cache.set(key,pcm);used+=pcm.length;
    return pcm;
  }
  function edge(data,tail=.006){
    const n=Math.min(data.length,frame(tail));
    for(let i=0;i<n;i++)data[data.length-1-i]*=i/n;
    return data;
  }
  // PolyBLEP smooths oscillator discontinuities without a per-note FFT.
  function correction(phase,delta){
    if(phase<delta){const x=phase/delta;return 2*x-x*x-1}
    if(phase>1-delta){const x=(phase-1)/delta;return x*x+2*x+1}
    return 0;
  }
  function wave(type,phase,delta){
    if(type==='sine')return Math.sin(tau*phase);
    if(type==='triangle')return 1-4*Math.abs(phase-.5);
    if(type==='square')return (phase<.5?1:-1)+correction(phase,delta)-correction((phase+.5)%1,delta);
    return 2*phase-1-correction(phase,delta);
  }
  // Topology-preserving state-variable filter. The cutoff and damping can move
  // between steps without retaining the output of a previous preset.
  function lowpass(){
    let a=0,b=0,c=0,z1=0,z2=0;
    return {
      set(cutoff,resonance=0){
        const h=Math.tan(Math.PI*cutoff/hz),k=1.414-1.21*resonance;
        a=1/(1+h*(h+k));b=h*a;c=h*b;
      },
      run(input){
        const x=input-z2,band=a*z1+b*x,low=z2+b*z1+c*x;
        z1=2*band-z1;z2=2*low-z2;
        return low;
      }
    };
  }
  function synthVoice(params,note,gate){
    const key=['s',note,gate,...Object.values(params)].join('/');
    return cached(key,()=>{
      const {wave:type,attack,release,cutoff,resonance,detune}=params;
      const base=440*2**((note-69)/12)/hz;
      const ratio=2**(detune/2400),da=base/ratio,db=base*ratio;
      const voice=new Float32Array(gate+frame(release));
      const rise=frame(attack);
      const filter=lowpass();
      let pa=0,pb=0,env=0;
      for(let i=0;i<voice.length;i++){
        if((i&31)===0)filter.set(Math.min(20000,cutoff*(.55+.95*Math.exp(-i/(.085*hz)))),resonance);
        if(i<gate)env=i<rise?i/rise:.68+.32*Math.exp(-(i-rise)/(.109*hz));
        else env*=1-5/(release*hz);
        const v=.5*(wave(type,pa,da)+wave(type,pb,db));
        const sample=filter.run(v);
        voice[i]=.235*env*Math.tanh(sample*1.25);
        pa+=da;pb+=db;if(pa>=1)pa--;if(pb>=1)pb--;
      }
      return edge(voice,.005);
    });
  }

  // Original synthesized percussion. Oscillator sweeps, noise bands, multiple
  // clap transients and metallic partials are calculated locally, without ROMs.
  function drumVoice(g,v,transpose=0){
    const tune=g.tune[v]+transpose,d=g.decay[v],punch=g.kit==='909';
    const key=['d',g.kit,v,tune,d].join('/');
    return cached(key,()=>{
      const size=(punch?[.61,.33,.105,.61,.38,.5,.09,.29]:[1.12,.36,.132,.84,.4,.62,.102,.41])[v];
      const data=new Float32Array(frame(size*d+.022));
      const pitch=2**(tune/12);
      const sin=x=>Math.sin(tau*x);
      let state=(0x735aa73+v*137+(punch?29:0))|0;
      function random(){
        state^=state<<13;state^=state>>>17;state^=state<<5;
        return state/2147483648;
      }
      const hats=[205.3,304.4,369.6,522.7,540.1,800.0].map(x=>x*pitch/hz);
      // The clap has no oscillator. Tune its noise band by scaling the
      // two one-pole cutoffs, keeping burst spacing and neutral hits intact.
      const retune=v===4&&tune!==0;
      const lowCut=retune?1-(1-.089)**pitch:.089;
      const midCut=retune?1-(1-.38)**pitch:.38;
      let lo=0,mid=0,hi=0,metal=0;
      for(let i=0;i<data.length;i++){
        const t=i/hz,x=t/d,f=t*pitch;
        const noise=random();
        lo+=lowCut*(noise-lo);mid+=midCut*(noise-mid);hi+=.81*(noise-hi);
        const top=noise-mid,body=mid-lo;
        let sample=0;
        switch(v){
          case 0:{
            const root=punch?52:48;
            const sweep=(punch?3.7:2.22)*(1-Math.exp(-t/(punch ? .018:.014)));
            const phase=root*f+pitch*sweep;
            const transient=(punch ? .41:.16)*top*Math.exp(-t/.0028);
            sample=.78*Math.tanh((punch?1.82:1.26)*sin(phase)*Math.exp(-x/(punch ? .128:.242))+transient);
            break;
          }
          case 1:{
            const tone=sin((punch?188:179)*f)+.59*sin((punch?344:323)*f);
            sample=.255*tone*Math.exp(-x/.059)+.96*(punch?hi-lo:.65*top+body)*Math.exp(-x/(punch ? .082:.056));
            break;
          }
          case 2:case 3:{
            let cluster=0;
            for(const dp of hats)cluster+=wave('square',i*dp%1,dp);
            cluster*=.38;
            metal+=.65*(cluster-metal);
            const ring=cluster-metal;
            const decay=v===2?(punch ? .024:.029):(punch ? .124:.182);
            const cymbal=punch?Math.round((top+.21*ring)*64)/64:.37*top+.93*ring;
            sample=(v===2 ? .216:.239)*cymbal*Math.exp(-x/decay);
            break;
          }
          case 4:{
            let bursts=0;
            for(let k=0;k<4;k++){
              const delta=t-k*(punch ? .009:.0107);
              if(delta>=0)bursts+=Math.exp(-delta/(.005*d));
            }
            const tail=Math.exp(-x/(punch ? .093:.078));
            sample=.61*(1.42*body+.3*top)*(.96*bursts+.5*tail);
            break;
          }
          case 5:
            sample=.5*sin(127*f+1.22*pitch*(1-Math.exp(-t/.036)))*Math.exp(-x/.131)
              +.22*body*Math.exp(-t/.009);
            if(punch)sample+=.14*sin(260*f)*Math.exp(-x/.072);
            break;
          case 6:
            sample=(.38*sin(524*f)+.29*sin((punch?1731:1647)*f)+.17*sin(2633*f)+.15*top)*Math.exp(-x/.015);
            break;
          case 7:{
            const a=(punch?550:541)*pitch/hz,b=(punch?813:800)*pitch/hz;
            const clang=wave('square',i*a%1,a)+.82*wave('square',i*b%1,b);
            sample=.186*clang*(.48+.52*Math.exp(-x/.021))*Math.exp(-x/.092);
            break;
          }
        }
        data[i]=sample*Math.min(1,i/12);
      }
      return edge(data);
    });
  }

  function padBounds(p,g,pad,transpose){
    const key=g.padMap[pad];
    const slice=key&&p.slices.find(s=>s.id===key);
    if(!slice)return;
    const params=g.padParams[pad];
    const rate=params.rate*2**((params.pitch+bounded(transpose,-24,24,0))/12);
    const sourceFrames=frame(slice.end-params.trimEnd)-frame(slice.start+params.trimStart);
    return {key,params,rate,sourceFrames,wanted:Math.max(0,Math.round(sourceFrames/rate))};
  }
  function padFrames(p,index,transpose=0){
    return padBounds(p,clean(p.groove,p),index,transpose)?.wanted||0;
  }
  // Meet at the same amplitude on both sides of the wrap. Only blend the
  // seam, retaining the exact period and avoiding a dip every trip round.
  function blendWrap(pcm,rate=1){
    // Sample the join beyond the resampler's 12-frame half-kernel. Its
    // zero extension otherwise produces a transient on every repetition.
    const n=pcm.length,fade=Math.min(Math.floor(n/2),Math.max(frame(.001),Math.ceil(12/rate)));
    const join=(pcm[fade]+pcm[n-1-fade])*.5;
    for(let i=0;i<fade;i++){
      const t=1-i/fade;
      const weight=t*t*(3-2*t);
      pcm[i]+=(join-pcm[i])*weight;
      pcm[n-1-i]+=(join-pcm[n-1-i])*weight;
    }
    return pcm;
  }
  function padVoice(p,g,pad,transpose,maxFrames=Infinity){
    const bounds=padBounds(p,g,pad,transpose);
    if(!bounds?.wanted)return new Float32Array();
    const {key,params,rate,sourceFrames,wanted}=bounds;
    // Crop before resampling. A slow, retriggering pad may need only 20 ms
    // of the original material, even if a full five-minute take was assigned.
    let {trimStart,trimEnd}=params;
    if(wanted>maxFrames){
      const crop=Math.max(0,(sourceFrames-Math.ceil((maxFrames+1)*rate))/hz);
      if(params.reverse)trimStart+=crop;else trimEnd+=crop;
    }
    const cut=snifferDSP.cut([p.target,...p.refs],p.slices,{
      ...params,slice:key,rate,pitch:0,trimStart,trimEnd,fade:params.loop?0:.001
    });
    if(params.loop&&wanted<=maxFrames)return blendWrap(cut,rate);
    return cut.length<=maxFrames?cut:edge(cut.subarray(0,maxFrames),.001);
  }

  // Mono pads and sampler keys share one choke group. In poly mode each
  // pad only retriggers itself. Hats, other drums and synths remain separate.
  function patternLane(p,g,timing,bus,write){
    if(bus==='synth'){
      const gate=Math.round(g.synth.gate*timing.stride);
      for(let s=0;s<16;s++){
        const chord=g.notes[s];
        for(const n of chord)write(s,synthVoice(g.synth,n,gate),1/Math.sqrt(chord.length));
      }
      return;
    }
    if(bus==='pads'){
      const assigned=g.padMap.map(key=>key&&p.slices.some(s=>s.id===key));
      // Concurrent legacy hits have no timestamp within a step. The last
      // assigned pad wins, matching a sequence played in ascending order.
      const winner=list(16,s=>g.pads.findLastIndex((row,i)=>assigned[i]&&row[s]));
      for(let pad=0;pad<16;pad++){
        if(!assigned[pad])continue;
        const offsets=g.padPitch[pad];
        const hits=g.pads[pad];
        const bank=new Map();
        for(let s=0;s<16;s++){
          if(!hits[s]||g.mono&&winner[s]!==pad)continue;
          const delta=offsets[s];
          if(!bank.has(delta))bank.set(delta,padVoice(p,g,pad,delta,Math.ceil(16*timing.stride)+1));
          let next=s+1;
          while(g.mono?winner[next&15]===-1:!hits[next&15])next++;
          write(s,bank.get(delta),hits[s],next-s,g.padParams[pad].loop);
        }
      }
      return;
    }
    for(let v=0;v<voices.length;v++){
      if(drumBus[v]!==bus||!g.drums[v].some(Boolean))continue;
      const voice=drumVoice(g,v);
      for(let s=0;s<16;s++){
        const velocity=g.drums[v][s];
        if(!velocity||(v===3&&g.drums[2][s]))continue;
        let span=0;
        if(bus==='hats'){
          span=1;
          while(!g.drums[2][(s+span)&15]&&!g.drums[3][(s+span)&15])span++;
        }
        write(s,voice,velocity,span);
      }
    }
  }
  function placeStep(buffer,first,timing,s,source,velocity,span=0,loop=false){
    const barFrames=timing.stride*16;
    const earliest=Math.floor((first-(loop?barFrames:source.length)-timing.at(s)-1)/barFrames)+1;
    for(let n=s+16*Math.max(0,earliest);;n+=16){
      const at=timing.at(n),offset=at-first;
      if(offset>=buffer.length)return;
      let last=loop?Infinity:source.length;
      if(span)last=Math.min(last,timing.at(n+span)-at);
      const stop=Math.min(last,buffer.length-offset);
      const fade=loop||last<source.length?Math.min(last,64):0;
      const full=Math.min(stop,last-fade);
      let i=Math.max(0,-offset);
      if(loop){
        for(;i<stop;i++){
          const envelope=Math.min(1,i/64,(last-1-i)/fade);
          buffer[offset+i]+=velocity*source[i%source.length]*envelope;
        }
        continue;
      }
      for(;i<full;i++)buffer[offset+i]+=velocity*source[i];
      for(;i<stop;i++)buffer[offset+i]+=velocity*source[i]*(last-1-i)/fade;
    }
  }

  // Four damped delay lines with an orthogonal feedback matrix and distinct
  // stereo pickups. Each render owns its delay memory, including for stems.
  function room(){
    const a=new Float32Array(1493),b=new Float32Array(2111);
    const c=new Float32Array(1747),d=new Float32Array(2593);
    let i=0,j=0,k=0,l=0,x=0,y=0,z=0,w=0;
    return {
      left:0,right:0,
      run(input){
        x+=.55*(a[i]-x);y+=.55*(b[j]-y);z+=.55*(c[k]-z);w+=.55*(d[l]-w);
        a[i]=input+.376*(x+y+z+w);
        b[j]=input+.376*(x-y+z-w);
        c[k]=-input+.376*(x+y-z-w);
        d[l]=input+.376*(x-y-z+w);
        if(++i===a.length)i=0;if(++j===b.length)j=0;
        if(++k===c.length)k=0;if(++l===d.length)l=0;
        this.left=(x-z+.3*y)*.31;this.right=(y+w-.3*z)*.31;
      }
    };
  }
  function echo(timing){
    const taps=new Float32Array(Math.round(timing.stride*3));
    let i=0,held=0;
    return input=>{
      const v=taps[i];
      held+=.72*(v-held);
      taps[i]=input+.34*held;
      if(++i===taps.length)i=0;
      return held*.69;
    };
  }
  const has=(c,k)=>c[k]>0||c.auto[k].some(v=>v>0);
  function history(c,timing){
    if(has(c,'delay'))return Math.max(frame(2),Math.round(timing.stride*3)*12);
    if(has(c,'reverb'))return frame(2);
    if(has(c,'compression')||c.filter!==20000||c.auto.filter.some(v=>v!==null))return frame(1);
    return 0;
  }
  // Post-fader channel taps are measured before summing or master clipping.
  // Use a 50 Hz frame index relative to this exact render, ignoring FX pre-roll.
  const meterFrames=882;
  function measure(peaks,i,left,right){
    const bin=Math.floor(i/meterFrames);
    const l=Math.abs(left),r=Math.abs(right);
    peaks.energy[bin]+=(left*left+right*right)/(2*meterFrames);
    if(l>peaks[0][bin])peaks[0][bin]=l;
    if(r>peaks[1][bin])peaks[1][bin]=r;
  }
  function mixChannel(input,first,skip,out,c,timing,useAuto=true,peaks=null){
    const [left,right]=out;
    const automated=useAuto&&Object.values(c.auto).some(steps=>steps.some(n=>n!==null));
    const delay=(useAuto?has(c,'delay'):c.delay>0)&&echo(timing);
    const verb=(useAuto?has(c,'reverb'):c.reverb>0)&&room();
    const lp=lowpass();
    let envelope=0;
    for(let i=0;i<input.length;){
      const tick=timing.index(first+i);
      const end=automated?Math.min(input.length,timing.at(tick+1)-first):input.length;
      const settings=automated&&tick>=0?fields(controls,k=>c.auto[k][tick&15]??c[k]):c;
      const {level,pan,drive,filter,compression}=settings;
      const l=level*(pan===1?0:pan>0?Math.cos(pan*tau/4):1);
      const r=level*(pan===-1?0:pan<0?Math.cos(pan*tau/4):1);
      if(filter>=20000&&!drive&&!compression&&!delay&&!verb){
        if(i<skip)i=Math.min(skip,end);
        for(;i<end;i++){
          const x=input[i]*l,y=input[i]*r;
          left[i-skip]+=x;right[i-skip]+=y;
          if(peaks)measure(peaks,i-skip,x,y);
        }
        continue;
      }
      lp.set(filter);
      const norm=drive?1/Math.tanh(1+6*drive):1;
      const threshold=.62-.5*compression;
      for(;i<end;i++){
        let v=input[i];
        if(drive)v=v*(1-drive)+drive*Math.tanh((1+6*drive)*v)*norm;
        if(filter<20000)v=lp.run(v);
        if(compression){
          const mag=Math.abs(v);
          envelope+=(mag-envelope)*(mag>envelope ? .0058:.00028);
          if(envelope>threshold)v*=1-(1-threshold/envelope)*(.5+.44*compression);
        }
        const repeats=delay?delay(v)*settings.delay:0;
        if(verb)verb.run(v);
        if(i<skip)continue;
        const a=v+repeats;
        const x=(a+(verb?verb.left*settings.reverb:0))*l;
        const y=(a+(verb?verb.right*settings.reverb:0))*r;
        left[i-skip]+=x;right[i-skip]+=y;
        if(peaks)measure(peaks,i-skip,x,y);
      }
    }
  }

  function audible(g,bus){
    return !g.channels[bus].mute&&(g.channels[bus].solo||!channels.some(k=>g.channels[k].solo));
  }
  function ceiling(lane){
    for(let i=0;i<lane.length;i++){
      if(lane[i]>1)lane[i]=1;
      else if(lane[i]<-1)lane[i]=-1;
    }
  }
  function limit(out){
    ceiling(out[0]);ceiling(out[1]);
    return out;
  }
  function hit(p,kind,index,velocity=1,transpose=0,seconds=.35){
    const g=clean(p.groove,p);
    const timing=clock(p,g);
    const amount=bounded(velocity,0,1,1);
    const delta=bounded(transpose,-24,24,0);
    if(!Number.isInteger(index)||!amount)return pair(0);
    let bus,pcm;
    if(kind==='drum'&&index>=0&&index<8){
      bus=drumBus[index];pcm=drumVoice(g,index,delta);
    }else if(kind==='pad'&&index>=0&&index<16){
      bus='pads';pcm=padVoice(p,g,index,delta);
    }else if(kind==='synth'&&index>=24&&index<=96){
      bus='synth';pcm=synthVoice(g.synth,bounded(index+delta,24,96,index),frame(bounded(seconds,.01,8,.35)));
    }else return pair(0);
    if(!pcm.length||!audible(g,bus))return pair(0);
    const c=g.channels[bus];
    // The centered, dry path is common when finger-drumming. Reuse a pad's
    // private cut, but always copy the cached synth and drum voices first.
    if(!c.pan&&!c.delay&&!c.reverb&&!c.drive&&!c.compression&&c.filter===20000){
      const left=kind==='pad'?pcm:pcm.slice();
      const gain=amount*c.level;
      if(gain!==1)for(let i=0;i<left.length;i++)left[i]*=gain;
      ceiling(left);
      return [left,left.slice()];
    }
    // Feed the effects a cyclic history, then return just one period. A
    // one-shot renders its release instead of playing that release on repeat.
    const loop=kind==='pad'&&g.padParams[index].loop;
    const skip=loop?history(c,timing):0;
    const tail=loop?0:Math.max(c.delay>0?Math.round(timing.stride*3)*5:0,c.reverb>0?frame(1.55):0);
    const input=tail||skip||amount!==1?new Float32Array(skip+pcm.length+tail):pcm;
    if(input!==pcm){
      const start=(pcm.length-skip%pcm.length)%pcm.length;
      for(let i=0;i<skip;i++)input[i]=pcm[(i+start)%pcm.length]*amount;
      for(let i=0;i<pcm.length;i++)input[skip+i]=pcm[i]*amount;
    }
    const out=pair(pcm.length+tail);
    mixChannel(input,-skip,skip,out,c,timing,false);
    return limit(out);
  }

  // Every lane is summed separately into the same stereo bus. Processing a
  // partial range includes earlier decays, release envelopes and delay taps.
  function render(p,start=0,end=bar(p),patternOnly=false,onlyChannel='',loop=false,meter=null){
    const first=frame(start),last=frame(end);
    if(!Number.isFinite(first)||!Number.isFinite(last)||first<0||last<first||last>frame(2100))throw Error('Choose a valid mix range.');
    if(onlyChannel&&!channels.includes(onlyChannel))throw Error('Unknown mixer channel.');
    const g=clean(p.groove,p),timing=clock(p,g,!patternOnly,loop);
    const sequencer=(g.enabled||patternOnly)&&hasSequence(g);
    const out=pair(last-first);
    let scratch;
    for(const bus of channels){
      const peaks=meter?(meter[bus]=pair(Math.ceil((last-first)/meterFrames))):null;
      if(peaks)peaks.energy=new Float32Array(peaks[0].length);
      if(onlyChannel&&bus!==onlyChannel||!audible(g,bus))continue;
      if(bus==='samples'?patternOnly||!p.clips.length:!sequencer)continue;
      const c=g.channels[bus],skip=Math.min(first,history(c,timing)),from=first-skip;
      if(bus==='samples'){
        const clips=snifferDSP.mix([p.target,...p.refs],p.slices,p.clips,from/hz,last/hz);
        mixChannel(clips,from,skip,out,c,timing,true,peaks);
      }else{
        let mono;
        patternLane(p,g,timing,bus,(s,voice,velocity,span,loopPad)=>{
          if(!voice.length)return;
          if(!mono){
            if(!scratch||scratch.length<last-from)scratch=new Float32Array(last-from);
            else scratch.fill(0,0,last-from);
            mono=scratch.subarray(0,last-from);
          }
          placeStep(mono,from,timing,s,voice,velocity,span,loopPad);
        });
        if(mono)mixChannel(mono,from,skip,out,c,timing,true,peaks);
      }
    }
    return limit(out);
  }
  // A repeating buffer must have a whole number of frames. Lock its clock to
  // that length and pick up any releases, echoes and reverb from prior bars.
  // render() skips the silent history and allocates just this bar plus FX state.
  function cycle(p,onlyChannel='',meter=null){
    const length=frame(bar(p));
    const first=(Math.ceil(frame(8)/length)+4)*length;
    return render(p,first/hz,(first+length)/hz,true,onlyChannel,true,meter);
  }
  function mono([l,r]){
    const out=new Float32Array(l.length);
    for(let i=0;i<out.length;i++)out[i]=(l[i]+r[i])*.5;
    return out;
  }
  function wav([left,right]){
    if(left.length!==right.length)throw Error('Unequal stereo channel lengths.');
    const size=left.length*4;
    const buffer=new ArrayBuffer(44+size),view=new DataView(buffer);
    function tag(offset,str){for(let i=0;i<4;i++)view.setUint8(offset+i,str.charCodeAt(i))}
    tag(0,'RIFF');view.setUint32(4,size+36,true);tag(8,'WAVE');tag(12,'fmt ');
    view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,2,true);
    view.setUint32(24,hz,true);view.setUint32(28,hz*4,true);view.setUint16(32,4,true);view.setUint16(34,16,true);
    tag(36,'data');view.setUint32(40,size,true);
    const int16=x=>Math.round(Math.max(-1,Math.min(x,1))*(x<0?32768:32767));
    for(let i=0;i<left.length;i++){
      view.setInt16(44+4*i,int16(left[i]),true);view.setInt16(46+4*i,int16(right[i]),true);
    }
    return buffer;
  }
  return Object.freeze({channels,voices,create,clean,preset,render,cycle,hit,padFrames,blendWrap,mono,wav,bar,stepTime,step,songStep,hasSequence});
})();
