// SPDX-License-Identifier: MIT
// all-MiniLM-L6-v2. Embed the request locally and retrieve related analysis
// tasks. Only read-only measurements are eligible for semantic selection.
function createSentenceEncoder(engine){
 const {upload,alloc,free,run,read}=engine
 const tensors=new Map(),dictionary=new Map()
 const tensor=key=>{
  if(!tensors.has(key))throw Error('Missing language model data.')
  return tensors.get(key)
 }
 function load(bytes,entries){
  let pos=0
  for(const [key,length,n,k] of entries){
   const data=new Uint8Array(bytes,pos,length)
   if(key==='vocab'){
    new TextDecoder().decode(data).trimEnd().split('\n').forEach((word,i)=>dictionary.set(word,i))
   }else if(key.startsWith('tokens')){
    tensors.set(key,new Int8Array(bytes,pos,length))
   }else if(key==='scales'||key==='positions'){
    tensors.set(key,new Float32Array(bytes,pos,length/4))
   }else if(n){
    tensors.set(key,{n,k,w:upload(data.subarray(0,k*n),true),s:upload(data.subarray(k*n),true)})
   }else tensors.set(key,upload(data,true))
   pos+=length
  }
 }
 function tokenize(text){
  const tokens=[101]
  const words=text.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').match(/[\p{L}\p{N}]+|[^\s\p{C}]/gu)||[]
  for(const word of words){
   const parts=[]
   let i=0
   while(i<word.length){
    let end=word.length
    if(end>100)end=0
    while(end>i){
     const id=dictionary.get((i?'##':'')+word.slice(i,end))
     if(id!==undefined){parts.push(id);break}
     end--
    }
    if(end<=i){parts.splice(0,parts.length,100);break}
    i=end
   }
   tokens.push(...parts)
   if(tokens.length>=255)break
  }
  tokens.length=Math.min(tokens.length,255)
  return [...tokens,102]
 }
 function encode(text){
  const ids=tokenize(text),rows=ids.length,n=rows*384
  const embedding=new Float32Array(n)
  const scales=tensor('scales'),pos=tensor('positions')
  for(const [i,id] of ids.entries()){
   const matrix=tensor(id<16000?'tokens0':'tokens1')
   for(let j=0;j<384;j++)embedding[i*384+j]=pos[i*384+j]+matrix[(id%16000)*384+j]*scales[id]
  }
  function linear(x,key){
   const {w,s,n,k}=tensor(key+'.weight')
   const out=alloc(n*rows)
   run('linear',out,[x,w,s,tensor(key+'.bias')],[rows,k,n])
   return out
  }
  function norm(x,key,res){
   const buf=alloc(n)
   if(res){
    run('activation',buf,[x,res],[n/4,0,0])
    free(x,res)
    x=buf
   }
   const out=res?alloc(n):buf
   run('norm',out,[x,tensor(key+'.weight'),tensor(key+'.bias')],[rows,384,4,0])
   free(x)
   return out
  }
  let x=norm(upload(embedding),'embedding')
  for(let i=0;i<6;i++){
   const qkv=linear(x,i+'.qkv'),v=alloc(n)
   run('sentence',v,[qkv],[rows]);free(qkv)
   const a=linear(v,i+'.att');free(v)
   x=norm(a,i+'.norm',x)
   const ff=linear(x,i+'.ff'),active=alloc(n*4)
   run('activation',active,[ff,ff],[n,1,0]);free(ff)
   const y=linear(active,i+'.proj');free(active)
   x=norm(y,i+'.final',x)
  }
  const tokens=read(x,n)
  free(x)
  const vector=new Float32Array(384)
  for(let i=0;i<n;i++)vector[i%384]+=tokens[i]
  const len=Math.hypot(...vector)
  if(!Number.isFinite(len)||!len)throw Error('Could not read this request.')
  return vector.map(x=>x/len)
 }
 function classify(question){
  // Give each clause its own best measurements. A close match
  // on one subject must not suppress another question.
  const phrases=question.split(/[?!;\n]|[.,]\s+|\s+(?:and then|also|as well as|then)\s+/i)
  const pieces=[...new Set([question,...phrases.filter(q=>q.trim().length>=5)])].slice(0,10)
  const scores=new Map()
  for(const piece of pieces){
   const encoded=encode(piece)
   const ranked=Object.entries(toolVectors).map(([intent,examples])=>{
    const best=Math.max(...examples.map(v=>encoded.reduce((s,x,i)=>s+x*v[i],0)/Math.hypot(...v)))
    return [intent,Math.round(1000*best)/1000]
   }).sort((a,b)=>b[1]-a[1])
   for(const [key,score] of ranked){
    if(score>=ranked[0][1]-.035)scores.set(key,Math.max(scores.get(key)||0,score))
   }
  }
  return [...scores].sort((a,b)=>b[1]-a[1])
 }
 return {load,encode,classify,tokenize}
}
