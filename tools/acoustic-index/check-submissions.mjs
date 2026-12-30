// Offline public-submission audit. Uses the published data.acoustid.org layout.
// The three joins below retain both the contributor's label and the exact
// public measurement. Nothing here reads a library or decodes sound.
import {existsSync,readFileSync,createReadStream} from 'node:fs'
import {resolve,join} from 'node:path'
import {createGunzip} from 'node:zlib'
import {createInterface} from 'node:readline'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {parsePublicPrint} from '../../bridge/public-signatures.mjs'
const archive=process.argv.includes('--jukebox')
const catalog=JSON.parse(readFileSync(new URL(archive?'../../src/assets/jukebox.json':'../../src/assets/fingerprints.json',import.meta.url)))
if(!process.argv[2])throw Error('Pass the directory of public AcoustID exports or use --list.')
const list=process.argv[2]==='--list'
const root=resolve(process.argv[2])
const work=new Map(),proof=[],mappings=[],pairs=[]
const pagePath=(folder,id)=>join(root,archive?'':folder,id+'.html')
const agreement=Function(readFileSync(new URL('../../src/recordingCodec.js',import.meta.url),'utf8')+'\nreturn signatureAgreement')()
const publicPath=(date,kind)=>date.slice(0,4)+'/'+date.slice(0,7)+'/'+date+'-'+kind+'-update.jsonl.gz'
function check(date,kind,key,value,item,test){
 const path=publicPath(date,kind)
 if(!work.has(path))work.set(path,{key,ids:new Map()})
 const {ids}=work.get(path)
 if(!ids.has(value))ids.set(value,[])
 ids.get(value).push({print:item.print,test,found:false})
}
for(const item of catalog.records){
 const tag=item.submission
 if(tag){
  const {track,meta,date}=tag,measured=tag.fingerprintDate||date
  check(date,'meta','id',meta,item,row=>row.artist?.trim()===item.artist&&row.track?.trim()===item.title)
  check(date,'track_meta','meta_id',meta,item,row=>row.track_id===track)
  check(measured,'track_fingerprint','fingerprint_id',item.print,item,row=>row.track_id===track)
 }
 const association=item.mbid&&pagePath('acoustid',item.mbid)
 if(!list&&association&&existsSync(association)){
  const page=readFileSync(association,'utf8')
  const rows=page.match(/<tr data-letter=.*?<\/tr>/gs)
  assert(rows?.some(row=>row.includes('href="/track/'+item.acoustid+'"')&&row.includes('href="/fingerprint/'+item.print+'"')),'Unexpected track association for '+item.print)
  mappings.push(item.print)
 }
 const file=pagePath('prints',item.print)
 if(!list&&existsSync(file)){
  const page=readFileSync(file,'utf8')
  const link=page.match(/Part of track\s*<a[^>]*href="\/track\/([a-f0-9-]{36})"/i)
  assert.equal(link?.[1],item.acoustid,'Different AcoustID track for '+item.print)
  const point=parsePublicPrint(page,item.seconds)
  assert.equal(point?.seconds,item.seconds)
  assert.equal(point?.frames,item.frames)
  assert.equal(point?.signature,item.signature,'Different fingerprint for '+item.print)
  proof.push(item.print)
  if(item.alternate){
   const other=item.alternate
   const links=page.match(/<tr>.*?<\/tr>/gs)||[]
   assert(links.some(row=>row.includes('href="/fingerprint/'+other.print+'"')&&row.includes('Same recording')),
    'Missing paired submission for '+item.print)
   const extra=readFileSync(pagePath('prints',other.print),'utf8')
   const track=extra.match(/Part of track\s*<a[^>]*href="\/track\/([a-f0-9-]{36})"/i)?.[1]
   assert.equal(track,item.acoustid,'Different track for alternate '+other.print)
   const measurement=parsePublicPrint(extra,item.seconds)
   assert.deepEqual(measurement,{seconds:other.seconds,frames:other.frames,signature:other.signature})
   const aligned=agreement(item,measurement)
   assert.deepEqual(aligned,{lag:other.lag,margin:other.margin,difference:other.difference})
   proof.push(other.print)
   pairs.push({primary:item.print,alternate:other.print,...aligned})
  }
 }
}
if(list){
 for(const path of work.keys())console.log('https://data.acoustid.org/'+path)
}else{
 const files=[]
 for(const [path,{key,ids}] of work){
  const file=join(root,path)
  const hash=createHash('sha256')
  const input=createReadStream(file)
  const stream=createGunzip()
  input.on('error',err=>stream.destroy(err))
  const reader=createInterface({input:stream,crlfDelay:Infinity})
  stream.on('data',block=>hash.update(block))
  input.pipe(stream)
  for await(const line of reader){
   if(!line)continue
   const row=JSON.parse(line),hits=ids.get(row[key])
   if(hits)for(const hit of hits)if(hit.test(row))hit.found=true
  }
  const checked=[...ids.values()].flat()
  for(const hit of checked)assert(hit.found,'Missing row for '+hit.print+' in '+path)
  files.push({path,uncompressedSHA256:hash.digest('hex'),prints:checked.map(x=>x.print)})
 }
 if(archive){
  assert.equal(mappings.length,catalog.records.length)
  assert.equal(proof.length,catalog.records.length+pairs.length)
 }
 console.log(JSON.stringify({source:archive?'https://acoustid.org/database':'https://data.acoustid.org/',license:catalog.license,
  credits:catalog.records.filter(r=>r.submission).length,matchingPages:proof,musicBrainzLinks:mappings,pairs,files},null,2))
}
