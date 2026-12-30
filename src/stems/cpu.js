// SPDX-License-Identifier: MIT
// No cross-origin isolation or shared memory needed. The entire fallback
// runs in a disposable worker, so Stop can interrupt even a large matrix.
async function openStemCPU(binary){
 const {instance}=await WebAssembly.instantiate(binary)
 const fn=instance.exports,memory=fn.memory
 let next=Math.ceil(Number(fn.__heap_base.value)/64)*64
 const available=[]
 function alloc(n,weight=false){
  const size=weight?Math.ceil(n/16)*64:Math.ceil(n*4/262144)*262144
  if(!weight){
   let best=-1
   for(let i=0;i<available.length;i++){
    const b=available[i]
    if(b.size>=size&&(best===-1||b.size<available[best].size))best=i
   }
   if(best!==-1)return available.splice(best,1)[0]
  }
  const result={size,ptr:next}
  next+=size
  if(next>memory.buffer.byteLength)memory.grow(Math.ceil((next-memory.buffer.byteLength)/16777216)*256)
  return result
 }
 function free(...list){available.push(...list)}
 function upload(bytes,fixed=false){
  const buf=alloc(bytes.byteLength/4,fixed)
  new Uint8Array(memory.buffer,buf.ptr,bytes.byteLength).set(new Uint8Array(bytes.buffer,bytes.byteOffset,bytes.byteLength))
  return buf
 }
 function run(key,out,inputs,args){
  fn[key==='pack'?'packTile':key](out.ptr,...inputs.map(b=>b.ptr),...args)
 }
 function read(buf,n){
  return new Float32Array(memory.buffer,buf.ptr,n).slice()
 }
 return {alloc,free,upload,run,read,step(){},close(){},stats:()=>({reserved:memory.buffer.byteLength}),device:'wasm'}
}
