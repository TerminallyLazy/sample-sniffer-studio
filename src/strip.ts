// The floating transport uses the same voices, cut edits and output bus as the desk.
const tsStrip = (() => {
  const root=$('traceStrip')
  const find=(selector:string)=>root.querySelector(selector)
  const padCount=4
  const controls=['pitch','rate','gain']
  const meter=$('gauge').firstElementChild.cloneNode(true)
  const needle=meter.querySelector('#pointer')
  needle.removeAttribute('id')
  const ticks=Array.from({length:31},(_,n)=>{
    const y=n%5?8.1:3
    return '<path transform="rotate('+(n-15)*9+' 50 50)" d="M50 '+y+'V12" stroke-width="'+(n%5?1.25:2.25)+'"/>'
  }).join('')
  root.innerHTML=`<div class="ss-face" role="group" aria-label="Chop controls">
    <i class="ss-bolt"></i><i class="ss-bolt"></i><i class="ss-bolt"></i><i class="ss-bolt"></i>
    <div class="ss-bank">
      <div class="ss-pads">${Array.from({length:padCount},()=>'<button class="ss-pad"><span></span></button>').join('')}</div>
      <div class="ss-bank-nav" hidden><button aria-label="Previous pad bank">${svg('ChevronLeft',14)}</button><span></span><button aria-label="Next pad bank">${svg('ChevronRight',14)}</button></div>
    </div>
    <button class="ss-scope" data-act="detail" title="Trim, compare and review this chop">
      <span class="ss-data"><b></b><span></span></span>
      <span class="ss-signal"><canvas></canvas><i hidden></i></span>
    </button>
    <div class="ss-dials">${controls.map(key=>{
      const [name,min,max,step]=knobDefs[key]
      return `<label class="ss-dial" title="${name} · Drag to adjust, double-click to reset">
        <span>${name}</span>
        <span class="ss-cap"><svg viewBox="0 0 100 100" fill="none" stroke="currentColor" aria-hidden="true">${ticks}</svg><i></i></span>
        <output></output>
        <input type="range" aria-label="Chop ${name.toLowerCase()}" min="${min}" max="${max}" step="${step}">
      </label>`
    }).join('')}</div>
    <div class="ss-buttons">
      <button data-act="reverse" class="ss-switch" title="Reverse this chop (R)">${svg('FlipHorizontal2',16)}<span>Reverse</span></button>
      <button data-act="compare" class="ss-switch" title="Hear target, source and rebuilt chop">${svg('Headphones',16)}<span>Compare</span></button>
    </div>
    <button class="ss-vu" data-act="muteMaster" title="Mute monitor" aria-label="Mute monitor"><span></span></button>
    <label class="ss-fade" title="Monitor volume"><i></i><input type="range" min="0" max="1" step=".01" value=".78" aria-label="Monitor level"></label>
  </div>`
  const pads=Array.from(root.querySelectorAll('.ss-pad')) as HTMLButtonElement[]
  const nav=find('.ss-bank-nav'),scope=find('.ss-scope'),wave=find('canvas')
  const bar=find('.ss-signal i'),level=find('.ss-fade input'),vu=find('.ss-vu')
  const reverse=find('[data-act=reverse]'),compare=find('[data-act=compare]')
  const dials=Array.from(root.querySelectorAll('.ss-dial')) as HTMLLabelElement[]
  vu.firstElementChild.append(meter)
  let page=0,clip=null,project=null,start=-1,span=0,flash='',lastMix='',active=false
  function drawPads() {
    const total=Math.ceil(p.slices.length/padCount)
    page=clamp(page,0,Math.max(0,total-1))
    nav.hidden=total<2
    nav.querySelector('span').textContent='BANK '+(page+1)+' / '+total
    for(let i=0;i<padCount;i++){
      const pad=pads[i],s=p.slices[page*padCount+i]
      pad.disabled=!s||!!story||busy
      pad.firstElementChild.textContent=s?.id||''
      pad.style.setProperty('--gel',s?colorOf(s.id):'#59616c')
      pad.title=s?'Play '+s.id+' · Pad '+(page*padCount+i+1):'Empty pad'
      pad.setAttribute('aria-label',pad.title)
      pad.setAttribute('aria-pressed',String(!!s&&s.id===clip?.slice))
    }
  }
  nav.firstElementChild.onclick=()=>{page--;drawPads()}
  nav.lastElementChild.onclick=()=>{page++;drawPads()}
  pads.forEach((button,i)=>{
    function strike(){
      const slice=p.slices[page*padCount+i]
      if(!slice||story||busy)return
      hitPad(slice)
      start=performance.now()
      flash=slice.id
      span=1000*(getSel()?.slice===slice.id?duration(getSel()):slice.end-slice.start)
      tick()
    }
    button.onpointerdown=e=>{if(e.button===0){e.preventDefault();strike()}}
    button.onclick=e=>{if(e.detail===0)strike()}
  })
  function setValue(d,key,v) {
    const [,min,max]=knobDefs[key]
    const value=clamp(+v.toFixed(3),min,max),text=knobLabel(key,value)
    d.style.setProperty('--pointer',(270*(value-min)/(max-min)-135)+'deg')
    d.querySelector('output').textContent=text
    const input=d.querySelector('input')
    input.value=value
    input.setAttribute('aria-valuetext',text)
  }
  dials.forEach((d,i)=>{
    const key=controls[i],input=d.querySelector('input')
    const [,min,max,step]=knobDefs[key]
    const apply=n=>{if(!busy&&!story&&getSel())setDial(key,n)}
    input.oninput=()=>setValue(d,key,+input.value)
    input.onchange=()=>apply(+input.value)
    d.ondblclick=()=>apply(key==='rate'?1:0)
    d.onpointerdown=e=>{
      if(e.button!==0||input.disabled)return
      e.preventDefault()
      const v=+input.value,old=getSel()
      d.setPointerCapture(e.pointerId)
      d.onpointermove=ev=>{
        const offset=ev.clientX-e.clientX+e.clientY-ev.clientY
        const delta=Math.round(offset*(max-min)/(ev.shiftKey?560:150)/step)
        setValue(d,key,v+delta*step)
      }
      function end(commit){
        d.onpointermove=d.onlostpointercapture=d.onpointerup=d.onpointercancel=null
        if(commit&&old===getSel()&&+input.value!==v)apply(+input.value)
        else refresh()
      }
      d.onpointercancel=d.onlostpointercapture=()=>end(false)
      d.onpointerup=()=>end(true)
    }
  })
  level.oninput=()=>{
    volume=+level.value
    muted=false
    if(bus)bus.gain.value=volume
    modes();tick()
  }
  function drawWave(){
    if(!wave.offsetWidth)return
    if(!clip){wave.width=1;return}
    const signal=rendered(clip)
    waveform(wave,signal,colorOf(clip.slice),0,signal.length,1.42)
  }
  function refresh(){
    const c=(story?story.list[story.index]:getSel())||null
    if(c?.slice!==clip?.slice||project!==p){
      page=Math.floor(p.slices.findIndex(s=>s.id===c?.slice)/padCount)
      start=-1
    }
    project=p;clip=c
    const off=!!story||!c||busy
    drawPads()
    scope.disabled=reverse.disabled=compare.disabled=off
    reverse.setAttribute('aria-pressed',String(!!c?.reverse))
    scope.style.setProperty('--phosphor',c?colorOf(c.slice):'#c7e3f8')
    scope.querySelector('b').textContent=c?'CHOP '+c.slice:'NO CHOP'
    scope.querySelector('.ss-data span').textContent=c?Math.round(duration(c)*1000)+' ms':''
    drawWave()
    dials.forEach((d,i)=>{
      d.querySelector('input').disabled=off
      const k=controls[i]
      setValue(d,k,c?(k==='gain'?db(c.gain):c[k]):k==='rate'?1:0)
    })
    tick()
  }
  function tick(){
    const reading=$('pointer').getAttribute('transform')
    if(needle.getAttribute('transform')!==reading)needle.setAttribute('transform',reading)
    const mix=volume+'/'+muted
    if(lastMix!==mix){
      lastMix=mix
      level.value=volume;level.parentNode.style.setProperty('--ss-vol',volume)
      const db=volume?(20*Math.log10(volume)).toFixed(1)+' dB':'−∞ dB'
      level.setAttribute('aria-valuetext',db)
      level.parentNode.title='Monitor volume · '+db
      vu.title=muted?'Unmute monitor':'Mute monitor'
      vu.setAttribute('aria-pressed',String(muted))
    }
    const now=performance.now(),voice=start>=0&&now-start<Math.max(135,span)
    const running=playing||!!story||!!audition||voice
    if(!running&&!active)return
    active=running
    const clipTime=playing&&mode!=='source'?currentTime():-1
    const live=clipTime>=0?clipAt(clipTime,mode==='target'?p.baseline:p.clips):null
    const sid=voice?flash:story?clip?.slice:audition?.s?.id||live?.slice
    pads.forEach((pad,i)=>pad.classList.toggle('ss-hit',!!sid&&sid===p.slices[page*padCount+i]?.id))
    compare.classList.toggle('ss-hit',!!audition&&audition.c===clip)
    let fraction=-1
    if(clip&&sid===clip.slice){
      if(voice)fraction=(now-start)/span
      else if(audition)fraction=(context.currentTime-started)/duration(clip)
      else if(live)fraction=(clipTime-live.at)/duration(live)
    }
    bar.hidden=fraction<0||fraction>1
    if(!bar.hidden)bar.style.left=pct(fraction)
  }
  new ResizeObserver(drawWave).observe(wave)
  return {refresh,tick}
})()
function refreshStrip(){tsStrip.refresh()}
function tickStrip(){tsStrip.tick()}
