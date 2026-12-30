// Local light transport through the perforated backplate. Coordinates use
// the same physical proportions as the CSS bevels (six units per pitch).
// Only the small patch under the torch is rendered, only during a pass.
function buildGrilleLight(){
 const screen=document.createElement('canvas')
 if(!screen.getContext)return null
 const gl=screen.getContext('webgl2',{alpha:true,premultipliedAlpha:true,antialias:false,depth:false,stencil:false})
 if(!gl)return null
 function link(vertex:string,fragment:string){
  const program=gl.createProgram()
  if(!program)return null
  for(const [kind,source] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]] as const){
   const shader=gl.createShader(kind)
   if(!shader)return null
   gl.shaderSource(shader,source);gl.compileShader(shader)
   gl.attachShader(program,shader);gl.deleteShader(shader)
  }
  gl.linkProgram(program)
  if(!gl.getProgramParameter(program,gl.LINK_STATUS))return null
  const locate=(name:string)=>gl.getUniformLocation(program,name)
  return {program,patch:locate('patchInfo'),aim:locate('aim'),bulb:locate('bulb'),energy:locate('exposure'),focus:locate('focus')}
 }
 const optics=`
   precision highp float;
   uniform vec4 patchInfo;  // origin, physical pixel size, buffer height
   uniform vec4 aim;        // focal point on the sheet and beam slope
   uniform vec4 bulb;       // height, beam radius, dimmer and colour
   uniform float exposure,focus;
   const float bore=1.55;
   // The focused beam has a small, continuous on-axis hotspot. Let it
   // cover several neighbours even if the pointer falls on solid metal.
   float hotspot(vec2 d){return focus*exp(-dot(d,d)/79.);}
   // Projected cone of light in the plane of the sheet. Its two coaxial
   // lobes match the 11 and 27 degree half-angles of the Cycles reference.
   float irradiance(vec2 d){
    vec3 axis=normalize(vec3(aim.zw,1.));
    vec3 ray=vec3(d+aim.zw*bulb.x,bulb.x);
    float cosine=bulb.x*inversesqrt(dot(ray,ray));
    float axial=dot(ray,axis),lateral=dot(d,axis.xy);
    float transverse2=max(0.,dot(d,d)-lateral*lateral);
    float radius=bulb.y*axial/bulb.x;
    if(axial<=0.||transverse2>=radius*radius)return 0.;
    float c=inversesqrt(1.+.509525*.509525*transverse2/(radius*radius));
    float spot=smoothstep(.981627,.999449,c);
    float spill=smoothstep(.891007,1.,c);
    // Inverse square distance and projected area of the receiver.
    float watt=1.563*(spot+.118*spill)*exposure*cosine*cosine*cosine;
    return watt*(1.+.92*hotspot(d))*(1.-smoothstep(270.,333.,length(d)));
   }`
 const sheet=link(`#version 300 es
   void main(){
    vec2 corner=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
    gl_Position=vec4(2.0*corner-1.0,0.0,1.0);
   }`,`#version 300 es
   ${optics}
   uniform vec3 trail[3];    // stepped glints on the diffusing screen
   out vec4 light;
   const vec2 pitch=vec2(6.,10.);
   // A section through the plate, measured back from the front lip.
   // The frosted insert sits inside the bore, just under the front bevel.
   const float thickness=1.18, insertDepth=.24, chamfer=.12;
   float aperture(float r,float aa){return 1.-smoothstep(bore-aa,bore+aa,r);}
   float glint(vec2 d,float aa){
    return 1.-smoothstep(1.-aa,1.+aa,max(abs(d.x),abs(d.y)));
   }
   vec3 displayRGB(vec3 c){
    return mix(12.92*c,1.055*pow(max(c,vec3(0.)),vec3(1./2.4))-.055,step(vec3(.0031308),c));
   }
   void main(){
    vec2 p=patchInfo.xy+vec2(gl_FragCoord.x,patchInfo.w-gl_FragCoord.y)*patchInfo.z;
    vec2 delta=p-aim.xy;
    float power=irradiance(delta);
    if(power<=0.){light=vec4(0.);return;}
    // The metal is opaque. Ray-test the near opening, throat and rear
    // chamfer of this same hole. The beam cannot leak into its neighbour.
    vec2 a=mod(p+pitch*.5,pitch)-pitch*.5;
    vec2 b=mod(p,pitch)-pitch*.5;
    vec2 q=dot(a,a)<dot(b,b)?a:b;
    float aa=.62*patchInfo.z;
    float face=aperture(length(q),aa);
    if(face<=0.){light=vec4(0.);return;}
    vec2 slope=aim.zw+delta/bulb.x;
    vec2 rear=q-(thickness-insertDepth)*slope;
    float throat=max(length(rear+chamfer*slope),length(rear)-chamfer);
    // The finite source softens only the shadow edge inside the opening.
    float back=aperture(throat,length(vec2(aa,.055)));
    float through=min(face,back);
    float umbra=face-through;
    float grain=trail[0].z>0.?glint(delta,aa):0.;
    for(int i=0;i<3;i++)grain+=trail[i].z*glint(delta-trail[i].xy,aa);
    vec3 tint=mix(vec3(.83,.91,1.),vec3(1.,.56,.21),bulb.w);
    vec3 rgb=displayRGB(min(vec3(1.),tint*power*(1.+.22*grain)));
    // Premultiplied output preserves the existing room light on the
    // solid face. Only the inside wall falls into shadow as the lamp tilts.
    float opacity=through*max(rgb.r,rgb.b)+umbra*smoothstep(0.,.35,power)*.91;
    light=vec4(through*rgb,opacity)*bulb.z;
   }`)
 // A fraction of the light passes straight through the diffusing insert.
 // Each aperture emits a widening cone of forward-scattered light into
 // the air. Render its projected footprint in one instanced pass.
 const shafts=link(`#version 300 es
   ${optics}
   out vec2 local;
   flat out vec3 beam;
   // Tiny variations in the insert are fixed to the metal, never to a
   // frame or a moving texture. Adjacent holes brighten in succession.
   float grain(ivec2 cell){
    uvec2 p=uvec2(cell);
    uint n=p.x*0x9e3779b9u+p.y*0x85ebca6bu;
    n=(n^(n>>16u))*0x7feb352du;
    n=(n^(n>>15u))*0x846ca68bu;
    return float(n^(n>>16u))/4294967296.;
   }
   void main(){
    gl_Position=vec4(2.,2.,0.,1.);
    int row=int(round(aim.y/5.))+gl_InstanceID/91-54;
    int col=int(round(aim.x/6.))+gl_InstanceID%91-45;
    float pore=grain(ivec2(col,row));
    vec2 hole=vec2(float(6*col+3*(row&1)),float(5*row));
    vec2 offset=hole-aim.xy;
    if(pore<.76&&(focus<.01||dot(offset,offset)>576.))return;
    float centre=hotspot(offset);
    float flux=irradiance(offset)*(1.-smoothstep(210.,264.,length(offset)));
    if(flux<.001)return;
    vec2 slope=aim.zw+offset/bulb.x;
    float lean=length(slope);
    vec2 tangent=lean>.0001?slope/lean:vec2(1.,0.);
    // Cross-section visible to the lamp = overlap of two circular stops.
    float k=min(1.,.82*lean/(2.*bore));
    float openArea=.63662*(acos(k)-k*sqrt(1.-k*k));
    float clear=pow(pore,56.);
    float scatter=flux*openArea;
    float depth=(200.+188.*grain(ivec2(row,-col-1)))*clamp(bulb.x/345.,.54,1.2);
    float reach=min(246.,lean*depth);
    float strength=scatter*(.76*centre+(pore<.76?0.:.052+8.5*clear));
    float spark=scatter*(1.27*centre+(pore<.76?0.:.06+2.55*pow(pore,8.)));
    if(strength+spark<.012)return;
    // Trace along the ray through the centroid of the unshadowed area.
    vec2 origin=hole+.41*slope;
    beam=vec3(reach,strength,spark);
    local=vec2((gl_VertexID&1)==0?-12.:reach+12.,gl_VertexID<2?-23.:23.);
    vec2 pos=origin+tangent*local.x+vec2(-tangent.y,tangent.x)*local.y;
    vec2 clip=(pos-patchInfo.xy)/(patchInfo.w*patchInfo.z)*2.-1.;
    gl_Position=vec4(clip.x,-clip.y,0.,1.);
   }`,`#version 300 es
   precision highp float;
   uniform vec4 patchInfo,aim,bulb;
   in vec2 local;
   flat in vec3 beam;
   out vec4 light;
   void main(){
    float reach=beam.x;
    float along=max(0.,local.x);
    float f=along/max(.1,reach);
    float r=length(vec2(min(0.,local.x),local.y));
    // Projected pencil of light. The luminous core widens into a penumbra
    // as the finite emitter recedes, and fades with distance in the air.
    float w=1.24+.012*along;
    float haze=4.15+.031*along;
    float fade=(1.-smoothstep(.38,1.,f))*exp(-1.58*f);
    float line=beam.y*fade*smoothstep(0.,18.,reach);
    float filament=exp(-r*r/(w*w))*line;
    float halo=exp(-r*r/(haze*haze))*line;
    float r2=dot(local,local);
    float bloom=beam.z*(.81*exp(-r2/5.)+.265*exp(-r2/31.));
    vec3 amber=mix(vec3(1.,.59,.07),vec3(1.,.35,.015),bulb.w);
    vec3 hot=mix(vec3(1.,.94,.62),vec3(1.,.73,.09),bulb.w);
    vec3 energy=hot*(filament+bloom)+amber*(.32*halo+.28*bloom);
    energy+=vec3(1.,1.,.88)*max(0.,filament+.56*bloom-.74)*.86;
    vec2 p=patchInfo.xy+vec2(gl_FragCoord.x,patchInfo.w-gl_FragCoord.y)*patchInfo.z;
    float limit=1.-smoothstep(263.,332.,length(p-aim.xy));
    vec3 rgb=min(energy*sqrt(bulb.z),vec3(1.))*sqrt(bulb.z)*limit;
    light=vec4(rgb,rgb.r);
   }`)
 if(!sheet||!shafts)return null
 const trail=gl.getUniformLocation(sheet.program,'trail[0]')
 const cells=new Float32Array(9)
 screen.className='grilleOptics'
 gl.disable(gl.DITHER)
 const extent=672
 return {
  screen,
  begin(){
   if(gl.isContextLost())return false
   const pixels=Math.round(extent*(window.devicePixelRatio||1))
   if(screen.width!==pixels||screen.height!==pixels){screen.width=pixels;screen.height=pixels}
   gl.viewport(0,0,pixels,pixels)
   screen.style.width=screen.style.height=extent+'px'
   return true
  },
  draw({x,y,tx,ty,height,radius,power,exposure=1,focus=0},warm,tail=[]){
   if(gl.isContextLost())return false
   const unit=extent/screen.width
   // Snap only the canvas backing store. Fractional light positions remain
   // continuous and no stationary aperture moves when the patch moves.
   const left=Math.round((x-extent/2)/unit)*unit,top=Math.round((y-extent/2)/unit)*unit
   screen.style.transform='translate3d('+left+'px,'+top+'px,0)'
   function bind({program,patch,aim,bulb,energy,focus:spot}){
    gl.useProgram(program)
    gl.uniform4f(patch,left,top,unit,screen.height)
    gl.uniform4f(aim,x,y,tx,ty)
    gl.uniform4f(bulb,height,radius,power,warm?1:0)
    gl.uniform1f(energy,exposure)
    gl.uniform1f(spot,focus)
   }
   bind(sheet)
   cells.fill(0)
   for(let i=0;i<tail.length;i++)cells.set(tail[i],3*i)
   gl.uniform3fv(trail,cells)
   gl.drawArrays(gl.TRIANGLES,0,3)
   bind(shafts)
   gl.enable(gl.BLEND)
   gl.blendFunc(gl.ONE,gl.ONE)
   gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,91*109)
   gl.disable(gl.BLEND)
   return true
  }
 }
}


