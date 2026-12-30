// A .sniff document carries its own audio. Embedded little-endian float32
// preserves the decoded signal, including quiet tails and the exact frame count.
const snifferDocument = (() => {
  const hz = 44100, maxBytes = 256 * 1024 * 1024;
  const capacity = 3600, maxAudio = hz * capacity * 4, maxHeader = 16 * 1024 * 1024;
  const format = 'Sample Sniffer', magic = 'SSNIFF2\n';
  const littleEndian = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;
  const tooLarge = 'Project exceeds the audio limit of 60 minutes (legacy files use up to 256 MiB).';

  function check(ok, message = 'Invalid Sample Sniffer project.') {
    if (!ok) throw new Error(message);
  }
  function number(value, min, max) {
    check(Number.isFinite(value) && value >= min && value <= max,
      'The project contains an invalid time, level or control value.');
    return value;
  }
  function list(value, max = 4096) {
    check(Array.isArray(value) && value.length <= max);
    return value;
  }
  function id(value) {
    check(typeof value === 'string' && /^[a-zA-Z0-9_-]{1,96}$/.test(value) &&
      !Object.hasOwn(Object.prototype, value) && value !== 'prototype', 'Invalid project ID.');
    return value;
  }
  function unique(items) {
    const map = new Map(items.map(item => [item.id, item]));
    check(map.size === items.length, 'Duplicate project ID.');
    return map;
  }

  function unpack(item) {
    const {frames, pcm} = item;
    const badAudio = 'Damaged embedded audio. Reimport the original recording.';
    check(Number.isSafeInteger(frames) && frames > 0 && frames * 4 < maxBytes &&
      typeof pcm === 'string' && pcm.length === 4 * Math.ceil(frames * 4 / 3), badAudio);
    const result = new Float32Array(frames);
    const bytes = new Uint8Array(result.buffer);
    let cursor = 0;
    try {
      for (let i = 0; i < pcm.length; i += 32768) {
        const piece = atob(pcm.slice(i, i + 32768));
        for (let j = 0; j < piece.length; j++) bytes[cursor++] = piece.charCodeAt(j);
      }
    } catch { throw new Error(badAudio); }
    check(cursor === frames * 4, badAudio);
    if (!littleEndian) {
      const view = new DataView(bytes.buffer);
      for (let i = 0; i < frames; i++) result[i] = view.getFloat32(i * 4, true);
    }
    return result;
  }

  // Build fresh records from known fields. Never merge arbitrary file fields
  // onto live editor objects. File names remain plain text for the view.
  function validated(p, reading) {
    check(p && typeof p === 'object' && typeof p.demo === 'boolean');
    let bytes = 0;
    function asset(raw) {
      check(raw && typeof raw.name === 'string' && raw.name.length <= 512 &&
        !/[\x00-\x1F\x7F]/.test(raw.name), 'Invalid audio name.');
      const pcm = reading ? unpack(raw) : raw.pcm;
      check(pcm instanceof Float32Array && pcm.length > 0, 'Missing recording. Import the audio again.');
      bytes += pcm.byteLength;
      check(bytes <= maxAudio && pcm.byteLength < maxBytes, tooLarge);
      for (let i = 0; i < pcm.length; i++) {
        if (!(Math.abs(pcm[i]) <= 64)) throw new Error('Invalid sample in the recording.');
      }
      const origin=raw.source;
      if(raw.youtube!==undefined){
        const {id:videoId,start,offset}=raw.youtube||{};
        check(origin===undefined&&typeof videoId==='string'&&/^[\w-]{11}$/.test(videoId)&&Number.isInteger(start)&&start>=0&&start<=86400&&
          (offset===null||Number.isFinite(offset)&&offset>=0&&offset<=86400),'Invalid YouTube cue.');
        return {id:id(raw.id),name:raw.name,pcm,youtube:{id:videoId,start,offset}};
      }
      if(origin!==undefined){
        check(!!origin&&typeof origin.page==='string'&&origin.page.length<=2048&&(/^https:\/\/(?:commons\.wikimedia\.org|archive\.org)\/[^\s\\]+$/.test(origin.page)||/^https:\/\/www\.loc\.gov\/item\/jukebox-\d{1,10}\/$/.test(origin.page))&&typeof origin.license==='string'&&origin.license.length<=512&&!/[\x00-\x1f]/.test(origin.license),'Invalid source credit.');
        return {id:id(raw.id),name:raw.name,pcm,source:{page:origin.page,license:origin.license}};
      }
      return {id:id(raw.id), name:raw.name, pcm};
    }
    const target = asset(p.target);
    const refs = list(p.refs, 128).map(raw=>{
      const a=asset(raw);
      if(raw.autoCrate===true)a.autoCrate=true;
      return a;
    });
    const audio = unique([target, ...refs]);
    // Store only audio coordinates for additional comparison windows. A
    // saved file cannot assert that an alignment or a score is genuine.
    const probes=p.probes===undefined ? undefined : list(p.probes).map(m=>{
      const fail='Invalid passage comparison.';
      check(m&&m.asset!==target.id&&audio.has(m.asset),fail);
      const {asset,from,frames,pos,size,rate,pitch,reverse}=m;
      check([from,frames,pos,size].every(Number.isSafeInteger)&&from>=0&&pos>=0&&
        frames>=Math.floor(.075*hz)&&frames<=4*hz&&from+frames<=target.pcm.length&&
        size>0&&pos+size<=audio.get(asset).pcm.length,fail);
      check(Number.isFinite(rate)&&rate>=.5&&rate<=2.5&&Math.abs(size-frames*rate)<1&&
        Number.isFinite(pitch)&&Math.abs(pitch)<=12&&typeof reverse==='boolean',fail);
      return {asset,from,frames,pos,size,rate,pitch,reverse};
    });
    // A manual adjustment is inert until a matching passage is measured.
    const traceEdits=p.traceEdits===undefined ? undefined : list(p.traceEdits,16384).map(m=>{
      const fail='Invalid trace adjustment.';
      check(m&&m.asset!==target.id&&audio.has(m.asset),fail);
      function bounds(values){
        check(Array.isArray(values)&&values.length===4&&values.every(Number.isSafeInteger),fail);
        const [s,e,a,b]=values;
        check(s>=0&&s<e&&e<=audio.get(m.asset).pcm.length&&a>=0&&a<b&&b<=target.pcm.length,fail);
        return [s,e,a,b];
      }
      const from=bounds(m.from),to=bounds(m.to);
      const speed=(to[1]-to[0])/(to[3]-to[2]);
      check(speed>=.125&&speed<=8,fail);
      return {asset:m.asset,from,to};
    });
    const videoIds=new Set()
    const sourceVideos=p.sourceVideos===undefined?undefined:list(p.sourceVideos,256).map(v=>{
      const problem='Invalid research video.'
      check(v&&typeof v.id==='string'&&/^[\w-]{11}$/.test(v.id)&&!videoIds.has(v.id)&&v.id!==target.youtube?.id,problem)
      check(typeof v.title==='string'&&v.title.trim()&&v.title.length<=240&&typeof v.channel==='string'&&v.channel.length<=120,problem)
      check(!/[\x00-\x1f]/.test(v.title+v.channel),problem)
      check(v.seconds===null||Number.isInteger(v.seconds)&&v.seconds>=0&&v.seconds<=86400,problem)
      check(v.start===undefined||Number.isInteger(v.start)&&v.start>0&&v.start<=86400,problem)
      videoIds.add(v.id)
      return {id:v.id,title:v.title,channel:v.channel,seconds:v.seconds,...(v.start&&{start:v.start})}
    })
    const credits = p.credits===undefined ? undefined : list(p.credits,128).map(c=>{
      const creditError='Invalid source reference.'
      check(c&&['published credit','web lead'].includes(c.confidence),creditError)
      for(const word of [c.artist,c.title]){
        check(typeof word==='string'&&word.trim()&&word.length<=180&&!/[\x00-\x1f]/.test(word),creditError)
      }
      const urls=list(c.urls,5).map(url=>{
        check(typeof url==='string'&&url.length<=1024,creditError)
        let parsed
        try{parsed=new URL(url)}catch{throw Error(creditError)}
        check(parsed.protocol==='https:'&&!parsed.username&&!parsed.password,creditError)
        return parsed.href
      })
      check(urls.length,creditError)
      return {artist:c.artist,title:c.title,confidence:c.confidence,urls,...(refs.some(a=>a.id===c.asset)&&{asset:c.asset})}
    })
    const slices = list(p.slices).map(s => {
      check(s && audio.has(s.asset), 'A source recording is missing. Reimport the recording.');
      const length = audio.get(s.asset).pcm.length;
      const start = number(s.start, 0, length / hz);
      const end = number(s.end, start, (length + 0.49) / hz);
      check(Math.round(end * hz) > Math.round(start * hz), 'Empty source slice.');
      return {id:id(s.id), asset:s.asset, start, end};
    });
    const regions = unique(slices);
    let renderSeconds = 0;
    function placement(c, alternative = false) {
      check(c && regions.has(c.slice) && typeof c.reverse === 'boolean', 'Invalid source slice.');
      const s = regions.get(c.slice);
      const clean = {
        ...(alternative ? {} : {id:id(c.id)}),
        slice:c.slice, at:number(c.at, 0, 1800), rate:number(c.rate, 1 / 16, 16),
        reverse:c.reverse, pitch:number(c.pitch, -36, 36), gain:number(c.gain, 0, 16),
        score:number(c.score, 0, 1.00001)
      };
      for (const key of ['trimStart','trimEnd','fade']) {
        if (key in c) clean[key] = number(c[key], 0, 1800);
      }
      const count = Math.round((s.end - (c.trimEnd || 0)) * hz)
        - Math.round((s.start + (c.trimStart || 0)) * hz);
      const seconds = Math.round(count / c.rate) / hz;
      check(seconds > 0 && seconds * Math.max(1, 2 ** (-c.pitch / 12)) <= 300,
        'Invalid rendered clip duration.');
      if (!alternative) {
        renderSeconds += seconds;
        check(renderSeconds <= 7200, 'Too much overlapping audio to render.');
        if (c.alternatives !== undefined) {
          clean.alternatives = list(c.alternatives, 16).map(alt => placement(alt, true));
        }
      }
      for (const key of ['mute','solo','confirmed','edited','rejected']) {
        if (key in c) {
          check(typeof c[key] === 'boolean');
          clean[key] = c[key];
        }
      }
      if (c.status !== undefined) {
        check(typeof c.status === 'string' && /^[a-zA-Z0-9 _-]{1,40}$/.test(c.status));
        clean.status = c.status;
      }
      return clean;
    }
    const clips = list(p.clips).map(c => placement(c));
    unique(clips);
    const baseline = list(p.baseline).map(c => placement(c));
    const original = unique(baseline);
    const events = list(p.events).map(id);
    check(events.length === original.size && new Set(events).size === original.size &&
      events.every(key => original.has(key)), 'Invalid analysis replay.');
    const bpm = number(p.bpm, 20, 400);
    let range = null;
    if (p.range != null) {
      check(list(p.range, 2).length === 2);
      const start = number(p.range[0], 0, 2100);
      const end = number(p.range[1], start, 2100);
      check(Math.round(start * hz) < Math.round(end * hz), 'Empty loop.');
      range = [start, end];
    }
    const backingIds=new Set(p.backingIds===undefined?[]:list(p.backingIds,128).map(id))
    for(const key of backingIds)check(key!==target.id&&audio.has(key),'Unknown backing recording.')
    for(const m of [...(probes||[]),...(traceEdits||[])])check(!backingIds.has(m.asset),'Inactive reference in Trace.')
    const active=refs.filter(a=>!backingIds.has(a.id))
    const backing=refs.filter(a=>backingIds.has(a.id))
    return {target, refs:active, ...(backing.length&&{backing}), ...(probes?.length&&{probes}), ...(traceEdits?.length&&{traceEdits}), ...(credits&&{credits}), ...(sourceVideos&&{sourceVideos}), slices, clips, baseline, events, bpm, range, demo:p.demo,...(typeof readRackFields==="function"?readRackFields(p,{target,refs:active,backing,slices,bpm}):{}),...(p.tone?{tone:{low:number(p.tone.low,-12,12),high:number(p.tone.high,-12,12)}}:{})};
  }

  // Keep small projects compatible. Large sessions store each channel
  // directly after a bounded manifest, avoiding a huge base64 JSON string
  // and allowing one recording at a time to be read from disk.
  function channelBytes(pcm) {
    if (littleEndian) return new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength);
    const bytes = new Uint8Array(pcm.byteLength), view = new DataView(bytes.buffer);
    for (let i = 0; i < pcm.length; i++) view.setFloat32(i * 4, pcm[i], true);
    return bytes;
  }
  function saveBinary(target, refs, fields) {
    const entry = ({pcm, ...info}) => ({...info, frames:pcm.length});
    const header = new TextEncoder().encode(JSON.stringify({
      format, version:2, sampleRate:hz, ...fields, target:entry(target), refs:refs.map(entry)
    }));
    check(header.length <= maxHeader, tooLarge);
    const length = new Uint8Array(4);
    new DataView(length.buffer).setUint32(0, header.length, true);
    return new Blob([magic, length, header, ...[target,...refs].map(a=>channelBytes(a.pcm))],
      {type:'application/octet-stream'});
  }
  async function loadBinary(file) {
    const fail = 'Invalid or incomplete Sample Sniffer audio container.';
    const size = new DataView(await file.slice(8,12).arrayBuffer()).getUint32(0,true);
    check(size>0 && size<=maxHeader && 12+size<file.size, fail);
    let data;
    try { data = JSON.parse(await file.slice(12,12+size).text()); }
    catch { throw Error(fail); }
    check(data?.format===format && data.version===2 && data.sampleRate===hz, fail);
    const entries = [data.target,...list(data.refs,128)];
    let bytes = 0, at = size + 12;
    for(const item of entries){
      check(Number.isSafeInteger(item?.frames) && item.frames>0 && item.frames*4<maxBytes, fail);
      bytes+=item.frames*4;
      check(bytes<=maxAudio,tooLarge);
    }
    check(at+bytes===file.size, fail);
    for(const item of entries){
      const end=at+item.frames*4;
      const signal=await file.slice(at,end).arrayBuffer();
      check(signal.byteLength===end-at, fail);
      item.pcm=new Float32Array(signal);
      if(!littleEndian){
        const view=new DataView(signal);
        for(let i=0;i<item.frames;i++)item.pcm[i]=view.getFloat32(i*4,true);
      }
      at=end;
    }
    return validated(data,false);
  }
  function save(p) {
    // Keep a single audio table in both formats, including sources still
    // used for playback after they have been taken out of Trace.
    const {target, refs, ...fields} = validated({...p,refs:p.refs.concat(p.backing||[]),backingIds:undefined}, false);
    if(p.backing?.length)fields.backingIds=p.backing.map(a=>a.id)
    const metadata = JSON.stringify({format, version:1, sampleRate:hz, ...fields});
    const frames = refs.reduce((n,a)=>n+a.pcm.length,target.pcm.length);
    if(frames>1080*hz || frames*16/3 + metadata.length*3 + (refs.length+1)*16384 > maxBytes)
      return saveBinary(target,refs,fields);
    const parts = [metadata.slice(0, -1), ',"target":'];
    function pack({id, name, pcm, source, youtube, autoCrate}) {
      parts.push(JSON.stringify({id, name, source, youtube, autoCrate, frames:pcm.length}).slice(0, -1), ',"pcm":"');
      const bytes = channelBytes(pcm);
      // A multiple of three bytes keeps all base64 padding at the very end.
      for (let i = 0; i < bytes.length; i += 24576) {
        const piece = bytes.subarray(i, i + 24576);
        parts.push(piece.toBase64 ? piece.toBase64() : btoa(String.fromCharCode(...piece)));
      }
      parts.push('"}');
    }
    pack(target);
    parts.push(',"refs":[');
    refs.forEach((ref, index) => {
      if (index) parts.push(',');
      pack(ref);
    });
    parts.push(']}');
    const file = new Blob(parts, {type:'application/json'});
    check(file.size <= maxBytes, tooLarge);
    return file;
  }

  async function load(file) {
    check(file.size <= maxAudio + maxHeader + 12, tooLarge);
    if(file.size>=12 && await file.slice(0,8).text()===magic)return loadBinary(file);
    check(file.size <= maxBytes, tooLarge);
    const raw = await file.text();
    let data;
    try { data = JSON.parse(raw); }
    catch { throw new Error('Cannot read this project. Choose a valid .sniff file.'); }
    check(data && data.format === format && data.version === 1 && data.sampleRate === hz,
      'Unsupported project format. Choose a Sample Sniffer .sniff file.');
    return validated(data, true);
  }
  return {save, load, capacity};
})();

function serializeProject(p) {
  return snifferDocument.save(typeof comparisonProbes==='function'?{...p,probes:comparisonProbes(p)}:p);
}
async function deserializeProject(file) { return snifferDocument.load(file); }
