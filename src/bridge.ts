// Old programs may store edge offsets in addition to the assigned zone.
// Expose the audible boundaries in the same source coordinates used by map.
function rackPadRegion(project:Project,bank:any,pad:number){
 const z=bank.zones[pad]
 if(!z)return null
 const params=bank.params[pad]
 return {asset:z.asset===project.target.id?'target':z.asset,
   start:Math.round((z.start+(params.trimStart??0))*44100)/44100,
   end:Math.round((z.end-(params.trimEnd??0))*44100)/44100}
}
// Build a complete proposed edit before touching the rack or undo history.
// Never clone the source recordings. They can be hundreds of MB each.
function editedRack(project:Project,edits:any[]){
 const guard=(ok:any)=>{if(!ok)throw Error('Invalid rack edit. Check the active bank, source range and control limits.')}
 const range=(x:any,a:number,b:number)=>Number.isFinite(x)&&x>=a&&x<=b
 const index=(x:any,n=16)=>Number.isInteger(x)&&x>=0&&x<n
 const limits={level:[0,2],pan:[-1,1],filter:[60,20000],drive:[0,1],compression:[0,1],delay:[0,1],reverb:[0,1]}
 guard(project.program&&project.groove&&Array.isArray(edits)&&edits.length>=1&&edits.length<=64)
 const {program,groove:g}=structuredClone({program:project.program,groove:project.groove})
 const bank=program.banks[program.bank]
 for(const edit of edits){
  guard(edit&&typeof edit==='object'&&!Array.isArray(edit))
  const {op,pad,asset,start,end,voice,index:i,step,velocity,kit,enabled,bus,param,value,clear}=edit
  const fields=(keys:string)=>guard(Object.keys(edit).every(k=>k==='op'||keys.split(' ').includes(k)))
  if(op==='map'||op==='pad'){
   const keys='pad pitch rate gain reverse loop start end'
   fields(op==='map'?keys+' asset':keys)
   guard(index(pad))
   if(op==='pad')guard(bank.zones[pad]&&Object.keys(edit).length>2)
   if(op==='map'||start!==undefined||end!==undefined){
    const prior=op==='pad'?rackPadRegion(project,bank,pad):null
    const source=prior?prior.asset:asset
    const left=start===undefined?prior?.start:start,right=end===undefined?prior?.end:end
    const ref=source==='target'?project.target:project.refs.find(a=>a.id===source)
    guard(ref&&range(left,0,ref.pcm.length/44100)&&range(right,left+.025,Math.min(left+12,ref.pcm.length/44100)))
    bank.zones[pad]={id:zoneId(pad),asset:ref.id,start:Math.round(left*44100)/44100,end:Math.round(right*44100)/44100}
    if(op==='map')bank.params[pad]=blankPad()
    else{
     bank.zones[pad].cropped=true
     bank.params[pad].trimStart=bank.params[pad].trimEnd=0
    }
   }
   for(const [key,[lo,hi]] of Object.entries({pitch:[-24,24],rate:[.25,2.5],gain:[0,2]})){
    if(Object.hasOwn(edit,key)){guard(range(edit[key],lo,hi));bank.params[pad][key]=edit[key]}
   }
   for(const key of ['reverse','loop']){
    if(Object.hasOwn(edit,key)){guard(typeof edit[key]==='boolean');bank.params[pad][key]=edit[key]}
   }
  }else if(op==='step'){
   fields(voice==='pad'?'voice index step velocity pitch':'voice index step velocity')
   guard(index(step)&&range(velocity,0,1))
   if(voice==='synth'){
    guard(Number.isInteger(i)&&range(i,24,96)&&(velocity===0||velocity===1))
    const chord=g.notes[step].filter(n=>n!==i)
    if(velocity){guard(chord.length<8);chord.push(i)}
    g.notes[step]=chord
   }else if(voice==='drum'){
    guard(index(i,8));g.drums[i][step]=velocity
   }else{
    guard(voice==='pad'&&index(i)&&(!velocity||bank.zones[i])&&(edit.pitch===undefined||range(edit.pitch,-24,24)))
    if(velocity&&g.mono!==false)for(let other=0;other<16;other++)if(i!==other){
      g.pads[other][step]=0;g.padPitch[other][step]=0
    }
    g.pads[i][step]=velocity
    g.padPitch[i][step]=velocity?(edit.pitch??g.padPitch[i][step]):0
   }
  }else if(op==='pattern'){
   fields('kit enabled mono')
   guard(kit!==undefined||enabled!==undefined||edit.mono!==undefined)
   if(edit.mono!==undefined){guard(typeof edit.mono==='boolean');g.mono=edit.mono}
   if(kit!==undefined){guard(kit==='808'||kit==='909');g.kit=kit}
   if(enabled!==undefined){guard(typeof enabled==='boolean');g.enabled=enabled}
  }else if(op==='channel'){
   fields('bus param value step clear')
   guard(typeof bus==='string'&&Object.hasOwn(g.channels,bus)&&typeof param==='string'&&Object.hasOwn(limits,param))
   const [lo,hi]=limits[param]
   guard(clear===undefined||typeof clear==='boolean')
   guard(clear?index(step)&&value===undefined:range(value,lo,hi))
   if(step===undefined)g.channels[bus][param]=value
   else{guard(index(step));g.channels[bus].auto[param][step]=clear?null:value}
  }else guard(false)
 }
 g.padMap=bank.zones.map(z=>z?.id||'')
 g.padParams=bank.params
 return {program,groove:g}
}
function activeRackState(project:Project){
 if(!project.program||!project.groove)return undefined
 const {bank,banks}=project.program
 const {enabled,kit,drums,pads,padPitch,notes,channels,mono}=project.groove
 const {zones,params}=banks[bank]
 const regions=zones.map((_,pad)=>rackPadRegion(project,banks[bank],pad))
 return {bank,zones,regions,params:params.map(v=>({...v,loop:v.loop===true})),mono:mono!==false,enabled,kit,drums,pads,padPitch,notes,channels}
}

