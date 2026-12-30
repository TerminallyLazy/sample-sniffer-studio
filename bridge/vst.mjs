// Browser requests contain indices into a local allowlist. Listing never starts
// a host or scans the filesystem for plug-ins. Native code needs a user action.
import {spawn} from 'node:child_process'
import {statSync} from 'node:fs'
import {basename,delimiter,isAbsolute} from 'node:path'
import {fileURLToPath} from 'node:url'

const host=fileURLToPath(new URL('./vst.py',import.meta.url))
const maxBytes=120*44100*4+44
const configError='Set SNIFFER_VST3 to absolute paths to trusted .vst3 effects. See VST.md.'
const setupError='Install Python and Pedalboard in the local VST environment. See VST.md.'
const invalidWav='Use up to 120 seconds of stereo 44.1 kHz 16-bit WAV audio.'
const failures=new Map([
  [20,setupError],
  [21,'Could not load this VST3. Check compatibility, activation and the approved path.'],
  [22,'Choose a stereo effect. Instruments require a MIDI host.'],
  [23,'Plug-in parameters changed or could not be read. Inspect the effect again.'],
  [24,'This effect did not return valid stereo audio. Try another effect.']
])
const allowedEnv=['PATH','HOME','USER','LOGNAME','TMPDIR','TMP','TEMP','SystemRoot','USERPROFILE',
  'APPDATA','LOCALAPPDATA','PROGRAMDATA','LANG','LC_ALL','XDG_RUNTIME_DIR','DISPLAY','WAYLAND_DISPLAY']
const record=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)
const keyOK=k=>typeof k==='string'&&/^[a-zA-Z0-9_]{1,128}$/.test(k)&&
  !Object.hasOwn(Object.prototype,k)&&k!=='prototype'
const valueOK=v=>Number.isFinite(v)&&v>=0&&v<=1

function plugins() {
  const paths=[...new Set((process.env.SNIFFER_VST3||'').split(delimiter).filter(Boolean))]
  if(paths.length>64)throw Error('Approve up to 64 VST3 effects.')
  return paths.map((path,i)=>{
    if(!isAbsolute(path)||!/^.+\.vst3$/i.test(basename(path)))throw Error(configError)
    let stat
    try{stat=statSync(path)}catch{}
    if(!stat?.isFile()&&!stat?.isDirectory())throw Error('VST3 entry '+(i+1)+' is missing. '+configError)
    return {id:String(i),name:basename(path).slice(0,-5),path}
  })
}

// Deliberately only accept groove.wav's canonical PCM layout. The native child
// receives the payload as raw frames and never sees a client-supplied file.
function decode(wav) {
  if(typeof wav!=='string'||wav.length>4*Math.ceil(maxBytes/3)||wav.length%4)
    throw Error(invalidWav)
  const b=Buffer.from(wav,'base64')
  if(b.length<48||b.length>maxBytes||b.length%4||b.toString('base64')!==wav||
     b.toString('latin1',0,4)!=='RIFF'||b.readUInt32LE(4)!==b.length-8||
     b.toString('latin1',8,16)!=='WAVEfmt '||b.readUInt32LE(16)!==16||
     b.readUInt16LE(20)!==1||b.readUInt16LE(22)!==2||b.readUInt32LE(24)!==44100||
     b.readUInt32LE(28)!==44100*4||b.readUInt16LE(32)!==4||b.readUInt16LE(34)!==16||
     b.toString('latin1',36,40)!=='data'||b.readUInt32LE(40)!==b.length-44)throw Error(invalidWav)
  return b
}

function launch(path,params,wav,signal) {
  if(signal?.aborted)throw Error('VST3 canceled.')
  const python=process.env.SNIFFER_PYTHON||'python3'
  const env=Object.fromEntries(allowedEnv.filter(k=>process.env[k]).map(k=>[k,process.env[k]]))
  env.OPENBLAS_NUM_THREADS='1'
  return new Promise((resolve,reject)=>{
    const child=spawn(python,['-IB',host,path,wav?'bounce':'inspect'],{
      env,shell:false,windowsHide:true,detached:process.platform!=='win32',stdio:['pipe','pipe','ignore']
    })
    const max=wav?wav.length-44:1024*1024
    let bytes=0,error
    const chunks=[]
    const terminate=()=>{
      try{
        if(child.pid&&process.platform!=='win32')process.kill(-child.pid,'SIGKILL')
        else child.kill('SIGKILL')
      }catch{}
    }
    function stop(message){error ||= Error(message);terminate()}
    const cancel=()=>stop('VST3 canceled.')
    signal?.addEventListener('abort',cancel,{once:true})
    process.once('exit',terminate)
    const timer=setTimeout(()=>stop('VST3 timed out. Try a shorter selection or a different effect.'),wav?120000:30000)
    child.stdout.on('data',chunk=>{
      if((bytes+=chunk.length)>max)stop('Invalid VST3 output.')
      else chunks.push(chunk)
    })
    child.on('error',()=>{error=Error(setupError)})
    child.stdin.on('error',()=>{}) // The native host can close before consuming audio.
    child.once('close',code=>{
      clearTimeout(timer)
      process.off('exit',terminate)
      signal?.removeEventListener('abort',cancel)
      if(error)return reject(error)
      if(code!==0)return reject(Error(failures.get(code)||'The VST3 host stopped. Try another effect.'))
      resolve(Buffer.concat(chunks))
    })
    if(wav)child.stdin.write(JSON.stringify(params)+'\n')
    child.stdin.end(wav?.subarray(44))
  })
}

let busy=false
export async function runVst(data,signal) {
  if(!record(data)||!['list','inspect','bounce'].includes(data.action))throw Error('Unknown VST3 action.')
  const keys=data.action==='list'?['action']:data.action==='inspect'?['action','id']:['action','id','wav','params']
  if(Object.keys(data).some(k=>!keys.includes(k)))throw Error('Unexpected VST3 field.')
  const choices=plugins()
  if(data.action==='list')return {plugins:choices.map(({id,name})=>({id,name}))}
  const selected=choices.find(p=>p.id===data.id)
  if(!selected)throw Error('Choose an approved VST3 effect.')
  if(busy)throw Object.assign(Error('A VST3 job is already running.'),{status:409})
  const params=data.params===undefined?{}:data.params
  if(!record(params)||Object.keys(params).length>512||
    Object.entries(params).some(([k,v])=>!keyOK(k)||!valueOK(v)))throw Error('Invalid VST3 parameter.')
  const wav=data.action==='bounce'?decode(data.wav):null
  busy=true
  try {
    const output=await launch(selected.path,params,wav,signal)
    const name=selected.name
    if(wav){
      if(output.length!==wav.length-44)throw Error('Invalid VST3 frame count.')
      output.copy(wav,44)
      return {name,frames:output.length/4,wav:wav.toString('base64')}
    }
    let controls
    try{controls=JSON.parse(output.toString())}catch{}
    if(!Array.isArray(controls)||controls.length>512||controls.some(p=>
      !record(p)||!keyOK(p.key)||!valueOK(p.value)||typeof p.name!=='string'||typeof p.label!=='string'))
      throw Error('Could not read VST3 controls.')
    return {name,params:controls.map(({key,value,name,label})=>({key,value,name,label}))}
  } finally {busy=false}
}
