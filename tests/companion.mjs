import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,readdirSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {stripTypeScriptTypes} from 'node:module'
import {inflateRawSync,crc32} from 'node:zlib'
import {companionZip} from '../companion.mjs'

const zip=companionZip()
const name='Connect Sample Sniffer.command'
const offset=30+name.length
const size=zip.readUInt32LE(18)
const source=inflateRawSync(zip.subarray(offset,offset+size))

test('Download contains the reproducible helper and a separate model installer with executable Finder entries',()=>{
  assert.ok(zip.equals(companionZip()))
  const end=zip.subarray(-22)
  assert.equal(end.readUInt32LE(0),0x06054b50)
  assert.equal(end.readUInt16LE(10),2)
  let cursor=end.readUInt32LE(16),local=0
  assert.equal(end.readUInt32LE(12),zip.length-22-cursor)
  for(const file of [name,'Set Up Stem Fission.command']){
    const dir=zip.subarray(cursor,cursor+46+file.length)
    assert.equal(dir.readUInt32LE(0),0x02014b50)
    assert.equal(dir.readUInt32LE(38)>>>16,0o100755)
    assert.equal(dir.subarray(46).toString(),file)
    assert.equal(dir.readUInt32LE(42),local)
    const entry=zip.subarray(local),start=30+file.length
    assert.equal(entry.readUInt32LE(0),0x04034b50)
    assert.equal(entry.subarray(30,start).toString(),file)
    assert.equal(entry.readUInt16LE(8),8)
    const n=entry.readUInt32LE(18),body=inflateRawSync(entry.subarray(start,start+n))
    assert.equal(entry.readUInt32LE(14),crc32(body))
    assert.equal(entry.readUInt32LE(22),body.length)
    assert.equal(spawnSync('/bin/bash',['-n'],{input:body}).status,0)
    if(file!==name)assert.deepEqual(body,readFileSync(new URL('../'+file,import.meta.url)))
    cursor+=dir.length
    local+=start+n
  }
  assert.equal(cursor,zip.length-22)
  assert.equal(local,end.readUInt32LE(16))
  const launcher=source.toString()
  const version=Number(launcher.match(/ready='\{"companion":(\d+),"codex":true\}'/)[1])
  assert.ok(launcher.includes(`[ "$status" = '{"companion":${version-1},"codex":true}' ]`))
  assert.ok(launcher.includes(readFileSync(new URL('../bridge/stem_fission_run.py',import.meta.url),'utf8').trimEnd()))
  for(const file of ['server','perception','codex','tools','public-media','transfer-shelf','stem-fission','signature-titles','public-signatures','credit-directory','vst','mcp']){
    const body=readFileSync(new URL('../bridge/'+file+'.mjs',import.meta.url),'utf8').trimEnd()
    assert.ok(launcher.includes("cat >bridge/"+file+".mjs <<'SNIFFER_JS'\n"+body+"\nSNIFFER_JS"),file)
  }
  assert.doesNotMatch(launcher,/studioPage|sniffer-fixture|^.*(?:sudo |xattr |chmod 777)/m)
  assert.match(launcher,/ask "Codex was not found[\s\S]+?\|\| return 2\s+echo [^\n]*\s+mkdir [^\n]*\s+npm install/)
})

test('The helper ships the Studio transfer validators as executable JavaScript',()=>{
  const launcher=source.toString()
  const read=file=>readFileSync(new URL('../src/'+file,import.meta.url),'utf8')
  const license=read('assets/landmarks-license.txt').trimEnd()
  assert.ok(launcher.includes(license.split('\n').map(line=>'# '+line).join('\n')))
  const codec=read('recordingCodec.js'),landmarks=read('landmarks.js'),pack=stripTypeScriptTypes(read('transferPack.ts'))
  for(const [name,body] of [['recordingCodec.js',codec],['landmarks.js',landmarks],['transferPack.js',pack]]){
    assert.ok(launcher.includes("cat >src/"+name+" <<'SNIFFER_JS'\n"+body),name)
  }
  const {readTransferPack,validateLandmarks}=Function(codec+'\n'+landmarks+'\n'+pack+'\nreturn {readTransferPack,validateLandmarks}')()
  assert.equal(typeof validateLandmarks,'function')
  assert.throws(()=>readTransferPack({}),/valid recording catalog/)
})

// No account access, browser, network, installs or actual relay process. Supply
// private replacements before every installed CLI, even on a developer's Mac.
function run(t,{signedIn=true,approve=false,health='running',desktop=false,legacyVersion=14}={}){
  const home=mkdtempSync(join(tmpdir(),'launcher fixture '))
  t.after(()=>rmSync(home,{recursive:true,force:true}))
  const bin=join(home,'Library/Application Support/Sample Sniffer/Codex/node_modules/.bin')
  mkdirSync(bin,{recursive:true})
  const make=(file,code)=>writeFileSync(join(bin,file),code,{mode:0o755})
  make('node',`#!/bin/bash
if [ "$1" = bridge/server.mjs ]; then
  [ "$SNIFFER_PORT" = 8787 ] && [ -f index.html ] && [ -f bridge/mcp.mjs ] || exit 9
  if [ ! -f "$HOME/desktop" ]; then [ -s src/transferPack.js ] && [ -s src/recordingCodec.js ] && [ -s src/landmarks.js ] || exit 9; fi
  if [ -f "$HOME/desktop" ]; then echo "relay $SNIFFER_SITE" >>"$HOME/actions"; else [ "$SNIFFER_SITE" = 1 ] || exit 9; fi
  touch "$HOME/ready"
  sleep .75
  exit 0
fi
exec ${JSON.stringify(process.execPath)} "$@"
`)
  make('codex',`#!/usr/bin/env node
const fs=require('node:fs')
const home=process.env.HOME
if(process.argv.includes('login')){
  fs.appendFileSync(home+'/actions','sign in\\n')
  fs.writeFileSync(home+'/active','yes')
  process.exit(0)
}
if(!process.argv.includes('app-server'))process.exit(4)
require('node:readline').createInterface({input:process.stdin}).on('line',line=>{
  const {method,id}=JSON.parse(line)
  if(!id)return
  const account=fs.existsSync(home+'/active')?{type:'chatgpt',planType:'pro'}:null
  if(method==='account/read')fs.appendFileSync(home+'/actions','check\\n')
  console.log(JSON.stringify({id,result:{account}}))
})
`)
  make('osascript',`#!/bin/bash
echo dialog >>"$HOME/actions"
if [ -f "$HOME/legacy" ]; then
  [[ "$2" == *"older Sample Sniffer helper"* ]] && [ "$3" = Retry ] && [ "$4" = 'Keep running' ] || exit 93
  if [ -f "$HOME/closed" ]; then mv "$HOME/legacy" "$HOME/retired"; fi
fi
exit ${approve?0:1}
`)
  make('curl',`#!/bin/bash
if [ -e "$HOME/ready" ] && [ -e "$HOME/desktop" ] && [[ "$*" == */ ]]; then echo '<title>Sample Sniffer — Studio</title>'; exit 0; fi
if [ -e "$HOME/legacy" ]; then echo '{"companion":${legacyVersion},"codex":true}'; fi
if [ -e "$HOME/ready" ]; then echo '{"companion":28,"codex":true}'; fi
if [ -e "$HOME/unrelated" ]; then echo '{"error":"Not found."}'; fi
`)
  make('npm','#!/bin/bash\nexit 99\n')
  make('open','#!/bin/bash\necho "open $1" >>"$HOME/actions"\n')
  if(signedIn)writeFileSync(join(home,'active'),'yes')
  if(health==='legacy'||health==='closed'){
    writeFileSync(join(home,'legacy'),'')
    if(health==='closed')writeFileSync(join(home,'closed'),'')
  }else if(health!=='new')writeFileSync(join(home,health==='running'?'ready':'unrelated'),'')
  const launcher=join(home,name)
  if(desktop){
    writeFileSync(join(home,'desktop'),'')
    writeFileSync(join(home,'index.html'),'')
    mkdirSync(join(home,'bridge'))
    for(const file of ['codex.mjs','mcp.mjs','preflight.sh']){
      writeFileSync(join(home,'bridge',file),readFileSync(new URL('../bridge/'+file,import.meta.url)))
    }
  }
  writeFileSync(launcher,desktop?readFileSync(new URL('../Start Sample Sniffer.command',import.meta.url)):source,{mode:0o755})
  const result=spawnSync('/bin/bash',[launcher],{
    cwd:home,encoding:'utf8',timeout:10000,
    env:{HOME:home,PATH:'/usr/bin:/bin',TMPDIR:home}
  })
  assert.ifError(result.error)
  assert.deepEqual(readdirSync(home).filter(f=>f.startsWith('sample-sniffer.')),[])
  const actions=readFileSync(join(home,'actions'),'utf8').trim().split('\n')
  return {...result,actions}
}

test('Signed-in launch starts the hosted connector without asking for any prompt',t=>{
  const r=run(t,{health:'new'})
  assert.equal(r.status,0,r.stderr)
  assert.deepEqual(r.actions,['check'])
  assert.match(r.stdout,/Ready\. Return to Sample Sniffer/)
})
test('A second launch verifies the account, offers sign-in, then reuses the original helper',t=>{
  const r=run(t,{signedIn:false,approve:true})
  assert.equal(r.status,0,r.stderr)
  assert.deepEqual(r.actions,['check','dialog','sign in','check'])
  assert.match(r.stdout,/Already connected/)
})
test('Canceling sign-in never launches login or a new companion',t=>{
  const r=run(t,{signedIn:false,health:'new'})
  assert.deepEqual(r.actions,['check','dialog'])
  assert.doesNotMatch(r.stdout,/Ready\./)
})
test('An earlier local-only installation on the same port is never claimed as connected',t=>{
  const r=run(t,{health:'unrelated'})
  assert.equal(r.status,1)
  assert.match(r.stderr,/Port 8787 is in use/)
})

test('Full Mac launcher accepts one shared private relay and opens the local studio',t=>{
  const r=run(t,{desktop:true,health:'new',approve:true})
  assert.equal(r.status,0,r.stderr)
  assert.deepEqual(r.actions,['check','dialog','relay 1','open http://127.0.0.1:8787/'])
})
test('Declining sign-in on the full Mac leaves local tools running without site access',t=>{
  const r=run(t,{desktop:true,health:'new',signedIn:false})
  assert.equal(r.status,0,r.stderr)
  assert.deepEqual(r.actions,['check','dialog','relay 0','open http://127.0.0.1:8787/'])
})
test('Declining private site access preserves a signed-in Mac studio',t=>{
  const r=run(t,{desktop:true,health:'new'})
  assert.equal(r.status,0,r.stderr)
  assert.deepEqual(r.actions,['check','dialog','relay 0','open http://127.0.0.1:8787/'])
})
test('A running full studio reopens without a duplicate relay',t=>{
  const r=run(t,{desktop:true})
  assert.equal(r.status,0,r.stderr)
  assert.deepEqual(r.actions,['check','open http://127.0.0.1:8787/'])
})

test('Both launchers leave earlier versions running without setup, sign-in or replacement',t=>{
  for(const desktop of [false,true])for(const legacyVersion of [13,14,15,16,17,18,19,20,21,22,23,24,25,26,27]){
    const keep=run(t,{desktop,legacyVersion,health:'legacy',signedIn:false})
    assert.equal(keep.status,0)
    assert.deepEqual(keep.actions,['dialog'])
    const busy=run(t,{desktop,legacyVersion,health:'legacy',approve:true})
    assert.equal(busy.status,1)
    assert.deepEqual(busy.actions,['dialog'])
    assert.match(busy.stderr,/earlier launcher is still running/)
  }
})
test('Retry starts the new helper after the user closes the earlier version',t=>{
  for(const desktop of [false,true]){
    const r=run(t,{desktop,health:'closed',approve:true})
    assert.equal(r.status,0,r.stderr)
    assert.deepEqual(r.actions,desktop?['dialog','check','dialog','relay 1','open http://127.0.0.1:8787/']:['dialog','check'])
  }
})
