// SPDX-License-Identifier: MIT
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {inflateRawSync,crc32} from 'node:zlib'
import {publicPluginZip} from '../scripts/package-plugin.mjs'

test('The public plugin is a reproducible ZIP with only the packaged files',()=>{
 const {archive,paths,version}=publicPluginZip()
 assert.equal(version,JSON.parse(readFileSync(new URL('../plugin/sample-sniffer/plugin.json',import.meta.url))).version)
 assert.deepEqual(publicPluginZip().archive,archive)
 let p=0
 for(const path of paths){
  assert.equal(archive.readUInt32LE(p),0x04034b50)
  const name='sample-sniffer/'+path
  const n=archive.readUInt16LE(p+26),start=p+30+n+archive.readUInt16LE(p+28)
  assert.equal(archive.toString('utf8',p+30,p+30+n),name)
  const end=start+archive.readUInt32LE(p+18)
  const entry=inflateRawSync(archive.subarray(start,end))
  assert.deepEqual(entry,readFileSync(new URL('../plugin/'+name,import.meta.url)))
  assert.equal(crc32(entry),archive.readUInt32LE(p+14))
  p=end
 }
 assert.equal(archive.readUInt32LE(p),0x02014b50)
 assert.equal(archive.readUInt32LE(archive.length-22),0x06054b50)
 assert.equal(archive.readUInt16LE(archive.length-12),paths.length)
 assert.equal(archive.readUInt32LE(archive.length-6),p)
})

test('The published walkthrough and public server match the studio links and OAuth registration',()=>{
 const file=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8')
 const sample=file('src/publicPages.mjs')
 const manifest=JSON.parse(file('plugin/sample-sniffer/plugin.json'))
 const {demo_recording_url}=manifest.extensions['com.openai'].review
 assert.ok(sample.includes('href="'+demo_recording_url+'"'))
 const remote=JSON.parse(file('plugin/sample-sniffer/mcp.json')).mcpServers[manifest.name]
 const spec=Function(file('src/pluginStorage.mjs')+';return {pluginResource,pluginClientId,pluginScope}')()
 assert.equal(remote.url,spec.pluginResource)
 const auth=remote.extensions['com.openai'].auth
 assert.equal(auth.client.clientId,spec.pluginClientId)
 assert.deepEqual(auth.baseScopes,[spec.pluginScope])
})
