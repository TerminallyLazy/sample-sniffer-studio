// A recording can supply the arrangement or pads without participating in
// the case. Crate storage is deliberately outside this edit and its history.
type UnloadScope='studio'|'trace'|'arrange'|'sampler'
function recordingUsage(project:Project){
 const counts=new Map<string,any>()
 for(const a of [project.target,...project.refs,...(project.backing||[])]){
  counts.set(a.id,{asset:a===project.target?'target':a.id,title:a.name.slice(0,180),
   trace:project.refs.includes(a),slices:0,placements:0,pads:0})
 }
 const cuts=new Map()
 for(const s of project.slices){
  const row=counts.get(s.asset)
  row.slices++;cuts.set(s.id,row)
 }
 for(const c of project.clips)cuts.get(c.slice).placements++
 for(const bank of project.program?.banks||[])for(const z of bank.zones)if(z)counts.get(z.asset).pads++
 return [...counts.values()]
}
// The same take may have another name or a different File wrapper in a
// second crate. Compare a small signal signature before automatic attachment.
function takeIdentity(a:AudioAsset){
 if(a.youtube)return 'yt:'+a.youtube.id+'@'+a.youtube.start
 if(a.source)return 'page:'+a.source.page
 const pcm=a.pcm
 let n=17
 for(let i=0;i<256;i++)n=(Math.imul(n,31)+Math.round(pcm[Math.floor(i*pcm.length/256)]*32768))|0
 return 'pcm:'+pcm.length+':'+n
}
function excludedRecording(project:Project,a:AudioAsset){
 const key=takeIdentity(a)
 return project.excluded?.has(key)||project.backing?.some(b=>takeIdentity(b)===key)
}
function backingFor(a:AudioAsset){
 const key=takeIdentity(a)
 return p.backing?.find(b=>b===a||takeIdentity(b)===key&&a.pcm.length===b.pcm.length&&a.pcm.every((x,i)=>x===b.pcm[i]))
}
function attachReferences(list:AudioAsset[]){
 for(const a of list){
  const old=backingFor(a)
  if(old)p.backing=p.backing.filter(b=>b!==old)
  if(!p.refs.includes(old||a))p.refs.push(old||a)
 }
 dirty=true
}
function recordingSnapshot(ids:Set<string>,trace=true){
 return {ids,trace,refs:p.refs.slice(),backing:p.backing?.slice()||[],excluded:p.excluded,
  credits:p.credits||[],probes:comparisonProbes(p),traceEdits:p.traceEdits||[],baseline:p.baseline,events:p.events}
}
function restoreRecordings(saved){
 const before=recordingSnapshot(saved.ids,saved.trace)
 if(!saved.trace){
  Object.assign(p,{baseline:saved.baseline,events:saved.events})
  return before
 }
 // Preserve later imports, credits and timing edits on unrelated recordings.
 const merge=(old,now,identity)=>{
  const byId=new Map(now.map(row=>[identity(row),row]))
  const result=[]
  for(const row of old){
   const key=identity(row)
   if(saved.ids.has(key))result.push(row)
   else if(byId.has(key))result.push(byId.get(key))
   byId.delete(key)
  }
  return result.concat([...byId.values()].filter((row:any)=>!saved.ids.has(identity(row))))
 }
 const refs=merge(saved.refs,before.refs,a=>a.id),backing=merge(saved.backing,before.backing,a=>a.id)
 const all=[p.target,...refs,...backing]
 if(all.length>129||all.reduce((n,a)=>n+secs(a),0)>projectAudioSeconds)
   throw Error('There is no room to restore this recording. Unload another one first.')
 const keep=(current,previous)=>current.filter(x=>!saved.ids.has(x.asset)).concat(previous.filter(x=>saved.ids.has(x.asset)))
 const credits=before.credits.filter(c=>!saved.ids.has(creditedAudio(c,before)?.id))
 for(const c of saved.credits)if(saved.ids.has(creditedAudio(c,saved)?.id)&&!credits.some(k=>creditKey(k)===creditKey(c)))credits.push(c)
 if(credits.length>128)throw Error('There is no room to restore the earlier credits.')
 Object.assign(p,{refs,backing,credits,excluded:saved.excluded,probes:keep(before.probes,saved.probes),
   traceEdits:keep(before.traceEdits,saved.traceEdits),baseline:saved.baseline,events:saved.events})
 return before
}
function resetRecordingViews(){
 silence();localAudition.release()
 deckSelection=null;browsedLink=null
 sourceKey='';renderCache.clear();allCopies=false;lastInvestigationAB=null;proposal=null
 resetMotion();resetSniff();linkProgram()
 if(!runActive())resetStudioActivity()
}
function unloadRecordings(scope:UnloadScope,keys:string[]){
 if(busy||story||drag||captureHits||reviewSession||reviewBusy)throw Error('Finish the current edit or review first.')
 const all=assets(),records=keys.map(k=>k==='target'?p.target:all.find(a=>a.id===k))
 if(!['studio','trace','arrange','sampler'].includes(scope)||!records.length||records.includes(undefined)||new Set(records).size!==records.length)
  throw Error('Choose loaded recordings and a workspace.')
 const trace=scope==='studio'||scope==='trace',arrange=scope==='studio'||scope==='arrange',pads=scope==='studio'||scope==='sampler'
 if(trace&&records.includes(p.target))throw Error('The song is fixed. Choose File → New analysis to unload it.')
 if(scope==='trace'&&records.some(a=>!p.refs.includes(a)))throw Error('Choose a recording still in Trace.')
 const ids=new Set(records.map(a=>a.id)),remove=(a:AudioAsset)=>ids.has(a.id)
 const deleted=new Set(arrange?p.slices.filter(s=>ids.has(s.asset)).map(s=>s.id):[])
 const banks=p.program?.banks||[]
 const assignments=pads?banks.flatMap(b=>b.zones.filter(z=>z&&ids.has(z.asset))).length:0
 if(!trace&&!deleted.size&&!assignments)throw Error('That recording is already unloaded here.')
 const trim=(list:Chop[])=>list.filter(c=>!deleted.has(c.slice)).map(c=>c.alternatives?
  {...c,alternatives:c.alternatives.filter(alt=>!deleted.has(alt.slice))}:c)
 const before={...snapshot(),recordings:recordingSnapshot(ids,trace)}
 commit(()=>{
  if(trace){
   p.excluded=new Set([...(p.excluded||[]),...records.map(takeIdentity)])
   p.credits=(p.credits||[]).filter(c=>!ids.has(creditedAudio(c,p)?.id))
   p.probes=before.recordings.probes.filter(m=>!ids.has(m.asset))
   p.traceEdits=(p.traceEdits||[]).filter(m=>!ids.has(m.asset))
   p.refs=p.refs.filter(a=>!remove(a))
   p.backing=scope==='trace'?[...(p.backing||[]),...records]:(p.backing||[]).filter(a=>!remove(a))
  }
  if(deleted.size){
   p.slices=p.slices.filter(s=>!deleted.has(s.id))
   p.clips=trim(p.clips);p.baseline=trim(p.baseline)
   const remaining=new Set(p.baseline.map(c=>c.id))
   p.events=p.events.filter(k=>remaining.has(k))
  }
  if(assignments)for(const bank of banks)bank.zones.forEach((z,i)=>{
   if(!z||!ids.has(z.asset))return
   bank.zones[i]=null;bank.params[i]=blankPad()
  })
 },before)
 return {ok:true,scope,unloaded:keys,removedPlacements:before.clips.length-p.clips.length,
   removedPads:assignments,referenceCount:p.refs.length,crateChanged:false}
}
function newInvestigation(){
 if(linkBlocked()||runActive()||studioBridge.active)return notify(linkBlocked()||'Finish the current session first.')
 const project=p
 replaceAfterCheck(()=>{
  if(project!==p||linkBlocked()||runActive())return
  ++intakeRevision
  try{localStorage.setItem(lastStudioSong,'empty')}catch{}
  localAudition.release();lastInvestigationAB=null;proposal=null
  install(empty());selectDevice('sniff')
  notify('Ready for a new song. Crates are unchanged.')
 })
}
function unloadDialog(asset?:string){
 if(linkBlocked()||runActive()||studioBridge.active)return notify(linkBlocked()||'Finish the current session first.')
 const project=p,usage=recordingUsage(p)
 const rows=usage.map((r,i)=>'<option value="'+i+'">'+esc(r.title)+(i===0?' · Song':!r.trace?' · Outside Trace':'')+'</option>')
 openDialog('Unload recordings',`<div class="inspectTrack unloadTrack">
  <label>Recording<select id="unloadTrack">${usage.length>1?'<option value="all">All references · '+(usage.length-1)+'</option>':''}${rows.join('')}</select></label>
  <label>Unload from<select id="unloadScope"></select></label>
  <p id="unloadImpact" role="status"></p>
  <p>Recordings stay in Crates. Use Undo to restore this edit.</p>
  <div class="dialogActions">${btn('close','X','Cancel','btn')}<button class="btn primary" id="unloadApply">Unload</button></div>
 </div>`)
 const field=$('unloadTrack'),scope=$('unloadScope'),submit=$('unloadApply')
 if(asset)field.value=String(usage.findIndex(r=>r.asset===asset))
 const selected=()=>field.value==='all'?usage.slice(1):[usage[+field.value]]
 const chosen=()=>selected().filter(r=>scope.value!=='trace'||r.trace)
 function describe(){
  const rows=chosen(),n=rows.length
  const sum=k=>rows.reduce((total,r)=>total+r[k],0)
  const cuts=sum('placements'),pads=sum('pads'),where=scope.value
  const places=cuts+' placement'+(cuts===1?'':'s'),keys=pads+' pad assignment'+(pads===1?'':'s')
  submit.disabled=!n||where==='arrange'&&!sum('slices')||where==='sampler'&&!pads
  $('unloadImpact').textContent=where==='trace'?'Stop comparing '+n+' recording'+(n===1?'':'s')+'. Keep the arrangement and pads.':
   where==='arrange'?'Remove '+places+' and their source slices. Keep Trace and pads.':
   where==='sampler'?'Clear '+keys+' across all four banks. Keep Trace and the arrangement.':
   'Remove the selected references, their links, '+places+' and '+keys+'. Keep the song.'
 }
 function update(){
  const target=field.value==='0',options=[
   ...(!target?[['studio','Entire studio'],['trace','Sniff & Trace']]:[]),
   ['arrange','Arrange & mix'],['sampler','Sampler & keys']]
  scope.innerHTML=options.map(([k,name])=>'<option value="'+k+'">'+name+'</option>').join('')
  if(target&&!usage[0].slices)scope.value='sampler'
  describe()
 }
 field.onchange=update;scope.onchange=describe;update()
 submit.onclick=()=>{
  if(p!==project||linkBlocked()||runActive()||studioBridge.active)return dialog.close()
  const keys=chosen().map(r=>r.asset)
  dialog.close()
  try{unloadRecordings(scope.value,keys);notify('Unloaded · Crates unchanged · Undo available')}
  catch(e){notify(e.message)}
 }
}
