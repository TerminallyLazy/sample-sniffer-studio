// Sampling is bounded to one centered Hann window per column. On long selections
// this is an overview, not a guarantee that every transient is represented.
const spectralView = (() => {
  const N=2048, M=N/2, rows=144, rate=44100
  const real=new Float32Array(M), imag=new Float32Array(M), energy=new Float32Array(M)
  const hann=new Float32Array(N), reverse=new Uint16Array(N)
  const co=new Float32Array(N/2), si=new Float32Array(N/2)
  const edge=new Float32Array(rows+1)
  for(let i=0;i<N;i++){
    hann[i]=.5-.5*Math.cos(2*Math.PI*i/N)
    reverse[i]=(reverse[i>>1]>>1)|((i&1)*(M>>1))
    if(i<N/2){co[i]=Math.cos(2*Math.PI*i/N);si[i]=-Math.sin(2*Math.PI*i/N)}
  }
  for(let y=0;y<=rows;y++)edge[y]=16000*Math.pow(1/400,y/rows)*N/rate

  function analyse(pcm:Float32Array,from:number,to:number,width:number){
    const out=new Uint8Array(width*rows)
    const scale=16/(N*N) // DC excluded, Hann coherent gain of 1/2
    for(let x=0;x<width;x++){
      const start=Math.round(from+(x+.5)*(to-from)/width)-N/2
      // Pack even and odd samples into one half-sized complex transform.
      for(let i=0;i<M;i++){
        const j=reverse[i], k=i*2
        real[j]=(pcm[start+k]||0)*hann[k]
        imag[j]=(pcm[start+k+1]||0)*hann[k+1]
      }
      for(let size=2;size<=M;size*=2){
        const half=size/2, step=N/size
        for(let base=0;base<M;base+=size){
          for(let i=base,t=0;i<base+half;i++,t+=step){
            const j=i+half
            const r=real[j]*co[t]-imag[j]*si[t], q=imag[j]*co[t]+real[j]*si[t]
            real[j]=real[i]-r; imag[j]=imag[i]-q
            real[i]+=r; imag[i]+=q
          }
        }
      }
      // Combine conjugate pairs to recover the positive-frequency power.
      for(let k=1;k<=Math.ceil(edge[0])+1;k++){
        const er=real[k]+real[M-k],ei=imag[k]-imag[M-k]
        const or=imag[k]+imag[M-k],oi=real[M-k]-real[k]
        const r=er+co[k]*or-si[k]*oi, i=ei+si[k]*or+co[k]*oi
        energy[k]=.25*(r*r+i*i)
      }
      for(let y=0;y<rows;y++){
        const lo=edge[y+1], hi=edge[y], center=(lo+hi)/2, b=Math.floor(center)
        // Interpolate narrow bass bands, keep the strongest bin in wider bands.
        let power=energy[b]+(center-b)*(energy[b+1]-energy[b])
        for(let k=Math.ceil(lo);k<hi;k++)power=Math.max(power,energy[k])
        const db=10*Math.log10(power*scale+1e-15)
        out[y*width+x]=Math.round(Math.max(0,Math.min(1,(db+84)/84))*255)
      }
    }
    return out
  }

  // Shared 8-bit intensity palette keeps CPU and GPU views consistent.
  const stops=[[0,6,13,21],[.18,10,28,41],[.36,11,77,84],[.51,34,171,157],
               [.63,255,145,58],[.78,255,198,104],[1,255,247,204]]
  const lut=new Uint8Array(256*4)
  for(let i=0,j=1;i<256;i++){
    const t=i/255
    while(t>stops[j][0])j++
    const a=stops[j-1],b=stops[j],f=(t-a[0])/(b[0]-a[0])
    for(let k=0;k<3;k++)lut[4*i+k]=Math.round(a[k+1]+f*(b[k+1]-a[k+1]))
    lut[4*i+3]=255
  }

  function initGPU(){
    const screen=document.createElement('canvas')
    const gl=screen.getContext('webgl2',{alpha:false,antialias:false,depth:false,stencil:false})
    if(!gl)return null
    const program=gl.createProgram()!
    for(const [type,code] of [
      [gl.VERTEX_SHADER,`#version 300 es
        out vec2 uv;
        void main(){
          vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
          uv=vec2(p.x,1.0-p.y);
          gl_Position=vec4(p*2.0-1.0,0.,1.);
        }`],
      [gl.FRAGMENT_SHADER,`#version 300 es
        precision highp float;
        in vec2 uv;
        uniform sampler2D levels,palette;
        out vec4 color;
        void main(){
          float amp=texture(levels,uv).r;
          color=texture(palette,vec2((amp*255.+.5)/256.,.5));
        }`]
    ] as const){
      const sh=gl.createShader(type)!
      gl.shaderSource(sh,code); gl.compileShader(sh); gl.attachShader(program,sh); gl.deleteShader(sh)
    }
    gl.linkProgram(program)
    if(!gl.getProgramParameter(program,gl.LINK_STATUS))return null
    gl.useProgram(program)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT,1)
    for(const [i,name] of ['levels','palette'].entries()){
      gl.activeTexture(gl.TEXTURE0+i)
      gl.bindTexture(gl.TEXTURE_2D,gl.createTexture())
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE)
      gl.uniform1i(gl.getUniformLocation(program,name),i)
    }
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,256,1,0,gl.RGBA,gl.UNSIGNED_BYTE,lut)
    gl.activeTexture(gl.TEXTURE0)
    screen.addEventListener('webglcontextlost',()=>{gpu=null})
    return (dest:CanvasRenderingContext2D,data:Uint8Array,w:number)=>{
      if(gl.isContextLost())return false
      screen.width=dest.canvas.width;screen.height=dest.canvas.height
      gl.viewport(0,0,screen.width,screen.height)
      gl.texImage2D(gl.TEXTURE_2D,0,gl.R8,w,rows,0,gl.RED,gl.UNSIGNED_BYTE,data)
      gl.drawArrays(gl.TRIANGLES,0,3)
      if(gl.isContextLost()||gl.getError()!==gl.NO_ERROR)return false
      dest.drawImage(screen,0,0)
      return true
    }
  }

  let gpu:ReturnType<typeof initGPU>|undefined
  let last:{pcm:Float32Array,from:number,to:number,bitmap:HTMLCanvasElement,data:Uint8Array}|undefined
  function paint(canvas:HTMLCanvasElement,pcm:Float32Array,from:number,to:number){
    if(!canvas||!canvas.offsetWidth||!canvas.offsetHeight||to<=from)return
    canvas.style.pointerEvents='none'
    canvas.setAttribute('aria-label','Target spectrum, 40 Hz at bottom to 16 kHz at top. Brighter colors indicate stronger audio.')
    const dpr=Math.min(2,window.devicePixelRatio||1)
    const width=canvas.width=Math.min(3072,Math.ceil(canvas.offsetWidth*dpr))
    const height=canvas.height=Math.min(512,Math.ceil(canvas.offsetHeight*dpr))
    const ctx=canvas.getContext('2d')!
    if(last&&last.pcm===pcm&&last.from===from&&last.to===to&&last.bitmap.width===width&&last.bitmap.height===height){
      ctx.drawImage(last.bitmap,0,0)
      return last.data
    }
    const w=Math.min(width,256,Math.max(1,Math.ceil((to-from)/64)))
    const data=analyse(pcm,from,to,w)
    const bitmap=document.createElement('canvas')
    bitmap.width=width;bitmap.height=height
    const dst=bitmap.getContext('2d')!
    let ready=false
    try{
      if(gpu===undefined)gpu=initGPU()
      if(gpu)ready=gpu(dst,data,w)
    }catch{gpu=null}
    if(!ready){
      const raw=document.createElement('canvas')
      raw.width=w;raw.height=rows
      const g=raw.getContext('2d')!,img=g.createImageData(w,rows)
      for(let i=0;i<data.length;i++){
        const k=data[i]*4
        img.data[4*i]=lut[k];img.data[4*i+1]=lut[k+1];img.data[4*i+2]=lut[k+2];img.data[4*i+3]=255
      }
      g.putImageData(img,0,0)
      dst.drawImage(raw,0,0,width,height)
    }
    last={pcm,from,to,bitmap,data}
    ctx.drawImage(bitmap,0,0)
    return data
  }
  return {paint,analyse}
})()

function paintSpectrum(canvas:HTMLCanvasElement,pcm:Float32Array,from:number,to:number){
  return spectralView.paint(canvas,pcm,from,to)
}
