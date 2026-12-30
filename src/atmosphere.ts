// An optical layer under the grille. All dimensions are CSS pixels.
function grilleSize(width:number,bottom:number){
 return {width,edge:Math.min(width*.06,72),base:bottom-32,radius:Math.min(540,Math.max(218,Math.min(width,bottom)*.54))}
}
// Choose a real opening first, then plan a handful of wrist movements.
// Prefer clear stretches of grille. The beam may slip under the instrument,
// but it should spend most of the pass where the listener can see it.
function liftGrain(grille,top:number,bottom:number,plates,rand=Math.random){
 const {width:w,base,radius}=grille,span=Math.min(w,bottom-top)
 if(span<12)return null
 function clearance(x:number,y:number){
  let gap=Math.min(x,w-x,y-top,bottom-y)
  for(const p of plates)gap=Math.min(gap,Math.max(p.left-x,x-p.right,p.top-y,y-p.bottom))
  return gap
 }
 const free=rand()<.45
 let start=null,score=0
 for(let k=0;k<512;k++){
  const lamp=Math.floor(rand()*3),center=lamp===0?grille.edge:lamp===2?w-grille.edge:w/2
  const y=5*Math.round((free?top+rand()*(bottom-top):base-(rand()*.83-.11)*radius)/5)
  const offset=y%10?3:0
  const x=6*Math.round(((free?rand()*w:center+(rand()*2-1)*.75*radius)-offset)/6)+offset
  const gap=clearance(x,y)
  if(gap<=3||(!free&&Math.hypot(x-center,y-base)>radius*.76))continue
  const weight=Math.min(1,gap/60)*(.6+rand()*.4)
  if(weight>score){score=weight;start={x,y,ms:0}}
  if(k>25&&start)break
 }
 if(!start)return null
 const knots=[start]
 const stride=Math.min(620,.68*span)
 const count=rand()<.71?2:3
 const pace=.91+rand()*.36
 let heading=0
 for(let i=0;i<count;i++){
  const a=knots[i]
  let target=null,quality=-Infinity
  for(let j=0;j<90;j++){
   // Try all angles equally first. A shallow pass is a last resort on
   // compact displays where the only exposed grille is a thin strip.
   const angle=j<80||quality>3.1?rand()*Math.PI*2:Math.floor(rand()*4)*Math.PI/2+(rand()-.5)*.09
   const distance=stride*(.24+.89*rand())
   const dx=Math.cos(angle)*distance,dy=Math.sin(angle)*distance
   const x=a.x+dx,y=a.y+dy
   if(x<3||x>w-3||y<top+3||y>bottom-3)continue
   const turn=Math.cos(angle-heading)
   const gap=clearance(x,y)
   const exposed=(t:number)=>Math.max(0,Math.min(1,(clearance(a.x+t*dx,a.y+t*dy)+62)/112))
   const space=exposed(.33)+exposed(.67)+exposed(1)
   // Allow the penumbra to skim a panel edge. Penalise retracing a
   // straight line so a narrow margin doesn't produce a repeated bounce.
   const reverse=i?Math.max(0,-turn-.67)*5:0
   const weight=.78*space+Math.min(.68,Math.max(-1,(gap+34)/110))+.85*distance/stride+rand()*1.51-reverse
   if(weight<quality)continue
   quality=weight
   target={x,y,angle,ms:a.ms+(199+distance/stride*321)*pace}
  }
  if(!target)return null
  // Keep the natural arc small in a narrow margin and generous on open
  // ground. Its endpoints still share the same positions and velocities.
  const gap=clearance((a.x+target.x)/2,(a.y+target.y)/2)
  const bend=(rand()<.5?-1:1)*Math.min(.045+rand()*.10,Math.max(6,gap*.71)/Math.hypot(target.x-a.x,target.y-a.y))
  a.bx=(a.y-target.y)*bend;a.by=(target.x-a.x)*bend
  knots.push(target);heading=target.angle
 }
 // Parameterise by time and share velocities at the joins. Reversals
 // naturally slow down, with no easing restart at the intermediate points.
 for(let i=0;i<=count;i++){
  const a=knots[Math.max(i-1,0)],b=knots[Math.min(i+1,count)]
  const gain=(i===0?.45:i===count?.78:.9)/(b.ms-a.ms)
  knots[i].vx=(b.x-a.x)*gain
  knots[i].vy=(b.y-a.y)*gain
 }
 const height=Math.max(180,stride*(.7+.24*rand()))
 const path={knots,duration:knots[count].ms}
 // Choose a position for the torch behind the sheet. Prefer an oblique
 // throw across the free space over aiming the fan at the edge of the
 // window or hiding it behind the deck. Never steer it once it is moving.
 const samples=[.24,.42,.6].map(t=>beamPosition(path,t*path.duration))
 let pivotX=0,pivotY=0,best=-Infinity
 for(let i=0;i<16;i++){
  const azimuth=rand()*Math.PI*2,reach=height*(.44+rand()*.77)
  const x=samples[1].x-Math.cos(azimuth)*reach,y=samples[1].y-Math.sin(azimuth)*reach
  let score=rand()*1.44
  for(const p of samples){
   const dx=p.x-x,dy=p.y-y
   const slope=Math.hypot(dx,dy)/height
   const gap=clearance(p.x+.3*dx,p.y+.3*dy)
   score+=Math.min(1,Math.max(-1,(gap+26)/100))-Math.abs(slope-.81)*.78
  }
  if(score>best){best=score;pivotX=x;pivotY=y}
 }
 return {...path,pivotX,pivotY,height}
}
function beamPosition(g,age:number){
 const {knots,duration}=g,ms=Math.min(duration,Math.max(0,age))
 let i=1
 while(i<knots.length-1&&ms>knots[i].ms)i++
 const a=knots[i-1],b=knots[i],dt=b.ms-a.ms,t=(ms-a.ms)/dt,s=1-t
 const at=(v,w,dv,dw)=>v+(w-v)*t*t*(3-2*t)+dt*t*s*(s*dv-t*dw)
 // A small lateral arc gives the wrist some curvature even when two
 // neighbouring sweeps reverse. Value and derivative vanish at both ends.
 const arc=16*t*t*s*s
 return {x:at(a.x,b.x,a.vx,b.vx)+arc*(a.bx||0),y:at(a.y,b.y,a.vy,b.vy)+arc*(a.by||0)}
}
function beamProfile(g,age:number){
 const {x,y}=beamPosition(g,age)
 const t=age/g.duration
 const smooth=v=>{const n=Math.min(1,Math.max(0,v));return n*n*(3-2*n)}
 // A hand holds the light behind the sheet. Lean the beam about that
 // pivot, allowing the wrist to follow a long throw. Tilt is tan(theta).
 const height=g.height*(.78+.57*smooth(t))
 const dx=x-g.pivotX,dy=y-g.pivotY
 const length=Math.hypot(height,dx*.76,dy*.76)
 return {x,y,tx:dx/length,ty:dy/length,height,
  radius:Math.min(174,height*.34),exposure:(g.height/height)**2,
  power:smooth(age/163)*(1-smooth((t-.58)/.42))}
}
// Let a single existing point catch the light. Three square reflections
// trail it along the same heading. Round only the tail offsets, never the
// head position. A turn of the monitor or change in zoom thus costs no detail.
function grainTrail(g){
 return [.5,.25,.11].map((alpha,j)=>[Math.round(-2*g.dx*(j+1)),Math.round(-2*g.dy*(j+1)),alpha])
}
let grilleGPU
function grilleBeam(back,g){
 const part=(name:string)=>{
  const el=document.createElement('i')
  el.className=name
  return el
 }
 const rig=part(g.warm?'grilleFlight warm':'grilleFlight')
 const rgb=g.warm?'255 236 183':'255 255 255'
 let gpu
 // The CSS path also projects through two holes when WebGL is unavailable.
 try{
  if(grilleGPU===undefined)grilleGPU=buildGrilleLight()
  if(grilleGPU?.begin()){gpu=grilleGPU;rig.append(gpu.screen)}
 }catch{grilleGPU=null}
 back.append(rig)
 let rear,lamp,point,air,tail=[],lastTip={x:0,y:0}
 function fallback(pose){
  const {x,y,tx,ty,power,radius,exposure}=pose
  if(!rear){
   gpu?.screen.remove();gpu=null
   const cast=part('grilleCast')
   rear=part('grilleRear');lamp=part('grilleSource');point=part('grilleGlint')
   point.style.color='rgb('+rgb+')'
   rear.append(lamp,point);cast.append(rear);rig.append(cast)
   air=buildGrilleScatter(g.warm)
   if(air)rig.append(air.screen)
  }
  air?.draw(pose)
  const angle=Math.atan2(ty,tx),length=Math.hypot(1,tx,ty),size=radius*length/236
  const u=.82*tx,v=.82*ty
  rear.style.maskPosition=u+'px '+v+'px,'+(3+u)+'px '+(5+v)+'px'
  lamp.style.transform='translate3d('+x+'px,'+y+'px,0) rotate('+angle+'rad) scale('+size*length+','+size+')'
  lamp.style.opacity=String(power*Math.min(1,Math.sqrt(1.56*exposure/length**3)))
  point.style.transform='translate3d('+x+'px,'+y+'px,0)'
  point.style.opacity=String(.22*power)
  point.style.boxShadow=tail.map(([a,b,f])=>a+'px '+b+'px 0 rgb('+rgb+' / '+f+')').join(',')
 }
 function illuminate(pose,prior){
  // The point and its short stepped tail illuminate the insert, so the
  // rim and moving shadow occlude the entire trail, even on the CSS path.
  const {x,y}=pose
  const length=Math.hypot(x-prior.x,y-prior.y)
  if(length<.4){tail=[];lastTip={x:0,y:0}}
  else{
   const dx=(x-prior.x)/length,dy=(y-prior.y)/length
   if(Math.hypot(lastTip.x-dx,lastTip.y-dy)>.08){
    tail=grainTrail({dx,dy});lastTip={x:dx,y:dy}
   }
  }
  if(!gpu?.draw(pose,g.warm,tail))fallback(pose)
 }
 return {remove:()=>rig.remove(),illuminate,draw(age:number){
  const pose=beamProfile(g,age)
  pose.power*=g.gain??1
  illuminate(pose,beamPosition(g,age-12))
 }}
}
// Tilt the torch about a hand behind the metal. The focal point follows
// the pointer exactly. Only the angle has inertia, like a wrist turning.
// A stationary click stays put. After a throw, integrate the decaying
// release velocity analytically so the coast is independent of frame rate.
function holdGrille(x:number,y:number,when:number,width:number,bottom:number){
 const height=Math.max(185,Math.min(380,width*.29,bottom*.53))
 const rest=()=>{
  const u=width/2-x,v=bottom/2-y
  const r=.99*height/Math.hypot(u,v,.79*height)
  return {x:x-u*r,y:y-v*r}
 }
 const pivot=rest()
 let last=when,sampled=when,vx=0,vy=0,release=Infinity,stopX=x,stopY=y
 function move(px:number,py:number,now:number){
  const dt=Math.max(1,now-last),mix=1-Math.exp(-dt/38)
  vx+=((px-x)/dt-vx)*mix;vy+=((py-y)/dt-vy)*mix
  x=px;y=py;last=now
 }
 function lift(now:number){
  release=now;stopX=x;stopY=y
  const speed=Math.hypot(vx,vy)
  const coast=Math.exp(-Math.max(0,now-last)/39)*Math.min(1,1.35/Math.max(.001,speed))
  vx*=coast;vy*=coast
 }
 const smooth=(t:number)=>t<=0?0:t>=1?1:t*t*(3-2*t)
 function sample(now:number){
  const elapsed=Math.max(0,now-when)
  const fade=smooth((now-Math.max(when+128,release))/405)
  if(fade>=1)return null
  if(now>=release){
   const travel=74*(1-Math.exp(-(now-release)/74))
   x=stopX+vx*travel;y=stopY+vy*travel
  }
  const target=rest(),mix=1-Math.exp(-Math.max(0,now-sampled)/89)
  sampled=now
  pivot.x+=(target.x-pivot.x)*mix;pivot.y+=(target.y-pivot.y)*mix
  const dx=x-pivot.x,dy=y-pivot.y
  const distance=Math.hypot(height,.62*dx,.62*dy)
  return {x,y,tx:dx/distance,ty:dy/distance,height,radius:height*.30,exposure:1.16,focus:1,
   power:smooth(elapsed/93)*(1-fade),
   moving:release!==Infinity||elapsed<93||Math.hypot(pivot.x-target.x,pivot.y-target.y)>.12}
 }
 return {move,lift,sample}
}
function grainPause(rand=Math.random){return 1000*(90+rand()*150)}
function warmPass(first:boolean,previousWarm:boolean,rand=Math.random){
 return !first&&!previousWarm&&rand()<.32
}
function lightStudio(){
 const back=$('atmo'),field=$('phosphorField')
 const contrast=window.matchMedia('(forced-colors:active)')
 const still=()=>document.hidden||contrast.matches||reduced.matches
 let grille,request=0,launch=0,first=true,previousWarm=false,flight=null,previous=-1
 let control=null,nextWarm=false,quietUntil=0
 function plan(){
  if(!still()&&!flight&&!launch)launch=window.setTimeout(fire,grainPause())
 }
 function fire(){
  launch=0
  if(still()||flight)return
  if(performance.now()<quietUntil||document.querySelector('dialog[open],.discharge,.filamentPulse,#runStrip:is([data-phase=starting],[data-phase=connecting],[data-phase=running],[data-phase=local]:not([hidden]))')){
   plan();return
  }
  const top=Math.ceil(Math.max($('mast').getBoundingClientRect().bottom,$('runStrip').getBoundingClientRect().bottom))
  const bottom=Math.floor($('consoleBase').getBoundingClientRect().top)
  const plates=[]
  for(const el of document.querySelectorAll('body.rackMode #bench,#motionDesk,#runPanel,#remote,body.studioMode #space .module,.tracePlate,#traceStrip,#gallery .rgAlbum,#rgWave,#rgTitle,.rgFacts,.rgActions,.rgControls,#rgBlank h2,body.studioMode #bar .glass,#mapTools,#mapBar')){
   const r=el.getBoundingClientRect()
   if(r.width&&r.height&&r.right>0&&r.left<grille.width&&r.bottom>top&&r.top<bottom)plates.push(r)
  }
  const g=liftGrain(grille,top,bottom,plates)
  if(!g){plan();return}
  previousWarm=warmPass(first,previousWarm)
  first=false
  const beam=grilleBeam(back,{...g,warm:previousWarm,gain:.24+.14*Math.random()})
  flight=beam
  let last=0,age=0
  function render(now:number){
   if(last)age+=Math.min(34,Math.max(0,now-last))
   last=now
   if(age>=g.duration){
    request=0;flight=null;beam.remove();plan()
    return
   }
   beam.draw(age)
   request=requestAnimationFrame(render)
  }
  request=requestAnimationFrame(render)
 }
 function stop(){
  cancelAnimationFrame(request);clearTimeout(launch);request=launch=0
  flight?.remove();flight=null;control=null
 }
 function press(e:PointerEvent){
  // Only blank metal. Leave scroll, pan, scrub, file drop, the turntable
  // and every actual control to the studio's normal event handlers.
  const el=e.target as HTMLElement
  if(still()||e.button!==0||!e.isPrimary||e.defaultPrevented||e.ctrlKey||e.metaKey||e.altKey||
    !el.matches('body,#equipment,#mapRoom,#gallery,#rgStage,#rgBlank'))return
  const bottom=$('consoleBase').getBoundingClientRect().top
  if(e.clientY<$('mast').getBoundingClientRect().bottom||e.clientY>=bottom)return
  stop()
  const hand=holdGrille(e.clientX,e.clientY,e.timeStamp,grille.width,bottom)
  const beam=grilleBeam(back,{warm:nextWarm})
  nextWarm=!nextWarm
  flight=beam
  let prior={x:e.clientX,y:e.clientY}
  function render(now:number){
   request=0
   const pose=hand.sample(now)
   if(!pose){stop();plan();return}
   beam.illuminate(pose,prior);prior=pose
   if(pose.moving)request=requestAnimationFrame(render)
  }
  const wake=()=>{if(!request)request=requestAnimationFrame(render)}
  control={id:e.pointerId,hand,wake}
  try{el.setPointerCapture(e.pointerId)}catch{}
  wake()
 }
 document.addEventListener('pointerdown',press)
 document.addEventListener('pointermove',e=>{
  if(!control||e.pointerId!==control.id)return
  control.hand.move(e.clientX,e.clientY,e.timeStamp);control.wake()
 })
 document.addEventListener('pointerup',e=>{
  if(!control||e.pointerId!==control.id)return
  control.hand.move(e.clientX,e.clientY,e.timeStamp)
  control.hand.lift(e.timeStamp);control.wake();control=null
 })
 function cancel(e:PointerEvent){
  if(control?.id===e.pointerId){stop();plan()}
 }
 document.addEventListener('pointercancel',cancel)
 document.addEventListener('lostpointercapture',cancel)
 window.addEventListener('blur',()=>{if(flight){stop();plan()}})
 function update(){
  stop()
  grille=grilleSize(back.clientWidth,$('consoleBase').getBoundingClientRect().top)
  field.style.setProperty('--radius',grille.radius+'px')
  field.style.setProperty('--base',grille.base+'px')
  field.style.setProperty('--edge',grille.edge+'px')
  field.style.removeProperty('opacity');previous=-1
  plan()
 }
 window.addEventListener('resize',()=>{
  const next=grilleSize(back.clientWidth,$('consoleBase').getBoundingClientRect().top)
  if(next.width!==grille.width||next.base!==grille.base)update()
 })
 document.addEventListener('visibilitychange',update)
 reduced.addEventListener('change',update)
 contrast.addEventListener('change',update)
 update()
 // Borrow the existing master meter. Low-pass the backlight in CSS so even
 // a sharp transient only changes the spill gradually, without extra audio I/O.
 return (level:number,active=false)=>{
  if(still())return
  if(active)quietUntil=performance.now()+4000
  const step=Math.round(Math.min(1,Math.max(0,(level-.01)*1.25))*6)
  if(step===previous)return
  previous=step
  field.style.opacity=String(.73+step*.043)
 }
}
const grilleLevel=lightStudio()
