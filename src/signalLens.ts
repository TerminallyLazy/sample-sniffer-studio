// The intake illustration is a wiring diagram, never song data. The hound
// follows a colored groove from its first appearance to a new position.
function snifferEmblem(){
 const colors=['#80acff','#48edb7','#ffbe66','#ff546c']
 function samples(order,y){
  return order.map((i,k)=>{
   const lines=Array.from({length:17},(_,x)=>{
    const height=1.5+Math.abs(13*Math.sin((x+1)*(i+2)*.31))*(1-x/19)
    return 'M'+(x*3.1)+' '+(-height).toFixed(1)+'v'+(2*height).toFixed(1)
   }).join('')
   return `<g transform="translate(${245+k*64} ${y})" stroke="${colors[i]}">
     <path d="${lines}" stroke-width="1.7"/>
     <path d="M-4 -21v42M54 -21v42" opacity=".42"/>
   </g>`
  }).join('')
 }
 const order=[1,3,0,1]
 const bends=order.map((i,k)=>{
  const a=270+64*i,b=270+64*k,d='M'+a+' 77 C'+a+' 117 '+b+' 91 '+b+' 134'
  return `<g stroke="${colors[i]}"><path d="${d}" stroke="#050a0d" stroke-width="6"/><path d="${d}" stroke-width="1.8"/><circle cx="${a}" cy="77" r="2.3"/><circle cx="${b}" cy="134" r="2.3"/><path class="noseTravel" d="${d}" pathLength="100" stroke="white" stroke-dasharray="8 92" style="animation-delay:${.24*k}s"/></g>`
 }).join('')
 return `<svg class="sniffEmblem" viewBox="0 0 515 210" aria-hidden="true" fill="none" stroke="#f0ede3" stroke-linecap="round" stroke-width="2.25" stroke-linejoin="round">
  <g transform="translate(6 3)">
   <path d="M122 44Q149 20 177 45Q191 56 191 78L199 104Q198 117 182 122L145 131L138 158M126 49Q107 67 111 98L88 135 79 164" stroke="#ffbe66"/>
   <path d="M145 129q11 -6 14 -15M176 104q11 9 18 2M181 95q-5 4 -10 4" stroke="#ffbe66"/>
   <path d="M172 88q24 -13 32 3l-6 13 -9 3 -12 -8z" fill="#48edb7" stroke="#48edb7"/>
   <path d="M193 93l5 -2m-42 -28q10 -6 17 2" stroke="#0b1819" stroke-width="3.1"/>
   <path d="M157 66q8 -6 16 1" stroke="#ffbe66"/>
   <path class="snifferEye" d="M154 77q7 -10 16 0q-7 6-16 0Z"/><circle cx="164" cy="76" r="2.8" fill="#f2f2e8"/>
   <path d="M122 51 C88 31 88 89 59 105 C40 115 54 130 71 127 Q87 126 102 107" stroke="#ffbe66" fill="#090e11"/>
   <path d="M62 117q18 -4 26 -23" stroke="#ffbe66" opacity=".75"/>
   <path d="M116 68 C99 -3 181 -6 183 44M123 67 C107 8 169 0 175 43" stroke="#80acff"/>
   <path d="M116 34q20 -29 51 -11" stroke="#80acff" stroke-width="6"/>
   <circle cx="119" cy="85" r="28" fill="#080c10" stroke="#80acff"/>
   <circle cx="119" cy="85" r="21" stroke="#80acff"/>
   <path d="M107 91l5 -12m3 12 5 -12m3 12 5 -12" stroke="#ff6633" stroke-width="4.5"/>
   <path d="M89 135l51 17 -5 11 -52 -17z" fill="#060a0c" stroke="#ff546c"/>
   <circle cx="120" cy="165" r="6" stroke="#ff546c"/>
   <path d="M114 113q-4 38-48 38c-51 0-43 -46-20 -38m33 51-12 19m67 -20 -3 20" stroke="#80acff"/>
   <path d="M36 183h127" stroke="#80acff" opacity=".75"/>
   <path class="sniffAir" d="M207 81q9 8 2 17m6 -23q15 14 2 29" stroke="#48edb7"/>
  </g>
  ${samples([0,1,2,3],52)}${bends}${samples(order,159)}
  <g font-family="DM,monospace" font-size="13" fill="#d3dfdf" stroke="none" letter-spacing="1.9">
   <text x="241" y="19">SOURCE</text><text x="241" y="203">TARGET</text>
  </g>
 </svg>`
}
function lensPoint(data:Uint8Array,x:number,y:number,length:number){
 const cols=data.length/144
 const col=clamp(Math.floor(x*cols),0,cols-1),row=clamp(Math.floor(y*144),0,143)
 const intensity=data[row*cols+col]
 return {seconds:length*(col+.5)/cols,hz:16000*(1/400)**((row+.5)/144),db:intensity*84/255-84}
}
function connectLens(cv,data,seconds,origin){
 if(!cv||!data?.length)return
 const plate=cv.parentElement
 let guide=plate.querySelector('.lensProbe')
 if(!guide){
   guide=document.createElement('aside')
   guide.setAttribute('aria-label','Frequency probe')
   guide.className='lensProbe';guide.hidden=true
   guide.innerHTML='<i></i><b></b><span></span>'
   plate.append(guide)
 }
 let x=parseFloat(guide.style.getPropertyValue('--lx'))/100,y=parseFloat(guide.style.getPropertyValue('--ly'))/100
 if(!Number.isFinite(x)||!Number.isFinite(y)){x=.5;y=.5}
 function probe(){
   const q=lensPoint(data,x,y,seconds),top=cv.offsetTop,left=cv.offsetLeft
   guide.hidden=false
   Object.assign(guide.style,{top:top+'px',left:left+'px',width:cv.offsetWidth+'px',height:cv.offsetHeight+'px'})
   guide.style.setProperty('--lx',pct(x));guide.style.setProperty('--ly',pct(y))
   const message=timecode(q.seconds+origin,3)+'  ·  '+Math.round(q.hz)+' Hz  ·  '+(q.db<=-84?'≤ −84':q.db.toFixed(1))+' dBFS'
   guide.lastElementChild.textContent=message
   guide.classList.toggle('rightProbe',x<.5)
   guide.classList.toggle('lowerProbe',y<.5)
 }
 if(!guide.hidden)probe()
 cv.tabIndex=0;cv.style.pointerEvents='auto'
 cv.setAttribute('aria-description','Move over the spectrum or use the arrow keys to inspect it. Shift moves one bin. Escape hides the probe.')
 cv.onpointermove=cv.onpointerdown=e=>{
   const box=cv.getBoundingClientRect()
   x=clamp((e.clientX-box.left)/box.width,0,1);y=clamp((e.clientY-box.top)/box.height,0,1)
   probe()
 }
 cv.onfocus=()=>probe()
 // Keep the label inside the display while moving between its layers.
 plate.onpointerleave=()=>{if(document.activeElement!==cv)guide.hidden=true}
 cv.onblur=()=>guide.hidden=true
 cv.onkeydown=e=>{
   if(e.key==='Escape'){guide.hidden=true;return}
   if(!['ArrowLeft','ArrowRight','ArrowDown','ArrowUp'].includes(e.key))return
   e.preventDefault();e.stopPropagation()
   const step=e.shiftKey?1:6
   x=clamp(x+step*(e.key==='ArrowLeft'?-1:e.key==='ArrowRight'?1:0)/(data.length/144),0,1)
   y=clamp(y+step*(e.key==='ArrowUp'?-1:e.key==='ArrowDown'?1:0)/144,0,1)
   probe()
 }
}
function passageBounds(a:number,b:number,total:number){
 const width=Math.min(total,clamp(Math.abs(a-b),.075,4))
 const start=b>=a?a:a-width
 return [clamp(start,0,total-width),width] as const
}
function bindPassageDrag(wave){
 let drag=null
 const value=e=>clamp((e.clientX-wave.getBoundingClientRect().left)/wave.clientWidth,0,1)*secs(p.target)
 wave.title='Click to seek · Drag to select up to four seconds'
 wave.onpointerdown=e=>{
   if(e.button!==0||!e.isPrimary||busy)return
   drag={id:e.pointerId,at:e.clientX,start:value(e),active:false}
   wave.setPointerCapture(e.pointerId)
 }
 wave.onpointermove=e=>{
   if(!drag||drag.id!==e.pointerId||!drag.active&&Math.abs(e.clientX-drag.at)<4)return
   drag.active=true
   const [start,len]=passageBounds(drag.start,value(e),secs(p.target))
   $('labAt').value=start.toFixed(3);$('labSpan').value=len.toFixed(3)
   displayWave(wave,p.target.pcm,start/secs(p.target),(start+len)/secs(p.target),p.clips.map(c=>c.at/secs(p.target)))
 }
 wave.onpointerup=e=>{
   if(!drag||drag.id!==e.pointerId)return
   const d=drag;drag=null
   if(d.active)setPassage(...passageBounds(d.start,value(e),secs(p.target)))
 }
 wave.onlostpointercapture=()=>{
   if(!drag)return
   drag=null;$('labAt').value=sniffStart.toFixed(3);$('labSpan').value=sniffSpan.toFixed(3)
   drawSniff()
 }
}
