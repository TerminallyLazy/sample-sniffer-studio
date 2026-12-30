// A path represents an actual placement. Its handles rise from the source
// midpoint, then fall onto the midpoint of the audible, trimmed occurrence.
function linkCurve(x,y,X,Y){
 const rise=(Y-y)*.59
 return [x,y,x,y+rise,X,Y-rise,X,Y]
}
function alongCurve(path,t){
 const v=1-t,a=v*v*v,b=3*t*v*v,c=3*t*t*v,d=t*t*t
 return [a*path[0]+b*path[2]+c*path[4]+d*path[6],a*path[1]+b*path[3]+c*path[5]+d*path[7]]
}
function film(cv,hi=2){
 const w=cv.clientWidth,h=cv.clientHeight,d=Math.min(hi,3800/(w||1),1750/(h||1))
 if(!w||!h)return
 const W=Math.ceil(w*d),H=Math.ceil(h*d)
 if(cv.width!==W||cv.height!==H){cv.width=W;cv.height=H}
 const g=cv.getContext('2d')
 g.setTransform(W/w,0,0,H/h,0,0);g.clearRect(0,0,w,h)
 return g
}
function traceSamples(pcm,from,to,n){
 const data=new Float32Array(n*2)
 // Read every sample. Subsampling large bins drops single-frame transients.
 const inc=(to-from)/n,left=Array.isArray(pcm)?pcm[0]:pcm,right=Array.isArray(pcm)?pcm[1]:null
 for(let j=0;j<n;j++){
   const l=Math.max(0,Math.floor(from+j*inc)),r=Math.min(left.length,Math.ceil(from+(j+1)*inc))
   let m=0,power=0,k=0
   for(let i=l;i<r;i++){
     const a=left[i],b=right?right[i]:a
     m=Math.max(m,Math.abs(a),Math.abs(b));power+=(a*a+b*b)/2;k++
   }
   data[j*2]=m;data[j*2+1]=Math.sqrt(power/(k||1))
 }
 return data
}
const tracePaint=(()=>{
 let paths=[],selectedPath='',hot='',lit='',position=-1,streamCtx
 let byId=new Map(), cache=new WeakMap()
 function air(){
   const cv=$('dust'),w=cv.clientWidth,h=cv.clientHeight,g=film(cv,1.5)
   if(!g)return
   g.fillStyle='#a9edff'
   for(let i=1;i<32;i++){
     const x=i*w/32
     for(let j=1;j<10;j++){
       const y=j*h/10
       g.globalAlpha=i%4===0?.22:.075
       g.fillRect(x-2,y,4,.7);g.fillRect(x,y-2,.7,4)
     }
   }
   g.globalAlpha=1
 }
 // Draw peak/RMS bands separately. All three listening modes use the same
 // vertical units. Reading time comes from the actual sample index.
 function track(plate,pcm,from,to,marks,solo){
   const cv=plate.querySelector('.display'),w=cv.clientWidth,h=cv.clientHeight,g=film(cv,2.4)
   if(!g||!pcm)return
   const n=Math.ceil(w*1.35),delta=w/n
   let rows=cache.get(pcm)
   if(!rows){rows=new Map();cache.set(pcm,rows)}
   const key=[n,frame(from),frame(to)].join('/')
   let data=rows.get(key)
   if(!data){
     if(rows.size>=4)rows.clear()
     data=traceSamples(pcm,frame(from),frame(to),n)
     rows.set(key,data)
   }
   const mid=h*.535
   g.fillStyle='#a4dcff19'
   for(let x=0;x<w;x+=w/64)g.fillRect(x,0,.55,h)
   for(let y=0;y<h;y+=h/6)g.fillRect(0,y,w,.48)
   let paletteByX=Array(n).fill('#9bc6db')
   for(const m of marks){
     const c=solo&&m.sid!==solo?'#315169':m.quiet?'#58798f':colorOf(m.sid)
     paletteByX.fill(c,Math.max(0,Math.floor(n*m.x)),Math.min(n,Math.ceil(n*(m.x+m.w))))
   }
   g.save();g.translate(0,mid)
   for(let i=0;i<n;i++){
     const x=i*delta,col=paletteByX[i]
     const v=Math.max(.45,h*.416*Math.min(1,1.09*data[2*i]+.42*data[2*i+1])),r=Math.min(v,h*.50*data[2*i+1])
     g.fillStyle=col;g.globalAlpha=.27;g.fillRect(x,-v,delta+.21,v*2)
     g.globalAlpha=.90;g.fillRect(x,-v*.83,delta+.08,v*1.66)
     g.globalAlpha=.57;g.fillRect(x,-r,delta+.23,r*2)
     if(i%3!==1){
       g.fillStyle='#efffff';g.globalAlpha=.4;g.fillRect(x,-r*.68,delta*.74,r*1.36)
     }
   }
   g.globalAlpha=.65;g.fillStyle='#ddfaff';g.fillRect(0,-.38,w,.76);g.restore()
 }
 // One curve per occurrence. The stream canvas is kept separate so changing
 // audio position need only redraw a single marker over the static routes.
 function drawRoute(g,path,focus){
   const [x,y,a,b,c,d,X,Y]=path.d
   g.beginPath();g.moveTo(x,y);g.bezierCurveTo(a,b,c,d,X,Y)
   g.lineCap='round';g.strokeStyle=path.col
   if(focus){
     g.globalAlpha=.16;g.lineWidth=5;g.stroke()
   }
   g.lineWidth=focus?2:paths.length>40?.85:1.25
   g.globalAlpha=path.quiet?.24:focus?.98:paths.length>40?.38:.67
   g.stroke();g.globalAlpha=1
 }
 function redraw(){
   const g=film($('pathways'),1.65)
   if(!g)return
   const top=byId.get(hot||lit||selectedPath)
   for(const path of paths)if(path!==top)drawRoute(g,path,false)
   if(top)drawRoute(g,top,true)
 }
 function layout(list,sel){
   paths=list;byId=new Map(list.map(p=>[p.id,p]))
   selectedPath=sel;hot='';lit='';position=-1
   $('hitPaths').innerHTML=list.map(({id,d,sid,at})=>'<path data-route="'+esc(id)+'" d="M'+d.slice(0,2).join(' ')+' C'+d.slice(2).join(' ')+'" stroke-width="'+(list.length>18?7:17)+'" stroke="transparent" fill="none"><title>Compare '+esc(sid)+' at '+timecode(at)+'</title></path>').join('')
   streamCtx=film($('stream'),1.65)
   redraw()
 }
 // Phase is sampled from the transport. Never advance a marker using wall
 // time, including during a paused story or a silent gap between clips.
 function pulse(id,phase=0){
   const path=byId.get(id)
   const next=path?.id||'',t=path?Math.min(1,Math.max(0,phase)):-1
   if(next===lit&&t===position)return
   const changed=next!==lit
   lit=next;position=t
   if(changed)redraw()
   const g=streamCtx
   if(!g)return
   g.clearRect(0,0,$('stream').clientWidth,$('stream').clientHeight)
   if(!path||reduced.matches||!Number.isFinite(t))return
   const [x,y]=alongCurve(path.d,t)
   g.beginPath();g.arc(x,y,4,0,Math.PI*2)
   g.fillStyle='#fcffff';g.fill()
   g.lineWidth=2;g.strokeStyle=path.col;g.stroke()
 }
 function clear(){
   cache=new WeakMap()
   layout([],'')
 }
 return {track,air,layout,pulse,clear,highlight(id){if(hot===id)return;hot=id;redraw()}}
})()
