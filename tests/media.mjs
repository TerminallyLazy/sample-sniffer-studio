import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'

const read=name=>readFileSync(new URL('../src/'+name,import.meta.url),'utf8')
const js=src=>stripTypeScriptTypes(src)
const load=new Function('document','URL',[read('dsp.js'),js(read('state.ts')),js(read('agent.ts').split('function reviewPacket')[0]),
 js(read('investigate.ts').split('type TrackChoice')[0]),`
 const pcm=Float32Array.from({length:44100*2},(_,i)=>.55*Math.sin(i/15))
 p={...empty(),target:{id:'song',name:'Synthetic',pcm},refs:[{id:'r1',name:'Synthetic reference',pcm:pcm.slice(0,44100)}],
 slices:[{id:'s1',asset:'r1',start:0,end:.25}],clips:[{id:'one',slice:'s1',at:.2,gain:1,rate:1,pitch:0,reverse:true}]}
 return {investigationMedia,bindStudioFile,hasStudioVideo,p,mix,encodeWav}`].join('\n'))
const wav=data=>Buffer.from(data.wav,'base64')
test('Agent windows use recording IDs, clamp to the recording end and retain precise sample bounds',async()=>{
 const m=load()
 for (const [asset,pcm] of [['song',m.p.target.pcm],['target',m.p.target.pcm],['r1',m.p.refs[0].pcm],['rebuild',m.mix()]]){
  const result=await m.investigationMedia({asset,start:.21,duration:12})
  assert.deepEqual(result.stills,[])
  assert.equal(result.start,.21)
  assert.equal(result.duration,pcm.length/44100-.21)
  assert.deepEqual(wav(result),Buffer.from(m.encodeWav(pcm.subarray(Math.round(.21*44100)))))
  assert.equal(wav(result).readUInt32LE(24),44100)
 }
})
test('Out-of-project media, negative offsets and oversized windows are refused',async()=>{
 const m=load()
 for(const args of [{asset:'mystery'},{start:2},{start:-1},{start:NaN},{duration:0},{duration:12.01}]){
  await assert.rejects(m.investigationMedia({asset:'target',start:0,duration:1,...args}))
 }
})
test('A missing video never discards an authorized WAV or invents frames',async()=>{
 const m=load(),media=await m.investigationMedia({asset:'target',start:0,duration:1,frames:true})
 assert.deepEqual(media.stills,[])
 assert.ok(media.wav)
 assert.match(media.videoNotice,/No video/)
})
test('Video is opt-in. Only requested recording yields timestamped JPEGs and media URLs are released',async()=>{
 let urls=0,draws=0,fail=false
 class Video extends EventTarget{
  videoWidth=1280;videoHeight=720;duration=2
  set src(url){this.dispatchEvent(new Event('loadeddata'))}
  set currentTime(value){this.time=value;this.dispatchEvent(new Event(fail?'error':'seeked'))}
  get currentTime(){return this.time}
  pause(){}removeAttribute(){}load(){}
 }
 const ctx={drawImage(v,x,y,w,h){assert.equal(w,480);assert.equal(h,270);draws++}}
 const m=load({createElement(type){return type==='video'?new Video():{getContext:()=>ctx,toDataURL:()=>'data:image/jpeg;base64,/9j/2Q=='}}},{createObjectURL(){urls++;return 'blob:test'},revokeObjectURL(){urls--}})
 m.bindStudioFile(m.p.target,{name:'clip.webm',type:'video/webm'})
 assert.ok(m.hasStudioVideo('song')&&m.hasStudioVideo('target'))
 assert.ok(!m.hasStudioVideo('r1')&&!m.hasStudioVideo('rebuild'))
 const req={asset:'target',start:0,duration:2}
 assert.deepEqual((await m.investigationMedia(req)).stills,[]);assert.equal(urls,0);assert.equal(draws,0)
 const result=await m.investigationMedia({...req,frames:true})
 assert.deepEqual(result.stills.map(x=>x.time),[.25,.75,1.25,1.75])
 assert.equal(result.stills[0].data,'/9j/2Q==');assert.equal(draws,4);assert.equal(urls,0)
 fail=true
 const fallback=await m.investigationMedia({...req,frames:true})
 assert.deepEqual(fallback.stills,[])
 assert.equal(fallback.wav,result.wav)
 assert.match(fallback.videoNotice,/could not be decoded/)
 assert.equal(urls,0)
})
