let analyser:AnalyserNode,context:AudioContext, bus:GainNode, node:AudioBufferSourceNode|null=null
let playing=false, audition:any=null, story:any=null, started=0,offset=0,lastSourcePos=0
let segment=[0,4],lastFrame=0, sourceWasPlaying=false,flight:Animation|null=null
let audioCache=new WeakMap()
function audio(){
 if(!context){
  context=new AudioContext({latencyHint:'interactive'})
  bus=context.createGain();analyser=context.createAnalyser();analyser.fftSize=512;toneNodes=createToneChain(context,bus,p.tone);toneNodes[1].connect(analyser);analyser.connect(context.destination);bus.gain.value=muted?0:volume
 }
 if(context.state==='suspended'||context.state==='interrupted')context.resume()
 return context
}
function hushNode(){
 if(node){node.onended=null;try{node.stop()}catch{};node.disconnect();node=null}
}
function emit(signal:any,from=0,until=(Array.isArray(signal)?signal[0].length:signal.length)/44100,loopFrom=-1,onend?:()=>void,speed=1){
 const ctx=audio()
 hushNode()
 let buffer=audioCache.get(signal)
 if(!buffer){
   const channels=Array.isArray(signal)?signal:[signal]
   buffer=ctx.createBuffer(channels.length,Math.max(1,channels[0].length),44100)
   channels.forEach((a,i)=>buffer.copyToChannel(a,i));audioCache.set(signal,buffer)
 }
 const n=ctx.createBufferSource();n.buffer=buffer;n.playbackRate.value=speed;n.connect(bus);node=n
 n.onended=()=>{
   if(node!==n)return
   n.disconnect();node=null
   onend?.()
 }
 started=ctx.currentTime;offset=from
 if(loopFrom>=0){n.loop=true;n.loopStart=loopFrom;n.loopEnd=until;n.start(started,from)}
 else n.start(started,from,Math.max(.0001,until-from))
}
function currentTime(){
 if(!playing)return pos
 const v=context.currentTime-started+offset
 if(v>=segment[1]&&looping)return segment[0]+(v-segment[0])%(segment[1]-segment[0])
 return Math.min(segment[1],v)
}
function stopMain(){
 if(typeof stopPadVoices==='function')stopPadVoices()
 if(playing){pos=currentTime();playing=false}
 hushNode()
}
function silence(){
 if(typeof phono!=='undefined')phono.stop()
 if(typeof silenceRack==='function')silenceRack()
 stopPads()
 stopMain();audition=null;story=null;killFlight();sourceWasPlaying=false;clearHighlights()
}
function startMain(t=pos){
 if(busy||!secs(p.target))return
 if(mode!=='rebuild'&&typeof phono!=='undefined')phono.stop()
 if(typeof stopSniff==='function')stopSniff()
 if(typeof stopPattern==='function')stopPattern()
 if(mode==='rebuild'&&!p.clips.length&&!(p.groove?.enabled&&groove.hasSequence(p.groove))){
   stopMain();modes();notify('Place a chop or layer a pattern to hear the mix.');return
 }
 const signal=mode==='source'?sourceAsset.pcm:mode==='target'?p.target.pcm:typeof stereoMix==='function'?stereoMix():mix()
 const n=(Array.isArray(signal)?signal[0].length:signal.length)/44100
 // A short Arrange selection should never limit the full song in Sniff.
 const song=mode==='target'&&page==='rack'&&device==='sniff'
 segment=song?[0,n]:mode==='source'?[sourceStart,sourceEnd]:[region()[0],Math.min(n,region()[1])]
 if(segment[0]>=segment[1])segment=[0,n]
 if(t>=segment[1]-.0001||t<segment[0])t=segment[0]
 pos=t;playing=true
 emit(signal,t,segment[1],looping?segment[0]:-1,()=>{playing=false;pos=segment[0];modes();updateCursors()})
 modes()
}
function togglePlay(){
 if(story)return pauseStory()
 if(audition)return stopPreview()
 if(!p.target.pcm.length&&!busy){
   if(typeof launchCycle==='function'&&groove.hasSequence(p.groove))return launchCycle()
   if(typeof chooseStudioTrack==='function')return chooseStudioTrack('song')
   return
 }
 if(playing)stopMain();else startMain()
 modes();updateCursors()
}
function changeMode(m,playNow=false){
 if(story)exitStory(false)
 let was=playing
 if(audition){was=audition.resume;stopPreview(false)}
 stopMain()
 if(m!==mode){
   if(m==='source'){lastSourcePos=pos;pos=sourceStart}
   else if(mode==='source')pos=lastSourcePos
   mode=m
 }
 if(playNow||was)startMain(pos)
 render()
}
function seek(t){
 if(story)return jumpStory(clamp(Math.floor(story.list.length*t/projectEnd()),0,story.list.length-1))
 if(audition)stopPreview(false)
 if(mode==='source')changeMode('target')
 pos=clamp(t,0,projectEnd())
 if(playing)startMain(pos)
 updateCursors()
}
function stopPreview(resume=true){
 if(!audition)return
 const play=audition.resume
 if(audition.labRef&&typeof saveLabCursor==='function')saveLabCursor()
 hushNode();audition=null
 if(play&&resume)startMain()
 modes();updateCursors()
}
function preview(c,kind='clip',s=getSlice(c?.slice)){
 if(!s)return
 if(typeof phono!=='undefined')phono.stop()
 if(story)exitStory(false)
 const resume=audition?audition.resume:playing
 stopMain()
 const queue=kind==='compare'?['target','raw','clip']:[kind]
 function run(){
   const step=queue.shift()
   if(!step)return stopPreview()
   const sig=step==='raw'?cutAudio(s):step==='clip'?rendered(c):p.target.pcm.slice(frame(c.at),frame(c.at+duration(c)))
   audition={resume,c,step,s}
   if(kind==='compare')notify(({raw:'Original source',target:'Target',clip:'Rebuilt chop'})[step]+' · '+s.id,Math.max(550,sig.length/44.1))
   emit(sig,0,undefined,-1,run)
 }
 run();modes()
}
function clearHighlights(){
 $$('[data-clip].sounding,[data-cut].sounding').forEach(el=>el.classList.remove('sounding'))
 lastActive=''
}
function markActive(c,sid){
 const key=(c?.id||'')+'-'+(sid||'')
 if(key===lastActive)return
 clearHighlights();lastActive=key
 if(c)document.querySelector('[data-clip="'+c.id+'"]')?.classList.add('sounding')
 if(sid)document.querySelector('[data-cut="'+sid+'"]')?.classList.add('sounding')
}
function sourcePosition(c:Chop,t:number){
 const s=getSlice(c.slice),dt=(t-c.at)*c.rate
 return c.reverse?s.end-(c.trimEnd||0)-dt:s.start+(c.trimStart||0)+dt
}
function updateCursors(){
 if(!p.target.pcm.length)return
 let t=currentTime(),srcTime=-1,c=null,sid='',clock=t
 let transportActive=playing||audition||story
 if(story||audition){
   const pr=story||audition
   const dt=story?storyElapsed():context.currentTime-started
   if(flight&&story)flight.currentTime=1000*dt
   if(story?.step==='intro'&&!reduced.matches){
     for(const el of $$('[data-cut]'))el.classList.toggle('uncut',getSlice(el.dataset.cut).start>sourceStart+dt+.01)
   }
   c=story?pr.list[pr.index]:pr.c
   const s=story?getSlice(c?.slice):pr.s
   if(pr.step==='whole'){
     t=pr.wholeStart+dt;c=clipAt(t,pr.proposal||pr.list)
     if(c){sid=c.slice;srcTime=sourcePosition(c,t)}
   }else if(pr.step==='intro'||pr.step==='raw'){
     srcTime=pr.step==='intro'?sourceStart+dt:Math.min(s.end,s.start+dt)
     sid=pr.step==='intro'?p.slices.find(k=>k.asset===sourceAsset.id&&k.start<=srcTime&&k.end>srcTime)?.id:s.id
     t=pr.step==='intro'?-1:c?.at??-1;c=null
   }else{
     t=c.at+Math.min(dt,duration(c));sid=c.slice
     srcTime=sourcePosition(c,t)
   }
   clock=pr.labRef?srcTime:pr.step==='intro'||pr.step==='raw'?Math.max(0,srcTime-sourceStart):Math.max(0,t)
 }else if(mode==='source'){
   srcTime=t;clock=t-sourceStart;t=-1
   sid=p.slices.find(s=>s.asset===sourceAsset.id&&s.start<=srcTime&&s.end>srcTime)?.id
 }else if(playing){
   c=clipAt(t,mode==='target'&&!dirty?p.baseline:p.clips)
   if(c){sid=c.slice;srcTime=sourcePosition(c,t)}
 }
 const activeCut=transportActive&&sid&&getSlice(sid)
 if(activeCut&&activeCut.asset!==sourceAsset?.id)sourceView(activeCut.asset,true)
 if(zoom>1&&transportActive&&t>=0&&(xAt(t)<0||xAt(t)>1)){
   viewStart=clamp(t-.1*viewWidth(),0,projectEnd()-viewWidth());layoutTracks()
 }
 if(zoom>1&&transportActive&&srcTime>=sourceStart&&srcTime<=sourceEnd&&(srcTime<sourceAxis.lo||srcTime>sourceAxis.hi)){
   moveSource(srcTime,c?.reverse ? .9 : .1)
   sourceView(sourceAsset.id,true)
 }
 const needle=$('cursor'),src=$('srcCursor')
 needle.hidden=t<0||xAt(t)<0||xAt(t)>1
 src.hidden=srcTime<sourceAxis.lo||srcTime>sourceAxis.hi
 if(!needle.hidden)needle.style.left=($('target').offsetLeft+xAt(t)*$('target').offsetWidth)+'px'
 if(!src.hidden)src.style.left=($('source').offsetLeft+(srcTime-sourceAxis.lo)/sourceAxis.width*$('source').offsetWidth)+'px'
 $('time').textContent=timecode(Math.max(0,clock))
 if(transportActive)markActive(c,sid);else clearHighlights()
 if(typeof traceHead==='function')traceHead(t,srcTime,c,sid)
}
function paint(now){
 if(now-lastFrame>14){animateHardware();if(typeof tickStudioMonitor==="function")tickStudioMonitor(now);tickTrace(now);if(typeof tickRack==="function")tickRack(now);if(playing||audition||story)updateCursors();lastFrame=now}
 requestAnimationFrame(paint)
}
function killFlight(){
 flight?.cancel();flight=null
 $$('.flying').forEach(b=>b.remove())
}
function launch(c){
 if(document.body.classList.contains("mapMode"))return
 killFlight()
 const from=document.querySelector('[data-cut="'+c.slice+'"]') as HTMLElement
 if(!from||!from.offsetWidth||reduced.matches)return
 const r=from.getBoundingClientRect(),to=$('rebuild').getBoundingClientRect()
 const ghost=from.cloneNode(true) as HTMLElement
 ghost.removeAttribute('data-cut');ghost.className='piece cut flying'
 const dx=to.left+xAt(c.at)*to.width-r.left,dy=to.top+7-r.top
 const sx=duration(c)/viewWidth()*to.width/r.width
 ghost.style.cssText='--c:'+colorOf(c.slice)+';width:'+r.width+'px;height:'+r.height+'px;left:'+r.left+'px;top:'+r.top+'px;'
 document.body.appendChild(ghost)
 const src=from.querySelector('canvas'),dest=ghost.querySelector('canvas')
 dest.width=src.width;dest.height=src.height;dest.getContext('2d').drawImage(src,0,0)
 const ms=story.span*1000
 flight=ghost.animate([
  {transform:'translate(0,0)',opacity:1},
  {transform:'translate('+dx*.24+'px,'+dy*.15+'px) scale(1.04) rotate(-2deg)',offset:.3},
  {transform:'translate('+(dx+(c.reverse?to.width*duration(c)/viewWidth():0))+'px,'+dy+'px) scaleX('+(c.reverse?-sx:sx)+')',opacity:.98}
 ],{duration:ms,easing:'cubic-bezier(.27,.05,.3,1)',fill:'both'});flight.pause()
}
function showStory(){
 const st=story,c=st.list[st.index]
 const instructions={intro:'Hear the original phrase',target:'Hear it in the song',raw:'Hear the source cut',clip:(c.reverse?'Reverse':c.rate!==1?'Play at '+c.rate+'×':c.pitch?'Retune':'Place')+' · '+timecode(c.at),whole:'Hear the rebuilt loop'}
 const count=st.step==='intro'||st.step==='whole'?'':'<small class="storyCount">'+(st.index+1)+' / '+st.list.length+'</small>'
 $('inspector').style.setProperty('--c',colorOf(c.slice))
 $('inspector').innerHTML=`<div class="story row"><div class="bigletter">${st.step==='intro'||st.step==='whole'?svg('AudioLines',24):c.slice}</div><strong>${instructions[st.step]}</strong>${count}<div class="spacer"></div>${btn('pauseStory',st.paused?'Play':'Pause',st.paused?'Resume':'Pause','btn compact')}${btn('accumulate','Layers','Hear so far','btn compact','Preview chops placed so far',!st.landed)}</div>`
}
function watch(){
 if(document.body.classList.contains('galleryMode')||document.body.classList.contains('rackMode'))traceControl("map")
 if(story)return exitStory(false)
 if(!p.events.length)return
 if(soloView)leaveSolo();if($('sampler').hidden||$('arrangement').hidden)tileDesk(true)
 silence();audio();zoom=1;viewStart=0
 const list=p.events.map(id=>p.baseline.find(k=>k.id===id)).filter(Boolean)
 const s=getSlice(list[0].slice)
 sourceView(s.asset,true)
 story={list,index:0,landed:0,paused:false,speed:1,saved:{mode,pos},step:'intro',from:0}
 storyPart(sourceEnd-sourceStart<=5?'intro':'target')
}
function storyElapsed(){
 return story.paused?story.from:story.from+Math.max(0,(context.currentTime-started)*story.speed)
}
function storyPart(step){
 const st=story,c=st.list[st.index],s=getSlice(c.slice)
 st.step=step;st.from=0;st.paused=false;killFlight();started=context.currentTime
 if(step==='whole'){
   st.landed=st.list.length
   st.wholeStart=Math.max(0,st.list[0].at-beat()*.1)
   const final=st.proposal||st.list
   if(st.proposal)st.wholeStart=Math.max(0,st.list[0].at-1)
   st.signal=renderMix(assets(),p.slices,final,st.wholeStart,Math.min(st.wholeStart+30,Math.max(projectEnd(),lengthOf(final))))
 }else if(step==='intro')st.signal=sourceAsset.pcm.subarray(frame(sourceStart),frame(sourceEnd))
 else if(step==='target')st.signal=p.target.pcm.subarray(frame(c.at),frame(c.at+duration(c)))
 else if(step==='raw')st.signal=cutAudio(s)
 else {st.landed=st.index+1;st.signal=rendered(c)}
 st.span=Math.max(step==='whole'?0:step==='raw'?.77:.46,st.signal.length/44100)
 if(st.signal.length<frame(st.span)){
  const extended=new Float32Array(frame(st.span));extended.set(st.signal);st.signal=extended
 }
 mode=step==='intro'||step==='raw'?'source':step==='target'?'target':'rebuild'
 render();runStoryAudio()
 if(step==='raw')launch(c)
}
function runStoryAudio(){
 emit(story.signal,story.from,story.span,-1,()=>{
   if(!story)return
   if(story.step==='intro')storyPart('target')
   else if(story.step==='target')storyPart('raw')
   else if(story.step==='raw')storyPart('clip')
   else if(story.step==='whole')exitStory(false,true)
   else if(story.index+1>=story.list.length)storyPart('whole')
   else {story.index++;storyPart('target')}
 },story.speed)
}
function pauseStory(){
 if(!story)return
 if(story.paused){story.paused=false;runStoryAudio()}
 else{story.from=Math.min(story.span-.0001,storyElapsed());story.paused=true;hushNode();flight?.pause()}
 showStory();modes();if(typeof renderTrace==="function")renderTrace()
}
function jumpStory(i){
 if(!story)return
 const paused=story.paused
 story.index=clamp(i,0,story.list.length-1);story.landed=story.index;storyPart('target')
 if(paused)pauseStory()
}
function exitStory(play=false,done=false){
 if(!story)return
 const prev=story.saved;const edited=!!story.proposal
 silence();mode=done||play?'rebuild':prev.mode;pos=done||play?region()[0]:prev.pos
 render();if(edited)reviewMenu();else if(play)startMain()
}
function hearSoFar(){
 if(!story?.landed)return
 if(!story.paused)pauseStory()
 const tracks=story.list.slice(0,story.landed)
 const end=Math.max(...tracks.map(c=>c.at+duration(c)))
 const pcm=renderMix(assets(),p.slices,tracks,tracks[0].at,end)
 emit(pcm,0,undefined,-1,()=>{if(story?.paused)pauseStory()})
 notify('Hearing the first '+tracks.length+' chops')
}
