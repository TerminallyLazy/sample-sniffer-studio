// Coordinates of modules live in world units. Only the plane is transformed.
// Screen-space transport and navigation remain reachable even off the grid.
const workArea=$('space'),plane=$('plane'),windowIDs=['crate','arrangement','sampler','output','agent']
const layoutKey='sniffer.desk.3'
let camera={x:0,y:0,k:1},isTiled=true,front=4,soloView=null
const mobileDesk=()=>workArea.clientWidth<850&&!document.body.classList.contains('flowSplit')
const modules=()=>windowIDs.map($)
const visibleWindows=()=>modules().filter(w=>!w.hidden)
const px=n=>Math.round(n)+'px'
const extents=el=>el.hidden?['left','top','width','height'].map(k=>parseFloat(el.style[k])||0):[el.offsetLeft,el.offsetTop,el.offsetWidth,el.offsetHeight]
const minSizes={crate:[216,540],arrangement:[630,312],sampler:[510,215],output:[280,215],agent:[372,315]}
function setFrame(el,x,y,w,h){
 Object.assign(el.style,{left:px(x),top:px(y),width:px(w),height:px(h)})
}
function screenPoint(x,y){
 const r=workArea.getBoundingClientRect()
 return {x:x-r.left,y:y-r.top}
}
function captureLayout(){
 return {camera:{...camera},isTiled,width:workArea.clientWidth,height:workArea.clientHeight,frames:modules().map(el=>[...extents(el),el.hidden,+el.style.zIndex||1])}
}
function saveLayout(){
 if(mobileDesk()||soloView||document.body.classList.contains('flowSplit')||typeof isFollowingStudio==='function'&&isFollowingStudio())return
 try{localStorage.setItem(layoutKey,JSON.stringify(captureLayout()))}catch{}
}
function restoreLayout(s){
 if(!s||s.width!==workArea.clientWidth||s.height!==workArea.clientHeight||mobileDesk()||s.frames?.length!==5||![s.camera?.k,s.camera?.x,s.camera?.y].every(Number.isFinite)||s.camera.k<.04||s.camera.k>2.6)return false
 if(!s.frames.every(f=>f.length===6&&f.slice(0,4).every(Number.isFinite)&&f[2]<6000&&f[3]<5000))return false
 isTiled=s.isTiled;camera={...s.camera}
 modules().forEach((el,i)=>{
   const [x,y,w,h,hidden,z]=s.frames[i];el.hidden=hidden
   if(w&&h)setFrame(el,x,y,w,h)
   el.style.zIndex=z;front=Math.max(front,z)
 })
 syncDesk()
 return true
}
function syncDesk(smooth=false){
 if(typeof phono!=='undefined'&&page==='studio'){
  if($('crate').hidden)phono.leave()
  else phono.select(sleeveItems()[shelfAt])
 }
 $('crate').classList.toggle('soloDeck',soloView?.id==='crate')
 if(smooth&&!reduced.matches)plane.classList.add('easing')
 else plane.classList.remove('easing')
 plane.style.transform='translate('+camera.x+'px,'+camera.y+'px) scale('+camera.k+')'
 workArea.style.setProperty('--spacing',24*camera.k+'px')
 workArea.style.backgroundPosition=camera.x+'px '+camera.y+'px'
 $('ratio').textContent=Math.round(camera.k*100)+'%'
 for(const el of $$('[data-open]'))el.setAttribute('aria-pressed',String(el.dataset.open==='agent'&&!document.body.classList.contains('studioMode')?!$('remote').hidden:!$(el.dataset.open).hidden))
 $('tile').classList.toggle('tiled',isTiled&&!soloView)
 for(const w of modules()){
   const full=w.querySelector('[data-win=full]')
   full.innerHTML=svg(soloView?.id===w.id?'Minimize2':'Maximize2',15)
   full.title=soloView?.id===w.id?'Restore window':'Focus window'
   full.setAttribute('aria-label',full.title+' · '+w.getAttribute('aria-label'))
 }
}
// During live work, share the stage with Trace instead of obscuring
// controls on the right. Preserve the user's saved desktop underneath.
function tileDesk(keepAgent=false){
 if(document.body.classList.contains('flowSplit')){
   const w=workArea.clientWidth,h=workArea.clientHeight
   const k=Math.min(1,(w-28)/820,(h-28)/568)
   if(k>0){
    const W=(w-28)/k,H=(h-28)/k,g=14/k
    const lower=clamp((H-g)*.392,224,380)
    for(const el of modules())el.hidden=!['arrangement','sampler','output'].includes(el.id)
    setFrame($('arrangement'),0,0,W,H-lower-g)
    setFrame($('sampler'),0,H-lower,W-Math.max(280,W*.32)-g,lower)
    setFrame($('output'),W-Math.max(280,W*.32),H-lower,Math.max(280,W*.32),lower)
    soloView=null;isTiled=true;camera={x:14,y:14,k};syncDesk();return
   }
 }
 const agentOpen=keepAgent&&!$('agent').hidden
 soloView=null;isTiled=true
 for(const el of modules())el.hidden=el.id==='agent'&&!agentOpen
 if(mobileDesk()){
  camera={x:0,y:0,k:1};syncDesk();return
 }
 const width=workArea.clientWidth,height=workArea.clientHeight
 const k=Math.min(1,width/(agentOpen?1580:1110),height/(agentOpen?722:618))
 const limit=Math.min(1880,Math.round(width/k)),span=Math.min(1080,Math.round(height/k))
 const margin=Math.round(clamp(limit*.024,22,52)),gap=Math.round(clamp(limit*.014,14,26)),edge=Math.round(clamp(span*.04,16,38))
 const left=Math.round((width/k-limit)/2)+margin,top=Math.round((height/k-span)/2)+edge
 const h=span-2*edge,w=limit-2*margin
 const rackW=Math.round(clamp(w*(agentOpen?.167:.219),224,Math.min(h*.448,366)))
 const x=left+rackW+gap,other=w-rackW-gap
 const bottomH=Math.round(clamp(h*(agentOpen?.424:.356),agentOpen?322:217,agentOpen?450:365)),arrH=h-bottomH-gap
 const reserved=agentOpen?Math.floor(clamp(other*.317,372,470))+gap:0
 const bank=other-reserved
 const outW=Math.round(clamp(bank*.314,280,bank-510-gap))
 setFrame($('crate'),left,top,rackW,h)
 setFrame($('arrangement'),x,top,other,arrH)
 setFrame($('sampler'),x,top+arrH+gap,bank-outW-gap,bottomH)
 setFrame($('output'),x+bank-outW,top+arrH+gap,outW,bottomH)
 camera={x:0,y:0,k}
 if(agentOpen){
  setFrame($('agent'),x+bank+gap,top+arrH+gap,reserved-gap,bottomH)
  bringForward($('agent'))
 }
 syncDesk();saveLayout()
}
function placeAgent(){
 const w=clamp(workArea.clientWidth/camera.k*.345,420,540)
 const h=clamp(workArea.clientHeight/camera.k*.67,385,560)
 setFrame($('agent'),(workArea.clientWidth-camera.x)/camera.k-w-28,(workArea.clientHeight-camera.y)/camera.k-h-24,w,h)
 bringForward($('agent'))
}
function bringForward(el){
 if(+el.style.zIndex!==front)el.style.zIndex=++front
}
function leaveSolo(){
 if(!soloView)return false
 const prev=soloView.layout;soloView=null
 if(!restoreLayout(prev))tileDesk()
 return true
}
function fitDesk(target=null){
 const wins=target?[target]:visibleWindows()
 if(!wins.length||mobileDesk())return
 const l=Math.min(...wins.map(w=>w.offsetLeft)),t=Math.min(...wins.map(w=>w.offsetTop))
 const r=Math.max(...wins.map(w=>w.offsetLeft+w.offsetWidth)),b=Math.max(...wins.map(w=>w.offsetTop+w.offsetHeight))
 const W=workArea.clientWidth,H=workArea.clientHeight
 const k=clamp(Math.min((W-52)/(r-l),(H-48)/(b-t)),.04,target?2.6:1.5)
 camera={x:Math.round((W-(r+l)*k)/2),y:Math.round((H-(t+b)*k)/2),k}
 isTiled=false;syncDesk(true);saveLayout()
}
function focusDesk(el){
 if(mobileDesk()){openDesk(el);return}
 if(soloView?.id===el.id){leaveSolo();return}
 leaveSolo()
 if(el.hidden)openDesk(el)
 soloView={id:el.id,layout:captureLayout()}
 for(const w of modules())if(w!==el)w.hidden=true
 if(el.id==='crate')setFrame(el,el.offsetLeft,el.offsetTop,914,602)
 fitDesk(el)
}
function openDesk(el){
 if(typeof traceControl==='function'&&!document.body.classList.contains('studioMode'))traceControl('studio')
 leaveSolo()
 const wasHidden=el.hidden;el.hidden=false;bringForward(el)
 if(mobileDesk()){
  syncDesk();el.scrollIntoView({behavior:reduced.matches?'instant':'smooth',block:'start'});return
 }
 if(el===$('agent')&&wasHidden){
  placeAgent();isTiled=false
 }
 if(el!==$('agent')&&!el.style.width)tileDesk(true)
 const [x,y,w,h]=extents(el)
 if(x*camera.k+camera.x<0||y*camera.k+camera.y<0||(x+w)*camera.k+camera.x>workArea.clientWidth+1||(y+h)*camera.k+camera.y>workArea.clientHeight+1){
  const k=Math.min(camera.k,(workArea.clientWidth-36)/w,(workArea.clientHeight-36)/h)
  camera={k,x:(workArea.clientWidth-w*k)/2-x*k,y:(workArea.clientHeight-h*k)/2-y*k};isTiled=false
 }
 if(!reduced.matches)el.animate([{outlineColor:'#a3efeb',outlineWidth:'1px',outlineStyle:'solid'},{outlineColor:'transparent',outlineWidth:'1px',outlineStyle:'solid'}],{duration:560})
 syncDesk(true);saveLayout()
}
function hideDesk(w){
 leaveSolo()
 w.hidden=true
 if(!visibleWindows().length||w.id==='agent'&&isTiled)tileDesk()
 else {if(w.id!=='agent')isTiled=false;syncDesk();saveLayout()}
}
function zoomDesk(k,x=workArea.clientWidth/2,y=workArea.clientHeight/2){
 if(mobileDesk())return
 k=clamp(k,.24,2.6)
 camera={x:x-(x-camera.x)*k/camera.k,y:y-(y-camera.y)*k/camera.k,k}
 isTiled=false;syncDesk()
}
const deskPointers=new Map()
let moving=null
for(const el of modules()){
 const bar=el.querySelector('.rail')
 bar.insertAdjacentHTML('beforeend','<div class="row winActions"><button class="icon" data-win="min" title="Minimize window" aria-label="Minimize '+el.getAttribute('aria-label')+'">'+svg('Minus',16)+'</button><button class="icon" data-win="full"></button></div>')
 el.insertAdjacentHTML('beforeend','<div class="sizer" title="Resize window"></div>')
 el.ondblclick=e=>{if(!e.target.closest('button,input,label')&&(e.target.closest('.rail')||e.target===el))focusDesk(el)}
 bar.querySelector('[data-win=min]').onclick=()=>hideDesk(el)
 bar.querySelector('[data-win=full]').onclick=()=>focusDesk(el)
}
workArea.addEventListener('pointerdown',e=>{
 if(mobileDesk())return
 const w=e.target.closest('.module')
 if(w)bringForward(w)
 if(e.button!==1&&(e.button!==0||e.target.closest('button,input,textarea,select,a')||w&&!e.target.closest('.rail,.sizer')))return
 if(soloView&&w)return
 if(w&&e.detail>1&&!e.target.closest('.sizer'))return
 if(drag)return
 e.preventDefault()
 const current=screenPoint(e.clientX,e.clientY)
 deskPointers.set(e.pointerId,current);(w||workArea).setPointerCapture(e.pointerId)
 if(deskPointers.size===2){
   const [a,b]=Array.from(deskPointers.values())
   moving={action:'pinch',cam:{...camera},distance:Math.hypot(a.x-b.x,a.y-b.y),start:{x:(a.x+b.x)/2,y:(a.y+b.y)/2}}
 }else moving={w,action:e.button===1||!w?'pan':e.target.closest('.sizer')?'resize':'drag',frame:w?extents(w):null,start:current,cam:{...camera}}
 workArea.classList.add('moving')
})
workArea.addEventListener('pointermove',e=>{
 if(!moving||!deskPointers.has(e.pointerId))return
 const now=screenPoint(e.clientX,e.clientY)
 deskPointers.set(e.pointerId,now)
 const {w,action,start,frame,cam}=moving
 const dx=now.x-start.x,dy=now.y-start.y
 if(!dx&&!dy&&action!=='pinch')return
 isTiled=false
 if(action==='pinch'){
   const [a,b]=Array.from(deskPointers.values())
   camera={...cam};zoomDesk(cam.k*Math.hypot(a.x-b.x,a.y-b.y)/Math.max(1,moving.distance),start.x,start.y)
   camera.x+=(a.x+b.x)/2-start.x;camera.y+=(a.y+b.y)/2-start.y
 }else if(action==='pan'){
   camera.x=cam.x+dx;camera.y=cam.y+dy
 }else{
  const [x,y,width,height]=frame
  if(action==='drag'){
   const align=n=>e.shiftKey?Math.round(n/12)*12:n
   setFrame(w,align(x+dx/cam.k),align(y+dy/cam.k),width,height)
  }else{
   const [mw,mh]=minSizes[w.id]
   setFrame(w,x,y,clamp(width+dx/cam.k,mw,3800),clamp(height+dy/cam.k,mh,2240))
  }
 }
 syncDesk()
})
function releaseDesk(e){
 if(!deskPointers.delete(e.pointerId))return
 if(deskPointers.size) moving={action:'pan',cam:{...camera},start:[...deskPointers.values()][0]}
 else {moving=null;workArea.classList.remove('moving');saveLayout()}
}
for(const name of ['pointercancel','pointerup','lostpointercapture'])workArea.addEventListener(name,releaseDesk)
let saveCamTimer
workArea.addEventListener('wheel',e=>{
 if(mobileDesk()||e.target.closest('#shelf,#agentbody,.detailsView'))return
 if(!e.ctrlKey&&!e.metaKey&&e.target.closest('.module')&&!e.shiftKey)return
 e.preventDefault()
 const point=screenPoint(e.clientX,e.clientY)
 if(e.ctrlKey||e.metaKey)zoomDesk(camera.k*Math.exp(-e.deltaY*.008),point.x,point.y)
 else {camera.x-=e.deltaX+(e.shiftKey?e.deltaY:0);if(!e.shiftKey)camera.y-=e.deltaY;isTiled=false;syncDesk()}
 clearTimeout(saveCamTimer);saveCamTimer=setTimeout(saveLayout,200)
},{passive:false})
function showAgent(){
 if(typeof refreshDisplays==='function')refreshDisplays()
 if(!document.body.classList.contains('studioMode'))return floatAgent()
 const w=$('agent')
 if(!w.hidden&&+w.style.zIndex===front&&!soloView&&!mobileDesk())return hideDesk(w)
 openDesk(w);($('audioMonitor')?.hidden===false?$('holdScope'):$('prompt')).focus({preventScroll:true})
}
$('agentLaunch').onclick=()=>reviewSession?.activity||proposal?reviewMenu():showAgent()
$('bar').onclick=e=>{
 const el=e.target.closest('button');if(!el)return
 const name=el.dataset.open,op=el.dataset.cam
 if(!name&&!op)return
 if(name)return name==='agent'?showAgent():openDesk($(name))
 if(op==='tile')return tileDesk(true)
 if(op==='fit'){leaveSolo();return fitDesk()}
 zoomDesk(op==='reset'?1:camera.k*(op==='in'?1.15:1/1.15));saveLayout()
}
document.addEventListener('keydown',e=>{
 if(dialog.open||cratePanel.open)return
 const key=e.key.toLowerCase()
 if(key==='k'&&(e.metaKey||e.ctrlKey)){e.preventDefault();showAgent();return}
 if(!document.body.classList.contains('studioMode'))return
 if(key==='escape'){
  if(leaveSolo())return
  if(!$('agent').hidden&&$('agent').contains(document.activeElement))hideDesk($('agent'))
 }
 if(e.target.matches('input,textarea,select')||e.ctrlKey||e.metaKey||e.altKey)return
 if(key==='t')tileDesk(true)
 if(key==='f'&&!e.defaultPrevented){leaveSolo();fitDesk()}
})
let priorDeskSize=[workArea.clientWidth,workArea.clientHeight],wasNarrow=mobileDesk()
window.addEventListener('resize',()=>{
 clearTimeout(window.deskTimer)
 window.deskTimer=setTimeout(()=>{
   if(priorDeskSize[0]===workArea.clientWidth&&priorDeskSize[1]===workArea.clientHeight)return
   priorDeskSize=[workArea.clientWidth,workArea.clientHeight]
   if(wasNarrow!==mobileDesk()||isTiled||soloView)tileDesk(true);else fitDesk()
   wasNarrow=mobileDesk()
 },90)
})
function initDesk(){
 let initial=null
 try{initial=JSON.parse(localStorage.getItem(layoutKey))}catch{}
 if(!restoreLayout(initial))tileDesk()
 if(mobileDesk())$('agent').hidden=true
 const observer=new ResizeObserver(()=>{
  if($('arrangement').offsetWidth&&p.target.pcm.length&&!drag){layoutTracks();updateCursors()}
 })
 observer.observe($('arrangement'))
 new ResizeObserver(()=>drawChopWave()).observe($('sampler'))
}
