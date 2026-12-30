import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'

const read=file=>readFileSync(new URL('../src/'+file,import.meta.url),'utf8')
const ts=file=>stripTypeScriptTypes(read(file+'.ts'))
// Use the real transport callbacks with a manually advanced Web Audio clock.
const create=Function('document','ctx','calls',[
 read('groove.js'),ts('state').split('function notify(')[0],ts('transport'),
 `let page='rack',device='sniff',lastActive='',sourceStart=0,sourceEnd=12,sourceAsset=p.target
 const modes=()=>{},stopPattern=()=>{},stopSniff=()=>{},render=()=>{}
 const notify=msg=>calls.push(msg),chooseStudioTrack=role=>calls.push(role),launchCycle=()=>calls.push('cycle')
 context=ctx;bus={};looping=false
 return {
  p, togglePlay, currentTime, seek,
  get playing(){return playing},
  song(){p.target.pcm=new Float32Array(44100*12);p.range=[2,2.5]},
  arrange(){page='studio';looping=true},
  pattern(){p.groove=groove.create(p);p.groove.drums[0][0]=1}
 }`
].join('\n'))
function setup(){
 const calls=[],nodes=[]
 const ctx={
  currentTime:0,state:'running',
  createBuffer(){return {copyToChannel(){}}},
  createBufferSource(){
   const n={playbackRate:{},connect(){},disconnect(){},stop(){this.stopped=true},start(...args){this.args=args}}
   nodes.push(n);return n
  }
 }
 const document={getElementById(){return {style:{},offsetLeft:0,offsetWidth:500}},querySelectorAll(){return []}}
 return {api:create(document,ctx,calls),ctx,calls,nodes}
}

test('Sniff plays the whole recording, resumes, seeks and replays after the end',()=>{
 const {api,ctx,nodes}=setup()
 api.song()
 api.togglePlay()
 const oldEnd=nodes[0].onended
 assert.deepEqual(nodes[0].args,[0,0,12])
 ctx.currentTime=4
 api.togglePlay()
 assert.equal(nodes[0].stopped,true)
 assert.equal(api.currentTime(),4)
 ctx.currentTime=7
 api.togglePlay()
 assert.deepEqual(nodes[1].args,[7,4,8])
 api.seek(10)
 assert.deepEqual(nodes[2].args,[7,10,2])
 oldEnd()
 assert.equal(api.playing,true)
 ctx.currentTime=9
 nodes[2].onended()
 assert.equal(api.playing,false)
 assert.equal(api.currentTime(),0)
 api.togglePlay()
 assert.deepEqual(nodes[3].args,[9,0,12])
})

test('Arrange still loops the specified range',()=>{
 const {api,nodes}=setup()
 api.song();api.arrange();api.togglePlay()
 assert.equal(nodes[0].loop,true)
 assert.equal(nodes[0].loopStart,2)
 assert.equal(nodes[0].loopEnd,2.5)
})

test('Empty project offers a song picker and can play a user-created beat',()=>{
 const {api,nodes,calls}=setup()
 api.togglePlay()
 assert.deepEqual(calls,['song'])
 api.pattern()
 api.togglePlay()
 assert.deepEqual(calls,['song','cycle'])
 assert.equal(nodes.length,0)
})
