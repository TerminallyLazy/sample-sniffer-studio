import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'

const read=file=>readFileSync(new URL('../src/'+file,import.meta.url),'utf8')
const mount=Function('$','document','window','reduced','MutationObserver','Math','clearTimeout',
 stripTypeScriptTypes(read('nixie.ts')))

// Use the production clock and scheduler. Advances take no wall time, and the
// seeded input exercises all the enclosures without a flaky frequency test.
function studio(){
 const events=new Set(),timers=new Map(),watch=new Map()
 const reduced=new EventTarget(),contrast=new EventTarget(),document=new EventTarget()
 let id=0,seed=42
 const math=Object.create(Math)
 math.random=()=>((seed=(1664525*seed+1013904223)>>>0)/2**32)
 const window={
  setTimeout(fn,ms){timers.set(++id,{fn,ms});return id},
  matchMedia:key=>key.includes('forced-colors')?contrast:reduced
 }
 class Observer{
  constructor(fn){this.fn=fn}
  observe(el){this.el=el;watch.set(el,this.fn)}
  disconnect(){if(watch.get(this.el)===this.fn)watch.delete(this.el)}
 }
 function node(cls=''){
  const names=new Set([cls]),listeners=new EventTarget()
  return {
   addEventListener:(...a)=>listeners.addEventListener(...a),
   removeEventListener:(...a)=>listeners.removeEventListener(...a),click:()=>listeners.dispatchEvent(new Event("click")),
   children:[],dataset:{},attributes:{},offsetWidth:100,textContent:'',
   classList:{add:n=>names.add(n),remove:n=>names.delete(n),contains:n=>names.has(n)},
   getAttribute(k){return this.attributes[k]},
   setAttribute(k,v){this.attributes[k]=v;if(k==='class')for(const n of v.split(' '))names.add(n)},
   append(...nodes){for(const el of nodes){el.remove();el.parentElement=this;this.children.push(el)}},
   remove(){const list=this.parentElement?.children;if(list)list.splice(list.indexOf(this),1);this.parentElement=null},
   replaceChildren(...items){for(const el of [...this.children])el.remove();this.append(...items)},
   querySelector(sel){for(const el of this.children){
    if(el.classList.contains(sel.slice(1)))return el
    const child=el.querySelector(sel)
    if(child)return child
   }},
   querySelectorAll(sel){return this.children.filter(x=>x.classList.contains(sel.startsWith('.')?sel.slice(1):'glassWire'))},
   closest(){return null},cloneNode(){return node()},removeAttribute(k){delete this.attributes[k]},
   hasAttribute(k){return k in this.attributes},
   getBoundingClientRect(){return {width:this.offsetWidth}},
   getTotalLength(){return 2*Math.PI*8},
   getPointAtLength(t){return {x:12+8*Math.cos(t/8),y:12+8*Math.sin(t/8)}},
   animate(frames,{duration}){
    const event={el:this,frames,duration,finish(){events.delete(event);event.onfinish()},
     cancel(){events.delete(event);event.oncancel()}}
    events.add(event)
    return event
   }
  }
 }
 const ui={time:node(),runClock:node(),runMedia:node(),runHistory:node(),key:node()}
 for(const clock of [ui.time,ui.runClock])node().append(clock)
 ui.time.textContent='00:00.00'
 ui.runHistory.dataset.signal='complete'
 ui.runMedia.dataset.state='verified'
 ui.runHistory.append(node('tubeField'))
 ui.runMedia.append(node('tubeField'))
 ui.key.append(node('glassWire'))
 document.querySelector=sel=>sel.includes('#tabs')?ui.key:null
 document.querySelectorAll=()=>[]
 document.createElementNS=(ns,tag)=>Object.assign(node(),{tag})
 mount(id=>ui[id],document,window,reduced,Observer,math,n=>timers.delete(n))
 const change=(el,on)=>{el.matches=on;el.dispatchEvent(new Event('change'))}
 return {ui,events,timers,
  motion:enabled=>change(reduced,!enabled),contrast:on=>change(contrast,on),
  hide(on){document.hidden=on;document.dispatchEvent(new Event('visibilitychange'))},
  update(el,text){el.textContent=text;watch.get(el)()},
  state(state){ui.runMedia.dataset.state=state;watch.get(ui.runMedia)?.()},
  advance(){
   assert.equal(timers.size,1)
   const [[id,{fn,ms}]]=timers
   timers.delete(id);fn()
   return ms
  }
 }
}

