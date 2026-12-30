// SPDX-License-Identifier: MIT
// Bundle the inference runtime, rebuild instructions and its licenses.
// Explicit file list keeps the app, credentials and visitor data out.
import {readFileSync} from 'node:fs'
import {archiveZip} from './archive-zip.mjs'
export function browserSourceZip(){
 const sources=[
  'scripts/browser-models.mjs',
  'src/investigator/encoder.js','src/investigator/manifest.json',
  'src/investigator/tasks.json','src/investigator/run.ts','src/modelClient.ts',
  'src/assets/minilm-license.txt','src/assets/stem-fission-license.txt',
  ...['worker.js','audio.js','cpu.js','cpu.wasm','gpu.js','kernels.js','network.js','manifest.json'].map(name=>'src/stems/'+name),
  ...['build.sh','kernels.c','pack.py','pack_text.py','intent-index.mjs','tasks.json','example.mjs','example.html','README.md','LICENSE'].map(name=>'tools/browser-stems/'+name)
 ]
 return archiveZip(sources.map(path=>['Browser-tools/'+(/\/(LICENSE|README.md)$/.test(path)?path.split('/').pop():path),
   readFileSync(new URL('../'+path,import.meta.url)),path.endsWith('.sh')]))
}
