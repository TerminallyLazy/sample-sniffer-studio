// Local inference only. The protocol has no path, URL, model or installer
// parameters. Each request carries one mono, 44.1 kHz float32-LE window.
import {spawn} from 'node:child_process'
import {accessSync,constants,lstatSync,readFileSync,statSync} from 'node:fs'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {addAbortSignal} from 'node:stream'
import {fileURLToPath} from 'node:url'

const runner=fileURLToPath(new URL('./stem_fission_run.py',import.meta.url))
const model='v1-Small',second=44100*4,maxBytes=64*second
const setup='Set up Stem Fission on this Mac.'
const failed='Stem Fission could not separate this audio.'
const invalid='Use 0.5 to 64 seconds of mono 44.1 kHz float audio.'
const failure=(message,status)=>Object.assign(Error(message),{status})
let active=false

function installation(){
  const root=join(homedir(),'.config','sample-sniffer','stem-fission')
  const python=join(root,'bin','python3'),marker=join(root,'ready.json')
  try{
    const info=lstatSync(marker)
    if(!info.isFile()||info.size>4096)return
    const receipt=JSON.parse(readFileSync(marker,'utf8'))
    if(receipt.version!==1||receipt.model!==model||!['cpu','mps'].includes(receipt.device))return
    accessSync(python,constants.X_OK)
    if(!statSync(python).isFile()||!statSync(runner).isFile())return
    for(const name of ['encoder-da2aaa09','separator-967e9642']){
      const weight=statSync(join(root,'weights','stem-fission-'+model+'-'+name+'.pt'))
      if(!weight.isFile()||!weight.size)return
    }
    return {root,python,device:receipt.device}
  }catch{return}
}

export function stemStatus(){
  const state=installation()
  return {available:true,model,ready:!!state,active,...(state?{device:state.device}:{problem:setup})}
}

function finite(data){
  for(let i=0;i<data.length;i+=4)if(!Number.isFinite(data.readFloatLE(i)))return false
  return true
}

async function readAudio(req){
  const declared=Number(req.headers['content-length']??maxBytes)
  if(declared>maxBytes)throw failure(invalid,413)
  if(declared<second/2||declared%4)throw failure(invalid,400)
  const raw=Buffer.allocUnsafe(declared)
  let bytes=0
  for await(const chunk of req.iterator({destroyOnReturn:false})){
    if(bytes+chunk.length>declared)throw failure(invalid,413)
    bytes+=chunk.copy(raw,bytes)
  }
  const pcm=raw.subarray(0,bytes)
  if(bytes<second/2||bytes%4||!finite(pcm))throw failure(invalid,400)
  return pcm
}

function run({root,python},pcm,signal){
  return new Promise((resolve,reject)=>{
    const env={HOME:homedir(),PATH:'/usr/bin:/bin',LANG:'en_US.UTF-8',HF_HUB_OFFLINE:'1',
      ...(process.env.TMPDIR&&{TMPDIR:process.env.TMPDIR})}
    const child=spawn(python,['-IB',runner],{env,cwd:root,stdio:['pipe','pipe','ignore'],
      detached:process.platform!=='win32',windowsHide:true})
    const output=Buffer.allocUnsafe(pcm.length)
    let bytes=0,error
    const terminate=()=>{
      try{
        if(child.pid&&process.platform!=='win32')process.kill(-child.pid,'SIGKILL')
        else child.kill('SIGKILL')
      }catch{}
    }
    const cancel=()=>{error=failure('Stem Fission stopped.',409);terminate()}
    const stop=()=>{error??=failure(failed,502);terminate()}
    signal.addEventListener('abort',cancel,{once:true})
    process.once('exit',terminate)
    child.once('error',()=>{error??=failure(setup,503)})
    child.stdin.on('error',stop)
    child.stdout.on('error',stop)
    child.stdout.on('data',chunk=>{
      if(bytes+chunk.length>output.length)return stop()
      bytes+=chunk.copy(output,bytes)
    })
    child.once('close',code=>{
      process.off('exit',terminate)
      signal.removeEventListener('abort',cancel)
      if(error)return reject(error)
      if(code!==0||bytes!==output.length||!finite(output))return reject(failure(failed,502))
      resolve(output)
    })
    child.stdin.end(pcm)
  })
}

// Reserve the single inference slot before accepting any audio. Do not
// retain the original or return a partial track on failure or interruption.
export async function separateVocals(req,signal){
  if(active)throw failure('Stem Fission is already running.',409)
  active=true
  try{
    const pcm=await readAudio(addAbortSignal(signal,req))
    if(signal.aborted)throw failure('Stem Fission stopped.',409)
    const state=installation()
    if(!state)throw failure(setup,503)
    return await run(state,pcm,signal)
  }catch(error){
    if(error.status)throw error
    throw failure(failed,502)
  }finally{active=false}
}
