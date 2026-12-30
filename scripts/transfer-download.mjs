import {readFileSync} from 'node:fs'
import {archiveZip} from './archive-zip.mjs'
export function transferCommandZip(){
 const root=new URL('../',import.meta.url)
 const sources=['tools/transfer-catalog/build.mjs','tools/transfer-catalog/inputs.mjs','tools/transfer-catalog/README.md',
  'bridge/signature-titles.mjs','src/recordingCodec.js','src/transferPack.ts',
  'src/landmarks.js','src/assets/landmarks-license.txt',
  'src/assets/signatures.wasm','src/assets/signatures-scalar.wasm','src/assets/signatures-license.txt',
  'tools/acoustic-index/Cargo.lock','tools/acoustic-index/Cargo.toml','tools/acoustic-index/README.md',
  'tools/acoustic-index/src/lib.rs','tools/acoustic-index/src/passages.rs']
 return archiveZip(sources.map(path=>['Sample Sniffer Archive CLI/'+(path==='tools/transfer-catalog/README.md'?'README.md':path),
  readFileSync(new URL(path,root))]))
}
