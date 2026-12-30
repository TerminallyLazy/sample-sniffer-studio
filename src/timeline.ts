// Target and rebuild share the project clock. The selected source may be a
// different take, so zoom it by the same factor around its own playhead.
function timelineWindow(start,end,scale,focus=start,fraction=0){
 const width=(end-start)/Math.max(1,scale)
 const lo=clamp(focus-clamp(fraction,0,1)*width,start,Math.max(start,end-width))
 return {lo,hi:lo+width,width}
}
function timelinePart(axis,start,end){
 const lo=Math.max(axis.lo,start),hi=Math.min(axis.hi,end)
 if(hi<=lo)return null
 return {lo,hi,left:(lo-axis.lo)/axis.width,width:(hi-lo)/axis.width}
}
function zoomAnchor(axis,point,fraction){
 if(fraction!==undefined)return {point:axis.lo+axis.width*fraction,fraction}
 if(point>=axis.lo&&point<=axis.hi)return {point,fraction:.5}
 return {point:axis.lo+axis.width/2,fraction:.5}
}
function slicePlacement(c,s){
 const lo=s.start+(c.trimStart||0),hi=s.end-(c.trimEnd||0)
 return {lo,hi,src:(lo+hi)/2,at:c.at+(hi-lo)/(2*c.rate)}
}
