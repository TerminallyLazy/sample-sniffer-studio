// SPDX-License-Identifier: MIT
// Processing stays in a single disposable worker per job. The app never
// transfers the original song buffer and does not send model input to a URL.
const browserModels=(()=>{
 const key='sniffer.engine.v1',cacheName='sample-sniffer-weights-v1'
 const storage=(name:string)=>{try{return localStorage.getItem(name)}catch{return null}}
 const store=(name:string,value:string)=>{try{localStorage.setItem(name,value)}catch{}}
 const supported=location.protocol==='https:'||location.hostname==='127.0.0.1'||location.hostname==='localhost'
 let mode=storage(key)||(studioBridge.available?'codex':'browser')
 if(mode!=='codex'||!studioBridge.codexAvailable)mode='browser'
 // ChatGPT review always starts with a normal browser pass. Keep this
 // choice scoped to the run, including when the saved default is Mac.
 let preparingChat=false
 const enabled=()=>supported&&(mode==='browser'||preparingChat)
 const prepareChat=()=>{
  preparingChat=true
  acknowledge()
  return ()=>{preparingChat=false}
 }
 const mustChoose=()=>enabled()&&analysisDefaults.stemFission&&storage('sniffer.modelNotice.v1')!=='seen'
 const acknowledge=()=>{if(enabled()&&analysisDefaults.stemFission)store('sniffer.modelNotice.v1','seen')}
 const set=(value:string)=>{
  if(!['browser','codex'].includes(value)||!supported||value==='codex'&&!studioBridge.codexAvailable)return
  mode=value;store(key,value)
  if(typeof syncWorkspaceControls==='function')syncWorkspaceControls()
  const prompt=$('prompt')
  if(prompt){
   prompt.placeholder=enabled()?'Command or analysis request…':'Command or ask Astra…'
   prompt.setAttribute('aria-label',enabled()?'Command or analysis request':'Studio command or Astra request')
  }
 }
 const mb=(n:number)=>Math.round(n/1000000)+' MB'
 async function status(){
  let saved=new Set()
  try{
   if(await caches.has(cacheName))saved=new Set((await (await caches.open(cacheName)).keys()).map(r=>r.url.split('/').pop()))
  }catch{}
  const byModel=Object.fromEntries(Object.entries(modelSizes).map(([k,list])=>{
   const stored=list.reduce((n,[id,size])=>n+(saved.has(id)?size:0),0)
   const total=list.reduce((n,[,size])=>n+size,0)
   return [k,{total,stored,ready:stored===total}]
  }))
  let gpu=false
  try{
   const a=await navigator.gpu?.requestAdapter({powerPreference:'high-performance'})
   gpu=!!a&&!a.info?.isFallbackAdapter&&!a.isFallbackAdapter
  }catch{}
  const cpu=typeof WebAssembly!=='undefined'&&WebAssembly.validate(Uint8Array.from(atob(browserCPU),c=>c.charCodeAt(0)))
  return {gpu,cpu,models:byModel,device:gpu?'WebGPU':cpu?'CPU':'Unavailable'}
 }
 async function remove(){
  if(active||studioBridge.codexRunning)return false
  await caches.delete(cacheName)
  store('sniffer.modelNotice.v1','')
  return true
 }
 let active=null
 function source(){
  const url=URL.createObjectURL(new Blob([browserModelScript],{type:'text/javascript'}))
  try{return {worker:new Worker(url,{name:'Sample Sniffer'}),url}}
  catch(err){URL.revokeObjectURL(url);throw err}
 }
 function session(signal:AbortSignal,update,stem:boolean){
  signal.throwIfAborted()
  const {worker,url}=source()
  let closed=false,pending=null
  const cancel=()=>stop(signal.reason)
  function stop(error=Error('Stopped.')){
   if(closed)return
   closed=true
   signal.removeEventListener('abort',cancel)
   worker.terminate()
   URL.revokeObjectURL(url)
   if(active===handle){active=null;setSkipButton(false)}
   if(pending){pending.reject(error);pending=null}
  }
  function request(data){
   if(closed||pending)throw Error('Browser model is unavailable.')
   return new Promise((resolve,reject)=>{
    pending={resolve,reject}
    worker.postMessage(data,data.pcm?[data.pcm.buffer]:[])
   })
  }
  const handle={request,stop}
  signal.addEventListener('abort',cancel,{once:true})
  worker.onmessage=e=>{
   if(closed||!pending)return
   const data=e.data
   if(data.problem){
    stop(Error(data.problem))
   }else if(data.ready||data.vocals||data.result){
    const {resolve}=pending;pending=null
    resolve(data)
   }else update(data)
  }
  worker.onerror=e=>{e.preventDefault();stop(Error('The browser model stopped. Check available memory and retry.'))}
  worker.onmessageerror=()=>stop(Error('Unable to read browser model output.'))
  if(stem){
   active?.stop()
   active=handle
   setSkipButton(true)
  }
  return handle
 }
 function setSkipButton(visible){
  const activeButton=runActive()?'skipWebStem':'skipLocalStem'
  for(const id of ['skipWebStem','skipLocalStem']){
   const button=$(id)
   if(button){
    button.hidden=!visible||id!==activeButton
    button.onclick=()=>active?.stop(Object.assign(Error('Skipped for this scan.'),{name:'SkipSeparation'}))
   }
  }
 }
 async function classify(question,signal,progress){
  if(!question.trim())return []
  const client=session(signal,({progress:p})=>{
   if(p)progress('Reading request · '+mb(p.loaded)+' / '+mb(p.total))
  },false)
  try{
   const {result}=await client.request({task:'intent',question})
   return result
  }finally{client.stop()}
 }
 async function open(signal:AbortSignal,progress){
  let device='',current=0,count=0,percent=-1
  const report=message=>progress('Stem Fission · '+message)
  const client=session(signal,data=>{
   if(data.device)device=data.device==='webgpu'?'WebGPU':'CPU'
   if(data.progress){
    const p=data.progress
    if(p.loaded===p.total||Math.floor(10*p.loaded/p.total)>percent){
     percent=Math.floor(10*p.loaded/p.total)
     report((p.fetched?'Loading ':'Checking ')+mb(p.loaded)+' / '+mb(p.total))
    }
   }else if(data.part||data.stage){
    if(data.part){current=data.part;count=data.count}
    const sections={encoder:[0,.28],bands:[.28,.1],layers:[.38,.52],mask:[.9,.1]}
    const [offset,size]=sections[data.stage]||[0,0]
    const frac=offset+(data.stage?size*data.done/data.total:0)
    const point=Math.floor(100*(current-1+frac)/count)
    if(data.part||device==='CPU'||point>percent){
     percent=point
     report(device+' · '+current+' of '+count+' · '+point+'%')
    }
   }
  },true)
  try{
   const result=await client.request({task:'open'})
   acknowledge()
   if(result.storage.stored<result.storage.total)report('Browser storage is limited. Some files may reload next time.')
   return {device:result.device,close:()=>client.stop(),async separate(pcm:Float32Array){
    signal.throwIfAborted()
    const {vocals}=await client.request({task:'separate',pcm:pcm.slice()})
    if(!(vocals instanceof Float32Array)||vocals.length!==pcm.length||!vocals.every(Number.isFinite))throw Error('Incomplete browser separation.')
    return vocals
   }}
  }catch(error){client.stop();throw error}
 }
 return {enabled,supported,mustChoose,acknowledge,prepareChat,set,open,status,remove,classify,mb,get running(){return !!active}}
})()
function useBrowserInvestigator(){return typeof browserModels!=='undefined'&&browserModels.enabled()}

