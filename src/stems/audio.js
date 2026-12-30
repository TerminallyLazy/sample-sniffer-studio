// SPDX-License-Identifier: MIT
// Stem Fission v1-Small on the Studio mono clock. Both input channels
// are equal, so the last projection averages the two complex vocal masks.
const windowSize=352800,hopSize=176400,fadeLength=35280
function reflect(i,n){return i<0?-i:i<n?i:2*n-2-i}
function fourier(n){
 const order=new Uint16Array(n),win=new Float64Array(n)
 const re=new Float64Array(n),im=new Float64Array(n)
 const cos=new Float64Array(n/2),sin=new Float64Array(n/2)
 for(let i=0;i<n;i++){
  const t=2*Math.PI*i/n
  win[i]=.5-.5*Math.cos(t)
  order[i]=(order[i>>1]>>1)|((i&1)*(n>>1))
  if(i<n/2){cos[i]=Math.cos(t);sin[i]=-Math.sin(t)}
 }
 function transform(){
  for(let half=1,inc=n/2;half<n;half*=2,inc/=2){
   for(let pos=0;pos<n;pos+=2*half){
    for(let i=pos,j=pos+half,w=0;i<pos+half;i++,j++,w+=inc){
     const x=re[j]*cos[w]-im[j]*sin[w],y=re[j]*sin[w]+im[j]*cos[w]
     re[j]=re[i]-x;im[j]=im[i]-y;re[i]+=x;im[i]+=y
    }
   }
  }
 }
 function read(data,offset){
  for(let i=0;i<n;i++){
   re[order[i]]=data[reflect(i+offset,data.length)]*win[i]
   im[i]=0
  }
  transform()
 }
 return {re,im,order,win,read,transform}
}
const melFFT=fourier(1024),bandFFT=fourier(2048)
const melFilters=(()=>{
 // Slaney's linear/log scale and area normalization.
 const top=15+Math.log(12)*27/Math.log(6.4)
 const bins=Array.from({length:130},(_,j)=>{
  const m=top*j/129
  return m<15?m*200/3:1000*Math.exp((m-15)*Math.log(6.4)/27)
 })
 return bins.slice(1,-1).map((b,j)=>{
  const a=bins[j],c=bins[j+2],weights=[]
  for(let k=0;k<=512;k++){
   const f=k*24000/1024,v=Math.min((f-a)/(b-a),(c-f)/(c-b))
   if(v>0)weights.push([k,v*2/(c-a)])
  }
  return weights
 })
})()
const taps=Array.from({length:80},(_,i)=>{
 // Torchaudio default Hann-windowed sinc. The reduced ratio is 80/147.
 const a=[]
 for(let j=-12;j<159;j++){
  const t=(j/147-i/80)*79.2*Math.PI
  if(Math.abs(t)<6*Math.PI)a.push([j,Math.cos(t/12)**2*(t?Math.sin(t)/t:1)*79.2/147])
 }
 return a
})
function melPatches(pcm){
 const len=Math.ceil(pcm.length*80/147),data=new Float32Array(Math.max(960,len))
 for(let i=0;i<len;i++){
  const origin=Math.floor(i/80)*147,weights=taps[i%80]
  let value=0
  for(let j=0;j<weights.length;j++){
   const index=origin+weights[j][0]
   if(index>=0&&index<pcm.length)value+=pcm[index]*weights[j][1]
  }
  data[i]=value
 }
 const steps=Math.floor(data.length/960),patches=new Float32Array(steps*512)
 const {read,re,im}=melFFT,mag=new Float64Array(513)
 for(let i=0;i<steps*4;i++){
  read(data,i*240-392)
  for(let j=0;j<=512;j++)mag[j]=Math.sqrt(re[j]*re[j]+im[j]*im[j]+1e-9)
  for(let j=0;j<128;j++){
   let m=0
   for(const [k,g] of melFilters[j])m+=mag[k]*g
   patches[(i>>2)*512+(j>>4)*64+(i%4)*16+j%16]=(Math.log(Math.max(m,1e-5))+4.089994845986366)/2.0242277159094813
  }
 }
 return patches
}
function mixtureSpectrum(pcm){
 const data=new Float32Array(windowSize)
 data.set(pcm)
 if(pcm.length>hopSize)for(let j=pcm.length;j<windowSize;j++)data[j]=data[reflect(j,pcm.length)]
 const {read,re,im}=bandFFT,spectrum=new Float32Array(801*1025*4)
 for(let t=0;t<=800;t++){
  read(data,t*441-1024)
  for(let j=0;j<1025;j++){
   const k=(t*1025+j)*4
   spectrum[k]=spectrum[k+2]=re[j]
   spectrum[k+1]=spectrum[k+3]=im[j]
  }
 }
 return spectrum
}
function reconstruct(spectrum,mask,frames){
 const {re,im,order,win,transform}=bandFFT
 const sums=new Float64Array(frames),power=new Float64Array(frames)
 for(let t=0;t<=800;t++){
  const offset=t*441-1024
  if(offset>=frames)break
  for(let j=0;j<=1024;j++){
   const i=(t*1025+j)*4,k=i*2
   const x=spectrum[i]*mask[k]-spectrum[i+1]*mask[k+1],y=spectrum[i]*mask[k+1]+spectrum[i+1]*mask[k]
   // Conjugate, transform, then use the real part.
   re[order[j]]=x;im[order[j]]=-y
   if(j>0&&j<1024){re[order[2048-j]]=x;im[order[2048-j]]=y}
  }
  transform()
  for(let i=Math.max(0,-offset);i<Math.min(2048,frames-offset);i++){
   sums[i+offset]+=re[i]*win[i]
   power[i+offset]+=win[i]*win[i]
  }
 }
 for(let i=0;i<frames;i++)sums[i]/=power[i]*2048
 return new Float32Array(sums)
}
async function separateSong(pcm,chunk,progress){
 const pad=pcm.length>windowSize?hopSize:0,limit=pcm.length+pad
 const out=new Float32Array(pcm.length),sum=new Float32Array(pcm.length)
 for(let pos=0;pos<limit;pos+=hopSize){
  const end=Math.min(pos+windowSize,limit+pad)
  const samples=new Float32Array(end-pos)
  for(let i=0;i<samples.length;i++)samples[i]=pcm[reflect(pos+i-pad,pcm.length)]
  progress(pos/hopSize+1,Math.ceil(limit/hopSize))
  const v=await chunk(samples)
  for(let i=0;i<v.length;i++){
   const j=pos-pad+i
   if(j<0||j>=out.length)continue
   const fadeIn=pos>0?i/(fadeLength-1):1
   const fadeOut=end<limit+pad?(v.length-1-i)/(fadeLength-1):1
   const w=Math.min(1,fadeIn,fadeOut)
   out[j]+=w*v[i];sum[j]+=w
  }
 }
 for(let i=0;i<out.length;i++)out[i]/=sum[i]
 if(!out.every(Number.isFinite))throw Error('The browser could not finish vocal separation.')
 return out
}
