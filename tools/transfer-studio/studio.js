const byId=id=>document.getElementById(id)
const count=n=>n.toLocaleString()
const pageSize=30
const finished=new Set()
let current,selection,job,active
let page=0,batch=1,full=false,saved=false

function notify(message=''){
 byId('notice').textContent=message
 byId('notice').hidden=!message
}
function state(row){
 if(row.record||row.saved)return 'measured'
 if(row.error)return 'error'
 return row.file?'queued':'missing'
}
function replaceFile(row,file){
 if(row.record)saved=full=false
 row.file=file
 row.version=byId('edition').value
 row.record=row.error=null
}
function stage(row,file){
 replaceFile(row,file)
 row.error=fileIssue(file)
}
function item(tag,text,style){
 const node=document.createElement(tag)
 if(text)node.textContent=text
 if(style)node.className=style
 return node
}
function action(label,handler,description,style){
 const button=item('button',label,style)
 button.onclick=handler
 button.setAttribute('aria-label',description)
 button.disabled=!!job
 return button
}

function renderTrack(row){
 const li=item('li',null,row===active?'active':'')
 const info=item('div'),file=item('div',null,'file'),right=item('div',null,'right')
 const artist=row.artist==='Unknown artist'&&row.channel?row.channel:row.artist
 const meta=item('p',artist+' · '+(row.seconds?clock(row.seconds)+' · ':''),'meta')
 meta.append(item('code',row.video))
 info.append(item('p',row.title),meta)
 if(row.file){
  const filename=item('span',row.file.name)
  filename.title=row.file.name
  file.append(filename)
 }
 if(row.saved)file.append(item('span','Batch '+row.saved,'success'))
 else if(row===active)file.append(item('span','Measuring…'))
 else if(row.error)file.append(item('span',row.error,'error'))
 else if(row.record)file.append(item('span','Measured · '+clock(row.record.seconds),'success'))
 else if(row.file)file.append(item('span','Queued'))
 if(row.file){
  const version=byId('edition').cloneNode(true)
  version.removeAttribute('id')
  version.setAttribute('aria-label','Edition for '+row.title)
  version.value=row.version
  version.disabled=!!job
  version.onchange=()=>{
   if(row.record)saved=full=false
   row.version=version.value
   row.record=row.error=null
   render()
  }
  right.append(version)
 }
 if(!row.saved){
  const label=row.file?'Replace':'Choose file'
  right.append(action(label,()=>{
   selection=row
   byId('single').click()
  },label+' for '+row.title))
  if(row.file)right.append(action('×',()=>{
   replaceFile(row,null)
   render()
  },'Remove file for '+row.title,'remove'))
 }
 li.append(info,file,right)
 return li
}

function list(reset=false){
 if(reset){page=0;byId('queue').scrollTop=0}
 const query=byId('query').value.toLowerCase().trim()
 const filter=byId('filter').value
 const rows=current.entries.filter(row=>(!filter||state(row)===filter)&&
  (!query||[row.video,row.artist,row.title,row.channel,row.file?.name].join(' ').toLowerCase().includes(query)))
 page=Math.max(0,Math.min(page,Math.ceil(rows.length/pageSize)-1))
 const start=page*pageSize,end=Math.min(start+pageSize,rows.length)
 byId('tracks').replaceChildren(...rows.slice(start,end).map(renderTrack))
 byId('empty').hidden=!!rows.length
 byId('range').textContent=rows.length?count(start+1)+'–'+count(end)+' of '+count(rows.length):'0 tracks'
 byId('prev').disabled=!start
 byId('next').disabled=end===rows.length
}

function render(reset=false){
 const totals={queued:0,measured:0,missing:0,error:0}
 let ready=0
 for(const row of current.entries){
  totals[state(row)]++
  if(row.record)ready++
 }
 byId('summary').textContent=[
  count(totals.measured)+' of '+count(current.entries.length)+' measured',
  totals.queued&&count(totals.queued)+' queued',
  totals.error&&count(totals.error)+' to review'
 ].filter(Boolean).join(' · ')
 for(const control of document.querySelectorAll('[data-edit],#change'))control.disabled=!!job
 byId('stop').hidden=byId('progress').hidden=!job
 byId('stop').disabled=!!job?.signal.aborted
 byId('measure').hidden=!!job||full
 byId('measure').disabled=!totals.queued
 byId('save').hidden=!!job
 byId('save').disabled=!ready
 byId('save').classList.toggle('primary',!job&&ready>0&&(!totals.queued||full))
 byId('save').textContent=ready?'Save catalog ('+count(ready)+')':'Save catalog'
 byId('resume').hidden=!!job||!saved||!totals.queued
 if(!job){
  byId('status').textContent=saved&&totals.queued?'Next batch excludes previously exported tracks.':
   full?'Batch full. Save this catalog before continuing.':
   totals.error?'Use Needs review to check skipped files.':
   totals.queued?'All queued files will be measured.':
   ready?'Share the catalog with the requester.':'Select files or drop recordings here.'
 }
 list(reset)
}

async function openRequest(file){
 if(!file||job)return
 if(file.size>requestLimit)return notify('Choose a request up to 12 MiB.')
 try{
  let parsed
  try{parsed=JSON.parse(await file.text())}catch{throw Error('Choose a valid JSON request.')}
  const next=readRecordingRequest(parsed)
  if(job)return
  if(current?.entries.some(row=>row.file)&&!confirm('Clear the current files and open a different request?'))return
  current=next
  selection=null
  batch=1
  saved=full=false
  finished.clear()
  byId('start').hidden=true
  byId('workspace').hidden=byId('change').hidden=false
  byId('name').value=current.name.slice(0,86).trim()
  byId('edition').value='recording'
  byId('query').value=byId('filter').value=''
  notify()
  render(true)
  byId('files').focus()
 }catch(error){notify(error.message)}
}

