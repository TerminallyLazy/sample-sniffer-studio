import assert from 'node:assert/strict'
import {test} from 'node:test'
import {route} from '../src/session.mjs'
test("MCP handler denies unrelated browser origins",async()=>{
 const r=await route(new Request('https://studio.test/mcp',{method:'POST',body:'{}',headers:{Origin:'https://other.test'}}),{})
 assert.equal(r.status,403)
})
