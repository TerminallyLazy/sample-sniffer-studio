// Live counters use drawn wire shapes. The normal text nodes remain the
// source of truth for assistive technology, copying and low-graphics modes.
const filamentDigits=[
 'M1.6 7C1.6.5 11.4.5 11.4 7V15C11.4 21.5 1.6 21.5 1.6 15Z',
 'M2.7 6.7L7.2 2.5V19.5M3.4 19.5H11',
 'M1.8 6.7C1.8.5 11.3 1 11.3 6.4C11.3 10.6 1.7 13.8 1.7 19.5H11.6',
 'M1.9 2.6H11L5.4 10C13.3 8.3 13.5 19.6 6.3 19.6Q2.5 19.6 1.4 16',
 'M9.4 19.6V2.4L.6 14H12.5',
 'M11 2.5H2.5L1.9 10C7.3 6.6 11.5 9.5 11.5 14.1C11.5 20.7 3 21.5 1.6 16.5',
 'M10.3 2.2C3.4 3.3 1.5 10 1.5 14.3C1.5 21.7 11.5 21.3 11.5 14.2C11.5 8 4 7.9 1.7 12.2',
 'M1.2 6.2V2.5H11.6Q5.2 11.5 4.2 19.6',
 'M6.6 10.7C.1 8.9.6 2.4 6.5 2.4C12.4 2.4 12.9 8.9 6.6 10.7C.2 12.4-.8 19.6 6.6 19.6C13.9 19.6 13 12.4 6.6 10.7',
 'M2.8 19.8C9.4 18.7 11.4 12 11.4 7.7C11.4.2 1.6.7 1.6 7.7C1.6 14.1 9.4 14.1 11.3 9.8'
]
function dialSVG(tag:string,attributes={}){
 const node=document.createElementNS('http://www.w3.org/2000/svg',tag)
 for(const [key,value] of Object.entries(attributes))node.setAttribute(key,String(value))
 return node
}
function nixieClock(id:string){
 const value=$(id),holder=value.parentElement
 const dial=dialSVG('svg',{class:'wireDial','aria-hidden':true,focusable:false})
 const contacts=[]
 let previous='',shape=''
 function draw(){
  const time=value.textContent
  if(time===previous)return
  if(!/^\d+:\d\d(?:\.\d\d)?$/.test(time)){
   previous=shape='';holder.classList.remove('litDial');dial.remove();return
  }
  const layout=time.replace(/\d/g,'0')
  if(layout!==shape){
   shape=layout;previous='';contacts.length=0;dial.replaceChildren()
   let x=1
   for(const ch of time){
    const dot=ch==='.'||ch===':'
    const socket=dialSVG('g',{transform:'translate('+x+' 1)',class:dot?'wireStops':'wireNumber'})
    socket.dataset.column=String(x)
    if(!dot)socket.append(dialSVG('path',{d:filamentDigits[8],class:'coldWire'}))
    const light=dialSVG('path',{class:'tubeHalo'}),wire=dialSVG('path',{class:'tubeHot'})
    wire.id=id+'Filament'+contacts.length
    contacts.push([light,wire]);socket.append(light,wire);dial.append(socket)
    x+=dot?7:15
   }
   dial.setAttribute('viewBox','0 0 '+x+' 24')
   dial.append(dialSVG('g',{class:'tubeField'}))
   holder.append(dial);holder.classList.add('litDial')
  }
  for(let i=0;i<time.length;i++)if(time[i]!==previous[i]){
   const ch=time[i],d=ch===':'?'M2.65 7v.48M2.65 15.5v.48':ch==='.'?'M2.65 19v.45':filamentDigits[Number(ch)]
   for(const wire of contacts[i])wire.setAttribute('d',d)
  }
  previous=time
 }
 new MutationObserver(draw).observe(value,{childList:true,characterData:true,subtree:true})
 draw()
}
nixieClock('time')
nixieClock('runClock')

