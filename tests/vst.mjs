import {test} from 'node:test'
import {stripTypeScriptTypes} from 'node:module'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {randomUUID} from 'node:crypto'
import {mkdtemp,writeFile,rm} from 'node:fs/promises'
import {readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,delimiter} from 'node:path'
import {spawnSync} from 'node:child_process'
import {createRelay} from '../bridge/server.mjs'
import {runVst} from '../bridge/vst.mjs'

const source=readFileSync(new URL('../src/groove.js',import.meta.url),'utf8')
const groove=Function(source+'\nreturn groove')()
const audio=groove.wav([Float32Array.of(-1,.5,0,.25),Float32Array.of(.25,-.5,.75,0)])
const wav=Buffer.from(audio).toString('base64')
const inspect={action:'inspect',id:'0'}
const bounce={action:'bounce',id:'0',params:{gain:.5},wav}
const list={action:'list'}
async function configure(t){
  const folder=await mkdtemp(join(tmpdir(),'studio-vst-'))
  const path=join(folder,'Trim test.vst3'),python=join(folder,'python')
  await writeFile(path,'Fixture only')
  const props={SNIFFER_VST3:path,SNIFFER_PYTHON:python,OTHER_SECRET:'must stay local',SNIFFER_TOKEN:'private'}
  const saved=Object.fromEntries(Object.keys(props).map(k=>[k,process.env[k]]))
  Object.assign(process.env,props)
  t.after(async()=>{
    for(const [key,value] of Object.entries(saved)){
      if(value===undefined)delete process.env[key]
      else process.env[key]=value
    }
    await rm(folder,{recursive:true,force:true})
  })
  return {folder,path,python}
}
async function local(t){
  const token=randomUUID()
  const server=createRelay({page:'<head></head>',token})
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>server.stopStudio())
  const origin='http://127.0.0.1:'+server.address().port
  const page=await (await fetch(origin)).text()
  const nonce=page.match(/content="([a-f0-9]+)"/)[1]
  return async(data,headers={})=>{
    const response=await fetch(origin+'/bridge/vst',{method:'POST',body:JSON.stringify(data),
      headers:{origin,'content-type':'application/json','x-studio-nonce':nonce,...headers}})
    return {status:response.status,data:await response.json()}
  }
}

test('VST3 discovery is local only, needs origin and page nonce, and never starts Python',async t=>{
  const {path}=await configure(t)
  const send=await local(t)
  assert.equal((await send(list,{origin:'https://outside.test'})).status,403)
  assert.equal((await send(list,{'x-studio-nonce':''})).status,403)
  assert.equal((await send(inspect,{'x-studio-nonce':'','authorization':'Bearer private'})).status,403)
  assert.equal((await send(list,{'content-type':'text/plain'})).status,415)
  assert.deepEqual(await send(list),{status:200,data:{plugins:[{name:'Trim test',id:'0'}]}})
  assert.match((await send(inspect)).data.error,/Install Python/)
  process.env.SNIFFER_VST3=''
  assert.deepEqual(await runVst(list),{plugins:[]})
  await assert.rejects(runVst(inspect),/approved/)
  process.env.SNIFFER_VST3=path+delimiter+'unsafe.vst3'
  await assert.rejects(runVst(list),/absolute/)
  process.env.SNIFFER_VST3=path+'.py'
  await assert.rejects(runVst(list),/absolute/)
})

test('No client path, shell argument, unknown action, non-PCM data or unsafe parameter reaches Python',async t=>{
  const {path}=await configure(t)
  const mono=Buffer.from(wav,'base64')
  mono.writeUInt16LE(1,22)
  for(const data of [null,{action:'scan'},{...list,path},{...inspect,id:path},{...inspect,id:0},
    {...inspect,id:'__proto__'},{...inspect,path},{...bounce,cmd:'uname'},
    {...bounce,params:{gain:1.1}},{...bounce,params:{gain:-1}},{...bounce,params:{constructor:.5}},
    {...bounce,params:{'a b':.5}},{...bounce,params:null},{...bounce,params:{gain:NaN}},
    {...bounce,wav:mono.toString('base64')},{...bounce,wav:wav.slice(0,-4)},{...bounce,wav:'not audio'}]){
    await assert.rejects(runVst(data),/Unknown|Unexpected|approved|parameter|WAV/)
  }
})

// Stand in only for the plug-in binary. The relay, child process, PCM transport,
// host script, parameter application, stereo conversion and latency drain run.
const hostFixture=String.raw`#!/usr/bin/env python3
import os, runpy, sys, types
assert sys.argv[1]=='-IB'
assert not any(k in os.environ for k in ['SNIFFER_TOKEN','OPENAI_API_KEY','OTHER_SECRET','SNIFFER_VST3'])
sys.argv=sys.argv[2:]
class Effect:
    is_effect=True
    parameters={'gain':types.SimpleNamespace(name='Gain',label='dB',raw_value=.25)}
    def process(self,audio,hz,buffer_size,reset):
        assert hz==44100 and len(audio)==2
        if reset:
            self.rest=audio[:,2:4]
            audio=audio[:,:2]
        else:
            assert audio.max()==0
            audio=self.rest
        return audio*self.parameters['gain'].raw_value
def load_plugin(path):
    assert path.endswith('Trim test.vst3')
    os.write(1,b'unstructured log')
    return Effect()
sys.modules['pedalboard']=types.SimpleNamespace(load_plugin=load_plugin)
runpy.run_path(sys.argv[0],run_name='__main__')
`

