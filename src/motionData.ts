// Project a studio event onto existing 44.1 kHz recordings. No audio is
// copied, and an alignment describes waveforms only, never authorship.
type MotionSpan={asset:AudioAsset,start:number,end:number}
type MotionEdge={sourceStart:number,sourceEnd:number,targetStart:number,targetEnd:number,reverse:boolean,id:string,label:string,rate?:number,pitch?:number,gain?:number,polarity?:number,windowOnly?:boolean,passage?:number}
type MotionFrame={
 kind:'listen'|'candidate'|'comparison'|'proposal'|'repeat'|'linked'|'placed',
 target:MotionSpan,source:MotionSpan|null,edges:MotionEdge[],label:string,verified:boolean
}

function motionFrame(project:Project,detail:any,previous:MotionFrame|null=null):MotionFrame|null{
 if(!project?.target?.pcm?.length||!detail)return null
 const {target:song,refs=[],clips=[],slices=[]}=project
 const {kind,result,comparison}=detail,sr=44100
 const asset=id=>id==='target'||id===song.id?song:refs.find(a=>a.id===id)
 function span(a:AudioAsset,start:number,end:number):MotionSpan|null{
   if(!a?.pcm?.length||!Number.isFinite(start)||!Number.isFinite(end)||start<0)return null
   const stop=Math.min(end,a.pcm.length/sr)
   return Math.round(start*sr)<Math.round(stop*sr)?{asset:a,start,end:stop}:null
 }
 const excerpt=(a,start,duration)=>Number.isFinite(duration)?span(a,start,start+duration):null
 const playback=c=>({rate:c.rate??1,pitch:c.pitch??0,gain:c.gain??1,reverse:!!c.reverse})
 const last=previous?.target?.asset===song?previous.target:null
 const priorSource=last&&refs.includes(previous.source?.asset)?previous.source:null
 const full=a=>span(a,0,a.pcm.length/sr)
 const other=refs.find(a=>a.id!==song.id&&a.pcm!==song.pcm&&a.pcm?.length)

 if(kind==='audition'&&detail.asset!=='rebuild'){
   const heard=excerpt(asset(detail.asset),detail.start,detail.duration)
   if(!heard)return null
   const ref=heard.asset!==song
   // The lower waveform always belongs to the submitted song, even when
   // the very first request is an excerpt from a different recording.
   const source=ref?heard:priorSource??(other?full(other):null)
   return {kind:'listen',target:ref?last??full(song):heard,source,
     edges:[],label:ref?'Reference audio':'Song audio',verified:false}
 }
 if(kind==='candidate'||kind==='rank'||kind==='localPair'){
   // On a candidate event detail.start is the REFERENCE offset. The final
   // rank contains the exact duration, including a shortened final window.
   const rows=kind==='rank'?result?.results:[result]
   const row=rows?.find(r=>Number.isFinite(r?.sourceStart)&&r.scoreLabel!=='Same recording')??rows?.find(r=>r?.scoreLabel==='No alignment')??rows?.[0]
   if(!row)return null
   const target=kind==='candidate'?excerpt(song,detail.targetStart,detail.targetDuration):excerpt(song,result.start,result.duration)
   if(row.scoreLabel==='Same recording'||row.scoreLabel==='No alignment'){
     const a=asset(row.asset)
     if(!target||!a||a===song||kind==='localPair')return null
     const duplicate=row.scoreLabel==='Same recording'
     return {kind:'comparison',target,source:duplicate?null:full(a),label:duplicate?'Duplicate recording':'No aligned cuts',edges:[],verified:false}
   }
   const source=span(asset(row.asset),row.sourceStart,row.sourceEnd)
   if(!source)return null
   if(!target)return kind==='candidate'&&source.asset!==song?{kind,target:last??full(song),source,edges:[],label:'Testing reference',verified:false}:null
   // A requested test can run off the song. Restrict its source by
   // playback speed, preserving the source tail for a reversed excerpt.
   const params=playback(row)
   if(!Number.isFinite(params.rate)||params.rate<=0)return null
   const width=Math.round((target.end-target.start)*sr*params.rate)/sr
   if(width<=0)return null
   if(source.end-source.start>width+.5/sr){
     if(params.reverse)source.start=source.end-width
     else source.end=source.start+width
   }
   const repeat=source.asset===song
   if(repeat&&(kind!=='localPair'||source.end>target.start&&target.end>source.start))return null
   const verified=kind!=='candidate'&&row.scoreLabel==='Aligned'&&!result.ambiguous&&!result.subtracted
   const label=result.subtracted?'Residual test':result.ambiguous?'Similar candidates':verified?(repeat?'Repeated passage':'Waveforms aligned'):
     row.scoreLabel==='Weak'?'Weak candidate':row.scoreLabel==='Spectral lead'?'Spectral lead':'Testing candidate'
   const edge={sourceStart:source.start,sourceEnd:source.end,targetStart:target.start,targetEnd:target.end,
     ...params,id:[source.asset.id,source.start,target.start].join(':'),label}
   // A pair being probed, a weak resemblance, or a residual-only lead
   // can be auditioned side by side without drawing a source attribution.
   return {kind:repeat?'repeat':kind==='rank'?'comparison':'candidate',target,source,edges:verified?[edge]:[],label,verified}
 }

 const trial=kind==='trial',rebuild=kind==='audition'&&detail.asset==='rebuild'
 if(!trial&&!rebuild&&kind!=='proposal'&&kind!=='listen')return null
 const window=excerpt(song,detail.start??comparison?.start,detail.duration??comparison?.duration)
 if((trial||rebuild)&&!window)return null
 // An applied trial and a rebuild audition already have their placements in
 // the project. For a preview only, fold edits into detached clip records.
 const staged=new Map<string,any>()
 if(rebuild||trial&&comparison?.applied){
   for(const clip of clips)staged.set(clip.id,clip)
 }else{
   const edits=kind==='listen'?[{clip:detail.clip}]:comparison?.edits??detail.edits
   if(!Array.isArray(edits))return null
   for(const [i,edit] of edits.entries()){
     if(!edit)continue
     if(edit.op==='insert'){
       const id='insert:'+i
       staged.set(id,{...edit,id,raw:edit.slice?null:edit})
     }else if(!edit.op||edit.op==='set'){
       const clip=staged.get(edit.clip)??clips.find(c=>c.id===edit.clip)
       if(!clip)continue
       const reset=edit.slice?{trimStart:0,trimEnd:0}:{}
       staged.set(clip.id,{...clip,...reset,...edit})
     }
   }
 }
 const edges:MotionEdge[]=[]
 let recording:AudioAsset
 const solo=kind!=='listen'&&clips.some(c=>(staged.get(c.id)??c).solo)
 for(const clip of staged.values()){
   if(kind!=='listen'&&(clip.mute||clip.gain===0||solo&&!clip.solo))continue
   const slice=clip.raw??slices.find(s=>s.id===clip.slice)
   if(!Number.isFinite(slice?.start)||!Number.isFinite(slice?.end)||!Number.isFinite(clip.at)||clip.at<0)continue
   const a=asset(slice.asset),rate=clip.rate??1
   if(!a?.pcm?.length||recording&&a!==recording||detail.recording&&a.id!==detail.recording||!Number.isFinite(rate)||rate<=0)continue
   // Match dsp.js trim and speed rounding. Pitch is duration-preserving.
   const from=Math.round((slice.start+Math.max(0,clip.trimStart??0))*sr)
   const to=Math.round((slice.end-Math.max(0,clip.trimEnd??0))*sr)
   const size=Math.round((to-from)/rate),at=Math.round(clip.at*sr)
   if(!(from>=0&&to<=a.pcm.length&&size>0))continue
   const lo=Math.max(at,window?Math.round(window.start*sr):0)
   const hi=Math.min(at+size,window?Math.round(window.end*sr):song.pcm.length)
   if(!(hi>lo))continue
   // Restrict both ends of the mapping to what the trial actually rendered.
   const pos=t=>Math.round((t-at)/size*(to-from))
   const reverse=!!clip.reverse
   const left=reverse?to-pos(hi):from+pos(lo),right=reverse?to-pos(lo):from+pos(hi)
   if(right<=left)continue
   recording=a
   edges.push({id:clip.id,label:slice.id||'Cut '+(edges.length+1),...playback(clip),
     sourceStart:left/sr,sourceEnd:right/sr,targetStart:lo/sr,targetEnd:hi/sr})
   if(edges.length===12)break
 }
 if(!edges.length)return null
 const source={asset:recording,start:Math.min(...edges.map(e=>e.sourceStart)),end:Math.max(...edges.map(e=>e.sourceEnd))}
 const target=window??{asset:song,start:Math.min(...edges.map(e=>e.targetStart)),end:Math.max(...edges.map(e=>e.targetEnd))}
 return {kind:trial?'comparison':kind==='proposal'?'proposal':'listen',source,target,edges,verified:false,
   label:trial?'Rebuild comparison':rebuild?'Rebuild audio':kind==='proposal'?'Proposed cuts':'Chop audition'}
}

