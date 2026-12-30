import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,writeFile,readFile,rm,stat} from 'node:fs/promises'
import {once} from 'node:events'
import {spawnSync} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {setTimeout as wait} from 'node:timers/promises'
import {tmpdir} from 'node:os'
import {join,delimiter} from 'node:path'
import {createRelay} from '../bridge/server.mjs'

const id='Ab_cDe-8901'
async function local(t){
  const base=await mkdtemp(join(tmpdir(),'ss-public-test-'))
  const token=randomUUID(),env=process.env.PATH,old=process.env.SNIFFER_TOKEN
  process.env.PATH=base+delimiter+env
  process.env.SNIFFER_TOKEN=token
  const server=createRelay({page:'<head></head>',token})
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(async()=>{
    server.stopStudio()
    process.env.PATH=env
    if(old===undefined)delete process.env.SNIFFER_TOKEN
    else process.env.SNIFFER_TOKEN=old
    await rm(base,{recursive:true,force:true})
  })
  const origin='http://127.0.0.1:'+server.address().port
  const html=await (await fetch(origin)).text()
  const nonce=html.match(/content="([a-f0-9]+)"/)[1]
  const send=(data,headers={},signal,path='/bridge/public-media')=>fetch(origin+path,{
    method:'POST',signal,body:JSON.stringify(data),headers:{
      origin,'content-type':'application/json','x-studio-nonce':nonce,...headers
    }
  })
  const log=join(base,'record')
  const install=(tool,body)=>writeFile(join(base,tool),'#!'+process.execPath+'\n'+
    'const fs=require("node:fs"),args=process.argv.slice(2),base='+JSON.stringify(base)+
    ',log='+JSON.stringify(log)+';\n'+body,{mode:0o700})
  const record='fs.writeFileSync(log,JSON.stringify({args,cwd:process.cwd(),env:process.env}));'
  const encoder='if(!args.includes("-version"))fs.writeFileSync(args.at(-1),Buffer.alloc(512,77));'
  return {send,base,install,log,token,record,encoder}
}
async function until(fn){
  for(let i=0;i<150;i++){
    try{if(await fn())return}catch{}
    await wait(20)
  }
  assert.fail('Timed out waiting for local fixture')
}
async function removed(path){
  await until(()=>stat(path).then(()=>false,e=>e.code==='ENOENT'))
}

test('Direct media accepts only a producer-selected YouTube ID and local authenticated origin',async t=>{
  const {send,token}=await local(t)
  assert.equal((await send({id},{origin:'https://example.org'})).status,403)
  assert.equal((await send({id},{'x-studio-nonce':'',authorization:'Bearer '+token})).status,403)
  assert.equal((await send({id},{'content-type':'text/plain'})).status,415)
  assert.equal((await send({id:'a'.repeat(1040)})).status,413)
  for(const data of [null,[],{}, {id:'file:///foo'},{id:'https://youtu.be/'+id},{id:'../bad-path'},{id,video:'true'},
    {id,command:'-x'},{id,url:'https://example.com'},{id,headers:{cookie:'test'}},{id,offset:123}]){
    assert.equal((await send(data)).status,400)
  }
})

test('Download uses one public ID, fixed flags, no credentials, no arbitrary URLs and a disposable workspace',async t=>{
  const {send,install,log,record,encoder}=await local(t)
  await install('yt-dlp',record+'process.stdout.write(Buffer.alloc(1024));')
  await install('ffmpeg',encoder)
  for(const video of [false,true]){
    const response=await send({id,video})
    assert.equal(response.status,200)
    assert.equal(response.headers.get('content-type'),video?'video/mp4':'audio/wav')
    assert.equal(response.headers.get('cache-control'),'no-store')
    assert.equal((await response.arrayBuffer()).byteLength,512)
    const {args,cwd,env}=JSON.parse(await readFile(log,'utf8'))
    assert.deepEqual(args.slice(-2),['--','https://www.youtube.com/watch?v='+id])
    for(const flag of ['--no-playlist','--ignore-config','--no-plugin-dirs','--no-remote-components','--no-js-runtimes'])assert.ok(args.includes(flag))
    assert.equal(args[args.indexOf('--js-runtimes')+1],'deno')
    assert.match(args[args.indexOf('--match-filters')+1],/availability = public .* !is_live .* !has_drm .*duration <= 1080/)
    const formats=args[args.indexOf('--format')+1].split('/')
    assert.equal(formats.length,video?2:3)
    if(!video)assert.ok(formats[0].startsWith('bestaudio['))
    assert.ok(formats.at(-2).endsWith('[height<=360]'))
    assert.ok(formats.at(-1).endsWith('[height<=720]'))
    for(const format of formats){
      assert.ok(format.includes('[protocol=https][filesize<=?134217728][filesize_approx<=?134217728]'))
    }
    assert.equal(args[args.indexOf('--max-filesize')+1],'134217728')
    assert.equal(env.HOME,cwd)
    assert.ok(!env.SNIFFER_TOKEN&&!env.HTTPS_PROXY&&!env.OPENAI_API_KEY)
    await removed(cwd)
  }
})