test('Wire counters retain readable time, reuse contacts and restart after being cleared',()=>{
 const {ui,update}=studio()
 for(const [counter,text] of [[ui.time,'01:23.45'],[ui.runClock,'01:23']]){
  const holder=counter.parentElement
  update(counter,text)
  const dial=holder.querySelector('.wireDial')
  assert.equal(counter.textContent,text)
  assert.equal(dial.attributes['aria-hidden'],'true')
  const first=dial.querySelector('.tubeHot'),old=first.attributes.d
  assert.ok(old)
  update(counter,'9'+text.slice(1))
  assert.equal(first,holder.querySelector('.tubeHot'))
  assert.notEqual(first.attributes.d,old)
  update(counter,'')
  assert.ok(!holder.querySelector('.wireDial'))
  update(counter,text)
  assert.ok(holder.querySelector('.wireDial'))
  assert.equal(holder.querySelector('.tubeHot').attributes.d,old)
  update(counter,'123:45.67')
  assert.equal(holder.children.filter(x=>x.classList.contains('wireDial')).length,1)
 }
})

test('Status controls expose the phase and media text while the glass artwork stays decorative',()=>{
 const html=read('index.html')
 const tag=id=>html.match(new RegExp('<[^>]+\\bid="'+id+'"[^>]*>'))?.[0]||''
 assert.match(tag('runHistory'),/aria-describedby="[^"]*\brunPhase\b/)
 assert.match(tag('runPhase'),/role="status"/)
 assert.match(tag('runMedia'),/role="status"/)
 assert.ok(tag('runMediaText'))
 assert.match(tag('runLamp'),/aria-hidden="true"/)
 // Both physical status enclosures need clipping around the entire discharge,
 // including the blurred glow which extends beyond the drawn path.
 const strip=html.slice(html.indexOf('id="runHistory"'),html.indexOf('id="runStep"'))
 const fields=strip.match(/<g\b[^>]*class="[^"]*\btubeField\b[^"]*"[^>]*>/g)||[]
 assert.equal(fields.length,2)
 for(const field of fields){
  const clip=field.match(/clip-path="url\(#([^)]+)\)"/)?.[1]
  assert.ok(clip&&tag(clip).startsWith('<clipPath'))
 }
})

test('All visible glass shares one irregular, infrequent spark and clears it on completion',()=>{
 const h=studio(),{runMedia,runHistory,time,key}=h.ui
 const clock=time.parentElement.querySelector('.wireDial')
 const tubes=[runMedia,runHistory,clock,key],seen=new Set(),delays=new Set()
 for(let i=0;i<100;i++){
  const wait=h.advance()
  assert.ok(i===0?wait>=12000&&wait<36000:wait>=36000&&wait<=96000)
  delays.add(wait)
  assert.equal(h.events.size,2)
  const [e,wave]=h.events
  assert.ok(e.duration>=810&&e.duration<=1050)
  assert.equal(e.frames[0].opacity,0);assert.equal(e.frames.at(-1).opacity,0)
  const inside=tubes.find(tube=>tube.querySelector('.tubeField')===e.el.parentElement)
  assert.ok(inside,'Each discharge stays inside a tube')
  seen.add(inside)
  const wires=e.el.children.filter(el=>el.classList.contains('ionWire'))
  assert.equal(wires.length,inside===runMedia?2:1)
  for(const wire of wires){
   assert.match(wire.attributes.d,/^M.*L/)
   assert.doesNotMatch(wire.attributes.d,/NaN|Infinity/)
   const [motion]=wire.children
   assert.equal(motion.attributes.attributeName,'d')
   const poses=motion.attributes.values.split(';')
   assert.equal(poses.length,14)
   assert.equal(new Set(poses).size,14)
   for(const pose of poses)assert.equal(pose.split('L')[0],wire.attributes.d.split('L')[0])
  }
  assert.equal(wave.el.parentElement,e.el.parentElement)
  assert.ok(wave.duration>=2650&&wave.duration<3000)
  assert(wave.el.classList.contains('filamentPulse'))
  assert.equal(wave.el.children.length,inside===runMedia?3:inside===key?1:2)
  assert.equal(wave.frames[0].opacity,0);assert.equal(wave.frames.at(-1).opacity,0)
  e.finish()
  assert.equal(e.el.parentElement,null)
  assert.equal(h.events.size,1,'The pulse keeps traveling long after the lightning is gone')
  wave.finish()
  assert.equal(wave.el.parentElement,null)
  assert.equal(h.events.size,0)
 }
 assert.equal(seen.size,tubes.length)
 assert.ok(delays.size>10)
})

test('Hidden, reduced-motion and high-contrast states cancel sparks and never queue a catch-up burst',()=>{
 const h=studio()
 for(const pause of [h.hide,on=>h.motion(!on),h.contrast]){
  h.advance()
  const [e]=h.events
  pause(true)
  assert.equal(h.timers.size,0)
  assert.equal(h.events.size,0)
  assert.equal(e.el.parentElement,null)
  pause(false);pause(false)
  assert.equal(h.events.size,0)
  assert.equal(h.timers.size,1)
  assert.ok([...h.timers.values()][0].ms>=36000)
 }
})