// Keep navigation separate from the rolling test log. A long search should
// never push an earlier song or its cuts off the end of the history buffer.
function motionSources(project:Project,links:any[]=[],measured:MotionFrame[]=[]){
 const {target,refs=[],slices=[],clips=[]}=project
 if(!target?.pcm?.length)return []
 const sr=44100,full=a=>({asset:a,start:0,end:a.pcm.length/sr})
 const external=refs.filter(a=>a?.pcm?.length&&a.id!==target.id&&a.pcm!==target.pcm)
 const rows=new Map<string,{asset:AudioAsset,pages:MotionFrame[],aligned:number,cuts:number}>()
 for(const a of external.length?external:[target])rows.set(a.id,{asset:a,pages:[],aligned:0,cuts:0})
 const byClip=new Map(clips.map(c=>[c.id,c]))
 const bySlice=new Map(slices.map(s=>[s.id,s]))
 const placed=new Map<string,any[]>(),matches=new Map<string,MotionEdge[]>()
 const note=(groups,key,record)=>{
   if(!groups.has(key))groups.set(key,[])
   groups.get(key).push(record)
 }
 // Validate the displayed span against this project's recordings. Never
 // replace the source ID of a local chop without measured source times.
 for(const hit of links){
   const {asset,clip,sourceStart,sourceEnd,at,duration}=hit
   const a=rows.get(asset)?.asset
   const c=byClip.get(clip)
   // Heard windows and beat probes are measured independently of timeline
   // edits. A missing normal placement is stale evidence.
   const windowOnly=hit.windowOnly===true||!c&&typeof clip==='string'&&(clip.startsWith('heard-')||!clips.length&&clip.startsWith('probe-'))
   if(!a||a===target||!c&&!windowOnly||c?.rejected||![sourceStart,sourceEnd,at,duration].every(Number.isFinite))continue
   if(sourceStart<0||sourceEnd<=sourceStart||Math.round(sourceEnd*sr)>a.pcm.length||at<0||duration<=0||Math.round((at+duration)*sr)>target.pcm.length)continue
   note(matches,asset,{id:clip,passage:hit.number,label:windowOnly?'Passage':c.slice,windowOnly,polarity:hit.polarity,sourceStart,sourceEnd,targetStart:at,targetEnd:at+duration,
     reverse:!!hit.reverse,rate:hit.rate??(sourceEnd-sourceStart)/duration,pitch:hit.pitch??0,gain:hit.gain??1})
 }
 const solo=clips.some(c=>c.solo)
 for(const c of [...clips].sort((a,b)=>a.at-b.at)){
   const a=bySlice.get(c.slice)?.asset
   if(!rows.has(a)||c.mute||c.rejected||c.gain===0||solo&&!c.solo)continue
   note(placed,a,{clip:c.id})
 }
 for(const row of rows.values()){
   const a=row.asset,hits=(matches.get(a.id)||[]).sort((x,y)=>x.targetStart-y.targetStart)
   const linked=new Set(hits.map(e=>e.id))
   for(let i=0;i<hits.length;i+=8){
     const edges=hits.slice(i,i+8)
     row.pages.push({kind:'linked',verified:true,edges,label:edges.some(e=>e.windowOnly)?'Aligned passages':'Aligned cuts',
       source:{asset:a,start:Math.min(...edges.map(e=>e.sourceStart)),end:Math.max(...edges.map(e=>e.sourceEnd))},
       target:{asset:target,start:edges[0].targetStart,end:Math.max(...edges.map(e=>e.targetEnd))}})
   }
   // Window comparisons are useful even before any timeline edit.
   const measuredRow=measured.find(f=>f.verified&&f.source?.asset===a&&f.target.asset===target&&f.edges.length)
   if(!hits.length&&measuredRow)row.pages.push(measuredRow)
   row.aligned=hits.length||measuredRow?.edges.length||0
   const edits=(placed.get(a.id)||[]).filter(e=>!linked.has(e.clip))
   for(let i=0;i<edits.length;i+=8){
     const view=motionFrame(project,{kind:'proposal',edits:edits.slice(i,i+8)})
     if(view)row.pages.push({...view,kind:'placed',label:a===target?'Chops from this mix':'Arrangement'})
   }
   row.cuts=row.pages.reduce((n,v)=>n+v.edges.length,0)
   if(!row.pages.length)row.pages.push({kind:'listen',source:a===target?null:full(a),target:full(target),
     label:a===target?'Song audio':'Candidate comparison',edges:[],verified:false})
 }
 return [...rows.values()].sort((a,b)=>b.aligned-a.aligned||b.cuts-a.cuts)
}

