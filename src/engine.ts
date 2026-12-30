// Per-project performance program. Zones never modify the forensic source list.
const seqArray=(n,fn)=>Array.from({length:n},(_,i)=>fn(i))
const rackNames={pads:'Sampler',keys:'Keys',drums:'Drums',synth:'Synth',grid:'Grid',mixer:'Mixer',fx:'Effects',sniff:'Sniff'}
let device='pads', padIndex=0, drumIndex=0, noteIndex=60, octaveBase=48, pitched=false, fullLevel=false
let mixerBus='pads',fxParam='pan',captureHits=false, stepVoice='pad',tapList:number[]=[]
const keyLabels='zxcvasdfqwer1234'
const pianoLabels='awsedftgyhujkolp;\''
const padNo=i=>String(i+1).padStart(2,'0')
const zoneId=i=>'ss_zone_'+i
const padTag=i=>'ABCD'[p.program.bank]+padNo(i)
const padZone=(i=padIndex)=>p.program.banks[p.program.bank].zones[i]
const blankPad=()=>({pitch:0,rate:1,gain:1,reverse:false,loop:false,trimStart:0,trimEnd:0})
function sliceGrid(a,start,end,count,transients=false){
 const first=frame(start),last=Math.min(a.pcm.length,frame(end)),n=Math.min(count,last-first)
 if(n<1)return []
 const width=(last-first)/n
 const marks=seqArray(n+1,i=>{
   let t=Math.round(first+i*width)
   if(!transients||!i||i===n||width<1200)return t
   let best=t,score=0
   const d=Math.floor(Math.min(width*.36,16000))
   for(let j=t-d;j<t+d;j+=48){
     let l=0,r=0
     for(let k=1;k<=160;k+=3){l+=Math.abs(a.pcm[j-k]);r+=Math.abs(a.pcm[j+k-1])}
     const value=(r-l)/(1+l)*(.65+.35*(1-Math.abs(t-j)/d))
     if(value>score){score=value;best=j}
   }
   return best
 })
 return seqArray(n,i=>({asset:a.id,start:marks[i]/44100,end:marks[i+1]/44100}))
}
function readRackFields(raw,q){
 const a=q.target,list=[a,...q.refs,...(q.backing||[])],g=groove.clean(raw.groove,q)
 const start=raw.range?.[0]||0,end=Math.min(secs(a),raw.range?.[1]||secs(a))
 const defaults=[sliceGrid(a,start<end?start:0,end,16),q.slices,q.refs[0]?sliceGrid(q.refs[0],0,secs(q.refs[0]),16):[],[]]
 const bank=[0,1,2,3].includes(raw.program?.bank)?raw.program.bank:0
 const banks=seqArray(4,j=>{
   const b=raw.program?.banks?.[j]
   const zones=seqArray(16,i=>{
     const z=(b?b.zones:defaults[j])?.[i],asset=z&&list.find(a=>a.id===z.asset)
     if(!asset||!Number.isFinite(z.start)||!Number.isFinite(z.end)||z.start<0||frame(z.end)>asset.pcm.length||frame(z.end)<=frame(z.start)||z.end-z.start>300)return null
     return {id:zoneId(i),asset:asset.id,start:z.start,end:z.end,...(z.cropped===true?{cropped:true}:{})}
   })
   const params=groove.clean({padMap:zones.map((z,i)=>z?zoneId(i):''),padParams:j===bank?g.padParams:b?.params},{slices:zones.filter(Boolean)}).padParams
   return {zones,params}
 })
 g.padParams=banks[bank].params
 g.padMap=banks[bank].zones.map(z=>z?.id||'')
 const m=raw.music
 const conf=x=>Number.isFinite(x)?clamp(x,0,1):0
 const goodBpm=x=>Number.isFinite(x)&&x>=20&&x<=400
 const goodKey=x=>typeof x==='string'&&x.length<=24
 const alts=(x,fn)=>Array.isArray(x)?x.filter(fn).slice(0,4):[]
 const music=m?{bpm:goodBpm(m.bpm)?m.bpm:null,key:goodKey(m.key)?m.key:null,tempoConfidence:conf(m.tempoConfidence),keyConfidence:conf(m.keyConfidence),alternatives:{bpm:alts(m.alternatives?.bpm,goodBpm),key:alts(m.alternatives?.key,goodKey)}}:null
 return {program:{bank,banks},groove:g,music,beatOffset:Number.isFinite(raw.beatOffset)?clamp(raw.beatOffset,0,secs(a)):0}
}
const nativeCuts=new Map<object,{source:Float32Array,from:number,to:number,reverse:boolean,loop:boolean,buffer:AudioBuffer}>()
function bootRack(){
 stopPadVoices();nativeCuts.clear()
 Object.assign(p,readRackFields(p,p));padIndex=0;tapList=[];pitched=false
 invalidatePlayback();resetSniff()
}
function rackSnapshot(){return structuredClone({program:p.program,groove:p.groove,bpm:p.bpm,beatOffset:p.beatOffset})}
function restoreRack(s){if(s.program){Object.assign(p,{program:s.program,groove:s.groove,bpm:s.bpm,beatOffset:s.beatOffset});linkProgram()}}
function linkProgram(){
 stopPadVoices();nativeCuts.clear()
 const bank=p.program.banks[p.program.bank]
 p.groove.padMap=bank.zones.map(z=>z?.id||'')
 p.groove.padParams=bank.params
}
function rackProject(){
 // Give virtual zones unique IDs even for imported projects with colliding IDs.
 const all=new Set(p.slices.map(s=>s.id)),zones=p.program.banks[p.program.bank].zones.map(z=>{
   if(!z)return null
   let id=z.id;while(all.has(id))id='_'+id
   return {...z,id}
 })
 return {...p,refs:p.refs.concat(p.backing||[]),slices:p.slices.concat(zones.filter(Boolean)),groove:{...p.groove,padMap:zones.map(z=>z?.id||'')}}
}
let mixPeaks={},loopPeaks={}
let stereoCache=null,refreshHandle=0,cycleSource=null,cycleStart=0,cycleLength=2
const currentVoices=new Set<AudioBufferSourceNode>()
function patternPlaying(){return cycleSource!==null}
function stereoMix(){return stereoCache??=groove.render(rackProject(),0,projectEnd(),false,'',false,mixPeaks={})}
async function renderBounce(start,end,pattern=false,channel=''){
 const pair=pattern?groove.cycle(rackProject(),channel):groove.render(rackProject(),start,end,false,channel)
 return Promise.all(pair.map(ch=>masterRender(ch)))
}
function voiceBuffer(ctx:AudioContext,pair:Float32Array[]){
 const b=ctx.createBuffer(pair.length,Math.max(1,pair[0].length),44100)
 pair.forEach((ch,i)=>b.copyToChannel(ch,i))
 return b
}
function makeVoice(pair){
 const ctx=audio(),n=ctx.createBufferSource()
 n.buffer=voiceBuffer(ctx,pair);n.connect(bus)
 return n
}
type PadVoice={key:number,pad:number,velocity:number,transpose:number,loop:boolean,start:number,span:number,from:number,to:number,gain?:GainNode}
const livePads=new Map<AudioBufferSourceNode,PadVoice>()
function isPadLooping(i:number){
 for(const v of livePads.values())if(v.key===i&&v.loop)return true
 return false
}
function forgetPad(n:AudioBufferSourceNode){
 const v=livePads.get(n)
 if(!v)return
 livePads.delete(n);currentVoices.delete(n)
 if(v.loop&&typeof syncPadLeds==='function')syncPadLeds()
}
function stopPadVoices(pad?:number){
 for(const [n,v] of livePads)if(pad===undefined||pad===v.pad)stopVoice(n)
}
// Preserve physical keys, pitches and velocities when editing a running loop.
// Bypass the trigger path to avoid recording extra steps or choking other pads.
function refreshPadLoops(pad?:number){
 for(const [n,v] of [...livePads])if(v.loop&&(pad===undefined||v.pad===pad)){
   stopVoice(n)
   if(padZone(v.pad)&&p.groove.padParams[v.pad].loop)playPadVoice(v.pad,v.key,v.velocity,v.transpose)
 }
}
function stopVoice(n){
 if(!n)return
 const voice=livePads.get(n)
 if(voice){
   forgetPad(n)
   // Release an interrupted waveform over a few milliseconds. The old node's
   // onended handler disconnects only itself, even after a fast retrigger.
   const level=voice.gain?.gain
   if(level&&context.state==='running'){
     const t=context.currentTime
     if(level.cancelAndHoldAtTime)level.cancelAndHoldAtTime(t)
     else{
       const current=level.value
       level.cancelScheduledValues(t)
       level.setValueAtTime(current,t)
     }
     level.linearRampToValueAtTime(0,t+.004)
     n.stop(t+.004)
     return
   }
   voice.gain?.disconnect()
 }
 try{n.stop()}catch{}
 n.disconnect();currentVoices.delete(n)
}
function fireSignal(pair){
 if(!pair?.[0]?.length)return
 if(currentVoices.size>=24)stopVoice(currentVoices.values().next().value)
 const n=makeVoice(pair);currentVoices.add(n)
 n.onended=()=>{currentVoices.delete(n);n.disconnect()};n.start()
 return n
}
function panicVoices(){for(const n of currentVoices)stopVoice(n)}
function stopPattern(){
 stopPadVoices()
 const was=!!cycleSource;stopVoice(cycleSource);cycleSource=null;captureHits=false;if(was){modes();$('time').textContent=timecode(pos);$('time').classList.remove('patternClock')}
 updateSteps()
}
function silenceRack(){stopSniff();stopPattern();panicVoices();clearTimeout(refreshHandle)}
function launchCycle(keep=false){
 const ctx=audio()
 if(!keep){stopSniff();if(audition)stopPreview(false);stopMain();modes()}
 const next=makeVoice(groove.cycle(rackProject(),'',loopPeaks={}))
 const t=ctx.currentTime,offset=keep&&cycleSource?((t-cycleStart)%cycleLength)/cycleLength:0
 stopVoice(cycleSource);cycleSource=next;cycleLength=next.buffer.duration
 cycleStart=t-offset*cycleLength;next.loop=true;next.start(t,t-cycleStart)
 $('time').classList.add('patternClock')
 modes();updateSteps()
}
function invalidatePlayback(){
 stereoCache=null;clearTimeout(refreshHandle)
 if(cycleSource||playing&&mode==='rebuild')refreshHandle=window.setTimeout(()=>{
   if(busy)return
   if(cycleSource)launchCycle(true)
   else if(playing&&mode==='rebuild'&&!stereoCache)startMain(currentTime())
 },42)
}
function rackEdit(fn,redraw=true,remember=true){
 if(!p.groove||busy||story)return
 if(remember){undoStack.push(snapshot());if(undoStack.length>75)undoStack.shift();redoStack=[]}
 fn();dirty=true;invalidatePlayback();syncRackHistory()
 if(redraw)paintRack()
 else if(device==='synth'&&typeof refreshSynthScope==='function')refreshSynthScope()
 else if(device==='drums'&&typeof refreshRhythmScope==='function')refreshRhythmScope()
 else if(device==='fx'&&typeof refreshFxScreen==='function')refreshFxScreen()
 else if(device==='mixer'&&typeof updateMixerScreen==='function')updateMixerScreen(null)
}
function rackMetadata(){
 return {active:page==='rack',device,kit:p.groove?.kit||'808',bank:p.program?.bank||0,assigned:(p.groove?.padMap||[]).flatMap((s,i)=>s?[i]:[]),enabled:!!p.groove?.enabled}
}
function applyRackCommand({target}){
 if(captureHits)throw Error('Finish recording first.')
 if(busy||!p.groove)throw Error('Load a song first.')
 if(Object.hasOwn(rackNames,target)){selectDevice(target);return}
 const hit=/^(pad|drum|synth):(\d{1,2})$/.exec(target)
 if(!hit)throw Error('Unknown instrument.')
 const n=+hit[2],k=hit[1]
 if(k==='pad'&&(n>15||!padZone(n))||k==='drum'&&n>7||k==='synth'&&(n<24||n>96))throw Error('No assigned sound.')
 pitched=false;selectDevice(k==='synth'?k:k+'s');triggerGear(k,n)
}
function writeStep(s,kind=stepVoice,i=kind==='pad'?padIndex:kind==='drum'?drumIndex:noteIndex,velocity=0,transpose=0){
 const g=p.groove
 if(kind==='synth'){
   const ns=g.notes[s],at=ns.indexOf(i)
   if(at<0&&ns.length<8)ns.push(i)
   else if(at>=0&&!velocity)ns.splice(at,1)
 }else{
   const line=(kind==='pad'?g.pads:g.drums)[i]
   line[s]=velocity||(line[s]?0:1)
   if(kind==='pad'){
     g.padPitch[i][s]=line[s]?transpose:0
     if(line[s]&&g.mono!==false)for(let k=0;k<16;k++)if(k!==i){
       g.pads[k][s]=0;g.padPitch[k][s]=0
     }
   }
 }
}
// Long dry samples play at the native source rate. Transposition happens in
// Web Audio, so slowing a minute-long cut doesn't allocate minutes of stereo.
function nativeCut(ctx:AudioContext,z,cfg,from:number,to:number){
 const source=getAsset(z.asset).pcm,reverse=cfg.reverse,loop=cfg.loop===true
 const old=nativeCuts.get(z)
 if(old&&old.source===source&&old.from===from&&old.to===to&&old.reverse===reverse&&old.loop===loop)return old.buffer
 const b=ctx.createBuffer(1,to-from,44100)
 b.copyToChannel(source.subarray(from,to),0)
 const samples=b.getChannelData(0)
 if(reverse)samples.reverse()
 if(loop)groove.blendWrap(samples)
 else{
   const fade=Math.min(44,Math.floor(samples.length/2))
   for(let i=0;i<fade;i++){
     samples[i]*=i/fade;samples[samples.length-1-i]*=i/fade
   }
 }
 // Keep at most five minutes of mono copies even with overlapping zones.
 nativeCuts.delete(z)
 let seconds=b.duration
 for(const {buffer} of nativeCuts.values())seconds+=buffer.duration
 for(const [key,{buffer}] of nativeCuts){
   if(seconds<=300)break
   seconds-=buffer.duration;nativeCuts.delete(key)
 }
 nativeCuts.set(z,{source,from,to,reverse,loop,buffer:b})
 return b
}
function playPadVoice(pad:number,key:number,velocity:number,transpose:number){
 const ctx=audio(),q=rackProject(),g=p.groove,z=padZone(pad),cfg=g.padParams[pad],channel=g.channels.pads
 const frames=groove.padFrames(q,pad,transpose)
 if(!frames||channel.mute||!channel.solo&&groove.channels.some(k=>g.channels[k].solo))return
 const first=frame(z.start),last=frame(z.end)
 const from=frame(z.start+cfg.trimStart),to=frame(z.end-cfg.trimEnd)
 const loop=cfg.loop===true
 const dry=!channel.pan&&!channel.drive&&!channel.compression&&!channel.delay&&!channel.reverb&&channel.filter===20000
 let rate=1,level=1,buffer:AudioBuffer
 if(ctx.createGain&&frames>frame(2)&&dry){
   buffer=nativeCut(ctx,z,cfg,from,to)
   rate=(to-from)/frames;level=velocity*channel.level*cfg.gain
 }else{
   // For extreme slow-downs render the effects at native speed, then slow
   // the finished buffer. This keeps bounded DSP memory and the full cut.
   if(frames>frame(300)){
     rate=(to-from)/frames
     q.groove.padParams=g.padParams.map((v,i)=>i===pad?{...v,pitch:0,rate:1}:v)
     transpose=0
   }
   const pair=groove.hit(q,'pad',pad,velocity,transpose)
   if(!pair[0]?.length)return
   buffer=voiceBuffer(ctx,pair)
 }
 if(currentVoices.size>=24)stopVoice(currentVoices.values().next().value)
 const n=ctx.createBufferSource(),gain=ctx.createGain?.()
 n.buffer=buffer;n.playbackRate.value=rate;n.loop=loop
 if(loop){n.loopStart=0;n.loopEnd=buffer.duration}
 if(gain){gain.gain.value=level;n.connect(gain);gain.connect(bus)}else n.connect(bus)
 const lo=(from-first)/(last-first),hi=(to-first)/(last-first)
 const start=ctx.currentTime
 if(loop&&gain){
   gain.gain.setValueAtTime(0,start)
   gain.gain.linearRampToValueAtTime(level,start+Math.min(.0015,frames/44100/4))
 }
 currentVoices.add(n)
 livePads.set(n,{key,pad,velocity,transpose,loop,start,span:frames/44100,from:cfg.reverse?hi:lo,to:cfg.reverse?lo:hi,gain})
 n.onended=()=>{forgetPad(n);n.disconnect();gain?.disconnect()}
 n.start(start)
 if(loop&&typeof syncPadLeds==='function')syncPadLeds()
 return n
}
function triggerGear(kind,i,velocity=1,transpose=0){
 if(!p.program||busy||story)return
 if(velocity<=0)return
 const g=p.groove,key=i
 if(kind==='pad'&&pitched){transpose+=i-7;i=padIndex}
 if(kind==='pad'){
   // In 16 Levels mode the physical key identifies a transposed voice.
   if(g.mono!==false&&typeof stopPads==='function')stopPads()
   const toggle=isPadLooping(key)
   for(const [n,v] of livePads)if(g.mono!==false||v.key===key)stopVoice(n)
   if(toggle){flashKey('pad',key);return}
 }
 if(kind==='pad'&&!padZone(i)){
   padIndex=i;paintRack()
   return notify(p.target.pcm.length?'Empty pad. Use Assign to choose a sample.':'Drop a song on the sampler to fill the pads.')
 }
 const changed=kind==='pad'?padIndex!==i:kind==='drum'?drumIndex!==i:noteIndex!==i
 if(kind==='pad')padIndex=i
 else if(kind==='drum')drumIndex=i
 else noteIndex=i
 stepVoice=kind
 const ctx=audio(),time=ctx.currentTime
 velocity=fullLevel?1:velocity
 if(captureHits&&cycleSource){
   const dt=(time-cycleStart)%cycleLength,step=groove.step(p,dt)
   const nearest=(dt>(groove.stepTime(p,step)+groove.stepTime(p,step+1))/2?step+1:step)%16
   rackEdit(()=>writeStep(nearest,kind,i,velocity,transpose),false)
 }
 const n=kind==='pad'?playPadVoice(i,key,velocity,transpose):
   fireSignal(groove.hit(rackProject(),kind,i,velocity,transpose,kind==='synth'?beat()*.25*g.synth.gate:.35))
 if(changed)refreshVoice()
 updateSteps()
 flashKey(kind,key)
 return n
}
let lastLit=-1
function tickRack(now){
 if(cycleSource)$('time').textContent=timecode((context.currentTime-cycleStart)%cycleLength)
 if(page!=='rack'||busy||!p.program)return
 if(device==='sniff'){tickSniff();return}
 const s=cycleSource?groove.step(p,(context.currentTime-cycleStart)%cycleLength):playing&&mode==='rebuild'&&p.groove.enabled&&currentTime()>=(p.beatOffset||0)?groove.songStep(p,currentTime()):-1
 if(device==='mixer'||device==='fx')tickChannelMeters(now)
 if(s!==lastLit){
   lastLit=s
   if(device==='drums'&&typeof rhythmStep==='function')rhythmStep(s)
   if(device==='grid')lightPatternGrid(s)
   for(const b of $$('[data-seq]'))b.classList.toggle('scan',+b.dataset.seq===s)
   if(s>=0){
     p.groove.drums.forEach((l,i)=>{if(l[s])flashKey('drum',i)})
     p.groove.pads.forEach((l,i)=>{if(l[s])flashKey('pad',i)})
     p.groove.notes[s].forEach(n=>flashKey('synth',n))
   }
 }
 if((device==='keys'||device==='pads')&&typeof tickSampleScope==='function')tickSampleScope(s)
 const cursor=$('gearHead')
 if(cursor){
   let head:PadVoice|undefined
   for(const voice of livePads.values())if(voice.pad===padIndex)head=voice
   if(!head){cursor.hidden=true;return}
   const elapsed=Math.max(0,context.currentTime-head.start)/head.span
   cursor.hidden=!head.loop&&elapsed>=1
   if(!cursor.hidden)cursor.style.left=pct(head.from+(head.to-head.from)*(elapsed%1))
 }
}
function setMusicTempo(bpm,remember=true){
 if(!Number.isFinite(bpm)||bpm<20||bpm>400)return notify('Tempo must be between 20 and 400 BPM.')
 rackEdit(()=>{p.bpm=Math.round(bpm*10)/10},false,remember);syncMusic()
 if(page==='studio')render()
}
function syncMusic(){
 const b=String(p.bpm),key=p.music?.key||'Key —',weak=p.music?.keyConfidence<.55&&p.music?.key
 $('musicKey').textContent=key+(weak?' ?':'')
 $('musicBpm').innerHTML=esc(b)+' <small>BPM</small>'
 $('meta').textContent=b+' BPM  ·  '+key+(weak?' ?':'')
}
function tapBpm(){
 const t=performance.now()
 if(t-tapList.at(-1)>2000)tapList=[]
 tapList.push(t);tapList=tapList.slice(-12)
 const value=musical.tap(tapList)
 if(value)setMusicTempo(value,tapList.length===2)
 if(!reduced.matches)$('tap').animate([{background:'#ff5a19',color:'#111'},{background:'#414140',color:'#fff'}],220)
 if(!value)notify('Keep tapping to set the tempo.',780)
}
function musicDialog(){
 const m=p.music
 const report=(value,c,others)=>value?esc(value)+' · '+Math.round(c*100)+'% confidence'+(others?.length?'<br>Alternatives &nbsp; '+esc(others.join(' / ')):''):'No reliable estimate'
 openDialog('Tempo & key',`<p>Tempo &nbsp; ${report(m?.bpm,m?.tempoConfidence,m?.alternatives.bpm)}</p><p>Key &nbsp; ${report(m?.key,m?.keyConfidence,m?.alternatives.key)}</p><p>Set the sequencer and beat grid. Audio keeps its original speed.</p><div class="dialogActions"><button class="btn" id="slowBpm">½</button><input type="number" aria-label="BPM" id="newBpm" step="0.1" min="20" max="400" value="${p.bpm}"><button class="btn" id="fastBpm">×2</button><button class="btn primary" id="setBpm">Apply BPM</button></div>`)
 $('slowBpm').onclick=()=>$('newBpm').value=clamp(+$('newBpm').value/2,20,400)
 $('fastBpm').onclick=()=>$('newBpm').value=clamp(+$('newBpm').value*2,20,400)
 $('setBpm').onclick=()=>{const b=$('newBpm').valueAsNumber;dialog.close();setMusicTempo(b)}
}
$('musicBpm').onclick=$('musicKey').onclick=$('meta').onclick=musicDialog
$('tap').onclick=tapBpm

