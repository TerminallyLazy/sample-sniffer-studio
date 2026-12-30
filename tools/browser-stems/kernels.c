// SPDX-License-Identifier: MIT
// Fallback for browsers with WebAssembly SIMD and no hardware WebGPU.
// All offsets and array sizes are set by the same graph as the GPU path.
#include <wasm_simd128.h>
#include <stdint.h>
typedef uint32_t u32;
typedef unsigned short u16;
typedef float f4 __attribute__((vector_size(16)));
typedef const float *src;
#define EXPORT __attribute__((visibility("default")))
#define load(x) ((f4)wasm_v128_load(x))
#define store(x,v) wasm_v128_store((x),(v128_t)(v))
static inline float max(float x,float y){return x>y?x:y;}
static inline float min(float x,float y){return x<y?x:y;}
static inline float total(f4 x){return (x[0]+x[1])+(x[2]+x[3]);}
// Fast exp for softmax and sigmoid. Inputs outside this interval saturate.
static inline float ex(float x){
 x=max(-85,min(85,x));
 int k=(int)__builtin_nearbyintf(x*1.44269504089f);
 float r=(x-k*0.693145751953125f)-k*1.42860676533e-6f;
 union {u32 u;float v;} t={(u32)(k+127)<<23};
 return t.v*(1+r*(1+r*(0.5f+r*(.16666667f+r*(.041666667f+r*(.008333333f+r*.001388889f))))));
}
static inline float logistic(float x){return 1/(1+ex(-x));}
static inline u16 pack(float x){
 union {float v;u32 u;} z={x};
 u32 sign=(z.u>>16)&0x8000,abs=z.u&0x7fffffff;
 if(abs<0x38800000)return sign|(u16)(__builtin_fabsf(x)*16777216.f+0.5f);
 if(abs>=0x477ff000)return sign|0x7bff;
 return sign|((abs-0x38000000+0xfff+((abs>>13)&1))>>13);
}
static inline float unpack(u16 h){
 u32 v=h&0x7fff;
 if(v<1024)return (h&0x8000?-1.f:1.f)*v*(1/16777216.f);
 union {u32 u;float f;} z;
 z.u=((u32)(h&0x8000)<<16)+((v<<13)+0x38000000);
 return z.f;
}
// Transform compact 32-channel blocks once per 8-column panel.
// A 4x8 micro-kernel accumulates in 8 registers.
static float panel[4096*8];
static inline void expand(const int8_t *q,src scales,u32 stride,u32 len){
 for(u32 k=0;k<len;k+=32){
  f4 a=load(scales)*(1.f/127),b=load(scales+4)*(1.f/127);
  for(u32 i=0;i<32;i++){
   v128_t p=wasm_i16x8_extend_low_i8x16(wasm_v128_load64_zero(q));
   f4 x=(f4)wasm_f32x4_convert_i32x4(wasm_i32x4_extend_low_i16x8(p));
   f4 y=(f4)wasm_f32x4_convert_i32x4(wasm_i32x4_extend_high_i16x8(p));
   store(panel+8*(k+i),x*a);
   store(panel+8*(k+i)+4,y*b);
   q+=stride;
  }
  scales+=stride;
 }
}
EXPORT void linear(float *restrict out,src x,const int8_t *w,src scales,src bias,u32 m,u32 k,u32 n){
 if(k>4096)__builtin_trap();
 for(u32 col=0;col<n;col+=8){
  expand(w+col,scales+col,n,k);
  f4 b0=load(bias+col),b1=load(bias+col+4);
  for(u32 row=0;row<m;row+=4){
   f4 a0=b0,a1=b1,b2=b0,b3=b1,c0=b0,c1=b1,d0=b0,d1=b1;
   src a=x+row*k,b=row+1<m?a+k:a,c=row+2<m?b+k:a,d=row+3<m?c+k:a;
   for(u32 j=0;j<k;j++){
    f4 v=load(panel+j*8),u=load(panel+j*8+4);
    a0+=a[j]*v;a1+=a[j]*u;
    b2+=b[j]*v;b3+=b[j]*u;
    c0+=c[j]*v;c1+=c[j]*u;
    d0+=d[j]*v;d1+=d[j]*u;
   }
   float *y=out+row*n+col;
   store(y,a0);store(y+4,a1);
   if(row+1<m){store(y+n,b2);store(y+n+4,b3);}
   if(row+2<m){store(y+n*2,c0);store(y+n*2+4,c1);}
   if(row+3<m){store(y+n*3,d0);store(y+n*3+4,d1);}
  }
 }
}
EXPORT void norm(float *out,src x,src w,src bias,u32 rows,u32 size,u32 mode,u32 base){
 out+=base;
 for(u32 r=0;r<rows;r++,out+=size,x+=size){
  f4 sum={0},squares={0};
  for(u32 j=0;j<size;j+=4){
   f4 v=load(x+j);
   sum+=v;squares+=v*v;
  }
  float mean=(mode==0||mode>=3)?total(sum)/size:0;
  float eps=(mode==4)?1e-12f:(mode==1)?1e-6f:(mode==2)?1e-24f:1e-5f;
  float inv=1.f/__builtin_sqrtf(max(total(squares)/size-mean*mean,0)+eps);
  for(u32 j=0;j<size;j+=4){
   f4 v=(load(x+j)-mean)*inv;
   if(mode!=3)v*=load(w+j);
   if(mode==0||mode==4)v+=load(bias+j);
   store(out+j,v);
  }
 }
}
EXPORT void activation(float *restrict out,src x,src y,u32 n,u32 kind,u32 size){
 n*=4;size*=4;
 if(kind==0){for(u32 i=0;i<n;i++)out[i]=x[i]+y[i];return;}
 if(kind==1){
  for(u32 i=0;i<n;i++){
   float v=x[i],t=1/(1+.3275911f*__builtin_fabsf(v)*.70710678f);
   float c=((((1.061405429f*t-1.453152027f)*t+1.421413741f)*t-.284496736f)*t+.254829592f)*t;
   out[i]=.5f*v*(1+(v<0?-1.f:1.f)*(1-c*ex(-.5f*v*v)));
  }
 }else if(kind==2){
  for(u32 i=0;i<n;i++)out[i]=x[i]*logistic(x[i]);
 }else for(u32 i=0;i<n;i+=size,x+=2*size)for(u32 j=0;j<size;j++){
  float v=x[j],z=x[j+size];
  out[i+j]=(kind==5?v:v*z)*logistic(kind==3?v:z);
 }
}
EXPORT void rope(float *out,src angles,u32 n,u32 heads,u32 length){
 u32 d=heads*64;
 for(u32 r=0;r<n/d;r++,out+=3*d){
  src a=angles+(r%length)*64;
  for(u32 k=0;k<d*2;k+=2){
   float x=out[k],y=out[k+1],co=a[k%64],si=a[k%64+1];
   out[k]=x*co-y*si;out[k+1]=y*co+x*si;
  }
 }
}
static float scores[1600];
static float keyData[1600*64],valueData[1600*64];
static inline void attend(float *out,src kv,src q,src bias,u32 rows,u32 keys,u32 heads,u32 batches,u32 gated,u32 type){
 u32 width=type?32:64,spec=type==1;
 if(keys>1600)__builtin_trap();
 for(u32 b=0;b<batches;b++)for(u32 h=0;h<heads;h++){
  for(u32 j=0;j<keys;j++){
   u32 idx=spec?((b*keys+j)*heads+h)*2*width:((3*(b*keys+j)+1)*heads+h)*width;
   for(u32 k=0;k<width;k+=4){
    store(keyData+j*width+k,load(kv+idx+k));
    store(valueData+j*width+k,load(kv+idx+(spec?1:heads)*width+k));
   }
  }
  for(u32 t=0;t<rows;t++){
   u32 token=b*rows+t;
   src query=spec?q+(h*rows+t)*width:kv+(token*3*heads+h)*width;
   float peak=-3.4e38f;
   for(u32 j=0;j<keys;j++){
    f4 d={0};
    for(u32 k=0;k<width;k+=4)d+=load(query+k)*load(keyData+j*width+k);
    float z=total(d)*(type?.1767766953f:.125f)+(spec?bias[(h*rows+t)*keys+j]:0);
    scores[j]=z;peak=max(peak,z);
   }
   float sums[64]={0},sum=0;
   for(u32 j=0;j<keys;j++){
    float v=ex(scores[j]-peak);
    sum+=v;
    for(u32 k=0;k<width;k+=4)store(sums+k,load(sums+k)+load(valueData+j*width+k)*v);
   }
   float g=gated?logistic(bias[token*8+h]):1;
   float *dst=out+(token*heads+h)*width;
   for(u32 k=0;k<width;k+=4){
    f4 v=load(sums+k)*(g/sum);
    if(gated)v+=load(valueData+t*width+k)*(q[h]*g);
    store(dst+k,v);
   }
  }
 }
}
EXPORT void attention(float *out,src kv,src gain,src gate,u32 n,u32 k,u32 h,u32 b,u32 g){attend(out,kv,gain,gate,n,k,h,b,g,0);}
EXPORT void sentence(float *out,src kv,u32 n){attend(out,kv,0,0,n,n,12,1,0,2);}
EXPORT void spectral(float *out,src kv,src q,src bias,u32 n,u32 k,u32 h,u32 b){attend(out,kv,q,bias,n,k,h,b,0,1);}

