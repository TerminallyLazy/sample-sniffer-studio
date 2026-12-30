const hz=44100
// Noise with changing colour. No known recording, song-specific hint,
// clip boundary or shared renderer is involved in locating the passages.
export function makeNoise(){
 let seed=21455
 const random=()=>{seed=Math.imul(seed,1664525)+1013904223|0;return seed/2147483648}
 return seconds=>{
  let last=0,a=.95
  return Float32Array.from({length:seconds*hz},(_,i)=>{
    if(i%3100===0)a=.3+.68*random()**2
    last=last*a+.12*random()
    return last*.67
  })
 }
}
export function mix(x,at,y,start,duration,speed,gain=1){
 const n=Math.round(hz*duration)
 for(let k=0;k<n;k++){
  const h=start*hz+(speed<0?k-n+1:k)*speed,i=Math.floor(h),f=h-i
  x[Math.round(at*hz)+k]+=gain*((1-f)*y[i]+f*y[i+1])
 }
}
