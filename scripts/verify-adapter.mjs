import {spawnSync} from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sniffer-test-'))
try {
  const body=fs.readFileSync(process.argv[2], 'utf8')
  const blocks=Array.from(body.matchAll(/^cat >bridge\/(\S+\.mjs) <<'SNIFFER_JS'\n([\s\S]*?)^SNIFFER_JS$/gm))
  assert(blocks.some(([,name])=>name==='perception.mjs'))
  for(const [,name,code] of blocks){
    assert.equal(name,path.basename(name))
    const file=path.join(dir,name)
    fs.writeFileSync(file,code,{mode:0o600})
    assert.equal(spawnSync(process.execPath,['--check',file]).status,0,name+' syntax check')
  }
  const codex=fs.readFileSync(path.join(dir,'codex.mjs'),'utf8')
  assert(!codex.includes('features.code_mode_host=false'))
  for(const control of ['features.shell_tool=false','features.unified_exec=false','features.apps=false','features.plugins=false','features.hooks=false','--ignore-user-config','read-only'])assert(codex.includes(control))
  const modern='2026-07-28', legacy='2025-11-25', prefix='io.modelcontextprotocol/'
  const meta={[prefix+'protocolVersion']:modern,[prefix+'clientInfo']:{name:'test',version:'1'},[prefix+'clientCapabilities']:{}}
  const rpc=(id,method,params={_meta:meta})=>({jsonrpc:'2.0',id,method,params})
  const send=(online,investigation,requests,resolve=online)=>{
    const run=spawnSync(process.execPath,[path.join(dir,'mcp.mjs')],{
      encoding:'utf8',input:requests.map(r=>JSON.stringify(r)+'\n').join(''),timeout:5000,
      env:{SNIFFER_CODEX:String(investigation),SNIFFER_ONLINE:String(online),SNIFFER_YOUTUBE:String(1-online),SNIFFER_RESOLVE:String(resolve)}})
    assert.equal(run.status,0,run.stderr)
    return run.stdout.trim().split('\n').map(line=>JSON.parse(line))
  }
  for(const [online,investigation,resolve] of [[0,0,0],[1,0,1],[0,1,0],[1,1,1],[0,1,1],[1,1,0]]){
    const [discovery,catalog,ping,badcall,wrongVersion]=send(online,investigation,[rpc(1,'server/discover'),rpc(2,'tools/list'),rpc(3,'ping'),rpc(4,'tools/call',{_meta:meta,name:'inspect_studio',arguments:{}}),rpc(5,'tools/list',{_meta:{...meta,[prefix+'protocolVersion']:'unsupported'}})],resolve)
    assert(discovery.result.supportedVersions.includes(modern))
    assert(discovery.result.capabilities.tools)
    for(const {result} of [discovery,catalog]){
      assert.equal(result.resultType,'complete')
      assert.equal(result.ttlMs,0)
      assert.equal(result.cacheScope,'private')
      assert(result._meta[prefix+'serverInfo'].name)
    }
    const names=catalog.result.tools.map(t=>t.name)
    assert(names.includes('inspect_studio'))
    assert.equal(discovery.result._meta[prefix+'serverInfo'].version,'2.4.0')
    assert.equal(new Set(names).size,names.length)
    for(const name of ['investigate_window','confirm_media','trace_sources','review_sources','unload_recordings','inspect_sound','listen_layer','search_by_sound','update_sound_search','export_sound_map'])assert.equal(names.includes(name),Boolean(investigation))
    assert.equal(names.includes('import_youtube'),Boolean(investigation&&!online))
    for(const name of ['discover_audio','acquire_audio'])assert.equal(names.includes(name),Boolean(investigation&&online))
    for(const name of ['resolve_sources','search_youtube','find_fingerprint'])assert.equal(names.includes(name),Boolean(investigation&&resolve))
    assert.equal(ping.result.ttlMs,undefined)
    assert.equal(badcall.result.isError,true)
    assert.match(badcall.result.content[0].text,/SNIFFER_TOKEN/)
    assert.equal(wrongVersion.error.code,-32022)
  }
  const [before,initialized,list,ping]=send(0,1,[rpc(1,'tools/list',{}),rpc(2,'initialize',{protocolVersion:legacy,clientInfo:{name:'client',version:'1'},capabilities:{}}),rpc(3,'tools/list',{}),rpc(4,'ping',{})])
  assert.equal(before.error.code,-32002)
  assert.equal(initialized.result.protocolVersion,legacy)
  assert(list.result.tools.some(row=>row.name==='inspect_sound'))
  assert(!list.result.tools.some(row=>row.name==='find_fingerprint'))
  assert.equal(list.result.ttlMs,undefined)
  assert.equal(list.result.cacheScope,undefined)
  assert.deepEqual(ping.result,{})
  console.log('PASS: modern discovery and catalog, 6 tool configurations, invalid version, missing token, legacy protocol, CLI isolation controls')
} finally {fs.rmSync(dir,{recursive:true,force:true})}