// Listening to one side of an existing alignment should illuminate its
// counterpart. Clip the visible links at the audible boundaries, preserving
// the direction of the underlying take, even when only its tail was played.
function motionAudition(project:Project,detail:any,view:MotionFrame,links:any[]){
 if(detail.kind!=='audition'||detail.asset==='rebuild'||!links.length)return view
 const sourceFirst=detail.asset!=='target'&&detail.asset!==project.target.id
 const heard=sourceFirst?view.source:view.target
 if(!heard)return view
 const left=sourceFirst?'sourceStart':'targetStart',right=sourceFirst?'sourceEnd':'targetEnd'
 const candidates=links.filter(m=>!sourceFirst||m.asset===heard.asset.id).filter(m=>
   sourceFirst?m.sourceEnd>heard.start&&m.sourceStart<heard.end:m.at+m.duration>heard.start&&m.at<heard.end)
 if(!candidates.length)return view
 const row=motionSources(project,candidates).find(r=>r.aligned)
 if(!row)return view
 const edges=[]
 for(const e of row.pages[0].edges){
   const lo=Math.max(heard.start,e[left]),hi=Math.min(heard.end,e[right])
   if(Math.round(lo*44100)>=Math.round(hi*44100))continue
   const a=sourceFirst?'targetStart':'sourceStart',b=sourceFirst?'targetEnd':'sourceEnd'
   const ratio=(e[b]-e[a])/(e[right]-e[left])
   const from=(lo-e[left])*ratio,to=(e[right]-hi)*ratio
   const edge={...e,[left]:lo,[right]:hi,[a]:e[a]+(e.reverse?to:from),[b]:e[b]-(e.reverse?from:to)}
   if(Math.round(edge[b]*44100)>Math.round(edge[a]*44100))edges.push(edge)
 }
 if(!edges.length)return view
 const span=(asset,lane)=>({asset,start:Math.min(...edges.map(e=>e[lane+'Start'])),end:Math.max(...edges.map(e=>e[lane+'End']))})
 return {kind:'linked',target:sourceFirst?span(project.target,'target'):heard,
   source:sourceFirst?heard:span(row.asset,'source'),edges,label:'Listening to aligned passages',verified:true}
}
