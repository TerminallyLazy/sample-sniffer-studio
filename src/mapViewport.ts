// Sources retain their own clocks. The target, ruler and overview share a
// time axis. All calculations stay in seconds across resizes.
function mapSpan(length,start=0,span=length){
 const width=clamp(span,Math.min(.2,length),length)
 const lo=clamp(start,0,length-width)
 return {lo,hi:lo+width,width,scale:length/width}
}
function mapZoomAt(length,axis,factor,anchor=.5){
 const width=mapSpan(length,0,axis.width/factor).width
 return mapSpan(length,axis.lo+(axis.width-width)*clamp(anchor,0,1),width)
}
function mapAround(length,center,width){
 const span=mapSpan(length,0,width).width
 return mapSpan(length,center-span/2,span)
}
function mapRatio(axis,t){return (t-axis.lo)/axis.width}
function mapVisible(axis,m){return m.at<axis.hi&&m.at+m.duration>axis.lo}
function mapLanding(axis,m){
 const left=clamp(mapRatio(axis,m.at),0,1),right=clamp(mapRatio(axis,m.at+m.duration),0,1)
 return {left,width:right-left}
}
function mapSourceWindow(length,axis,visible){
 if(axis.scale===1||!visible.length)return mapSpan(length)
 // Distant chops may land next to each other. Show their actual origins,
 // even if the selected take is much longer than the target.
 let lo=length,hi=0
 for(const m of visible){lo=Math.min(lo,m.sourceStart);hi=Math.max(hi,m.sourceEnd)}
 return mapAround(length,(hi+lo)/2,Math.max((hi-lo)*1.18,Math.min(axis.width,length/axis.scale)))
}
// Focus is intentionally different from ordinary timeline zoom. Another
// hit in the same target window may be minutes away on this same source.
function mapFocusedSource(length,axis,m){
 const span=m.sourceEnd-m.sourceStart
 return mapAround(length,(m.sourceStart+m.sourceEnd)/2,Math.max(1.15*span,axis.width*span/m.duration))
}
function mapFocalWindow(length,m){
 return mapAround(length,m.at+m.duration/2,Math.max(.32,m.duration*3))
}
function mapReveal(length,axis,m){
 if(axis.scale===1||m.at>=axis.lo&&m.at+m.duration<=axis.hi)return axis
 if(m.at<=axis.lo&&m.at+m.duration>=axis.hi)return axis
 return mapAround(length,m.at+m.duration/2,axis.width)
}
