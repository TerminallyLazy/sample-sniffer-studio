const dialog=$('dialog')
dialog.addEventListener('close',()=>{showDetails=false;dialog.classList.remove('detailsView')})
function openDialog(title,body){
 dialog.innerHTML=`<div class="row dialogTitle"><h2>${title}</h2><div class="spacer"></div>${btn('close','X','','icon','Close')}</div>${body}`
 if(!dialog.open)dialog.showModal()
}
function filesDialog(){chooseStudioTrack('song')}
function projectMenu(){
 if(!p.target.pcm.length)return filesDialog()
 openDialog('Project',`<p>${esc(p.target.name)} · ${timecode(secs(p.target))}</p><div class="dialogActions">
 ${btn('save','Save','Save project with audio','btn')}${btn('projectFile','FolderOpen','Open saved project','btn')}
 ${btn('import','Upload','Change song','btn')}${btn('sources','Library','References','btn')}</div>`)
}
function libraryDialog(){
 if(!p.target.pcm.length)return filesDialog()
 if(!p.refs.length&&!p.backing?.length&&!p.credits?.length)return chooseStudioTrack('reference')
 const links=typeof getSourceLinks==='function'?getSourceLinks(p):[]
 openDialog('References',`
 <div class="library">${p.refs.map((a,i)=>`<div class="row">${svg('Disc3')}<div>${esc(a.name)}<small>${timecode(secs(a))} · ${studioCount(links.filter(m=>m.asset===a.id).length,'linked passage')}</small>${a.source?'<small><a href="'+esc(a.source.page)+'" target="_blank" rel="noopener noreferrer">'+esc(a.source.license)+' · Source & credits</a></small>':''}</div><div class="spacer"></div>${btn('remove-'+i,'X','','icon','Remove '+esc(a.name))}</div>`).join('')}${creditRows(p)}</div>
 <div class="library">${(p.backing||[]).map((a,i)=>`<div class="row"><div>${esc(a.name)}<small>Outside Sniff &amp; Trace</small></div><div class="spacer"></div>${btn('reattach-'+i,'Plus','Use in Trace','btn compact')}</div>`).join('')}</div>
 <div class="dialogActions">${btn('chooseRef','FolderPlus','Add reference','btn primary')}${p.refs.length||p.backing?.length?btn('unload','X','Unload recordings…','btn'):''}</div>`)
}
function download(blob:Blob,name:string){
 const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name
 const root=dialog.open?dialog:document.body;root.appendChild(a);a.click();a.remove()
 setTimeout(()=>URL.revokeObjectURL(a.href),30000)
}
async function exportWav(loop=false){
 if(!p.clips.length&&!p.groove?.enabled)return notify('There are no chops to export.')
 const [start,end]=loop?region():[0,projectEnd()]
 const name=p.target.name
 let out
 try{out=await renderBounce(start,end)}catch{notify('Could not render this selection. Choose a shorter region.');return}
 download(new Blob([groove.wav(out)],{type:'audio/wav'}),name+(loop?' - Loop':' - Rebuild')+'.wav')
 dialog.close();notify('Rendered '+timecode(end-start)+' of audio · 44.1 kHz WAV')
}
function exportDialog(){
 if(!p.range)return exportWav()
 openDialog('Export WAV',`<div class="dialogActions">${btn('wavLoop','Repeat','Selected loop · '+timecode(p.range[1]-p.range[0]),'btn primary')}${btn('wav','Download','Full rebuild · '+timecode(projectEnd()),'btn')}</div>`)
}
function replaceAfterCheck(action){
 if(!dirty){dialog.close();action();return}
 pending=action
 openDialog('Replace the arrangement?',`<p>This will replace your current edits. Save a project first to keep your changes.</p><div class="dialogActions">${btn('save','Save','Save current project','btn')}${btn('proceed','RefreshCcw','Replace arrangement','btn')}${btn('close','X','Cancel','btn')}</div>`)
}
let pending=null
async function decode(file:File){
 if(file.size>190*1024*1024)throw Error('Choose a smaller audio file.')
 const data=await file.arrayBuffer()
 const decoded=readStudioWave(data)??await new OfflineAudioContext(1,1,44100).decodeAudioData(data)
 if(decoded.duration<.08||decoded.duration>1080)throw Error('Choose a recording between 0.08 seconds and 18 minutes.')
 const pcm=new Float32Array(decoded.length)
 for(let c=0;c<decoded.numberOfChannels;c++){
    const lane=decoded.getChannelData(c)
    for(let i=0;i<pcm.length;i++)pcm[i]+=lane[i]/decoded.numberOfChannels
 }
 const item={id:id(),name:file.name.replace(/\.[a-z0-9]+$/i,''),pcm}
 bindStudioFile(item,file)
 if(decoded.numberOfChannels===2)stereoInputs.set(pcm,new WeakRef(decoded))
 return item
}
// Read ordinary 44.1 kHz PCM and float WAVs without a media service.
// Leave other codecs, layouts and sample-rate conversion to Web Audio.
function readStudioWave(data:ArrayBuffer){
 if(data.byteLength<44)return
 const v=new DataView(data),word=i=>v.getUint16(i,true),long=i=>v.getUint32(i,true)
 if(long(0)!==0x46464952||long(8)!==0x45564157)return
 let fmt=0,offset=0,size=0
 const limit=Math.min(data.byteLength,8+long(4))
 for(let i=12;i+8<=limit;){
  const name=long(i),n=long(i+4)
  if(i+8+n>limit)return
  if(name===0x20746d66&&n>=16)fmt=i+8
  if(name===0x61746164){offset=i+8;size=n}
  if(fmt&&offset)break
  i+=8+n+(n%2)
 }
 if(!fmt||!offset||!size||long(fmt+4)!==44100)return
 const format=word(fmt),channels=word(fmt+2),block=word(fmt+12),bits=word(fmt+14)
 if((channels!==1&&channels!==2)||block!==channels*bits/8||!block||size%block)return
 if(!(format===1&&[8,16,24,32].includes(bits)||format===3&&bits===32))return
 const length=size/block,duration=length/44100
 if(duration<.08||duration>1080)throw Error('Choose a recording between 0.08 seconds and 18 minutes.')
 const rows=[]
 for(let ch=0;ch<channels;ch++){
  const row=new Float32Array(length)
  for(let j=0,k=offset+ch*bits/8;j<length;j++,k+=block){
   const sample=format===3?v.getFloat32(k,true):
    bits===32?v.getInt32(k,true)/2147483648:
    bits===24?(v.getInt8(k+2)*65536+word(k))/8388608:
    bits===16?v.getInt16(k,true)/32768:(v.getUint8(k)-128)/128
   if(!Number.isFinite(sample))throw Error('The recording contains an invalid audio sample.')
   row[j]=sample
  }
  rows.push(row)
 }
 return {numberOfChannels:channels,sampleRate:44100,length,duration,getChannelData:ch=>rows[ch]}
}
async function readFiles(list:File[],kind:string){
 const seq=newWork();dialog.close()
 try{
  if(kind==='projectFile'||/\.sniff$/i.test(list[0].name)){
    const data=await deserializeProject(list[0])
    if(seq!==generation)return
    finishWork();install(data);dirty=JSON.stringify(p.clips)!==JSON.stringify(p.baseline);toolbar()
    if(isMap()&&hasSourceMap())openStudioTrace()
    notify('Project opened');return
  }
 }catch(e){
  if(seq!==generation)return
  cancelWork(e.name==='EncodingError'?'This recording could not be decoded. Try a WAV or MP3.':e.message)
 }
}
for(const name of ['targetFile','sourceFiles','projectFile']){
 $(name).onchange=e=>{
  const files=Array.from(e.target.files)
  e.target.value=''
  if(files.length)receiveStudioFiles(files,name==='sourceFiles'?'reference':'song')
 }
}
dialog.onclick=e=>{if(e.target===dialog){const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close()}}
