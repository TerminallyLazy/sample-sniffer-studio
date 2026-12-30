// SPDX-License-Identifier: MIT
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {pageStreamSource} from '../scripts/studio-stream.mjs'

test('The studio streams identical bytes with multibyte text at a chunk boundary',async()=>{
 const marker='/* EXAMPLE CONTEXT */'
 const credits='e'.repeat(137000)
 const chunk='ø'.repeat(65535)+'🎧 🥁'
 const html=chunk+marker+chunk+credits+chunk
 const example='const localStorage = new Map()'
 const body=Function('studioCreditZip','exampleContext',pageStreamSource(html,credits)+'return studioPageBody')(credits,example)
 const bytes=async demo=>Buffer.from(await new Response(body(demo)).arrayBuffer())
 const [normal,isolated]=await Promise.all([bytes(false),bytes(true)])
 assert.deepEqual(normal,Buffer.from(html))
 assert.deepEqual(isolated,Buffer.from(html.replace(marker,example)))
 assert.throws(()=>pageStreamSource(html+marker,credits))
 assert.throws(()=>pageStreamSource(html+credits,credits))
})
