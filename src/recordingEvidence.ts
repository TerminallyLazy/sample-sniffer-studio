const fingerprintCount=(n:number)=>n.toLocaleString()+(n===1?' fingerprint':' fingerprints')
function printBreakdown(scope){
 const quantity=(n,title)=>n&&n.toLocaleString()+' '+title+(n===1?'':'s')
 return {files:quantity(scope.transferPrints,'contributor file'),alternates:quantity(scope.alternatePrints,'alternate fingerprint'),
  peaks:scope.landmarkPrints&&(scope.status==='complete'?'Peak checks '+(scope.landmarkSearched||0).toLocaleString()+' of '+scope.landmarkPrints.toLocaleString():
   scope.landmarkPrints.toLocaleString()+' with sound peaks')}
}
function recordingAdjustments(cue){
 return [cue.reverse?'Reverse':'',Math.abs(cue.rate-1)>.002?cue.rate.toFixed(3)+'×':'',
  Math.abs(cue.pitch)>.05?((cue.pitch>0?'+':'')+cue.pitch.toFixed(1)+' st'):''].filter(Boolean)
}
function stemName(layer){
 return layer==='instrumental'?'Vocals reduced':layer==='vocals'?'Vocal estimate':''
}
function stemReview(info){
 if(!info)return ''
 const {status,added,cues,searched,layers,problem}=info
 const result=added?added.toLocaleString()+(added===1?' new lead':' new leads'):
  cues?cues.toLocaleString()+(cues===1?' new passage':' new passages'):'No new leads'
 const state={disabled:'Off',skipped:'Skipped',error:'Interrupted',unavailable:'Unavailable',partial:'Incomplete'}[status]
 const line='Stem Fission · '+(state||result)
 const names=layers?.map(stemName).filter(Boolean).join(' · ')
 if(!names&&!problem)return '<small class="catalogWork">'+esc(line)+'</small>'
 return `<details class="catalogReview"><summary>${esc(line)}${status==='partial'&&(added||cues)?' · '+esc(result):''}</summary>
  ${names?'<div><span>'+names+'</span><small>'+(searched?fingerprintCount(searched)+' checked':'')+'</small></div>':''}
  ${problem?'<p>'+esc(problem)+'</p>':''}
 </details>`
}
// A peak match has a count of spectral observations. Only a Chromaprint
// comparison has a 32-feature difference. Agreement is still one lead.
function recordingMeasure(cue,label){
 const frames=cue.frames.toLocaleString()
 const support=cue.landmarkSupport?'<b title="Chromaprint and sound peaks agree on the timing of this passage.">Two methods</b> · ':''
 const peaks=cue.landmarkSupport&&cue.peaks>0?' · '+cue.peaks.toLocaleString()+' matching peaks':''
 const method=cue.landmark?'<b>Sound peaks</b> · '+(Number.isFinite(cue.peaks)?cue.peaks.toLocaleString()+' matching peaks across '+frames+' frames':frames+' aligned frames'):
  support+frames+' aligned frames · '+cue.difference.toFixed(1)+' of 32 features differ on average'+peaks
 const stem=stemName(cue.stem)
 const line=(stem?'<b>'+stem+'</b> · ':'')+method+(cue.maskedPeaks?' · <span title="Studio ignored peaks that aligned with a louder recording and searched the same passage again.">Overlapping sounds</span>':'')
 const other=cue.alternateTiming
 if(!other)return line
 const range=(a,b)=>timecode(a,1)+'–'+timecode(b,1)
 const title='Song '+range(other.start,other.end)+(other.peaks?' · '+other.peaks.toLocaleString()+' matching peaks':'')
 return line+'<br><b title="'+esc(title)+'">Timing differs</b> · '+[other.landmark?'Sound peaks':'Chromaprint',
  label+' '+range(other.sourceStart,other.sourceEnd),...recordingAdjustments(other),'Confirm in Trace'].join(' · ')
}
function catalogUpdateSummary(report){
 const work=report.work
 if(!work)return ''
 const carried=report.publicSearch?.retained||0
 return [work.compared?fingerprintCount(work.compared)+' checked':'No new comparisons',
  work.rechecked&&work.rechecked.toLocaleString()+' rechecked for overlaps',
  work.reused&&work.reused.toLocaleString()+' reused',
  work.removed&&work.removed.toLocaleString()+' removed',
  carried&&carried.toLocaleString()+' kept from research',
  work.compared&&(work.newLeads.toLocaleString()+(work.newLeads===1?' new lead':' new leads'))].filter(Boolean).join(' · ')
}
function catalogUpdatePanel(target){
 const change=catalogChanges(target)
 if(!change?.changed)return ''
 const {pending,reused,removed,retryPeaks,rechecked}=change
 const action=retryPeaks?'Retry sound peaks':rechecked?'Update sound search':pending?'Check '+pending.toLocaleString()+' new '+(pending===1?'fingerprint':'fingerprints'):'Update results'
 const text=[rechecked&&fingerprintCount(rechecked)+' to recheck for overlaps',removed&&fingerprintCount(removed)+' left the search',reused&&fingerprintCount(reused)+' unchanged'].filter(Boolean).join(' · ')
 return `<div class="catalogUpdate">
  <div><strong>${retryPeaks?'Peak checks incomplete':'Update this song'}</strong><small>${esc(retryPeaks?fingerprintCount(pending)+' pending':text||'The enabled catalog changed.')} · Local check only</small></div>
  <button class="btn compact" id="updateSoundScan" type="button" ${linkBlocked()||studioBridge.active?'disabled':''}>${action}</button>
 </div>`
}
function bindCatalogUpdate(target,stop=()=>{}){
 const archive=$('checkArchive')
 if(archive)archive.onclick=()=>{stop();void checkPublicTransfers(target)}
 for(const button of dialog.querySelectorAll('[data-archive-source]'))button.onclick=()=>{
  if(p.target!==target||!p.refs.some(a=>a.id===button.dataset.archiveSource))return
  stop();dialog.close();openStudioTrace(button.dataset.archiveSource)
 }
 const button=$('updateSoundScan')
 if(button)button.onclick=()=>{
  if(p.target!==target||!button.isConnected)return
  stop()
  void scanLocalSound(false,true)
 }
}
function recordingOutcome(report){
 if(report.status==='error')return report.problem||'Could not search by fingerprint.'
 if(report.status==='short')return 'Select at least half a second.'
 if(report.status==='empty')return 'Enable a catalog in File → YouTube collections.'
 const n=report.candidates.length
 if(!n)return 'No close match. Short or masked samples can be missed.'
 const cues=report.candidates.reduce((n,c)=>n+c.cues.length,0)
 return n.toLocaleString()+(n===1?' possible recording':' possible recordings')+' across '+cues.toLocaleString()+(cues===1?' passage.':' passages.')
}
function recordingEvidence(report,target,needsLead=0){
 const {candidates,coveredVideos,titlesOnly,excludedVideos,partial,searched,available}=report
 const fmt=n=>n.toLocaleString(),clock=t=>timecode(t,1)
 const attached=new Map<string,{asset:string,count:number}>()
 if(!report.selection&&candidates.some(c=>c.transfer)&&p.target===target){
  const links=getSourceLinks(p)
  for(const a of p.refs)if(a.source)attached.set(a.source.page,{asset:a.id,count:links.filter(m=>m.asset===a.id).length})
 }
 const archiveTrace=page=>{
  const row=attached.get(page)
  if(!row)return ''
  const label=row.count?'Trace · '+row.count+(row.count===1?' passage':' passages'):'Review reference in Trace'
  return ' <button type="button" class="btn compact" data-archive-source="'+esc(row.asset)+'">'+label+'</button>'
 }
 const link=(page,name)=>'<a rel="noopener noreferrer" target="_blank" href="'+esc(page)+'">'+esc(name)+' ↗</a>'
 const gaps=fmt(titlesOnly)+' title only'
 const length=secs(target)
 const markers=(start,end,total)=>'<i style="left:'+pct(start/total)+';width:'+pct(Math.min(total-start,end-start)/total)+'"></i>'
 const summary=report.status==='complete'?(candidates.length===1?'1 possible recording':fmt(candidates.length)+' possible recordings'):'Sound search'
 const subtitle=[searched?fingerprintCount(searched)+' checked':fingerprintCount(available)+' available',partial&&fmt(partial)+' partial'].filter(Boolean).join(' · ')
 const {files,peaks,alternates}=printBreakdown(report)
 const total=candidates.reduce((n,c)=>n+c.cues.length,0)
 const overview=total<2?'':`<section class="leadOverview" aria-label="Fingerprint leads across the song">
   <div><strong>Song timeline</strong><span><b>0:00</b><b>${timecode(length/2,0)}</b><b>${timecode(length,0)}</b></span></div>
   ${candidates.map((c,i)=>{
    const label=esc(c.artist+' — '+c.title)
    return `<button type="button" data-lead-lane="${i}" title="${label}" aria-label="Inspect ${label}, ${c.cues.length} ${c.cues.length===1?'passage':'passages'}">
     <span>${esc(candidates.some(other=>other!==c&&other.title===c.title)?c.artist:c.title)}</span><span class="cueLane" aria-hidden="true">${c.cues.map(cue=>markers(cue.start,cue.end,length)).join('')}</span>
    </button>`
   }).join('')}
  </section>`
 const underCount=candidates.filter(c=>c.cues.some(underCue)).length
 const peakChecks=row=>(row.landmarkSearched?' · '+fmt(row.landmarkSearched)+(row.landmarkSearched===1?' peak check':' peak checks'):'')+
  (row.landmarkProblem?' · '+esc(row.landmarkProblem):'')
 const timeline=(cue,c,i,j)=>{
  const attrs=' data-recording="'+i+'" data-sound-cue="'+j+'"'
  const cueName=clock(cue.start)+' to '+clock(cue.end)
  const at=Math.max(0,Math.floor(cue.sourceStart))
  const also=cue.agreement,other=also?.observation,archive=cue.archiveObservation
  const layer=cue.layer==='side'?'L − R':cue.layer==='left'?'Left':cue.layer==='right'?'Right':''
  const stem=report.stemFission&&cueStemObservations(cue).find(item=>canHearStem(report,item.stem))?.stem
  const hearStem=stem==='instrumental'?'Play the song with vocals reduced':'Play estimated vocals'
  const underneath=!!underCue(cue)&&p.target===target&&previewForeground(p,report,cue).length>0
  const compare=layer||underneath||stem
  const hear=cue.layer==='side'?'Play the center-reduced song with preview gain':'Play the '+layer.toLowerCase()+' channel of the song'
  const edits=[cue.window?'Astra selection':'',...recordingAdjustments(cue),
   underCue(cue)?.reducedLayers>1?underCue(cue).reducedLayers+' layers reduced':underCue(cue)?'Foreground reduced':'',
   cue.layer==='side'?'Stereo center reduced':cue.layer==='left'?'Left channel':cue.layer==='right'?'Right channel':
   cue.layer==='phrase'?'Both repeats checked':cue.layer==='tempo'?'Independent tempo check':cue.layer==='sustained'?'Transient peaks reduced':cue.layer==='residual'?'Repeating layer reduced':cue.layer==='common'?'Shared across repeats':''].filter(Boolean)
  const mark=(name,start,end,total,source=false)=>`<div class="recordingClock ${source?'isReference':''}"><span>${name}</span>
   <div aria-hidden="true">${markers(start,end,total)}</div><b>${clock(start)} – ${clock(end)}</b></div>`
  const label=cue.archiveClock?'Archive':c.contributor?'File':cue.secondary?'Print B':c.second?'Print A':'Catalog'
  return `<div class="soundAlignment">
    ${mark('Song',cue.start,cue.end,length)}
    ${mark(label,cue.sourceStart,cue.sourceEnd,cue.archiveClock?c.archiveFingerprint.seconds:cue.secondary?c.second.seconds:c.seconds,true)}
    ${other?mark('Print B',other.sourceStart,other.sourceEnd,c.second.seconds,true)+
      '<div class="pairedTime"><b>Both fingerprints align</b><span>'+clock(also.from)+' – '+clock(also.to)+' in song</span></div>':''}
    ${archive?mark('Archive',archive.sourceStart,archive.sourceEnd,c.archiveFingerprint.seconds,true):''}
    <div class="recordingTools${compare?' hasChannel':''}">
     <button class="btn compact" aria-pressed="false"${attrs} aria-label="Play the song from ${cueName}">${svg('Play',13)} <span>${compare?'Mix':'Play song'}</span></button>
     ${stem?'<button class="btn compact" data-audition-stem="'+stem+'" aria-pressed="false"'+attrs+' aria-label="'+hearStem+' from '+cueName+'" title="'+hearStem+'">'+svg('Play',13)+' <span>'+(stem==='instrumental'?'Backing':'Vocals')+'</span></button>':''}
     ${layer?'<button class="btn compact" data-audition-channel aria-pressed="false"'+attrs+' aria-label="'+hear+' from '+cueName+'" title="'+hear+'">'+svg('Play',13)+' <span>'+layer+'</span></button>':''}
     ${underneath?'<button class="btn compact" data-audition-under aria-pressed="false"'+attrs+' aria-label="Play the foreground-reduced estimate from '+cueName+'" title="Hear the quieter layer estimate. Gaps are silent.">'+svg('Play',13)+' <span>Underneath</span></button>':''}
     <button class="btn compact"${attrs} data-inspect aria-label="Inspect ${cueName} in Sniff">Inspect</button>
     <small>${[(cue.end-cue.start).toFixed(1)+' s',...edits].join(' · ')}</small>
    </div>
    ${!cue.archiveClock&&!cue.secondary&&c.contributor?.version!=='recording'&&c.videos.length?'<div class="recordingSeek">'+c.videos.map((v,n)=>link(v.page.split('&t=')[0]+'&t='+at+'s','YouTube'+(c.videos.length>1?' '+(n+1):'')+' near '+timecode(at,0))).join(' ')+'</div>':''}
    <small class="recordingMeasure">${cue.archiveClock||c.second?label+' · ':''}${recordingMeasure(cue,label)}${other?'<br>Print B · '+recordingMeasure(other,'Print B'):''}${archive?'<br>Archive · '+recordingMeasure(archive,'Archive'):''}</small>
   </div>`
 }
 return `<div class="recordingEvidence">
  <div class="soundOverview">
   <div><strong>${summary}</strong><small>${subtitle}</small>${peaks?'<small>'+peaks+'</small>':''}</div>
   <div><b>${fmt(coveredVideos)} playlist ${coveredVideos===1?'entry':'entries'} linked to fingerprints</b><small>${gaps}${report.differentLength?' · '+fmt(report.differentLength)+' different lengths':''}${excludedVideos?' · '+fmt(excludedVideos)+' excluded':''}</small>${files?'<small>'+files+'</small>':''}</div>
  </div>
  ${report.landmarkProblem?'<p role="status">'+esc(report.landmarkProblem)+'</p>':''}
  ${stemReview(report.stemFission)}
  ${report.selection?'':'<div id="evidenceUpdate" aria-live="polite">'+catalogUpdatePanel(target)+'</div>'}
  ${typeof archiveAction==='function'?archiveAction(report):''}
  ${report.work&&(report.work.reused||report.work.removed||report.work.rechecked)?'<small class="catalogWork">Last update · '+esc(catalogUpdateSummary(report))+'</small>':''}
  ${report.reductions?.length?`<details class="catalogReview"><summary>Quieter layers · ${fmt(underCount)} possible ${underCount===1?'recording':'recordings'}</summary>
   <p><b>Underneath</b> reduces matched recordings. You may hear echoes or gaps.</p>
   ${report.reductions.map(r=>`<div><span>${r.depth>1?r.depth+' layers':'1 layer'} · ${timecode(r.reducedSeconds,1)}</span><small>${fingerprintCount(r.searched)} checked${peakChecks(r)}</small></div>`).join('')}
   </details>`:''}
  ${report.windows?.length?`<details class="catalogReview"><summary>Astra · ${fmt(report.windows.length)} ${report.windows.length===1?'selection checked':'selections checked'}</summary>
   <p>Each row shows what Astra checked at the time. Overlapping leads appear once.</p>
   ${report.windows.map(w=>`<div><span>${clock(w.start)} – ${clock(w.end)}</span><small>${fingerprintCount(w.searched)} · ${fmt(w.leads)} ${w.leads===1?'lead':'leads'}${peakChecks(w)}</small></div>`).join('')}
   </details>`:''}
  ${report.publicChecks?.length?`<details class="catalogReview"><summary>Public research · ${fmt(report.publicSearch.searched)} past ${report.publicSearch.searched===1?'comparison':'comparisons'}</summary>
   ${report.publicChecks.map(r=>`<div><span>${link(r.page,r.artist+' — '+r.title)}</span><small>${r.fingerprint?link(r.fingerprint,r.status):esc(r.status)}</small></div>`).join('')}
   ${report.publicSearch.errors?'<p>Some lookups were unavailable. '+esc(report.publicSearch.problem)+'</p>':''}
   </details>`:''}
  ${candidates.length&&report.stereo?'<p>Compare <b>Mix</b> with the matching channel. <b>L − R</b> reduces centered sounds.</p>':''}
  ${candidates.length?'<p>Catalog times are approximate. Fingerprints alone can’t establish who sampled whom.</p>':'<p>'+esc(recordingOutcome(report))+'</p>'}
  ${needsLead?'<button class="reviewRepeats" type="button" id="reviewRepeats">'+svg('Repeat2',16)+'<span>'+needsLead+(needsLead===1?' repeat with gaps':' repeats with gaps')+'</span> Review '+svg('ChevronRight',14)+'</button>':''}
  ${overview}
  ${candidates.map((c,i)=>`<article class="recordingHit">
   <header><div><strong>${esc(c.title)}</strong><small>${esc(c.artist)}</small></div><span>${c.possibleSameRecording?'Possible same recording':attached.get(c.transfer?.page)?.count?'In Trace':c.contributor?'Contributor fingerprint':c.origin?'Research fingerprint':'Fingerprint lead'}</span></header>
   ${c.contributor?'<div class="recordingIssue">'+esc(c.contributor.name)+' · '+(c.contributor.version==='upload'?'Declared upload':'Other recording · Times refer to the file')+'</div>':''}
   ${c.transfer?'<div class="recordingIssue">Library of Congress · '+link(c.transfer.page,c.transfer.date.slice(0,4)+' · '+c.transfer.label+' '+c.transfer.number)+' · '+esc(c.transfer.matrix+' · take '+c.transfer.take)+archiveTrace(c.transfer.page)+'</div>':''}
   ${c.edition?'<div class="recordingIssue">Listed release · '+link(c.edition.page,c.edition.year+' · '+c.edition.title)+'</div>':c.submission?'<div class="recordingIssue">Contributor credit · '+link(c.recording,'AcoustID track')+'</div>':''}
   ${c.otherLengths?.length?'<div class="recordingIssue">'+(c.otherLengths.every(v=>v.seconds)?'Different length':'Check timing')+' · '+c.otherLengths.map(v=>link(v.page,v.title+(v.seconds?' ('+timecode(v.seconds,0)+')':''))).join(' · ')+(c.contributor?'':'<br>Times refer to the catalog recording. This upload may differ.')+'</div>':''}
   ${c.cues.map((cue,j)=>timeline(cue,c,i,j)).join('')}
   <footer>${c.mbid?link(c.recording,'MusicBrainz'):''} ${c.contributor?(c.otherLengths?.length?'':link(c.page,'YouTube')):c.page===c.archiveFingerprint?.page?'':link(c.page,c.second?'Fingerprint A':'Fingerprint')}${c.second?' '+link(c.second.page,'Fingerprint B'):''}
    <small>${c.contributor?'Full file scan '+timecode(c.seconds,0):c.page===c.archiveFingerprint?.page?'':c.second?'A '+timecode(c.fingerprintSeconds,0)+' · B '+timecode(c.second.fingerprintSeconds,0)+' indexed':timecode(c.fingerprintSeconds,0)+' indexed · '+timecode(c.seconds,0)+' recording'}${c.archiveFingerprint?(c.page===c.archiveFingerprint.page?'':' · ')+'Full archive scan '+timecode(c.archiveFingerprint.seconds,0):''}</small>
   </footer></article>`).join('')}
  <details><summary>Coverage and method</summary>
   ${alternates?'<p><b>'+fingerprintCount(available)+'</b> · '+alternates+'</p>':''}
   <p>Partial fingerprints can miss later passages. Studio checks different speeds and pitches. Titles and durations link uploads to catalog recordings. Playlist audio stays on YouTube.</p>
   ${report.alternatePrints?'<p>Where two fingerprints agree, the highlighted time covers their overlap in your song. Each recording counts once.</p>':''}
   <p>Chromaprint compares 32 features per frame. Fewer differences indicate a closer match. Studio rechecks reduced layers against the original mix. Trace requires a direct audio comparison.</p>
   ${report.landmarkPrints?'<p>The <b>Sound peaks</b> check compares prominent frequencies over time. <b>Two methods</b> means this check and Chromaprint agree on a passage. It counts once.</p>':''}
   ${report.archivePrints?'<p>Archive times use the '+link('https://data.labs.loc.gov/jukebox/','National Jukebox')+' transfer. Other copies may differ.</p>':''}
   ${report.transferPrints?'<p>Contributor fingerprints cover the supplied files. The first Chromaprint frame needs about 2.6 seconds of audio, so the indexed time is shorter than the file. Contributors identify the edition. File and upload times may differ.</p>':''}
   ${available>(report.archivePrints||0)+(report.transferPrints||0)||report.publicChecks?.length?'<p>Public fingerprints from '+link(signatureSource,'AcoustID contributors')+' · '+link(signatureLicense,'CC BY-SA 3.0')+'. MusicBrainz and AcoustID credits can be incomplete or incorrect.</p>':''}
  </details>
 </div>`
}
function coveragePanel(scope){
 const {coveredVideos,videos,titlesOnly,available,independent}=scope
 const different=scope.differentLength||0
 const share=videos?100*(coveredVideos-different)/videos:0
 const {files,peaks,alternates}=printBreakdown(scope)
 const detail=[files,peaks,alternates].filter(Boolean).join(' · ')
 return `<div class="soundOverview">
  <div><strong>${fingerprintCount(available)}</strong>${detail?'<small>'+detail+'</small>':''}</div>
  <div><b>${coveredVideos.toLocaleString()} of ${videos.toLocaleString()} ${videos===1?'entry':'entries'} with sound data</b>
   <div class="scopeRail" aria-hidden="true"><i style="width:${share}%"></i>${different?'<i class="versionFill" style="width:'+(100*different/videos)+'%"></i>':''}</div>
   <small>${different?(coveredVideos-different).toLocaleString()+' similar length · '+different.toLocaleString()+' different length · ':''}${titlesOnly.toLocaleString()} title only${scope.partial?' · '+scope.partial.toLocaleString()+' partial fingerprint'+(scope.partial===1?'':'s'):''}${independent?' · '+independent.toLocaleString()+' additional recording'+(independent===1?'':'s'):''}</small>
  </div></div>`
}
function analysisSoundInfo(videoId?:string){
 const {coverage}=soundCatalog.select(titleLibrary.active(),videoId)
 const label=fingerprintCount(coverage.available)
 return `<div class="analysisPrints">${svg('AudioLines',19)}<div><strong>Search by sound</strong><span>${label}</span>
  <p>${coverage.available?'No reference files needed.':'Enable a catalog in File → YouTube collections.'}</p></div></div>`
}
