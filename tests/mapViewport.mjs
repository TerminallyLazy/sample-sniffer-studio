import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
const source=stripTypeScriptTypes(readFileSync(new URL('../src/mapViewport.ts',import.meta.url),'utf8'))
const {mapSpan,mapZoomAt,mapRatio,mapLanding,mapVisible,mapSourceWindow,mapFocusedSource,mapFocalWindow,mapReveal}=
 Function('clamp',source+';return {mapSpan,mapZoomAt,mapRatio,mapLanding,mapVisible,mapSourceWindow,mapFocusedSource,mapFocalWindow,mapReveal}')((x,a,b)=>Math.min(b,Math.max(a,x)))
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,a+' ≠ '+b)
test('Zoom preserves target time under the pointer, stops at real bounds and fits in one step',()=>{
 const full=mapSpan(100)
 const mid=mapZoomAt(100,full,2,.35)
 near(mid.lo,17.5)
 near(mapRatio(mid,35),.35)
 assert.deepEqual(mapZoomAt(100,mid,.25,.35),full)
 near(mapSpan(100,600,10).hi,100)
 near(mapSpan(100,-300,10).lo,0)
 near(mapZoomAt(100,mid,10000,1).width,.2)
 near(mapSpan(.09).width,.09)
})
test('Repeated and reversed chops on a distant source clock remain visible in every target window',()=>{
 const first={at:10.57,duration:4.4,sourceStart:138.025,sourceEnd:142.232}
 const earlier={at:13,duration:.75,sourceStart:1,sourceEnd:1.7,reverse:true}
 const next={...first,at:90}
 const axis=mapFocalWindow(99,first)
 near(mapRatio(axis,12.77),.5)
 const hits=[first,earlier,next].filter(m=>mapVisible(axis,m))
 assert.deepEqual(hits,[first,earlier])
 const source=mapSourceWindow(294,axis,hits)
 assert.ok(source.lo<=earlier.sourceStart&&source.hi>=first.sourceEnd)
 const single=mapSourceWindow(294,axis,[first])
 assert.ok(single.lo>120&&single.hi<160)
 assert.deepEqual(mapSourceWindow(294,mapSpan(99),hits),mapSpan(294))
 const jump=mapReveal(99,axis,next)
 assert.ok(jump.hi<=99&&jump.lo<90&&jump.hi>=94.4)
 assert.equal(mapReveal(99,jump,next),jump)
})
test('The same clipped landing box drives every strip, target highlight and selection',()=>{
 const axis=mapSpan(100,10,5)
 assert.deepEqual(mapLanding(axis,{at:4,duration:8}),{left:0,width:.4})
 const right=mapLanding(axis,{at:13,duration:8})
 near(right.left,.6);near(right.width,.4)
 assert.equal(mapLanding(axis,{at:7,duration:1}).width,0)
 assert.deepEqual(mapLanding(axis,{at:0,duration:30}),{left:0,width:1})
 assert.equal(mapVisible(axis,{at:15,duration:1}),false)
 assert.equal(mapVisible(axis,{at:9,duration:1}),false)
})

test('Focus expands an 80 ms cut on both sides even with distant neighbouring chops',()=>{
 const m={at:76.28,duration:.08,sourceStart:177.776,sourceEnd:177.857}
 const other={at:76.36,duration:.09,sourceStart:185.07,sourceEnd:185.16}
 const target=mapFocalWindow(99.156,m)
 const whole=mapSourceWindow(196.4,target,[m,other])
 const focus=mapFocusedSource(196.4,target,m)
 assert.ok(whole.hi>=other.sourceEnd&&whole.lo<=m.sourceStart)
 assert.ok(focus.hi>=m.sourceEnd&&focus.lo<=m.sourceStart&&focus.width<.4)
 assert.ok(Math.abs((m.sourceEnd-m.sourceStart)/focus.width-m.duration/target.width)<1e-6)
})
