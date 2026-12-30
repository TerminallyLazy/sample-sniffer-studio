import {test} from 'node:test'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
import assert from 'node:assert/strict'

const read=file=>readFileSync(new URL('../src/'+file,import.meta.url),'utf8')
const mount=Function('window','document','ctx','events',[
 read('dsp.js'),read('forensics.js'),stripTypeScriptTypes(read('state.ts')),
 stripTypeScriptTypes(read('transport.ts').split('function clearHighlights')[0]),
 stripTypeScriptTypes(read('sniff.ts')),stripTypeScriptTypes(read('progress.ts')),stripTypeScriptTypes(read('displays.ts')),
 stripTypeScriptTypes(read('rack.ts').split("$('labPage').onclick")[0]),
 `
 let page='rack',device='sniff',captureHits=false
 const rackNames={mixer:'Mixer',sniff:'Sniff'},reduced={matches:true},runActive=()=>!!window.active,isFollowingStudio=()=>!!window.follow,
   icons={},padIndex=0,padTag=()=> 'A01',candidateRows=()=>window.leads||'',analyzeCrateItem=({asset})=>asset,nothing=()=>{},plate=()=>'',stopVoice=n=>n?.stop(),modes=nothing,
   stopPattern=nothing,updateCursors=nothing,paintSpectrum=nothing,displayWave=nothing,stopPadVoices=nothing,paintRack=()=>{if(device==='sniff')paintSniff()},
   studioBridge={},lastInvestigationAB=null,reviewSession=null,render=paintRack,
   fireSignal=channels=>{
     events.push(channels[0].length/44100)
     return window.voice=Object.assign(new EventTarget(),{stop(){this.stopped=true}})
   }
 const song=(id,len)=>({id,name:id,pcm:Float32Array.from({length:44100*len},(_,i)=>.4*Math.cos(i/49))})
 p={...empty(),target:song('Main song',8),refs:[song('Full reference',12),song('Other version',7)],range:[1,1.5]}
 context=ctx;looping=false
 resetSniff()
 sniffStart=1;sniffSpan=.5
 paintRack()
 return {p,goTrace(){leaveRack();page='map'},selectDevice,stopSniff,act:labAction,paintRack,sniffMatch,setPassage,get playing(){return playing},playLabRef,refTime,seekLabRef,togglePlay,tickSniff,currentTime,stopPreview,
    resetSniff,monitoring:()=>sniffMonitor,
    partialRank(){sniffRank={results:[{asset:p.refs[0].id,name:'Chosen version',sourceStart:null,scoreLabel:'Weak'}]};paintRack()},
    end(){node.onended()}}
 `
].join('\n'))

