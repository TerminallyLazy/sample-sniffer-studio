const message=(text,kind='note')=>{
 if($('messages').lastElementChild?.textContent===text)return
 const item=document.createElement('div');item.className='reply '+kind
 item.textContent=text;$('messages').append(item)
 if($('messages').children.length>90)$('messages').firstElementChild.remove()
 $('messages').scrollTop=$('messages').scrollHeight
}
function agentStatus(){
 const label=$('agentLabel')
 refreshDisplays()
 if($('mcpLink'))$('mcpLink').textContent=studioBridge.active?'Disconnect MCP':'Connect MCP'
 if(label&&reviewSession&&!proposal&&label.textContent!=='Review options')label.textContent='Review options'
}
function prepConsole(){
 const local=studioBridge.available
 $('controlFace').innerHTML=monitorConsole()+'<div id="deskHint"></div>'+controlGuide()
 bindStudioMonitor()
 refreshDisplays()
 if(studioBridge.browser){
  $('prompt').placeholder='Command or analysis request…'
  $('prompt').maxLength=1200
  $('prompt').setAttribute('aria-label','Command or analysis request')
 }else if(studioBridge.codexAvailable){
  $('prompt').placeholder='Command or ask Astra…'
  $('prompt').maxLength=1200
  $('prompt').setAttribute('aria-label','Studio command or Astra request')
 }
 $('hostcontrol').innerHTML='<div class="row hosttop"><strong>Studio commands</strong><span class="spacer"></span><button class="btn compact" data-act="agent">'+svg('AudioLines',16)+'<span id="agentLabel">Review options</span></button></div>'
 if(!studioBridge.codexAvailable&&!studioBridge.browser)message('Studio commands run on this device.')
 if(local){
  $('agenttools').innerHTML='<button id="mcpLink" class="btn compact">Connect MCP</button>'+(studioBridge.hasKey?'<label><input type="checkbox" id="useModel"> Ask Astra</label><input type="file" id="videoPick" hidden accept=".mp4,video/mp4">':'<span>Analyze uses your Codex sign-in.</span>')
  $('mcpLink').onclick=async()=>{
   if(studioBridge.active)return studioBridge.disconnect()
   openDialog('Connect local MCP','<p>Allow the agent configured with your local session token to read the timeline, control playback and windows, and edit this project. Each batch of arrangement changes can be undone.</p><p><label><input type="checkbox" id="audioOpt"> Share short audio comparisons on request</label></p><button class="btn primary" id="acceptMcp">Connect MCP</button>')
   $('acceptMcp').onclick=async()=>{
     const share=$('audioOpt').checked;dialog.close()
     try{await studioBridge.connect({audio:share})}catch(err){message(err.message,'error')}
   }
  }
  if(studioBridge.hasKey){
   $('agenttools').insertAdjacentHTML('afterend','<div id="mediaTools" hidden><p>Astra receives the prompt and session data, and can make live edits. Your OpenAI API account is billed.</p><label><input type="checkbox" id="audioPick"> Include audio excerpts</label> <button id="addVideo">Attach MP4</button><button id="clearVideo" hidden>Remove</button></div>')
   $('useModel').onchange=()=>{
    $('mediaTools').hidden=!$('useModel').checked
    $('prompt').placeholder=$('useModel').checked?'Ask Astra to edit or listen…':'Type a studio command…'
   }
   $('addVideo').onclick=()=>$('videoPick').click()
   $('clearVideo').onclick=()=>{$('videoPick').value='';$('videoPick').onchange()}
   $('videoPick').onchange=()=>{
    const file=$('videoPick').files[0]
    $('addVideo').textContent=file?file.name:'Attach MP4';$('clearVideo').hidden=!file
   }
   $('audioPick').title='Up to 12 seconds each of target and rebuild and 3 seconds of the raw slice'
  }
 }
 window.addEventListener('studio-bridge',ev=>{message(ev.detail.message,ev.detail.kind);agentStatus()})
 new MutationObserver(agentStatus).observe($('reviewLive'),{attributes:true,childList:true,subtree:true})
 new MutationObserver(agentStatus).observe($('agentLabel'),{childList:true})
}
// astraLinks has already canonicalized the video and its cue. Recognize
// only a complete command ending in that one URL. Extra instructions
// or a repeated link keep the current song as the comparison target.
function startsLinkedSong(direction:string,link:CrateTrack){
 const url=crateLink(link),text=direction.trim().replace(/[.!?]+$/,'')
 if(!text.endsWith(url))return false
 const command=text.slice(0,-url.length).trim().replace(/\s+/g,' ')
 return !command||/^(?:astra,? )?(?:please )?(?:analy[sz]e|sniff|investigate|trace)(?: this| (?:this|the) (?:song|track))?:?$/i.test(command)
}
function runLocal(raw){
 if(/^new analysis[.!]?$/i.test(raw))return newInvestigation()
 if(/^unload( recordings| references)?[.!]?$/i.test(raw))return unloadDialog()
 if(/^recording coverage[.!]?$/i.test(raw))return openTransferDesk()
 const collection=parseCollectionURL(raw)
 if(collection)return openTitleLibrary(collection)
 const {links,problem,direction}=astraLinks(raw)
 const request=()=>{
  if(!studioBridge.codexAvailable&&!studioBridge.browser)return message('Unknown command. Try “play target” or “pause”.')
  if(studioBridge.codexRunning||busy||story){$('prompt').value=raw;return message('Finish or stop the current operation first.')}
  if(problem){$('prompt').value=raw;return message(problem,'error')}
  if(links.length&&(linkBlocked()||studioBridge.active)){$('prompt').value=raw;return message(linkBlocked()||'Disconnect MCP first.','error')}
  if(links.length===1&&startsLinkedSong(direction,links[0]))return receiveStudioLink(links[0],'song',raw)
  if(!p.target.pcm.length){
   if(links.length)return receiveStudioLink(links[0],'song',raw)
   $('prompt').value=raw;return chooseStudioTrack('song')
  }
  if(links.length){
   if(studioBridge.browser){
    if(links.length===1)return receiveStudioLink(links[0],'reference')
    return message('Add one saved take at a time, or choose reference files.')
   }
   audio()
   return launchInvestigation(raw,analysisDefaults.credits)
  }
  const simple=/^(analy[sz]e|sniff|investigate)( (this|the) (song|track))?[.!]?$/i.test(raw)
  const prior=/inspect_session|sample sniffer plugin|\b[a-f0-9]{32}\b/i.test(raw)
  return analyzeCrateItem({asset:p.target,title:p.target.name},simple||prior?'':raw)
 }
 if(links.length||problem||/^(analy[sz]e|sniff|investigat\w*|astra|codex|chatgpt)\b/i.test(raw))return request()
 const s=raw.toLowerCase().trim().replace(/[.!]+$/,'')
 if(busy||story){message('Finish the current analysis or breakdown first.');return}
 const action={spectrum:'spectrum','compare chop':'compare',compare:'compare',reverse:'reverse',mute:'mute',solo:'solo',split:'split',duplicate:'dup',undo:'undo',redo:'redo',loop:'loop',breakdown:'watch'}
 try{
  if(typeof runActive==='function'&&runActive()&&['follow','activity','watch'].includes(s))return setStudioFollow(true)
  if(s==='tile'){traceControl('studio');tileDesk(true)}
  else if(s==='fit')isMap()?traceControl('fit'):fitDesk()
  else if(s==='trace'||s==='map')typeof openStudioTrace==='function'&&hasSourceMap()?openStudioTrace():traceControl('map')
  else if(s==='studio'||s==='all'||s==='isolate')traceControl(s)
  else if(s.startsWith('trace ')){const c=ordered().find(k=>k.slice.toLowerCase()===s.slice(6));if(!c)throw Error('No such slice.');if(p.refs.length&&typeof openStudioTrace==='function')openStudioTrace(undefined,c.id);else traceControl('clip:'+c.id)}
  else if(/^play( target| source| rebuild)?$/.test(s))changeMode(s.split(' ')[1]||mode,true)
  else if(['stop','pause'].includes(s)){silence();modes();updateCursors()}
  else if(Object.hasOwn(action,s)){
   if(s==='undo'&&!undoStack.length||s==='redo'&&!redoStack.length)throw Error('No matching history.')
   if(!getSel()&&!['spectrum','undo','redo','loop','breakdown'].includes(s))throw Error('Select a chop first.')
   act(action[s])
  }
  else if(/^pad [a-z0-9_-]+$/.test(s))deskAction({action:'pad',target:s.slice(4).toUpperCase(),value:null})
  else if(/^focus /.test(s))deskAction({action:'focus',target:s.slice(6)==='master'?'output':s.slice(6),value:null})
  else if(/^(volume|high|low) -?\d+(\.\d+)?$/.test(s)){
    const [key,num]=s.split(' ');deskAction({action:'mix',target:key,value:key==='volume'?+num/100:+num})
  }
  else if(/^(pitch|speed|gain) [+-]?\d+(\.\d+)?$/.test(s)&&getSel()){
   const [key,n]=s.split(' ');setDial(key==='speed'?'rate':key,+n)
  }else return request()
  message(raw+'  ·  '+mode+' / '+timecode(currentTime())+(getSel()?' / chop '+getSel().slice:''),'action')
 }catch(err){message(err.message,'error')}
}
$('promptForm').onsubmit=async e=>{
 e.preventDefault()
 const input=$('prompt'),q=input.value.trim();if(!q||input.disabled)return
 input.value=''
 if(!$('useModel')?.checked)return runLocal(q)
 message(q,'outgoing')
 input.disabled=true;input.placeholder='Waiting for Astra…'
 try{
  const answer=await studioBridge.ask(q,{audio:$('audioPick').checked,video:$('videoPick').files[0]||null})
  message(answer,'answer')
 }catch(error){message(error.message,'error')}
 finally{
  $('clearVideo').click();$('audioPick').checked=false
  input.disabled=false;$('useModel').onchange();input.focus({preventScroll:true})
 }
}
prepConsole()
initDesk()
window.studioReady=true
installStudioDrop()
wireRecordCarry()
device='sniff'
install(empty())
if(typeof studioExample!=='undefined')studioExample.open()
else restoreStudioSong()
requestAnimationFrame(paint)
