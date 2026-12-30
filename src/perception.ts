// Generate views from the decoded samples, independent of video availability,
// the active tab, the producer's monitor volume and the physical screen.
function studioChart(pcm:Float32Array,start:number,visualCode=''){
 const c=document.createElement('canvas'),g=c.getContext('2d')
 c.width=960;c.height=428
 const end=start+pcm.length/44100
 g.fillStyle='#07131b';g.fillRect(0,0,c.width,c.height)
 g.fillStyle='#e0eef5';g.font='bold 18px monospace'
 g.fillText('WAVEFORM   '+timecode(start,3)+' – '+timecode(end,3),20,34)
 if(visualCode){
  g.fillStyle='#ffbd7f';g.fillText('VISUAL CHECK',585,34)
  g.font='bold 38px monospace';g.fillText(visualCode,750,40)
 }
 g.fillStyle='#82f3d1'
 for(let x=0;x<920;x++){
  const lo=Math.floor(x*pcm.length/920),hi=Math.floor((x+1)*pcm.length/920)
  let top=0,bottom=0
  for(let k=lo;k<hi;k++){top=Math.max(top,pcm[k]);bottom=Math.min(bottom,pcm[k])}
  g.fillRect(20+x,105-top*54,1,Math.max(1,(top-bottom)*54))
 }
 const fft=forensics.probe.fft(1024)
 g.fillStyle='#d7ebf4';g.font='15px monospace'
 g.fillText('SPECTROGRAM    60 Hz – 18 kHz   ↑   log frequency',20,184)
 for(let x=0;x<460;x++){
  const power=fft(pcm,Math.floor((x+.5)*pcm.length/460))
  for(let y=0;y<100;y++){
   const freq=60*300**(y/99),k=Math.round(freq*1024/44100)
   const v=clamp((10*Math.log10(power[k]+1e-9)+51)/91,0,1)
   g.fillStyle='rgb('+Math.round(9+245*v*v)+','+Math.round(23+204*v)+','+Math.round(39+115*Math.sin(v*Math.PI))+')'
   g.fillRect(20+x*2,389-y*2,2,2)
  }
 }
 g.fillStyle='#d7ebf4'
 for(let i=0;i<=4;i++)g.fillText(timecode(start+(end-start)*i/4,2),20+211*i,415)
 return c.toDataURL('image/jpeg',.87).split(',')[1]
}
function traceChart(data,rows){
 const c=document.createElement('canvas'),g=c.getContext('2d')
 c.width=1280;c.height=115+48*rows.length
 g.fillStyle='#06151e';g.fillRect(0,0,c.width,c.height)
 g.font='bold 18px monospace';g.fillStyle='#e6f1fa'
 g.fillText('SOURCE USAGE ON TARGET CLOCK    '+data.links.length+' passages    '+timecode(data.length,3),18,30)
 g.font='15px monospace'
 const x=t=>315+915*t/data.length
 for(let k=0;k<=8;k++){
  g.fillStyle='#bad3e3'
  g.fillText(timecode(data.length*k/8,1),x(data.length*k/8)-27,64)
  g.fillStyle='#223747';g.fillRect(x(data.length*k/8),76,1,c.height-86)
 }
 for(const [i,row] of rows.entries()){
  const y=82+48*i
  g.fillStyle=row.color;g.fillText((row.index+1)+'  '+row.asset.name.slice(0,26),15,y+14,282)
  g.fillStyle='#abc3cd';g.fillText(row.links.length?row.links.length+' passages':row.state,15,y+33)
  for(const m of row.links){
   g.fillStyle=row.color;g.fillRect(x(m.at),y+4,Math.max(1,x(m.at+m.duration)-x(m.at)-.8),26)
  }
 }
 return c.toDataURL('image/jpeg',.9).split(',')[1]
}
let lastTrace='',traceRevision=0
function traceSignature(data){
 return JSON.stringify([data.rows.map(r=>[r.asset.id,r.state]),data.links.map(m=>[m.asset,m.at,m.duration,m.sourceStart,m.sourceEnd,m.reverse,m.rate,m.pitch,m.polarity,m.method,m.score])])
}
function traceListeningMedia(data,target,rows){
 const audio=[],clips=[]
 const excerpt=(asset,bounds)=>{
  const pcm=asset.pcm.subarray(frame(bounds[0]),frame(bounds[1]))
  if(!pcm.length)throw Error('A mapped excerpt is empty. Refresh Trace.')
  clips.push(pcm)
  return audio.push(toB64(encodeWav(pcm)))
 }
 const sourceChecks=rows.map(row=>{
  const pair=tracePair(row)
  return {...pair,title:row.asset.name.slice(0,180),wav:[excerpt(target,pair.target),excerpt(row.asset,pair.source)]}
 })
 if(typeof sniffMonitor!=='undefined'&&sniffMonitor)monitorTraceBatch(clips)
 return {sourceChecks,audio,listening:'WAVs are numbered from 1. Each pair is target, then original forward source. Times are seconds on separate clocks. Negative speed is reversed in the target. Listen and call review_sources once for these rows before continuing.'}
}
function saveTraceReviews(project,args,reviewer='Astra'){
 if(!sameLinkAudio(linkIndex,project)||linkIndex.pending||linkIndex.partial||linkIndex.problem||args.mapRevision!==traceRevision)throw Error('Map changed. Call trace_sources again at offset 0.')
 const data=traceData(project,getSourceLinks(project),linkIndex)
 if(traceSignature(data)!==lastTrace)throw Error('Map changed. Call trace_sources again at offset 0.')
 const notes=args.reviews.map(({row,assessment,cue})=>{
  const take=data.rows[row-1]
  if(!take?.links.length)throw Error('Choose a matched row in the current source map.')
  return {...tracePair(take),reviewer,assessment,cue:cue.trim()}
 })
 for(const note of notes){
  const take=data.rows[note.row-1].asset
  const clock=interval=>interval.map(t=>timecode(t,3)).join(' – ')
  const id=studioRun.reviews.get(take)?.id??crypto.randomUUID()
  studioRun.reviews.set(take,{id,note})
  saveInvestigationFinding({id,note:take.name,confidence:reviewer+' · '+note.assessment,start:note.target[0],urls:[],
   reason:note.cue+'\nSource '+clock(note.source)+' → target '+clock(note.target)})
 }
 if(sourceMapOpen())showSourceMap()
 return {savedRows:notes.map(n=>n.row),mapRevision:traceRevision}
}
function traceReview(row){
 if(!row?.links.length||studioRun.project!==p)return
 const note=studioRun.reviews.get(row.asset)?.note
 if(!note)return
 const pair=tracePair(row)
 if(pair.speed===note.speed&&pair.pitch===note.pitch&&pair.polarity===note.polarity&&
  pair.target.every((t,i)=>t===note.target[i])&&pair.source.every((t,i)=>t===note.source[i]))
  return {...pair,reviewer:note.reviewer,assessment:note.assessment,cue:note.cue}
}
async function studioSourceReport(project,offset,valid,wait=24000){
 syncSourceLinks()
 const scan=linkIndex
 if(scan.pending){
  let timer
  try{await Promise.race([scan.done,new Promise<void>(resolve=>timer=setTimeout(resolve,wait))])}
  finally{clearTimeout(timer)}
 }
 if(!valid()||!sameLinkAudio(linkIndex,project))throw Error('Recordings changed. Inspect the current studio again.')
 const data=traceData(project,getSourceLinks(project),linkIndex)
 const signature=traceSignature(data)
 if(signature!==lastTrace){lastTrace=signature;traceRevision++}
 const {rows,limit}=traceBatch(data,offset)
 const report={...traceReport(data,offset,limit),pending:data.pending,mapRevision:traceRevision}
 if(!report.ready)return report
 const chartRows=!offset&&data.rows.length<=24?data.rows:rows
 if(chartRows.length)Object.assign(report,{chart:traceChart(data,chartRows),visual:'Source usage on the target clock for rows '+chartRows.map(r=>r.index+1).join(', ')+'. See sources for all rows.'})
 if(rows.length)Object.assign(report,traceListeningMedia(data,project.target,rows))
 return report
}
