// The target is immutable in Studio. Keep only the newest song's vocal
// estimate in this tab. Derive the backing by subtraction, and never put
// samples, paths or the helper connection in a report or project.
type StemLayer='instrumental'|'vocals'
type StemEstimate={vocals:Float32Array,device:string,checks:Map<StemLayer,Map<PrintID,any>>}
let stemEstimates=new WeakMap<Float32Array,StemEstimate>()
const stemModel='v1-Small'
const stemEnabled=()=>analysisDefaults.stemFission!==false
function currentStemSearch(target,report){
 const check=report.stemFission
 if(report.status!=='complete')return true
 if(!stemEnabled())return check?.status==='disabled'
 return check?.status==='skipped'&&!check.retry||check?.status==='complete'&&stemEstimates.has(target.pcm)
}

// Meta uses eight-second windows with a four-second hop. Align each
// request to that grid. Discard four seconds on each internal edge so
// retained samples have the same context as a continuous separation.
function* stemSections(frames:number){
 const hop=4*44100,size=64*44100
 for(let from=0;from<frames;from+=size-2*hop){
  const to=Math.min(frames,from+size)
  yield {from,to,first:from?from+hop:0,last:to===frames?to:to-hop}
  if(to===frames)return
 }
}
function stemSamples(pcm:Float32Array,vocals:Float32Array,layer:StemLayer,first=0,last=pcm.length){
 if(layer==='vocals')return vocals.subarray(first,last)
 const out=new Float32Array(last-first)
 for(let i=first;i<last;i++)out[i-first]=pcm[i]-vocals[i]
 return out
}
async function hearStemLayer(target,report,layer:StemLayer,first:number,last:number,signal:AbortSignal){
 signal.throwIfAborted()
 const pcm=target.pcm,voice=stemEstimates.get(pcm)?.vocals
 if(!stemEnabled()||!voice||!report?.stemFission?.layers?.includes(layer)||!['vocals','instrumental'].includes(layer)||
    !Number.isSafeInteger(first)||!Number.isSafeInteger(last)||first<0||last>pcm.length||first>=last)
  throw Error('Run the sound search again to hear this layer.')
 // Keep playback edits, fades and WAV encoding separate from the search cache.
 return stemSamples(pcm,voice,layer,first,last).slice()
}
async function separateStemWindows(pcm:Float32Array,helper,signal:AbortSignal,progress){
 const vocals=new Float32Array(pcm.length)
 const parts=[...stemSections(pcm.length)]
 for(const [i,{from,to,first,last}] of parts.entries()){
  signal.throwIfAborted()
  progress('Stem Fission · Separating vocals'+(parts.length>1?' · '+(i+1)+'/'+parts.length:''))
  const estimate=await helper.separate(pcm.subarray(from,to))
  signal.throwIfAborted()
  if(estimate.length!==to-from)throw Error('Incomplete vocal estimate.')
  vocals.set(estimate.subarray(first-from,last-from),first)
 }
 return vocals
}

// A separated sound is a lead only. The original measurement wins at
// overlapping positions on the same record. Other records can coexist,
// and the same sample may appear any number of times elsewhere.
function mergeStemHits(mix,passes,rows,seconds:number){
 const byId=new Map<number,any>(mix.map(g=>[g.id,{...g,cues:g.cues.slice()}]))
 // A full archive transfer and a partial print can use different clocks
 // for one record. An estimate must never replace the observed mix cue
 // just because it happened to match an earlier edition in the index.
 const occupied=new Map<PrintID,any[]>()
 const identity=id=>rows[id].alternateOf||rows[id].archiveOf||rows[id].print
 for(const g of mix){
  const key=identity(g.id)
  occupied.set(key,[...(occupied.get(key)||[]),...g.cues])
 }
 for(const {layer,groups} of passes)for(const hit of groups){
  const row=byId.get(hit.id)||{id:hit.id,possibleSameRecording:false,cues:[]}
  const key=identity(hit.id),taken=occupied.get(key)||[],before=row.cues.length
  for(const cue of hit.cues){
   // Very short single-method alignments can follow separation artifacts.
   // Keep short cuts supported by two detectors on the same time grid.
   if(cue.end-cue.start<1.5&&!cue.landmarkSupport)continue
   if(taken.some(c=>Math.min(c.end,cue.end)-Math.max(c.start,cue.start)>.05))continue
   row.cues.push({...cue,stem:layer})
   taken.push(cue)
  }
  if(row.cues.length===before)continue
  occupied.set(key,taken)
  row.cues.sort((a,b)=>a.start-b.start)
  row.possibleSameRecording||=hit.possibleSameRecording||longRecordingAlignment(row.cues,seconds,rows[hit.id].seconds)
  byId.set(row.id,row)
 }
 return [...byId.values()]
}

