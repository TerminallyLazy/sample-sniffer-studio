// The two tape packs share an area. Their diameters and angular speeds
// follow the session clock, independently of signal or playback volume.
function reelDisplay(state:'idle'|'copy'|'sent'|'scan'|'active'|'idleAgent'|'error',level:number=0):string{
 const t=Number.isFinite(level)?Math.min(1,Math.max(0,level)):0
 const moving=state==='scan'||state==='active'
 const paper='#f4fbfc',ink='#060909',cyan='#28e1ff',orange='#ff7135',grey='#475558'
 const signal=state==='error'?'#ff4051':state==='active'?'#73ffc6':state==='idleAgent'?orange:cyan
 const lights={idle:0,scan:1,copy:1,sent:2,idleAgent:3,active:5,error:1}[state]
 const icon={
   idle:'M68 25h6v6h-6z',
   copy:'M70 27v-3h5v6h-2 M67 27h5v6h-5z',
   sent:'M67 28h8m-3-3 3 3-3 3',
   scan:'M67 28h1l1-3 2 7 2-9 1 5h2',
   active:'M68 24l7 4-7 4z',
   idleAgent:'M69 24v8m4-8v8',
   error:'M68 25l6 6m0-6-6 6'
 }[state]
 function pack(side:number){
   const r=Math.sqrt(64+336*(side===1?1-t:t))
   const color=side===1?cyan:orange
   // External tangent to the guide roller at (-18,30) relative to the hub.
   const a=Math.atan2(30,-18)+Math.acos((r-4)/Math.hypot(18,30))
   const x=Math.cos(a),y=Math.sin(a)
   const tape='M'+(39+x*r)+' '+(28+y*r)+'L'+(21+4*x)+' '+(58+4*y)+'A4 4 0 0 0 21 62H39L51 69H71'
   const spokes=[0,120,240].map(turn=>`
     <g transform="rotate(${turn})">
       <path d="M-2.4-5.6 -3.6-22Q0-23 3.6-22L2.4-5.6" fill="${ink}"/>
       <path d="M0-11v-7" stroke-width="1.9"/>
       <circle cy="-21.5" r=".9" fill="${paper}" stroke="none"/>
     </g>`).join('')
   return `<g transform="${side===1?'translate(0)':'translate(142 0) scale(-1 1)'}">
     <path d="${tape}" stroke="${color}" stroke-width="1.7"/>
     <circle cx="21" cy="58" r="2.1"/>
     <circle cx="40" cy="60" r="2.3"/>
     <g transform="translate(39 28)">
       <circle r="${r}" fill="${color}" fill-opacity=".23" stroke="${color}" stroke-width="1.6"/>
       <circle r="${(r+6)/2}" stroke="${color}" stroke-opacity=".56" stroke-width="${r-6}"/>
       <circle r="24" stroke-width="1.8"/>
       <g transform="rotate(${side===1?16:-43})">
         <g class="spool" style="animation-duration:${(r/9).toFixed(3)}s;animation-direction:${side===1?'normal':'reverse'}">
           ${spokes}
           <circle r="6.4" fill="${ink}"/>
           <path d="M0-4v2.3 M3.46 2l-2-1.15 M-3.46 2l2-1.15" stroke="${color}" stroke-width="2"/>
         </g>
       </g>
     </g>
   </g>`
 }
 function lead(out:boolean){
   const live=out?state==='active':lights>0&&state!=='error'
   const cable=state==='error'?signal:live?out?orange:cyan:grey
   return `<g transform="${out?'translate(142 0) scale(-1 1)':'translate(0)'}">
     <path d="M7 49v19q0 10 10 10h18" stroke="${cable}" stroke-width="2"/>
     <path d="M4.5 48.5h5v-6h-5z M7 42v-5m-2 13h4m-2 1v2 M35 75.5h6v5h-6z M42 78h6" stroke="${live?paper:'#95a4a6'}"/>
     <circle cx="7" cy="31" r="1.7" fill="${cable}" stroke="none"/>
   </g>`
 }
 const meter=Array.from({length:5},(_,i)=>`<path d="M${55+i*7} 78h4" stroke="${i<lights?signal:grey}" stroke-width="4" stroke-linecap="butt"/>`).join('')
 return `<svg xmlns="http://www.w3.org/2000/svg" class="reelDisplay${moving?' running':''}" aria-hidden="true" viewBox="0 0 142 86" width="142" height="86" fill="none" stroke="${paper}" stroke-width="1.35" stroke-linejoin="round" stroke-linecap="round">
   ${pack(1)}${pack(-1)}
   <path d="${icon}" stroke="${state==='idle'?paper:signal}" fill="${state==='active'?signal:'none'}" stroke-width="1.65"/>
   <path d="M53 66V55h8v11z M81 66V55h8v11z M65 66v-7l2-3h8l2 3v7z"/>
   <path d="M57 59v4m14-3v3m14-4v4" stroke="${signal}" stroke-width="2.5"/>
   <path d="M67 50h8m-4-5v5" stroke="${grey}"/>
   ${lead(false)}${lead(true)}${meter}
 </svg>`
}
