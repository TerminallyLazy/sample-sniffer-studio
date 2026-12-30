// An aligned, seven-channel meter bridge. The readout is gain, not a
// second signal meter. The two vertical strips beside each fader are peaks.
function channelScreen(key:string,i:number){
 const tint=['#f2f2e8','#8dd1ff','#ffbe66','#ff637a','#80acff','#48edb7','#dda5ff'][i]
 return `<div class="mixPanel" id="mixPanel-${key}" style="--channel:${tint}">
 <b>${busTitle[key]}</b>
 <div class="panTrack" aria-hidden="true"><i></i></div>
 <span></span></div>`
}
function mixerValue(g,key,s){
 const c=g.channels[key]
 const pan=c.auto.pan[s]??c.pan,level=c.auto.level[s]??c.level
 const muted=c.mute||!c.solo&&Object.values(g.channels).some((b:any)=>b.solo)
 const fixed=level===0?'−∞':(level>1?'+':'')+monitorDb(level)
 const gain=muted?c.mute?'MUTE':'CUT':fixed+' dB'
 return {gain,pan,muted,auto:c.auto.pan[s]!=null||c.auto.level[s]!=null}
}
function updateMixerScreen(t:number|null){
 for(const key of groove.channels){
  const item=$('mixPanel-'+key)
  if(!item)continue
  const s=t==null?-1:fxPlaybackStep(t,!!cycleSource,p,key)
  const v=mixerValue(p.groove,key,s)
  const stamp=v.pan+' '+v.gain+' '+v.auto
  if(item.dataset.signal===stamp)continue
  item.dataset.signal=stamp
  item.classList.toggle('automated',v.auto)
  item.classList.toggle('quietBus',v.muted)
  item.style.setProperty('--lr',pct((v.pan+1)/2))
  item.querySelector('span').textContent=v.gain
  item.title=busTitle[key]+' · '+v.gain+' · '+(v.pan===0?'Center':Math.round(Math.abs(v.pan*100))+'% '+(v.pan<0?'left':'right'))+(v.auto?' · step automation':'')
 }
}
function mixerGuide(){
 openDialog('Reading the mixer',`<div class="teGuide">
 <p>The dot shows pan. Center balances both sides. At 0 dB, the fader preserves the input level.</p>
 <p>The bars show left and right peaks. Red means the channel exceeds full scale before mixing.</p>
 <p><b>M</b> mutes, <b>S</b> solos and <b>CUT</b> means another channel is soloed. A diamond marks automated level or pan.</p>
 <p><b>Monitor</b> checks the output after master volume and EQ. Song bypasses this mixer.</p></div>`)
}
