// Shared actions keep the same place when the user changes workspaces.
const fileActions=$('fileActions')
const studioTriggers=new WeakMap<Element,HTMLElement>()
function syncWorkspaceControls(){
 const hasSong=!!p.target.pcm.length,run=runActive()
 const analyze=$('analyzeTrack'),notes=$('runNotes')
 analyze.hidden=!hasSong||page==='gallery'||!!story||run||studioBridge.codexRunning
 analyze.disabled=busy||reviewBusy||!!reviewSession
 $('fileMenu').disabled=busy||!!story
 analyze.title=studioBridge.browser?'Investigate in this browser':studioBridge.codexAvailable?'Analyze with Astra · '+(p.refs.length?p.refs.length+' selected references':'Current song')+(analysisDefaults.credits?' · Public credits':'')+' · '+(analysisDefaults.limitMinutes?analysisDefaults.limitMinutes+' min':'No time limit'):'Analyze locally'
 const options=$('analysisOptions')
 options.hidden=analyze.hidden||!studioBridge.codexAvailable&&!studioBridge.browser
 options.disabled=analyze.disabled
 notes.hidden=!hasSong||!!story||!getInvestigationFindings().length&&!hasResearch(p)
 notes.title=studioRun.media==='verified'?'Astra · Audio and vision verified':'Review evidence'
 for(const item of fileActions.querySelectorAll('[data-loaded]'))item.hidden=!hasSong
 const hasLinks=hasSong&&!linkIndex.pending&&!!getSourceLinks(p).length
 $('mapExport').hidden=!hasLinks&&(!hasSong||linkIndex.pending||!hasResearch(p))
 const dock=motionDesk.classList.contains('docked')
 const views=$('traceViews')
 const shown=page==='map'&&!busy&&!story&&hasSong&&hasSourceMap()
 views.hidden=!shown
 if(!shown)return
 const bar=dock?$('motionHandle'):$('mapBar')
 if(views.parentNode!==bar)bar.prepend(views)
 const overview=sourceMapOpen()
 const detail=dock&&!overview
 $('traceMap').lastChild.textContent=detail?'Full map':'Map'
 $('traceMap').title=detail?'Full map':'Source map'
 $('traceMap').setAttribute('aria-label',$('traceMap').title)
 const selected=overview&&dock?(mapEditing?'runMap':mapAsList?'mapList':'traceMap'):''
 $('runMap').disabled=!hasLinks||!!reviewSession
 for(const el of views.querySelectorAll('button'))el.setAttribute('aria-pressed',String(el.id===selected))
 $('mapList').disabled=!hasLinks
}
function placeMenu(menu,trigger){
 const r=trigger.getBoundingClientRect()
 const left=clamp(r.right-menu.offsetWidth,8,Math.max(8,innerWidth-menu.offsetWidth-8))
 const top=r.bottom+menu.offsetHeight+8>innerHeight&&r.top>=menu.offsetHeight+12?r.top-menu.offsetHeight-6:r.bottom+6
 menu.style.left=px(left);menu.style.top=px(clamp(top,8,Math.max(8,innerHeight-menu.offsetHeight-8)))
}
function bindStudioMenu(menu,trigger){
 studioTriggers.set(menu,trigger)
 menu.addEventListener('beforetoggle',event=>{
   if(event.newState==='open'){
    syncWorkspaceControls()
    if(menu===fileActions)syncLinkedCutsAction()
   }
   trigger.setAttribute('aria-expanded',String(event.newState==='open'))
 })
 menu.addEventListener('toggle',event=>{
  if(event.newState==='open')placeMenu(menu,trigger)
 })
 menu.addEventListener('click',event=>{if(event.target.closest('button'))menu.hidePopover()})
 menu.addEventListener('keydown',e=>{
  if(!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return
  e.preventDefault();e.stopPropagation()
  const items=Array.from(menu.querySelectorAll('button:not([disabled]):not([hidden])')) as HTMLButtonElement[]
  const current=items.indexOf(document.activeElement as HTMLButtonElement)
  const next=e.key==='Home'?0:e.key==='End'?items.length-1:current+(e.key==='ArrowDown'?1:-1)
  items[(next+items.length)%items.length]?.focus()
 })
 trigger.onkeydown=e=>{
  if(e.key==='ArrowDown'){
   e.preventDefault()
   if(!menu.matches(':popover-open'))menu.showPopover()
   menu.querySelector('button:not([hidden]):not([disabled])')?.focus()
  }
 }
}
bindStudioMenu(fileActions,$('fileMenu'))
$('mapExport').onclick=exportSourceMap
function chooseTraceView(list){
 if(!hasSourceMap()||busy||story)return
 pauseMotionFollow()
 if(!sourceMapOpen())openStudioTrace()
 if(sourceMapOpen()){
   if(list&&mapModel.links.length)setMapList(true)
   else if(mapEditing)setMapEditing(false)
   else fullSourceMap()
 }
}
$('traceMap').onclick=()=>chooseTraceView(false)
$('mapList').onclick=()=>chooseTraceView(true)
window.addEventListener('resize',()=>{
 for(const menu of document.querySelectorAll('.studioMenu:popover-open')){
  const trigger=studioTriggers.get(menu)
  if(trigger?.offsetWidth)placeMenu(menu,trigger)
  else (menu as HTMLElement).hidePopover()
 }
})