async function searchStemLayers(target,rows,original,signal:AbortSignal,progress){
 const pcm:Float32Array=target.pcm,seconds=pcm.length/44100
 const info:any={model:stemModel,status:'skipped'}
 if(!stemEnabled())return {status:'disabled',model:stemModel}
 if(!rows.length||seconds<.5)return info
 // A foreground cue, even one spanning the song, may hide another record.
 // Only skip silent targets. The first pass has already finished here.
 if(!pcm.some(x=>Math.abs(x)>=1/32768))return {...info,problem:'The recording is silent.'}
 let estimate=stemEstimates.get(pcm)
 const passes=[],problems=[]
 try{
  if(!estimate){
   progress('Checking Stem Fission…')
   const web=typeof useBrowserInvestigator==='function'&&useBrowserInvestigator()
   const helper=web?await browserModels.open(signal,progress):await studioBridge.stemSession(signal)
   let vocals
   try{
    signal.throwIfAborted()
    info.device=helper.device
    vocals=await separateStemWindows(pcm,helper,signal,progress)
   }finally{helper.close?.()}
   signal.throwIfAborted()
   estimate={vocals,device:helper.device,checks:new Map()}
   stemEstimates=new WeakMap([[pcm,estimate]])
  }
  info.device=estimate.device
  info.seconds=+seconds.toFixed(3)
  for(const layer of ['instrumental','vocals'] as const){
   signal.throwIfAborted()
   const label=layer==='instrumental'?'Vocals reduced':'Vocals'
   try{
    const plan=planOverlappingSounds(rows,estimate.checks.get(layer))
    const result=plan.fresh.length?await runSignatureWorker(
      stemSamples(pcm,estimate.vocals,layer),[],plan.fresh,signal,
      text=>progress('Stem Fission · '+label+' · '+text),false
    ):{groups:[],searched:0}
    signal.throwIfAborted()
    if(result.searched!==plan.fresh.length)throw Error('Could not check every fingerprint.')
    const {groups,updated,work,landmarkSearched}=plan.combine(result)
    estimate.checks.set(layer,updated)
    if(result.landmarkProblem)problems.push(label+' · '+result.landmarkProblem)
    passes.push({layer,groups,work,landmarkSearched})
   }catch(e){
    signal.throwIfAborted()
    problems.push(label+' · '+(e.message||'Search interrupted.'))
   }
  }
 }catch(e){
  signal.throwIfAborted()
  if(e.name==='SkipSeparation')return {...info,problem:e.message,retry:true}
  return {...info,status:info.device?'error':'unavailable',problem:e.message||'Separation unavailable.'}
 }
 if(!passes.length)return {...info,status:'error',problem:problems.join(' ')}
 const groups=mergeStemHits(original,passes,rows,seconds)
 return {...info,status:problems.length?'partial':'complete',...(problems.length&&{problem:problems.join(' ')}),
  layers:passes.map(p=>p.layer),searched:rows.length,
  checks:passes.map(({layer,work,landmarkSearched})=>({layer,compared:work.compared,reused:work.reused,landmarkSearched})),groups}
}
