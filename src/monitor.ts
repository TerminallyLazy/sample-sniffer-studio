// The master monitor is a parallel tap. It never changes the gain, stereo
// routing, transport, analysis or bounce, even when the display is frozen.
const benchScope={
 page:'session',hold:false,last:0,meters:null as null|AnalyserNode[],
 l:new Float32Array(1024),r:new Float32Array(1024),
 leftFFT:new Float32Array(2048),rightFFT:new Float32Array(2048),
 trails:[] as Float32Array[],lastProject:null as WeakRef<Float32Array>|null,peakHz:0,
 probe:-1,dirty:true
}
function monitorConsole(){
 return `<nav class="scopeKeys" aria-label="Console screens">
 ${['Session','Stereo','Spectrum'].map((m,i)=>`<button type="button" data-scope="${m.toLowerCase()}" aria-pressed="${!i}">${svg(['Disc3','AudioLines','Waves'][i],16)}${m}</button>`).join('')}
 </nav>${deckPanel()}
 <section class="monitorGlass" id="audioMonitor" hidden>
 <div class="scopeHeader"><b id="scopeName"></b><output id="scopeStatus"></output><button id="holdScope" aria-pressed="false" title="Freeze the display only">Hold</button></div>
 <canvas id="scopeTrace" width="760" height="306" aria-label="Master output"></canvas>
 <div class="scopeFoot"><span id="scopeCaption"></span><button id="scopeGuide" aria-label="Explain this meter" aria-expanded="false">${svg('CircleHelp',18)}</button></div>
 <div id="scopeNotes" hidden></div>
 </section>
 <div id="monitorOut" hidden>
 <button id="monitorMute" data-act="muteMaster" aria-label="Mute monitors"></button><label for="monitorVolume">Output</label>
 <input type="range" min="0" max="1" step=".01" id="monitorVolume" aria-label="Monitor volume">
 <output id="monitorGain"></output>
 </div>`
}
function bindStudioMonitor(){
 syncMonitorLevel()
 $('monitorVolume').oninput=e=>{
   $('volume').value=e.target.value
   $('volume').dispatchEvent(new Event('input',{bubbles:true}))
 }
 const canvas=$('scopeTrace')
 for(const b of $$('.scopeKeys button'))b.onclick=()=>scopeMode(b.dataset.scope)
 $('holdScope').onclick=()=>{
   const m=benchScope
   m.hold=!m.hold
   $('holdScope').setAttribute('aria-pressed',String(m.hold))
   $('holdScope').textContent=m.hold?'Resume':'Hold'
   $('holdScope').title=m.hold?'Resume the live display':'Freeze the display only'
   m.dirty=true
 }
 $('scopeGuide').onclick=()=>{
   const n=$('scopeNotes')
   n.hidden=!n.hidden;$('scopeGuide').setAttribute('aria-expanded',String(!n.hidden))
 }
 const inspect=x=>{
   if(benchScope.page!=='spectrum')return
   benchScope.probe=clamp(Math.round(x),-1,95)
   benchScope.dirty=true
 }
 const locate=e=>inspect(((e.clientX-canvas.getBoundingClientRect().left)/canvas.getBoundingClientRect().width*380-12)/356*95)
 canvas.onpointerdown=e=>{
   if(benchScope.page!=='spectrum'||e.button!==0)return
   canvas.setPointerCapture(e.pointerId);locate(e)
 }
 canvas.onpointermove=e=>{if(canvas.hasPointerCapture(e.pointerId))locate(e)}
 canvas.onlostpointercapture=()=>inspect(-1)
 canvas.onkeydown=e=>{
   if(benchScope.page!=='spectrum')return
   const pos=benchScope.probe
   const next={Home:0,End:95,Escape:-1,ArrowRight:pos+1,ArrowLeft:pos<0?95:pos-1}[e.key]
   if(next!=null){e.preventDefault();e.stopPropagation();inspect(next)}
 }
 canvas.onblur=()=>inspect(-1)
}
function openStudioMonitor(){
 if($('remote').hidden)floatAgent(true)
 scopeMode('stereo')
 $('agentbody').scrollTop=0
 document.querySelector<HTMLElement>('[data-scope="stereo"]')?.focus({preventScroll:true})
}
function scopeMode(pageName){
 const m=benchScope,session=pageName==='session',spectrum=pageName==='spectrum'
 m.page=pageName;m.dirty=true;m.probe=-1
 $('audioMonitor').hidden=session
 $('monitorOut').hidden=session
 $('controlFace').querySelector('.controlScreen').hidden=!session
 for(const el of $$('.scopeKeys button'))el.setAttribute('aria-pressed',String(el.dataset.scope===pageName))
 const cv=$('scopeTrace')
 cv.tabIndex=spectrum?0:-1
 cv.style.touchAction=spectrum?'none':'auto'
 cv.setAttribute('aria-label',spectrum?'Frequency history. Use arrow keys to inspect bands, Escape to reset.':'Left and right waveforms and stereo field')
 $('scopeNotes').hidden=true
 $('scopeGuide').setAttribute('aria-expanded','false')
 $('scopeName').textContent=spectrum?'Spectrum':'Stereo'
 $('scopeCaption').textContent=spectrum?'Drag to read a frequency':'Left / right peaks · dBFS'
 $('scopeNotes').textContent=spectrum?
  'The front line is the latest sound. Older readings recede toward the back. Bass is on the left, treble on the right. Drag to inspect a band or use the arrow keys. Hold pauses the graph only.':
  'Blue is left, green is right. A vertical trace means both sides agree. A wider trace means more stereo difference. Negative correlation warns that sounds may cancel in mono. Peak levels approach the digital limit at 0 dBFS.'
 $('audioMonitor').classList.toggle('spectral',spectrum)
 if(!session)tickStudioMonitor(performance.now())
}
function stereoSnapshot(l,r){
 let a=0,b=0,c=0,left=0,right=0
 for(let i=0;i<l.length;i++){
   const x=l[i],y=r[i];a+=x*x;b+=y*y;c+=x*y
   left=Math.max(left,Math.abs(x));right=Math.max(right,Math.abs(y))
 }
 return {left,right,correlation:a>1e-9&&b>1e-9?clamp(c/Math.sqrt(a*b),-1,1):null}
}
function monitorDb(x){
 return x<1e-5?'−∞':(20*Math.log10(x)).toFixed(1).replace('-','−')
}
function opLine(g,color,w,points){
 g.strokeStyle=color;g.lineWidth=w;g.beginPath()
 for(let i=0;i<points.length;i+=2)g.lineTo(points[i],points[i+1])
 g.stroke()
}
function plotStereo(g,l,r,stats){
 const blue='#80acff',mint='#48edb7',paper='#f2f2e8',grid='#34444e'
 const rule=(...pts)=>opLine(g,grid,.85,pts)
 const cx=276,cy=74
 for(const rad of [20,39,58]){
  g.strokeStyle=grid;g.beginPath();g.arc(cx,cy,rad,0,2*Math.PI);g.stroke()
 }
 rule(cx,7,cx,142);rule(cx-68,cy,cx+68,cy)
 g.setLineDash([2,4]);rule(229,27,323,121);rule(229,121,323,27);g.setLineDash([])
 g.font='12px DM,monospace';g.textAlign='center'
 g.fillStyle=blue;g.fillText('L',221,25);g.fillStyle=mint;g.fillText('R',331,25)
 // Plot side against mid. Keep the 45 degree left/right axes fixed.
 const norm=58/Math.max(.1,stats.left,stats.right)
 g.save();g.translate(cx,cy)
 g.strokeStyle='#fcf5d4';g.lineWidth=1.28;g.beginPath()
 for(let i=0;i<l.length;i++)g.lineTo((r[i]-l[i])*norm*.5,-(r[i]+l[i])*norm*.5)
 g.stroke()
 g.fillStyle=paper;g.beginPath();g.arc(0,0,2.1,0,2*Math.PI);g.fill()
 g.restore()
 for(const [channel,samples,peak,color,base] of [['L',l,stats.left,blue,40],['R',r,stats.right,mint,114]] as any){
   g.fillStyle=color;g.textAlign='left';g.font='13px DM,monospace';g.fillText(channel,3,base-24)
   g.textAlign='right';g.fillStyle=peak>=1?'#ff546c':color;g.fillText(monitorDb(peak),182,base-24)
   rule(3,base,182,base)
   for(let i=0;i<=8;i++)rule(3+i*22.375,base-3,3+i*22.375,base+3)
   g.beginPath();g.strokeStyle=color;g.lineWidth=1.2
   for(let i=0;i<samples.length;i+=2)g.lineTo(3+179*i/(samples.length-1),base-clamp(samples[i],-1,1)*21)
   g.stroke()
   const lit=clamp(1+Math.log10(peak+1e-9)/3,0,1)
   for(let i=0;i<36;i++){
    g.fillStyle=lit>i/36?(i>=35?'#ff546c':i>=32?'#ffbe66':color):'#223037'
    g.fillRect(3+i*5,base+25,3.5,5)
   }
 }
 const corr=stats.correlation
 g.textAlign='center';g.font='12px DM,monospace';g.fillStyle=paper
 g.fillText('+1',365,15);g.fillText('−1',365,148)
 for(let k=0;k<33;k++){
   const live=corr!=null&&Math.round((1-corr)*16)===k
   g.fillStyle=live?(k>16?'#ff546c':mint):k===16?'#89978e':k<16?'#214238':'#542435'
   g.fillRect(live?352:357,22+3.5*k,live?25:15,2.1)
 }
}
const monitorHz=(n:number)=>32*500**(n/95)
function bandPeaks(left,right,rate,meter=null){
 let strongest=-100,peak=0
 const y=new Float32Array(96),bins=2*left.length/rate
 for(let j=0;j<96;j++){
  const lo=Math.max(1,Math.round(monitorHz(j-.5)*bins))
  const hi=Math.min(left.length,Math.max(lo+1,Math.round(monitorHz(j+.5)*bins)))
  let db=-100
  for(let k=lo;k<hi;k++){
   db=Math.max(db,left[k],right[k])
   if(db>strongest){strongest=db;peak=k}
  }
  y[j]=db
 }
 if(meter)meter.peakHz=peak/bins
 return y
}
function drawFrequencyField(g,m){
 const gradient=g.createLinearGradient(12,0,368,0)
 ;['#80acff','#48edb7','#ffbe66','#ff546c'].forEach((v,i)=>gradient.addColorStop(i/3,v))
 const x=(j,t)=>190+(j/95-.5)*(356-9*t),base=t=>132-5.7*t
 g.textAlign='center';g.font='12px DM,monospace'
 for(const freq of [40,100,300,1000,3000,10000]){
  const j=Math.log(freq/32)/Math.log(500)*95
  opLine(g,'#253740',.85,[x(j,0),132,x(j,14),base(14)])
  g.fillStyle='#b7cbd3';g.fillText(freq>=1000?freq/1000+'k':freq,x(j,0),150)
 }
 for(let t=14;t>=0;t--){
  const line=m.trails[t]
  g.beginPath()
  for(let j=0;j<96;j++)g.lineTo(x(j,t),base(t)-clamp(((line?.[j]??-100)+88)/80,0,1)*(73-t*2))
  g.globalAlpha=t===0?1:.73-t*.035
  g.strokeStyle=gradient;g.lineWidth=t===0?2:1.2;g.stroke()
  g.lineTo(x(95,t),base(t));g.lineTo(x(0,t),base(t));g.closePath()
  g.fillStyle='#080c10';g.fill();g.globalAlpha=1
 }
 if(m.probe>=0) {
   const px=x(m.probe,0)
   opLine(g,'#fff',1.45,[px,10,px,132])
   g.fillStyle='#fff';g.fillRect(px-2,129,5,5)
 }
}
function connectScope(){
 // Explicit stereo duplicates a mono input on L and R exactly as the speakers do.
 const tap=context.createGain()
 tap.channelCount=2;tap.channelCountMode='explicit';tap.channelInterpretation='speakers'
 const split=context.createChannelSplitter(2)
 analyser.connect(tap);tap.connect(split)
 return [0,1].map(i=>{
   const meter=context.createAnalyser()
   meter.fftSize=4096;meter.smoothingTimeConstant=.25
   split.connect(meter,i)
   return meter
 })
}
function tickStudioMonitor(now){
 const m=benchScope
 if(m.page==='session')return
 const el=$('audioMonitor')
 if(!el?.offsetWidth)return
 if(m.lastProject?.deref()!==p.target.pcm){
  m.lastProject=new WeakRef(p.target.pcm);m.trails=[];m.hold=false;m.l.fill(0);m.r.fill(0);m.dirty=true
  $('holdScope').textContent='Hold';$('holdScope').setAttribute('aria-pressed','false')
 }
 if(!m.dirty&&(m.hold||now-m.last<(reduced.matches?145:36)))return
 if(context&&analyser&&!m.meters)m.meters=connectScope()
 if(!m.hold){
   if(now-m.last>350)m.trails=[]
   if(m.meters&&context.state==='running'){
    m.meters[0].getFloatTimeDomainData(m.l);m.meters[1].getFloatTimeDomainData(m.r)
    m.meters[0].getFloatFrequencyData(m.leftFFT);m.meters[1].getFloatFrequencyData(m.rightFFT)
    m.trails.unshift(bandPeaks(m.leftFFT,m.rightFFT,context.sampleRate,m));m.trails.length=Math.min(15,m.trails.length)
   }else{m.l.fill(0);m.r.fill(0);m.trails=[]}
 }
 m.last=now;m.dirty=false
 const g=$('scopeTrace').getContext('2d')
 g.setTransform(2,0,0,2,0,0);g.clearRect(0,0,380,153)
 const stats=stereoSnapshot(m.l,m.r)
 let status='No signal'
 if(m.page==='stereo'){
   plotStereo(g,m.l,m.r,stats)
   const k=stats.correlation
   if(Math.max(stats.left,stats.right)>1e-5)status='Corr '+(k===null?'—':(k>0?'+':'')+k.toFixed(2))
 }else{
   drawFrequencyField(g,m)
   const row=m.trails[0],n=m.probe>=0?m.probe:row?row.indexOf(Math.max(...row)):-1
   if(m.probe>=0||row&&row[n]>-88)status=(m.probe>=0?'':'Peak ')+Math.round(m.probe>=0?monitorHz(n):m.peakHz)+' Hz'+(m.probe>=0?' · '+(!row||row[n]<=-100?'−∞':Math.round(row[n]))+' dB':'')
 }
 const out=$('scopeStatus')
 if(out.textContent!==status)out.textContent=status
}

function syncMonitorLevel(){
 if(!$('monitorVolume'))return
 $('monitorVolume').value=volume
 $('monitorGain').textContent=(muted?'−∞':monitorDb(volume))+' dB'
 $('monitorMute').innerHTML=svg(muted||!volume?'VolumeX':'Volume2')
 $('monitorMute').setAttribute('aria-pressed',String(muted))
 $('monitorMute').title=muted?'Unmute':'Mute'
}