// A single scheduler for the entire studio. More glass never means more flashes.
// Every branch lives under the envelope's clip path, below the glass highlights.
// Local coordinates are measured along the two electrodes. Split the hot
// channel at successively smaller scales, preserving its endpoints. The long
// bends persist during a discharge while the fine branches change faster.
function coronaFilament(start:number[],end:number[],rand=Math.random){
 const dx=end[0]-start[0],dy=end[1]-start[1]
 const len=Math.hypot(dx,dy)||1,nx=-dy/len,ny=dx/len
 const point=(t,f)=>[start[0]+dx*t+nx*f,start[1]+dy*t+ny*f]
 const xy=p=>p.map(n=>+n.toFixed(3)).join(' ')
 const width=Math.min(4.2,len*.235)
 const seed=rand()*Math.PI*2,side=rand()<.5?1:-1
 const bends=[(rand()-.5)*1.6,(rand()-.5)*1.8,(rand()-.5)*1.5]
 return (phase:number)=>{
  const segments=[[0,0],[1,0]]
  for(let step=0;step<4;step++){
   for(let j=segments.length-2;j>=0;j--){
    const [s,a]=segments[j],[e,b]=segments[j+1]
    const t=s+(e-s)*(.38+rand()*.24)
    const slope=step<2?bends[step+j]+.47*Math.sin(seed+phase*5+j*2.4+step):0
    const offset=slope+(rand()-.5)*(step<2?.35:1.9)
    segments.splice(j+1,0,[t,(a+b)/2+width*offset*Math.pow(.57,step)])
   }
  }
  const link=p=>xy(point(p[0],p[1]))
  const branch=(idx,sign,reach)=>{
   const [x,y]=segments[idx]
   const fork=t=>[x+t*reach*.22+(rand()-.5)*.046,y+width*sign*reach*(t+(rand()-.5)*.28)]
   const forked=[segments[idx],fork(.21),fork(.45),fork(.6),fork(.7),fork(1)]
   return 'M'+forked.map(link).join('L')
  }
  return {wire:'M'+segments.map(link).join('L'),
    forks:branch(5,side,1.19)+branch(10,-side,.79)+branch(8,side,.43)}
 }
}
// Bake a moving band of light into the electrode, leaving the space between
// wires transparent. The mask is shared by all strands of one symbol. Even
// disconnected bars and rotated orbits see the same wave in tube coordinates.
let cathodeSerial=0
function cathodeWave(contacts:number[][],reach:number,wire:SVGElement[],duration:number,motions:SVGElement[],width=2.1){
 const id='cathode-'+(++cathodeSerial)
 const envelope=dialSVG('g',{class:'currentWave'})
 const defs=dialSVG('defs'),bounds={x:-2,y:-2,width:128,height:48}
 const mask=dialSVG('mask',{id,maskUnits:'userSpaceOnUse','mask-type':'alpha',...bounds})
 const coils=dialSVG('g',{stroke:'white','stroke-width':width,'stroke-linecap':'round','stroke-linejoin':'round',fill:'none'})
 coils.append(...wire);mask.append(coils);defs.append(mask)
 const light=dialSVG('g',{mask:'url(#'+id+')'})
 envelope.append(defs,light)
 // A narrow white crest with a longer gold wake. Slide the stops at a
 // constant speed, so the wave does not broaden as it crosses the icon.
 const stops=[
  [-.37,'#ff9a30',0],[-.205,'#ffb84c',.34],[-.087,'#ffe29a',.92],
  [-.032,'#fff9da',1],[.02,'#f1fcff',1],[.077,'#fff2c3',.65],[.124,'#ffb263',0]
 ] as const
 const mint=wire[0].getAttribute('href')==='#finishedWire'
 for(const [i,[cx,cy]] of contacts.entries()){
  const name=id+'-wave-'+i
  const gradient=dialSVG('radialGradient',{id:name,gradientUnits:'userSpaceOnUse',cx,cy,r:reach})
  for(const [offset,color,opacity] of stops){
   const tint=mint?(opacity===1?'#f6fffe':'#acffe6'):color
   const stop=dialSVG('stop',{offset:0,'stop-color':tint,'stop-opacity':opacity})
   const at=(.14-offset)/1.53
   const drift=dialSVG('animate',{attributeName:'offset',begin:'indefinite',dur:duration+'ms',fill:'freeze',
    values:'0;0;1;1',keyTimes:[0,at,at+1/1.53,1].join(';')})
   stop.append(drift);gradient.append(stop);motions.push(drift)
  }
  defs.append(gradient)
  light.append(dialSVG('rect',{...bounds,fill:'url(#'+name+')'}))
 }
 return envelope
}