EXPORT void pool(float *out,src x,u32 n,u32 steps){
 for(u32 t=0;t<n/1024;t++){
  float pos=max(0,min(steps-1,(t*240.f-479.5f)/960.f));
  u32 left=pos,right=left+1<steps?left+1:left;
  for(u32 i=0;i<1024;i++){
   src a=x+(left*1024+i)*8,b=x+(right*1024+i)*8;
   f4 x0=load(a)+load(a+4),x1=load(b)+load(b+4);
   out[t*1024+i]=total(x0+(x1-x0)*(pos-left))*.125f;
  }
 }
}
EXPORT void mixLayers(float *out,src x,src w,src bias,u32 n,u32 stride,u32 frames){
 for(u32 i=0;i<n*4;i+=4){
  u32 chan=i%1024,r=(i/1024)*stride;
  f4 v=load(bias+chan);
  for(u32 k=0;k<25;k++)v+=load(x+(k*frames+r)*1024+chan)*load(w+k*1024+chan);
  store(out+i,v);
 }
}
EXPORT void depth(float *out,src x,src w,src b,u32 n,u32 length,u32 width){
 for(u32 i=0;i<n;i+=384)for(u32 c=0;c<384;c++){
  u32 t=(i/384)%length;
  float v=b[c];
  for(u32 j=0;j<width;j++)if(t+j-width/2<length)v+=x[i+c+(j-width/2)*384]*w[c*width+j];
  out[i+c]=v;
 }
}
EXPORT void unfold(float *out,src x,u32 n,u32 width,u32 channels,u32 frames,u32 start,u32 stride){
 for(u32 i=0;i<n/stride;i++,out+=4*stride){
  for(u32 j=0;j<9;j++){
   u32 t=i/width+start+j/3-1,f=i%width+j%3-1;
   float *dest=out+j*channels;
   if(t<frames&&f<width){
    src from=x+(t*width+f)*channels;
    for(u32 k=0;k<channels;k+=4)store(dest+k,load(from+k));
   }else for(u32 k=0;k<channels;k++)dest[k]=0;
  }
  for(u32 j=9*channels;j<4*stride;j++)out[j]=0;
 }
}
EXPORT void copy(float *out,src x,u32 n,u32 dest,u32 begin){
 for(u32 i=0;i<n*4;i+=4)store(out+dest*4+i,load(x+begin*4+i));
}
EXPORT void gather(float *out,const u16 *x,u32 n,u32 frames,u32 start,u32 time){
 for(u32 i=0;i<n/192;i++){
  u32 row=time?(i%frames)*128+start+i/frames:start*128+i;
  for(u32 j=0;j<384;j++)out[i*384+j]=unpack(x[row*384+j]);
 }
}
EXPORT void packTile(u16 *out,src x,src res,u32 n,u32 frames,u32 start,u32 time,u32 residual){
 for(u32 i=0;i<n/192;i++){
  u32 t=time?i%frames:start+i/128,band=time?start+i/frames:i%128;
  for(u32 j=0;j<384;j++)out[(t*128+band)*384+j]=pack(x[i*384+j]+(t<residual?res[t*384+j]:0));
 }
}
EXPORT void down(float *out,const u16 *x,src w,src b,u32 n,u32 frames,u32 start){
 for(u32 i=0;i<n*2;i++){
  u32 c=i%384,f=(start+i/49152)*2;
  float v=b[c];
  for(u32 k=0;k<5;k++)if(f+k-2<frames)v+=unpack(x[(f+k-2)*49152+i%49152])*w[c*5+k];
  out[i]=v;
 }
}
EXPORT void up(u16 *out,const u16 *x,src skip,u32 n,u32 frames,u32 start){
 for(u32 i=0;i<n*2;i++){
  u32 t=start+i/49152,j=t/2*49152+i%49152;
  float v=unpack(x[j]);
  if(t%2&&t/2+1<frames)v=.5f*(v+unpack(x[j+49152]));
  out[start*49152+i]=pack(v+skip[i]);
 }
}