function addFiles(files){
 if(!current||job||!files.length)return
 if(files.length>24000)return notify('Choose a smaller folder with up to 24,000 files.')
 const {pairs,ignored}=fileMatches(current.entries,files)
 for(const [row,file] of pairs)stage(row,file)
 if(ignored)notify(count(ignored)+' skipped. Only one file per unassigned video ID can match. Use Choose file to assign a track directly.')
 else notify()
 if(pairs.length){
  byId('query').value=byId('filter').value=''
  render(true)
 }
}

async function run(){
 if(!current||job||full)return
 const rows=current.entries.filter(row=>state(row)==='queued')
 if(!rows.length)return
 notify()
 job=new AbortController()
 const {signal}=job
 const progress=byId('progress')
 progress.max=rows.length
 progress.value=0
 byId('status').textContent='Starting the fingerprint engine…'
 render()
 let worker
 try{
  const decoder=new OfflineAudioContext(1,1,11025)
  worker=startWorker()
  const binary=Uint8Array.from(atob(fingerprintEngine),c=>c.charCodeAt(0))
  await askWorker(worker,signal,{binary},[binary.buffer])
  const seen=new Set(finished)
  for(const row of current.entries)if(row.record)seen.add(row.record.signature)
  let redraw=0
  for(const [index,row] of rows.entries()){
   signal.throwIfAborted()
   active=row
   const label=count(index+1)+' of '+count(rows.length)+' · '
   byId('status').textContent=label+row.title
   if(performance.now()>=redraw){
    render()
    redraw=performance.now()+100
   }
   try{
    const record=await measureFile(row,decoder,worker,signal,(fraction,seconds)=>{
     progress.value=index+fraction
     byId('status').textContent=label+clock(fraction*seconds)+' / '+clock(seconds)+' · '+row.title
    })
    signal.throwIfAborted()
    if(seen.has(record.signature))throw Error('This audio is already assigned to another track.')
    if(!fitsCatalog(current.entries,record)){
     full=true
     saved=false
     break
    }
    seen.add(record.signature)
    row.record=record
    row.bytes=recordBytes(record)
    saved=false
   }catch(error){
    if(signal.aborted)throw error
    row.error=error?.message||'Could not measure this file.'
   }
   progress.value=index+1
   active=null
  }
 }catch(error){
  notify(signal.aborted?'Stopped. Unfinished files stay queued.':error.message)
 }finally{
  worker?.terminate()
  job=active=null
  render()
 }
}

function download(){
 if(job||!current)return
 try{
  const date=new Date().toISOString().slice(0,10)
  const text=catalogText({...current,name:byId('name').value.trim()||current.name},date)
  const url=URL.createObjectURL(new Blob([text],{type:'application/json'}))
  const link=document.createElement('a')
  link.href=url
  link.download='sample-sniffer-'+date+'-'+batch+'.json'
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(()=>URL.revokeObjectURL(url),30000)
  saved=true
  notify()
  render()
 }catch(error){notify(error.message)}
}

function choose(button,input,handle){
 const picker=byId(input)
 byId(button).onclick=()=>picker.click()
 picker.onchange=()=>{
  handle(picker.files)
  picker.value=''
 }
}
choose('open','request',files=>openRequest(files[0]))
byId('change').onclick=()=>byId('request').click()
choose('folder','directory',addFiles)
choose('files','many',addFiles)
byId('folder').hidden=!('webkitdirectory' in byId('directory'))
byId('single').onchange=()=>{
 const input=byId('single')
 if(selection&&!job&&input.files.length){
  stage(selection,input.files[0])
  notify()
  render()
 }
 selection=null
 input.value=''
}
byId('edition').onchange=()=>{
 if(job)return
 for(const row of current.entries)if(row.file&&!row.record){
  row.version=byId('edition').value
  row.error=null
 }
 render()
}
byId('query').oninput=byId('filter').onchange=()=>list(true)
for(const [button,delta] of [['prev',-1],['next',1]]){
 byId(button).onclick=()=>{
  page+=delta
  byId('queue').scrollTop=0
  list()
 }
}
byId('measure').onclick=run
byId('stop').onclick=()=>{
 job?.abort()
 byId('stop').disabled=true
 byId('status').textContent='Stopping…'
}
byId('save').onclick=download
byId('resume').onclick=()=>{
 if(!saved||job)return
 for(const row of current.entries)if(row.record){
  finished.add(row.record.signature)
  row.saved=batch
  row.file=row.record=null
 }
 batch++
 full=saved=false
 render()
 run()
}
document.addEventListener('dragover',event=>{
 event.preventDefault()
 if(!job)document.body.classList.add('drag')
})
document.addEventListener('dragleave',event=>{
 if(!event.relatedTarget)document.body.classList.remove('drag')
})
document.addEventListener('drop',event=>{
 event.preventDefault()
 document.body.classList.remove('drag')
 if(job)return
 const files=event.dataTransfer.files
 if(current)addFiles(files)
 else if(files.length===1)openRequest(files[0])
 else notify('Drop one JSON request to start.')
})
