// SPDX-License-Identifier: MIT
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const source=file=>readFileSync(new URL('../src/'+file,import.meta.url),'utf8')
// Same plain function the host bundles alongside its other routes.
const render=Function(source('publicPages.mjs')+'\nreturn publicStudioPage')()
const routes=['/about','/privacy','/terms','/support']
const mark=source('index.html').match(/<svg class="identity"[\s\S]+?<\/svg>/)[0]
const repo='https://github.com/TerminallyLazy/sample-sniffer-studio'

test('Public information pages leave studio, asset and review routes alone',()=>{
 for(const path of ['/','/index.html','/models/abc','/review/start','/mcp','/plugin-demo','/plugin/connections','/Tide-Pool.sniff','/privacy/other','/terms.js','/about<script>','constructor','__proto__'])
  assert.equal(render(path),undefined,path)
})

test('All four public pages work without a sign-in, scripts or remote resources',async()=>{
 for(const path of routes){
  const response=render(path)
  assert.ok(response instanceof Response)
  assert.equal(response.status,200)
  assert.match(response.headers.get('content-type'),/^text\/html; charset=utf-8$/i)
  assert.equal(response.headers.get('referrer-policy'),'no-referrer')
  assert.match(response.headers.get('content-security-policy'),/default-src 'none'/)
  assert.equal(response.headers.has('set-cookie'),false)
  const html=await response.text()
  assert.match(html,/^<!doctype html>\s*<html lang="en">/)
  assert.match(html,/<meta name="viewport" content="width=device-width/)
  assert.ok(html.includes('rel="canonical" href="https://sample-sniffer-studio.terminallylazy.chatgpt.site'+path+'"'))
  assert.ok(html.includes(mark))
  assert.ok(html.includes('href="'+repo+'"'))
  assert.ok(html.includes('href="/"'))
  assert.doesNotMatch(html,/<(?:script|iframe|object|audio|video|img|form)\b|@import|url\(https?:/i)
  assert.equal(html.match(/<h1>/g)?.length,1)
  assert.equal(html.match(/aria-current=/g)?.length,1)
  assert.ok(html.includes('href="'+path+'" aria-current="page"'))
  for(const other of routes)assert.ok(html.includes('href="'+other+'"'))
  for(const [,target,anchor] of html.matchAll(/href="(\/[^"#]*)?#([^"]+)"/g)){
   const destination=target?await render(target).text():html
   assert.ok(destination.includes('id="'+anchor+'"'),path+' → '+anchor)
  }
 }
})

test('Support and privacy name the real review controls, access limits and fallback',async()=>{
 const support=await render('/support').text()
 const privacy=await render('/privacy').text()
 const ui=['browserReview.ts','agent.ts','progress.ts'].map(source).join('\n')
 for(const label of ['ChatGPT review','Live ChatGPT review','Start live review','Copy request','Open ChatGPT',
  'Apply to my arrangement','End session and delete excerpts','Retry deletion','Copy report']){
  assert.ok(ui.includes(label),label)
  assert.ok(support.includes(label),label)
 }
 for(const html of [support,privacy]){
  assert.ok(html.includes(repo+'/issues'))
  assert.match(html,/same signed-in/)
  assert.ok(html.includes('href="/plugin/connections"'))
  assert.match(html,/7 days/)
  assert.match(html,/access token lasts up to 30 minutes/)
  assert.match(html,/expires after 30 minutes/)
  assert.match(html,/private review ID/)
  assert.match(html,/Retry deletion/)
 }
 for(const term of ['12 seconds','four video frames','whole recording','AcoustID','Internet Archive','Codex','clipboard','ChatGPT conversation'])
  assert.ok(privacy.includes(term),term)
})

test('The guide and support both point to the downloadable Tide Pool project',async()=>{
 for(const path of ['/about','/support']){
  const html=await render(path).text()
  assert.ok(html.includes('href="/Tide-Pool.sniff" download'))
  assert.ok(html.includes('File → Open project'))
  for(const label of ['Astra in ChatGPT','Analyze for ChatGPT']){
   assert.ok(html.includes(label))
   assert.ok(source('modelClient.ts').includes(label))
  }
  assert.match(html,/six cuts from three original/)
 }
})
