// Review competing credits offline. An AcoustID track can occur on several
// MusicBrainz pages. Never sum a track's votes twice by joining those pages.
import {existsSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {recordingSupport} from '../../bridge/signature-titles.mjs'

const [root,file=new URL('../../src/assets/fingerprints.json',import.meta.url)]=process.argv.slice(2)
if(!root)throw Error('Pass the AcoustID cache directory and optionally a catalog JSON file.')
const catalog=JSON.parse(readFileSync(file,'utf8'))
const pages=existsSync(join(root,'acoustid'))?join(root,'acoustid'):root
const review=[],missing=[]
let checked=0,competing=0,tags=0
for(const item of catalog.records){
 if(!item.mbid){tags++;continue}
 const {mbid,acoustid,print}=item
 assert.match(mbid,/^[a-f0-9-]{36}$/i)
 const path=join(pages,mbid+'.html')
 if(!existsSync(path)){missing.push(mbid);continue}
 const page=readFileSync(path,'utf8')
 const tracks=page.match(/<tr data-letter=.*?<\/tr>/gs)
 assert(tracks?.some(t=>t.includes('href="/track/'+acoustid+'"')&&t.includes('href="/fingerprint/'+print+'"')),
  'Unexpected track or fingerprint for '+mbid)
 checked++
 const result=recordingSupport(page,acoustid,mbid)
 if(!result)continue
 competing++
 if(result.other.count>=result.current.count)review.push({
  print,mbid,acoustid,videos:[...item.videos,...(item.related||[])],...result
 })
}
const ratio=r=>r.other.count/r.current.count
review.sort((a,b)=>ratio(b)-ratio(a)||a.print-b.print)
console.log(JSON.stringify({
 source:catalog.data,license:catalog.license,checked,tags,missing,competing,
 note:'Relative source counts grouped by normalized artist and title. Review ties and stronger credits for aliases, versions or wrong recordings. Counts do not confirm a match.',
 review
},null,2))