// Live control stays off in the standalone file. Only the loopback server
// inserts this marker. No endpoint accepts arbitrary selectors or commands.
const studioBridge = (() => {
  const mark = document.querySelector('meta[name="sniffer-bridge"]') as HTMLMetaElement|null
  const available = !!mark && location.protocol==='http:' && location.hostname==='127.0.0.1'
  // Only the local page gets the general bridge (VST, MCP and optional API mode).
  const hosted=location.origin==='https://sample-sniffer-studio.terminallylazy.chatgpt.site'
  const codexAvailable=hosted||available&&mark.dataset.codex==='1'
  const remote='http://127.0.0.1:8787/bridge/'
  let siteNonce='',phase='',startedAt=0,knownHelperVersion=0
  const offline=()=>Object.assign(Error('Could not reach Sample Sniffer on this Mac.'),{code:'COMPANION_OFFLINE'})
  async function connectMac(signal?:AbortSignal){
    check(hosted,'The Mac connection is only available on the Sample Sniffer Site.')
    const limit=AbortSignal.timeout(12000)
    try{
      const r=await fetch(remote+'connect',{method:'POST',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',
        headers:{'Content-Type':'application/json','X-Studio-Client':'sample-sniffer'},body:'{}',
        signal:signal?AbortSignal.any([limit,signal]):limit})
      const meta=await r.json()
      if(!r.ok||meta.codex!==true||typeof meta.nonce!=='string'||!/^[a-f0-9]{64}$/.test(meta.nonce))throw offline()
      knownHelperVersion=Number.isSafeInteger(meta.companion)?meta.companion:0
      return {nonce:meta.nonce,companion:knownHelperVersion}
    }catch{throw offline()}
  }
  async function candidate(youtubeId:string,signal:AbortSignal){
    const s=current
    check(s?.codex&&analysis?.approved.some(t=>t.id===youtubeId)&&!analysis.canceled&&p===s.project,'This link was not submitted for this analysis.')
    return fetch((hosted?remote:'/bridge/')+'candidate',{method:'POST',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal,
     headers:{'Content-Type':'application/json','X-Studio-Nonce':hosted?siteNonce:mark.content},body:JSON.stringify({id:s.id,youtubeId})})
  }
  async function importTrack(id:string,signal:AbortSignal){
    check(hosted&&!current&&!analysis&&validYouTubeId(id),'Finish the current analysis first.')
    const helper=await connectMac(signal)
    check(helper.companion>=18,'Update to Mac helper v28 to import links.')
    return fetch(remote+'import-track',{method:'POST',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal,
     headers:{'Content-Type':'application/json','X-Studio-Nonce':helper.nonce},body:JSON.stringify({id,approved:true})})
  }
  async function collectionTitles(input,signal:AbortSignal){
    if(hosted&&typeof useBrowserInvestigator==='function'&&useBrowserInvestigator())
     throw Error('This browser can search the bundled playlists and imported catalogs. Refreshing YouTube titles requires the optional Mac helper.')
    check((hosted||available)&&!current&&!analysis,'Use the Mac helper when no investigation is running.')
    const helper=hosted?await connectMac(signal):null
    if(hosted)check(helper.companion>=22,'Update the Mac helper to read collections.')
    const response=await fetch((hosted?remote:'/bridge/')+'collection',{method:'POST',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',
      signal:AbortSignal.any([signal,AbortSignal.timeout(39000)]),
      headers:{'Content-Type':'application/json','X-Studio-Nonce':hosted?helper.nonce:mark.content},body:JSON.stringify(input)})
    const data=await response.json()
    if(!response.ok)throw Object.assign(Error(data.error||'Could not read this public playlist.'),{unavailable:response.status===422})
    return data
  }
  async function toolInventory(signal:AbortSignal){
    check(hosted||available,'Open Studio with the Mac helper to check tools.')
    const helper=hosted?await connectMac(signal):null
    if(hosted&&helper.companion<24)throw Error('Update the Mac helper to v28 to check tools.')
    const res=await fetch((hosted?remote:'/bridge/')+'inventory',{method:'POST',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',
     signal:AbortSignal.any([signal,AbortSignal.timeout(10000)]),
     headers:{'Content-Type':'application/json','X-Studio-Nonce':hosted?helper.nonce:mark.content},body:'{}'})
    const info=await res.json()
    if(!res.ok||!Array.isArray(info.tools))throw Error('Check the Mac helper version and try again.')
    return info
  }
  // A helper connection is bound to this scan. PCM never travels to the
  // hosted app server, a model provider, an API client or a catalog service.
  async function stemSession(signal:AbortSignal){
    check(hosted||available,'Open the Mac studio or connect Mac helper v28.')
    const helper=hosted?await connectMac(signal):null
    if(helper)check(helper.companion>=28,'Update to Mac helper v28 for Stem Fission.')
    const request=(path:string,pcm?:Float32Array)=>fetch((hosted?remote:'/bridge/')+path,{
      method:'POST',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',cache:'no-store',
      signal:pcm?signal:AbortSignal.any([signal,AbortSignal.timeout(10000)]),
      headers:{'Content-Type':pcm?'application/octet-stream':'application/json','X-Studio-Nonce':hosted?helper.nonce:mark.content},
      body:pcm||'{}'
    })
    const status=await request('stem-status')
    check(status.ok,'Update to Mac helper v28 for Stem Fission.')
    const info=await status.json()
    check(info?.model==='v1-Small'&&info.ready===true&&['mps','cpu'].includes(info.device),'Open Set Up Stem Fission.command on this Mac.')
    return {device:info.device,async separate(pcm:Float32Array){
      signal.throwIfAborted()
      const result=await request('stem-fission',pcm)
      check(result.ok&&result.headers.get('Content-Type')==='application/octet-stream',
        result.status===409?'Stem Fission is busy. Retry when the other scan finishes.':'The Mac helper could not separate this audio.')
      const bytes=await result.arrayBuffer()
      signal.throwIfAborted()
      check(bytes.byteLength===pcm.byteLength,'Stem Fission returned an incomplete estimate.')
      const estimate=new Float32Array(bytes)
      for(let i=0;i<estimate.length;i++)if(!Number.isFinite(estimate[i]))throw Error('Invalid Stem Fission estimate.')
      return estimate
    }}
  }
  async function shelfPost(data,signal:AbortSignal){
    check(hosted||available,'Connect Mac helper v28 to use this tool.')
    const helper=hosted&&!((current||opening)&&siteNonce)?await connectMac(signal):null
    if(helper)check(helper.companion>=27,'Update the Mac helper to v28.')
    const res=await fetch((hosted?remote:'/bridge/')+'transfer-shelf',{method:'POST',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',
     signal:AbortSignal.any([signal,AbortSignal.timeout(40000)]),
     headers:{'Content-Type':'application/json','X-Studio-Nonce':hosted?(helper?.nonce||siteNonce):mark.content},body:JSON.stringify(data)})
    const result=await res.json()
    if(!res.ok)throw Error(result.error||'Check the Mac helper and try again.')
    return result
  }
  async function collectionFingerprint(row,signal:AbortSignal){
    if(hosted&&typeof useBrowserInvestigator==='function'&&useBrowserInvestigator()){
      check(!current&&!analysis,'Finish the investigation before checking another fingerprint.')
      return browserFingerprint(row,signal)
    }
    check((hosted||available)&&!current&&!analysis,'Use the Mac helper while no investigation is running.')
    const helper=hosted?await connectMac(signal):null
    if(hosted)check(helper.companion>=(row.recordingId?24:23),'Update the Mac helper to v28 to look up fingerprints.')
    const {id,title,channel,seconds}=row
    const result=await fetch((hosted?remote:'/bridge/')+'fingerprint',{method:'POST',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',
      signal:AbortSignal.any([signal,AbortSignal.timeout(205000)]),
      headers:{'Content-Type':'application/json','X-Studio-Nonce':hosted?helper.nonce:mark.content},body:JSON.stringify(row.recordingId?{recordingId:row.recordingId}:{id,title,channel,seconds})})
    const data=await result.json()
    if(!result.ok)throw Error(data.error||'Could not look up a fingerprint.')
    return data
  }
  type VideoLead={youtubeId:string,title:string,page:string,expires:number,revision:string,crate:RecordCrate,cue?:number}
  type SourceProgress=ReturnType<ReturnType<typeof newSourceLookup>['summary']>
  type Investigation={shelf?:Awaited<ReturnType<typeof syncTransferShelf>>,playlistRows:Map<string,SourceVideo>,directoryRows?:Set<string>,downloads:Set<string>,archive?:ReturnType<typeof archiveReview>,clues?:ReturnType<typeof beginSoundClues>,printSearch?:ReturnType<typeof newCitedPrintSearch>,videoIds:Set<string>,broadCrates:boolean,lookup?:ReturnType<typeof newSourceLookup>,
    pendingLookup?:{summary:SourceProgress,audio?:SourceProgress,review:boolean},mapRevision?:number,credits:boolean,discovery?:ReturnType<typeof newCrateSearch>,canceled:boolean,direction:string,online:boolean,keys:Set<string>,youtube:boolean,approved:CrateTrack[],limitMinutes:number,
    leads:Map<string,VideoLead>,linkErrors:Map<string,string>,lookups:number,imports:number,abort:AbortController}
  let analysis:Investigation|null=null
  const hasKey = available && mark.dataset.key==='1'
  type Session = {id:string,expires:number,project:Project,mcp:boolean,audio:boolean,timer?:any,browser?:boolean,codex:boolean,own:any[],signature:string}
  let current:Session|null=null, opening=false, requesting=false
  let workspace=()=>({}), control=(args:any):any=>{throw Error('No workspace control attached.')}
  let lastSignature='',revision=''
  const event=(kind:string,message:string)=>window.dispatchEvent(new CustomEvent('studio-bridge',{detail:{kind,message}}))
  function check(ok:any,reason:string) {if (!ok) throw Error(reason)}
  function ready() {
    check(!busy && !!p.target.pcm.length,'Wait for the project to load.')
  }
  // A reference replaced under its old ID must also invalidate pending edits.
  const identities=new WeakMap<Float32Array,number>()
  let sequence=0
  function recordingKey(a:AudioAsset){
    if(!identities.has(a.pcm))identities.set(a.pcm,++sequence)
    return [a.id,a.name,identities.get(a.pcm)]
  }
  const revisionKey=()=>analysis?JSON.stringify([stamp(),p.slices,p.program,p.groove,p.bpm,p.traceEdits,recordingKey(p.target),p.refs.map(recordingKey),p.backing?.map(recordingKey)]):stamp()
  function state(offset=0) {
    const signature=revisionKey()
    if (!revision||signature!==lastSignature) {
      revision=crypto.randomUUID()
      lastSignature=signature
    }
    const clips=ordered().slice(offset,offset+64).map(({alternatives,...clip})=>({...clip,duration:duration(clip)}))
    const slices=p.slices.slice(offset,offset+64)
    return {revision,seconds:projectEnd(),bpm:p.bpm,mode,playing,position:currentTime(),looping,range:p.range,selected,
      undo:undoStack.length,redo:redoStack.length,offset,clipCount:p.clips.length,sliceCount:p.slices.length,
      clips,slices,workspace:workspace(),mixDerived:isMix()}
  }
  function findClip(key:string) {
    const clip=p.clips.find(c=>c.id===key)
    check(clip,'Unknown clip. Inspect the studio again.')
    return clip!
  }
  function excerpt(c:Chop) {
    const max=frame(3)
    const audio=[p.target.pcm.subarray(frame(c.at),frame(c.at)+Math.min(max,frame(duration(c)))),
      cutAudio(getSlice(c.slice)).subarray(0,max),rendered(c).subarray(0,max)]
    const labels=['Target','Raw source','Rebuilt chop']
    return {clip:c.id,order:labels.filter((_,i)=>audio[i].length),secondsPerExcerpt:3,
      audio:audio.filter(a=>a.length).map(a=>toB64(encodeWav(a)))}
  }
  function audioSelection() {
    const start=region()[0],end=Math.min(region()[1],start+12)
    const recordings:any[]=[]
    function add(label,pcm) {
      if (pcm.length) recordings.push({label,data:toB64(encodeWav(pcm))})
    }
    add('Target from '+start+'s',p.target.pcm.subarray(frame(start),frame(end)))
    if (p.clips.length) add('Rebuild from '+start+'s',mix().subarray(frame(start),frame(end)))
    const c=getSel()
    if (c) add('Selected raw slice '+c.slice,cutAudio(getSlice(c.slice)).subarray(0,frame(3)))
    return recordings
  }
  // The relay validates the tool schema. Check project-dependent constraints
  // on a detached copy before touching the live undo stack.
  function arrange(edits:any[]) {
    const list=structuredClone(p.clips)
    let focus=selected
    for (const edit of edits) {
      let c=list.find(clip=>clip.id===edit.clip)
      if (edit.op==='insert') {
        check(edit.clip===undefined && getSlice(edit.slice) && Number.isFinite(edit.at),'Insert requires a valid slice and start time.')
        c={id:id(),slice:edit.slice,at:edit.at,reverse:false,pitch:0,rate:1,gain:1,score:0}
        list.push(c)
      } else {
        if (!c) throw Error('Unknown clip. Inspect the studio again.')
        if (edit.op==='remove') {
          check(Object.keys(edit).length===2,'Remove accepts only a clip ID.')
          list.splice(list.indexOf(c),1)
          continue
        }
        if (edit.op==='split') {
          check(Object.keys(edit).length===3&&Number.isFinite(edit.at),'Split requires only clip and at.')
          const at=frame(edit.at)/44100,x=at-c.at,length=duration(c)
          check(x>=.02&&x<=length-.02,'Leave at least 20 ms on each side of the split.')
          const right={...c,id:id(),at,edited:true}
          const head=c.reverse?'trimEnd':'trimStart',tail=c.reverse?'trimStart':'trimEnd'
          right[head]=(c[head]||0)+x*c.rate
          c[tail]=(c[tail]||0)+(length-x)*c.rate
          c.edited=true
          list.push(right);focus=right.id
          continue
        }
        if (edit.op==='duplicate') {
          check(Number.isFinite(edit.at),'Duplicate requires a start time.')
          c={...c,id:id()}
          list.push(c)
        } else check(edit.op==='set'&&Object.keys(edit).length>2,'Specify an edit.')
      }
      if (edit.slice!==undefined&&c.slice!==edit.slice) {
        check(getSlice(edit.slice),'Unknown slice.')
        c.slice=edit.slice;c.trimStart=0;c.trimEnd=0;c.score=0
      }
      for (const key of ['at','pitch','rate','gain','reverse','mute','solo','trimStart','trimEnd','fade']) {
        if (edit[key]!==undefined) c[key]=['at','trimStart','trimEnd','fade'].includes(key)?frame(edit[key])/44100:edit[key]
      }
      c.edited=true;c.confirmed=false;focus=c.id
    }
    check(list.length<=4096,'Too many placements.')
    let total=0
    for (const c of list) {
      const length=duration(c)
      check(length>0&&length*Math.max(1,2**(-c.pitch/12))<=300,'Invalid trim or clip duration.')
      total+=length
    }
    check(total<=7200,'Too much overlapping audio.')
    commit(()=>{p.clips=list.sort((a,b)=>a.at-b.at);selected=focus;allCopies=false})
  }
  function transport(args:any) {
    const {action,mode:next,at,end,clip,sound}=args
    if (action==='select'||action==='audition') {
      const c=findClip(clip);pick(c,false)
      if (action==='audition') preview(c,sound||'clip')
      return
    }
    if (action==='seek') {
      check(Number.isFinite(at)&&at<=projectEnd(),'Seek needs an in-range time.')
      seek(at)
    } else if (action==='loop'||action==='unloop') {
      const loop=action==='loop'
      if (loop && (at!==undefined||end!==undefined)) {
        check(at>=0&&end<=projectEnd()&&end-at>=.025,'Select an in-range loop of at least 25 ms.')
        p.range=[frame(at)/44100,frame(end)/44100]
      }
      if (!loop) p.range=null
      looping=loop
      seek(loop?region()[0]:currentTime());render()
    } else if (action==='play'||action==='mode') {
      check(next||action==='play','Choose a playback mode.')
      check((next||mode)!=='rebuild'||p.clips.length,'No rebuild to play.')
      changeMode(next||mode,action==='play')
    } else {
      check(action==='pause'||action==='stop','Unknown transport action.')
      silence()
      if (action==='stop') pos=mode==='source'?sourceStart:region()[0]
      render()
    }
  }
  function recording(asset:string) {
    const raw=asset==='target'?p.target:p.refs.find(a=>a.id===asset)
    check(raw,'Choose target or a supplied reference ID.')
    return raw!
  }
  function recordings() {
    const named=(a:AudioAsset,asset:string)=>({asset,id:a.id,title:a.name.slice(0,512),duration:secs(a),...(a.youtube&&{youtube:a.youtube}),...(a.source&&{license:a.source.license,page:a.source.page}),video:typeof hasStudioVideo==='function'&&hasStudioVideo(a.id)})
    return [named(p.target,'target'),...p.refs.map(a=>named(a,a.id)),{asset:'rebuild',duration:projectEnd()}]
  }
  function measure(args:any) {
    const {asset,start,duration:span,band='full'}=args
    const rebuild=asset==='rebuild'
    const signal=rebuild?null:recording(asset)!.pcm
    const end=Math.min(start+span,rebuild?projectEnd():signal!.length/44100)
    check(frame(end)>frame(start),'Choose a start within this recording.')
    const filtered=(signal:Float32Array)=>band==='full'?signal:forensics.isolate(signal,band)
    const pcm=filtered(rebuild?renderMix(assets(),p.slices,p.clips,start,end):signal!.subarray(frame(start),frame(end)))
    const target=filtered(p.target.pcm.subarray(frame(start),frame(end)))
    let power=0,reference=0,overlap=0,sum=0,difference=0,peak=0
    const envelope=[]
    for (let i=0;i<pcm.length;i++) {
      const x=pcm[i],y=target[i]
      power+=x*x;peak=Math.max(peak,Math.abs(x))
      const j=Math.floor(i/4410)
      envelope[j]=(envelope[j]||0)+x*x
      if (i<target.length) {
        reference+=y*y;overlap+=x*x;sum+=x*y;difference+=(x-y)**2
      }
    }
    const db=(n:number)=>Math.round(10*Math.log10(Math.max(1e-12,n))*10)/10
    return {asset,start,end,band,peak:+peak.toFixed(4),rmsDbfs:db(power/pcm.length),
      rmsDbfsPer100ms:envelope.map((e,i)=>db(e/Math.min(4410,pcm.length-4410*i))),
      ...(rebuild&&target.length?{preMaster:true,comparison:'Same-time target, including unrelated layers. Correlation is not a source credit.',
        normalizedDotProduct:reference&&overlap?+(sum/Math.sqrt(reference*overlap)).toFixed(5):null,
        residualDbfs:db(difference/target.length),comparedSeconds:target.length/44100}:{})}
  }
  async function inspectWindow(s:Session,args:any,visualCode='') {
    // The first perception check includes the actual picture track when
    // present. Audio-only sessions still receive a chart of every excerpt.
    if(visualCode&&typeof hasStudioVideo==='function'&&hasStudioVideo(args.asset))args={...args,frames:true}
    const levels=measure(args)
    const media=typeof investigationMedia==='function'?await investigationMedia(args):
      {wav:toB64(encodeWav((args.asset==='rebuild'?mix():recording(args.asset).pcm).subarray(frame(args.start),frame(levels.end))))}
    const {wav,stills=[],spectrum}=media
    check(s===current&&p===s.project&&analysis&&!analysis.canceled,'Session closed.')
    check(typeof wav==='string'&&wav.length>0&&wav.length<2e6,'Invalid audio window.')
    if(typeof auditionEvidence==='function')auditionEvidence(args,media)
    const chart=typeof studioChart==='function'&&media.pcm?.length?studioChart(media.pcm,args.start,visualCode):undefined
    return {...levels,spectrum,audio:[wav],stills:args.frames?stills.slice(0,8):[],
      ...(chart&&{chart,visual:'Waveform and spectrogram of the returned audio, followed by any available video frames.'}),
      ...(media.videoNotice&&{videoNotice:media.videoNotice})}
  }
  function closeVideoTitle(query:string,title:string,author:string){
    const words=(s:string)=>s.normalize('NFKD').toLowerCase().replace(/\p{M}+/gu,'').match(/[\p{L}\p{N}]+/gu)||[]
    const requested=[...new Set(words(query))]
    const name=words(title),credits=new Set([...name,...words(author)])
    // A channel match alone does not establish that this is the requested track.
    if(requested.length===1)return name.length===1&&name[0]===requested[0]
    return requested.some(w=>name.includes(w))&&requested.every(w=>credits.has(w))
  }
  function videoDeadline(job:Investigation,deadline:number,millis:number){
    const left=Math.min(deadline-Date.now()-2000,millis)
    check(left>0,'The public recording request expired.')
    return AbortSignal.any([job.abort.signal,AbortSignal.timeout(left)])
  }
  async function videoLead(job:Investigation,query:string,youtubeId:string,deadline:number,valid:()=>boolean){
    const track=job.approved.find(t=>t.id===youtubeId)
    check(track,'Use a YouTube link from the submitted request.')
    check(typeof youtubeId==='string'&&/^[A-Za-z0-9_-]{11}$/.test(youtubeId),'Choose a single public video ID.')
    check(!assets().some(a=>a.youtube?.id===youtubeId),'This video is already in the project.')
    check(job.lookups<12,'All twelve public video checks have been used.')
    job.lookups++
    const crate=crateView(),page=crateLink(track)
    event('status','Checking public video · '+query)
    const signal=videoDeadline(job,deadline,8000)
    const response=await fetch('https://www.youtube.com/oembed?format=json&url='+encodeURIComponent(page),
      {redirect:'error',credentials:'omit',referrerPolicy:'no-referrer',signal})
    check(response.ok,'Public video details were unavailable. Keep this as a web lead.')
    const data=await response.json()
    const title=crateLabel(data?.title),author=crateLabel(data?.author_name)
    check(valid()&&!signal.aborted&&crate===crateView(),'Investigation ended or the project or crate changed.')
    const {revision}=state()
    if(!title||!closeVideoTitle(query,title,author))return {results:[],revision,reason:'The video title does not match the requested recording closely enough.'}
    const key=crypto.randomUUID()
    for(const [k,lead] of job.leads)if(lead.youtubeId===youtubeId)job.leads.delete(k)
    job.leads.set(key,{youtubeId,title,page,expires:Date.now()+90000,revision,crate,cue:track.start})
    return {revision,results:[{key,title,author,page,seconds:null,provider:'YouTube',status:'Unverified public lead'}]}
  }
  async function acquireVideo(job:Investigation,key:string,lead:VideoLead,deadline:number,valid:()=>boolean){
    const {youtubeId,title,page,crate}=lead
    check(job.youtube&&lead.expires>Date.now()&&lead.revision===state().revision&&crate===crateView(),'Refresh this video discovery after changing the project or crate, or when the key expires.')
    const inactive=p.backing?.find(a=>a.youtube?.id===youtubeId&&a.youtube.start===lead.cue)
    if(inactive){
      check(valid(),'The project changed before restoring the reference.')
      attachReferences([inactive])
      resetSniff();render()
      return {asset:inactive.id,name:inactive.name,seconds:secs(inactive),page,license:undefined,storage:Promise.resolve('project take')}
    }
    check(assets().length<=128,'The reference list is full.')
    check(!assets().some(a=>a.youtube?.id===youtubeId),'This recording is already in the project.')
    const signal=videoDeadline(job,deadline,225000)
    const stillValid=()=>valid()&&!signal.aborted&&crate===crateView()&&!drag&&!story
    job.leads.delete(key)
    // A different cue may be a short, unrelated capture of the same upload.
    const tracks=()=>crate.tracks.filter(t=>!t.isPlaylist&&t.id===youtubeId&&(lead.cue===undefined||t.start===lead.cue)).sort((a,b)=>a.start-b.start)
    await linkStore.ready(crate)
    check(stillValid(),'Public import canceled or studio changed.')
    const saved=tracks().map(t=>linkStore.peek(crate,t)).find(Boolean)
    if(!saved){
      check(job.imports<Math.max(4,job.approved.length),'The submitted video import limit has been reached.')
      check(tracks().length||crate.tracks.length<crateLimit,'Make room in the crate before collecting another recording.')
      job.imports++
    }
    event('status',(saved?'Opening saved take · ':'Opening public recording · ')+title)
    const media=saved||await directLinkMedia(crateTrack(youtubeId),false,signal)
    check(stillValid(),'Public import canceled or studio changed.')
    check(media.duration>0&&media.duration<=1080,'Choose a recording up to eighteen minutes long.')
    const a:AudioAsset='decoded' in media?media.decoded:await decodeLinkRow(media,title)
    const seconds=secs(a)
    check(seconds>0&&seconds<=1080&&assets().reduce((n,b)=>n+secs(b),seconds)<=projectAudioSeconds,'Keep the combined audio under 60 minutes.')
    check(stillValid(),'The studio changed while opening this recording.')
    check(!assets().some(b=>b.id===a.id||b.youtube?.id===youtubeId||b.pcm.length===a.pcm.length&&b.pcm.every((x,i)=>x===a.pcm[i])),
      'That audio is already the song or a reference. Try a different source recording.')
    const links=tracks()
    check(links.map(t=>linkStore.peek(crate,t)).find(Boolean)===saved,'A saved take changed. Check this candidate again.')
    const track=saved?links.find(t=>t.start===saved.start)!:links[0]||{...crateTrack(youtubeId,false,lead.cue||0),title}
    if(!links.length){
      check(insertCrateTracks(crate,[track]).length,'The crate is full.')
      saveCrates()
    }else if(!track.custom&&track.title===crateTrack(youtubeId).title){
      track.title=title;saveCrates()
    }
    a.name=title
    if(!saved)a.youtube={id:youtubeId,start:track.start,offset:0}
    p.refs.push(a);dirty=true
    if(typeof referenceArrived==='function')referenceArrived(a)
    // Save only after the same revision and duplicate checks as the attachment.
    // Keep the usable recording even if persistent storage becomes unavailable.
    const storage=saved?Promise.resolve('existing take'):
      linkStore.save(crate,track,{file:media.file,title,duration:seconds,offset:0})
        .then(row=>row.session?'session only':'saved').catch(()=>'reference only')
    sniffSession++;sniffRunning=false;sniffResidual=false;sniffRank=null;sniffChoice=0
    saveInvestigationFinding({id:id(),note:title,reason:'Public YouTube recording opened for comparison. Verify the sound and version.',confidence:'web lead',urls:[page]})
    render()
    return {asset:a.id,name:a.name,seconds,page,license:undefined,storage}
  }
  async function catalog(s:Session,cmd:any,preparing=false){
    const job=analysis,{name,args,deadline}=cmd
    const direct=name==='import_youtube'
    check(direct?job?.youtube:job?.online,'Online audio is off for this investigation.')
    const active=()=>current===s&&p===s.project&&analysis===job&&!job.canceled&&Date.now()<Math.min(deadline,s.expires)
    const valid=()=>active()&&!busy&&s.signature===revisionKey()
    check(valid(),'The project changed. Stop and review the session.')
    if(name==='discover_audio'){
      const query=args.query.trim(),take=args.take??5
      if(args.youtubeId!==undefined)return videoLead(job,query,args.youtubeId,Math.min(deadline,s.expires),valid)
      const provider=args.provider??'both',providers:CatalogProviderReport[]=[]
      const label=provider==='commons'?'Wikimedia Commons':provider==='archive'?'Internet Archive':'Wikimedia Commons and Internet Archive'
      event('status','Searching '+label+' · '+query)
      const found=await discoverAudio(query,take,valid,provider,job.abort.signal,providers)
      check(valid(),'Catalog search canceled or project changed.')
      const results=found.slice(0,take).map(({key,title,license,page,seconds})=>{
        check(typeof key==='string'&&/^[A-Za-z0-9-]{1,64}$/.test(key),'Invalid catalog key.')
        job.keys.add(key)
        return {key,title,license,page,seconds}
      })
      return {results,providers,revision:state().revision}
    }
    check(args.revision===state().revision,'Inspect the current revision before adding a recording.')
    let lead=job.leads.get(args.key)
    if(direct){
      const track=job.approved.find(t=>t.id===args.youtubeId)
      check(track,'Use a video ID from approvedYouTube.')
      const crate=crateView(),page=crateLink(track)
      const loaded=assets().find(a=>a.youtube?.id===track.id)
      if(loaded===p.target)throw Error('This link is the target song.')
      if(loaded&&loaded.youtube.start!==track.start)throw Error('Another take of this video is loaded at a different cue. Unload that take before changing it.')
      if(loaded&&p.refs.includes(loaded))throw Error('Already attached as '+loaded.id+'.')
      let title=loaded?.name||crate.tracks.find(t=>t.id===track.id&&t.start===track.start)?.title
      // A pasted link is already exact. Missing oEmbed data, localized
      // titles and punctuation must not prevent loading the approved ID.
      if(!loaded&&(!title||title===track.title))try{
        const meta=await fetch('https://www.youtube.com/oembed?format=json&url='+encodeURIComponent(page),
          {redirect:'error',credentials:'omit',referrerPolicy:'no-referrer',signal:videoDeadline(job,deadline,4500)})
        if(meta.ok)title=crateLabel((await meta.json()).title)
      }catch{}
      check(valid()&&crate===crateView(),'The project or crate changed before import.')
      lead={youtubeId:track.id,title:title||track.title,page,expires:deadline,revision:args.revision,crate,cue:track.start}
    }else{
      check(lead||job.keys.has(args.key),'Choose a result returned by discover_audio in this session.')
    }
    check(!story&&!drag,'Finish the current gesture or breakdown first.')
    const end=secs(p.target)
    const selectedStart=typeof sniffStart==='number'?sniffStart:region()[0]
    const selectedSpan=typeof sniffSpan==='number'?sniffSpan:1
    const {start,duration}=args.targetWindow||{
      start:clamp(selectedStart,0,Math.max(0,end-.075)),duration:clamp(selectedSpan,.075,4)
    }
    if(!preparing)check(start+.075<=end,'Choose a comparison window inside the song.')
    if(!lead)event('status','Loading the selected catalog recording')
    const acquired=lead?
      await acquireVideo(job,args.key,lead,Math.min(deadline,s.expires),valid):await acquireAudio(args.key,valid,true)
    const {asset,name:title,seconds,license,page}=acquired
    // Both routes check valid immediately before appending. The new reference
    // is the one expected change to revisionKey after that check.
    check(active()&&p.refs.some(a=>a.id===asset),'Recording was not attached to the active project.')
    if(lead)job.linkErrors.delete(lead.youtubeId)
    job.keys.delete(args.key)
    s.signature=revisionKey()
    const revision=state().revision
    const storage='storage' in acquired?await acquired.storage:undefined
    check(valid(),'The project changed while saving the recording.')
    // During intake there is no model waiting for a WAV or a comparison.
    // Its first inspection will already contain the new references.
    if(preparing)return {revision,asset,name:title,seconds,page,storage}
    if(storage)event('status',title+' · '+storage)
    const preview=await inspectWindow(s,{asset,start:0,duration:Math.min(3,seconds),band:'full'})
    check(valid(),'The project changed while previewing the recording.')
    // Compare immediately, leaving time to return the asset even if indexing a
    // long source needs a second call. A first pass cannot establish a credit.
    const until=Math.min(deadline-2000,Date.now()+8000)
    let comparison
    try{
      comparison=await compareEvidence({asset,start,duration:Math.min(duration,end-start)},()=>Date.now()<until&&valid())
    }catch{
      check(valid(),'The project changed while comparing the recording.')
      comparison={results:[],next:'Retry the comparison with rank_candidates and this asset ID.'}
    }
    return {...preview,revision,asset,name:title,seconds,license,page,storage,comparison}
  }
  async function loadSubmittedVideos(s:Session,job:Investigation){
    const queue=job.approved.filter(t=>!p.refs.some(a=>a.youtube?.id===t.id&&a.youtube.start===t.start))
    if(!queue.length)return
    const crate=crateView()
    const ensureCurrent=()=>{
      check(current===s&&analysis===job&&!job.canceled&&p===s.project,'Analysis canceled.')
      check(!busy&&s.signature===revisionKey()&&crateView()===crate,'The project or crate changed during import. Review the recordings before analyzing.')
    }
    phase='importing'
    for(const [index,track] of queue.entries()){
      ensureCurrent()
      event('status','Loading YouTube video '+(index+1)+' of '+queue.length+' · '+track.id)
      const cmd={name:'import_youtube',args:{youtubeId:track.id,revision:state().revision},deadline:Date.now()+250000}
      try{
        const result=await catalog(s,cmd,true)
        ensureCurrent()
        event('status','Reference ready · '+result.name+' · '+result.storage)
      }catch(error){
        ensureCurrent()
        const reason=String(error.message||'The recording could not be opened.').slice(0,320)
        job.linkErrors.set(track.id,reason)
        event('error','YouTube · '+track.id+' · '+reason)
      }
    }
  }
  function place(args:any) {
    const raw=recording(args.asset)
    const start=frame(args.start)/44100,end=frame(args.start+args.duration)/44100
    const at=frame(args.at)/44100
    check(end<=secs(raw)&&at<secs(p.target),'Recording boundary exceeded.')
    check(raw!==p.target||Math.abs(at-start)>=.025,'Choose a repeated target passage, not a self-copy.')
    check(p.clips.length<4096&&p.slices.length<4096,'Project is full.')
    let n=1
    while(getSlice('S'+n))n++
    const found=p.slices.find(c=>c.asset===raw.id&&frame(c.start)===frame(start)&&frame(c.end)===frame(end))
    const slice=found||{id:'S'+n,asset:raw.id,start,end}
    const c={id:id(),slice:slice.id,at,rate:args.rate??1,pitch:args.pitch??0,gain:args.gain??1,
      reverse:args.reverse??false,score:0,edited:true,confirmed:false}
    check(p.clips.reduce((sum,item)=>sum+duration(item),0)+(end-start)/c.rate<=7200,'Project duration limit reached.')
    commit(()=>{
      if (!found) p.slices=[...p.slices,slice]
      p.clips=[...p.clips,c].sort((a,b)=>a.at-b.at)
      selected=c.id;allCopies=false
    })
  }
  function soundWindowResult(run:Investigation,windowCheck){
    if(run.lookup)for(const hit of windowCheck.candidates||[]){
      if(hit.possibleSameRecording)continue
      for(const page of hit.playlistPages||[]){
        const cue=parseCrateLink(page)
        if(cue&&!cue.isPlaylist)run.videoIds.add(cue.id)
      }
    }
    const reviewed=run.archive?.summary()
    const pending=run.lookup&&windowCheck.searched&&reviewed?.finished!==false&&typeof publicJukebox!=='undefined'&&
      publicJukebox.pending(p,trackClues.get(p.target.pcm)?.catalog,new Set(reviewed?.results.map(r=>r.page))).length
    return {windowCheck,...(pending&&{requiresMapReview:true,next:'Check the new transfer with trace_sources at offset 0.'})}
  }
  async function execute(s:Session,cmd:any) {
    const {name,args,source}=cmd
    check(current===s&&s.project===p&&Date.now()<s.expires&&Date.now()<cmd.deadline,'Expired studio command.')
    const job=(source==='Codex'&&s.codex||source==='Browser'&&s.browser&&browserToolAllowed(name,args))&&analysis&&!analysis.canceled
    check(job||(!s.browser&&!s.codex&&(source==='MCP'?s.mcp:source==='Astra'&&requesting)),'Control is disabled.')
    ready()
    // A reconnected model must verify the media channel again before
    // collecting the pending update. Calibration never starts a new scan.
    const calibration=job&&name==='investigate_window'&&args.asset==='target'&&cmd.visualCode
    if(job&&analysis.clues?.refreshing&&!calibration&&!['inspect_studio','update_sound_search'].includes(name))
      throw Error('Continue update_sound_search before the next operation.')
    if(name==='inspect_studio'){
      const editor=state(args.offset)
      if(!job)return editor
      // Put the request and asset IDs before the potentially long edit history.
      await Promise.all([titleLibrary.ready,soundCatalog.ready])
      check(current===s&&s.project===p&&analysis&&!analysis.canceled,'This investigation ended.')
      if(!analysis.clues){
        analysis.clues=beginSoundClues(p.target,analysis.abort.signal,line=>event('status',line))
      }
      return {producerDirection:analysis.direction,soundAccess:typeof soundToolState==='function'?soundToolState(p,analysis,analysis.clues?.ready):undefined,
        collections:analysis.lookup?titleLibrary.summary():undefined,
        soundClues:analysis.clues?.summary(getSourceLinks(p)),
        youtubeLinkSearch:!s.browser&&!!analysis.lookup,automaticSourceLookup:analysis.pendingLookup?.summary??analysis.lookup?.summary(),
        ...(analysis.pendingLookup&&{sourceLookupPending:true}),...(analysis.clues?.refreshing&&{soundUpdatePending:true}),
        onlineAudio:analysis.online,youtubeAudio:analysis.youtube,searchCredits:analysis.credits,
        approvedYouTube:analysis.approved.map(t=>({youtubeId:t.id,page:crateLink(t),cueSeconds:t.start,needsImport:false,error:analysis.linkErrors.get(t.id),
          attached:p.refs.find(a=>a.youtube?.id===t.id&&a.youtube.start===t.start)?.id})),
        recordingUsage:recordingUsage(p),analysisLimitMinutes:analysis.limitMinutes||null,
        crateSearch:analysis.discovery?.summary(),documentedReferences:p.credits?.map(c=>({artist:c.artist,title:c.title,confidence:c.confidence,asset:creditedAudio(c,p)?.id})),
        revision:editor.revision,recordings:recordings(),referenceCount:p.refs.length,music:evidenceMusic(),
        ...(typeof investigationCheckpoint==='function'?investigationCheckpoint(p,args.offset):{}),
        ...editor,rackProgram:activeRackState(p)}
    }
    if (job&&(name==='discover_audio'||name==='acquire_audio'||name==='import_youtube'))return catalog(s,cmd)
    if(job&&name==='search_youtube'){
      check(analysis.lookup&&analysis.credits&&s.signature===revisionKey()&&args.revision===state().revision,'Check the current investigation before searching YouTube.')
      const before=analysis.videoIds.size
      for(const row of p.sourceVideos||[])analysis.videoIds.add(row.id)
      const index=titleLibrary.active()
      const fromLists=lookupTitles(index,args.query).filter(row=>row.id!==p.target.youtube?.id)
      const offset=args.offset||0
      const selected=fromLists.slice(offset,offset+8)
      const links=saveSourceVideos(p,[...selected,...(cmd.videos?.rows||[])])
      if(typeof noteSourceUse==='function')noteSourceUse(p.target,'youtube',{pages:1,results:links.length,errors:cmd.videos?.problem?1:0})
      analysis.printSearch?.observe(cmd.videos?.rows||[])
      const results=links.map(row=>{
        const matched=selected.find(v=>v.id===row.id)
        return matched?{...row,playlists:matched.playlists.slice(0,4)}:row
      })
      for(const row of links)analysis.videoIds.add(row.id)
      if(links.length){
        dirty=true
        if(typeof syncWorkspaceControls==='function')syncWorkspaceControls()
      }
      return {revision:state().revision,results,collections:{checked:index.videos.size,found:fromLists.length},
        nextOffset:offset+8<fromLists.length?offset+8:null,needsSourceLookup:analysis.videoIds.size>before,problem:cmd.videos?.problem,
        status:'Links in Evidence. Title and channel information only. A link is not a verified recording. Save credible candidates with record_finding and their exact URL.'}
    }
    if(job&&name==='resolve_sources'){
      const run=analysis,lookup=run.lookup
      check(lookup,'Automatic source lookup is disabled.')
      const valid=()=>current===s&&p===s.project&&analysis===run&&!run.canceled&&!busy&&Date.now()<s.expires&&s.signature===revisionKey()
      check(valid()&&!drag&&!story&&args.revision===state().revision,'Inspect the current revision before searching for sources.')
      const before=p.refs.length
      if(run.pendingLookup)check(!args.queries?.length&&!args.pages?.length&&!args.noLead,'Continue the current lookup with only its revision.')
      // A fingerprint request may outlive the audio comparisons. Poll only
      // the outstanding work, without reopening the source search.
      const query=s.browser&&!run.pendingLookup?
        {queries:browserSourceQueries(trackClues.get(p.target.pcm)?.catalog?.candidates??[],builtInSignatures.records),noLead:'No additional public catalog names.'}:args
      const result=run.pendingLookup?.audio??await lookup.advance(p,query,valid,run.abort.signal,line=>event('status',line),cmd.deadline,batch=>{
        check(valid()&&Date.now()<cmd.deadline&&!drag&&!story,'The project changed before adding sources.')
        attachCrateMatches(batch)
        s.signature=revisionKey()
        for(const {a} of batch){
          const urls=a.source?[a.source.page]:[]
          saveInvestigationFinding({id:id(),note:a.name,confidence:'Source lookup',urls,
            reason:(a.source?a.source.license+' · Catalog recording':'Saved recording')+' · Found a waveform alignment. Check the full map and listening notes for confirmation.'})
        }
      })
      check(valid(),'The project changed during source lookup.')
      const attached=p.refs.length>before
      const fingerprints=result.finished&&run.printSearch?await run.printSearch.advance(valid,cmd.deadline):undefined
      check(valid(),'The project changed during fingerprint comparison.')
      const finished=result.finished&&fingerprints?.finished!==false
      // Keep the whole lookup open until both audio and fingerprint checks
      // finish. Only then ask Astra to review all attachments, once, from row 1.
      const review=attached||!!fingerprints?.newMatches||!!run.pendingLookup?.review
      const summary={...result,finished,fingerprints}
      run.pendingLookup=finished?undefined:{summary,review,audio:result.finished?result:undefined}
      if(typeof studioRun!=='undefined'&&studioRun.project===p)studioRun.lookup=summary
      return {...summary,revision:state().revision,requiresMapReview:finished&&review,
        next:!finished?'Call resolve_sources again with only revision.':review?'Inspect and call trace_sources from offset 0. Listen to every pair and check the fingerprint leads.':result.noLead?'Report the scope and unverified material.':'Try alternative public search terms for unresolved leads. A lack of accessible audio does not disprove a credit.'}
    }
    if (job&&name==='rank_candidates') {
      if(!p.refs.length)return {results:[],reason:'No recordings to compare yet.',next:analysis.discovery&&!analysis.discovery.summary().finished?
        'Call trace_sources to search the producer’s Crates and attach matches.':analysis.linkErrors.size?
        'Report unavailable links from approvedYouTube. Continue with the supplied song.':
        analysis.lookup?'Research the sources, record credible leads and call resolve_sources.':analysis.online?'Use discover_audio and acquire_audio to find a recording, then retry.':
        analysis.credits?'Search public credits. Save each supported reference via record_finding with a recording and citations.':
        'Inspect the target. No references are loaded. Online search and import are off.'}
      if(args.subtractAsset!==undefined)check(p.refs.some(a=>a.id===args.subtractAsset)&&
        p.refs.some(a=>a.id!==args.subtractAsset&&(args.asset===undefined||args.asset===a.id)),
        'Choose a supplied source to subtract and at least one different reference to compare.')
      const before=revisionKey()
      const result=await compareEvidence(args,()=>current===s&&p===s.project&&analysis&&!analysis.canceled&&Date.now()<cmd.deadline&&before===revisionKey())
      const changed=analysis.mapRevision&&traceSignature(traceData(p,getSourceLinks(p),linkIndex))!==lastTrace
      return changed?{...result,requiresMapReview:true}:result
    }
    if(job&&name==='review_sources'){
      check(s.signature===revisionKey()&&!busy,'Recordings changed. Inspect the studio again.')
      return saveTraceReviews(p,args)
    }
    if (job&&name==='record_finding') {
      check(args.start===undefined||args.start<=secs(p.target),'Choose a time within the target.')
      let linked,newSourceNumber
      if(args.recording){
        check(analysis.credits&&s.signature===revisionKey(),'Web credit search is off or the project changed.')
        const before=p.credits?.length||0
        linked=recordCredit(p,args)
        analysis.printSearch?.cite(args.recording,args.urls)
        if(analysis.lookup&&p.credits.length>before)newSourceNumber=p.credits.length
        dirty=true
        if(page==='rack'&&device==='sniff')paintRack()
        if(sourceMapOpen())showSourceMap()
      }
      const beforeVideos=analysis.videoIds.size
      if(analysis.lookup&&args.recording){
        // A cited title may have a different upload in a saved playlist.
        const {artist,title}=args.recording
        const alternatives=lookupTitles(titleLibrary.active(),artist+' '+title)
          .filter(v=>matchesSourceName(artist,title,v.channel+' '+v.title)).slice(0,6)
        for(const row of saveSourceVideos(p,alternatives))analysis.videoIds.add(row.id)
      }
      if(analysis.lookup&&args.urls?.length){
        const links=rememberVideoCitations(p,args)
        for(const row of links)analysis.videoIds.add(row.id)
        if(links.length)dirty=true
      }
      saveInvestigationFinding({id:crypto.randomUUID(),urls:[],...args})
      const needsSourceLookup=analysis.videoIds.size>beforeVideos||!!(analysis.lookup&&args.recording&&analysis.lookup.needsLookup(p.credits.find(c=>creditKey(c)===creditKey(args.recording))))
      return {saved:true,needsSourceLookup,...(args.recording&&{reference:linked||'Credit saved · audio needed',newSourceNumber})}
    }
    if(job&&name==='find_fingerprint'){
      const run=analysis,target=p.target,index=titleLibrary.active()
      if(args.recordingId){
       const mbid=args.recordingId,key=creditKeyForId(mbid)
       const valid=()=>current===s&&p===s.project&&analysis===run&&run.lookup&&run.credits&&!run.canceled&&p.target===target&&
        !busy&&Date.now()<Math.min(cmd.deadline,s.expires)&&s.signature===revisionKey()&&args.revision===state().revision&&
        index===titleLibrary.active()&&run.directoryRows?.has(mbid)&&!soundCatalog.recentlyChecked(key)&&!indexedCredits(soundCatalog.select(index)).has(mbid)
       check(valid(),'Choose a recordingId from inspect_sound directory and use the current revision.')
       event('status','Looking up an AcoustID fingerprint')
       const data=await post('playlist-print',{id:s.id,job:cmd.id,entry:{recordingId:mbid}})
       check(valid(),'The recording or song changed during lookup.')
       noteSourceUse(target,'acoustid',{lookups:1,found:data.status==='found'?1:0})
       const added=await soundCatalog.remember(key,data)
       run.directoryRows.delete(mbid)
       return {added,recording:'https://musicbrainz.org/recording/'+mbid,status:data.status,saved:soundCatalog.saved,
        ...(added?{signature:signaturePage(data.record),next:'Call update_sound_search to measure this recording. No audio match has been established.'}:
          {reason:soundCatalog.gap(key)})}
      }
      const row=run.playlistRows.get(args.videoId)
      const valid=()=>current===s&&p===s.project&&analysis===run&&run.lookup&&run.credits&&!run.canceled&&p.target===target&&
        !busy&&Date.now()<Math.min(cmd.deadline,s.expires)&&s.signature===revisionKey()&&args.revision===state().revision&&
        index===titleLibrary.active()&&row&&index.videos.get(row.id)?.row===row&&
        eligiblePrintLookup(row,soundCatalog.select(index),target)
      check(valid(),'Choose a current findId from inspect_sound playlists and use the current revision.')
      const {id,title,channel,seconds}=row
      event('status','Looking up a playlist fingerprint · '+title)
      const data=await post('playlist-print',{id:s.id,job:cmd.id,entry:{id,title,channel,seconds}})
      check(valid(),'The selected playlist entry or song changed during lookup.')
      if(data.status==='deferred')return {added:false,status:'Deferred by the recording catalog. No comparison made.'}
      if(typeof noteSourceUse==='function')noteSourceUse(target,'youtube',{lookups:1,found:data.status==='found'?1:0})
      const added=await soundCatalog.remember(id,data)
      run.playlistRows.delete(id)
      return {added,video:videoPage(row),status:data.status,saved:soundCatalog.saved,
        ...(added?{signature:signaturePage(data.record),next:'Call update_sound_search to compare the new fingerprint locally. This lookup alone does not measure a match.'}:
          {reason:soundCatalog.gap(id)})}
    }
    if(job&&['inspect_sound','listen_layer','search_by_sound','update_sound_search','export_sound_map'].includes(name)){
      const run=analysis,target=p.target
      const active=()=>current===s&&p===s.project&&analysis===run&&!run.canceled&&p.target===target&&!busy&&Date.now()<s.expires&&s.signature===revisionKey()
      const valid=()=>active()&&Date.now()<cmd.deadline
      check(valid()&&(args.revision===undefined||args.revision===state().revision),'The song or project changed. Call inspect_studio again.')
      if(name==='inspect_sound'){
       if(args.view==='directory')return inspectDirectory(p,run,args,valid)
       if(args.view==='tools'){
        const status=await toolInventory(run.abort.signal)
        check(valid(),'The song changed during the tool check.')
        return {view:'tools',...status,stemFissionEnabled:typeof analysisDefaults!=='undefined'&&analysisDefaults.stemFission!==false,monitoring:sniffMonitor,limitMinutes:run.limitMinutes||null,
         scope:'Local executable versions. This check does not contact any recording service.'}
       }
       return inspectSoundEvidence(p,run,args)
      }
      if(name==='export_sound_map'&&['request','archive_tool','command_tool'].includes(args.scope))return exportCoverageRequest(p,run,args)
      if(!run.clues||!await run.clues.wait(cmd.deadline))return {ready:false,pendingSoundScan:true,next:'Finish trace_sources at offset 0, then retry.'}
      check(valid(),'The investigation ended or the song changed.')
      if(name==='listen_layer'){
        const stop=AbortSignal.any([run.abort.signal,AbortSignal.timeout(Math.max(1,Math.floor(cmd.deadline-Date.now()-1300)))])
        return listenToLayer(p,run,args,stop,valid)
      }
      if(name==='update_sound_search'){
        const result=await run.clues.refresh(p,active,cmd.deadline)
        check(valid(),'The project changed during the update.')
        return {...result,revision:state().revision}
      }
      if(name==='search_by_sound'){
        check(frame(args.start+args.duration)<=target.pcm.length,'Choose a selection inside this recording.')
        const windowCheck=await run.clues.inspect(args.start,args.start+args.duration,cmd.deadline,true)
        check(valid(),'The investigation ended or the song changed.')
        check(windowCheck,'No active matching catalog. Check inspect_sound overview for changes or unavailable measurements.')
        return soundWindowResult(run,windowCheck)
      }
      check(requestedSoundExport(run.direction,args.scope),'A local map download requires an explicit producer request for this map.')
      check(!run.downloads.has(args.scope),'This download was already requested. Check the browser downloads.')
      check(!linkIndex.pending&&!drag&&!story,'Wait for the current comparison or edit to finish.')
      const selection=run.clues.selection
      if(args.scope==='selection')check(selection?.status==='complete','Check the requested passage with search_by_sound before exporting it.')
      const file=args.scope==='selection'?exportSelectionMap(target,selection):exportSourceMap()
      check(file,'No measured map or evidence to export.')
      run.downloads.add(args.scope)
      return {scope:args.scope,downloadRequested:true,filename:file,selection:args.scope==='selection'?selection.selection:undefined,
        status:'Requested a local JSON download in this browser. Check Downloads for completion. No audio included.'}
    }
    if(job&&name==='investigate_window'){
      const run=analysis,media=await inspectWindow(s,args,cmd.visualCode)
      if(args.asset!=='target'||cmd.visualCode||!run.clues?.inspect)return media
      const windowCheck=await run.clues.inspect(media.start,media.end,cmd.deadline)
      check(current===s&&s.project===p&&analysis===run&&!run.canceled,'Investigation closed.')
      if(!windowCheck)return media
      return {...media,...soundWindowResult(run,windowCheck)}
    }
    if (job&&name==='trace_sources'){
      const run=analysis,search=run.discovery
      const valid=()=>current===s&&s.project===p&&analysis===run&&!run.canceled&&!busy&&Date.now()<s.expires&&s.signature===revisionKey()
      if(!run.clues){
        check(valid(),'Inspect the current song before tracing.')
        const target=p.target
        run.clues=beginSoundClues(p.target,run.abort.signal,line=>event('status',line))
      }
      if(search&&!search.summary().finished){
        check(valid()&&!story&&!drag,'The project changed. Inspect the studio again.')
        const complete=await search.advance(p,valid,run.abort.signal,line=>event('status',line),cmd.deadline,batch=>{
          check(valid()&&!story&&!drag&&Date.now()<cmd.deadline,'Project changed before adding sources.')
          attachCrateMatches(batch)
          s.signature=revisionKey()
        })
        if(!complete)return {ready:false,crateSearch:search.summary(),status:'Searching local audio. Call trace_sources again at offset 0.'}
      }
      if(!await run.clues.wait(cmd.deadline))return {ready:false,pendingSoundScan:true,status:(run.clues.progress||'Comparing the song with acoustic fingerprints and checking repeats')+'. Continue trace_sources with offset 0.'}
      check(valid(),'The project changed during the sound scan.')
      if((run.lookup||p.refs.length)&&!args.offset&&typeof archiveReview!=='undefined'){
        // Local references can expose a quieter layer. A public transfer
        // also requires an enabled original lookup and a built-in hit.
        const report=trackClues.get(p.target.pcm)?.catalog
        run.archive??=archiveReview(!!run.lookup&&(!s.browser||publicJukebox.enabled))
        const complete=await run.archive.advance(p,report,valid,run.abort.signal,line=>event('status',line),cmd.deadline,batch=>{
          check(valid()&&!story&&!drag&&Date.now()<cmd.deadline,'Project changed before adding archive matches.')
          attachCrateMatches(batch)
          s.signature=revisionKey()
        })
        // Reading another progress update is part of this sound scan.
        // It must not consume a listening request for the next recording.
        if(!complete)return {ready:false,pendingSoundScan:true,archiveAudio:run.archive.summary(),status:'Checking matched recordings and quieter layers. Call trace_sources again at offset 0.'}
        check(valid(),'The project changed during archive comparison.')
      }
      if(run.lookup&&!s.browser&&!args.offset){
        // These IDs can locate previously saved takes. They never enter
        // the import list for links the producer submitted personally.
        const hits=trackClues.get(p.target.pcm)?.catalog?.candidates||[]
        for(const hit of hits)if(!hit.possibleSameRecording){
          for(const video of hit.videos)run.videoIds.add(video.id)
        }
      }
      const report=await studioSourceReport(p,args.offset||0,()=>valid()&&Date.now()<cmd.deadline,
        Math.max(0,Math.min(24000,cmd.deadline-Date.now()-3500)))
      if(report.ready)run.mapRevision=report.mapRevision
      return {...report,revision:state().revision,crateSearch:search?.summary(),...(!args.offset&&{soundAccess:typeof soundToolState==='function'?soundToolState(p,run,run.clues.ready):undefined,
        ...(run.shelf?.available&&{catalogSync:run.shelf}),
        soundClues:run.clues.summary(getSourceLinks(p)),archiveAudio:run.archive?.summary()}),
        ...(p.credits?.length&&{awaitingAudio:missingCredits(p).map(c=>[c.artist,c.title])})}
    }
    if (name==='listen_chop') {
      check(s.audio&&(source==='MCP'||job),'MCP audio sharing is disabled.')
      return excerpt(findClip(args.clip))
    }
    check(!story&&!drag,'Finish the current gesture or breakdown first.')
    if (job&&name==='workspace') check(args.action!=='mix','The master mix is outside this analysis.')
    if(job&&name==='unload_recordings'){
      check(analysis.direction,'The producer has not requested a removal.')
      check(s.signature===revisionKey()&&args.revision===state().revision,'The project changed. Inspect the studio before unloading recordings.')
      const result=unloadRecordings(args.scope,args.assets)
      s.own.push(undoStack.at(-1))
      s.signature=revisionKey()
      return {...result,revision:state().revision,recordingUsage:recordingUsage(p)}
    }
    if (name==='workspace') {
      if(job&&typeof letStudioNavigate==='function'&&!letStudioNavigate(args))return {ok:false,reason:'Producer paused following. Keep investigating without changing the active screen.'}
      control(args)
    }
    else if (name==='transport') transport(args)
    else if (job&&name==='program_rack') {
      check(analysis.direction,'The producer has not requested rack programming.')
      check(s.signature===revisionKey()&&args.revision===state().revision,'The project changed. Stop editing and inspect the studio.')
      check(!captureHits,'Finish recording first.')
      const next=editedRack(p,args.edits)
      rackEdit(()=>{Object.assign(p,next);linkProgram()})
      s.own.push(undoStack.at(-1))
      s.signature=revisionKey()
      return {ok:true,revision:state().revision,rackProgram:activeRackState(p)}
    }
    else if (name==='arrange'||name==='history'||(job&&name==='place_slice')) {
      if (job) check(s.signature===revisionKey(),'A human changed the arrangement. Analysis edits stopped.')
      check(args.revision===state().revision,'The arrangement changed. Inspect before editing again.')
      if (name==='place_slice') place(args)
      else if (name==='arrange') arrange(args.edits)
      else {
        const redo=args.action==='redo'
        check((redo?redoStack:undoStack).length,'No edit to '+args.action+'.')
        if (job) check(!redo&&s.own.length&&s.own.at(-1)===undoStack.at(-1),'Codex can undo only its own new edits.')
        const recordingsChanged=!!(redo?redoStack:undoStack).at(-1)?.recordings
        check(historyStep(redo)!==false,'Cannot restore these recordings within project limits.')
        if(job&&recordingsChanged){
          s.own.pop();s.signature=revisionKey()
          return {ok:true,recordingsChanged,revision:state().revision,recordingUsage:recordingUsage(p)}
        }
      }
      if (job) {
        if(name==='history'){
          s.own.pop()
          lastInvestigationAB=null
        }else{
          const previous=undoStack.at(-1)
          s.own.push(previous)
          const edits=name==='place_slice'?[{...args,op:'insert',end:args.start+args.duration}]:args.edits
          const at=edits[0].at??previous.clips.find(c=>c.id===edits[0].clip)?.at
          if(Number.isFinite(at)&&at<secs(p.target)){
            const start=Math.max(0,at-.08),span=Math.min(1.5,secs(p.target)-start)
            // The edit has already committed and remains undoable even if this
            // optional audition cannot be rendered.
            try{prepareAB(start,span,edits,p.clips,p.slices,previous)}
            catch{event('error','Edit applied. Could not render the comparison.')}
          }
        }
        s.signature=revisionKey()
      }
    } else throw Error('Unknown studio command.')
    const {revision,playing,mode,position,selected,clipCount,workspace:devices,range,looping}=state()
    const requiresMapReview=job&&analysis.mapRevision&&p.refs.length&&['arrange','place_slice','history'].includes(name)&&
      (linkIndex.pending||traceSignature(traceData(p,getSourceLinks(p),linkIndex))!==lastTrace)
    return {ok:true,revision,playing,mode,position,selected,clipCount,workspace:devices,range,looping,...(requiresMapReview&&{requiresMapReview:true})}
  }
  async function post(endpoint:string,data:any,keepalive=false) {
    const viaMac=hosted&&siteNonce&&['start','next','reply','end','codex','source-print','playlist-print'].includes(endpoint)
    check(available||viaMac,'Connect the Mac app to use Codex.')
    const url=viaMac?remote+endpoint:'/bridge/'+endpoint
    let response,result
    try{
      response=await fetch(url,{
        method:'POST',credentials:'omit',referrerPolicy:'no-referrer',
        headers:{'Content-Type':'application/json','X-Studio-Nonce':viaMac?siteNonce:mark!.content},
        body:JSON.stringify(data),keepalive,redirect:'error',signal:endpoint==='source-print'||endpoint==='playlist-print'?AbortSignal.any([analysis.abort.signal,AbortSignal.timeout(205000)]):endpoint==='codex'?analysis.abort.signal:endpoint==='ask'?undefined:AbortSignal.timeout(25000)
      })
      result=await response.json()
    }catch(e){
      if(viaMac)throw endpoint==='start'?offline():Error('Connection to the Mac stopped. Check the helper and retry from Analyze.')
      throw e
    }
    if(!response.ok||result.error)throw Object.assign(Error(result.error||'Studio connection failed.'),{code:result.code})
    return result
  }
  async function disconnect() {
    const s=current
    if (!s) return
    if(s.codex||s.browser)analysis?.abort.abort()
    current=null
    clearInterval(s.timer)
    if(s.browser)return
    if (s.mcp) event('status','MCP disconnected')
    try {await post('end',{id:s.id},true)} catch {}
  }
  async function poll(s:Session) {
    try {
      while (current===s) {
        const cmd=await post('next',{id:s.id})
        if (current!==s) return
        check(!cmd.closed,'Studio connection closed.')
        if (cmd.status){
          if(s.codex&&cmd.status.startsWith('Recovering'))phase='recovering'
          if(s.codex&&cmd.status==='Codex is analyzing the studio.')phase='running'
          event('status',cmd.status)
        }
        if (!cmd.id) continue
        const reply:any={id:s.id,job:cmd.id}
        try {
          if(s.codex)phase='running'
          reply.result=await execute(s,cmd)
          if (s!==current) return
          // Observers never control the lifetime or replay of a studio mutation.
          if(s.codex&&typeof studioAction==='function'){
            try{studioAction(cmd,reply.result)}catch{event('error','View could not follow this step.')}
          }
          const detail=cmd.args.action||cmd.args.clip|| (cmd.name==='arrange'?cmd.args.edits.length+' edits':'')
          event('action',cmd.source+' · '+cmd.name.replaceAll('_',' ')+' '+detail)
        } catch (error) {
          reply.error=error.message
          event('error',error.message)
        }
        await post('reply',reply)
      }
    } catch (error) {
      if (current===s) {
        event('error',error.message)
        await disconnect()
      }
    }
  }
  async function begin(mcp:boolean,share:boolean,codex=false) {
    ready()
    check(!current&&!opening,'Disconnect the current studio session first.')
    opening=true
    try {
      const project=p
      audio()
      let modern=available
      if(hosted){
        check(codex&&!mcp&&analysis,'Use Analyze to start a Codex task.')
        const helper=await connectMac(analysis.abort.signal)
        if(helper.companion<24)throw Object.assign(Error('Update the Mac helper for the new sound tools.'),{code:'COMPANION_UPDATE'})
        siteNonce=helper.nonce
        modern=helper.companion>=27
        check(!analysis.canceled&&project===p,'Analysis canceled.')
      }
      if(codex&&modern&&typeof syncTransferShelf==='function'){
        const target=project.target
        analysis.shelf=await syncTransferShelf(analysis.abort.signal)
        if(analysis.shelf.added||analysis.shelf.skipped)event('status',analysis.shelf.message)
        check(!analysis.canceled&&project===p&&p.target===target,'Analysis canceled.')
      }
      const {id,expires}=await post('start',{mcp,audio:share,codex,mediaCheck:codex&&typeof studioChart==='function',online:codex&&analysis?.online===true,credits:codex&&analysis?.credits===true,crateSearch:codex&&!!analysis?.broadCrates,
       ...(codex&&{autoSources:!!analysis.lookup,limitMinutes:analysis.limitMinutes,youtube:analysis.youtube,prepareLinks:analysis.youtube,youtubeIds:analysis.approved.map(t=>t.id)})})
      const s:Session={project,id,expires,mcp,audio:share,codex,own:[],signature:revisionKey()}
      current=s;revision=''
      s.timer=setInterval(()=>{if(current===s&&(s.project!==p||s.expires<=Date.now())) disconnect()},500)
      if(!codex||!analysis?.canceled&&project===p)poll(s)
      if (mcp) event('status',share?'MCP connected with audio':'MCP connected')
      return s
    } finally {opening=false}
  }
  async function ask(prompt:string,options:{audio?:boolean,video?:File|null}={}) {
    ready()
    check(hasKey,'Use Analyze with Astra in the local studio.')
    check(!requesting&&!analysis,'Wait for the previous response.')
    check(prompt.trim()&&prompt.length<=4000,'Enter a prompt up to 4,000 characters.')
    const file=options.video
    if (file) check(file.size>0&&file.size<=24*1024*1024&&/\.mp4$/i.test(file.name),'Choose an MP4 up to 24 MiB.')
    requesting=true
    const project=p
    let s:Session|null=null
    try {
      s=current||await begin(false,false)
      const video=file?toB64(await file.arrayBuffer()):undefined
      check(s===current&&p===project&&p===s.project,'Project changed. Reconnect to the studio.')
      const response=await post('ask',{id:s.id,prompt,state:state(),audio:options.audio?audioSelection():[],video,limitMinutes:typeof analysisDefaults==='undefined'?0:analysisDefaults.limitMinutes})
      return response.response as string
    } finally {
      requesting=false
      if (s&&current===s&&!s.mcp) await disconnect()
    }
  }
  type ScanOptions={credits?:boolean,search?:any,limitMinutes?:number,autoSources?:boolean}
  function runCodex(direction='',online=false,options:ScanOptions={}){
    return investigate(direction,online,options,false)
  }
  function runBrowser(direction='',options:ScanOptions={}){
    return investigate(direction,false,options,true)
  }
  async function investigate(direction:string,online:boolean,options:ScanOptions,browser:boolean){
    ready()
    if(browser)check(useBrowserInvestigator(),'Select This browser to run a browser investigation.')
    else check(codexAvailable,'Start the local Codex bridge first.')
    check(!analysis&&!current&&!opening&&!requesting,'Disconnect the current MCP session first.')
    check(!story&&!drag,'Finish this operation before analyzing.')
    check(typeof direction==='string'&&direction.length<=1200,'Keep the studio request within 1,200 characters.')
    check(typeof online==='boolean','Choose whether to search for online recordings.')
    const limitMinutes=options.limitMinutes??0
    check(Number.isInteger(limitMinutes)&&limitMinutes>=0&&limitMinutes<=1440,'Choose a valid time limit.')
    const parsed=astraLinks(direction)
    check(!parsed.problem,parsed.problem)
    if(browser){
      check(!parsed.links.length,'Add an audio file or saved take to compare this link in the browser.')
      if(browserOfflineRequest(direction))options={...options,credits:false,autoSources:false}
    }
    const approved=parsed.links.filter(t=>t.id!==p.target.youtube?.id),youtube=approved.length>0
    const folder=typeof sourceFolder!=='undefined'&&sourceFolder.connected&&analysisDefaults.soundFolder
    const discovery=newSoundSearch(options.search,folder)
    const videoIds=new Set<string>()
    const lookup=options.autoSources&&options.credits?newSourceLookup(browser?[]:p.credits,folder,videoIds,browser):undefined
    const job:Investigation=analysis={playlistRows:new Map(),downloads:new Set<string>(),credits:options.credits??online,videoIds,broadCrates:!!options.search,lookup,discovery,canceled:false,direction:parsed.direction.trim(),online,keys:new Set<string>(),youtube,approved,limitMinutes,
      leads:new Map<string,VideoLead>(),linkErrors:new Map<string,string>(),lookups:0,imports:0,abort:new AbortController()}
    let s:Session|null=null
    try {
      startedAt=Date.now()
      if(browser){
        const expires=limitMinutes?startedAt+limitMinutes*60000:Infinity
        s={project:p,id:crypto.randomUUID(),expires,mcp:false,audio:false,codex:false,browser:true,own:[],signature:revisionKey()}
        current=s;revision='';phase='running'
        const valid=()=>!job.abort.signal.aborted&&p===s.project&&current===s&&Date.now()<expires
        s.timer=setInterval(()=>{if(!valid())job.abort.abort()},300)
        const call=async(name:string,args:any={})=>{
          check(valid()&&s.signature===revisionKey(),'The project changed during the investigation.')
          const cmd={name,args,source:'Browser',deadline:Math.min(Date.now()+60000,expires)}
          const result=await execute(s,cmd)
          check(valid()&&s.signature===revisionKey(),'The project changed during the investigation.')
          if(name==='trace_sources'&&!result.ready)return result
          if(typeof studioAction==='function')studioAction(cmd,result)
          event('action',runToolLine(name,args,result))
          return result
        }
        const report=await investigateInBrowser(p,job.direction,call,job.abort.signal,line=>event('status',line))
        check(valid(),'Analysis ended.')
        event('result',report)
        return report
      }
      phase='connecting'
      event('status',hosted?'Connecting to this Mac…':'Connecting to Codex…')
      s=await begin(false,true,true)
      check(!job.canceled&&s===current&&s.project===p,'Analysis canceled.')
      if(youtube){
        await loadSubmittedVideos(s,job)
        check(!job.canceled&&s===current&&s.project===p,'Analysis canceled.')
        if(limitMinutes)s.expires=Date.now()+limitMinutes*60000+15000
      }
      if(lookup)job.printSearch=newCitedPrintSearch(p,(videoId,spans)=>post('source-print',{id:s.id,videoId,spans}),job.abort.signal,line=>event('status',line))
      phase='starting'
      event('status','Checking Codex sign-in…')
      const {response}=await post('codex',{id:s.id})
      check(!job.canceled&&s===current&&s.project===p,'Analysis canceled.')
      const missing=[...job.linkErrors].map(([id,why])=>'Could not load YouTube video '+id+' · '+why)
      const report=[...missing,response].join('\n\n')
      event('result',report)
      return report
    } catch (error) {
      const text=job.canceled?'Analysis canceled. Completed edits can be undone.':browser&&s&&Date.now()>=s.expires?'Analysis reached your time limit.':error.message
      event('error',text);throw Object.assign(Error(text),{code:job.canceled?'CANCELED':error.code})
    } finally {
      if(s&&current===s)await disconnect()
      siteNonce=phase='';startedAt=0;analysis=null
    }
  }
  async function cancelCodex(){
    if(!analysis)return
    analysis.canceled=true;analysis.abort.abort()
    if(current?.codex||current?.browser)await disconnect()
  }
  window.addEventListener('pagehide',disconnect)
  return {
    available,hosted,candidate,importTrack,collectionTitles,collectionFingerprint,shelfPost,toolInventory,stemSession,async checkMac(signal?:AbortSignal){return (await connectMac(signal)).companion},
    get browser(){return typeof useBrowserInvestigator==='function'&&useBrowserInvestigator()},
    get canSyncShelf(){return !this.browser&&(available||hosted&&knownHelperVersion>=27)},
    get codexPhase(){return phase},get startedAt(){return startedAt},hasKey,runCodex,runBrowser,cancelCodex,codexAvailable,get codexRunning(){return !!analysis},model:'gpt-6.3-astra',
    get active(){return !!current?.mcp},
    attach(read:()=>any,execute:(args:any)=>any){workspace=read;control=execute},
    async connect(options:{audio?:boolean}={}){await begin(true,options.audio===true)},
    disconnect,ask
  }
})();
