import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const code=readFileSync(new URL('../src/desk.ts',import.meta.url),'utf8').split('const deskPointers')[0]
function desk(width,height,split=false) {
 const nodes={space:{clientWidth:width,clientHeight:height},plane:{}}
 const get=id=>nodes[id]??=( {style:{},id} )
 const clamp=(x,lo,hi)=>Math.max(lo,Math.min(x,hi))
 return Function('$','clamp','document',code+`
  syncDesk=()=>{};saveLayout=()=>{}
  return {tile(live){$('agent').hidden=!live;tileDesk(live);return visibleWindows().map(w=>{
   const {left,top,width,height}=w.style
   return [w.id,...[left,top,width,height].map(k=>parseFloat(k)*camera.k)]
  })},minSizes,zoomDesk,cam:()=>camera}
 `)(get,clamp,{body:{classList:{contains:key=>split&&key==='flowSplit'}}})
}
test('Desktop tiling keeps the crate, timeline, sampler, master and optional agent in view with no overlaps',()=>{
 for(const wide of [850,1024,1110,1280,1363,1440,1510,1560,1600,1920,2560,3840]){
  for(const tall of [415,596,618,720,800,1080,1728]){
   const d=desk(wide,tall)
   for(const live of [true,false]){
    const rects=d.tile(live)
    assert.equal(rects.length,live?5:4)
    for(const [idx,[id,x,y,w,h]] of rects.entries()){
     const label=id+' at '+wide+'×'+tall+' in '+rects.length+'-window layout'
     assert.ok(x>=0&&y>=0&&x+w<=wide&&y+h<=tall,label+' must fit')
     const [mw,mh]=d.minSizes[id]
     assert.ok(w/d.cam().k>=mw-.01&&h/d.cam().k>=mh-.01,label+' must fit all controls at '+w/d.cam().k+' × '+h/d.cam().k)
     for(const [name,a,b,c,e] of rects.slice(idx+1))assert.ok(x+w<=a||a+c<=x||y+h<=b||b+e<=y,label+' overlaps '+name)
    }
   }
  }
 }
})
test('Zoom keeps the world coordinate under a pointer fixed, including at the zoom limits',()=>{
 const d=desk(1363,815)
 d.tile(false)
 for (const k of [1.2,4,.01,1.4]){
  const before=d.cam(),pos=c=>[(400-c.x)/c.k,(308-c.y)/c.k]
  d.zoomDesk(k,400,308)
  assert.ok(pos(before).every((n,i)=>Math.abs(n-pos(d.cam())[i])<1e-6))
  assert.ok(d.cam().k<=2.6&&d.cam().k>=.24)
 }
})

test('Following shows the whole arrangement and both lower instruments alongside Trace',()=>{
 for(const width of [756,818,958,1152,1440])for(const height of [456,520,720,960]){
  const d=desk(width,height,true)
  const frames=d.tile(false),cam=d.cam()
  assert.deepEqual(frames.map(f=>f[0]),['arrangement','sampler','output'])
  for(const [i,[id,x,y,w,h]] of frames.entries()){
   assert(x+cam.x>=0&&x+cam.x+w<=width&&y+cam.y>=0&&y+cam.y+h<=height,id+' fits in its tile')
   assert(w/cam.k>=d.minSizes[id][0]-.01&&h/cam.k>=d.minSizes[id][1]-.01,id+' keeps all controls visible')
   for(const [name,a,b,c,e] of frames.slice(i+1))assert(x+w<=a||a+c<=x||y+h<=b||b+e<=y,id+' overlaps '+name)
  }
 }
})