test('Offline bounce applies normalized controls and returns aligned stereo WAV with no forwarded host logs',async t=>{
  if(process.platform==='win32'||spawnSync('python3',['-c','import numpy']).status!==0)
    return t.skip('Optional fixture needs Python 3, NumPy and POSIX scripts')
  const {python}=await configure(t)
  await writeFile(python,hostFixture,{mode:0o700})
  const send=await local(t)
  assert.deepEqual(await send(inspect),{status:200,data:{name:'Trim test',
    params:[{key:'gain',value:.25,name:'Gain',label:'dB'}]}})
  const reply=await send(bounce)
  assert.equal(reply.status,200)
  assert.equal(reply.data.frames,4)
  const result=Buffer.from(reply.data.wav,'base64')
  assert.deepEqual(result.subarray(0,44),Buffer.from(audio).subarray(0,44))
  assert.deepEqual(Array.from({length:8},(_,i)=>result.readInt16LE(44+2*i)),
    [-16384,4096,8192,-8192,0,12288,4096,0])
  assert.match((await send({...bounce,params:{missing:.5}})).data.error,/parameters/)
})

test('A native job can be canceled and concurrent launches are refused',async t=>{
  if(process.platform==='win32')return t.skip('POSIX script fixture')
  const {python}=await configure(t)
  await writeFile(python,'#!/usr/bin/env node\nsetTimeout(()=>{},60000)\n',{mode:0o700})
  const controller=new AbortController()
  const pending=runVst(inspect,controller.signal)
  await assert.rejects(runVst(inspect),/already running/)
  controller.abort()
  await assert.rejects(pending,/canceled/)
  await assert.rejects(runVst(inspect,controller.signal),/canceled/)
})

const nativeCode=stripTypeScriptTypes(readFileSync(new URL('../src/native.ts',import.meta.url),'utf8'))
function nativeHarness(available=true){
  const requests=[]
  const script=Function('groove','fetch','document','studioBridge',`
    const frame=x=>Math.round(x*44100),secs=a=>a.pcm.length/44100
    const p={target:{pcm:new Float32Array(44100).fill(.25)},clips:[{}],bpm:120}
    p.groove=groove.create(p);groove.preset(p.groove,'pulse')
    const rackProject=()=>p,masterRender=async ch=>ch
    const region=()=>[.25,200],projectEnd=()=>300,busTitle={kick:'Kick'}
    const renderBounce=async (start,end,pattern,channel)=>{
      const x=new Float32Array(frame(end)-frame(start)).fill(channel==='samples' ? .125 : .25)
      return [x,x.map(v=>-v)]
    }
    ${nativeCode}
    return {sources:nativeInputs,render:nativeInput,post:nativeRequest,p}
  `)
  const api=script(groove,async(url,opts)=>{
    requests.push({url,...opts})
    return {ok:true,json:async()=>({plugins:[]})}
  },{querySelector:()=>({content:'page-only'})},{available})
  return {...api,requests}
}
test('VST3 browser input selection respects ranges, independent channel selection and full stereo bars',async()=>{
  const {sources,render,p}=nativeHarness()
  const [mix,pattern,kick,target]=sources('kick')
  assert.equal(mix.start,.25)
  assert.equal(mix.end,120.25)
  assert.equal(target.end,1)
  assert.equal(pattern.start,0)
  assert.equal(pattern.end,groove.bar(p))
  assert.equal(kick.bus,'kick')
  const stem=await render(kick,0,kick.end)
  assert.deepEqual(stem,groove.wav(groove.cycle(p,'kick')))
  const sample=await render(sources('samples')[2],.25,.5)
  assert.equal(sample.byteLength,44100+44)
  assert.equal(new DataView(sample).getInt16(44,true),4096)
  assert.equal(new DataView(sample).getInt16(46,true),-4096)
  const original=await render(target,target.start,target.end)
  assert.equal(original.byteLength,3*44100+44)
  for(const [start,end] of [[0,0],[1,0],[NaN,1],[-1,2],[1,121.1],[300,310]])
    await assert.rejects(render(mix,start,end),/range/)
  p.groove.channels.kick.mute=true
  await assert.rejects(render(kick,0,2),/silent/)
})
test('Hosted browser never contacts the local plug-in bridge. Local requests use only the page nonce',async()=>{
  const hosted=nativeHarness(false)
  await assert.rejects(hosted.post(list),/local studio/)
  assert.equal(hosted.requests.length,0)
  const local=nativeHarness()
  const signal=new AbortController().signal
  assert.deepEqual(await local.post(inspect,signal),{plugins:[]})
  assert.deepEqual(local.requests,[{url:'/bridge/vst',method:'POST',
    headers:{'X-Studio-Nonce':'page-only','Content-Type':'application/json'},
    body:JSON.stringify(inspect),redirect:'error',signal}])
})
