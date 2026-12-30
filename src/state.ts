type AudioAsset={id:string,name:string,pcm:Float32Array,autoCrate?:boolean,youtube?:{id:string,start:number,offset:number|null},source?:{license:string,page:string}}
type Chop={id:string,at:number,slice:string,reverse:boolean,rate:number,pitch:number,gain:number,score:number,trimStart?:number,trimEnd?:number,fade?:number,solo?:boolean,mute?:boolean,confirmed?:boolean,edited?:boolean,alternatives?:any[]}
type Cut={id:string,asset:string,start:number,end:number}
type Region=[number,number]
type SourceProbe={asset:string,from:number,frames:number,pos:number,size:number,rate:number,pitch:number,reverse:boolean}
type Project={sourceVideos?:SourceVideo[],backing?:AudioAsset[],excluded?:Set<string>,traceEdits?:{asset:string,from:number[],to:number[]}[],probes?:SourceProbe[],credits?:{artist:string,title:string,confidence:string,urls:string[],asset?:string}[],groove?:any,program?:any,music?:any,beatOffset?:number,tone?:{low:number,high:number},target:AudioAsset,refs:AudioAsset[],slices:Cut[],clips:Chop[],baseline:Chop[],events:string[],bpm:number,range:Region|null,demo:boolean}
const $=(id:string)=>document.getElementById(id) as any
const $$=(sel:string)=>Array.from(document.querySelectorAll(sel)) as HTMLElement[]
const svg=(n:string,w=18)=>`<svg width="${w}" height="${w}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class="i${n}">${icons[n]||''}</svg>`
const esc=(s:any)=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
function btn(action,icon,label,style='icon',title='',disabled=false){
 const hint=esc(title||label||action)
 return `<button data-act="${action}" class="${style}" title="${hint}" aria-label="${hint}" ${disabled?'disabled':''}>${icon?svg(icon):''}${label}</button>`
}
const clamp=(v,l,h)=>Math.max(l,Math.min(v,h))
const pct=n=>(n*100).toFixed(5)+'%'
const frame=(v:number)=>Math.round(v*44100)
const secs=(asset:AudioAsset)=>asset.pcm.length/44100
function timecode(t:number,d=2){
 const n=Math.round(t*10**d)/10**d
 return Math.floor(n/60).toString().padStart(2,'0')+':'+(n%60).toFixed(d).padStart(d?d+3:2,'0')
}
const id=()=>Math.random().toString(36).slice(2,11)
const projectAudioSeconds=typeof snifferDocument==='undefined'?3600:snifferDocument.capacity
const empty=()=>({target:{name:'No song',id:'pending',pcm:new Float32Array(0)},refs:[],clips:[],baseline:[],slices:[],events:[],bpm:120,range:null,demo:false})
let p:Project=empty(), selected='', mode='target',pos=0, looping=false,snap=true,zoom=1,viewStart=0,volume=.78,muted=false
let sourceAxis={lo:0,hi:1,width:1}
let undoStack:any[]=[],redoStack:any[]=[], dirty=false,showDetails=false,allCopies=false
let busy=false, worker:Worker|null=null, generation=0,toastHandle,progress=0
// Only refs enter Sniff and Trace. Backing recordings can still supply
// existing cuts and pads without becoming analysis candidates.
const assets=()=>[p.target,...p.refs,...(p.backing||[])]
const getAsset=(id)=>assets().find(a=>a.id===id)
const getSlice=(id)=>p.slices.find(s=>s.id===id)
const isMix=()=>!p.slices.length||p.slices.every(s=>s.asset===p.target.id)
const beat=()=>60/p.bpm
const duration=(clip)=>clipDuration(p.slices,clip)
const lengthOf=(clips)=>clips.reduce((m,c)=>Math.max(m,c.at+duration(c)),secs(p.target))
const projectEnd=()=>lengthOf(p.clips)||4
const region=():Region=>p.range||[0,projectEnd()]
const viewWidth=()=>projectEnd()/zoom
const xAt=(t)=>((t-viewStart)/viewWidth())
const getSel=()=>p.clips.find(c=>c.id===selected)
const editClip=(c)=>{c.edited=true;return c}
const clipAt=(t,list=p.clips)=>list.filter(c=>c.at<=t+.00001&&c.at+duration(c)>t+.00001).sort((a,b)=>b.at-a.at)[0]
const ordered=()=>[...p.clips].sort((a,b)=>a.at-b.at)
const cutAudio=(s:Cut)=>getAsset(s.asset).pcm.subarray(frame(s.start),frame(s.end))
let renderCache=new Map(), mixCache=null
function rendered(c:Chop){
 const key=JSON.stringify(c)
 if(!renderCache.has(key)){
   if(renderCache.size>120) renderCache.clear()
   renderCache.set(key,renderClip(assets(),p.slices,c))
 }
 return renderCache.get(key)
}
function mix(){
 if(!mixCache)mixCache=renderMix(assets(),p.slices,p.clips,0,projectEnd())
 return mixCache
}
function notify(s,time=2700){
 $('toast').hidden=false;$('toast').textContent=s;clearTimeout(toastHandle)
 toastHandle=setTimeout(()=>$('toast').hidden=true,time)
}
function boundView(){
 viewStart=clamp(viewStart,0,projectEnd()-viewWidth())
 if(mode!=='source')pos=clamp(pos,0,projectEnd())
}
function snapshot(){return {clips:structuredClone(p.clips),slices:p.slices,selected,...(typeof rackSnapshot==="function"?rackSnapshot():{})}}
function commit(mutator,before=snapshot()){
 if(busy||story)return
 undoStack.push(before);if(undoStack.length>75)undoStack.shift()
 redoStack=[];mutator();dirty=true
 afterEdit(!!before.recordings)
}
function afterEdit(recordings=false){
 if(recordings)resetRecordingViews()
 mixCache=null;if(typeof invalidatePlayback==="function")invalidatePlayback();boundView()
 if(!getSel())selected=p.clips[0]?.id||''
 if(audition)stopPreview()
 if(mode==='source'){stopMain();pos=lastSourcePos}
 mode=recordings?'target':'rebuild'
 if(playing)startMain(currentTime())
 render()
 if(recordings&&page==='map')dockStudioTrace({view:'trace'})
}
function historyStep(redo=false){
 const src=redo?redoStack:undoStack,dst=redo?undoStack:redoStack
 if(!src.length||story||busy)return
 const next=src.at(-1),inverse=snapshot()
 if(next.recordings){
  try{inverse.recordings=restoreRecordings(next.recordings)}
  catch(e){notify(e.message);return false}
 }
 dst.push(inverse);src.pop();p.clips=next.clips;p.slices=next.slices||p.slices;if(typeof restoreRack==="function")restoreRack(next);selected=next.selected;sourceKey="";dirty=true;renderCache.clear()
 afterEdit(!!next.recordings)
 return true
}
function updateCut(changes:any,before?:any){
 const c=getSel();if(!c)return
 commit(()=>{for(const a of p.clips)if(a===c||(allCopies&&c.slice===a.slice))Object.assign(editClip(a),changes)},before)
}
function install(proj:Project){
 if(typeof resetMotion==='function')resetMotion()
 silence();p=proj;if(typeof rememberSong==='function')rememberSong();if(typeof bootRack==="function")bootRack();sourceKey="";drawTone();mixCache=null;renderCache.clear();selected=p.clips[0]?.id||''
 mode='target';looping=false;pos=region()[0];zoom=1;viewStart=0
 dirty=false;allCopies=false;showDetails=false;undoStack=[];redoStack=[]
 render()
 if(typeof refreshDisplays==='function')refreshDisplays()
}
// WebKit can still be resolving a worker's Blob URL when the
// constructor returns. Release it together with the worker.
let workURL=''
function stopWorkThread(){
 worker?.terminate();worker=null
 if(workURL)URL.revokeObjectURL(workURL)
 workURL=''
}
function newWork(){
 if(typeof resetMotion==='function')resetMotion()
 const seq=++generation
 stopWorkThread();busy=true;progress=0;silence()
 if($('waitRack'))$('waitRack').hidden=false
 if($('traceSpin')){$('traceSpin').hidden=false;$('traceProgress').textContent='Reading audio…'}
 $('loading').hidden=false
 $('loading').innerHTML=`<div class="row"><div class="spinner"></div><span id="loadText">Reading audio…</span>${btn('cancel','X','Cancel','btn compact')}</div>`
 return seq
}
function finishWork(){
 if($('waitRack'))$('waitRack').hidden=true
 if($('traceSpin'))$('traceSpin').hidden=true
 busy=false;stopWorkThread();$('loading').hidden=true
}
let prior:Project|null=null
function cancelWork(message="Analysis canceled"){
 ++generation;finishWork()
 if(prior)p=prior
 prior=null;render();notify(message)
}
function runAnalysis(target:AudioAsset,refs:AudioAsset[],range:Region|null=null,onReady?:()=>void,fresh=false){
 if(!target?.pcm.length)return chooseStudioTrack('song')
 const seq=newWork()
 prior=p
 const sameTarget=!fresh&&prior?.target.pcm===target.pcm
 const traceEdits=sameTarget?prior.traceEdits?.filter(m=>refs.some(a=>a.id===m.asset&&prior.refs.includes(a))):undefined
 const probes=sameTarget&&typeof comparisonProbes==='function'?comparisonProbes(prior).filter(m=>refs.some(a=>a.id===m.asset&&prior.refs.includes(a))):[]
 p={...empty(),target,refs,range,...(sameTarget&&prior.excluded&&{excluded:prior.excluded}),...(sameTarget&&prior.credits&&{credits:prior.credits}),...(sameTarget&&prior.sourceVideos&&{sourceVideos:prior.sourceVideos}),...(probes.length&&{probes}),...(traceEdits?.length&&{traceEdits})}
 pos=range?.[0]||0;zoom=1;viewStart=0
 render()
 const url=URL.createObjectURL(new Blob([workScript],{type:'text/javascript'}))
 workURL=url
 try{worker=new Worker(url)}catch{return cancelWork('Could not start audio analysis.')}
 worker.onerror=e=>{if(seq===generation)cancelWork('Analysis stopped. '+e.message)}
 worker.onmessage=({data})=>{
   if(seq!==generation)return
   if(data.error)return cancelWork(data.error)
   if(data.progress!==undefined){$('loadText').textContent='Finding chops · '+data.progress+'%';if($('waitRack')?.querySelector)$('waitRack').querySelector('span').textContent=$('loadText').textContent}
   if(data.result){
     const {bpm,clips,slices,events,music}=data.result
     finishWork();prior=null
     // Start fresh keeps the decoded song. Discard its previous searches
     // only after a successful analysis, before rendering or starting Astra.
     if(fresh){
       if(typeof trackClues!=='undefined')trackClues.delete(target.pcm)
       if(typeof sourceEvents!=='undefined')sourceEvents.delete(target.pcm)
       if(typeof catalogHistory!=='undefined')catalogHistory.delete(target.pcm)
       if(typeof songMeasures!=='undefined')songMeasures.delete(target.pcm)
       if(typeof folderMisses!=='undefined')folderMisses.delete(target.pcm)
     }
     install({...p,music,bpm:music?.bpm&&music.tempoConfidence>=.55?music.bpm:bpm,beatOffset:music?.beatOffset||0,clips,slices,events,baseline:structuredClone(clips)})
     if(data.result.ignoredReferences?.length)notify("Skipped duplicate copies of the song.",4300)
     if(onReady){onReady();return}
     if(!clips.length)notify('No playable chops found. Try a different passage.',4300)
     else if(isMix())notify('Source unknown. Showing chops from this mix.',4200)
   }
 }
 worker.postMessage({target,refs,options:range?{start:range[0],end:range[1]}:{}})
}
