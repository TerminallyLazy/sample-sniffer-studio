// Reuse the real PCM envelope for replays and for every cut in a lane.
// A bounded cache per recording keeps neither the project nor its PCM alive.
const motionPaths=new WeakMap<Float32Array,Map<string,string>>()
const motionMounts=new WeakMap<HTMLElement,number>()
let motionMountCount=0

function motionPath(pcm:Float32Array,first:number,last:number,width:number){
 const key=`${first}:${last}:${width}`
 let paths=motionPaths.get(pcm)
 if(!paths)motionPaths.set(pcm,paths=new Map())
 if(paths.has(key))return paths.get(key)
 const n=Math.min(last-first,Math.ceil(width*1.75))
 const high=new Float32Array(n),low=new Float32Array(n)
 let peak=0,at=first
 for(let i=0;i<n;i++){
   const next=first+Math.floor((i+1)*(last-first)/n)
   let hi=0,lo=0
   for(;at<next;at++){
     const sample=pcm[at]
     if(sample>hi)hi=sample
     if(sample<lo)lo=sample
   }
   high[i]=hi
   low[i]=lo
   peak=Math.max(peak,hi,-lo)
 }
 // Same path can be used regardless of the lane height or color.
 const gain=46/Math.max(peak,.001)
 const top=[],bottom=[]
 for(let i=0;i<n;i++){
   const x=((i+.5)*width/n).toFixed(1)
   top.push(x+','+(50-high[i]*gain).toFixed(1))
   bottom.push(x+','+(50-low[i]*gain).toFixed(1))
 }
 const path=`M0,50L${top.join(' ')} ${width},50 ${bottom.reverse().join(' ')}Z`
 if(paths.size>=12)paths.delete(paths.keys().next().value)
 paths.set(key,path)
 return path
}

function setMotionSVGPlayhead(mount:HTMLElement,lane:'target'|'source',seconds:number|null){
 const cursor=mount?.querySelector<SVGGElement>(`[data-motion-head="${lane}"]`)
 if(!cursor)return
 const {start,end,x,width}=cursor.dataset
 const ratio=(Number(seconds)-Number(start))/(Number(end)-Number(start))
 const visible=Number.isFinite(seconds)&&ratio>=0&&ratio<=1
 if(visible)cursor.setAttribute('transform',`translate(${Number(x)+ratio*Number(width)} 0)`)
 cursor.setAttribute('visibility',visible?'visible':'hidden')
}

function setMotionSVGSelection(mount:HTMLElement,idx=-1){
 mount?.querySelectorAll('[data-motion-edge]').forEach(group=>{
   const selected=Number(group.getAttribute('data-motion-edge'))===idx
   group.classList.toggle('ms-selected',selected)
   group.setAttribute('aria-pressed',String(selected))
 })
}

