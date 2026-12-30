// SPDX-License-Identifier: MIT
// One worker, one GPU device. Storage is reused in command order, including
// across chunks. Only the small mask projection is read back to the CPU.
async function openStemGPU(){
 const adapter=await self.navigator.gpu?.requestAdapter({powerPreference:'high-performance'})
 if(!adapter||adapter.info?.isFallbackAdapter||adapter.isFallbackAdapter)throw Error('Hardware WebGPU unavailable.')
 const device=await adapter.requestDevice()
 const {queue}=device
 let problem=null,closing=false,encoder,pass,count=0,pending=0
 const memory=[],available=[],pipelines=new Map()
 let reserved=0
 const mark=e=>{if(!closing&&!problem)problem=Error(e.message||'The graphics device stopped.')}
 device.addEventListener('uncapturederror',e=>{e.preventDefault();mark(e.error)})
 device.lost.then(mark)
 const check=()=>{if(problem)throw problem}
 const settings=device.createBuffer({size:256*256,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST})
 const params=new Uint32Array(64*256)
 function alloc(n,weight=false){
  check()
  const size=weight?n*4:Math.ceil(n*4/262144)*262144
  if(!(n>0&&size<=device.limits.maxStorageBufferBindingSize))throw Error('Unsupported tensor size.')
  if(!weight){
   let best=-1
   for(let i=0;i<available.length;i++){
    const b=available[i]
    if(b.size>=size&&(best===-1||b.size<available[best].size))best=i
   }
   if(best!==-1)return available.splice(best,1)[0]
  }
  const b=device.createBuffer({size,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST|GPUBufferUsage.COPY_SRC})
  memory.push(b);reserved+=size
  return b
 }
 function free(...list){available.push(...list)}
 function flush(){
  if(!count)return
  pass.end()
  queue.writeBuffer(settings,0,params,0,count*64)
  queue.submit([encoder.finish()])
  count=0
  pending++
 }
 function upload(array,fixed=false){
  const b=alloc(array.byteLength/4,fixed)
  // A scratch buffer could still be in use by an unsubmitted dispatch.
  if(!fixed)flush()
  queue.writeBuffer(b,0,array)
  return b
 }
 function program(key){
  if(!pipelines.has(key)){
   const {code}=stemKernels[key]
   const module=device.createShaderModule({code,label:key})
   const pipeline=device.createComputePipeline({label:key,layout:'auto',compute:{module,entryPoint:'main'}})
   pipelines.set(key,[pipeline,pipeline.getBindGroupLayout(0)])
  }
  return pipelines.get(key)
 }
 function run(key,out,inputs,args){
  check()
  const [pipeline,layout]=program(key),[x,y,z]=stemKernels[key].grid(...args)
  if(!count){
   encoder=device.createCommandEncoder()
   pass=encoder.beginComputePass()
  }
  params.set(args,count*64)
  const entries=[{binding:0,resource:{buffer:settings,offset:count*256,size:64}},
    ...[out,...inputs].map((buffer,i)=>({binding:i+1,resource:{buffer}}))]
  pass.setPipeline(pipeline)
  pass.setBindGroup(0,device.createBindGroup({layout,entries}))
  pass.dispatchWorkgroups(x,y,z)
  if(++count===256)flush()
 }
 async function step(force=false){
  if(force||pending>=4){
   flush()
   await queue.onSubmittedWorkDone()
   pending=0
   check()
  }
 }
 async function read(buf,n){
  flush()
  const dst=device.createBuffer({size:n*4,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ})
  const stream=device.createCommandEncoder()
  stream.copyBufferToBuffer(buf,0,dst,0,n*4)
  queue.submit([stream.finish()])
  try{
   await dst.mapAsync(GPUMapMode.READ)
   check()
   return new Float32Array(dst.getMappedRange().slice(0))
  }finally{dst.destroy()}
 }
 function close(){
  closing=true
  for(const b of memory)b.destroy()
  settings.destroy()
  device.destroy()
 }
 return {alloc,free,upload,run,read,step,close,stats:()=>({reserved,buffers:memory.length}),device:'webgpu'}
}