// Use the contours actually lit at the moment of contact. The mask points
// back to the live digit so playback never leaves a ghost of an earlier time.
function dialContact(socket,side:number){
 const wire=socket.querySelector('.tubeHot')
 const length=wire.getTotalLength(),y=6+Math.random()*10
 let best=Infinity,point
 for(let i=0;i<=40;i++){
  const p=wire.getPointAtLength(length*i/40)
  const score=Math.abs(p.y-y)+side*p.x*1.6
  if(score<best){point=p;best=score}
 }
 const x=Number(socket.dataset.column)
 return {point:[x+point.x,point.y+1],wire:dialSVG('use',{href:'#'+wire.id,x,y:1})}
}

// Include the smaller illuminated switches and numerals in the same lottery.
// The selector deliberately excludes the scopes, wave canvases and meters.
const amberGlassControls=[
 '#loop.active','#rackMonitor button[aria-pressed=true]','#deckSpeed[aria-pressed=false] span:first-child',
 '#deckSpeed[aria-pressed=true] span:last-child','#deckTime','#labTime','#labRefClock',
 '#switchrack #devices button[aria-pressed=true]','#case .cap.down:not(.tangerine,.lit,.scan)','#case .cap.coal.down',
 '#case .labRange input','#case .autoStrip select','#switchrack #musicKey','#switchrack #musicBpm',
 '#case .rotary output','#case .busRow output','#case .autoStrip output','#case #stepName',
 '#modes .choice.active','#bar #switcher .tiled','#bar #ratio','#toolbar #stepCount',
 '#toolbar .hint.active','#toolbar .replayTitle','#inspector .dial strong','#output .eqDial output',
 '#traceViews button[aria-pressed=true]','#motionFollow[aria-pressed=true]','#runFollow[aria-pressed=true]',
 '#listenMode button:is(.active,[aria-pressed=true])','#mapRatio','#mapNumber','#mapZoomLevel','#arrangeScale','#motionIndex',
 '#gallery #rgBlank','#gallery #rgPos:not(:empty)','#gallery #rgDuration:not(:empty)'
].join(',')
function litControls(){
 return Array.from(document.querySelectorAll(amberGlassControls)).filter((el:HTMLElement)=>{
  if(!el.offsetWidth||el.matches(':disabled,:focus-within')||el.closest('[hidden]'))return false
  if(el.id==='deckTime'&&$('deck').classList.contains('lit'))return false
  const r=el.getBoundingClientRect()
  if(r.width<6||r.height<8||r.top<0||r.bottom>window.innerHeight)return false
  const front=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)
  return front&&(el.contains(front)||front.contains(el))
 })
}

// Draw a contact against real path coordinates, including multi-part switch
// symbols. Copies for the alpha mask have no IDs, colour, blur or listeners.
function iconStrike(icon){
 const shapes=Array.from(icon.querySelectorAll('path,circle,ellipse,line,polyline,polygon,rect')) as SVGGeometryElement[]
 const tips=[],wires=[]
 for(const shape of shapes){
  if(shape.closest('defs,.tubeField'))continue
  const len=shape.getTotalLength()
  if(!len)continue
  const n=Math.min(96,Math.ceil(len/1.2))
  for(let i=0;i<=n;i++){
   const {x,y}=shape.getPointAtLength(len*i/n)
   tips.push([x,y])
  }
  const outline=shape.cloneNode(false) as SVGElement
  for(const key of ['class','id','style','stroke'])outline.removeAttribute(key)
  if(outline.hasAttribute('fill')&&outline.getAttribute('fill')!=='none')outline.setAttribute('fill','white')
  wires.push(outline)
 }
 if(tips.length<2)return
 const a=tips[Math.floor(Math.random()*tips.length)]
 const distance=(p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1])
 const far=Math.max(...tips.map(p=>distance(a,p)))
 const near=tips.filter(p=>distance(a,p)>=Math.min(7,far*.7))
 const b=near[Math.floor(Math.random()*near.length)]
 const radius=Math.max(far,...tips.map(p=>distance(b,p)))+1
 const field=dialSVG('g',{class:'tubeField'})
 icon.append(field)
 return {field,gaps:[[a,b]],hits:[[[a,b],radius,wires,2.6]],dispose:()=>field.remove()}
}

