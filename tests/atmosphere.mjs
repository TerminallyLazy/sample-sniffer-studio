import test from 'node:test'
import assert from 'node:assert/strict'
import {stripTypeScriptTypes} from 'node:module'
import {readFileSync} from 'node:fs'
const read=n=>readFileSync(new URL('../src/'+n,import.meta.url),'utf8')
const code=stripTypeScriptTypes(read('grille.ts')+'\n'+read('atmosphere.ts'))
const [grid,lift,move,pause,trail,profile,warmPass,hold]=new Function(code.slice(0,code.indexOf('function lightStudio'))+
 ';return [grilleSize,liftGrain,beamPosition,grainPause,grainTrail,beamProfile,warmPass,holdGrille]')()
function random(n){
 return ()=>((n=(Math.imul(n,1664525)+1013904223)>>>0)/4294967296)
}
const css=read('instrumentPanel.css')
test('Grille, active keys, ambient light and both baffle masks use the same 1x pitch',()=>{
 assert.match(css,/--perforations:var\(--grilleBore\) 0 0\/6px 10px fixed,var\(--grilleBore\) 3px 5px\/6px 10px fixed/)
 assert.match(css,/--smoked:[^;]*var\(--perforations\)/)
 assert.match(css,/--keyGlass:var\(--smoked\)/)
 for(const key of ['beam','aperture']){
  assert(css.includes('mask:var(--'+key+') 0 0,var(--'+key+') 3px 5px;\n mask-size:6px 10px'))
 }
 assert.match(css,/\.grilleGlint\{[^}]*width:2px;height:2px;pointer-events:none/)
 assert.match(css,/@media\(prefers-reduced-motion:no-preference\)\{\s*#phosphorField:before/)
 assert.match(css,/@media\(prefers-reduced-motion:reduce\),\(forced-colors:active\)\{\.grilleFlight\{display:none\}/)
})
test('Sweeps begin at exposed holes and can travel in all directions, at any aspect ratio',()=>{
 const rng=random(9813),sectors=new Set(),origins=new Set()
 for(const [w,h] of [[320,600],[390,844],[1080,720],[1864,947],[2300,1200],[3440,1440],[3840,2160],[6016,3384]]){
  const top=83,bottom=h-68,plate={left:w*.08,right:w*.92,top:94,bottom:bottom-22}
  const scene=grid(w,bottom)
  assert(scene.radius>=218&&scene.radius<=540)
  for(let i=0;i<72;i++){
   const g=lift(scene,top,bottom,[plate],rng)
   assert(g,'An exposed hole should be available')
   const {x,y}=g.knots[0]
   assert.equal(y%5,0)
   assert.equal(x%6,y%10?3:0)
   assert(y>=top&&y<bottom&&x>0&&x<w)
   assert(y<plate.top||y>plate.bottom||x<plate.left||x>plate.right)
   assert([3,4].includes(g.knots.length))
   assert(g.duration>480&&g.duration<2160)
   origins.add(x+','+y)
   for(const p of g.knots.slice(1))sectors.add((12+Math.floor(p.angle*6/Math.PI))%12)
  }
 }
 assert.equal(sectors.size,12);assert(origins.size>480)
})
test('Every joint is continuous in position and velocity. The beam changes angle and fades at both ends',()=>{
 const rng=random(729)
 for(let i=0;i<75;i++){
  const g=lift(grid(1813,803),76,803,[],rng)
  for(const k of g.knots){
   assert.deepEqual(move(g,k.ms),{x:k.x,y:k.y})
   if(!k.ms||k.ms===g.duration)continue
   const before=move(g,k.ms-.001),after=move(g,k.ms+.001)
   for(const v of ['x','y']){
    assert(Math.abs((k[v]-before[v])*1000-k['v'+v])<.0002)
    assert(Math.abs((after[v]-k[v])*1000-k['v'+v])<.0002)
   }
  }
  assert.equal(profile(g,0).power,0)
  assert.equal(profile(g,g.duration).power,0)
  assert.equal(profile(g,g.duration*.47).power,1)
  let prev=profile(g,0),change=0
  for(let s=1;s<=120;s++){
   const p=profile(g,g.duration*s/120)
   assert(p.power>=0&&p.power<=1&&p.radius>0&&p.radius<=174)
   assert(Math.hypot(p.tx,p.ty)<=1/.76)
   assert(Math.abs(p.exposure*(p.height/g.height)**2-1)<1e-10)
   change+=Math.hypot(p.tx-prev.tx,p.ty-prev.ty);prev=p
  }
  assert(change>.18)
 }
})
test('The initial aim and all later passes are quiet and irregular. A warm pass is followed by white',()=>{
 const rand=random(583)
 let warm=false,amber=0
 const times=new Set()
 for(let i=0;i<1000;i++){
  const delay=pause(rand)
  assert(delay>=90000&&delay<240000)
  times.add(Math.floor(delay))
  const next=warmPass(i===0,warm,rand)
  if(!i||warm)assert.equal(next,false)
  warm=next;if(next)amber++
 }
 assert(amber>170&&amber<315);assert(times.size>950)
})
test('A motionless tap illuminates the exact subpixel point, then fades without drifting',()=>{
 const hand=hold(182.75,711.125,300,1440,886)
 const start=hand.sample(300)
 assert.equal(start.power,0)
 hand.lift(316)
 for(const t of [324,350,402,428,502,680,830]){
  const pose=hand.sample(t)
  assert.equal(pose.x,182.75);assert.equal(pose.y,711.125)
  assert.equal(pose.tx,start.tx);assert.equal(pose.ty,start.ty)
  assert(pose.power>0&&pose.power<=1)
  if(t===402)assert.equal(pose.power,1)
 }
 assert.equal(hand.sample(834),null)
})
test('The spot tracks the drag, the wrist lags and the release coasts in the last direction at any refresh rate',()=>{
 const samples=[]
 for(const fps of [30,60,90,120,144]){
  const hand=hold(130,120,0,1611,944)
  const initial=hand.sample(0)
  for(let i=1;i<=12;i++){
   hand.move(130+i*10,120+i*5,i*10)
   const pose=hand.sample(i*10)
   assert.deepEqual([pose.x,pose.y],[130+i*10,120+i*5])
  }
  const pin=hand.sample(120)
  assert.notEqual(pin.tx,initial.tx)
  hand.lift(120)
  let speed=Infinity,prev=pin
  for(let ms=1000/fps;ms<280;ms+=1000/fps){
   const p=hand.sample(120+ms)
   const distance=p.x-prev.x
   assert(distance>0&&distance<speed)
   assert(Math.abs(p.y-prev.y-distance*.5)<1e-9)
   speed=distance;prev=p
  }
  const end=hand.sample(400)
  assert(end.x>300&&end.x<324)
  samples.push(end.x)
 }
 assert.equal(new Set(samples).size,1)
 const still=hold(123,51,0,982,605)
 still.move(405,84,85)
 const resting=still.sample(1100)
 assert.equal(resting.moving,false)
 still.lift(1200)
 assert(Math.abs(still.sample(1400).x-405)<1e-7)
})
test('Tail reflections are stepped, small, progressively fainter and behind the head in every direction',()=>{
 for(let i=0;i<360;i++){
  const theta=i*Math.PI/180,dx=Math.cos(theta),dy=Math.sin(theta)
  const cells=trail({dx,dy})
  assert.equal(cells.length,3)
  let last=0,light=1
  for(const [x,y,a] of cells){
   const back=-(x*dx+y*dy)
   assert(Number.isInteger(x)&&Number.isInteger(y))
   assert(back>last&&Math.hypot(x,y)<6.8)
   assert(Math.abs(y*dx-x*dy)<.72)
   assert(a>0&&a<light)
   last=back;light=a
  }
 }
})
test('A covered grille never launches a glint, even if a tiny border remains at the top',()=>{
 const full={left:0,right:1200,top:12,bottom:859}
 assert.equal(lift(grid(1200,859),12,859,[full],random(43)),null)
 assert.equal(lift(grid(1200,859),12,859,[{...full,top:15}],random(43)),null)
 assert.equal(lift(grid(1200,13),12,13,[],random(43)),null)
})

function sceneHarness(){
 const timers=new Map(),frames=new Map(),points=new Set()
 const doc=new EventTarget(),win=new EventTarget(),reduced=new EventTarget(),contrast=new EventTarget()
 let id=0,time=32
 const layer={clientWidth:1831,append(e){points.add(e)}}
 const style={setProperty(k,v){this[k]=v},removeProperty(k){delete this[k]}}
 const nodes={atmo:layer,phosphorField:{style},mast:{bottom:70},runStrip:{bottom:0},consoleBase:{top:829}}
 const $=key=>key==='atmo'||key==='phosphorField'?nodes[key]:{getBoundingClientRect:()=>nodes[key]}
 const front={left:128,right:1710,top:116,bottom:761,width:1582,height:645}
 doc.querySelectorAll=()=>[{getBoundingClientRect:()=>front}]
 doc.querySelector=()=>doc.busy?{}:null
 doc.createElement=()=>({style:{},children:[],append(...kids){for(const el of kids){el.parentElement=this;this.children.push(el)}},remove(){points.delete(this)}})
 const pointer=(kind,x,y,id=1,surface=true)=>{
  doc.matches=()=>surface
  const e=Object.assign(new Event(kind),{pointerId:id,isPrimary:true,button:0,clientX:x,clientY:y})
  Object.defineProperty(e,'timeStamp',{value:time})
  doc.dispatchEvent(e)
 }
 win.setTimeout=(f,ms)=>{timers.set(++id,{f,ms});return id}
 win.matchMedia=()=>contrast
 const raf=f=>{frames.set(++id,f);return id}
 const clear=k=>timers.delete(k),cancel=k=>frames.delete(k)
 const setup=new Function('$','window','document','reduced','clearTimeout','requestAnimationFrame','cancelAnimationFrame','Math','performance',code+';return grilleLevel')
 const meter=setup($,win,doc,reduced,clear,raf,cancel,Object.assign(Object.create(Math),{random:random(31)}),{now:()=>time})
 const tick=ms=>{
  time+=ms
  for(const [i,draw] of [...frames]){frames.delete(i);draw(time)}
  return [...points][0]?.children[0]?.children[0]?.children[1]?.style
 }
 const fire=()=>{
  assert.equal(timers.size,1)
  const [[k,timeout]]=timers
  timers.delete(k);timeout.f()
 }
 return {pointer,doc,win,reduced,contrast,timers,frames,points,tick,fire,meter,style,layer}
}
test('A single faint pass uses two offset masks on the fallback path, then fully sleeps',()=>{
 const {tick,fire,timers,frames,points}=sceneHarness()
 assert.equal(frames.size,0)
 assert([...timers.values()].every(t=>t.ms>=90000&&t.ms<240000))
 fire();assert.equal(timers.size,0)
 const p=tick(0)
 assert.equal(points.size,1)
 assert.equal(p.opacity,'0')
 const [rig]=points
 const cast=rig.children[0],rear=cast.children[0]
 assert.equal(cast.className,'grilleCast')
 assert.equal(rear.className,'grilleRear')
 const here=p.transform,first=rear.style.maskPosition
 let max=0
 for(let n=0;n<20;n++){
  tick(16);max=Math.max(max,+rear.children[0].style.opacity)
 }
 assert(max>0&&max<=.38)
 assert.notEqual(rear.style.maskPosition,first)
 assert.notEqual(p.transform,here)
 assert.equal(p.boxShadow.split(',').length,3)
 for(let n=0;n<160;n++)tick(16)
 assert.equal(frames.size+points.size,0)
 assert.equal([...timers.values()].filter(t=>t.ms>=90000&&t.ms<240000).length,1)
})
test('Only the exposed metal responds. A held beam rests between moves, and release reschedules just once',()=>{
 const {pointer,tick,frames,points,timers,fire,win}=sceneHarness()
 pointer('pointerdown',76,125,1,false)
 assert.equal(points.size,0);assert.equal(timers.size,1)
 fire();tick(16)
 pointer('pointerdown',70,401)
 const p=tick(16)
 assert.equal(p.transform,'translate3d(70px,401px,0)')
 assert.equal(points.size,1)
 pointer('pointermove',601,320,2)
 for(let n=0;n<20;n++)tick(16)
 assert.equal(p.transform,'translate3d(70px,401px,0)')
 assert.equal(frames.size+timers.size,0)
 win.dispatchEvent(new Event('resize'))
 assert.equal(points.size,1)
 pointer('pointermove',102,405)
 assert.equal(tick(16).transform,'translate3d(102px,405px,0)')
 pointer('pointerup',102,405)
 pointer('lostpointercapture',102,405)
 assert.equal(points.size,1)
 for(let n=0;n<40;n++)tick(16)
 assert.equal(points.size+frames.size,0);assert.equal(timers.size,1)
 for(const ev of ['pointercancel','lostpointercapture','blur']){
  pointer('pointerdown',90,351);tick(16)
  if(ev==='blur')win.dispatchEvent(new Event('blur'))
  else pointer(ev,90,351)
  assert.equal(points.size+frames.size,0);assert.equal(timers.size,1)
 }
})
test('Ongoing playback and foreground activity defer a scheduled sweep',()=>{
 const {meter,tick,fire,points,timers,doc}=sceneHarness()
 meter(.6,true);fire()
 assert.equal(points.size,0);assert.equal(timers.size,1)
 tick(4100);doc.busy=true;fire()
 assert.equal(points.size,0);assert.equal(timers.size,1)
 doc.busy=false;fire()
 assert.equal(points.size,1)
})
test('A long frame during import cannot skip a glint to the other side of the screen',()=>{
 const fast=sceneHarness(),stalled=sceneHarness()
 for(const h of [fast,stalled]){
  h.fire();h.tick(0)
  for(let i=0;i<24;i++)h.tick(16)
 }
 const expected=fast.tick(34),actual=stalled.tick(3400)
 assert.deepEqual(actual,expected)
 assert.equal(stalled.timers.size,0)
})
test('The existing master meter only changes the strength of the backlight, within bounds',()=>{
 const {meter,style,frames,timers,points}=sceneHarness()
 meter(0)
 const idle=Number(style.opacity)
 assert(idle>.6&&idle<.8)
 meter(.5)
 assert(Number(style.opacity)>idle)
 meter(5)
 assert(Number(style.opacity)<1)
 meter(.005)
 assert.equal(Number(style.opacity),idle)
 assert.equal(frames.size+points.size,0)
 assert.equal(timers.size,1)
})
test('Resize, reduced motion, high contrast and hidden tabs immediately clear an in-flight point',()=>{
 const {pointer,doc,win,reduced,contrast,layer,style,meter,tick,fire,timers,frames,points}=sceneHarness()
 const check=()=>assert.equal(timers.size+frames.size+points.size,0)
 const toggle=(event,on)=>{event.matches=on;event.dispatchEvent(new Event('change'))}
 fire();tick(16);layer.clientWidth=390;win.dispatchEvent(new Event('resize'))
 assert.equal(style['--radius'],'218px')
 assert.equal(frames.size+points.size,0)
 assert.equal(timers.size,1)
 fire();tick(16);toggle(reduced,true);check();meter(.9)
 assert.equal(style.opacity,undefined)
 win.dispatchEvent(new Event('resize'));check()
 pointer('pointerdown',95,425);check()
 toggle(reduced,false);fire();tick(16)
 doc.hidden=true;doc.dispatchEvent(new Event('visibilitychange'));check()
 doc.hidden=false;doc.dispatchEvent(new Event('visibilitychange'))
 assert.equal(timers.size,1)
 fire();tick(16);toggle(contrast,true);check()
 toggle(contrast,false);assert.equal(timers.size,1)
})