function drawMotionSVG(mount:HTMLElement,frame:MotionFrame,animate=true,selectedEdge=-1){
 if(!frame?.target?.asset?.pcm?.length){mount.innerHTML='';return}
 if(!motionMounts.has(mount))motionMounts.set(mount,++motionMountCount)
 const id='ms'+motionMounts.get(mount)+'-'
 const w=Math.max(310,Math.round(mount.clientWidth||960))
 const h=Math.max(215,Math.round(mount.clientHeight||w*.36))
 const compact=w<560||h<270,large=w>=1100&&h>360
 const pad=compact?10:large?22:16,width=w-2*pad
 const cap=compact?23:large?35:29
 const pair=!!frame.source?.asset?.pcm?.length
 const mapped=pair&&frame.edges.length>0
 const height=pair?Math.round((h-2*cap)*(mapped?.32:.43)):h-cap*2
 const lower=h-cap-height,upper=cap+height
 const mint='#a5f3d9',blue='#afd9ff'
 const fmt=(x:number)=>Number(x.toFixed(2))
 const stamp=(t:number)=>timecode(t,3)
 const defs=[],heads=[]
 function lane(span:MotionSpan,side:'target'|'source'){
   const source=side==='source',color=source?mint:blue
   const y=source||!pair?cap:lower
   const mid=y+height/2
   const {asset,start,end}=span
   // Expose some context around the cuts while preserving their real bounds.
   const margin=mapped?(end-start)*.14:0
   const first=Math.max(0,Math.round((start-margin)*44100))
   const last=Math.min(asset.pcm.length,Math.round((end+margin)*44100))
   const from=first/44100,to=last/44100
   const x=(t:number)=>fmt(pad+clamp((t-from)/(to-from),0,1)*width)
   const path=id+side
   defs.push(`<path id="${path}" transform="translate(${pad} ${y}) scale(1 ${height/100})" d="${motionPath(asset.pcm,first,last,width)}"/>
     <linearGradient id="${path}-ink" x1="0" x2="0" y1="0" y2="1">
       <stop stop-color="${color}" stop-opacity=".75"/><stop offset=".47" stop-color="${color}"/>
       <stop offset=".55" stop-color="${color}"/><stop offset="1" stop-color="${color}" stop-opacity=".67"/>
     </linearGradient>`)
   const same=source&&frame.target.asset===asset
   const role=!source?'Target':same?(frame.kind==='repeat'?(end<=frame.target.start?'Earlier':'Repeat'):'In mix'):mapped?'Source':'Candidate'
   const range=stamp(start)+' – '+stamp(end)
   const baseline=source||!pair?Math.round(cap*.6):h-Math.round(cap*.42)
   const titleX=pad+(role==='Candidate'?86:58)*(compact?.9:large?1.15:1)
   const showTime=w>=450
   const nameWidth=w-pad-titleX-(!showTime?0:large?204:compact?165:186)
   const maxChars=Math.floor(nameWidth/(large?9:7.7))
   const name=maxChars<5?'':asset.name.length>maxChars?asset.name.slice(0,maxChars-1)+'…':asset.name
   const label=esc(`${role} · ${asset.name} · ${range}`)
   // Keep ruler divisions on time boundaries regardless of the excerpt offset.
   const ideal=(to-from)*(compact?52:83)/width
   const unit=Math.pow(10,Math.floor(Math.log10(ideal)))
   const step=unit*[1,2,5,10].find(n=>n*unit>=ideal)
   let grid='',ticks=''
   for(let i=Math.ceil(from*5/step);i<=to*5/step;i++){
     const left=x(i*step/5)
     if(i%5===0)grid+=`M${left} ${y}v${height}`
     const size=i%5===0?7:3
     ticks+=`M${left} ${source||!pair?y:y+height}v${source||!pair?size:-size}`
   }
   heads.push(`<g data-motion-head="${side}" data-start="${from}" data-end="${to}" data-x="${pad}" data-width="${width}" visibility="hidden" pointer-events="none">
     <path d="M0 ${y}v${height}" stroke="#000" stroke-opacity=".55" stroke-width="3"/>
     <path d="M0 ${y}v${height}" stroke="#fff" stroke-width="1.4"/>
     <path d="M-5 ${y}h10l-5 7Z" fill="#fff"/>
   </g>`)
   const svg=`<g class="ms-lane" data-motion-lane="${side}" tabindex="0" role="button" aria-label="${label}" style="color:${color};--ms-lift:${source?10:-10}px">
     <title>${label}</title>
     <rect x="${pad}" y="${source||!pair?0:y}" width="${width}" height="${height+cap}" fill="transparent"/>
     <rect class="ms-screen" x="${pad}" y="${y}" width="${width}" height="${height}" rx="2" fill="currentColor" fill-opacity=".045" stroke="currentColor" stroke-opacity=".24"/>
     <path d="${grid}M${pad} ${mid-height/4}h${width}M${pad} ${mid+height/4}h${width}" stroke="currentColor" stroke-opacity=".092" stroke-width=".8"/>
     <path d="${ticks}" stroke="currentColor" stroke-opacity=".36" stroke-width=".8"/>
     <path d="M${pad} ${mid}h${width}" stroke="currentColor" stroke-opacity=".52"/>
     <use href="#${path}" fill="url(#${path}-ink)"/>
     <g dominant-baseline="central" transform="translate(0 ${baseline})">
       <text x="${pad}" class="ms-role" fill="currentColor">${role.toUpperCase()}</text>
       <text x="${titleX}" class="ms-name" fill="#e7edf1">${esc(name)}</text>
       <text x="${w-pad}" text-anchor="end" class="ms-time" fill="#c0d0d9">${showTime?range:''}</text>
     </g>
   </g>`
   return {x,y,mid,svg,path}
 }
 const target=lane(frame.target,'target')
 const source=pair?lane(frame.source,'source'):null

 // When a piece is used several times, spread the numbered chips apart
 // but anchor every leader to the actual sample, including repeated cuts.
 const colors=['#ff8643','#63ecdb','#ee94de','#ffd567','#aa9aff','#a7ec6b',
               '#5acfff','#ff716f','#f2b4ff','#bad463','#78a7ff','#f5b278']
 const edges=mapped?frame.edges.map((edge,i)=>{
   const cut=(lane:typeof target,start:number,end:number)=>{
     const x=lane.x(start),width=fmt(lane.x(end)-x)
     return {x,width,center:x+width/2,chip:x+width/2}
   }
   return {i,edge,a:cut(source,edge.sourceStart,edge.sourceEnd),b:cut(target,edge.targetStart,edge.targetEnd)}
 }).filter(({a,b})=>a.width>0&&b.width>0):[]
 const chipW=Math.min(Math.floor(width/Math.max(edges.length,1))-2,compact?24:large?34:28)
 const chipH=compact?15:large?21:18
 for(const key of ['a','b']){
   const sorted=edges.map(d=>d[key]).sort((a,b)=>a.center-b.center)
   const spacing=chipW+Math.min(4,Math.floor(width/sorted.length)-chipW)
   sorted.forEach((cut,i)=>{
     const min=i?sorted[i-1].chip+spacing:pad+chipW/2
     const max=w-pad-chipW/2-spacing*(sorted.length-i-1)
     cut.chip=clamp(cut.center,min,max)
   })
 }
 const cuts=edges.map(({i,edge,a,b},order)=>{
   const color=colors[i%colors.length],tag=id+'cut'+i
   const no=String(edge.passage??i+1).padStart(2,'0')
   const label=esc(`${edge.passage||edge.windowOnly?'Passage':'Cut'} ${no}${edge.reverse?', reversed':''} · ${stamp(edge.sourceStart)} – ${stamp(edge.sourceEnd)} → ${stamp(edge.targetStart)} – ${stamp(edge.targetEnd)}`)
   const startY=upper+chipH/2+3,endY=lower-chipH/2-3
   const middle=(startY+endY)/2
   const bend=(x1,x2)=>`M${x1} ${startY}C${x1} ${endY-4} ${x2} ${startY+4} ${x2} ${endY}`
   const line=bend(a.chip,b.chip)
   // Narrow the middle of a wide selection rather than obscuring the gap.
   const band=`M${a.x} ${upper}
      C${a.center} ${middle} ${b.center} ${middle} ${b.x} ${lower}h${b.width}
      C${b.center} ${middle} ${a.center} ${middle} ${a.x+a.width} ${upper}Z`
   defs.push(`<linearGradient id="${tag}" gradientUnits="userSpaceOnUse" x1="0" y1="${upper}" x2="0" y2="${lower}">
      <stop stop-color="${color}"/><stop offset=".48" stop-color="${color}" stop-opacity=".23"/>
      <stop offset="1" stop-color="${color}"/>
    </linearGradient>`)
   function section(cut:typeof a,lane:typeof target,side:'a'|'b'){
     const {x,width:span,center,chip}=cut
     const {y,path}=lane,right=fmt(x+span)
     const tooth=Math.min(7,span/2)
     const top=side==='a',chipY=top?startY:endY
     const badge=`M${x} ${y}h${tooth}M${x} ${y+height}h${tooth}M${right} ${y}h-${tooth}M${right} ${y+height}h-${tooth}`
     const rect=`x="${x}" y="${y}" width="${span}" height="${height}"`
     const clip=tag+side
     defs.push(`<clipPath id="${clip}"><rect ${rect}/></clipPath>`)
     return `<g class="ms-${side}">
       <rect ${rect} fill="currentColor" fill-opacity=".14" stroke="currentColor" stroke-opacity=".5" stroke-width=".7"/>
       <g clip-path="url(#${clip})">
         <use href="#${path}" fill="currentColor" fill-opacity="${span>width*.57?.48:.9}"/>
       </g>
       <path d="M${x} ${y}v${height}M${right} ${y}v${height}" stroke="currentColor" stroke-width="1.3"/>
       <path d="${badge}" stroke="currentColor" stroke-width="2.8"/>
       <path d="M${center} ${top?upper:lower}L${chip} ${chipY}" stroke="currentColor" stroke-width="1.5"/>
       <g class="ms-badge" transform="translate(${chip} ${chipY})">
         <rect x="${-chipW/2}" y="${-chipH/2}" width="${chipW}" height="${chipH}" rx="3" fill="currentColor" stroke="#091219" stroke-width="1.3"/>
         <text text-anchor="middle" dominant-baseline="central" fill="#061015" class="ms-no" ${no.length>2?`textLength="${Math.min(chipW-4,no.length*8)}" lengthAdjust="spacingAndGlyphs"`:''}>${no}</text>
         ${edge.reverse?`<path d="M4 ${chipH/2-2.5}h-9l2 -2" stroke="#061015" fill="none"/>`:''}
       </g>
     </g>`
   }
   const delay=Math.min(175,1350/edges.length)*order
   return `<g data-motion-edge="${i}" tabindex="0" role="button" aria-label="${label}" aria-pressed="${selectedEdge===i}"
      class="ms-edge${selectedEdge===i?' ms-selected':''}" style="color:${color};--ms-delay:${Math.round(delay)}ms">
     <title>${label}</title>
     <g class="ms-link">
       <path d="${band}" fill="url(#${tag})" fill-opacity=".26" stroke="url(#${tag})" stroke-opacity=".52"/>
       <path d="${line}" fill="none" stroke="transparent" stroke-width="17"/>
       <path d="${line}" fill="none" stroke="currentColor" stroke-width="6" stroke-opacity=".13" class="ms-glow"/>
       <path d="${line}" fill="none" stroke="currentColor" stroke-width="1.7" ${frame.verified?'':'stroke-dasharray="5 3"'} class="ms-thread"/>
     </g>
     ${section(a,source,'a')}${section(b,target,'b')}
     ${animate?`<g transform="translate(${a.center} ${source.mid})" pointer-events="none">
       <g class="ms-flight" style="--ms-dx:${b.center-a.center}px;--ms-dy:${target.mid-source.mid}px;--ms-ratio:${(edge.reverse?-1:1)*b.width/a.width}">
         <g transform="translate(${-a.center} ${-source.mid})" clip-path="url(#${tag}a)">
           <rect x="${a.x}" y="${source.y}" width="${a.width}" height="${height}" fill="#041114" fill-opacity=".8"/>
           <use href="#${source.path}" fill="currentColor"/>
         </g>
       </g>
     </g>`:''}
   </g>`
 })
 mount.innerHTML=`<svg xmlns="http://www.w3.org/2000/svg" class="ms-display${animate?' ms-run':''}${compact?' ms-small':large?' ms-large':''}"
    viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" role="group" aria-label="${esc(frame.label)}">
   <defs>${defs.join('')}</defs>
   ${source?.svg||''}${target.svg}
   <g class="ms-cuts">${cuts.join('')}</g>
   ${pair&&!mapped?'<text x="50%" y="50%" class="ms-time" text-anchor="middle" dominant-baseline="central" fill="#9baeb6">No aligned cuts in view</text>':''}
   ${heads.join('')}
 </svg>`
 mount.querySelectorAll<SVGGElement>('[data-motion-lane],[data-motion-edge]').forEach(group=>{
   group.onkeydown=(event)=>{
     if(event.key!=='Enter'&&event.key!==' ')return
     event.preventDefault()
     event.stopPropagation()
     if(!event.repeat)group.dispatchEvent(new MouseEvent('click',{bubbles:true}))
   }
 })
}