// A damped movement calibrated to settle in about 300 ms. The input is
// stereo mean square from the post-FX channel, before master summing.
let lastMeterTime=0,fxMeterPosition=0,fxMeterVelocity=0,fxMeterChannel=''
function tickChannelMeters(now){
 if(now-lastMeterTime<20)return
 const elapsed=now-lastMeterTime
 lastMeterTime=now
 const table=cycleSource?loopPeaks:playing&&mode==='rebuild'?mixPeaks:null
 const t=cycleSource?(context.currentTime-cycleStart)%cycleLength:currentTime(),bin=Math.floor(t*50)
 if(device==='fx'){
   if(typeof tickFxScreen==='function')tickFxScreen(table?.[mixerBus],bin,t)
   const needle=$('fxNeedle'),meter=$('fxMeter')
   if(!needle||!meter)return
   const energy=table?.[mixerBus]?.energy?.[bin]||0
   const db=10*Math.log10(Math.max(1e-10,energy))
   const target=energy?clamp(68*10**((db+18)/20),0,97):0
   if(!table||fxMeterChannel!==mixerBus||elapsed>180){
     fxMeterChannel=mixerBus;fxMeterPosition=0;fxMeterVelocity=0
   }
   const dt=Math.min(.06,elapsed/1000),omega=22,decay=Math.exp(-omega*dt)
   const x=fxMeterPosition-target,v=fxMeterVelocity+omega*x
   fxMeterPosition=target+(x+v*dt)*decay
   fxMeterVelocity=(fxMeterVelocity-omega*v*dt)*decay
   const angle=(fxMeterPosition-49).toFixed(2)
   if(needle.dataset.angle!==angle){
     needle.dataset.angle=angle
     needle.setAttribute('transform','rotate('+angle+' 126 154)')
   }
   const label=db< -75?'−∞ dBFS':db.toFixed(1)+' dBFS'
   if(meter.getAttribute('aria-valuetext')!==label){
     meter.setAttribute('aria-valuenow',clamp(db,-75,12).toFixed(1))
     meter.setAttribute('aria-valuetext',label)
     meter.title=busTitle[mixerBus]+' · '+label+' RMS · 0 VU = −18 dBFS'
   }
   return
 }
 updateMixerScreen(table?t:null)
 for(const key of groove.channels){
   const el=$('meter-'+key);if(!el)continue
   const values=table?.[key]
   for(let i=0;i<2;i++){
     const v=values?.[i],peak=v?Math.max(v[bin]||0,v[bin-1]||0):0
     const level=clamp(1+Math.log10(peak+1e-6)/2.4,0,1)
     el.children[i].style.setProperty('--off',pct(1-level))
     el.children[i].classList.toggle('over',peak>1)
   }
 }
}

