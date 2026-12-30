let shelfAt=0,shelfKey='',shelfDOM='',needle=0
const bins=new Float32Array(512)
function animateHardware(){
 localAudition.sync()
 phono.draw()
 const active=!!(phono.active||localAudition.active||playing||cycleSource||currentVoices.size||audition||padVoices.size||(story&&!story.paused))
 if(!active&&needle<.01&&vuEnergy<.000001)return
 if(!active)bins.fill(0)
 let peak=0
 if(analyser&&active){analyser.getFloatTimeDomainData(bins);for(let i=0;i<bins.length;i++)peak=Math.max(peak,Math.abs(bins[i]))}
 readMeter(active)
 needle=Math.max(peak,needle*.89)
 grilleLevel(needle,active)
 $('meters').style.setProperty('--meter',pct(clamp(1+Math.log10(Math.max(.001,needle))/3,0,1)))
}
function sleeveItems(){
 const crate=crateView()
 const active=[p.target,...p.refs].filter(a=>a.pcm?.length)
 const boundFile=(a:AudioAsset)=>typeof studioFiles==='undefined'?undefined:studioFiles.get(a.pcm)
 const tracks=crate.tracks.map((item,i)=>{
  const saved=typeof linkStore!=='undefined'&&!item.isPlaylist?linkStore.peek(crate,item):undefined
  const asset=saved&&active.find(a=>a.youtube?.id===item.id&&a.youtube.start===item.start&&(!boundFile(a)||boundFile(a)===saved.file))
  return {...item,index:i,art:-1,link:item,...(saved?{asset,file:saved.file,id:saved.id,session:saved.session,video:false}:{})}
 })
 const local=crateMedia.items(crate).map(row=>{
  const asset=active.find(a=>boundFile(a)===row.file)
  return asset?{...row,asset}:row
 })
 const sources=[...tracks,...local]
 const project=active.filter(asset=>!sources.some(s=>s.asset===asset))
 return [...sources,...project.map(asset=>({title:asset.name,art:-1,asset}))]
}
function dragSleeve(e:DragEvent,index:number){
 const item=sleeveItems()[index]
 if(!e.dataTransfer||!item||item.isPlaylist){e.preventDefault();return}
 e.dataTransfer.effectAllowed='copy'
 e.dataTransfer.setData('application/x-sniffer-track',String(index))
}
function cycleSleeve(n){
 const items=sleeveItems(),len=items.length
 if(!len)return
 let next=(shelfAt+n+len)%len
 if(typeof isDeckRecording==='function'&&page==='studio'&&items.some(isDeckRecording)){
  while(!isDeckRecording(items[next]))next=(next+Math.sign(n||1)+len)%len
 }
 drawCrate(undefined,next)
}
function drawCrate(preferId?:string,requested?:number){
 window.studioReady=true
 const crate=crateView(),items=sleeveItems()
 const key=crate.name+':'+items.map(a=>a.id||a.asset?.id).join(':')+'/'+crate.current+'/'+p.target.id
 if(key!==shelfKey){shelfAt=Math.max(0,crate.current);shelfKey=key}
 if(preferId){const index=items.findIndex(t=>t.file&&t.id===preferId);if(index>=0)requested=index}
 if(typeof resolveDeckSleeve==='function')shelfAt=resolveDeckSleeve(items,shelfAt,requested)
 else if(requested!==undefined)shelfAt=requested
 shelfAt=items.length?clamp(shelfAt,0,items.length-1):0
 if(localAudition.id&&localAudition.id!==items[shelfAt]?.id)localAudition.release()
 if(!$('gallery').hidden)renderGallery()
 const now=items[shelfAt]
 if(typeof phono!=='undefined'&&page==='studio')phono.select(now)
 if(typeof recordDeckVisible==='function'&&page==='rack'&&recordDeckVisible())syncDeckMenu(items)
 // Cache the faces actually on display, even deep into a long crate.
 const faces=Array.from({length:Math.min(4,items.length)},(_,i)=>items[(shelfAt+i)%items.length])
 const check=JSON.stringify([key,shelfAt,items.length,now?.asset===p.target,
  faces.map(t=>[t.title,t.art,t.thumb,t.isPlaylist,!!t.file,t.video])])
 if(check===shelfDOM)return
 shelfDOM=check
 $('crateName').textContent=crate.name
 $('recordTitle').draggable=!!now&&!now.isPlaylist
 if(!now){
  $('recordTitle').innerHTML='<span>Add a track</span>'
  $('recordTitle').title='Open Crates'
  $('shelf').innerHTML='<button class="emptyShelf" data-act="crates">'+svg('Plus',22)+' Add link</button>'
  return
 }
 $('recordTitle').innerHTML=`<span>${esc(now.title)}</span><small>${now.link&&now.file?'YouTube · Sampled':now.file?(now.video?'Local video':'Local audio'):now.index!==undefined?(now.isPlaylist?'YouTube playlist':'YouTube'):now.asset===p.target?'Target':'Source'} · ${shelfAt+1}/${items.length}</small>`
 $('recordTitle').title='Cue '+now.title
 let sleeves=''
 for(let i=faces.length-1;i>=0;i--){
   const data=faces[i]
   const cls='jacket j'+i+(data.art>=0?' art art'+data.art:' generic')
   sleeves+=`<button class="${cls}" title="${esc(data.title)}" aria-label="${i?'Show':'Cue'} ${esc(data.title)}" data-stack="${i}" draggable="${!data.isPlaylist}">${data.art>=0?'':`<span>${svg(data.isPlaylist?'ListMusic':'Disc3',35)}${esc(data.title)}</span>`}${data.thumb?`<img draggable="false" alt="" src="${esc(data.thumb)}" referrerpolicy="strict-origin-when-cross-origin">`:''}</button>`
 }
 $('shelf').innerHTML=`<div class="records">${sleeves}</div><div class="binface"><span></span></div>`
 $$('#shelf img').forEach(im=>im.onerror=()=>im.remove())
}
function cueSleeve(){
 const item=sleeveItems()[shelfAt]
 if(!item)return switchPage('gallery')
 if(page==='studio'&&(item.file||item.asset)){phono.select(item);return phono.toggle()}
 if(item.file)return localAudition.cue(item)
 if(item.index!==undefined)return cueTrack(item.index)
 if(item.asset===p.target&&!p.range){if(mode==='target'&&playing)togglePlay();else changeMode('target',true);return}
 if(story)exitStory(false)
 const s={id:'',asset:item.asset.id,start:0,end:secs(item.asset)}
 if(audition?.s?.id===''&&audition.s.asset===item.asset.id)return stopPreview(false)
 preview(null,'raw',s);notify('Auditioning '+item.title)
}
$('recordTitle').ondragstart=e=>dragSleeve(e,shelfAt)
$('shelf').ondragstart=e=>{
 const b=e.target.closest('[data-stack]')
 if(b)dragSleeve(e,(shelfAt+Number(b.dataset.stack))%sleeveItems().length)
}
$('shelf').onclick=e=>{const b=e.target.closest('[data-stack]');if(b){if(+b.dataset.stack)cycleSleeve(+b.dataset.stack);else cueSleeve()}}
$('shelf').onwheel=e=>{if(!e.deltaY)return;e.preventDefault();if(Date.now()-($('shelf').scrolled||0)>250){cycleSleeve(Math.sign(e.deltaY));$('shelf').scrolled=Date.now()}}