// Numeric wells use the actual font at three samples per CSS pixel. Rasterise
// only the lit label for the transient mask. Never replace the input, insert
// duplicate text into a button or leave artwork floating above a moved panel.
function panelStrike(el){
 const icon=el.querySelector('svg')
 const interactive=el.matches('input,select')
 const watch=el.closest('#deckSpeed')||el
 const valid=()=>el.isConnected&&el.matches(amberGlassControls)&&!el.matches(':disabled,:focus-within')
 if(icon?.getBoundingClientRect().width){
  const strike=iconStrike(icon)
  if(strike)return {...strike,watch,valid}
  return
 }
 const node=el.firstChild
 if(!interactive&&node?.nodeType!==Node.TEXT_NODE)return
 const raw=interactive?el.selectedOptions?.[0]?.text||el.value:node.textContent
 const label=raw?.trim()
 if(!label||label.length>36)return
 const owner=interactive?el.parentElement:el
 const box=owner.getBoundingClientRect(),bounds=el.getBoundingClientRect()
 const sx=box.width/owner.offsetWidth,sy=box.height/owner.offsetHeight
 if(!sx||!sy)return
 const css=getComputedStyle(el)
 const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true})
 if(!ctx)return
 const font=css.fontWeight+' '+css.fontSize+' '+css.fontFamily
 const setFont=()=>{
  ctx.font=font
  if(css.letterSpacing!=='normal')ctx.letterSpacing=css.letterSpacing
 }
 const text=css.textTransform==='uppercase'?label.toUpperCase():label
 setFont()
 const metric=ctx.measureText(text)
 // Match the actual text run, including padding, flex alignment, trailing
 // units in a separate node and the zoom of the instrument it belongs to.
 let ink=bounds
 if(!interactive){
  const range=document.createRange(),start=raw.indexOf(label)
  range.setStart(node,start);range.setEnd(node,start+label.length)
  if(range.getClientRects().length!==1)return
  ink=range.getBoundingClientRect()
 }
 const advance=interactive?metric.width:ink.width/sx
 if(advance<3||advance>116||advance>bounds.width/sx+1)return
 const w=Math.min(bounds.width/sx,advance+4)
 const h=Math.min(42,bounds.height/sy,Math.ceil(parseFloat(css.fontSize)*1.6))
 if(w<5||h<6)return
 const pad=parseFloat(css.paddingLeft)||0
 const start=interactive?pad+el.clientLeft:(ink.left-bounds.left)/sx
 const offset=Math.max(0,Math.min(start-2,bounds.width/sx-w))
 const x=(bounds.left-box.left)/sx-owner.clientLeft+offset
 const y=(ink.top-box.top+ink.height/2)/sy-owner.clientTop-h/2
 canvas.width=Math.ceil(3*w);canvas.height=Math.ceil(3*h)
 ctx.scale(canvas.width/w,canvas.height/h);setFont()
 ctx.fillStyle=ctx.strokeStyle='#fff';ctx.lineWidth=.48
 ctx.textBaseline='alphabetic'
 const baseline=h/2+(metric.fontBoundingBoxAscent-metric.fontBoundingBoxDescent)/2
 ctx.translate(start-offset,Number.isFinite(baseline)?baseline:h/2+parseFloat(css.fontSize)*.34)
 ctx.scale(advance/metric.width,1)
 ctx.fillText(text,0,0);ctx.strokeText(text,0,0)
 const pixels=ctx.getImageData(0,0,canvas.width,canvas.height).data
 const flip=Math.random()<.5
 let a=null
 for(let j=0;j<canvas.width&&!a;j++){
  const col=flip?canvas.width-1-j:j
  for(let row=0;row<canvas.height;row++)if(pixels[(row*canvas.width+col)*4+3]>128){
   a=[col/3,row/3];break
  }
 }
 if(!a)return
 const b=[Math.min(w-1,Math.max(1,a[0]+(flip?-1:1)*Math.min(w*.6,6+Math.random()*5))),.8]
 const glass=dialSVG('svg',{class:'wellGlass','aria-hidden':true,focusable:false,viewBox:'0 0 '+w+' '+h})
 glass.style.cssText='left:'+x+'px;top:'+y+'px;width:'+w+'px;height:'+h+'px'
 const field=dialSVG('g',{class:'tubeField'})
 const image=dialSVG('image',{href:canvas.toDataURL(),width:w,height:h,preserveAspectRatio:'none'})
 glass.append(field)
 const anchored=getComputedStyle(owner).position==='static'
 if(anchored)owner.classList.add('wellAnchor')
 owner.append(glass)
 return {field,gaps:[[b,a]],hits:[[[a],Math.hypot(w-1,h*.52),[image]]],watch,
  valid:()=>valid()&&glass.isConnected&&(!interactive||(el.selectedOptions?.[0]?.text||el.value)===raw),
  dispose(){glass.remove();if(anchored)owner.classList.remove('wellAnchor')}}
}

