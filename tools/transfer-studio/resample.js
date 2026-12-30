// The landmark encoder runs at 11,025 Hz. A Blackman-windowed sinc bank
// low-passes before decimation. The rational phase clock resets exactly at
// whole seconds, so no fractional samples are gained or lost across windows.
function landmarkResampler(rate){
 const target=11025
 if(rate===target)return (pcm,first,last)=>pcm.slice(first,last)
 function gcd(a,b){return b?gcd(b,a%b):a}
 const divisor=gcd(rate,target),period=target/divisor,step=rate/divisor
 const radius=Math.ceil(7*rate/target)
 const cutoff=.89*target/rate
 const filters=Array.from({length:period},(_,phase)=>{
  const taps=new Float64Array(radius*2)
  let sum=0
  for(let i=0;i<taps.length;i++){
   const x=Math.PI*(i-radius+1-phase/period)
   const window=.42+.5*Math.cos(x/radius)+.08*Math.cos(2*x/radius)
   taps[i]=(x?Math.sin(cutoff*x)/x:cutoff)*window
   sum+=taps[i]
  }
  for(let i=0;i<taps.length;i++)taps[i]/=sum
  return taps
 })
 return (pcm,first,last)=>{
  const output=new Int16Array(last-first)
  for(let i=first;i<last;i++){
   const phase=i*step
   const taps=filters[phase%period]
   const start=Math.floor(phase/period)-radius+1
   const right=Math.min(taps.length,pcm.length-start)
   let sample=0
   for(let j=Math.max(0,-start);j<right;j++)sample+=pcm[start+j]*taps[j]
   output[i-first]=Math.max(-32768,Math.min(32767,Math.round(sample)))
  }
  return output
 }
}