test('Unplayable material and missing utilities fail cleanly and never expose host diagnostics',async t=>{
  const {send,install,log,record,encoder,base}=await local(t)
  await install('ffmpeg',encoder)
  process.env.PATH=base
  let response=await send({id})
  assert.equal(response.status,503)
  assert.match((await response.json()).error,/yt-dlp/)
  await install('yt-dlp',record+'process.exit(2);')
  response=await send({id})
  assert.equal(response.status,503)
  assert.match((await response.json()).error,/current yt-dlp/)
  await removed(JSON.parse(await readFile(log,'utf8')).cwd)
  await install('yt-dlp',record+'console.error("private diagnostic");process.exit(1);')
  response=await send({id})
  assert.equal(response.status,422)
  const reply=await response.json()
  assert.match(reply.error,/public/)
  assert.doesNotMatch(reply.error,/private diagnostic/)
  await removed(JSON.parse(await readFile(log,'utf8')).cwd)
})

test('Aborting the HTTP request ends the job and concurrent launches are rejected',async t=>{
  const {send,install,log,record,encoder}=await local(t)
  await install('ffmpeg',encoder)
  await install('yt-dlp',record+'setInterval(()=>{},1000)')
  const controller=new AbortController()
  const active=send({id},{},controller.signal)
  await until(()=>stat(log))
  const {cwd}=JSON.parse(await readFile(log,'utf8'))
  assert.equal((await send({id})).status,409)
  controller.abort()
  await assert.rejects(active,{name:'AbortError'})
  await removed(cwd)
})

test('Real FFmpeg turns the public media fixture into mono WAV and seekable H.264/AAC MP4',async t=>{
  const {send,install,base,log,record}=await local(t)
  const clip=join(base,'demo.mp4')
  const made=spawnSync('ffmpeg',['-nostdin','-v','error','-f','lavfi','-i','color=green:s=240x160:r=12:d=1',
    '-f','lavfi','-i','sine=frequency=440:sample_rate=48000:duration=1','-c:a','aac','-c:v','libx264','-threads','1',clip])
  if(made.status!==0||spawnSync('ffprobe',['-version']).status!==0)return t.skip('Optional FFmpeg H.264/AAC tools unavailable')
  await install('yt-dlp',record+'process.stdout.write(fs.readFileSync('+JSON.stringify(clip)+'));')
  for(const video of [false,true]){
    const response=await send({id,video})
    assert.equal(response.status,200)
    const file=join(base,video?'check.mp4':'check.wav')
    await writeFile(file,new Uint8Array(await response.arrayBuffer()))
    const info=spawnSync('ffprobe',['-v','error','-show_streams','-show_format','-of','json',file],{encoding:'utf8'})
    assert.equal(info.status,0)
    const {streams,format}=JSON.parse(info.stdout)
    assert.ok(Math.abs(Number(format.duration)-1)<.06)
    const audio=streams.find(x=>x.codec_type==='audio')
    assert.equal(audio.codec_name,video?'aac':'pcm_s16le')
    assert.equal(audio.channels,1)
    assert.equal(audio.sample_rate,'44100')
    assert.equal(streams.find(x=>x.codec_type==='video')?.codec_name,video?'h264':undefined)
    await removed(JSON.parse(await readFile(log,'utf8')).cwd)
  }
})