function tubeSurpriseDelay(rand=Math.random){return 1000*(36+rand()*60)}
function wireAmbience(){
 let timer=0,inFlight:Animation|null=null,afterglow:Animation|null=null
 const pick=items=>items[Math.floor(Math.random()*items.length)]
 const contrast=window.matchMedia('(forced-colors:active)')
 const quiet=()=>document.hidden||reduced.matches||contrast.matches
 const media=$('runMedia'),counter=$('time').parentElement,history=$('runHistory')
 const verified=()=>media.dataset.state==='verified'&&media.offsetWidth>0
 function clockStrike(dial){
  const digits=Array.from(dial.querySelectorAll('.wireNumber'))
  if(digits.length<2)return
  const i=Math.floor(Math.random()*(digits.length-1))
  const a=dialContact(digits[i],-1),b=dialContact(digits[i+1],1)
  return {field:dial.querySelector('.tubeField'),gaps:[[a.point,b.point]],
   hits:[[[a.point],20,[a.wire]],[[b.point],20,[b.wire]]]}
 }
 function mediaStrike(){
  const sound=pick([[37,18],[33.5,20.2],[30,12.6]])
  const left=pick([[49.2,15.5],[51.5,14.6],[54,23.8]])
  const right=pick([[71.9,19.8],[68.4,21.5],[66.2,9.6]])
  const eye=pick([[82.5,18],[87.2,13.5],[88.8,23.7]])
  const bars=Math.max(Math.hypot(sound[0]-16,Math.abs(sound[1]-18)+1),Math.hypot(sound[0]-23,Math.abs(sound[1]-18)+8))
  return {watch:media,valid:verified,field:media.querySelector('.tubeField'),gaps:[[sound,left],[right,eye]],hits:[
   [[sound],bars+1,[dialSVG('use',{href:'#tubeSignal'})]],
   [[left,right],25,[dialSVG('use',{href:'#tubeAtom'}),dialSVG('circle',{cx:60,cy:18,r:2.35,fill:'white',stroke:'none',opacity:.2})],1.7],
   [[eye],Math.hypot(105.5-eye[0],eye[1]-18)+1,[dialSVG('use',{href:'#tubeEye'})]]
  ]}
 }
 function statusStrike(){
  const local=['local','idle'].includes($('runStrip')?.dataset.phase)
  const start=[local?25:24,15],finish=[35.6,15]
  return {watch:history,valid:()=>history.dataset.signal==='complete',field:history.querySelector('.tubeField'),gaps:[[start,finish]],hits:[
   [[start],20,[dialSVG('use',{href:local?'#localTrace':'#astraStar'})]],
   [[finish],13,[dialSVG('use',{href:'#finishedWire'})],2.45]
  ]}
 }
 function spark(aim=''){
  if(quiet()||inFlight)return
  const choices=[]
  if(verified())choices.push({aim:'media',emit:mediaStrike})
  if(history.offsetWidth&&history.dataset.signal==='complete'){
   choices.push({aim:'history',emit:statusStrike})
   const elapsed=history.querySelector('.wireDial')
   if(elapsed?.getBoundingClientRect().width)choices.push({aim:'elapsed',emit:()=>clockStrike(elapsed)})
  }
  const clock=counter.querySelector('.wireDial')
  if(clock?.getBoundingClientRect().width)choices.push({aim:'clock',emit:()=>clockStrike(clock)})
  const key=document.querySelector('#tabs [aria-pressed=true] .panelIcon')
  if(key?.getBoundingClientRect().width)choices.push({aim:'key',emit:()=>iconStrike(key)})
  if(!aim){
   const panels=litControls()
   if(panels.length)choices.push({aim:'panel',emit:()=>panelStrike(pick(panels))})
  }
  if(!choices.length)return
  // No matter how many panels are lit, only one tube can fire per interval.
  const chosen=aim?choices.find(c=>c.aim===aim):verified()&&Math.random()<.31?choices[0]:pick(choices)
  if(!chosen)return
  afterglow?.cancel()
  const strike=chosen.emit()
  if(!strike)return
  const {field,gaps,hits}=strike
  const group=dialSVG('g',{class:'discharge'})
  const duration=810+Math.random()*240
  const motions=[]
  for(const [a,b] of gaps){
   // All poses are anchored to the same two wires. The tiny forks change
   // shape during one soft pulse, without a strobing opacity effect.
   const build=coronaFilament(a,b)
   const poses=Array.from({length:14},(_,i)=>build(i/13))
   for(const name of ['ionAir','ionFork','ionWire']){
    const routes=poses.map(p=>name==='ionFork'?p.forks:p.wire)
    const path=dialSVG('path',{d:routes[0],class:name})
    const motion=dialSVG('animate',{attributeName:'d',dur:duration+'ms',begin:'indefinite',fill:'freeze',values:routes.join(';')})
    path.append(motion);group.append(path);motions.push(motion)
   }
   for(const [cx,cy] of [a,b])group.append(dialSVG('circle',{class:'ionJunction',cx,cy,r:.64}))
  }
  const length=2650+Math.random()*350
  const wave=dialSVG('g',{class:'filamentPulse'})
  for(const [contacts,radius,wires,width] of hits)wave.append(cathodeWave(contacts,radius,wires,length,motions,width))
  field.append(wave,group)
  const animation=group.animate([{opacity:0},{opacity:.97,offset:.13},{opacity:.84,offset:.48},{opacity:.4,offset:.79},{opacity:0}],{duration,easing:'linear'})
  const glow=wave.animate([{opacity:0},{opacity:1,offset:.085},{opacity:1,offset:.76},{opacity:0}],{duration:length,easing:'linear'})
  for(const motion of motions)motion.beginElement?.()
  inFlight=animation
  afterglow=glow
  animation.onfinish=animation.oncancel=()=>{group.remove();if(inFlight===animation)inFlight=null}
  const changed=()=>{if(strike.valid&&!strike.valid())extinguish()}
  const watch=strike.watch?new MutationObserver(changed):null
  if(watch){
   watch.observe(strike.watch,{attributes:true,attributeFilter:['aria-pressed','class','data-state','data-signal','hidden','value'],childList:true})
   for(const event of ['focusin','input','change'])strike.watch.addEventListener(event,changed)
  }
  function extinguish(){
   if(inFlight===animation)animation.cancel()
   glow.cancel()
  }
  glow.onfinish=glow.oncancel=()=>{
   watch?.disconnect()
   if(watch)for(const event of ['focusin','input','change'])strike.watch.removeEventListener(event,changed)
   wave.remove()
   strike.dispose?.()
   if(afterglow===glow)afterglow=null
  }
 }
 function schedule(delay=tubeSurpriseDelay()){
  clearTimeout(timer)
  if(quiet()){inFlight?.cancel();afterglow?.cancel();return}
  timer=window.setTimeout(()=>{try{spark()}finally{schedule()}},delay)
 }
 function tap(where){
  if(quiet()||inFlight||where==='media'&&!verified())return
  spark(where);schedule()
 }
 media.addEventListener('click',()=>tap('media'))
 counter.addEventListener('click',()=>tap('clock'))
 const restart=()=>schedule()
 document.addEventListener('visibilitychange',restart)
 reduced.addEventListener('change',restart)
 contrast.addEventListener('change',restart)
 // Starting or finishing analysis does not cause a predictable strike.
 schedule(12000+Math.random()*24000)
}
wireAmbience()
