// All source and arrangement intervals are half-open and use a 44,100 Hz clock.
// Render in this order: trim, reverse, resample, restore independent pitch
// duration, apply gain/fades, then mix. Audition and export use the same cuts.
const snifferDSP = (() => {
  const hz = 44100;
  const frame = seconds => Math.round(seconds * hz);

  function bounds(slice, clip) {
    const from = frame(slice.start + Math.max(0, clip.trimStart || 0));
    const to = frame(slice.end - Math.max(0, clip.trimEnd || 0));
    const rate = clip.rate ?? 1;
    if (!Number.isFinite(rate) || rate <= 0) throw new Error('Invalid playback speed');
    return { from, to, rate, size: Math.max(0, Math.round((to - from) / rate)) };
  }

  function duration(slices, clip) {
    const slice = slices.find(s => s.id === clip.slice);
    return slice ? bounds(slice, clip).size / hz : 0;
  }

  // Fractional-delay filters. Tighten the cutoff for faster playback so
  // frequencies above the new Nyquist limit don't fold into the audible band.
  const kernels = new Map();
  const phases = 256, taps = 24;
  function kernel(speed) {
    const cutoff = Math.min(1, 1 / speed);
    if (kernels.has(cutoff)) return kernels.get(cutoff);
    const table = new Float32Array((phases + 1) * taps);
    for (let p = 0; p <= phases; p++) {
      const base = p * taps;
      let sum = 0;
      for (let j = 0; j < taps; j++) {
        const dx = j - (taps / 2 - 1) - p / phases;
        const q = Math.PI * dx;
        const a = 2 * q / taps;
        const window = 0.42 + 0.5 * Math.cos(a) + 0.08 * Math.cos(2 * a);
        const value = window * (q === 0 ? cutoff : Math.sin(q * cutoff) / q);
        table[base + j] = value;
        sum += value;
      }
      for (let j = 0; j < taps; j++) table[base + j] /= sum;
    }
    if (kernels.size >= 12) kernels.delete(kernels.keys().next().value);
    kernels.set(cutoff, table);
    return table;
  }

  function resample(input, speed) {
    if (speed === 1) return input;
    const out = new Float32Array(Math.max(1, Math.round(input.length / speed)));
    const table = kernel(speed);
    for (let i = 0; i < out.length; i++) {
      const x = i * speed, floor = Math.floor(x);
      const base = Math.round((x - floor) * phases) * taps;
      const left = floor - (taps / 2 - 1);
      const end = Math.min(taps, input.length - left);
      let sum = 0;
      for (let j = Math.max(0, -left); j < end; j++) sum += input[left + j] * table[base + j];
      out[i] = sum;
    }
    return out;
  }

  // WSOLA: align each grain's leading edge with the preceding grain's
  // tail. Coarse normalized correlation then single-frame refinement.
  function align(input, out, dest, ideal, overlap, radius, last) {
    const low = Math.max(0, ideal - radius);
    const high = Math.min(last, ideal + radius);
    if (high <= low) return low;
    let energy = 0, best = ideal, bestScore = -Infinity;
    const stride = Math.max(1, Math.floor(overlap / 160));
    for (let k = 0; k < overlap; k += stride) energy += out[dest + k] ** 2;
    if (energy < 1e-10) return ideal;
    function evaluate(pos) {
      let dot = 0, power = 0;
      for (let k = 0; k < overlap; k += stride) {
        const v = input[pos + k];
        dot += v * out[dest + k];
        power += v * v;
      }
      // Prefer a close, similarly loud match to preserve the attack envelope.
      const score = 2 * dot / (energy + power) - 0.07 * ((pos - ideal) / radius) ** 2;
      if (score > bestScore) { bestScore = score; best = pos; }
    }
    evaluate(ideal);
    for (let pos = low; pos <= high; pos += 4) evaluate(pos);
    const coarse = best;
    for (let pos = Math.max(low, coarse - 3); pos <= Math.min(high, coarse + 3); pos++) evaluate(pos);
    return best;
  }

  function stretch(input, size) {
    if (input.length === size) return input;
    const out = new Float32Array(size);
    const grain = Math.min(1536, Math.floor(Math.min(input.length, size) / 2));
    if (grain < 8) {
      for (let i = 0; i < size; i++) out[i] = input[Math.floor(i * input.length / size)];
      return out;
    }
    const radius = Math.floor(grain * 0.36);
    const steps = Math.ceil((size - grain) / (grain * 0.55));
    const last = input.length - grain;
    out.set(input.subarray(0, grain));
    let prevEnd = grain;
    for (let i = 1; i <= steps; i++) {
      // Absolute positions avoid drift even when many grains are shifted.
      const dest = Math.round(i * (size - grain) / steps);
      const ideal = Math.round(i * last / steps);
      const overlap = prevEnd - dest;
      const pos = align(input, out, dest, ideal, overlap, radius, last);
      for (let k = 0; k < overlap; k++) {
        const x = (k + 1) / (overlap + 1);
        out[dest + k] += x * x * (3 - 2 * x) * (input[pos + k] - out[dest + k]);
      }
      out.set(input.subarray(pos + overlap, pos + grain), dest + overlap);
      prevEnd = dest + grain;
    }
    return out;
  }

  // Per-asset cache of processed grains. Keep the cached buffer private so
  // audition, gain automation and overlapping placements never mutate it.
  const cache = new WeakMap();
  function transformed(pcm, from, to, size, rate, reverse, pitch) {
    const key = [from, to, rate, +reverse, pitch].join('/');
    let entries = cache.get(pcm);
    if (entries?.has(key)) return entries.get(key);
    const raw = pcm.subarray(from, to);
    const source = reverse ? raw.slice().reverse() : raw;
    const result = stretch(resample(source, rate * 2 ** (pitch / 12)), size);
    if (size <= hz * 8) {
      if (!entries) cache.set(pcm, entries = new Map());
      let count = size;
      for (const x of entries.values()) count += x.length;
      while (entries.size >= 24 || count > hz * 12) {
        const old = entries.keys().next().value;
        count -= entries.get(old).length;
        entries.delete(old);
      }
      entries.set(key, result);
    }
    return result;
  }

  function cut(assets, slices, clip) {
    const s = slices.find(x => x.id === clip.slice);
    if (!s) throw new Error('Missing slice ' + clip.slice);
    const pcm = assets.find(a => a.id === s.asset)?.pcm;
    if (!pcm) throw new Error('Relink the missing recording for slice ' + s.id);
    const { from, to, rate, size } = bounds(s, clip);
    if (!size) return new Float32Array();
    if (from < 0 || to > pcm.length) throw new Error('Slice ' + s.id + ' lies outside its recording');
    const pitch = clip.pitch || 0;
    const out = rate === 1 && !pitch
      ? pcm.slice(from, to)
      : transformed(pcm, from, to, size, rate, !!clip.reverse, pitch).slice();
    if (rate === 1 && !pitch && clip.reverse) out.reverse();
    const gain = clip.gain ?? 1;
    if (gain !== 1) for (let i = 0; i < size; i++) out[i] *= gain;
    const fade = Math.min(Math.floor(size / 2), frame(clip.fade ?? 0.003));
    for (let i = 0; i < fade; i++) {
      const x = i / fade;
      const factor = x * x * (3 - 2 * x);
      out[i] *= factor;
      out[size - 1 - i] *= factor;
    }
    return out;
  }

  function mix(assets, slices, clips, start = 0, end) {
    if (end == null) end = clips.reduce((t, c) => Math.max(t, c.at + duration(slices, c)), start);
    const first = frame(start), last = frame(end);
    const out = new Float32Array(Math.max(0, last - first));
    const solo = clips.some(c => c.solo);
    for (const clip of clips) {
      if (clip.mute || (solo && !clip.solo)) continue;
      const at = frame(clip.at);
      if (at >= last || at + frame(duration(slices, clip)) <= first) continue;
      const buffer = cut(assets, slices, clip);
      const offset = at - first;
      const limit = Math.min(buffer.length, out.length - offset);
      for (let i = Math.max(0, -offset); i < limit; i++) out[offset + i] += buffer[i];
    }
    // Clamp once after summing, identically for playback and 16-bit export.
    for (let i = 0; i < out.length; i++) out[i] = Math.max(-1, Math.min(1, out[i]));
    return out;
  }

  function wav(pcm) {
    const bytes = pcm.length * 2;
    const buffer = new ArrayBuffer(44 + bytes);
    const view = new DataView(buffer);
    function tag(offset, value) {
      for (let i = 0; i < 4; i++) view.setUint8(offset + i, value.charCodeAt(i));
    }
    tag(0, 'RIFF');
    view.setUint32(4, bytes + 36, true);
    tag(8, 'WAVE');
    tag(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, hz, true);
    view.setUint32(28, hz * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    tag(36, 'data');
    view.setUint32(40, bytes, true);
    for (let i = 0; i < pcm.length; i++) {
      const x = Math.max(-1, Math.min(1, pcm[i]));
      view.setInt16(44 + i * 2, Math.round(x * (x < 0 ? 32768 : 32767)), true);
    }
    return buffer;
  }
  // A phase path gives an average speed and rounded end points. Refine
  // the sub-sample delay near that path on one group of samples. Measure
  // how well that gain and delay predict a disjoint group before removing
  // any energy. Never shift the reported passage or search a new position.
  function fitLayer(m,pcm,target,from,n){
    const {abs,sqrt,round,floor,min,max}=Math
    if(!pcm||m.pitch||!m.rate||n<256||from<0||from+n>target.length)return
    const step=(m.reverse?-1:1)*(abs(m.rate-1)*m.duration*hz<.5?1:m.rate)
    const base=round((m.reverse?m.sourceEnd:m.sourceStart)*hz)+(m.reverse?-1:0)+(from-round(m.at*hz))*step
    const sign=m.polarity??1
    const stride=2*max(2,round(n/4000))
    function sample(i){
      const j=floor(i)
      return j<0||j>=pcm.length-1?0:pcm[j]+(i-j)*(pcm[j+1]-pcm[j])
    }
    function measure(lag,start=0){
      let xx=0,xy=0,yy=0
      for(let i=start;i<n;i+=stride){
        const x=target[from+i],y=sample(base+i*step+lag)
        xx+=x*x;xy+=x*y;yy+=y*y
      }
      const gain=xy/(yy+1e-20)
      return {lag,gain,xx,xy,yy,corr:sign*xy/sqrt(xx*yy+1e-20)}
    }
    let best=measure(0)
    for(let lag=-6;lag<=6;lag++){
      if(!lag)continue
      const fit=measure(lag)
      if(fit.corr>best.corr)best=fit
    }
    if(best.corr<.55)return
    // The waveform can be a smooth sustained note. A coarse fit to it
    // may leave a quiet, correlated copy with a slightly different delay.
    for(const delta of [1,.2,.04,.008]){
      const left=measure(best.lag-delta),right=measure(best.lag+delta)
      const curve=2*best.corr-left.corr-right.corr
      if(curve<=1e-10)break
      const shift=max(-1,min(1,(right.corr-left.corr)/(2*curve)))
      const alt=measure(best.lag+shift*delta)
      if(alt.corr>best.corr)best=alt
      if(best.corr<.995||best.corr>.999999995)break
    }
    const test=measure(best.lag,stride/2)
    const gain=best.gain
    if(!(test.xx>1e-7&&test.yy>1e-7&&test.corr>.55&&gain*sign>0))return
    const leftOver=max(0,(test.xx+gain*(gain*test.yy-2*test.xy))/test.xx)
    return {leftOver,corr:min(best.corr,test.corr),gain,at:t=>target[from+t]-gain*sample(base+t*step+best.lag)}
  }
  // Use the same block grid for a worker search and for a short preview.
  // Only measured blocks contribute. In particular, a missing reference
  // must never cause the original mix to play as a supposed remainder.
  function reducedBlocks(target,sources,first=0,last=target.length){
    // On a deeper pass, fitting several waves independently to very
    // short transients can remove a quiet part by coincidence. Use
    // twice the observations per fit and the same 50% overlap.
    const depth=sources[0]?.link.depth||1
    const hop=depth>1?8192:4096
    const fade=Float32Array.from({length:hop},(_,i)=>.5-.5*Math.cos(Math.PI*i/hop))
    const weights=new Float32Array(Math.ceil(target.length/hop))
    const samples=new Float32Array(last-first)
    const groups=depth>1?new Map():null
    function mixBlock(block,fit){
      const start=block*hop
      weights[block]=fit.corr
      const t0=Math.max(0,first-start),t1=Math.min(2*hop,last-start)
      for(let t=t0;t<t1;t++)samples[start+t-first]+=fit.at(t)*(t<hop?fade[t]:1-fade[t-hop])
    }
    function fitSeveral(start,rows){
      // Fit in order of support in what is still audible. Every source
      // already has a measured phase trajectory through this block. No
      // new offset or pitch is inferred from the remaining signal.
      let residual=target.subarray(start,start+2*hop),weakest=1
      const used=new Set()
      for(let pass=0;pass<depth;pass++){
        let best,choice
        for(const row of rows){
          if(used.has(row.link.layerIndex))continue
          const link={...row.link,at:(Math.round(row.link.at*hz)-start)/hz}
          const fit=fitLayer(link,row.pcm,residual,0,2*hop)
          if(!fit||fit.corr<.62||fit.leftOver>.62)continue
          if(!best||fit.corr>best.corr){best=fit;choice=row}
        }
        // A near-perfect explanation leaves no useful evidence. Neither
        // that nor an incomplete fit can substitute for the requested pass.
        if(!best||best.leftOver<.012)return
        weakest=Math.min(weakest,best.corr)
        used.add(choice.link.layerIndex)
        const next=new Float32Array(2*hop)
        for(let i=0;i<next.length;i++)next[i]=best.at(i)
        residual=next
      }
      return {corr:weakest,at:t=>residual[t]}
    }
    for(const row of sources){
      const {link,pcm}=row
      const begin=Math.max(0,Math.round(link.at*hz)),end=Math.min(target.length,Math.round((link.at+link.duration)*hz))
      const low=Math.max(Math.ceil(begin/hop),Math.floor(first/hop)-1)
      for(let block=low;(block+2)*hop<=end&&block*hop<last;block++){
        if(groups){
          if(!groups.has(block))groups.set(block,[])
          const group=groups.get(block)
          if(group.length<depth&&!group.some(r=>r.link.layerIndex===link.layerIndex))group.push(row)
          continue
        }
        if(weights[block])continue
        const fit=fitLayer(link,pcm,target,block*hop,2*hop)
        if(!fit||fit.corr<.62||fit.leftOver<.012||fit.leftOver>.62)continue
        mixBlock(block,fit)
      }
    }
    if(groups)for(const [block,rows] of groups){
      if(rows.length<depth)continue
      const fit=fitSeveral(block*hop,rows)
      if(fit)mixBlock(block,fit)
    }
    return {samples,weights,hop}
  }
  // A short sound may occur on two records. When a longer, continuous
  // alignment explains essentially the entire mix at this point, look for
  // independent evidence of the second recording in the remaining signal.
  function explainedByLayer(m,other,target,audio){
    const {round,floor,sqrt,abs}=Math
    if(!audio.has(m.asset)||!audio.has(other.asset)||other.asset===m.asset||other.pitch||m.pitch||other.duration<=m.duration+.06||
      other.at>m.at||other.at+other.duration<m.at+m.duration)return false
    const from=round(m.at*hz),n=round(m.duration*hz)
    function waveform(k){
      const pcm=audio.get(k.asset)
      const rate=(k.reverse?-1:1)*(abs(k.rate-1)*k.duration*hz<.5?1:k.rate)
      const offset=round((k.reverse?k.sourceEnd:k.sourceStart)*hz)+(k.reverse?-1:0)+(from-round(k.at*hz))*rate
      return t=>{
        const x=offset+t*rate,j=floor(x)
        return j<0||j>=pcm.length-1?0:pcm[j]+(x-j)*(pcm[j+1]-pcm[j])
      }
    }
    const main=fitLayer(other,audio.get(other.asset),target,from,n)
    if(!main||main.corr<.999||main.leftOver>.002)return false
    // A waveform 70 dB below this interval cannot corroborate a
    // separate short match. Normalizing quantization noise can otherwise
    // produce a high correlation even after a near-exact subtraction.
    if(main.leftOver<1e-7)return true
    const second=waveform(m)
    for(let lag=-6;lag<=6;lag++){
      let rr=0,rz=0,zz=0
      for(let t=0;t<n;t+=3){
        const r=main.at(t),z=second(t+lag)
        rr+=r*r;rz+=r*z;zz+=z*z
      }
      if((m.polarity??1)*rz>.25*sqrt(rr*zz+1e-18))return false
    }
    return true
  }
  return {duration, cut, mix, wav, fitLayer, reducedBlocks, explainedByLayer};
})();

function clipDuration(slices, clip) { return snifferDSP.duration(slices, clip); }
function renderClip(assets, slices, clip) { return snifferDSP.cut(assets, slices, clip); }
function renderMix(assets, slices, clips, start, end) { return snifferDSP.mix(assets, slices, clips, start, end); }
function encodeWav(pcm) { return snifferDSP.wav(pcm); }
