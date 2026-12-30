// Work in sample frames. Every boundary is measured from the first frame,
// avoiding accumulated rounding drift at fractional beat lengths.
function manualPlan(asset:AudioAsset,start:number,end:number,at:number,beats:number){
 const a=frame(start),b=frame(end),t=frame(at),hz=44100
 if(![start,end,at,beats].every(Number.isFinite)||start<0||at<0||b>asset.pcm.length||b<=a)
  throw Error('Choose a start and end inside the recording, and a valid destination.')
 const step=beats?beat()*beats*hz:b-a
 if(!(step>=1&&Number.isFinite(step)))throw Error('Choose a valid beat division.')
 const cuts=[a]
 for(let i=1;a+Math.round(step*i)<b;i++){
  if(i>=4096)throw Error('Select a shorter section or use a longer division.')
  cuts.push(a+Math.round(step*i))
 }
 cuts.push(b)
 const count=cuts.length-1
 if(count+p.slices.length>4096||count+p.clips.length>4096)throw Error('This selection exceeds the project’s 4,096 pad or clip limit.')
 if(t+cuts[count-1]-a>1800*hz)throw Error('The last chop must start within 30 minutes.')
 if((b-a)/hz+p.clips.reduce((n,c)=>n+duration(c),0)>7200)throw Error('The project exceeds two hours of combined clips.')
 const parts=[]
 for(let i=0;i<count;i++){
  if(cuts[i+1]-cuts[i]>300*hz)throw Error('Select five minutes or less per pad, or divide by beat.')
  parts.push({start:cuts[i]/hz,end:cuts[i+1]/hz,at:(t+cuts[i]-a)/hz})
 }
 return parts
}
function placeManual(asset:AudioAsset,parts:{start:number,end:number,at:number}[]){
 if(!parts.length||busy||story||!assets().includes(asset))throw Error('Reopen Create chop for the current project.')
 const used=new Set(p.slices.map(s=>s.id))
 let n=1
 const pads=parts.map(({start,end})=>{
  while(used.has('M'+n))n++
  return {id:'M'+n++,asset:asset.id,start,end}
 })
 const hits=pads.map((s,i)=>({id:id(),slice:s.id,at:parts[i].at,rate:1,pitch:0,gain:1,reverse:false,edited:true,score:0,confirmed:false,status:'manual'}))
 commit(()=>{
  // The history snapshot holds the old slice array by reference.
  p.slices=[...p.slices,...pads]
  p.clips=[...p.clips,...hits].sort((a,b)=>a.at-b.at)
  selected=hits[0].id;allCopies=false;sourceKey=''
  if(xAt(hits[0].at)<0||xAt(hits[0].at)>1)viewStart=hits[0].at
 })
 seek(hits[0].at)
}
function manualRegion(asset:AudioAsset,position:number,range:Region|null):Region{
 const length=secs(asset)
 if(range&&range[0]>=0&&range[0]<length&&range[1]>range[0])return [range[0],Math.min(length,range[1])]
 const left=clamp(position,0,Math.max(0,length-beat()))
 return [left,Math.min(length,left+beat())]
}
function manualChop(){
 if(story||busy)return notify('Finish playback or analysis before creating a chop.')
 if(!p.target.pcm.length)return notify('Import a recording first.')
 if(playing||audition){silence();modes();updateCursors()}
 const project=p,recordings=assets(),source=mode==='source'?sourceAsset:null
 let asset=!p.range&&recordings.includes(source)?source:p.target
 const destination=p.range?.[0]??(mode==='source'?lastSourcePos:pos)
 const number=t=>String(+t.toFixed(6))
 const numeric=(key,label)=>`<label>${label} (s)<input type="number" id="${key}" required min="0" step="any" inputmode="decimal"></label>`
 openDialog('Create chop',`<style>
 #dialog:has(#mcForm){width:min(610px,94vw);padding:clamp(14px,4vw,24px);max-height:94dvh;overflow:auto}
 #mcForm{display:grid;gap:14px;margin-top:16px;grid-template-columns:minmax(0,1fr)}
 #mcForm label{display:grid;gap:6px;min-width:0;color:#b5cfda;font-size:.83rem}
 #mcForm input,#mcForm select{min-width:0;width:100%;height:40px;background:#05141f;border:1px solid #5b99b86e;border-radius:6px;padding:0 9px;color:#f2fdff}
 #mcForm input{font:400 .91rem var(--mono)}
 #mcForm .mcFields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:11px}
 #mcForm .mcRow{display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap}
 #mcForm .mcTimes{font:.76rem var(--mono);margin-top:5px;color:#9bc3d5}
 #mcForm #mcFocus{color:#80e5ff;min-height:27px}
 #mcForm #mcWave{display:block;position:relative;touch-action:none;user-select:none;cursor:crosshair;height:clamp(76px,18dvh,144px);overflow:hidden;border:1px solid #4789a56b;border-radius:6px;background:repeating-linear-gradient(to right,#94deff0d 0 1px,transparent 1px 6.25%),#030e15}
 #mcWave canvas{display:block;width:100%;height:100%}
 #mcRange,#mcHead{position:absolute;top:0;bottom:0;background:#54dfff29;border-inline:2px solid #7ee9ff;pointer-events:none;min-width:2px}
 #mcRange:after,#mcRange:before{content:'';position:absolute;width:6px;height:14px;background:#7ee9ff}
 #mcRange:before{top:0;left:0}#mcRange:after{bottom:0;right:0}
 #mcHead{background:white;border:0;box-shadow:0 0 6px white}
 #mcReadout{color:#b5dce9;font-size:.83rem;line-height:1.45}
 #mcReadout[data-error=true]{color:#ffb798}
 #mcForm .btn{padding-inline:13px;min-height:42px;gap:7px}
 @media(max-width:480px){#mcForm input,#mcForm select{font-size:16px}#mcForm .btn{font-size:.82rem;padding-inline:10px}#mcForm{gap:10px}}
 </style><form id="mcForm" novalidate>
 <label>Recording<select id="mcAsset">${recordings.map((r,i)=>'<option value="'+i+'" '+(r===asset?'selected':'')+'>'+(i?'Source '+i:'Target')+' · '+esc(r.name)+'</option>').join('')}</select></label>
 <div><div id="mcWave" role="img" aria-label="Drag to select audio, or enter start and end below"><canvas id="mcCanvas"></canvas><span id="mcRange"></span><i hidden id="mcHead"></i></div>
 <div class="mcRow mcTimes"><span id="mcLeft"></span><button id="mcFocus" type="button">Zoom to selection</button><span id="mcRight"></span></div></div>
 <div class="mcFields">${numeric('mcStart','Start')}${numeric('mcEnd','End')}${numeric('mcAt','Place at')}
 <label>Split into<select id="mcSplit"><option value="0">One pad</option><option value="1">Beats</option><option value=".5">Half beats</option><option value=".25">Quarter beats</option><option value="4">Four beats</option></select></label></div>
 <div id="mcReadout" role="status"></div>
 <div class="mcRow"><button class="btn" id="mcPlay" type="button"></button><button class="btn primary" id="mcPlace" type="submit">${svg('Scissors',17)}Create chop</button></div>
 </form>`)
 const form=$('mcForm'),start=$('mcStart'),end=$('mcEnd'),at=$('mcAt'),split=$('mcSplit'),wave=$('mcWave'),band=$('mcRange')
 const play=$('mcPlay'),head=$('mcHead'),submit=$('mcPlace'),status=$('mcReadout'),focus=$('mcFocus')
 let lo=0,hi=secs(asset),drag=null,voice:AudioBufferSourceNode|null=null,raf=0
 at.value=number(destination)
 function stop(){
  cancelAnimationFrame(raf)
  if(voice){voice.onended=null;try{voice.stop()}catch{}voice.disconnect();voice=null}
  head.hidden=true
  play.innerHTML=svg('Play',16)+'Audition'
 }
 function draw(){
  waveform($('mcCanvas'),asset.pcm,'#82d9f7',frame(lo),frame(hi),1.45)
  $('mcLeft').textContent=timecode(lo)
  $('mcRight').textContent=timecode(hi)
  focus.textContent=lo||hi<secs(asset)?'Full recording':'Zoom to selection'
 }
 function plan(){
  return manualPlan(asset,start.valueAsNumber,end.valueAsNumber,at.valueAsNumber,Number(split.value))
 }
 function refresh(){
  stop()
  const a=start.valueAsNumber,b=end.valueAsNumber
  const valid=a>=0&&frame(a)<frame(b)&&frame(b)<=asset.pcm.length
  play.disabled=!valid
  focus.disabled=!valid&&!lo&&hi===secs(asset)
  if(valid&&(a<lo-1e-6||b>hi+1e-6)){lo=0;hi=secs(asset);draw()}
  band.hidden=!valid
  if(valid){
   band.style.left=pct((a-lo)/(hi-lo));band.style.width=pct((b-a)/(hi-lo))
   const width=beat()*Number(split.value)/(b-a)
   band.style.backgroundImage=width>0?'repeating-linear-gradient(90deg,#abecff99 0 1px,transparent 1px '+pct(width)+')':'none'
  }
  try{
   const parts=plan(),n=parts.length,t=at.valueAsNumber
   const overlaps=p.clips.some(c=>c.at<t+b-a-.00001&&c.at+duration(c)>t+.00001)
   status.textContent=n+(n===1?' pad':' pads')+' · '+number(b-a)+' s · '+(+p.bpm.toFixed(2))+' BPM'+(overlaps?' · Layers over existing clips.':'')
   status.dataset.error='false';submit.disabled=false
   submit.innerHTML=svg('Scissors',17)+(n===1?'Create chop':'Create '+n+' chops')
  }catch(e){status.textContent=e.message;status.dataset.error='true';submit.disabled=true}
 }
 function choose(){
  asset=recordings[Number($('mcAsset').value)]
  const region=manualRegion(asset,asset===p.target?destination:asset===source?pos:0,asset===p.target?p.range:null)
  start.value=number(region[0]);end.value=number(region[1])
  lo=0;hi=secs(asset);draw();refresh()
 }
 $('mcAsset').onchange=choose
 for(const field of [start,end,at,split])field.oninput=refresh
 focus.onclick=()=>{
  if(lo||hi<secs(asset)){lo=0;hi=secs(asset)}
  else{
   const a=start.valueAsNumber,b=end.valueAsNumber,pad=(b-a)*.28
   lo=Math.max(0,a-pad);hi=Math.min(secs(asset),b+pad)
  }
  draw();refresh()
 }
 const point=e=>{const r=wave.getBoundingClientRect();return lo+clamp((e.clientX-r.left)/r.width,0,1)*(hi-lo)}
 wave.onpointerdown=e=>{
  if(e.button!==0||drag)return
  e.preventDefault();wave.setPointerCapture(e.pointerId)
  const a=start.valueAsNumber,b=end.valueAsNumber,x=point(e),margin=10*(hi-lo)/wave.clientWidth
  let anchor=x
  if(!band.hidden&&Math.min(Math.abs(a-x),Math.abs(b-x))<margin)anchor=Math.abs(a-x)<Math.abs(b-x)?b:a
  drag={id:e.pointerId,x:anchor,a:start.value,b:end.value}
 }
 wave.onpointermove=e=>{
  if(drag?.id!==e.pointerId)return
  const t=point(e)
  start.value=number(Math.min(drag.x,t));end.value=number(Math.max(drag.x,t))
  refresh()
 }
 wave.onpointerup=e=>{if(drag?.id===e.pointerId)drag=null}
 wave.onlostpointercapture=wave.onpointercancel=e=>{
  if(drag?.id!==e.pointerId)return
  start.value=drag.a;end.value=drag.b;drag=null;refresh()
 }
 play.onclick=()=>{
  if(voice)return stop()
  try{
   const a=frame(start.valueAsNumber),b=frame(end.valueAsNumber),ctx=audio(),v=ctx.createBufferSource()
   v.buffer=ctx.createBuffer(1,b-a,44100);v.buffer.copyToChannel(asset.pcm.subarray(a,b),0)
   v.connect(bus);voice=v;v.onended=stop
   const begin=ctx.currentTime
   v.start();play.innerHTML=svg('Square',16)+'Stop';head.hidden=false
   function tick(){
    if(!dialog.open||!form.isConnected||p!==project)return stop()
    head.style.left=pct((a/44100+ctx.currentTime-begin-lo)/(hi-lo));raf=requestAnimationFrame(tick)
   }
   tick()
  }catch{stop();status.textContent='Could not play this section. Try a shorter selection.'}
 }
 form.onsubmit=e=>{
  e.preventDefault();stop()
  try{
   if(p!==project)throw Error('The project changed. Reopen Create chop.')
   const parts=plan()
   placeManual(asset,parts)
   dialog.close()
   notify(parts.length===1?'Manual chop added to pads and timeline.':parts.length+' manual chops added to pads and timeline.')
  }catch(e){status.dataset.error='true';status.textContent=e.message}
 }
 const resize=new ResizeObserver(draw)
 resize.observe(wave)
 dialog.addEventListener('close',()=>{resize.disconnect();stop()},{once:true})
 choose()
}
