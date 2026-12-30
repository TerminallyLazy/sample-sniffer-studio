// SPDX-License-Identifier: MIT
// Inference graph for Meta's Stem Fission v1-Small, medium quality.
// Tensors are row-major with channels last. GPU and CPU use the same graph.
function createStemNetwork(engine,report=()=>{}){
 const {alloc,free,upload,run,read,step}=engine
 const params=new Map()
 const zeros=upload(new Float32Array(8192),true)
 const get=key=>{
  const value=params.get(key)
  if(!value)throw Error('Missing Stem Fission tensor '+key)
  return value
 }
 function load(bytes,entries){
  let pos=0
  for(const [key,size,n,k] of entries){
   if(n){
    const w=upload(new Uint8Array(bytes,pos,n*k),true)
    const scales=upload(new Float32Array(bytes,pos+n*k,n*k/32),true)
    params.set(key,{w,scales,k,n})
   }else params.set(key,upload(new Float32Array(bytes,pos,size/4),true))
   pos+=size
  }
  if(pos!==bytes.byteLength)throw Error('Incomplete Stem Fission shard.')
 }
 function make(name,length,args,...buffers){
  const out=alloc(length)
  run(name,out,buffers,args)
  return out
 }
 function linear(x,rows,key){
  const {w,scales,n,k}=get(key+'.weight')
  return make('linear',rows*n,[rows,k,n],x,w,scales,params.get(key+'.bias')||zeros)
 }
 function norm(x,rows,cols,key,mode=2){
  return make('norm',rows*cols,[rows,cols,mode,0],x,get(key+'.weight'),params.get(key+'.bias')||zeros)
 }
 function act(x,n,kind,dim=0,y=zeros){
  return make('activation',n,[n/4,kind,dim/4],x,y)
 }
 function plus(x,y,n){
  const z=act(x,n,0,0,y)
  free(x,y)
  return z
 }
 function rotary(length,mel=false){
  const values=new Float32Array(length*64)
  for(let t=0;t<length;t++)for(let j=0;j<32;j++){
   let angle
   if(mel){
    const step=length===8?-1:2*Math.floor(t/8)/(length/8-1)-1
    const position=j<16?step:2*(t%8)/7-1
    angle=position*Math.PI*112**((j%16)/15)
   }else angle=t*10000**(-j/32)
   values[t*64+2*j]=Math.cos(angle)
   values[t*64+2*j+1]=Math.sin(angle)
  }
  return upload(values)
 }
 function pooled(x,steps,frames,features,i){
  const length=frames*1024
  const pooled=make('pool',length,[length,steps],x)
  run('norm',features,[pooled,zeros,zeros],[frames,1024,3,i*length])
  free(pooled)
 }
 async function encode(pcm){
  const patches=melPatches(pcm),rows=patches.length/64,steps=rows/8
  const tokens=rows*1024,frames=Math.ceil(pcm.length/441)
  const rope=rotary(rows,true),input=upload(patches)
  const embed=linear(input,rows,'e.patch_embedding')
  let x=norm(embed,rows,1024,'e.patch_norm',0)
  free(input,embed)
  const features=alloc(frames*1024*25)
  pooled(x,steps,frames,features,0)
  for(let i=0;i<24;i++){
   const base='e.blocks.'+i+'.'
   const nx=norm(x,rows,1024,base+'attention_norm',0)
   const qkv=linear(nx,rows,base+'qkv')
   free(nx)
   run('rope',qkv,[rope],[tokens,16,rows])
   const attended=make('attention',tokens,[rows,rows,16,1,0],qkv,zeros,zeros)
   free(qkv)
   const proj=linear(attended,rows,base+'attention_out')
   free(attended)
   x=plus(x,proj,tokens)
   const ny=norm(x,rows,1024,base+'feed_forward_norm',0)
   const ff=linear(ny,rows,base+'feed_forward_in')
   free(ny)
   const swish=act(ff,tokens*4,3,4096)
   free(ff)
   const y=linear(swish,rows,base+'feed_forward_out')
   free(swish)
   x=plus(x,y,tokens)
   if(i===23){
    const last=norm(x,rows,1024,'e.norm',0)
    free(x);x=last
   }
   pooled(x,steps,frames,features,i+1)
   if(i%4===3){report('encoder',i+1,24);await step()}
  }
  free(x,rope)
  return {features,frames}
 }
 function adapters({features,frames}){
  const result=[1,1,2,4,8,8,4,2,1].map((stride,i)=>{
   const prefix='s.adapters.'+i+'.'
   const rows=Math.ceil(frames/stride)
   const combined=make('mixLayers',rows*1024,[rows*256,stride,frames],features,get(prefix+'layer_weight'),get(prefix+'layer_bias'))
   const x=linear(combined,rows,prefix+'proj_in')
   free(combined)
   const y=act(x,rows*384,1)
   free(x)
   const z=linear(y,rows,prefix+'proj_out')
   free(y)
   const a=make('depth',rows*384,[rows*384,rows,3],z,get(prefix+'conv.weight'),get(prefix+'conv.bias'))
   free(z)
   return {a,rows}
  })
  free(features)
  return result
 }
 function spectral(x,batch,dec){
  const prefix=(dec?'s.decoder.':'s.encoder.')+'attention.'
  const keyLength=dec?128:1025,queries=dec?1025:128
  const rows=batch*queries,tokens=rows*128
  const nx=norm(x,batch*keyLength,128,prefix+'norm',1)
  free(x)
  const kv=linear(nx,batch*keyLength,prefix+'key_value')
  free(nx)
  const attended=make('spectral',tokens,[queries,keyLength,4,batch],kv,get(prefix+'queries'),get(prefix+'bias'))
  free(kv)
  const proj=linear(attended,rows,prefix+'out')
  free(attended)
  const ny=norm(proj,rows,128,prefix+'feed_forward_norm',1)
  const ff=linear(ny,rows,prefix+'feed_forward_in')
  free(ny)
  const swish=act(ff,tokens*2,4,256)
  free(ff)
  const y=linear(swish,rows,prefix+'feed_forward_out')
  free(swish)
  return plus(proj,y,tokens)
 }
 function conv2(x,width,channels,frames,begin,count,key){
  const k=get(key+'.weight').k
  const n=count*width*k
  const patches=make('unfold',n,[n/4,width,channels,frames,begin,k/4],x)
  const y=linear(patches,count*width,key)
  free(patches)
  return y
 }
 function pack(buf,x,rows,frames,first,time,residual){
  run('pack',buf,[x,residual?.a||zeros],[rows*192,frames,first,time,residual?.rows||0])
  free(x)
 }
 function gather(buf,rows,frames,first,time){
  return make('gather',rows*384,[rows*192,frames,first,time],buf)
 }
 // Spectral stages have one convolution on either side of attention.
 // One frame of context on each edge keeps all internal tile seams exact.
 async function spectrumStage(input,dec,residual){
  const width=dec?1025:128,dim=dec?8:384
  const tile=12,out=alloc(801*width*(dec?dim:dim/2))
  for(let start=0;start<801;start+=tile){
   const end=Math.min(801,start+tile),first=Math.max(0,start-1),last=Math.min(801,end+1)
   const batch=last-first,rows=(end-start)*width
   let x
   if(dec){
    const lo=Math.max(0,first-1),hi=Math.min(801,last+1)
    const gathered=gather(input,(hi-lo)*128,801,lo,0)
    x=conv2(gathered,128,384,hi-lo,first-lo,batch,'s.decoder.conv_in')
    free(gathered)
   }else{
    const embedded=conv2(input,1025,4,801,first,batch,'s.encoder.conv_in')
    x=norm(embedded,batch*1025,128,'s.encoder.norm_in',1)
    free(embedded)
   }
   const v=spectral(x,batch,dec)
   const y=conv2(v,width,128,batch,start-first,end-start,dec?'s.decoder.conv_out':'s.encoder.conv_out')
   free(v)
   if(dec){
    run('copy',out,[y],[rows*2,start*width*2,0])
   }else{
    const t=norm(y,rows,384,'s.encoder.norm_out',1)
    pack(out,t,rows,801,start,0,residual)
   }
   free(y)
   if(start%(tile*12)===0)report(dec?'mask':'bands',start,801)
   await step()
  }
  free(input)
  return out
 }

 function transformer(x,batch,length,rope,key,time){
  const rows=batch*length,tokens=rows*384,at=key+'attention.'
  const nx=norm(x,rows,384,at+'norm')
  const qkv=linear(nx,rows,at+'qkv'),gate=linear(nx,rows,at+'gate')
  free(nx)
  run('rope',qkv,[rope],[tokens,6,length])
  const attended=make('attention',tokens,[length,length,6,batch,1],qkv,get(at+'value_gain'),gate)
  free(gate,qkv)
  const projected=linear(attended,rows,at+'out')
  free(attended)
  x=plus(x,projected,tokens)
  if(time){
   const conv=key+'conv.'
   const nx=norm(x,rows,384,conv+'norm_in')
   const v=linear(nx,rows,conv+'proj_in')
   free(nx)
   const glu=act(v,tokens,5,384)
   free(v)
   const filtered=make('depth',tokens,[tokens,length,9],glu,get(conv+'conv.weight'),get(conv+'conv.bias'))
   free(glu)
   const ny=norm(filtered,rows,384,conv+'norm_out')
   free(filtered)
   const z=act(ny,tokens,2)
   free(ny)
   const out=linear(z,rows,conv+'proj_out')
   free(z)
   x=plus(x,out,tokens)
  }
  const ny=norm(x,rows,384,key+'feed_forward.0')
  const ff=linear(ny,rows,key+'feed_forward.1')
  free(ny)
  const gelu=act(ff,tokens*4,1)
  free(ff)
  const branch=linear(gelu,rows,key+'feed_forward.3')
  free(gelu)
  const z=plus(x,branch,tokens)
  const out=norm(z,rows,384,key+'norm')
  free(z)
  return out
 }
 async function axis(buf,frames,layer,time,residual){
  const length=time?frames:128,total=time?128:frames
  const rope=rotary(length),size=Math.max(1,Math.floor(8192/length))
  for(let begin=0;begin<total;begin+=size){
   const batch=Math.min(size,total-begin),rows=batch*length
   const x=gather(buf,rows,frames,begin,time)
   const y=transformer(x,batch,length,rope,'s.layers.'+layer+(time?'.time.':'.band.'),time)
   pack(buf,y,rows,frames,begin,time,residual)
   await step()
  }
  free(rope)
 }
 async function down(buf,frames,level){
  const count=Math.ceil(frames/2),out=alloc(count*128*192)
  const prefix='s.downsample.'+level+'.'
  for(let start=0;start<count;start+=64){
   const rows=Math.min(64,count-start)*128
   const conv=make('down',rows*384,[rows*192,frames,start],buf,get(prefix+'conv.weight'),get(prefix+'conv.bias'))
   const z=linear(conv,rows,prefix+'proj')
   free(conv)
   const h=norm(z,rows,384,prefix+'norm')
   free(z)
   const y=act(h,rows*384,2)
   free(h)
   pack(out,y,rows,count,start,0)
   await step()
  }
  return {buf:out,frames:count}
 }
 async function up(input,skip,level){
  const {buf,frames}=skip
  for(let start=0;start<frames;start+=64){
   const rows=Math.min(64,frames-start)*128
   const x=gather(buf,rows,frames,start,0)
   const y=linear(x,rows,'s.upsample.'+level+'.proj')
   free(x)
   run('up',buf,[input.buf,y],[rows*192,input.frames,start])
   free(y)
   await step()
  }
  free(input.buf)
  return skip
 }
 async function separate(pcm){
  const features=await encode(pcm)
  const residuals=adapters(features)
  const mix=mixtureSpectrum(pcm)
  const first=await spectrumStage(upload(mix),false,residuals[0])
  let state={buf:first,frames:801}
  const skips=[]
  for(let i=0;i<8;i++){
   report('layers',i,8)
   if(i>=1&&i<=3){
    skips.push(state)
    state=await down(state.buf,state.frames,skips.length-1)
   }else if(i>=5){
    const skip=skips.pop()
    state=await up(state,skip,skips.length)
   }
   await axis(state.buf,state.frames,i,1,null)
   await axis(state.buf,state.frames,i,0,residuals[i+1])
  }
  free(...residuals.map(r=>r.a))
  const result=await spectrumStage(state.buf,true)
  const mask=await read(result,801*1025*8)
  free(result)
  return reconstruct(mix,mask,pcm.length)
 }
 return {load,encode,separate}
}
