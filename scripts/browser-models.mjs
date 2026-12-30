// SPDX-License-Identifier: MIT
import {readFileSync} from 'node:fs'
const text=f=>readFileSync(new URL('../src/'+f,import.meta.url),'utf8')
export function browserModelSource(){
 const models=Object.fromEntries(['stems','investigator'].map(k=>[k,JSON.parse(text(k+'/manifest.json'))]))
 const program=readFileSync(new URL('../src/stems/cpu.wasm',import.meta.url)).toString('base64')
 const worker=[
  'const weightManifest='+JSON.stringify(models.stems)+';',
  'const intentManifest='+JSON.stringify(models.investigator)+';',
  'const toolVectors='+text('investigator/tasks.json').trim()+';',
  'const cpuProgram='+JSON.stringify(program)+';',
  ...['stems/audio','stems/kernels','stems/gpu','stems/cpu','stems/network','investigator/encoder','stems/worker'].map(name=>text(name+'.js'))
 ].join('\n')
 new Function(worker)
 const sizes=Object.fromEntries(Object.entries(models).map(([k,m])=>[k,m.shards.map(([id,length])=>[id,length])]))
 return 'const modelSizes='+JSON.stringify(sizes)+';\nconst browserCPU='+JSON.stringify(program)+';\nconst browserModelScript='+JSON.stringify(worker)+';\n'
}
