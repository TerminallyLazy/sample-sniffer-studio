// One physical revolution at 33⅓ rpm contains 1.8 seconds of a record.
// This engine is shared by the audio thread, legacy callback and offline tests.
// It never modifies, reverses or detaches a project buffer.
function vinylEngine(outputRate,report){
 const hz=44100,step=hz/outputRate,limit=10
 const bound=(n,min,max)=>Math.max(min,Math.min(n,max))
 let left=null,right=null,end=0,head=0,v=0,speed=1,power=false,hand=false,alive=true
 let finger=0,goal=0,pickup=0,travel=0,remaining=0,letGo=false,since=0,send=true,serial=0
 // Pointer samples arrive on the UI clock, usually between render quanta.
 // Keep fractional blocks of motion across messages. Replacing the current
 // ramp on every event introduces very audible flutter even on a steady drag.
 const points=new Float64Array(24),spans=new Uint32Array(24)
 let first=0,waiting=0,buffered=0,waypoint=0,residual=0,quantum=128
 let jump=-1,gain=0,braking=false,oldL=0,oldR=0,outL=0,outR=0,edgeGain=0
 const drag=1-Math.exp(-1/(outputRate*.00155)),drive=1-Math.exp(-1/(outputRate*.022))
 const brake=1-Math.exp(-1/(outputRate*.012)),dc=Math.exp(-2*Math.PI*14/outputRate)
 const fade=1/(.0025*outputRate)
 // Windowed sinc. Widen the low-pass kernel as the hand moves faster,
 // so reversing direction and backspins don't alias high partials into the bass.
 const resolution=1024,wing=10,table=new Float32Array(wing*resolution+2)
 table[0]=1
 for(let i=1;i<wing*resolution;i++){
  const a=Math.PI*i/resolution
  table[i]=Math.sin(a)/a*(.42+.5*Math.cos(a/wing)+.08*Math.cos(2*a/wing))
 }
 function here(f){return bound(f,0,end)}
 function hold(at){
  goal=finger=pickup=at
  first=waiting=buffered=remaining=residual=0
 }
 function needle(at){
  head=at;jump=-1;braking=false;oldL=oldR=outL=outR=0
 }
 function command(m){
  if(m.type==='close'){left=right=null;alive=false;return}
  if(m.type==='load'){
   left=m.channels[0];right=m.channels[1]||left;end=left.length
   hand=power=letGo=false;v=gain=0;needle(0);hold(0)
  }
  if(!end||!alive)return
  send=true
  serial=m.serial??serial
  switch(m.type){
   case 'speed':if(Number.isFinite(m.rate))speed=bound(m.rate,.5,2);break
   case 'play':
    if(head>=end-1&&jump<0){needle(0);hold(0);v=gain=0}
    power=true;break
   case 'pause':power=false;break
   case 'stop':
    hand=power=letGo=false;v=0;hold(head);braking=gain>0
    break
   case 'seek':{
    if(!Number.isFinite(m.seconds))break
    const at=here(m.seconds*hz)
    hold(at)
    if(gain>.001)jump=at
    else needle(at)
    break
   }
   case 'down':
    // If the user grabs the disc during a needle drop, finish fading out
    // the old spot and queue the gesture relative to the new one.
    hold(jump>=0?jump:head);hand=true;letGo=false;v=0;braking=gain>0
    break
   case 'turn':{
    if(!hand||!Number.isFinite(m.delta))break
    goal=here(goal+m.delta*hz)
    // Never replay a long backlog after the browser stalls. Compress a
    // burst into the latest absolute cue rather than lose the distance.
    if(waiting===points.length||buffered>outputRate*.042){
     first=waiting=buffered=remaining=residual=0
    }
    // One output quantum absorbs pointer delivery jitter. Carry the rounding
    // error forward for gestures such as 120 Hz on a 44.1 kHz interface.
    if(!buffered&&!v){remaining=buffered=quantum;waypoint=finger;travel=0}
    const slot=(first+waiting++)%points.length
    points[slot]=goal
    const frames=bound(m.dt||.012,.0005,.032)*outputRate+residual
    spans[slot]=Math.round(frames)
    residual=frames-spans[slot]
    buffered+=spans[slot]
    break
   }
   case 'up':if(hand)letGo=true;break
  }
 }
 function render(a,b){
  if(!alive)return false
  quantum=Math.min(256,a.length)
  if(!left||(!send&&!power&&!hand&&v===0&&gain===0&&jump<0)){
   a.fill(0);b.fill(0);return true
  }
  for(let i=0;i<a.length;i++){
   if(hand&&jump<0){
    if(!remaining&&waiting){
     remaining=spans[first];waypoint=points[first]
     travel=(waypoint-finger)/remaining
     first=(first+1)%points.length;waiting--
    }
    if(remaining){buffered--;finger=--remaining?finger+travel:waypoint}
    // A pair of overdamped smoothing stages glides reversals through zero
    // and comes to rest without a spurious reverse chirp at the cue.
    pickup+=(finger-pickup)*drag
    v=bound((pickup-head)*drag/step,-limit,limit)
    if(!buffered&&Math.abs(goal-head)<.1&&Math.abs(v)<.0005){head=pickup=goal;v=0}
    if(letGo&&!buffered&&(power||Math.abs(goal-head)<.3)){
     hand=letGo=false
     if(!power){head=goal;v=0}
    }
   }else if(!hand){
    v+=((power?speed:0)-v)*(power?drive:brake)
    if(Math.abs(v-(power?speed:0))<.0001)v=power?speed:0
   }
   const edge=Math.min(head,end-head)
   const target=braking||jump>=0||!edge?0:Math.min(1,Math.abs(v)*18)
   gain+=bound(target-gain,-fade,fade)
   if(!gain)braking=false
   if(jump>=0&&gain<.000001){needle(jump);gain=0;a[i]=b[i]=0;continue}
   if(gain>0&&v&&!braking){
    const inc=Math.abs(v*step),cut=1/(1+1.08*Math.max(0,inc-1))
    const radius=wing/cut
    const start=Math.max(0,Math.ceil(head-radius)),last=Math.min(end-1,Math.floor(head+radius))
    let l=0,r=0,weight=0
    for(let k=start;k<=last;k++){
     const x=Math.abs(k-head)*cut*resolution,j=x|0
     const w=table[j]+(table[j+1]-table[j])*(x-j)
     l+=left[k]*w;r+=right[k]*w;weight+=w
    }
    if(weight>.01){l/=weight;r/=weight}
    // Remove the quasi-DC component when holding the needle over a single value.
    outL=l-oldL+dc*outL;outR=r-oldR+dc*outR;oldL=l;oldR=r
    // Fade in output time even when a fast swipe reaches the lead-out.
    edgeGain=Math.min(1,edge/(hz*.002*Math.max(1,Math.abs(v))))
    const level=gain*edgeGain
    a[i]=outL*level;b[i]=outR*level
   }else if(gain>0){
    // When grabbed, decay the last filtered sample. Reading the raw value
    // at zero speed would bypass anti-aliasing for an instant and pop.
    outL*=dc;outR*=dc
    a[i]=outL*gain*edgeGain;b[i]=outR*gain*edgeGain
   }else{a[i]=b[i]=oldL=oldR=outL=outR=0}
   const next=head+v*step
   head=here(next)
   if(next>=end&&v>0&&!hand&&jump<0){power=false;v=0;send=true}
   if(next<0&&v<0)v=0
  }
  since+=a.length
  const idle=!power&&!hand&&!v&&!gain&&jump<0
  if(send||idle||since>=outputRate/100){
   report({seconds:head/hz,rate:v,power,hand,idle,serial})
   send=false;since=0
  }
  return true
 }
 return {command,render}
}

// The centre label has no well-defined tangent. There, use the horizontal
// movement of the hand. Elsewhere, unwrap angles so the seam is inaudible.
function turnDistance(ax,ay,bx,by){
 const dx=bx-ax,dy=by-ay
 const t=Math.min(1,Math.max(0,-(ax*dx+ay*dy)/(dx*dx+dy*dy||1)))
 // A fast pointer can cross the centre between two samples without either
 // endpoint touching it. Treat that as a jog, not a random half-turn.
 if(Math.hypot(ax+t*dx,ay+t*dy)<.21)return dx*1.8/(Math.PI*1.55)
 const radians=Math.atan2(ax*by-ay*bx,ax*bx+ay*by)
 return radians*1.8/(2*Math.PI)
}
