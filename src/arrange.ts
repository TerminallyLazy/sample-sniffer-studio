let arrangeFrame=0
const timelineAxis=()=>timelineWindow(0,projectEnd(),zoom,viewStart)
const maxTimelineZoom=()=>Math.max(2,projectEnd()/.35)
const arrangeZoom=$('arrangeZoom')
const arrangeControls=[$('sourcePan'),$('trackPan')]
function moveSource(focus,fraction=0){
 sourceAxis=timelineWindow(sourceStart,sourceEnd,zoom,focus,fraction)
}
function syncArrangeZoom(){
 arrangeZoom.hidden=!!story||!p.target.pcm.length
 if(arrangeZoom.hidden)return
 const scale=Number(zoom.toFixed(zoom<10?1:0))+'×'
 $('arrangeScale').textContent=scale
 $('arrangeScale').title='Fit entire timeline (0) · '+scale
 arrangeZoom.querySelector('[data-act=out]').disabled=zoom===1
 arrangeZoom.querySelector('[data-act=in]').disabled=zoom>=maxTimelineZoom()-.000001
 const slider=$('zoom')
 slider.max=Math.log2(maxTimelineZoom())
 slider.value=String(Math.log2(zoom))
 slider.setAttribute('aria-valuetext',scale)
 slider.style.setProperty('--value',pct(Math.log2(zoom)/+slider.max))
}
function drawPan(control,axis,start,end){
 control.hidden=zoom===1||!!story||!p.target.pcm.length
 if(control.hidden)return
 const range=control.querySelector('input'),window=control.querySelector('i')
 const fraction=(axis.lo-start)/(end-start-axis.width)
 const grip=`max(12px,${pct(axis.width/(end-start))})`
 window.style.left=`calc((100% - ${grip}) * ${fraction})`
 window.style.width=grip
 range.style.setProperty('--grip',grip)
 range.value=String(Math.round(1e5*fraction))
 range.setAttribute('aria-valuetext',timecode(axis.lo,3)+' – '+timecode(axis.hi,3))
 control.title=range.getAttribute('aria-valuetext')
}
function drawArrange(){
 cancelAnimationFrame(arrangeFrame);arrangeFrame=0
 layoutTracks();updateCursors()
}
function requestArrange(){
 if(!arrangeFrame)arrangeFrame=requestAnimationFrame(drawArrange)
}
function setZoom(z,instant=true,anchor?:number,overSource=false){
 if(story||busy||!p.target.pcm.length)return
 const c=getSel(),s=getSlice(c?.slice),k=c&&s?slicePlacement(c,s):null
 const cursor=playing?currentTime():null
 const source=zoomAnchor(sourceAxis,playing&&mode==='source'?cursor:s?.asset===sourceAsset?.id?k?.src:NaN,overSource?anchor:undefined)
 const dest=zoomAnchor(timelineAxis(),mode!=='source'&&playing?cursor:k?.at??pos,overSource?undefined:anchor)
 zoom=clamp(z,1,maxTimelineZoom())
 viewStart=timelineWindow(0,projectEnd(),zoom,dest.point,dest.fraction).lo
 moveSource(source.point,source.fraction)
 if(instant)drawArrange();else requestArrange()
}
function focusPlacement(){
 const c=getSel(),s=getSlice(c?.slice)
 if(!c||!s||story||busy)return
 const k=slicePlacement(c,s)
 if(sourceAsset!==getAsset(s.asset))sourceView(s.asset,true)
 zoom=clamp(Math.min(projectEnd()/duration(c),(sourceEnd-sourceStart)/(k.hi-k.lo))/3,1,maxTimelineZoom())
 viewStart=timelineWindow(0,projectEnd(),zoom,k.at,.5).lo
 moveSource(k.src,.5)
 drawArrange()
}
function revealPlacement(c){
 const s=getSlice(c?.slice)
 if(!s||zoom===1)return
 const k=slicePlacement(c,s)
 if(xAt(k.at)<0||xAt(k.at)>1)viewStart=timelineWindow(0,projectEnd(),zoom,k.at,.5).lo
 if(s.asset===sourceAsset?.id&&(k.src<sourceAxis.lo||k.src>sourceAxis.hi))moveSource(k.src,.5)
}
function arrangeReadout(c=getSel(),s=getSlice(c?.slice)){
 const el=$('cutReadout')
 if(!el)return
 el.hidden=!s
 if(!s)return
 const lo=c?slicePlacement(c,s).lo:s.start
 el.style.setProperty('--c',colorOf(s.id))
 el.innerHTML=`<b>${esc(s.id)}</b>${timecode(lo,3)}${c?' → '+timecode(c.at,3):''}${c?svg('ZoomIn',14):''}`
 el.title=c?'Focus selected chop (F) · '+getAsset(s.asset).name+' → Rebuild':getAsset(s.asset).name
}
function syncChopHighlight(el){
 for(const b of $$('#studio .corresponding'))b.classList.remove('corresponding')
 if(!el){arrangeReadout();return}
 const c=el.dataset.clip?p.clips.find(k=>k.id===el.dataset.clip):ordered().find(k=>k.slice===el.dataset.cut)
 const s=getSlice(el.dataset.cut||c?.slice)
 if(!s)return
 for(const b of $$('#studio [data-slice="'+s.id+'"]'))b.classList.add('corresponding')
 arrangeReadout(c,s)
}
for(const type of ['pointerover','focusin']){
 $('studio').addEventListener(type,e=>{
  const el=e.target.closest('.piece')
  if(el&&el!==e.relatedTarget?.closest?.('.piece'))syncChopHighlight(el)
 })
}
for(const type of ['pointerout','focusout']){
 $('studio').addEventListener(type,e=>{
  const el=e.target.closest('.piece')
  if(el&&el!==e.relatedTarget?.closest?.('.piece'))syncChopHighlight(null)
 })
}
for(const [i,control] of arrangeControls.entries()){
 const range=control.querySelector('input')
 range.addEventListener('keydown',e=>{
  if(!['ArrowRight','ArrowLeft'].includes(e.key))return
  e.preventDefault()
  const step=(e.key==='ArrowRight'?1:-1)*(e.shiftKey ? .5 : .1)
  if(!i)moveSource(sourceAxis.lo+step*sourceAxis.width)
  else viewStart=clamp(viewStart+step*viewWidth(),0,projectEnd()-viewWidth())
  requestArrange()
 })
 range.addEventListener('input',()=>{
  const t=+range.value/100000
  if(!i)moveSource(sourceStart+t*(sourceEnd-sourceStart-sourceAxis.width))
  else viewStart=t*(projectEnd()-viewWidth())
  requestArrange()
 })
}
// Intercept zoom and horizontal scrolling before the desk moves its windows.
$('studio').addEventListener('wheel',e=>{
 const rail=e.target.closest('.lane')
 if(!rail||story||busy||drag||!p.target.pcm.length)return
 const src=rail.id==='source',rect=rail.getBoundingClientRect()
 const unit=e.deltaMode===1?16:e.deltaMode===2?rect.width:1
 if(e.ctrlKey||e.metaKey){
  e.preventDefault();e.stopPropagation()
  const x=clamp((e.clientX-rect.left)/rect.width,0,1)
  setZoom(zoom*Math.exp(-clamp(e.deltaY*unit*.012,-.55,.55)),false,x,src)
 }else if(zoom>1&&(e.shiftKey||Math.abs(e.deltaX)>Math.abs(e.deltaY))){
  e.preventDefault();e.stopPropagation()
  const delta=(e.deltaX||e.deltaY)*unit/rect.width
  if(src)moveSource(sourceAxis.lo+delta*sourceAxis.width)
  else viewStart=clamp(viewStart+delta*viewWidth(),0,projectEnd()-viewWidth())
  requestArrange()
 }
},{passive:false})
document.addEventListener('keydown',e=>{
 if(e.defaultPrevented||page!=='studio'||busy||story||dialog.open||cratePanel.open||e.metaKey||e.ctrlKey||e.altKey||(e.target as Element).closest('input,textarea,select,[contenteditable]'))return
 if(!['+','=','-','0','F','f'].includes(e.key))return
 e.preventDefault()
 if(e.key.toLowerCase()==='f')return focusPlacement()
 setZoom(e.key==='0'?1:zoom*(e.key==='-'?.5:2))
})
