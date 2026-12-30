// SPDX-License-Identifier: MIT
// Pre-encode the tool descriptions. Keep the browser free of training
// examples and avoid re-running the language model for each description.
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
const read=p=>fs.readFileSync(p,'utf8')
const [folder,...questions]=process.argv.slice(2)
if(!folder)throw Error('Provide the directory produced by pack_text.py')
const manifest=JSON.parse(read('src/investigator/manifest.json'))
const tasks=JSON.parse(read('tools/browser-stems/tasks.json'))
const toolVectors={}
const {openStemCPU,createSentenceEncoder}=Function('toolVectors',read('src/stems/cpu.js')+'\n'+read('src/investigator/encoder.js')+'\nreturn {openStemCPU,createSentenceEncoder}')(toolVectors)
const model=createSentenceEncoder(await openStemCPU(fs.readFileSync('src/stems/cpu.wasm')))
for(const [sha,n,entries] of manifest.shards){
 const data=fs.readFileSync(path.join(folder,sha))
 assert.equal(createHash('sha256').update(data).digest('hex'),sha)
 model.load(data.buffer.slice(data.byteOffset,data.byteOffset+n),entries)
}
for(const [key,items] of Object.entries(tasks)){
 toolVectors[key]=items.map(text=>{
  const v=model.encode(text)
  const scale=127/Math.max(...v.map(Math.abs))
  return Array.from(v,x=>Math.round(x*scale))
 })
}
if(!questions.length)fs.writeFileSync('src/investigator/tasks.json',JSON.stringify(toolVectors)+'\n')
for(const text of questions)console.log(text,model.classify(text).slice(0,3))
