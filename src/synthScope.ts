// Three views of one sequenced note. Keep the envelope and low-pass
// damping in step with groove.js synthVoice, including a short gate.
function synthDiagrams(){
 const s=p.groove.synth
 const plot=(f:(t:number)=>number,n=100)=>Array.from({length:n+1},(_,i)=>
   (i?'L':'M')+(4+72*i/n).toFixed(1)+' '+f(i/n).toFixed(2)).join('')
 const dot=(x,y)=>`<circle cx="${x}" cy="${y}" r="2.7" fill="#0a1112" stroke="currentColor"/>`
 const ratio=2**(s.detune/2400)
 const osc=rate=>plot(t=>{
   const phase=((12.25+t*2)*rate)%1
   const v=s.wave==='sine'?Math.sin(2*Math.PI*phase):s.wave==='square'?(phase<.5?1:-1):
     s.wave==='triangle'?1-4*Math.abs(phase-.5):2*phase-1
   return 27-18*v
 },160)
 const warp=hz=>Math.tan(Math.PI*hz/44100)
 const damping=1.414-1.21*s.resonance
 const gain=t=>{
   const r=warp(20*1000**t)/warp(s.cutoff)
   return Math.min(47,18+18*Math.log10(Math.hypot(1-r*r,damping*r)))
 }
 const marker=Math.log(s.cutoff/20)/Math.log(1000)
 const hold=Math.round(44100*beat()*.25*s.gate),rise=Math.round(s.attack*44100)
 const size=hold+Math.round(s.release*44100)
 const level=i=>i<rise?i/rise:.68+.32*Math.exp(-(i-rise)/(.109*44100))
 const env=t=>{
   const i=Math.floor(t*(size-1))
   const v=i<hold?level(i):level(hold-1)*(1-5/(s.release*44100))**(i-hold+1)
   return 47-40*v*Math.min(1,(size-1-i)/221)
 }
 const gate=hold/size
 return [
   `<path opacity=".46" d="${osc(1/ratio)}"/><path d="${osc(ratio)}"/>`,
   `<path fill="currentColor" fill-opacity=".09" d="${plot(gain)}V48H4Z" stroke="none"/><path d="${plot(gain)}"/>`+
   `<path stroke-dasharray="1 4" d="M${4+72*marker} 47V5"/>`+dot(4+72*marker,gain(marker)),
   `<path opacity=".38" d="M${4+72*gate} 47V5"/><path d="${plot(env,160)}"/>`+dot(4+72*gate,env(gate))
 ]
}

function synthScope(){
 const plots=synthDiagrams()
 const views=[
   ['Wave','Two oscillators play the same shape. Detune separates their pitches so the lines drift apart.'],
   ['Filter','Bass to treble at the dial setting. The actual cutoff sweeps down as the note plays.'],
   ['Level','Attack sets the rise. The dot marks the end of the gate. Release sets the fade.']
 ]
 return '<div id="synthScope">'+views.map(([title,text],i)=>
   `<details name="sy-diagram"><summary aria-label="Explain ${title.toLowerCase()}"><span>${title}</span>
   <svg viewBox="0 0 80 54" aria-hidden="true"><path stroke="#47605b" stroke-width="1" stroke-dasharray="1 4" d="M4 27H76M40 5V49"/>
   <g class="syPlot">${plots[i]}</g></svg></summary><p>${text}</p></details>`
 ).join('')+'</div>'
}

function refreshSynthScope(){
 const screen=$('synthScope')
 if(!screen)return
 const plots=synthDiagrams()
 screen.querySelectorAll('.syPlot').forEach((el,i)=>el.innerHTML=plots[i])
}