function setup(){
 const ui={},events=[]
 const document={querySelector(key){return this.getElementById(key)},querySelectorAll(){return []},getElementById(id){
  return ui[id]??={dataset:{},style:{},clientWidth:800,setAttribute(k,v){this[k]=v}}
 }}
 const ctx={currentTime:0,createBuffer(n,frames){return {frames,copyToChannel(){}}},
  createBufferSource(){return {connect(){},disconnect(){},stop(){},playbackRate:{},
   start(t,from,duration){events.push([this.buffer.frames/44100,from,duration])}}}}
 const listeners={},win={addEventListener(type,handler){listeners[type]=handler}}
 const studio=mount(win,document,ctx,events)
 return {studio,ui,ctx,events,win,listeners}
}
test('Sniff menu targets stay unique while the Trace timing toolbar is mounted',()=>{
 const {ui}=setup()
 const edit=Function('svg',stripTypeScriptTypes(read('passageEdit.ts').split('function writePassage')[0])+'\nreturn traceTimingTools()')(()=>'')
 const targets=[...ui.unit.innerHTML.matchAll(/popovertarget="([^"]+)"/g)].map(m=>m[1])
 assert.ok(targets.includes('passageTools'))
 const ids=[...(ui.unit.innerHTML+edit).matchAll(/\sid="([^"]+)"/g)].map(m=>m[1])
 for(const target of targets){
  assert.equal(ids.filter(id=>id===target).length,1,target)
  assert.ok(!read('passages.css').includes('#'+target),target+' must remain independent of Trace layout')
 }
})
test('Sniff song play ignores a half-second comparison and Arrange selection. Pause and seek retain song position.',()=>{
 const {studio,ui,ctx,events}=setup()
 studio.act('audTarget')
 assert.deepEqual(events.at(-1),[8,0,8])
 ctx.currentTime=2;studio.tickSniff()
 assert.equal(studio.currentTime(),2)
 assert.equal(ui.labTime.textContent,'00:02 / 00:08')
 assert.equal(ui.labPlay['aria-label'],'Pause full song')
 studio.act('audTarget')
 assert.equal(studio.playing,false)
 ctx.currentTime=7;studio.act('audTarget')
 assert.deepEqual(events.at(-1),[8,2,6])
 ui.labSong.onclick({offsetX:500})
 assert.deepEqual(events.at(-1),[8,5,3])
 studio.act('excerpt')
 assert.equal(events.at(-1),.5)
 assert.equal(studio.playing,false)
 assert.deepEqual(studio.p.range,[1,1.5])
})
test('Sniff references play the full recording and keep independent seek and pause cursors while testing',()=>{
 const {studio,ui,ctx,events}=setup(),[a,b]=studio.p.refs
 studio.act('audSource')
 assert.deepEqual(events.at(-1),[12,0,12])
 ctx.currentTime=4;studio.tickSniff()
 assert.equal(ui.labRefClock.textContent,'00:04 / 00:12')
 assert.equal(ui.labRefTime0.textContent,'00:04 / 00:12')
 studio.togglePlay()
 assert.equal(studio.refTime(a),4)
 studio.playLabRef(b)
 assert.deepEqual(events.at(-1),[7,0,7])
 studio.seekLabRef(b,2)
 assert.deepEqual(events.at(-1),[7,2,5])
 studio.playLabRef(a)
 assert.deepEqual(events.at(-1),[12,4,8])
 studio.end()
 assert.equal(studio.refTime(a),0)
 assert.equal(studio.refTime(b),2)
 studio.partialRank()
 for(const label of ['Full reference','Other version','Swap with song','Weak','data-drop-role="song"','data-drop-role="reference"']){
  assert.ok(ui.unit.innerHTML.includes(label),label)
 }
 studio.playLabRef(b)
 studio.act('audTarget')
 assert.deepEqual(events.at(-1),[8,0,8])
})
test('No references: find a separate passage, audition it and keep Analyze available',async()=>{
 const {studio,ui,events}=setup()
 const {target,refs}=studio.p
 refs.length=0
 const sr=44100
 target.pcm.fill(0)
 for(let j=0;j<sr/2;j++){
  const t=j/sr
  target.pcm[sr+j]=.5*Math.sin(2*Math.PI*(180*t+600*t*t))*(.6+.4*Math.cos(53*t))
 }
 studio.paintRack()
 assert.match(ui.unit.innerHTML,/Find repeat/)
 assert.equal(studio.act('agentSniff'),target)
 await studio.act('rank')
 assert.match(ui.unit.innerHTML,/No clear repeat in this song/)
 assert.equal(studio.sniffMatch(),undefined)
 target.pcm.copyWithin(5*sr,sr,1.5*sr)
 await studio.act('rank')
 let found=studio.sniffMatch()
 assert.equal(found.asset,target.id)
 assert.equal(found.sourceStart,5)
 assert.equal(found.sourceEnd,5.5)
 assert.match(ui.unit.innerHTML,/Source unknown/)
 studio.act('audSource')
 assert.equal(events.at(-1),.5)
 studio.setPassage(5,.5)
 await studio.act('rank')
 found=studio.sniffMatch()
 assert.equal(found.sourceStart,1)
 assert.equal(found.sourceEnd,1.5)
 assert.deepEqual(refs,[])
})
test('A YouTube lead appears without a recording and stays visible when references are present',()=>{
 const {studio,ui,win,listeners}=setup()
 const refs=studio.p.refs.splice(0)
 studio.paintRack()
 win.leads='<button>New lead</button>'
 listeners['studio-investigation']({detail:{kind:'youtube',message:'Candidate saved'}})
 assert.match(ui.unit.innerHTML,/New lead/)
 assert.doesNotMatch(ui.unit.innerHTML,/Drop reference here/)
 assert.equal(studio.p.refs.length,0)
 studio.p.refs.push(...refs)
 studio.paintRack()
 assert.match(ui.unit.innerHTML,/Full reference/)
 assert.match(ui.unit.innerHTML,/New lead/)
})

test('Monitoring survives reanalysis of the song and resets for different audio',()=>{
 const {studio,ui}=setup()
 ui.labListen.onchange({target:{checked:true}})
 studio.p.target={...studio.p.target}
 studio.resetSniff()
 assert(studio.monitoring())
 studio.p.target={...studio.p.target,pcm:studio.p.target.pcm.slice()}
 studio.resetSniff()
 assert.equal(studio.monitoring(),false)
})

test('Monitoring follows the audio independently of the screen and stops explicitly',()=>{
 const {studio,win,events,listeners,ui,ctx}=setup()
 const hear=asset=>listeners['studio-evidence']({detail:{kind:'audition',message:asset,asset,start:2,duration:2,pcm:new Float32Array(88200)}})
 win.active=win.follow=true
 hear('target')
 assert.deepEqual(events,[])
 ui.labListen.onchange({target:{checked:true}})
 hear('target')
 ctx.currentTime=.1;studio.tickSniff()
 assert.equal(ui.labSong['aria-valuenow'],'2.1')
 hear(studio.p.refs[0].id)
 const monitored=win.voice
 studio.goTrace()
 assert.ok(!monitored.stopped)
 win.follow=false
 hear('target')
 assert.ok(monitored.stopped)
 assert.deepEqual(events,[2,2,2])
 studio.stopSniff()
 assert.ok(win.voice.stopped)
 win.active=false
 hear('target')
 assert.deepEqual(events,[2,2,2])
})

test('Switching instruments preserves both monitored A/B legs but ends a manual preview',()=>{
 const {studio,win,events,listeners,ui}=setup()
 win.active=win.follow=true
 ui.labListen.onchange({target:{checked:true}})
 const ref=studio.p.refs[0]
 const result={start:1,duration:.5,results:[{asset:ref.id,name:ref.name,sourceStart:3,sourceEnd:3.5,rate:1,gain:1,pitch:0,correlation:.93,spectral:.83,scoreLabel:'Aligned'}]}
 listeners['studio-evidence']({detail:{kind:'rank',message:'Compared',result}})
 studio.selectDevice('mixer')
 assert.ok(!win.voice.stopped)
 win.voice.dispatchEvent(new Event('ended'))
 assert.deepEqual(events,[.5,.5])
 studio.selectDevice('sniff')
 studio.goTrace()
 assert.ok(!win.voice.stopped)
 ui.labListen.onchange({target:{checked:false}})
 assert.ok(win.voice.stopped)
 const manual=setup()
 manual.win.active=true
 manual.studio.act('excerpt')
 manual.studio.goTrace()
 assert.ok(manual.win.voice.stopped)
})
