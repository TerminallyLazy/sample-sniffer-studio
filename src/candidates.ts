// A URL is only a lead. The agent gets a new asset ID after a saved or
// explicitly captured take has been decoded and registered with the session.
type VideoCandidate={track:CrateTrack,title:string,busy:boolean,registered?:boolean}
function canCollect(session){
 return !!session&&session===reviewSession&&session.live&&!session.stopping&&session.investigation?.onlineAudio===true&&session.investigation.youtube===true&&session.expires>Date.now()&&liveCurrent(session)&&crateLibrary.crates.includes(session.leadCrate)
}
function collectVideoLeads(session,finding){
 if(!canCollect(session)||!['web lead','published credit'].includes(finding.confidence))return
 const crate=session.leadCrate
 for(const url of finding.urls||[]){
  const cue=parseCrateLink(url)
  if(!cue||cue.isPlaylist||session.leads.length>=8||assets().some(a=>a.youtube?.id===cue.id)||session.leads.some(l=>l.track.id===cue.id))continue
  const options=crate.tracks.filter(t=>!t.isPlaylist&&t.id===cue.id)
  const track=options.find(t=>linkStore.peek(crate,t))||options.find(t=>t.start===cue.start)||options[0]||insertCrateTracks(crate,[cue])[0]
  if(!track){investigationEvent('error','Crate full · lead saved in Evidence');continue}
  const title=crateLabel(finding.note)||track.title
  if(!options.length){
   track.title=title
   saveCrates()
   if(cratePanel.open&&crate===crateView())renderCrateQueue()
  }
  const lead:VideoCandidate={track,title,busy:true}
  session.leads.push(lead)
  investigationEvent('youtube','YouTube lead · '+title)
  // Serialize registration alongside agent activity and any other results.
  session.imports=(session.imports||Promise.resolve()).then(async()=>{
   if(!canCollect(session))return
   const row=await linkStore.get(crate,track)
   if(!canCollect(session))return
   if(row)return attachCandidate(session,lead,row)
   lead.busy=false
   investigationEvent('youtube','Ready to sample · '+title)
  }).catch(()=>{lead.busy=false;if(canCollect(session))investigationEvent('youtube','Check saved take · '+title)})
 }
}
async function attachCandidate(session,lead:VideoCandidate,row:LinkRow){
 const valid=()=>canCollect(session)&&session.leadCrate.tracks.includes(lead.track)&&row.videoId===lead.track.id&&row===linkStore.peek(session.leadCrate,lead.track)
 if(!valid())return
 try{
  lead.busy=true
  investigationEvent('youtube','Reading · '+lead.title)
  const a=await decodeLinkRow(row,lead.title)
  if(!valid()||assets().some(b=>b.youtube?.id===row.videoId))return
  if(secs(a)>420||assets().length>128||assets().reduce((n,b)=>n+secs(b),secs(a))>1080)throw Error('Take saved · shorten the recording to compare it')
  const result={asset:a.id,id:a.id,name:a.name,seconds:secs(a),video:!!row.videoFile||row.file.type.startsWith('video/'),youtube:a.youtube}
  if(session.mediaTask)await session.mediaTask
  if(!valid())return
  session.attaching=true
  try{await reviewRequest('candidate',{code:session.code,result})}
  finally{session.attaching=false}
  if(!valid())return
  lead.registered=true
  p.refs.push(a);session.sharedAudio?.push(a.pcm);session.investigation.assets=investigationAssetsList()
  sniffSession++;sniffRunning=false;sniffResidual=false;sniffRank=null;sniffChoice=0
  render()
  investigationEvent('youtube','Reference ready · '+a.name)
  if(typeof referenceArrived==='function')referenceArrived(a)
 }catch(e){
  if(canCollect(session))investigationEvent('error',e.message?.startsWith('Take saved')?e.message:'Could not attach this take · '+lead.title)
 }finally{
  lead.busy=false
  if(canCollect(session)&&!lead.registered&&page==='rack'&&device==='sniff')paintSniff()
 }
}
function candidateRows(){
 if(!canCollect(reviewSession))return ''
 return reviewSession.leads.map((lead:VideoCandidate,i:number)=>{
  if(lead.registered||p.refs.some(a=>a.youtube?.id===lead.track.id))return ''
  return `<div class="videoCandidate">${svg('CirclePlay',16)}<span title="${esc(lead.title)}">${esc(lead.title)}</span><button data-candidate="${i}" ${lead.busy?'disabled':''}>${lead.busy?'Reading…':linkStore.peek(reviewSession.leadCrate,lead.track)?'Retry':'Sample'}</button></div>`
 }).join('')
}
document.addEventListener('click',async e=>{
 const button=(e.target as HTMLElement).closest<HTMLElement>('[data-candidate]')
 if(!button||!canCollect(reviewSession))return
 const session=reviewSession,lead=session.leads[+button.dataset.candidate]
 if(!lead||lead.busy||lead.registered)return
 const c=session.leadCrate,track=lead.track
 if(crateView()!==c||!c.tracks.includes(track))return notify('Select '+c.name+' in Crates.')
 const row=linkStore.peek(c,track)
 const enqueue=(take:LinkRow)=>{
  lead.busy=true
  return session.imports=(session.imports||Promise.resolve()).then(()=>attachCandidate(session,lead,take))
 }
 if(row)return enqueue(row)
 session.follow=false;sniffMonitor=false
 if($('labListen'))$('labListen').checked=false
 $('listenLive').textContent='Play comparisons'
 silence();stopSniff();localAudition.release()
 openLinkDeck(c,track,'candidate',undefined,enqueue)
})