test('Unverified and interrupted lamps stay quiet, including when all other tubes are hidden',()=>{
 const h=studio(),{time,key,runHistory,runMedia}=h.ui
 time.parentElement.querySelector('.wireDial').offsetWidth=key.offsetWidth=0
 for(const state of ['checking','failed']){
  runMedia.dataset.state=state
  runHistory.dataset.signal=state==='checking'?'running':'failed'
  h.advance()
  assert.equal(h.events.size,0)
 }
 runMedia.dataset.state='verified';runMedia.offsetWidth=0
 runHistory.dataset.signal='complete';runHistory.offsetWidth=0
 h.advance()
 assert.equal(h.events.size,0)
 runMedia.offsetWidth=100
 h.advance()
 assert.equal(h.events.size,2)
})

test('Checking and completing an investigation never forces a strike or restarts the shared timer',()=>{
 const h=studio(),{runMedia}=h.ui
 const [initial]=h.timers.keys()
 h.state('checking')
 runMedia.click();assert.equal(h.events.size,0)
 h.state('verified')
 assert.deepEqual([...h.timers.keys()],[initial])
 assert.equal(h.events.size,0)
 runMedia.click()
 assert.equal(h.events.size,2)
 h.state('failed')
 assert.equal(h.events.size,0)
 assert.deepEqual(runMedia.querySelector('.tubeField').children,[])
 assert.equal(h.timers.size,1)
})

test('A slow, soft crest begins exactly at every arc tip and traverses each masked electrode',()=>{
 const h=studio()
 h.ui.runMedia.click()
 const [arc,pulse]=h.events
 const joints=arc.el.children.filter(n=>n.tag==='circle').map(n=>[n.attributes.cx,n.attributes.cy])
 const centers=[],masks=new Set(),wires=[]
 for(const wave of pulse.el.children){
  const [defs,light]=wave.children,[mask,...gradients]=defs.children
  assert.equal(mask.tag,'mask')
  assert.equal(mask.attributes['mask-type'],'alpha')
  assert.equal(light.attributes.mask,'url(#'+mask.attributes.id+')')
  masks.add(mask.attributes.id)
  wires.push(mask.children[0].children[0].attributes.href)
  for(const g of gradients){
   centers.push([g.attributes.cx,g.attributes.cy])
   assert(g.attributes.r>=12)
   const stops=g.children
   assert.equal(stops[0].attributes['stop-opacity'],'0')
   assert.equal(stops.at(-1).attributes['stop-opacity'],'0')
   let previous=1
   for(const s of stops){
    const t=s.children[0].attributes
    assert.equal(t.dur,pulse.duration+'ms')
    assert.equal(t.attributeName,'offset')
    const [first,begin,end,last]=t.keyTimes.split(';').map(Number)
    assert(first===0&&last===1&&begin>0&&begin<end&&end<1&&begin<previous)
    assert.equal(t.values,'0;0;1;1')
    previous=begin
   }
  }
 }
 assert.equal(masks.size,3)
 assert.deepEqual(wires,['#tubeSignal','#tubeAtom','#tubeEye'])
 assert.deepEqual(centers,joints)
 arc.finish()
 h.motion(false)
 assert.equal(h.events.size+h.timers.size,0)
 assert.equal(pulse.el.parentElement,null)
})

test('Digit pulses follow live wire IDs instead of freezing the time when the arc struck',()=>{
 const h=studio(),{time}=h.ui
 time.parentElement.click()
 const [arc,pulse]=h.events
 const paths=pulse.el.children.map(n=>n.children[0].children[0].children[0].children[0])
 const ids=paths.map(n=>n.attributes.href)
 assert.equal(new Set(ids).size,2)
 h.update(time,'52:41.73')
 const digits=time.parentElement.querySelector('.wireDial').querySelectorAll('.wireNumber')
 for(const ref of ids)assert(digits.some(d=>'#'+d.querySelector('.tubeHot').id===ref))
 arc.finish();pulse.finish()
})

test('Tapping glass gives one local arc without chatter or changing the media status',()=>{
 const h=studio(),{time,runMedia}=h.ui
 const dial=time.parentElement
 for(const [trigger,at] of [[runMedia,runMedia],[dial,dial.querySelector('.wireDial')]]){
  trigger.click();trigger.click()
  assert.equal(h.events.size,2)
  const [spark]=h.events
  assert.equal(spark.el.parentElement,at.querySelector('.tubeField'))
  assert.equal(runMedia.dataset.state,'verified')
  assert.equal(h.timers.size,1)
  assert([...h.timers.values()][0].ms>=36000)
  h.motion(false);trigger.click()
  assert.equal(h.events.size+h.timers.size,0)
  h.motion(true)
 }
 h.state('failed');runMedia.click()
 assert.equal(h.events.size,0)
})
