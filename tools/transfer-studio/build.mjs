import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
import {createHash} from 'node:crypto'

const read=(path,format='utf8')=>readFileSync(new URL(path,import.meta.url),format)
const asset=(path,format)=>read('../../src/assets/'+path,format)
const hash=content=>createHash('sha256').update(content).digest('base64')
const escapeHTML=text=>text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')

// The download must also work from a local file with the network disconnected.
// Pin the only executable code and style by content, including the worker text.
export function transferStudioPage(){
 const landmarks=read('../../src/landmarks.js')
 const worker=[landmarks,read('resample.js'),read('measure.js')].join('\n')
 const script=[
  '"use strict";',
  'const workerText='+JSON.stringify(worker)+';',
  'const fingerprintEngine="'+asset('signatures-scalar.wasm','base64')+'";',
  read('../../src/recordingCodec.js'),landmarks,
  stripTypeScriptTypes(read('../../src/transferPack.ts')),
  read('request.js'),read('wave.js'),read('audio.js'),read('studio.js')
 ].join('\n').replaceAll('\r\n','\n')
 const css=read('studio.css').replace(/url\(([\w-]+\.woff)\)/g,
  (_,file)=>'url(data:font/woff;base64,'+asset(file,'base64')+')').replaceAll('\r\n','\n')
 const licenses=['signatures','landmarks','inter','space-grotesk','dm-mono']
  .map(name=>asset(name+'-license.txt')).join('\n\n')
 const policy=[
  "default-src 'none'", "connect-src 'none'", "base-uri 'none'", "form-action 'none'",
  "worker-src blob:", "media-src blob:", "font-src data:",
  "style-src 'sha256-"+hash(css)+"'", "script-src 'sha256-"+hash(script)+"' 'wasm-unsafe-eval'"
 ].join('; ')
 new Function(script)
 new Function(worker)
 if(/<\/script/i.test(script)||/<\/style/i.test(css))throw Error('Unsafe inline source in archive tool.')
 return read('studio.html')
  .replace('<!-- POLICY -->',()=>policy)
  .replace('/* STYLES */',()=>css)
  .replace('/* SCRIPT */',()=>script)
  .replace('<!-- LICENSES -->',()=>escapeHTML(licenses))
}