// Fallback for software-only browsers. The two CSS masks provide the
// occlusion. Stamp a precomputed pencil of light onto the same small patch
// instead of filtering or compositing a separate element for each hole.
function buildGrilleScatter(warm:boolean){
 const screen=document.createElement('canvas'),ctx=screen.getContext?.('2d')
 if(!ctx)return null
 const stamp=document.createElement('canvas')
 stamp.width=360;stamp.height=64
 const source=stamp.getContext('2d'),pixels=source.createImageData(stamp.width,stamp.height)
 for(let j=0;j<64;j++)for(let i=0;i<360;i++){
  const f=Math.max(0,i-16)/344
  const r2=((j-31.5)**2+Math.min(0,i-16)**2)/4
  const core=Math.exp(-r2/(1.24+2.08*f)**2)
  const fog=.34*Math.exp(-r2/(4.15+5.33*f)**2)
  const alpha=(core+fog)*(1-f)**2
  const offset=(j*360+i)*4
  pixels.data[offset]=255
  pixels.data[offset+1]=warm?106+core*92:166+core*85
  pixels.data[offset+2]=warm?4+core*32:18+core*135
  pixels.data[offset+3]=Math.min(255,Math.round(alpha*255))
 }
 source.putImageData(pixels,0,0)
 const size=672,dpr=window.devicePixelRatio||1
 screen.width=screen.height=Math.round(size*dpr)
 const unit=screen.width/size
 screen.className='grilleAir'
 screen.style.width=screen.style.height=size+'px'
 // Same fixed apertures as the accelerated path, with only the clearest
 // emitters retained to bound the cost of software compositing.
 function pore(x:number,y:number){
  let n=Math.imul(x,0x9e3779b9)+Math.imul(y,0x85ebca6b)
  n=Math.imul(n^(n>>>16),0x7feb352d)
  n=Math.imul(n^(n>>>15),0x846ca68b)
  return ((n^(n>>>16))>>>0)/4294967296
 }
 ctx.globalCompositeOperation='lighter'
 return {screen,draw({x,y,tx,ty,power,radius,height,exposure,focus=0}){
  const left=Math.round((x-size/2)*unit)/unit,top=Math.round((y-size/2)*unit)/unit
  screen.style.transform='translate3d('+left+'px,'+top+'px,0)'
  ctx.resetTransform()
  ctx.clearRect(0,0,screen.width,screen.height)
  const axis=Math.hypot(1,tx,ty)
  const range=Math.min(201,Math.ceil(radius*axis*axis))
  for(let j=Math.ceil((y-range)/5);j<=(y+range)/5;j++){
   for(let i=Math.ceil((x-range)/6);i<=(x+range)/6;i++){
    const seed=pore(i,j)
    const hx=i*6+3*(j&1),hy=5*j,dx=hx-x,dy=hy-y
    if(seed<.91&&(!focus||dx*dx+dy*dy>576))continue
    const centre=focus*Math.exp(-(dx*dx+dy*dy)/79)
    const tilt=(dx*tx+dy*ty)/axis
    const width=radius*(axis+tilt/height)
    const rr=(dx*dx+dy*dy-tilt*tilt)/(width*width)
    if(width<=0||rr>=1)continue
    const u=tx+dx/height,v=ty+dy/height,slope=Math.hypot(u,v)
    if(slope<.025)continue
    const lamp=1.56*exposure*(Math.max(0,1-rr*6.9)+.118*(1-rr)**2)
    let gain=lamp*(1-.34*slope)*power*(1+.92*centre)*(.76*centre+(seed<.91?0:.08+8.5*seed**56))/(1+slope*slope)**1.5
    if(gain<.018)continue
    const reach=Math.min(246,320-Math.hypot(dx,dy),slope*(200+188*pore(j,-i-1))*Math.min(1.2,height/345))
    const c=u*unit/slope,s=v*unit/slope
    ctx.setTransform(c,s,-s,c,(hx+.41*u-left)*unit,(hy+.41*v-top)*unit)
    for(gain=Math.min(4,gain);gain>.01;gain--){
     ctx.globalAlpha=Math.min(1,gain)
     ctx.drawImage(stamp,-reach*.0465,-16,reach*1.0465,32)
    }
   }
  }
 }}
}
