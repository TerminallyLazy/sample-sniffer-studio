// Test the same client, tool-result channel and model that will inspect the
// music. Neither answer is in the text returned to the model. The test WAV
// is separate from the producer's audio and never plays on their speakers.
import {execFile} from 'node:child_process'
import {randomInt} from 'node:crypto'
import {mkdtemp,readFile,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {promisify} from 'node:util'

const words='zero one two three four five six seven eight nine'.split(' ')
const digits=()=>Array.from({length:4},()=>randomInt(1,10)).join('')
const run=promisify(execFile)
export async function spokenCheck(code,signal){
 const root=await mkdtemp(join(tmpdir(),'sniffer-check-'))
 try{
  const file=join(root,'check.wav')
  const message='Audio check. '+[...code].map(n=>words[n]).join(', ')+'.'
  await run('/usr/bin/say',['-r','150','-o',file,'--file-format=WAVE','--data-format=LEI16@22050',message],
    {signal,timeout:7000,maxBuffer:65536})
  const audio=await readFile(file)
  if(audio.length<1024||audio.length>700000||audio.toString('ascii',0,4)!=='RIFF')throw Error()
  return audio.toString('base64')
 }catch{
  throw Error('The Mac could not prepare the sound check. Check the system speech voice and retry.')
 }finally{await rm(root,{recursive:true,force:true})}
}

export function mediaGuard({signal,notify,speak=spokenCheck,autoSources=false}){
 let pending=null,testing=false,passed=false,attempts=0,reviewed=false
 let needsLookup=autoSources,resolving=false,lookupRevision=null,searchedVideos=false
 const lookupHint='Check YouTube with search_youtube, record credible sources, then call resolve_sources before finishing.'
 let mapVersion=null,nextPage=0
 let batch=null,saving=false,updating=false,newPrint=false
 const heard=new Set()
 const retry='Request investigate_window again on target, then use confirm_media with the new spoken and printed digits.'
 const failed='Audio and vision were not verified. Retry to reconnect Astra. Your local map is still available.'
 const continueLookup=()=>`Call resolve_sources again with just revision "${lookupRevision}" before reviewing the map.`
 const updateHint='Call update_sound_search again to finish the current sound check.'
 const readMap=()=>lookupRevision!==null?continueLookup():updating?updateHint:reviewed?(needsLookup?lookupHint:'All pages reviewed.'):batch?
  'Listen to each target/source WAV pair. Call review_sources with mapRevision '+batch.revision+' and one listening note for each row '+batch.rows.join(', ')+'.':
  'Call trace_sources with offset '+nextPage+' to review the current map before finishing.'
 const restart=()=>{reviewed=false;nextPage=0;mapVersion=null;batch=null;heard.clear()}
 function missing(){
  restart()
  throw Error('A mapped audio pair or timing row was missing. Call trace_sources again from offset 0.')
 }
 function advance(){
  if(nextPage===null)reviewed=true
 }
 function review(data,offset){
  if(!data?.ready){restart();return}
  // A new reference or an additional measured passage invalidates the
  // earlier page positions. Never accept the last page as the whole map.
  const version=JSON.stringify([data.mapRevision,data.passageCount,data.checkedReferences,data.matchedReferences])
  if(mapVersion!==version){restart();mapVersion=version}
  if(reviewed||batch||offset!==nextPage)return
  const checks=data.sourceChecks??[],matched=data.matchedReferences??0
  if(data.offset!==undefined&&data.offset!==offset)return missing()
  if(data.passages&&(offset+data.passages.length!==(data.nextOffset??data.passageCount)))return missing()
  const rows=checks.map(check=>check.row)
  if(checks.length){
   if(!data.chart||checks.length>4||new Set(rows).size!==checks.length||data.audio?.length!==2*checks.length)return missing()
   for(const [i,check] of checks.entries()){
    const source=data.sources?.[check.row-1]
    if(!source?.passages||source.row!==check.row||source.asset!==check.asset||heard.has(check.row))return missing()
    for(const [j,clock] of [check.target,check.source].entries()){
     const index=i*2+j
     if(check.wav?.[j]!==index+1||!clock||!(clock[1]>clock[0]))return missing()
     const wav=Buffer.from(data.audio[index]||'','base64')
     if(wav.toString('ascii',0,4)!=='RIFF'||wav.toString('ascii',8,12)!=='WAVE'||wav.length!==44+Math.round((clock[1]-clock[0])*44100)*2)return missing()
    }
   }
  }
  nextPage=data.nextOffset??null
  if(nextPage===null){
   const covered=new Set([...heard,...rows])
   if(covered.size!==matched||data.sources?.some(r=>r.passages&&!covered.has(r.row)))return missing()
  }else if(nextPage<=offset)return missing()
  if(rows.length)batch={rows,revision:data.mapRevision,offset}
  else advance()
 }
 return {
  async call(name,args,invoke){
   if(name==='inspect_studio'){
    const data=await invoke()
    // A recovered Codex turn starts with a new guard, but the same
    // browser still owns any unfinished comparison. Verify media anew.
    if(!passed&&data.revision){
     if(autoSources&&data.sourceLookupPending){lookupRevision=data.revision;needsLookup=true}
     else if(data.soundUpdatePending)updating=true
    }
    return {...data,mediaCheck:passed?'verified':retry,mapReview:readMap()}
   }
   if(name==='confirm_media'){
    if(passed)return {verified:true,next:readMap()}
    if(!pending)throw Error(retry)
    const sound=args.sound===pending.sound,picture=args.picture===pending.picture
    pending=null
    if(!sound||!picture){
     const missed=!sound&&!picture?'Audio and vision':!sound?'Audio':'Vision'
     notify(missed+' check failed · '+(attempts<3?'retrying':'reconnect required'))
     return {verified:false,sound,picture,next:attempts<3?retry:failed}
    }
    passed=true
    notify('Audio and vision verified')
    return {verified:true,next:readMap()}
   }
   if(!passed){
    if(attempts>=3)throw Error(failed)
    if(name!=='investigate_window'||args.asset!=='target')throw Error(retry)
    if(testing)throw Error('Finish the current media check first.')
    testing=true;pending=null
    try{
     attempts++
     notify('Checking audio and vision')
     const sound=digits()
     let picture=digits()
     while(picture===sound)picture=digits()
     const check=await speak(sound,signal)
     const data=await invoke(picture)
     if(!data?.audio?.[0]||!data.chart)throw Error('Target WAV or waveform missing. '+retry)
     pending={sound,picture}
     return {...data,audio:[data.audio[0],check],
      mediaCheck:'First WAV is the target. Second WAV is an isolated four-digit sound check. The waveform image has a separate four-digit visual check. Emit and perceive both audio blocks and the chart. Return the two codes via confirm_media. Never infer them from text.'}
    }finally{testing=false}
   }
   // A page can attach sources while a separate fingerprint comparison is
   // still running. Continue that lookup before opening the replacement map.
   const continuing=lookupRevision!==null
   if(resolving)throw Error('Wait for the current resolve_sources call to finish.')
   if(continuing&&(name!=='resolve_sources'||args.revision!==lookupRevision||
      args.queries?.length||args.pages?.length||args.noLead!==undefined))throw Error(continueLookup())
   // The metadata request and offline tools carry no project audio.
   // They can be prepared while the first sound check runs.
   const offline=name==='export_sound_map'&&['request','archive_tool','command_tool'].includes(args.scope)
   if(!reviewed&&!continuing&&!updating&&!offline&&['arrange','place_slice','program_rack','record_finding','history','resolve_sources','search_youtube','find_fingerprint','listen_layer','update_sound_search','search_by_sound','export_sound_map'].includes(name))throw Error(readMap())
   if(updating&&name!=='update_sound_search')throw Error(updateHint)
   if(name==='find_fingerprint'){
    if(!autoSources)throw Error('Public fingerprint lookup is disabled.')
    const data=await invoke()
    if(data.added)newPrint=true
    return data
   }
   if(newPrint&&['search_by_sound','export_sound_map','resolve_sources'].includes(name))
    throw Error('Call update_sound_search to compare the new fingerprints first.')
   if(name==='search_youtube'){
    if(!autoSources)throw Error('YouTube research is disabled.')
    notify(args.playlistsOnly||args.offset?'Searching playlist titles':'Checking playlists and YouTube')
    const data=await invoke()
    searchedVideos=true
    if(data.needsSourceLookup)needsLookup=true
    return {...data,mapReview:readMap()}
   }
   if(name==='resolve_sources'){
    if(!autoSources)throw Error('Automatic source lookup is disabled.')
    if(!continuing&&!searchedVideos&&!args.noLead)throw Error('Check YouTube for the original recording or an audible clue with search_youtube before resolving sources.')
    resolving=true
    try{
     const data=await invoke()
     needsLookup=data.finished!==true
     lookupRevision=needsLookup?data.revision??args.revision:null
     if(data.requiresMapReview)restart()
     const mapReview=readMap()
     if(needsLookup)return {...data,requiresMapReview:false,next:mapReview,mapReview}
     // An earlier page may have changed the map even when this page did not.
     if(!reviewed)return {...data,requiresMapReview:true,next:mapReview,mapReview}
     return {...data,mapReview}
    }finally{resolving=false}
   }
   if(name==='review_sources'){
    const current=batch
    if(!current||saving||args.mapRevision!==current.revision||args.reviews.length!==current.rows.length||
       current.rows.some(row=>!args.reviews.some(r=>r.row===row)))throw Error(readMap())
    saving=true
    try{
     const data=await invoke()
     if(batch!==current)throw Error(readMap())
     if(data?.mapRevision!==current.revision||!current.rows.every(row=>data.savedRows?.includes(row)))return missing()
     for(const row of current.rows)heard.add(row)
     batch=null
     advance()
     return {...data,reviewedSources:heard.size,nextOffset:nextPage,mapReview:readMap()}
    }catch(error){
     if(batch===current)restart()
     throw error
    }finally{saving=false}
   }
   if(name==='trace_sources'&&batch&&(args.offset??0)!==batch.offset)throw Error(readMap())
   const data=await invoke()
   if(autoSources&&name==='record_finding'&&data.needsSourceLookup){
    needsLookup=true
    return {...data,next:lookupHint}
   }
   if(name==='trace_sources'){
    review(data,args.offset??0)
    // Keep the next action and audio key visible even on dense maps.
    const {sourceChecks,nextOffset,...rest}=data
    return {mapReview:readMap(),reviewedSources:heard.size,nextOffset,sourceChecks,...rest}
   }
   if(name==='listen_layer'){
    const ok=data?.chart&&data.layer===args.layer&&data.audio?.length===2&&data.comparisons?.length===2&&
     data.comparisons.every((entry,i)=>{
      const size=Math.round((entry.end-entry.start)*44100)
      const wav=Buffer.from(data.audio[i]||'','base64')
      return entry.wav===i+1&&size>0&&size<=12*44100&&wav.length===44+size*2&&
       wav.toString('ascii',0,4)==='RIFF'&&wav.toString('ascii',8,12)==='WAVE'
     })
    if(!ok)throw Error('Layer comparison incomplete. Check the cue and request both WAVs again.')
   }
   if(name==='update_sound_search'){
    updating=data?.pending===true
    if(data?.finished)newPrint=false
   }
   if(name==='investigate_window'&&(!data?.audio?.[0]||!data?.chart)){
    passed=false;attempts=0;pending=null
    notify('Media delivery check failed · retrying')
    throw Error('Audio or chart missing. '+retry)
   }
   if(['acquire_audio','import_youtube','unload_recordings'].includes(name)||data?.requiresMapReview||name==='history'&&data?.recordingsChanged){
    restart()
    return {...data,mapReview:readMap()}
   }
   return data
  },
  finish(){
   if(!passed)throw Error(failed)
   if(updating||newPrint)throw Error('The sound check is still in progress. Resume to finish it.')
   if(needsLookup||resolving)throw Error('Astra has not finished checking source recordings. Resume to resolve the remaining leads.')
   if(!reviewed)throw Error('Astra did not review the latest source map. Resume to check all recordings.')
  }
 }
}