function canOfferChatReview(){
 return typeof onReviewHost!=='undefined'&&onReviewHost&&browserModels.supported
}
function chatInvestigatorSelected(){
 return canOfferChatReview()&&$('analysisEngine')?.value==='chat'
}
function analysisEngineField(perRequest=false){
 const chat=perRequest&&canOfferChatReview()
 if(!browserModels.supported||!studioBridge.codexAvailable&&!chat)return ''
 return '<label class="analysisLimit">Investigator<select id="analysisEngine" autocomplete="off">'+
  '<option value="browser"'+(studioBridge.browser?' selected':'')+'>This browser</option>'+
  (chat?'<option value="chat">Astra in ChatGPT</option>':'')+
  (studioBridge.codexAvailable?'<option value="codex"'+(!studioBridge.browser?' selected':'')+'>GPT-6.3 Astra · Mac</option>':'')+
  '</select></label>'+
  (chat?'<p id="analysisChatHint" role="status" hidden>ChatGPT opens separately and requires the Sample Sniffer plugin enabled on your account.</p>':'')
}
function bindAnalysisEngine({linkedSong,syncLookup,lookup,request,onlineBox}){
 const engine=$('analysisEngine'),stem=$('analysisStem'),details=$('analysisModelState')
 const usage=$('analysisRequestSize'),hint=$('analysisChatHint')
 const webMode=()=>studioBridge.browser||chatInvestigatorSelected()
 let needsModel=true
 const showUsage=()=>{usage.hidden=!webMode()||!request.value.trim()||!needsModel}
 request.addEventListener('input',showUsage)
 if(!stem)return
 const selected=()=>{
  const chat=chatInvestigatorSelected(),web=webMode()
  if(hint){
   hint.hidden=!chat
   if(chat)engine.setAttribute('aria-describedby','analysisChatHint')
   else engine.removeAttribute('aria-describedby')
  }
  $('browserScanOptions').hidden=!web
  $('macOptions').hidden=web
  $('analysisOnlineName').textContent=web?'Check public archives':'Search credits'
  $('analysisOnlineName').title=web?'Verify Library of Congress audio and look up public fingerprint titles in Wikimedia Commons and Internet Archive.'+
   (chat?' You choose what to share after the scan.':' Your files and question stay here.'):''
  lookup.closest('label').hidden=web
  lookup.checked=web||linkedSong&&analysisDefaults.autoSources
  $('findAgent').textContent=chat?'Analyze for ChatGPT':web?'Investigate':'Analyze with Astra'
  request.placeholder=web?'What plays under the vocals at 0:42?':'Ask Astra or paste a YouTube reference link…'
  request.setAttribute('aria-label',chat?'Request for Astra in ChatGPT':web?'Analysis request':'Ask Astra')
  request.oninput?.()
  showUsage()
  syncLookup()
  if(!web)return
  details.textContent=stem.checked?'505 MB on first use':''
  browserModels.status().then(({device,models})=>{
   if(!details.isConnected)return
   needsModel=!models.investigator.ready
   showUsage()
   if(webMode()&&stem.checked){
    const size=models.stems
    const desc=browserModels.mb(size.total-size.stored)
    details.textContent=[device==='CPU'?'CPU · may take hours':device, size.ready?'Cached':desc+' on first use'].join(' · ')
   }
  }).catch(()=>{})
 }
 if(engine)engine.onchange=()=>{
  if(!chatInvestigatorSelected())browserModels.set(engine.value)
  selected()
 }
 stem.onchange=()=>{
  analysisDefaults.stemFission=stem.checked
  saveAnalysisDefaults(onlineBox.checked,analysisDefaults.limitMinutes)
  selected()
 }
 selected()
}
async function showBrowserVersions(panel,stem,button,signal,available){
 const {models,device,cpu}=await browserModels.status()
 if(signal.aborted||!panel.isConnected)return
 const saved=models.stems.stored+models.investigator.stored
 const row=(name,usage,state)=>'<div><strong>'+name+'</strong><span>'+usage+'</span><b class="ok">'+esc(state)+'</b></div>'
 const display=info=>info.ready?'Cached':info.stored?browserModels.mb(info.stored)+' saved':browserModels.mb(info.total)
 panel.innerHTML=row('MiniLM','Request analysis',cpu?display(models.investigator):'Unavailable')+
  row('Stem Fission','Vocals and backing',display(models.stems))+
  '<section class="modelActions"><button id="browserSource" class="btn compact">Source code</button>'+
  (saved?'<button id="clearBrowserModels" class="btn compact" '+(available()?'':'disabled')+'>Clear '+browserModels.mb(saved)+'</button>':'')+'</section>'
 $('browserSource').onclick=()=>downloadArchiveFile(browserSourceBase64,'application/zip','Browser-tools.zip')
 const clear=$('clearBrowserModels')
 if(clear)clear.onclick=async()=>{
  if(!available())return
  clear.disabled=true
  try{
   if(await browserModels.remove())button.click()
   else clear.disabled=false
  }catch{clear.disabled=false;notify('The browser could not clear its model cache.')}
 }
 stem.innerHTML='<b class="ok">'+esc(device==='CPU'?'CPU · may take hours':device)+'</b>'
}
