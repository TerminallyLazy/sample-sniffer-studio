// SPDX-License-Identifier: MIT
// WGSL kernels for Stem Fission. All accumulations are float32. Checkpoint
// matrices use signed bytes and one scale per 32 input coefficients.
const stemKernels=(()=>{
 const kernels={}
 const vec='vec4<f32>',pair='vec2<f32>',float='f32'
 const lines=(n,fn)=>Array.from({length:n},(_,i)=>fn(i)).join('\n')
 const flat=n=>[Math.min(65535,Math.ceil(n/128)),Math.ceil(n/(128*65535)),1]
 function op(name,bindings,wg,body,grid=flat){
  const vars=Object.entries(bindings).map(([k,t],i)=>`@group(0) @binding(${i+1}) var<storage, ${i?'read':'read_write'}> ${k}:array<${t}>;`).join('\n')
  const code=`
   struct Params {n:u32,a:u32,b:u32,c:u32,d:u32,e:u32,f:u32,g:u32,h:u32,j:u32,k:u32,m:u32};
   @group(0) @binding(0) var<uniform> p:Params;
   ${vars}
   ${wg?body:`@compute @workgroup_size(128)
   fn main(@builtin(global_invocation_id) id:vec3<u32>){
    let i=id.x+id.y*8388480u;
    if(i>=p.n){return;}
    ${body}
   }`}`
  kernels[name]={grid,code}
 }
 // Tile 64 x 64. Every lane accumulates two groups of four adjacent
 // outputs for eight rows, sharing each 16-channel input tile.
 op('linear',{out:vec,x:vec,w:'vec2<u32>',s:vec,bias:vec},true,`
  var<workgroup> ax:array<f32,1024>;
  var<workgroup> bw:array<vec4<f32>,256>;
  @compute @workgroup_size(8,8)
  fn main(@builtin(workgroup_id) tile:vec3<u32>,@builtin(local_invocation_id) lane:vec3<u32>){
   let row=tile.y*64u+lane.y;
   let col=tile.x*8u+lane.x;
   let N=p.b/8u;
   let K=p.a/4u;
   let ci=min(col,N-1u);
   let b0=bias[ci*2u];let b1=bias[ci*2u+1u];
   ${lines(8,j=>`var r${j}a=vec4<f32>(0); var r${j}b=vec4<f32>(0);`)}
   for(var base=0u;base<p.a;base+=16u){
    let x0=lane.x%4u;
    let y0=lane.y*2u+lane.x/4u;
    for(var j=0u;j<4u;j++){
     let k=y0+16u*j;
     let v=x[min(p.n-1u,tile.y*64u+k)*K+base/4u+x0];
     let t=x0*256u+k;
     ax[t]=v.x;ax[t+64u]=v.y;ax[t+128u]=v.z;ax[t+192u]=v.w;
    }
    let scale=(base/32u*N+ci)*2u;
    let sa=s[scale];let sb=s[scale+1u];
    for(var j=lane.y;j<16u;j+=8u){
     let words=w[(base+j)*N+ci];
     let t=j*16u+2u*lane.x;
     bw[t]=unpack4x8snorm(words.x)*sa;
     bw[t+1u]=unpack4x8snorm(words.y)*sb;
    }
    workgroupBarrier();
    for(var j=0u;j<16u;j++){
     let idx=j*16u+lane.x*2u;
     let va=bw[idx];let vb=bw[idx+1u];
     ${lines(8,j=>`let a${j}=ax[j*64u+lane.y+${j*8}u]; r${j}a+=a${j}*va;r${j}b+=a${j}*vb;`)}
    }
    workgroupBarrier();
   }
   if(col>=N){return;}
   ${lines(8,j=>`if(row+${j*8}u<p.n){
    let addr=((row+${j*8}u)*N+col)*2u;
    out[addr]=r${j}a+b0;out[addr+1u]=r${j}b+b1;
   }`)}
  }`,(rows,k,n)=>[Math.ceil(n/64),Math.ceil(rows/64),1])
 op('norm',{out:vec,x:vec,w:vec,bias:vec},true,`
  var<workgroup> part:array<vec2<f32>,64>;
  @compute @workgroup_size(64)
  fn main(@builtin(workgroup_id) group:vec3<u32>,@builtin(local_invocation_index) id:u32){
   let size=p.a/4u;
   let offset=group.x*size;
   var acc=vec2<f32>(0);
   for(var j=id;j<size;j+=64u){
    let v=x[offset+j];
    acc+=vec2<f32>(dot(v,vec4<f32>(1)),dot(v,v));
   }
   part[id]=acc;
   workgroupBarrier();
   for(var z=32u;z>0u;z/=2u){
    if(id<z){part[id]+=part[id+z];}
    workgroupBarrier();
   }
   let stats=part[0]/f32(p.a);
   let centered=p.b==0u||p.b==3u;
   let mean=select(0.0,stats.x,centered);
   let eps=select(select(1e-24,1e-6,p.b==1u),1e-5,centered);
   let inv=inverseSqrt(max(0.0,stats.y-mean*mean)+eps);
   for(var j=id;j<size;j+=64u){
    var v=(x[offset+j]-mean)*inv;
    if(p.b!=3u){v*=w[j];}
    if(p.b==0u){v+=bias[j];}
    out[offset+j+p.c/4u]=v;
   }
  }`,n=>[n,1,1])
 op('activation',{out:vec,x:vec,y:vec},false,`
  var j=i;
  if(p.a>=3u){j=(i/p.b)*p.b*2u+i%p.b;}
  let v=x[j];
  if(p.a==0u){out[i]=v+y[i];return;}
  if(p.a==1u){
   // GELU using a polynomial approximation of erf.
   let t=1.0/(1.0+0.3275911*abs(v)*0.70710678);
   let c=((((1.061405429*t-1.453152027)*t+1.421413741)*t-0.284496736)*t+0.254829592)*t;
   out[i]=0.5*v*(1.0+sign(v)*(1.0-c*exp(-0.5*v*v)));return;
  }
  if(p.a==2u){out[i]=v/(1.0+exp(-v));return;}
  let z=x[j+p.b];
  let gate=select(z,v,p.a==3u);
  out[i]=select(z*v,v,p.a==5u)/(1.0+exp(-gate));
 `)
 op('rope',{out:pair,angles:pair},false,`
  let d=p.a*32u;
  let token=i/(d*2u);
  let j=token*(d*3u)+i%(d*2u);
  let z=out[j];
  let v=angles[(token%p.b)*32u+i%32u];
  out[j]=vec2<f32>(z.x*v.x-z.y*v.y,z.y*v.x+z.x*v.y);
 `)
 // Learned spectral queries and rotary self-attention share an online
 // softmax. Only a 16-key tile resides in shared memory, even at 1600 tokens.
 function attention(spectral){
  const v=spectral?8:16
  const bindings=spectral?{out:vec,kv:vec,q:vec,bias:float}:{out:vec,kv:vec,gain:float,gate:float}
  op(spectral?'spectral':'attention',bindings,true,`
   var<workgroup> keys:array<vec4<f32>,${16*v}>;
   var<workgroup> values:array<vec4<f32>,${16*v}>;
   @compute @workgroup_size(32)
   fn main(@builtin(workgroup_id) group:vec3<u32>,@builtin(local_invocation_index) id:u32){
    let h=group.y;
    let batch=group.z;
    let row=group.x*32u+id;
    let u=min(row,p.n-1u);
    let token=batch*p.n+u;
    let addr=(token*p.b+h)*${v}u;
    let qa=${spectral?'(h*p.n+u)*8u':'(token*3u*p.b+h)*16u'};
    ${lines(v,j=>`let q${j}=${spectral?'q':'kv'}[qa+${j}u]*${spectral?'0.1767766953':'0.125'};var a${j}=vec4<f32>(0);`)}
    var high=-3.4e38;
    var sum=0.0;
    for(var base=0u;base<p.a;base+=16u){
     let count=min(p.a-base,16u);
     for(var j=id;j<${16*v}u;j+=32u){
      let k=min(p.a-1u,base+j/${v}u);
      let at=batch*p.a+k;
      let idx=${spectral?'(at*p.b+h)*16u+j%8u':'((at*3u+1u)*p.b+h)*16u+j%16u'};
      keys[j]=kv[idx];
      values[j]=kv[idx+${spectral?'8u':'p.b*16u'}];
     }
     workgroupBarrier();
     var scores:array<f32,16>;
     var peak=high;
     for(var j=0u;j<count;j++){
      let t=j*${v}u;
      let z=${Array.from({length:v},(_,j)=>`dot(q${j},keys[t+${j}u])`).join('+')}${spectral?'+bias[(h*p.n+u)*p.a+base+j]':''};
      peak=max(peak,z);scores[j]=z;
     }
     let adj=exp(high-peak);
     sum*=adj;high=peak;
     ${lines(v,j=>`a${j}*=adj;`)}
     for(var j=0u;j<count;j++){
      let f=exp(scores[j]-high);
      let t=j*${v}u;
      sum+=f;
      ${lines(v,j=>`a${j}+=values[t+${j}u]*f;`)}
     }
     workgroupBarrier();
    }
    if(row>=p.n){return;}
    ${spectral?'':`let g=select(1.0,1.0/(1.0+exp(-gate[token*8u+h])),p.d==1u);
      let extra=select(0.0,gain[h],p.d==1u);
      let own=qa+2u*p.b*16u;`}
    ${lines(v,j=>`out[addr+${j}u]=${spectral?`a${j}/sum`:`(a${j}/sum+extra*kv[own+${j}u])*g`};`)}
   }`,(length,k,h,b)=>[Math.ceil(length/32),h,b])
 }
 attention(true);attention(false)

 op('pool',{out:float,x:vec},false,`
  let frame=f32(i/1024u);
  let step=clamp((frame*240.0-479.5)/960.0,0.0,f32(p.a-1u));
  let left=u32(step);
  let j=(left*1024u+i%1024u)*2u;
  let k=select(j,j+2048u,left+1u<p.a);
  let v=mix(x[j]+x[j+1u],x[k]+x[k+1u],step-f32(left));
  out[i]=dot(v,vec4<f32>(0.125));
 `)
 op('mixLayers',{out:vec,x:vec,w:vec,b:vec},false,`
  let j=i%256u;
  let token=i/256u*p.a;
  var v=vec4<f32>(0);
  for(var k=0u;k<25u;k++){
   v+=x[(k*p.b+token)*256u+j]*w[k*256u+j];
  }
  out[i]=v+b[j];
 `)
 op('depth',{out:float,x:float,w:float,b:float},false,`
  let c=i%384u;
  let row=i/384u;
  let t=row%p.a;
  var v=b[c];
  for(var k=0u;k<p.b;k++){
   let u=t+k-p.b/2u;
   if(u<p.a){v+=x[(row-t+u)*384u+c]*w[c*p.b+k];}
  }
  out[i]=v;
 `)
 // The image has time on its vertical axis, then frequency, then channels.
 op('unfold',{out:vec,x:vec},false,`
  let channels=p.b/4u;
  let row=i/p.e;
  let lane=i%p.e;
  let k=lane/channels;
  let t=row/p.a+p.d+k/3u-1u;
  let f=row%p.a+k%3u-1u;
  var v=vec4<f32>(0);
  if(t<p.c&&f<p.a&&k<9u){v=x[(t*p.a+f)*channels+lane%channels];}
  out[i]=v;
 `)
 op('copy',{out:vec,x:vec},false,'out[p.a+i]=x[p.b+i];')
 // Keep long-lived axial skips and complete frames packed as binary16
 // pairs. Gather small batches for time or band attention in float32.
 const address=`
  let token=i/192u;
  let col=i%192u;
  let t=select(p.b+token/128u,token%p.a,p.c==1u);
  let band=select(token%128u,p.b+token/p.a,p.c==1u);
  let loc=(t*128u+band)*192u+col;
 `
 op('gather',{out:pair,x:'u32'},false,address+'out[i]=unpack2x16float(x[loc]);')
 op('pack',{out:'u32',x:pair,res:pair},false,address+`
  var v=x[i];
  if(t<p.d){v+=res[t*192u+col];}
  out[loc]=pack2x16float(v);
 `)
 op('down',{out:pair,x:'u32',w:float,b:pair},false,`
  let j=i%192u;
  let frame=(p.b+i/24576u)*2u;
  var v=b[j];
  for(var k=0u;k<5u;k++){
   let t=frame+k-2u;
   if(t<p.a){
    let scalar=j*10u+k;
    v+=unpack2x16float(x[t*24576u+i%24576u])*vec2<f32>(w[scalar],w[scalar+5u]);
   }
  }
  out[i]=v;
 `)
 op('up',{out:'u32',x:'u32',skip:pair},false,`
  let t=p.b+i/24576u;
  let j=(t/2u)*24576u+i%24576u;
  var v=unpack2x16float(x[j]);
  if(t%2u!=0u&&t/2u+1u<p.a){v=0.5*(v+unpack2x16float(x[j+24576u]));}
  out[p.b*24576u+i]=pack2x16float(v+skip[i]);
 `)
 return kernels
})()
