// SPDX-License-Identifier: MIT
// The public upload is independent of the private Sites installation.
// Ship only the portable manifest, remote OAuth declaration, skill and mark.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync,mkdirSync,lstatSync,readdirSync} from 'node:fs'
import {resolve,join,dirname} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {archiveZip} from './archive-zip.mjs'

const project=fileURLToPath(new URL('../',import.meta.url))
const slug='sample-sniffer',root=join(project,'plugin',slug)
const files=['assets/mark.png','mcp.json','plugin.json','skills/trace-samples/SKILL.md']
const read=path=>readFileSync(join(root,path))
const site='https://sample-sniffer-studio.terminallylazy.chatgpt.site'
const text=(value,max=4000)=>assert.ok(typeof value==='string'&&value.trim()&&[...value].length<=max)
export function publicPluginZip(){
 const actual=readdirSync(root,{recursive:true}).filter(path=>{
  const st=lstatSync(join(root,path))
  assert.ok(st.isDirectory()||st.isFile(),'Include only regular files and directories')
  return st.isFile()
 }).sort()
 assert.deepEqual(actual,files)
 const manifest=JSON.parse(read('plugin.json'))
 const mcp=JSON.parse(read('mcp.json'))
 const extension=manifest.extensions['com.openai']
 const {interface:listing,review,publication}=extension
 assert.equal(manifest.$schema,'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json')
 assert.equal(mcp.$schema,'https://agent-plugins.org/schemas/1.0.0/mcp.schema.json')
 assert.equal(manifest.name,slug)
 assert.match(manifest.version,/^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/)
 assert.equal(manifest.license,'MIT')
 assert.ok(!Object.hasOwn(manifest,'apps')&&!Object.hasOwn(extension,'apps'))
 assert.deepEqual(Object.keys(mcp.mcpServers),[slug])
 const server=mcp.mcpServers[slug]
 assert.equal(server.type,'streamable-http')
 assert.equal(server.url,site+'/plugin/mcp')
 assert.deepEqual(server.extensions['com.openai'].auth,{
  type:'oauth',authorizationUrl:site+'/plugin/authorize',tokenUrl:site+'/plugin/token',
  resource:server.url,baseScopes:['studio.review'],defaultScopes:[],
  client:{mode:'provided',clientId:'sample-sniffer-chatgpt',tokenEndpointAuthMethod:'none'}
 })
 assert.equal(listing.category,'Creativity')
 text(listing.displayName,30)
 text(listing.shortDescription,30)
 text(listing.longDescription)
 text(listing.developerName,80)
 assert.equal(listing.developerName,manifest.author.name)
 assert.equal(listing.defaultPrompt.length,3)
 assert.equal(new Set(listing.defaultPrompt.map(s=>s.trim().replace(/\s+/g,' '))).size,3)
 for(const s of listing.defaultPrompt){
  text(s,128)
  assert.doesNotMatch(s,/[@\n\r]/)
 }
 for(const [key,value] of Object.entries({websiteURL:'about',supportURL:'support',privacyPolicyURL:'privacy',termsOfServiceURL:'terms'}))
  assert.equal(listing[key],site+'/'+value)
 for(const name of ['logo','logoDark','composerIcon','composerIconDark'])assert.equal(listing[name],'./assets/mark.png')
 for(const name of ['brandColor','brandColorDark'])assert.match(listing[name],/^#[0-9A-F]{6}$/)
 const png=read('assets/mark.png')
 assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a')
 assert.ok(png.readUInt32BE(16)>=256&&png.readUInt32BE(16)===png.readUInt32BE(20)&&png.length<5242880)
 assert.ok(review.prompts.length>0&&review.prompts.length<=20)
 for(const prompt of review.prompts)text(prompt)
 assert.equal(review.commerce,false)
 text(review.commerce_description)
 assert.equal(new URL(review.demo_recording_url).protocol,'https:')
 assert.deepEqual(publication.countries,[])
 text(publication.release_notes)
 const {positive,negative}=review.test_cases
 assert.equal(positive.length,5)
 assert.equal(negative.length,3)
 for(const c of [...positive,...negative]){text(c.description);text(c.prompt)}
 const declarations=readFileSync(join(project,'src/session.mjs'),'utf8')
 for(const c of positive){
  text(c.tools_triggered)
  text(c.expected_behavior)
  for(const tool of c.tools_triggered.split(/,\s*/))assert.ok(declarations.includes("name:'"+tool+"'"),tool)
 }
 const skill=read('skills/trace-samples/SKILL.md').toString()
 assert.match(skill,/^---\nname: trace-samples\ndescription: [^\n]+\n---\n/)
 assert.ok(Buffer.byteLength(skill)<=1024*1024)
 const entries=files.map(path=>{
  const blob=read(path)
  if(!path.endsWith('.png'))assert.doesNotMatch(blob.toString(),/clientSecret|access_token|refresh_token|api[_-]?key\s*[:=]|[0-9a-f]{32}|\.app\.json|plugin_asdk_|\/Users\//i)
  return [slug+'/'+path,blob,false]
 })
 return {archive:archiveZip(entries),version:manifest.version,paths:files}
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const {archive,version}=publicPluginZip()
 const output=join(project,'dist',slug+'-'+version+'.zip')
 mkdirSync(dirname(output),{recursive:true})
 writeFileSync(output,archive)
 console.log('Packaged',output,archive.length,'bytes')
}
