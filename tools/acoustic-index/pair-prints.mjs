// Join a catalog to a second set of public measurements. Offline. Input is
// the unmodified catalog JSON and a cache of AcoustID /fingerprint/ pages.
// Only different fingerprints from the same track with a clear acoustic
// correspondence are eligible. Never use a playlist title to confirm a pair.
import {existsSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {parsePublicPrint} from '../../bridge/public-signatures.mjs'
const read=path=>readFileSync(path,'utf8')
const agreement=Function(read(new URL('../../src/recordingCodec.js',import.meta.url))+'\nreturn signatureAgreement')()
const [input,root,other=root]=process.argv.slice(2)
if(!input||!root)throw Error('Pass a catalog and a directory of public fingerprint pages.')
const catalog=JSON.parse(read(input))
const reserved=JSON.parse(read(new URL('../../tests/alternateSignatures.json',import.meta.url))).queries
const used=new Set([...catalog.records,...reserved].map(r=>r.print))
const page=(folder,id)=>join(folder,id+'.html')
const track=html=>html.match(/Part of track\s*<a[^>]*href="\/track\/([a-f0-9-]{36})"/i)?.[1]
let pairs=0,inspected=0
for(const row of catalog.records){
 delete row.alternate
 const primary=read(page(root,row.print))
 if(track(primary)!==row.acoustid||parsePublicPrint(primary,row.seconds)?.signature!==row.signature)
  throw Error('Primary fingerprint changed for '+row.print)
 const options=[]
 for(const line of primary.match(/<tr>.*?<\/tr>/gs)||[]){
  const print=Number(line.match(/href="\/fingerprint\/(\d+)"/)?.[1])
  if(!line.includes('Same recording')||!Number.isSafeInteger(print)||print<=0||used.has(print))continue
  const path=page(other,print)
  if(!existsSync(path))continue
  const html=read(path)
  if(track(html)!==row.acoustid)continue
  const item=parsePublicPrint(html,row.seconds)
  if(!item)continue
  inspected++
  const align=agreement(row,item)
  if(!align)continue
  options.push({print,...item,...align})
 }
 const best=options.sort((a,b)=>Math.abs(a.lag)-Math.abs(b.lag)||b.frames-a.frames||a.print-b.print)[0]
 if(best){used.add(best.print);row.alternate=best;pairs++}
}
console.error('Compared',inspected,'alternate measurements. Paired',pairs,'of',catalog.records.length)
if(pairs&&!catalog.changes.includes('Alternate fingerprints'))catalog.changes+=' Alternate fingerprints are linked to the same AcoustID track and checked for a shared timing offset.'
console.log(JSON.stringify(catalog))
