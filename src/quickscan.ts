// Local triage only. Probe active beats across the timeline, never add clips,
// and reuse the same signed-waveform verifier as the manual A/B controls.
async function quickScan(project,{signal,onProgress=()=>{}}={}){
 const {target,refs}=project,sr=44100,repeat=!refs.length
 const results=[],summary={kind:repeat?'repeat':'reference',results,tested:0}
 const check=()=>{if(signal?.aborted)throw new DOMException('Scan canceled','AbortError')}
 const pause=()=>globalThis.scheduler?.yield?.()??new Promise(resolve=>setTimeout(resolve,0))
 const progress=f=>{check();onProgress(f);check()}
 progress(0)
 await pause();check()
 const pcm=target.pcm,beat=Math.round(sr*Math.min(.8,Math.max(.32,60/(project.bpm||120))))
 const width=Math.min(beat,repeat?Math.floor(pcm.length/2):pcm.length)
 if(width<sr*.2){progress(1);return summary}

 // Spread the probes over audible material, even when the capture starts
 // with silence. Favor beats with several active subintervals over sharp clicks.
 const phase=width===beat?Math.round((project.beatOffset||0)*sr)%beat:0,beats=[]
 for(let i=0;i+width<=pcm.length;i=i===0&&phase>0?phase:i+width){
   let quality=0,lo=Infinity,hi=0,lowFlux=Infinity,highFlux=0
   for(let j=0;j<8;j++){
     let energy=0,flux=0
     for(let k=Math.floor(width*j/8);k+1<width*(j+1)/8;k+=32){
       energy+=pcm[i+k]**2
       flux+=(pcm[i+k+1]-pcm[i+k])**2
     }
     lo=Math.min(lo,energy);hi=Math.max(hi,energy)
     lowFlux=Math.min(lowFlux,flux);highFlux=Math.max(highFlux,flux)
     quality+=Math.sqrt(energy)
   }
   // A sustained chord can align at many lags. Require some change in
   // either the amplitude or the first-difference energy across the beat.
   if(quality>.025&&(lo<.8*hi||lowFlux<.8*highFlux))beats.push({i,quality})
 }
 const probes=[],n=Math.min(8,beats.length)
 for(let j=0;j<n;j++){
   const group=beats.slice(Math.floor(j*beats.length/n),Math.floor((j+1)*beats.length/n))
   probes.push(group.reduce((a,b)=>a.quality>=b.quality?a:b).i)
 }
 const views=[],origins=new Map()
 function add(asset,from,to){
   if(to-from<width/2)return
   const id='scan'+views.length
   origins.set(id,{asset,from})
   views.push({id,name:asset.name,pcm:asset.pcm.subarray(from,to)})
 }
 // Bound fingerprint memory on long recordings. Each stable view is indexed
 // once by forensics.rank. No new PCM allocation or transfer of the open take.
 const budget=sr*64
 if(!repeat){
   const cap=Math.floor(budget/refs.length)
   for(const ref of refs){
     check()
     if(ref.id===target.id||ref.pcm===pcm)continue
     if(ref.pcm.length===pcm.length){
       let k=0
       while(k<pcm.length&&ref.pcm[k]===pcm[k]){
         if(++k%1048576===0){await pause();check()}
       }
       if(k===pcm.length)continue
     }
     const count=ref.pcm.length<=cap?1:Math.min(6,Math.max(1,Math.floor(cap/(width*3))))
     const size=Math.min(ref.pcm.length,Math.floor(cap/count))
     for(let j=0;j<count;j++){
       const offset=Math.round((ref.pcm.length-size)*j/Math.max(1,count-1))
       add(ref,offset,offset+size)
     }
   }
 }
 for(const [j,i] of probes.entries()){
   if(j){progress(j/n);await pause();check()}
   // Only earlier audio is eligible. An extra beat of overlap at each seam
   // keeps a possible source intact without ever including the query itself.
   if(repeat){
     const previous=Math.max(0,(probes[j-1]||0)-width),cap=budget/n
     if(i-previous<=cap)add(target,previous,i)
     else{
       // Preserve the prior probe even across a long pause.
       if(j)add(target,previous,previous+2*width)
       add(target,i-cap+2*width,i)
     }
   }
   if(!views.length)continue
   const spectrum=forensics.inspect(pcm.subarray(i,i+width))
   if(spectrum.peaksHz.length<2||spectrum.rmsDbfs< -55)continue
   const start=i/sr,duration=width/sr
   const input={target:{id:'probe',pcm},refs:views}
   // Quick pass at native speed in both directions. The full Compare action
   // can also try varispeed, transposition and fractional tape speeds.
   let found
   try{found=await forensics.rank(input,{start,duration,signal,rate:1})}
   catch(error){check();throw error}
   check();summary.tested++
   const hit=found.results.find(x=>x.scoreLabel==='Aligned')
   if(!hit)continue
   const {asset,from}=origins.get(hit.asset)
   results.push({...hit,start,duration,asset:asset.id,name:repeat?'Repeat in song':asset.name,
     sourceStart:(from+Math.round(hit.sourceStart*sr))/sr,sourceEnd:(from+Math.round(hit.sourceEnd*sr))/sr})
 }
 results.sort((a,b)=>b.score-a.score)
 results.splice(3)
 progress(1)
 return summary
}
